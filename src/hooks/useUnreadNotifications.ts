import { useCallback, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/lib/auth';
import { countUnreadNotifications, subscribeToNotifications } from '@/services/notificationService';

// Một bộ đếm dùng chung cho cả app (thanh tab + các nút chuông): 1 kênh realtime, 1 truy vấn mỗi lần đổi
const store = { userId: null as string | null, count: 0, seq: 0 };
const listeners = new Set<() => void>();
let teardown: (() => void) | null = null;
let pending: ReturnType<typeof setTimeout> | null = null;

/** Đánh dấu đã đọc cả trăm mục = cả trăm sự kiện UPDATE → gộp lại thành 1 lần đếm */
function scheduleRefresh() {
  if (pending) clearTimeout(pending);
  pending = setTimeout(() => {
    pending = null;
    refreshUnreadNotifications();
  }, 300);
}

function setCount(n: number) {
  if (n === store.count) return;
  store.count = n;
  listeners.forEach((l) => l());
}

/**
 * Đếm lại số thông báo chưa đọc. Gọi sau thao tác làm XOÁ thông báo (từ chối / huỷ lời mời, huỷ kết bạn, chặn…):
 * realtime không báo sự kiện xoá nên bộ đếm không tự biết.
 */
export function refreshUnreadNotifications() {
  const userId = store.userId;
  if (!userId) return;
  const seq = ++store.seq;
  countUnreadNotifications()
    .then((n) => {
      // Chỉ nhận kết quả của lần đếm mới nhất, đúng tài khoản đang dùng
      if (seq === store.seq && store.userId === userId) setCount(n);
    })
    .catch(() => {});
}

function start(userId: string) {
  store.userId = userId;
  store.count = 0;
  refreshUnreadNotifications();
  const unsubscribe = subscribeToNotifications(userId, { onChange: scheduleRefresh });
  // Quay lại app từ nền → đếm lại (realtime có thể bị ngắt lúc app ngủ; thông báo bị xoá cũng cập nhật ở đây)
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') refreshUnreadNotifications();
  });
  teardown = () => {
    unsubscribe();
    appState.remove();
  };
}

function stop() {
  teardown?.();
  teardown = null;
  if (pending) clearTimeout(pending);
  pending = null;
  store.userId = null;
  store.count = 0;
  store.seq++;
}

function subscribe(userId: string, listener: () => void) {
  if (store.userId !== userId) {
    stop();
    start(userId);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}

/** Số thông báo chưa đọc, tự cập nhật theo realtime */
export function useUnreadNotifications() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const sub = useCallback((listener: () => void) => (userId ? subscribe(userId, listener) : () => {}), [userId]);
  const snapshot = useCallback(() => (userId && store.userId === userId ? store.count : 0), [userId]);
  return useSyncExternalStore(sub, snapshot, () => 0);
}
