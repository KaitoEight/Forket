import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Mã kết bạn / mã vào nhóm mở từ link mời khi chưa đăng nhập.
 * Giữ lại qua bước đăng ký / đăng nhập để sau đó mở thẳng trang người mời.
 */
const KEY = 'forket.pendingInvite';
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

export type InviteKind = 'friend' | 'group';

export async function rememberInvite(code: string, kind: InviteKind = 'friend') {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ code, kind, at: Date.now() }));
  } catch {}
}

/** Lấy mã đang chờ (rồi xoá luôn). Mã cũ hơn 3 ngày bị bỏ qua. */
export async function takeInvite(): Promise<{ code: string; kind: InviteKind } | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    await AsyncStorage.removeItem(KEY);
    const saved = JSON.parse(raw) as { code?: unknown; kind?: unknown; at?: unknown };
    if (typeof saved.code !== 'string' || typeof saved.at !== 'number') return null;
    return Date.now() - saved.at < MAX_AGE_MS
      ? { code: saved.code, kind: saved.kind === 'group' ? 'group' : 'friend' }
      : null;
  } catch {
    return null;
  }
}
