import { useEffect, useState } from 'react';

import { formatMoney } from '../lib/money';
import { fetchPlacesByIds, type MapPlace } from './placeService';

// Điểm + ảnh bìa của quán (đã lọc theo RLS: chỉ mình + bạn bè). Dùng chung giữa các màn trong 1 lần mở app.
const TTL_MS = 60_000;
// get_places_by_ids trả tối đa 500 quán mỗi lần gọi
const BATCH_MAX = 500;
const cache = new Map<string, { at: number; place: MapPlace | null }>();
const pending = new Map<string, Promise<MapPlace | null>>();

export function peekPlaceStats(id: string): MapPlace | null | undefined {
  const hit = cache.get(id);
  return hit ? hit.place : undefined;
}

function isFresh(id: string) {
  const hit = cache.get(id);
  return !!hit && Date.now() - hit.at < TTL_MS;
}

/** Tải 1 lượt cho cả nhóm id, mỗi id có 1 promise riêng trong `pending` để nơi khác hỏi cùng id thì dùng chung */
function fetchBatch(ids: string[]) {
  const batch = fetchPlacesByIds(ids).then((list) => {
    const at = Date.now();
    const byId = new Map(list.map((p) => [p.id, p]));
    // Id không được trả về = quán đã bị xoá → lưu null để khỏi hỏi lại liên tục
    for (const id of ids) cache.set(id, { at, place: byId.get(id) ?? null });
    return byId;
  });
  for (const id of ids) {
    const old = cache.get(id)?.place ?? null;
    const p = batch
      .then((byId) => byId.get(id) ?? null)
      // Lỗi mạng: dùng tạm bản cũ (nếu có) nhưng không lưu cache, lần sau tải lại ngay
      .catch(() => old)
      .finally(() => {
        if (pending.get(id) === p) pending.delete(id);
      });
    pending.set(id, p);
  }
}

/**
 * Nạp điểm / ảnh bìa vào cache mà các chip điểm sao đang đọc.
 * - Truyền mảng id: tải tất cả trong 1 lượt gọi (bỏ qua id còn mới hoặc đang tải dở), xong thì trả về.
 * - Truyền 1 id: trả về thông tin của quán đó (null = không có / đã bị xoá).
 */
export function loadPlaceStats(placeIds: string[]): Promise<void>;
export function loadPlaceStats(placeId: string): Promise<MapPlace | null>;
export function loadPlaceStats(arg: string | string[]): Promise<MapPlace | null | void> {
  if (typeof arg === 'string') return loadOne(arg);
  return loadMany(arg);
}

function loadOne(id: string): Promise<MapPlace | null> {
  if (isFresh(id)) return Promise.resolve(cache.get(id)!.place);
  if (!pending.has(id)) fetchBatch([id]);
  return pending.get(id)!;
}

async function loadMany(placeIds: string[]): Promise<void> {
  const ids = [...new Set(placeIds.filter(Boolean))];
  const missing = ids.filter((id) => !isFresh(id) && !pending.has(id));
  for (let i = 0; i < missing.length; i += BATCH_MAX) fetchBatch(missing.slice(i, i + BATCH_MAX));
  await Promise.all(ids.map((id) => pending.get(id)).filter(Boolean));
}

/** Xoá cache 1 quán (sau khi mình đánh giá / xoá đánh giá) */
export function invalidatePlaceStats(id: string) {
  cache.delete(id);
}

/** Điểm sao + số đánh giá của 1 quán (undefined = đang tải) */
export function usePlaceStats(placeId: string | null | undefined) {
  const [loaded, setLoaded] = useState<{ id: string; place: MapPlace | null } | null>(null);
  useEffect(() => {
    if (!placeId) return;
    let active = true;
    loadPlaceStats(placeId).then((place) => active && setLoaded({ id: placeId, place }));
    return () => {
      active = false;
    };
  }, [placeId]);
  if (!placeId) return null;
  if (loaded?.id === placeId) return loaded.place;
  return peekPlaceStats(placeId);
}

// ---------- Giá mỗi người (trung vị giá món trong các lần check-in gần đây) ----------

/** Cần ít nhất chừng này lần check-in có ghi giá mới đoán giá mỗi người */
const MIN_PRICES = 2;
const priceCache = new Map<string, number | null>();

/** Giá mỗi người đã tính lần trước cho quán (undefined = chưa tính lần nào) */
export function peekPlacePrice(placeId: string): number | null | undefined {
  return priceCache.get(placeId);
}

/** Trung vị các giá hợp lệ (> 0), làm tròn tới nghìn. Ít hơn 2 giá → null */
export function medianPrice(prices: readonly (number | null | undefined)[]): number | null {
  const list = prices
    .map((p) => (typeof p === 'number' ? p : Number(p)))
    .filter((p) => Number.isFinite(p) && p > 0)
    .sort((a, b) => a - b);
  if (list.length < MIN_PRICES) return null;
  const mid = Math.floor(list.length / 2);
  const median = list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
  return Math.max(1000, Math.round(median / 1000) * 1000);
}

/** Tính giá mỗi người từ giá các lần check-in vừa tải và nhớ lại cho lần mở thẻ quán sau */
export function rememberPlacePrice(placeId: string, prices: readonly (number | null | undefined)[]): number | null {
  const value = medianPrice(prices);
  priceCache.set(placeId, value);
  return value;
}

/** 45000 → "~45k/người", 1200000 → "~1,2tr/người" */
export function formatPricePerPerson(amount: number) {
  let short: string;
  if (amount < 1000) short = formatMoney(amount);
  else if (amount < 999_500) short = `${Math.round(amount / 1000)}k`;
  else short = `${(Math.round(amount / 100_000) / 10).toString().replace('.', ',')}tr`;
  return `~${short}/người`;
}
