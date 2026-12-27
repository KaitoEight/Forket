import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { fetchPlacesByIds, type MapPlace } from '@/services/placeService';

/**
 * Thông tin các quán theo id (VD: danh sách yêu thích). Chỉ tải những quán chưa có; tải lại mỗi lần màn hình được mở.
 * - `loading` = đang tải mà chưa có quán nào để hiện.
 * - `error` = lần tải gần nhất lỗi và chưa có quán nào để hiện → nơi gọi hiện "Không tải được" + `reload`.
 * Id mà server không trả về (quán đã bị xoá) được nhớ lại để khỏi hỏi lại mỗi lần mở màn hình.
 */
export function usePlacesByIds(ids: ReadonlySet<string>) {
  const [places, setPlaces] = useState<Map<string, MapPlace>>(new Map());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const missingKey = [...ids].filter((id) => !places.has(id) && !gone.has(id)).join(',');
  // Kèm số lần bấm "Thử lại" → tải lại dù danh sách id không đổi
  const requestKey = `${attempt}|${missingKey}`;
  useFocusEffect(
    useCallback(() => {
      let active = true;
      const csv = requestKey.slice(requestKey.indexOf('|') + 1);
      const missing = csv ? csv.split(',') : [];
      if (missing.length === 0) {
        setLoading(false);
        return;
      }
      fetchPlacesByIds(missing)
        .then((list) => {
          if (!active) return;
          setPlaces((prev) => {
            const next = new Map(prev);
            for (const p of list) next.set(p.id, p);
            return next;
          });
          const got = new Set(list.map((p) => p.id));
          const lost = missing.filter((id) => !got.has(id));
          if (lost.length > 0) setGone((prev) => new Set([...prev, ...lost]));
          setFailed(false);
        })
        .catch((e) => {
          console.warn('Không tải được danh sách quán:', e);
          if (active) setFailed(true);
        })
        .finally(() => active && setLoading(false));
      return () => {
        active = false;
      };
    }, [requestKey])
  );

  const reload = useCallback(() => {
    setFailed(false);
    setLoading(true);
    setAttempt((n) => n + 1);
  }, []);

  const rows = [...ids].map((id) => places.get(id)).filter((p): p is MapPlace => !!p);
  const empty = rows.length === 0 && ids.size > 0;
  return { rows, loading: loading && empty, error: failed && empty, reload };
}
