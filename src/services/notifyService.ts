import { supabase } from '../lib/supabase';

/** Nhóm thông báo đẩy người dùng tự bật / tắt (server lọc push theo đây; thông báo trong app vẫn có) */
export type NotifyCategory = 'new_post' | 'social' | 'chat' | 'plans';

export const NOTIFY_CATEGORIES: readonly NotifyCategory[] = ['new_post', 'social', 'chat', 'plans'];

export type NotifyPrefs = Record<NotifyCategory, boolean>;

export type NotifySettings = {
  prefs: NotifyPrefs;
  /** Tạm dừng mọi push tới lúc này (ISO); null = không tạm dừng hoặc đã hết hạn */
  pausedUntil: string | null;
};

/** Server chưa chạy migration thông báo (hàm chưa có) → ẩn tính năng, không báo lỗi */
const MISSING = new Set(['PGRST202', 'PGRST205', '42P01', '42883']);

let warned = false;
function warnMissing(message?: string) {
  if (warned) return;
  warned = true;
  console.warn('Server chưa có cài đặt thông báo (20261218000200_social_features.sql):', message);
}

/**
 * Cài đặt thông báo của tôi. Trả về null nếu server chưa hỗ trợ (ẩn mục này đi).
 * Thiếu khoá = đang bật. Hạn tạm dừng đã qua → coi như không tạm dừng.
 */
export async function getNotifyPrefs(): Promise<NotifySettings | null> {
  const { data, error } = await supabase.rpc('get_notify_prefs');
  if (error) {
    if (MISSING.has(error.code)) {
      warnMissing(error.message);
      return null;
    }
    throw error;
  }
  const raw = (data ?? {}) as Partial<Record<NotifyCategory, unknown>> & { paused_until?: unknown };
  const prefs = {} as NotifyPrefs;
  for (const key of NOTIFY_CATEGORIES) prefs[key] = raw[key] !== false;
  const until = typeof raw.paused_until === 'string' ? raw.paused_until : null;
  const active = until && new Date(until).getTime() > Date.now() ? until : null;
  return { prefs, pausedUntil: active };
}

/**
 * Lưu cả 4 nhóm + hạn tạm dừng (null = bỏ tạm dừng). Luôn gửi kèm hạn tạm dừng hiện tại khi chỉ đổi công tắc,
 * vì server coi thiếu paused_until là bỏ tạm dừng.
 */
export async function setNotifyPrefs(prefs: NotifyPrefs, pausedUntil: string | null): Promise<void> {
  const clean = {} as NotifyPrefs;
  for (const key of NOTIFY_CATEGORIES) clean[key] = prefs[key] !== false;
  const { error } = await supabase.rpc('set_notify_prefs', { prefs: clean, paused_until: pausedUntil });
  if (error) throw error;
}
