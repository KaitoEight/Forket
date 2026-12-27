import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { supabase } from './supabase';
import { registerWebPush, unregisterWebPush } from './webPush';

const isWeb = Platform.OS === 'web';

if (!isWeb) {
  // App đang mở → đã có banner trong app (InAppNotifications) nên không hiện thêm banner của hệ điều hành.
  // Vẫn hiện: lời nhắc đặt trên máy (giờ hẹn, check-in, giữ chuỗi) và bạn bè nhắc đăng món
  // (chỉ gửi qua push, không có thông báo trong app).
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const data = n.request.content.data;
      const show = data?.local === true || data?.kind === 'reminder' || data?.type === 'nudge';
      return {
        shouldShowBanner: show,
        shouldShowList: show,
        shouldPlaySound: false,
        shouldSetBadge: false,
      };
    },
  });
}

let currentToken: string | null = null;

/** Expo Go trên Android không nhận push từ xa (cần development build) */
function pushSupported() {
  if (isWeb || !Device.isDevice) return false;
  if (Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return false;
  return true;
}

/**
 * Lấy token + gửi lên server. Lỗi thì chỉ cảnh báo (push là tính năng thêm, không chặn app).
 * ask = false (lúc mở app): chỉ đăng ký nếu đã có quyền, KHÔNG hỏi.
 * ask = true: hỏi quyền, gọi đúng lúc người dùng thấy lợi ích (vừa gửi / nhận lời mời kết bạn, vừa đăng ảnh).
 * iOS chỉ cho hỏi 1 lần: hỏi lúc vừa cài app thì dễ bị từ chối vĩnh viễn.
 */
export async function registerForPush(ask = false) {
  if (isWeb) {
    await registerWebPush(ask);
    return;
  }
  if (!pushSupported()) return;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Thông báo',
        importance: AndroidImportance.HIGH,
      });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted' && ask) ({ status } = await Notifications.requestPermissionsAsync());
    if (status !== 'granted') return;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) {
      console.warn('Chưa có EAS projectId nên chưa bật được thông báo đẩy: chạy "npx eas-cli@latest init" một lần.');
      return;
    }
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    currentToken = token;
    const { error } = await supabase.rpc('register_push_token', { tok: token, plat: Platform.OS });
    if (error) console.warn('Không đăng ký được thông báo đẩy (đã chạy 20261114000000_push_notifications.sql chưa?):', error.message);
  } catch (e: any) {
    console.warn('Không bật được thông báo đẩy:', e?.message ?? e);
  }
}

/** Hỏi quyền thông báo vào lúc có lý do rõ ràng (đã có quyền / đã từ chối thì không làm phiền) */
export function askPushAtGoodMoment() {
  // Web: trình duyệt chỉ cho hỏi trong cú bấm → dùng nút "Bật thông báo" ở màn Thông báo
  if (isWeb || currentToken) return;
  registerForPush(true);
}

/**
 * Quyền thông báo đẩy trên điện thoại:
 * granted = đã bật · ask = còn hỏi được · settings = đã từ chối hẳn (phải mở Cài đặt) · unsupported = web / máy ảo / Expo Go Android
 */
export type PushPermission = 'granted' | 'ask' | 'settings' | 'unsupported';

export async function nativePushPermission(): Promise<PushPermission> {
  if (!pushSupported()) return 'unsupported';
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.status === 'granted') return 'granted';
    return p.canAskAgain ? 'ask' : 'settings';
  } catch {
    return 'unsupported';
  }
}

// ---------- Số trên icon app ----------

let lastBadge: number | null = null;

/**
 * Số trên icon app = thông báo chưa đọc + tin nhắn chưa đọc. Chỉ trên điện thoại.
 * iOS cần quyền thông báo (chưa cho phép thì hệ điều hành tự bỏ qua; không hỏi quyền ở đây).
 */
export async function setAppBadge(count: number) {
  if (isWeb) return;
  const n = Math.max(0, Math.floor(count) || 0);
  if (n === lastBadge) return;
  lastBadge = n;
  try {
    // Chưa có quyền / launcher không hỗ trợ → false; quên số đã đặt để lần sau thử lại
    const ok = await Notifications.setBadgeCountAsync(n);
    if (!ok) lastBadge = null;
  } catch {
    lastBadge = null;
  }
}

/** Đăng xuất → máy này không nhận push của tài khoản cũ nữa (gọi TRƯỚC khi đăng xuất) */
export async function unregisterPush() {
  if (isWeb) {
    await unregisterWebPush();
    return;
  }
  await setAppBadge(0);
  const token = currentToken;
  currentToken = null;
  if (!token) return;
  try {
    await supabase.rpc('remove_push_token', { tok: token });
  } catch {
    // mất mạng… bỏ qua; token sẽ được chuyển sang tài khoản kế tiếp khi họ đăng nhập
  }
}

export type ActivityTarget = {
  type?: string;
  conversation_id?: string | null;
  post_id?: string | null;
  actor_id?: string | null;
};

/**
 * Bảng chuyển màn dùng chung cho push, banner trong app và danh sách thông báo.
 * Xét `type` trước `conversation_id`: xin vào nhóm cũng có conversation_id nhưng phải mở màn duyệt.
 * (public/sw.js có bản sao cho Web Push, sửa ở đây thì sửa cả ở đó.)
 */
export function openActivity(data: ActivityTarget) {
  switch (data.type) {
    case 'friend_request':
      router.push('/friends');
      return;
    case 'friend_accepted':
      if (data.actor_id) router.push({ pathname: '/user/[id]', params: { id: data.actor_id } });
      else router.push('/friends');
      return;
    case 'comment':
      // Bảng tin cuộn tới ảnh rồi mở luôn bảng bình luận, sau đó tự xoá 2 tham số
      if (data.post_id) router.navigate({ pathname: '/feed', params: { post: data.post_id, comments: '1' } });
      else router.navigate('/feed');
      return;
    case 'reaction':
    case 'new_post':
      // Bảng tin tự tải + cuộn tới đúng ảnh rồi xoá tham số `post`
      if (data.post_id) router.navigate({ pathname: '/feed', params: { post: data.post_id } });
      else router.navigate('/feed');
      return;
    case 'nudge':
    case 'reminder':
      // Bạn bè nhắc / lời nhắc check-in hằng ngày → mở camera
      router.push('/camera');
      return;
    case 'group_join_request':
      if (data.conversation_id) {
        router.push({ pathname: '/chat/info/[id]', params: { id: data.conversation_id } });
        return;
      }
      break;
  }
  // Thêm vào nhóm, nhắc tên, tính tiền, tin nhắn, lời nhắc giờ hẹn…
  if (data.conversation_id) {
    router.push({ pathname: '/chat/[id]', params: { id: data.conversation_id } });
    return;
  }
  // Loại mới mà bản app này chưa biết → danh sách thông báo (đang ở đó thì không mở thêm)
  router.navigate('/notifications');
}

/** Bấm vào push (hoặc lời nhắc giờ hẹn) → mở đúng màn */
export function openFromPush(data: ActivityTarget | undefined) {
  if (!data) return;
  openActivity(data);
}

// ---------- Lời nhắc giờ hẹn "Rủ đi" (đặt trên máy, không cần server) ----------

const REMIND_BEFORE_MS = 30 * 60 * 1000;
const reminderId = (messageId: string) => `invite-${messageId}`;

/** Nhắc trước 30 phút. Giờ hẹn đã qua / còn dưới 1 phút thì bỏ qua. */
export async function scheduleInviteReminder(input: {
  messageId: string;
  conversationId: string;
  placeName: string;
  at: Date;
}) {
  if (isWeb) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(reminderId(input.messageId));
    const when = new Date(Math.max(input.at.getTime() - REMIND_BEFORE_MS, Date.now() + 60 * 1000));
    if (input.at.getTime() <= Date.now() + 60 * 1000) return;
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted' && (await Notifications.requestPermissionsAsync()).status !== 'granted') return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Thông báo',
        importance: AndroidImportance.HIGH,
      });
    }
    const time = input.at.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    await Notifications.scheduleNotificationAsync({
      identifier: reminderId(input.messageId),
      content: {
        title: 'Sắp đến giờ đi ăn 🍽️',
        body: `${input.placeName} lúc ${time}`,
        data: { local: true, type: 'invite_reminder', conversation_id: input.conversationId },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when },
    });
  } catch (e: any) {
    console.warn('Không đặt được lời nhắc:', e?.message ?? e);
  }
}

export async function cancelInviteReminder(messageId: string) {
  if (isWeb) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(reminderId(messageId));
  } catch {
    // chưa đặt lời nhắc nào → bỏ qua
  }
}
