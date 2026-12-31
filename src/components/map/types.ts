import type { Ref } from 'react';

import type { MapPlace } from '@/services/placeService';

export type { MapPlace };

export type LatLng = { latitude: number; longitude: number };

/** Khung bản đồ đang hiển thị (gửi lên mỗi khi người dùng kéo/zoom xong) */
export type MapViewport = {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
  zoom: number;
  /** Đúng điểm giữa màn hình bản đồ */
  centerLat: number;
  centerLng: number;
  /** true = người dùng tự kéo / zoom (không phải do app bay tới) */
  user?: boolean;
};

/** Các lệnh điều khiển bản đồ từ phía React Native */
/** Khoảng chừa ở mép (px) khi căn bản đồ cho vừa nhiều điểm (để thanh tìm kiếm / thẻ quán không che) */
export type MapPadding = { top: number; bottom: number; left: number; right: number };

export type FoodMapHandle = {
  /** Bay tới toạ độ. offsetY > 0: đẩy điểm lên trên (chừa chỗ cho thẻ thông tin) */
  focus: (lat: number, lng: number, zoom?: number, offsetY?: number) => void;
  /** Đặt ngay góc nhìn, không bay (VD: khôi phục góc nhìn lần trước khi mở bản đồ) */
  jump: (lat: number, lng: number, zoom: number) => void;
  /** Căn bản đồ cho vừa mọi điểm (1 điểm → bay tới điểm đó) */
  fit: (points: { lat: number; lng: number }[], padding?: Partial<MapPadding>, maxZoom?: number) => void;
  /** Hiện chấm xanh vị trí người dùng */
  setUser: (lat: number, lng: number) => void;
};

export type FoodMapProps = {
  places: MapPlace[];
  selectedId?: string | null;
  initialCenter?: LatLng;
  initialZoom?: number;
  onSelect?: (placeId: string | null) => void;
  onViewportChange?: (viewport: MapViewport) => void;
  ref?: Ref<FoodMapHandle>;
};

export type MapCommand =
  | { type: 'places'; places: MapPlace[] }
  | { type: 'selected'; id: string | null }
  | { type: 'focus'; lat: number; lng: number; zoom?: number; offsetY?: number }
  | { type: 'jump'; lat: number; lng: number; zoom: number }
  | { type: 'fit'; points: [number, number][]; padding: MapPadding; maxZoom: number }
  | { type: 'user'; lat: number; lng: number };

export type MapEvent =
  | { type: 'ready' }
  /** Không tải được thư viện bản đồ / kiểu bản đồ (mất mạng, CDN lỗi, máy không có WebGL) */
  | { type: 'error' }
  | ({ type: 'viewport' } & MapViewport)
  | { type: 'select'; id: string | null };

export const DEFAULT_CENTER: LatLng = { latitude: 10.7769, longitude: 106.7009 }; // TP.HCM
export const DEFAULT_ZOOM = 15;
