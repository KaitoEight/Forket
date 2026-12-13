import { supabase } from './supabase';

// Web Push cho bản web / PWA. iOS chỉ hỗ trợ khi đã "Thêm vào MH chính" (iOS 16.4+),
// và chỉ cho hỏi quyền ngay trong lúc người dùng bấm nút.

const PUBLIC_KEY = process.env.EXPO_PUBLIC_WEB_PUSH_KEY ?? '';

let currentEndpoint: string | null = null;

export function webPushSupported() {
  return (
    !!PUBLIC_KEY &&
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function webPushPermission(): NotificationPermission | 'unsupported' {
  return webPushSupported() ? Notification.permission : 'unsupported';
}

const permissionListeners = new Set<() => void>();

/** Cho useSyncExternalStore: báo khi quyền thông báo vừa đổi (sau khi hỏi) */
export function subscribeWebPushPermission(listener: () => void) {
  permissionListeners.add(listener);
  return () => {
    permissionListeners.delete(listener);
  };
}

function keyBytes(base64url: string) {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/**
 * ask = true: phải gọi NGAY trong onPress (iOS bỏ qua yêu cầu nếu đã qua một lượt chờ mạng).
 * Trả về true nếu máy này đã đăng ký nhận push.
 */
export async function registerWebPush(ask = false) {
  if (!webPushSupported()) return false;
  try {
    // Hỏi quyền TRƯỚC mọi await khác để còn nằm trong cú bấm của người dùng
    let permission = Notification.permission;
    if (permission === 'default' && ask) {
      permission = await Notification.requestPermission();
      permissionListeners.forEach((l) => l());
    }
    if (permission !== 'granted') return false;

    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) }));
    const json = sub.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;

    const { error } = await supabase.rpc('register_web_push', {
      endpoint_url: json.endpoint,
      p256dh_key: json.keys.p256dh,
      auth_key: json.keys.auth,
    });
    if (error) {
      console.warn('Không đăng ký được Web Push (đã chạy 20261213000000_web_push.sql chưa?):', error.message);
      return false;
    }
    currentEndpoint = json.endpoint;
    return true;
  } catch (e: any) {
    console.warn('Không bật được Web Push:', e?.message ?? e);
    return false;
  }
}

/** Đăng xuất → trình duyệt này không nhận push của tài khoản cũ nữa */
export async function unregisterWebPush() {
  const endpoint = currentEndpoint;
  currentEndpoint = null;
  if (!endpoint) return;
  try {
    await supabase.rpc('remove_web_push', { endpoint_url: endpoint });
    const reg = await navigator.serviceWorker.getRegistration();
    await (await reg?.pushManager.getSubscription())?.unsubscribe();
  } catch {
    // mất mạng… bỏ qua; lần đăng nhập sau subscription sẽ chuyển sang tài khoản mới
  }
}

/** Bấm thông báo khi app đang mở → service worker nhờ app tự chuyển màn */
export function onWebPushOpen(listener: (path: string) => void) {
  if (!webPushSupported()) return () => {};
  const handler = (e: MessageEvent) => {
    if (e.data?.type === 'forket-open' && typeof e.data.path === 'string') listener(e.data.path);
  };
  navigator.serviceWorker.addEventListener('message', handler);
  return () => navigator.serviceWorker.removeEventListener('message', handler);
}
