import { supabase } from '../lib/supabase';

/** Món hay được check-in ở 1 quán + giá giữa (median, VND) của món đó; null = chưa ai ghi giá */
export type DishHint = { dish: string; price: number | null };

const MAX_HINTS = 6;
/** Số bài gần nhất của quán dùng để đếm món */
const SAMPLE = 100;

// Lưu theo quán trong 1 lần mở app (danh sách món của quán ít đổi)
const cache = new Map<string, DishHint[]>();
const pending = new Map<string, Promise<DishHint[]>>();
let warned = false;

/** Lỗi do server chưa có bảng / cột (chưa chạy migration món + giá) → ẩn gợi ý, không báo lỗi */
function isMissingSchema(code: string | undefined) {
  return code === '42703' || code === 'PGRST204' || code === 'PGRST205' || code === '42P01';
}

/** Gộp cách viết khác nhau của cùng 1 món: hoa / thường, khoảng trắng thừa, dấu dựng sẵn / tổ hợp */
function cleanDish(text: unknown) {
  return typeof text === 'string' ? text.normalize('NFC').trim().replace(/\s+/g, ' ') : '';
}

function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  // Làm tròn tới nghìn đồng cho dễ đọc
  return value >= 1000 ? Math.round(value / 1000) * 1000 : Math.round(value);
}

type Group = { count: number; first: number; spellings: Map<string, number>; prices: number[] };

/** Rows mới nhất trước → nhóm món (không phân biệt hoa thường), xếp theo số lần, hoà thì món gần đây hơn lên trước */
function summarize(rows: { dish: unknown; price: unknown }[]): DishHint[] {
  const groups = new Map<string, Group>();
  rows.forEach((row, index) => {
    const dish = cleanDish(row.dish);
    if (!dish) return;
    const key = dish.toLowerCase();
    let group = groups.get(key);
    if (!group) {
      group = { count: 0, first: index, spellings: new Map(), prices: [] };
      groups.set(key, group);
    }
    group.count += 1;
    group.spellings.set(dish, (group.spellings.get(dish) ?? 0) + 1);
    const price = Number(row.price);
    if (row.price != null && Number.isFinite(price) && price > 0) group.prices.push(price);
  });
  return [...groups.values()]
    .sort((a, b) => b.count - a.count || a.first - b.first)
    .slice(0, MAX_HINTS)
    .map((group) => {
      // Cách viết hay gặp nhất (hoà → cách viết gần đây nhất, Map giữ thứ tự gặp)
      let dish = '';
      let best = 0;
      for (const [spelling, n] of group.spellings) {
        if (n > best) {
          dish = spelling;
          best = n;
        }
      }
      return { dish, price: median(group.prices) };
    });
}

async function load(placeId: string): Promise<DishHint[]> {
  const { data, error } = await supabase
    .from('posts')
    .select('dish, price')
    .eq('place_id', placeId)
    .not('dish', 'is', null)
    .order('created_at', { ascending: false })
    .limit(SAMPLE);
  if (error) {
    if (!isMissingSchema(error.code)) throw error;
    if (!warned) {
      warned = true;
      console.warn('Server chưa có cột món / giá, ẩn gợi ý món:', error.message);
    }
    cache.set(placeId, []);
    return [];
  }
  const hints = summarize((data ?? []) as { dish: unknown; price: unknown }[]);
  cache.set(placeId, hints);
  return hints;
}

/** Gợi ý đã tải của quán (undefined = chưa tải) */
export function peekDishHints(placeId: string): DishHint[] | undefined {
  return cache.get(placeId);
}

/**
 * Tối đa 6 món hay được check-in gần đây ở quán (trong ~100 bài mới nhất mình xem được theo RLS),
 * kèm giá giữa của từng món. Kết quả lưu theo quán trong phiên; lỗi mạng thì không lưu (lần sau tải lại).
 */
export function fetchDishHints(placeId: string): Promise<DishHint[]> {
  const cached = cache.get(placeId);
  if (cached) return Promise.resolve(cached);
  let request = pending.get(placeId);
  if (!request) {
    request = load(placeId).finally(() => pending.delete(placeId));
    pending.set(placeId, request);
  }
  return request;
}

/** Vừa check-in ở quán → lần sau tải lại gợi ý (có món mới) */
export function forgetDishHints(placeId: string) {
  cache.delete(placeId);
}

/** 45000 → "45k", 1500000 → "1,5tr" (nhãn ngắn trên chip) */
export function shortPrice(amount: number) {
  if (amount >= 1_000_000) {
    const millions = Math.round(amount / 100_000) / 10;
    return `${String(millions).replace('.', ',')}tr`;
  }
  if (amount >= 1000) {
    const thousands = Math.round(amount / 100) / 10;
    return `${String(thousands).replace('.', ',')}k`;
  }
  return `${amount}đ`;
}
