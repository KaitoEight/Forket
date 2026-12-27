import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';

import type { FoodMapProps, MapCommand, MapEvent, MapPadding } from './types';

// Trang bản đồ không báo "ready" sau chừng này → coi như không tải được (CDN treo, mất mạng…)
const READY_TIMEOUT_MS = 20_000;
const FIT_PADDING: MapPadding = { top: 60, bottom: 60, left: 40, right: 40 };
const FIT_MAX_ZOOM = 16;

/**
 * Logic dùng chung cho WebView (native) và iframe (web):
 * xếp hàng lệnh cho tới khi bản đồ sẵn sàng, đồng bộ props → bản đồ,
 * chuyển sự kiện bản đồ → callback, và tải lại trang bản đồ khi lỗi.
 *
 * Trả về `key` để gắn vào WebView / iframe: đổi key = tạo lại trang bản đồ.
 */
export function useMapBridge(
  { places, selectedId = null, onSelect, onViewportChange, ref }: FoodMapProps,
  deliver: (cmd: MapCommand) => void
) {
  const [ready, setReady] = useState(false);
  // Tăng mỗi lần trang bản đồ báo "ready" → gửi lại toàn bộ quán + quán đang chọn (kể cả sau khi tải lại trang)
  const [readyCount, setReadyCount] = useState(0);
  const [failed, setFailed] = useState(false);
  const [key, setKey] = useState(0);
  const pending = useRef<MapCommand[]>([]);
  // Vị trí người dùng gần nhất → vẽ lại chấm xanh khi trang bản đồ được tạo lại
  const lastUser = useRef<MapCommand | null>(null);
  // Góc nhìn gần nhất → trang bản đồ tạo lại mở đúng chỗ cũ, không về vị trí mặc định
  const lastView = useRef<MapCommand | null>(null);

  // Callback mới nhất (để handleRaw giữ nguyên giữa các lần render)
  const handlers = useRef({ onSelect, onViewportChange });
  useEffect(() => {
    handlers.current = { onSelect, onViewportChange };
  });

  const post = (cmd: MapCommand) => {
    if (cmd.type === 'user') lastUser.current = cmd;
    if (ready) deliver(cmd);
    else pending.current.push(cmd);
  };

  useImperativeHandle(ref, () => ({
    focus: (lat, lng, zoom, offsetY) => post({ type: 'focus', lat, lng, zoom, offsetY }),
    jump: (lat, lng, zoom) => post({ type: 'jump', lat, lng, zoom }),
    fit: (points, padding, maxZoom = FIT_MAX_ZOOM) => {
      const list = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
      if (list.length === 0) return;
      post({
        type: 'fit',
        // [kinh độ, vĩ độ] như MapLibre
        points: list.map((p): [number, number] => [p.lng, p.lat]),
        padding: { ...FIT_PADDING, ...padding },
        maxZoom,
      });
    },
    setUser: (lat, lng) => post({ type: 'user', lat, lng }),
  }));

  useEffect(() => {
    if (ready) deliver({ type: 'places', places });
  }, [ready, readyCount, places, deliver]);

  useEffect(() => {
    if (ready) deliver({ type: 'selected', id: selectedId });
  }, [ready, readyCount, selectedId, deliver]);

  // Trang bản đồ im lặng quá lâu → hiện lỗi + nút thử lại
  useEffect(() => {
    if (ready || failed) return;
    const t = setTimeout(() => setFailed(true), READY_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [ready, failed, key]);

  const handleRaw = useCallback(
    (raw: string) => {
      let msg: MapEvent;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      switch (msg.type) {
        case 'ready': {
          const queued = pending.current.splice(0);
          if (lastUser.current && !queued.includes(lastUser.current)) queued.unshift(lastUser.current);
          queued.forEach(deliver);
          setReady(true);
          setReadyCount((n) => n + 1);
          // Mạng chậm: đã báo lỗi vì quá thời gian chờ nhưng rốt cuộc vẫn tải xong → bỏ báo lỗi
          setFailed(false);
          break;
        }
        case 'error':
          setFailed(true);
          break;
        case 'viewport': {
          const { type: _type, ...viewport } = msg;
          lastView.current = {
            type: 'jump',
            lat: (viewport.minLat + viewport.maxLat) / 2,
            lng: (viewport.minLng + viewport.maxLng) / 2,
            zoom: viewport.zoom,
          };
          handlers.current.onViewportChange?.(viewport);
          break;
        }
        case 'select':
          handlers.current.onSelect?.(msg.id);
          break;
      }
    },
    [deliver]
  );

  /** Tạo lại trang bản đồ (bấm "Thử lại", hoặc tiến trình WebView bị hệ điều hành tắt) */
  const reload = useCallback(() => {
    // Trang mới dựng từ vị trí ban đầu → đặt lại góc nhìn cũ trước mọi lệnh khác (gửi ngay khi trang báo "ready")
    const view = lastView.current;
    if (view && !pending.current.includes(view)) pending.current.unshift(view);
    setReady(false);
    setFailed(false);
    setKey((k) => k + 1);
  }, []);

  return { handleRaw, failed, reload, key };
}
