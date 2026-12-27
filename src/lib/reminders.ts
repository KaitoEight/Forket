import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { computeStreak, fetchCheckInDays, type Streak } from '../services/diaryService';
import { supabase } from './supabase';

// Lời nhắc đặt ngay trên máy (không cần server): nhắc check-in mỗi ngày + nhắc giữ chuỗi.
// Chỉ đụng tới thông báo của chính mình (identifier bắt đầu bằng PREFIX hoặc data.kind = 'reminder'),
// không huỷ lời nhắc giờ hẹn hay thông báo nào khác.

/** Lời nhắc trên máy chỉ có ở app điện thoại */
export const REMINDERS_SUPPORTED = Platform.OS !== 'web';

/** Các mốc giờ nhắc check-in */
export const REMINDER_TIMES = ['11:30', '12:00', '18:00', '19:00', '20:00'] as const;

export type ReminderSettings = {
  /** Nhắc check-in mỗi ngày */
  daily: boolean;
  /** Giờ nhắc mỗi ngày, dạng "HH:MM" */
  time: string;
  /** Nhắc giữ chuỗi lúc 20:30 khi hôm nay chưa đăng */
  streak: boolean;
};

const DEFAULTS: ReminderSettings = { daily: false, time: '19:00', streak: true };

/** Cài đặt lưu riêng từng tài khoản (đổi tài khoản trên cùng máy không thừa hưởng giờ nhắc của người trước) */
const keyFor = (userId: string) => `forket.reminders.${userId}`;
/** Khoá cũ dùng chung cả máy: chuyển sang tài khoản đầu tiên đọc nó rồi xoá */
const LEGACY_KEY = 'forket.reminders';
const PREFIX = 'forket-reminder-';
const KIND = 'reminder';
const CHANNEL = 'reminders';
const STREAK_HOUR = 20;
const STREAK_MINUTE = 30;
/** Hôm nay đã đăng mà giờ nhắc chưa tới → đặt từng ngày kế tiếp trong chừng này ngày (lần mở app sau đặt lại) */
const SKIP_TODAY_DAYS = 14;

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseTime(time: string): { hour: number; minute: number } {
  const m = TIME_RE.exec(time) ?? TIME_RE.exec(DEFAULTS.time)!;
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

/** Đọc cài đặt của tài khoản; chưa có mà máy còn cài đặt kiểu cũ (chung cả máy) → chuyển sang tài khoản này 1 lần */
async function readRaw(userId: string): Promise<string | null> {
  const own = await AsyncStorage.getItem(keyFor(userId));
  if (own) return own;
  const legacy = await AsyncStorage.getItem(LEGACY_KEY);
  if (!legacy) return null;
  try {
    await AsyncStorage.setItem(keyFor(userId), legacy);
    await AsyncStorage.removeItem(LEGACY_KEY);
  } catch {
    // ghi lỗi: lần sau chuyển lại
  }
  return legacy;
}

export async function getReminderSettings(userId: string): Promise<ReminderSettings> {
  try {
    const raw = await readRaw(userId);
    if (!raw) return DEFAULTS;
    const saved = JSON.parse(raw) as Partial<ReminderSettings>;
    return {
      daily: typeof saved.daily === 'boolean' ? saved.daily : DEFAULTS.daily,
      time: typeof saved.time === 'string' && TIME_RE.test(saved.time) ? saved.time : DEFAULTS.time,
      streak: typeof saved.streak === 'boolean' ? saved.streak : DEFAULTS.streak,
    };
  } catch {
    return DEFAULTS;
  }
}

export async function setReminderSettings(userId: string, next: ReminderSettings): Promise<void> {
  await AsyncStorage.setItem(keyFor(userId), JSON.stringify(next));
}

/**
 * Quyền hiện thông báo trên máy:
 * granted = đã bật · ask = còn hỏi được · settings = đã từ chối hẳn (phải mở Cài đặt) · unsupported = web
 */
export type ReminderPermission = 'granted' | 'ask' | 'settings' | 'unsupported';

export async function reminderPermission(): Promise<ReminderPermission> {
  if (!REMINDERS_SUPPORTED) return 'unsupported';
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.granted) return 'granted';
    return p.canAskAgain ? 'ask' : 'settings';
  } catch {
    return 'unsupported';
  }
}

/** Hỏi quyền nếu còn hỏi được. Trả về quyền sau khi hỏi. */
export async function requestReminderPermission(): Promise<ReminderPermission> {
  const now = await reminderPermission();
  if (now !== 'ask') return now;
  try {
    const p = await Notifications.requestPermissionsAsync();
    if (p.granted) return 'granted';
    return p.canAskAgain ? 'ask' : 'settings';
  } catch {
    return 'unsupported';
  }
}

function isOwn(request: Notifications.NotificationRequest) {
  return request.identifier.startsWith(PREFIX) || request.content.data?.kind === KIND;
}

async function cancelOwn() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled.filter(isOwn).map((r) => Notifications.cancelScheduledNotificationAsync(r.identifier).catch(() => {}))
  );
}

// Các lần gọi chạy lần lượt (huỷ + đặt lại của 2 lần gọi không chen nhau)
let chain: Promise<void> = Promise.resolve();

function enqueue(task: () => Promise<void>): Promise<void> {
  const run = chain.then(task).catch((e: any) => {
    console.warn('Không đặt được lời nhắc:', e?.message ?? e);
  });
  chain = run;
  return run;
}

/** Huỷ mọi lời nhắc của Forket trên máy (đăng xuất) */
export function cancelReminders(): Promise<void> {
  if (!REMINDERS_SUPPORTED) return Promise.resolve();
  return enqueue(cancelOwn);
}

/** Chuỗi gần nhất tính được (mất mạng lúc đặt lại thì dùng tạm) */
let lastStreak: { userId: string; streak: Streak } | null = null;

const DAILY_CONTENT = {
  title: 'Hôm nay ăn gì? 📸',
  body: 'Chụp món đang ăn cho bạn bè xem',
};

function content(reminder: 'daily' | 'streak', text: { title: string; body: string }) {
  return { ...text, data: { kind: KIND, type: KIND, reminder } };
}

/**
 * Đặt lại lời nhắc theo cài đặt đã lưu. Không làm gì trên web, khi chưa đăng nhập hoặc chưa có quyền thông báo
 * (không bao giờ tự hỏi quyền).
 * - Nhắc mỗi ngày: lặp hằng ngày đúng giờ đã chọn; hôm nay đã đăng thì bỏ qua lần nhắc hôm nay.
 * - Giữ chuỗi: 20:30 hôm nay nếu đang có chuỗi mà hôm nay chưa đăng; đã đăng thì 20:30 ngày mai.
 * postedToday: vừa đăng ảnh xong (không cần chờ server).
 */
export function syncReminders(opts?: { postedToday?: boolean }): Promise<void> {
  if (!REMINDERS_SUPPORTED) return Promise.resolve();
  return enqueue(() => doSync(opts?.postedToday));
}

async function doSync(postedHint: boolean | undefined) {
  if ((await reminderPermission()) !== 'granted') return;
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId) {
    await cancelOwn();
    return;
  }

  const settings = await getReminderSettings(userId);
  if (!settings.daily && !settings.streak) {
    await cancelOwn();
    return;
  }

  let streak: Streak | null = null;
  try {
    streak = computeStreak(await fetchCheckInDays());
    lastStreak = { userId, streak };
  } catch {
    // Mất mạng: dùng chuỗi đã tính lần trước (nếu cùng tài khoản)
    if (lastStreak?.userId === userId) streak = lastStreak.streak;
  }

  const postedToday = !!postedHint || !!streak?.today;
  const now = new Date();
  const y = now.getFullYear();
  const mo = now.getMonth();
  const d = now.getDate();

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Nhắc nhở',
      importance: AndroidImportance.DEFAULT,
    });
  }

  await cancelOwn();

  if (settings.daily) {
    const { hour, minute } = parseTime(settings.time);
    const slotToday = new Date(y, mo, d, hour, minute);
    if (postedToday && slotToday.getTime() > now.getTime()) {
      // Lặp hằng ngày không bỏ được riêng hôm nay → đặt từng ngày kế tiếp
      for (let i = 1; i <= SKIP_TODAY_DAYS; i++) {
        await Notifications.scheduleNotificationAsync({
          identifier: `${PREFIX}daily-${i}`,
          content: content('daily', DAILY_CONTENT),
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: new Date(y, mo, d + i, hour, minute),
            channelId: CHANNEL,
          },
        });
      }
    } else {
      await Notifications.scheduleNotificationAsync({
        identifier: `${PREFIX}daily`,
        content: content('daily', DAILY_CONTENT),
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour,
          minute,
          channelId: CHANNEL,
        },
      });
    }
  }

  if (settings.streak && streak) {
    // Đã đăng hôm nay mà server chưa kịp thấy → chuỗi tính thêm hôm nay
    const count = streak.today || !postedToday ? streak.current : streak.current + 1;
    const tonight = new Date(y, mo, d, STREAK_HOUR, STREAK_MINUTE);
    let at: Date | null = null;
    if (postedToday && count > 0) at = new Date(y, mo, d + 1, STREAK_HOUR, STREAK_MINUTE);
    else if (!postedToday && count > 0 && tonight.getTime() > now.getTime()) at = tonight;
    if (at) {
      await Notifications.scheduleNotificationAsync({
        identifier: `${PREFIX}streak`,
        content: content('streak', {
          title: `Giữ chuỗi ${count} ngày 🔥`,
          body: 'Đăng 1 món trước nửa đêm',
        }),
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
      });
    }
  }
}

/** Bấm vào lời nhắc → mở camera */
export function isReminderData(data: unknown): boolean {
  return !!data && typeof data === 'object' && (data as { kind?: unknown }).kind === KIND;
}
