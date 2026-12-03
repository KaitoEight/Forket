import { supabase } from './supabase';

let markedDay = '';

/**
 * Đánh dấu "hôm nay có mở app" (mỗi ngày 1 lần) để đo số người dùng thật sự quay lại
 * (xem supabase/scripts/metrics.sql). Không lưu gì khác, lỗi thì bỏ qua.
 */
export function markActive() {
  const today = new Date().toDateString();
  if (today === markedDay) return;
  markedDay = today;
  supabase.rpc('mark_active').then(
    () => {},
    () => {}
  );
}
