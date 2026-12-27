import { requireUserId } from '../lib/auth';
import { supabase } from '../lib/supabase';

export type DiaryPost = {
  id: string;
  image_url: string;
  thumb_url: string | null;
  caption: string | null;
  created_at: string;
  dish: string | null;
  price: number | null;
  place: { id: string; name: string } | null;
};

/** "2026-11-29" theo giờ máy (toISOString() theo giờ UTC → check-in lúc 6h sáng bị tính sang hôm trước) */
export function dayKey(d: Date) {
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return `${d.getFullYear()}-${m < 10 ? '0' : ''}${m}-${day < 10 ? '0' : ''}${day}`;
}

/** Ảnh check-in của tôi trong 1 tháng (month: 0–11, theo giờ máy), cũ → mới */
export async function fetchMonthPosts(year: number, month: number): Promise<DiaryPost[]> {
  const me = await requireUserId();
  const from = new Date(year, month, 1).toISOString();
  const to = new Date(year, month + 1, 1).toISOString();
  const query = (fields: string) =>
    supabase
      .from('posts')
      .select(fields)
      .eq('created_by', me)
      .gte('created_at', from)
      .lt('created_at', to)
      .order('created_at', { ascending: true })
      .limit(500);
  let { data, error } = await query(
    'id, image_url, thumb_url, caption, created_at, dish, price, place:places(id, name)'
  );
  // Chưa chạy SQL món + giá → vẫn xem được ảnh
  if (error?.code === '42703') {
    ({ data, error } = await query('id, image_url, thumb_url, caption, created_at, place:places(id, name)'));
  }
  if (error) throw error;
  return ((data ?? []) as unknown as DiaryPost[]).map((p) => ({ ...p, dish: p.dish ?? null, price: p.price ?? null }));
}

/** Số năm nhìn lại cho "Ngày này năm trước" */
const ON_THIS_DAY_YEARS = 5;

/**
 * "Ngày này năm trước": ảnh check-in của tôi đúng ngày/tháng này ở các năm trước (theo giờ máy), năm gần nhất trước.
 * 1 lần gọi: lọc theo từng khoảng 1 ngày của mỗi năm.
 */
export async function fetchOnThisDay(now = new Date()): Promise<DiaryPost[]> {
  const me = await requireUserId();
  const ranges: string[] = [];
  for (let i = 1; i <= ON_THIS_DAY_YEARS; i++) {
    const start = new Date(now.getFullYear() - i, now.getMonth(), now.getDate());
    // 29/2 ở năm không nhuận → bỏ qua
    if (start.getMonth() !== now.getMonth()) continue;
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
    ranges.push(`and(created_at.gte."${start.toISOString()}",created_at.lt."${end.toISOString()}")`);
  }
  if (ranges.length === 0) return [];
  const query = (fields: string) =>
    supabase
      .from('posts')
      .select(fields)
      .eq('created_by', me)
      .or(ranges.join(','))
      .order('created_at', { ascending: false })
      .limit(30);
  let { data, error } = await query(
    'id, image_url, thumb_url, caption, created_at, dish, price, place:places(id, name)'
  );
  if (error?.code === '42703') {
    ({ data, error } = await query('id, image_url, thumb_url, caption, created_at, place:places(id, name)'));
  }
  if (error) throw error;
  return ((data ?? []) as unknown as DiaryPost[]).map((p) => ({ ...p, dish: p.dish ?? null, price: p.price ?? null }));
}

/** Những ngày có check-in trong khoảng 400 ngày gần đây (để tính chuỗi ngày) */
export async function fetchCheckInDays(): Promise<Set<string>> {
  const me = await requireUserId();
  const since = new Date(Date.now() - 400 * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from('posts')
    .select('created_at')
    .eq('created_by', me)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(2000);
  if (error) throw error;
  return new Set((data ?? []).map((p: { created_at: string }) => dayKey(new Date(p.created_at))));
}

export type Streak = {
  /** Số ngày liên tiếp tới hôm nay (hoặc tới hôm qua nếu hôm nay chưa check-in) */
  current: number;
  best: number;
  /** Hôm nay đã check-in chưa */
  today: boolean;
};

/** Hôm nay chưa check-in thì chuỗi vẫn tính tới hôm qua (còn cả ngày để giữ chuỗi) */
export function computeStreak(days: Set<string>, now = new Date()): Streak {
  const today = days.has(dayKey(now));
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!today) cursor.setDate(cursor.getDate() - 1);
  let current = 0;
  while (days.has(dayKey(cursor))) {
    current++;
    cursor.setDate(cursor.getDate() - 1);
  }

  let best = 0;
  for (const key of days) {
    const [y, m, d] = key.split('-').map(Number);
    // Chỉ đếm từ ngày đầu của mỗi chuỗi
    if (days.has(dayKey(new Date(y, m - 1, d - 1)))) continue;
    let length = 0;
    const c = new Date(y, m - 1, d);
    while (days.has(dayKey(c))) {
      length++;
      c.setDate(c.getDate() + 1);
    }
    best = Math.max(best, length);
  }
  return { current, best: Math.max(best, current), today };
}

/** Lưới lịch 1 tháng, tuần bắt đầu từ Thứ Hai; null = ô trống đầu / cuối tháng */
export function monthGrid(year: number, month: number): (Date | null)[] {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = new Array(lead).fill(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}
