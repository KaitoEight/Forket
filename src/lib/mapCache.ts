import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';

import type { MapPlace } from '@/services/placeService';

// Lưu trên máy góc nhìn bản đồ + các quán vừa tải lần trước → mở tab Bản đồ là thấy ngay,
// rồi mới tải mới ở nền. Đổi cấu trúc dữ liệu thì tăng VERSION (bản cũ tự bị bỏ qua).
const VERSION = 1;
const CAMERA_KEY = 'map:camera';
const PLACES_KEY = 'map:places';
/** Số quán tối đa lưu lại (gần tâm bản đồ nhất) */
export const MAP_CACHE_MAX_PLACES = 300;
// Gom nhiều lần thay đổi liên tiếp thành 1 lần ghi
const WRITE_DELAY_MS = 3000;
// Quán lưu quá lâu thì thôi không hiện (dù sao cũng sẽ tải lại)
const PLACES_MAX_AGE_MS = 14 * 24 * 3600_000;

export type MapCamera = { latitude: number; longitude: number; zoom: number };

type StoredCamera = { v: number } & MapCamera;
type StoredPlaces = { v: number; userId: string; at: number; places: MapPlace[] };

let pendingCamera: MapCamera | null = null;
let pendingPlaces: { userId: string; places: MapPlace[]; center: { lat: number; lng: number } | null } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let appStateHooked = false;
// Lần ghi gần nhất (clearMapCache đợi nó xong rồi mới xoá)
let writing: Promise<void> = Promise.resolve();

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function validCamera(c: Partial<MapCamera> | null | undefined): c is MapCamera {
  return (
    !!c &&
    finite(c.latitude) &&
    finite(c.longitude) &&
    finite(c.zoom) &&
    Math.abs(c.latitude) <= 90 &&
    Math.abs(c.longitude) <= 180 &&
    c.zoom >= 0 &&
    c.zoom <= 22
  );
}

function validPlace(p: Partial<MapPlace> | null | undefined): p is MapPlace {
  return !!p && typeof p.id === 'string' && typeof p.name === 'string' && finite(p.lat) && finite(p.lng);
}

/** Góc nhìn bản đồ lần trước (null = chưa có / hỏng) */
export async function loadMapCamera(): Promise<MapCamera | null> {
  try {
    const raw = await AsyncStorage.getItem(CAMERA_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<StoredCamera>;
    if (c.v !== VERSION || !validCamera(c)) return null;
    return { latitude: c.latitude, longitude: c.longitude, zoom: c.zoom };
  } catch {
    return null;
  }
}

/** Các quán đã lưu của đúng tài khoản này (tài khoản khác → xoá luôn, không hiện) */
export async function loadMapPlaces(userId: string): Promise<MapPlace[]> {
  try {
    const raw = await AsyncStorage.getItem(PLACES_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw) as Partial<StoredPlaces>;
    const stale = data.v !== VERSION || !finite(data.at) || Date.now() - data.at > PLACES_MAX_AGE_MS;
    if (data.userId !== userId || stale || !Array.isArray(data.places)) {
      AsyncStorage.removeItem(PLACES_KEY).catch(() => {});
      return [];
    }
    return data.places.filter(validPlace).map((p) => ({
      ...p,
      tags: Array.isArray(p.tags) ? p.tags : [],
      post_count: Number(p.post_count ?? 0),
      review_count: Number(p.review_count ?? 0),
      avg_rating: p.avg_rating == null ? null : Number(p.avg_rating),
      cover_url: p.cover_url ?? null,
      address: p.address ?? null,
      created_by: p.created_by ?? null,
    }));
  } catch {
    return [];
  }
}

/** Ghi lại góc nhìn (gom lại, ghi sau vài giây) */
export function saveMapCamera(camera: MapCamera) {
  if (!validCamera(camera)) return;
  pendingCamera = camera;
  schedule();
}

/**
 * Ghi lại các quán đang có trên bản đồ (gom lại, ghi sau vài giây).
 * Nhiều hơn MAP_CACHE_MAX_PLACES thì giữ các quán gần `center` nhất.
 */
export function saveMapPlaces(userId: string, places: MapPlace[], center: { lat: number; lng: number } | null) {
  pendingPlaces = { userId, places, center };
  schedule();
}

/** Xoá mọi thứ bản đồ đã lưu trên máy: quán + góc nhìn, kể cả phần đang chờ ghi (đăng xuất, xoá tài khoản) */
export async function clearMapCache(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  pendingCamera = null;
  pendingPlaces = null;
  // Lần ghi đang chạy dở phải xong trước, kẻo ghi lại dữ liệu sau khi đã xoá
  await writing;
  await AsyncStorage.multiRemove([CAMERA_KEY, PLACES_KEY]).catch(() => {});
}

function schedule() {
  hookAppState();
  if (timer) return;
  timer = setTimeout(flush, WRITE_DELAY_MS);
}

// App sắp vào nền → ghi ngay, kẻo bị tắt hẳn trước khi kịp ghi
function hookAppState() {
  if (appStateHooked) return;
  appStateHooked = true;
  AppState.addEventListener('change', (s) => {
    if (s !== 'active') flush();
  });
}

function pickNearest(places: MapPlace[], center: { lat: number; lng: number } | null) {
  if (places.length <= MAP_CACHE_MAX_PLACES || !center) return places.slice(0, MAP_CACHE_MAX_PLACES);
  // Khoảng cách gần đúng (đủ để xếp thứ tự), kinh độ co lại theo vĩ độ
  const k = Math.cos((center.lat * Math.PI) / 180);
  const d = (p: MapPlace) => (p.lat - center.lat) ** 2 + ((p.lng - center.lng) * k) ** 2;
  return [...places].sort((a, b) => d(a) - d(b)).slice(0, MAP_CACHE_MAX_PLACES);
}

function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  const writes: [string, string][] = [];
  if (pendingCamera) {
    const stored: StoredCamera = { v: VERSION, ...pendingCamera };
    writes.push([CAMERA_KEY, JSON.stringify(stored)]);
    pendingCamera = null;
  }
  if (pendingPlaces) {
    const { userId, places, center } = pendingPlaces;
    const stored: StoredPlaces = { v: VERSION, userId, at: Date.now(), places: pickNearest(places, center) };
    writes.push([PLACES_KEY, JSON.stringify(stored)]);
    pendingPlaces = null;
  }
  if (writes.length > 0) {
    writing = AsyncStorage.multiSet(writes).catch((e) => console.warn('Không lưu được bản đồ:', e));
  }
}
