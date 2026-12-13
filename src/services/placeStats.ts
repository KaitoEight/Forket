import { useEffect, useState } from 'react';

import { fetchPlacesByIds, type MapPlace } from './placeService';

// Điểm + ảnh bìa của quán (đã lọc theo RLS: chỉ mình + bạn bè). Dùng chung giữa các màn trong 1 lần mở app.
const TTL_MS = 60_000;
const cache = new Map<string, { at: number; place: MapPlace | null }>();
const pending = new Map<string, Promise<MapPlace | null>>();

export function peekPlaceStats(id: string): MapPlace | null | undefined {
  const hit = cache.get(id);
  return hit ? hit.place : undefined;
}

export function loadPlaceStats(id: string): Promise<MapPlace | null> {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.place);
  let p = pending.get(id);
  if (!p) {
    p = fetchPlacesByIds([id])
      .then(([x]) => x ?? null)
      .catch(() => hit?.place ?? null)
      .then((x) => {
        cache.set(id, { at: Date.now(), place: x });
        pending.delete(id);
        return x;
      });
    pending.set(id, p);
  }
  return p;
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
