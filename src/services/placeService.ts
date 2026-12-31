import * as Location from 'expo-location';
import { Platform } from 'react-native';

import { requireUserId } from '../lib/auth';
import { cleanText } from '../lib/profanity';
import { GENERIC_ERROR, setupError } from '../lib/setupError';
import { supabase } from '../lib/supabase';

// Chữ có dấu tiếng Việt → lời báo do server (raise exception) hoặc app tự viết, đọc được
const VIETNAMESE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/**
 * Nội dung lỗi đáng cho người dùng xem: lời báo tiếng Việt từ server / app thì giữ,
 * lỗi kỹ thuật (mất mạng, lỗi PostgREST tiếng Anh…) → undefined để nơi gọi chỉ hiện tiêu đề.
 */
export function friendlyError(e: unknown): string | undefined {
  const msg = (e as { message?: unknown } | null)?.message;
  if (typeof msg !== 'string' || !msg || msg === GENERIC_ERROR) return undefined;
  return VIETNAMESE.test(msg) ? msg : undefined;
}

export type CurrentLocation = {
  latitude: number;
  longitude: number;
  /** Sai số GPS (mét) */
  accuracy: number;
  address: string;
  /** true = người dùng tự chọn địa chỉ / quán, không phải vị trí GPS */
  custom?: boolean;
};

export type NearbyPlace = {
  id: string;
  name: string;
  address?: string | null;
  distance_meters: number;
};

export type MapPlace = {
  id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  post_count: number;
  cover_url: string | null;
  avg_rating: number | null;
  review_count: number;
  tags: string[];
  created_by: string | null;
};

export type Bounds = { minLat: number; minLng: number; maxLat: number; maxLng: number };

// ---------- Vị trí ----------

/** Chưa có quyền vị trí. `blocked` = máy không hỏi lại nữa, phải bật trong Cài đặt */
export class LocationPermissionError extends Error {
  constructor(readonly blocked: boolean) {
    super('Cần cấp quyền truy cập vị trí để ghim quán ăn!');
  }
}

type Fix = { latitude: number; longitude: number; accuracy: number | null };

// Trong nhà / tắt định vị, GPS có thể không bao giờ trả lời → quá thời gian này thì báo lỗi
const GPS_TIMEOUT_MS = 20_000;

/**
 * Web: gọi thẳng trình duyệt. Không qua expo-location vì Safari luôn trả lời "chưa hỏi quyền",
 * và lần hỏi của expo-location không có thời gian chờ → có thể treo mãi, bấm nút không thấy gì.
 */
function webPosition(maxAge: number, highAccuracy: boolean): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Không lấy được vị trí'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
      (e) =>
        // 1 = PERMISSION_DENIED: trình duyệt không hỏi lại nữa, phải bật trong cài đặt trang
        reject(e.code === 1 ? new LocationPermissionError(true) : new Error('Không lấy được vị trí')),
      { enableHighAccuracy: highAccuracy, maximumAge: maxAge, timeout: GPS_TIMEOUT_MS }
    );
  });
}

/** Hỏi quyền (nếu cần) rồi lấy vị trí; vị trí vừa có trong `maxAge` ms thì dùng luôn */
async function getFix(opts: { maxAge: number; requiredAccuracy?: number; high: boolean }): Promise<Fix> {
  if (Platform.OS === 'web') return webPosition(opts.maxAge, opts.high);

  const { status, canAskAgain } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') throw new LocationPermissionError(!canAskAgain);

  const last = await Location.getLastKnownPositionAsync({
    maxAge: opts.maxAge,
    requiredAccuracy: opts.requiredAccuracy,
  }).catch(() => null);
  if (last) return last.coords;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const fresh = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: opts.high ? Location.Accuracy.High : Location.Accuracy.Balanced }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Không lấy được vị trí')), GPS_TIMEOUT_MS);
      }),
    ]);
    return fresh.coords;
  } catch (e) {
    console.warn('Không lấy được GPS:', e);
    const on = await Location.hasServicesEnabledAsync().catch(() => true);
    throw new Error(on ? 'Không lấy được vị trí' : 'Máy đang tắt định vị');
  } finally {
    clearTimeout(timer);
  }
}

/** Vị trí nhanh (dùng vị trí gần nhất nếu còn mới) — để căn giữa bản đồ */
export function getQuickPosition() {
  return getFix({ maxAge: 5 * 60_000, high: false });
}

/** Toạ độ GPS chính xác để ghim quán (chưa tra địa chỉ). Vị trí vừa có ≤ 30s, sai số ≤ 50m thì dùng luôn */
export async function getGpsFix() {
  const { latitude, longitude, accuracy } = await getFix({ maxAge: 30_000, requiredAccuracy: 50, high: true });
  return { latitude, longitude, accuracy: accuracy ?? 50 };
}

/**
 * Theo dõi vị trí khi đang mở bản đồ (đi xa ≥ 50m mới báo). Không hỏi quyền: chưa cấp thì bỏ qua.
 * Trả về hàm huỷ.
 */
export function watchUserPosition(onMove: (pos: { latitude: number; longitude: number }) => void) {
  if (Platform.OS === 'web') {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return () => {};
    let prev: { latitude: number; longitude: number } | null = null;
    const id = navigator.geolocation.watchPosition(
      ({ coords: { latitude, longitude } }) => {
        if (prev && distanceMeters(prev.latitude, prev.longitude, latitude, longitude) < 50) return;
        prev = { latitude, longitude };
        onMove(prev);
      },
      () => {}
    );
    return () => navigator.geolocation.clearWatch(id);
  }
  let active = true;
  let sub: { remove: () => void } | null = null;
  Location.getForegroundPermissionsAsync()
    .then(({ status }) => {
      if (!active || status !== 'granted') return null;
      return Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 50 }, (loc) =>
        onMove({ latitude: loc.coords.latitude, longitude: loc.coords.longitude })
      );
    })
    .then((s) => {
      if (!s) return;
      if (active) sub = s;
      else s.remove();
    })
    .catch((e) => console.warn('Không theo dõi được vị trí:', e));
  return () => {
    active = false;
    sub?.remove();
  };
}

/** Địa chỉ của 1 toạ độ (chỉ tra địa chỉ, không đụng GPS / quyền vị trí). Không tra được → null */
export async function getAddress(lat: number, lng: number): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const address = await reverseGeocode(lat, lng);
  return address.trim() || null;
}

async function reverseGeocode(latitude: number, longitude: number) {
  // 1. Geocoder có sẵn trên máy: nhanh, miễn phí, không bị giới hạn lượt gọi (web không có)
  try {
    const [a] = Platform.OS === 'web' ? [] : await Location.reverseGeocodeAsync({ latitude, longitude });
    if (a) {
      if (a.formattedAddress) return a.formattedAddress;
      const street = [a.streetNumber, a.street].filter(Boolean).join(' ');
      const text = [street || a.name, a.district, a.city ?? a.subregion, a.region]
        .filter(Boolean)
        .join(', ');
      if (text) return text;
    }
  } catch (e) {
    // Android chưa có quyền vị trí cũng rơi vào đây
    console.warn('Geocoder trên máy lỗi, dùng OpenStreetMap:', e);
  }

  // 2. Dự phòng: Nominatim (OpenStreetMap)
  try {
    const res = await nominatimFetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=18&accept-language=vi`
    );
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    const data = await res.json();
    return (data.display_name as string) || '';
  } catch (e) {
    console.warn('Không lấy được tên đường tự động:', e);
    return '';
  }
}

// ---------- Quán gần đây ----------

/** Bán kính tìm quán tự giãn theo sai số GPS (trong nhà GPS hay lệch 50–150m) */
export function searchRadiusFor(accuracy: number) {
  return Math.round(Math.min(300, Math.max(100, accuracy * 1.5)));
}

export async function fetchNearbyRecommendations(
  lat: number,
  lng: number,
  radiusMeters = 100
): Promise<NearbyPlace[]> {
  const { data, error } = await supabase.rpc('get_nearby_places', {
    user_lat: lat,
    user_lng: lng,
    radius_meters: radiusMeters,
  });
  if (error) throw error;
  return ((data ?? []) as NearbyPlace[]).sort((a, b) => a.distance_meters - b.distance_meters);
}

/** "Bún Bò  Cô Ba" ≈ "bun bo co ba" — so tên quán không phân biệt dấu/hoa thường */
export function normalizeName(name: string) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Tìm quán trùng tên trong danh sách quán gần đó, tránh ghim 2 lần cùng 1 quán */
export function findDuplicatePlace<T extends { name: string }>(name: string, nearby: T[]) {
  const key = normalizeName(name);
  if (!key) return undefined;
  return nearby.find((p) => {
    const other = normalizeName(p.name);
    if (other === key) return true;
    // "bun bo co ba" ≈ "bun bo co ba hue", nhưng "pho" không trùng "pho ha noi"
    const [short, long] = key.length < other.length ? [key, other] : [other, key];
    return short.length >= 6 && long.includes(short);
  });
}

export async function contributeNewPlace(
  name: string,
  lat: number,
  lng: number,
  address?: string,
  tags: string[] = []
) {
  const userId = await requireUserId();
  // Cú pháp WKT của PostGIS: POINT(kinh_độ vĩ_độ)
  const row: Record<string, unknown> = {
    name: cleanText(name).trim(),
    address: address ? cleanText(address) : address,
    lat,
    lng,
    location: `POINT(${lng} ${lat})`,
    created_by: userId,
  };
  if (tags.length > 0) row.tags = tags;
  let { data, error } = await supabase.from('places').insert(row).select('id, name, address').single();
  // Server chưa có cột tags → lưu quán không kèm tag
  if (error?.code === 'PGRST204' && row.tags) {
    delete row.tags;
    ({ data, error } = await supabase.from('places').insert(row).select('id, name, address').single());
  }

  if (error) throw placesError(error);
  return data as { id: string; name: string; address: string | null };
}

// ---------- Bản đồ ----------

/** Chỉ tải quán trong khung bản đồ đang xem (kèm số ảnh + ảnh mới nhất) */
export async function fetchPlacesInView(b: Bounds, maxResults = 200): Promise<MapPlace[]> {
  const { data, error } = await supabase.rpc('get_places_in_view', {
    min_lat: b.minLat,
    min_lng: b.minLng,
    max_lat: b.maxLat,
    max_lng: b.maxLng,
    max_results: maxResults,
  });
  if (!error) return normalizePlaces(data);

  // Chưa chạy migration get_places_in_view → lọc trực tiếp bảng places
  if (error.code !== 'PGRST202') throw error;
  const fallback = await supabase
    .from('places')
    .select('id, name, address, lat, lng')
    .gte('lat', b.minLat)
    .lte('lat', b.maxLat)
    .gte('lng', b.minLng)
    .lte('lng', b.maxLng)
    .limit(maxResults);
  if (fallback.error) throw fallback.error;
  return (fallback.data ?? []).map((p) => ({
    ...p,
    lat: Number(p.lat),
    lng: Number(p.lng),
    post_count: 0,
    cover_url: null,
    avg_rating: null,
    review_count: 0,
    tags: [],
    created_by: null,
  }));
}

function normalizePlaces(data: unknown): MapPlace[] {
  return ((data ?? []) as MapPlace[]).map((p) => ({
    ...p,
    lat: Number(p.lat),
    lng: Number(p.lng),
    avg_rating: p.avg_rating == null ? null : Number(p.avg_rating),
    review_count: Number(p.review_count ?? 0),
    post_count: Number(p.post_count ?? 0),
    tags: p.tags ?? [],
    created_by: p.created_by ?? null,
  }));
}

const NEEDS_PLACES_SQL =
  'Server chưa bật tính năng này: hãy chạy file SQL 20261112010000_places_tags_search.sql trong Supabase.';

function placesError(e: { code?: string; message?: string }) {
  if (e.code === 'PGRST202') return setupError(NEEDS_PLACES_SQL);
  // Ràng buộc loại quán cũ còn trên server → chặn các loại mới (Karaoke, Quán net…)
  if (e.message?.includes('places_tags_check')) {
    return setupError('Server chưa cập nhật loại quán: chạy file SQL 20261127000000_fix_places_tags_check.sql.');
  }
  return e as Error;
}

/** Tìm quán theo tên trên toàn bộ dữ liệu (không dấu), gần mình trước */
export async function searchPlaces(q: string, near?: { latitude: number; longitude: number } | null) {
  const { data, error } = await supabase.rpc('search_places', {
    q,
    near_lat: near?.latitude ?? null,
    near_lng: near?.longitude ?? null,
    max_results: 20,
  });
  if (error) throw placesError(error);
  return normalizePlaces(data);
}

/** Thông tin đầy đủ (ảnh, điểm, tag) của các quán theo id */
export async function fetchPlacesByIds(ids: string[]): Promise<MapPlace[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase.rpc('get_places_by_ids', { ids });
  if (error) throw placesError(error);
  return normalizePlaces(data);
}

export type PlacePermissions = { is_owner: boolean; can_edit_tags: boolean; can_delete: boolean };

export async function fetchPlacePermissions(placeId: string): Promise<PlacePermissions> {
  const { data, error } = await supabase.rpc('get_place_permissions', { pid: placeId });
  if (error) return { is_owner: false, can_edit_tags: false, can_delete: false };
  return ((data ?? []) as PlacePermissions[])[0] ?? { is_owner: false, can_edit_tags: false, can_delete: false };
}

export async function updatePlace(placeId: string, input: { name: string; address: string | null; tags: string[] }) {
  const { error } = await supabase.rpc('update_place', {
    pid: placeId,
    new_name: cleanText(input.name),
    new_address: input.address ? cleanText(input.address) : input.address,
    new_tags: input.tags,
  });
  if (error) throw placesError(error);
}

// ---------- Giờ mở cửa + mức giá ----------

export type PlaceInfo = { open_hours: string | null; price_level: number | null };

export const PRICE_LEVELS = [
  { level: 1, label: 'Dưới 50k' },
  { level: 2, label: '50–150k' },
  { level: 3, label: '150–300k' },
  { level: 4, label: 'Trên 300k' },
] as const;

export function priceLevelLabel(level: number | null | undefined) {
  return PRICE_LEVELS.find((p) => p.level === level)?.label ?? null;
}

/** Giờ mở cửa + mức giá của quán (chưa chạy SQL → rỗng, không báo lỗi) */
export async function fetchPlaceInfo(placeId: string): Promise<PlaceInfo> {
  const { data, error } = await supabase.rpc('get_place_info', { pid: placeId });
  const row = error ? null : ((data ?? []) as PlaceInfo[])[0];
  return { open_hours: row?.open_hours ?? null, price_level: row?.price_level ?? null };
}

export async function setPlaceInfo(placeId: string, info: PlaceInfo) {
  const { error } = await supabase.rpc('set_place_info', {
    pid: placeId,
    hours: info.open_hours,
    level: info.price_level,
  });
  if (error) {
    if (error.code === 'PGRST202') {
      throw setupError('Server chưa bật giờ mở cửa: hãy chạy file SQL 20261114020000_comments_dishes_hours.sql trong Supabase.');
    }
    throw placesError(error);
  }
}

export async function deletePlace(placeId: string) {
  const { error } = await supabase.rpc('delete_place', { pid: placeId });
  if (error) throw placesError(error);
}

export async function releasePlace(placeId: string) {
  const { error } = await supabase.rpc('release_place', { pid: placeId });
  if (error) throw placesError(error);
}

/** Các quán mà những người này đã check-in (RLS: chỉ người đang chia sẻ hoạt động) → id quán + ai đã đi */
export async function fetchVisitedBy(userIds: string[]) {
  if (userIds.length === 0) return new Map<string, Set<string>>();
  const { data, error } = await supabase
    .from('posts')
    .select('place_id, created_by')
    .in('created_by', userIds)
    .not('place_id', 'is', null)
    // Vượt giới hạn thì giữ các lần check-in mới nhất (không lấy ngẫu nhiên)
    .order('created_at', { ascending: false })
    .limit(2000);
  if (error) throw error;
  const map = new Map<string, Set<string>>();
  for (const row of (data ?? []) as { place_id: string; created_by: string }[]) {
    const set = map.get(row.place_id) ?? new Set<string>();
    set.add(row.created_by);
    map.set(row.place_id, set);
  }
  return map;
}

// Quán tôi đã check-in hoặc đánh giá (cho lọc "Chưa đi"). Giữ trong bộ nhớ theo tài khoản.
let myVisited: { userId: string; at: number; ids: ReadonlySet<string> } | null = null;
let myVisitedPending: { userId: string; promise: Promise<ReadonlySet<string>> } | null = null;
const MY_VISITED_LIMIT = 5000;

/** Bản đã tải gần nhất của quán tôi đã đi (null = chưa tải lần nào trong phiên này) */
export function peekMyVisitedPlaceIds(userId: string | null | undefined): ReadonlySet<string> | null {
  return userId && myVisited?.userId === userId ? myVisited.ids : null;
}

/**
 * Id các quán tôi đã check-in (posts.place_id) hoặc đã đánh giá (reviews.place_id).
 * Bản trong bộ nhớ còn mới hơn `maxAgeMs` thì dùng luôn; đang tải thì dùng chung lượt tải đó.
 */
export async function fetchMyVisitedPlaceIds(maxAgeMs = 60_000): Promise<ReadonlySet<string>> {
  const me = await requireUserId();
  if (myVisited?.userId === me && Date.now() - myVisited.at < maxAgeMs) return myVisited.ids;
  if (myVisitedPending?.userId === me) return myVisitedPending.promise;

  const promise = (async () => {
    const [posts, reviews] = await Promise.all([
      supabase
        .from('posts')
        .select('place_id')
        .eq('created_by', me)
        .not('place_id', 'is', null)
        .order('created_at', { ascending: false })
        .limit(MY_VISITED_LIMIT),
      supabase.from('reviews').select('place_id').eq('user_id', me).limit(MY_VISITED_LIMIT),
    ]);
    if (posts.error) throw posts.error;
    const ids = new Set<string>();
    for (const row of (posts.data ?? []) as { place_id: string | null }[]) if (row.place_id) ids.add(row.place_id);
    // Đánh giá lỗi (hiếm) thì vẫn lọc theo các lần check-in
    if (reviews.error) console.warn('Không tải được quán đã đánh giá:', reviews.error.message);
    else for (const row of (reviews.data ?? []) as { place_id: string | null }[]) if (row.place_id) ids.add(row.place_id);
    myVisited = { userId: me, at: Date.now(), ids };
    return ids as ReadonlySet<string>;
  })();
  myVisitedPending = { userId: me, promise };
  try {
    return await promise;
  } finally {
    if (myVisitedPending?.promise === promise) myVisitedPending = null;
  }
}

export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371e3;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function formatDistance(m: number) {
  return m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`;
}

// ---------- Realtime: bản đồ tự cập nhật ----------

/** Một thay đổi có thể làm đổi thông tin quán: biết quán nào (ảnh / đánh giá mới, sửa) hoặc chỉ biết ảnh nào bị xoá */
export type PlaceChange = { placeId: string } | { deletedPostId: string };

/**
 * Lắng nghe ảnh mới / bị sửa / bị xoá và đánh giá mới / bị sửa. INSERT, UPDATE đã được RLS lọc (chỉ bạn bè).
 * - DELETE của posts (bảng có RLS) chỉ mang khoá chính và không qua RLS → chỉ báo id ảnh;
 *   nơi nhận chỉ xử lý khi đang giữ ảnh đó, id lạ thì bỏ qua (không tải lại).
 * - DELETE của reviews: bỏ qua ở đây, thẻ quán đang mở (PlaceReviews) tự lo.
 * - Bảng places không còn phát realtime (server ẩn created_by) → không nghe sửa quán.
 * Trả về hàm huỷ.
 */
export function subscribeToPlaceChanges(onChange: (change: PlaceChange) => void) {
  const idOf = (row: unknown, key: string) => ((row as Record<string, unknown>)?.[key] as string | undefined) ?? null;
  const channel = supabase
    .channel(`place-changes-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, (payload) => {
      if (payload.eventType === 'DELETE') {
        const deletedPostId = idOf(payload.old, 'id');
        if (deletedPostId) onChange({ deletedPostId });
        return;
      }
      const placeId = idOf(payload.new, 'place_id');
      if (placeId) onChange({ placeId });
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'reviews' }, (payload) => {
      const placeId = idOf(payload.new, 'place_id');
      if (placeId) onChange({ placeId });
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'reviews' }, (payload) => {
      const placeId = idOf(payload.new, 'place_id');
      if (placeId) onChange({ placeId });
    })
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

// ---------- Tìm địa chỉ (để chọn vị trí thủ công khi check-in) ----------

export type AddressSuggestion = {
  id: string;
  /** Tên gọn (tên toà nhà / quán / đường) */
  title: string;
  /** Phần địa chỉ còn lại */
  subtitle: string;
  /** Địa chỉ đầy đủ */
  address: string;
  lat: number;
  lng: number;
};

// Nominatim (OpenStreetMap) cấm gợi ý theo từng chữ gõ và chỉ cho tối đa 1 lượt/giây cho cả app
// → chỉ gọi khi người dùng bấm tìm, và xếp hàng để 2 lượt cách nhau ≥ 1,1 giây.
const NOMINATIM_GAP_MS = 1100;
let nominatimNextAt = 0;

async function nominatimFetch(url: string) {
  const now = Date.now();
  const wait = Math.max(0, nominatimNextAt - now);
  nominatimNextAt = Math.max(now, nominatimNextAt) + NOMINATIM_GAP_MS;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  // Trình duyệt tự gửi Referer và không cho đặt User-Agent; trên điện thoại thì tự xưng tên app
  return fetch(url, Platform.OS === 'web' ? undefined : { headers: { 'User-Agent': 'Forket/1.0' } });
}

// Kết quả đã tìm (theo từ khoá + vùng) → tìm lại cùng địa chỉ không gọi Nominatim nữa
const addressCache = new Map<string, AddressSuggestion[]>();
const ADDRESS_CACHE_MAX = 30;

/**
 * Gợi ý địa chỉ từ OpenStreetMap (Nominatim: miễn phí, không cần API key).
 * Chỉ gọi khi người dùng bấm tìm (không gọi theo từng chữ gõ). Ưu tiên kết quả gần `near`;
 * lỗi mạng → thử geocoder có sẵn trên máy.
 */
export async function searchAddress(
  query: string,
  near?: { latitude: number; longitude: number } | null
): Promise<AddressSuggestion[]> {
  const q = query.trim();
  if (q.length < 3) return [];

  const cacheKey = `${q.toLowerCase()}|${near ? `${near.latitude.toFixed(1)},${near.longitude.toFixed(1)}` : ''}`;
  const cached = addressCache.get(cacheKey);
  if (cached) return cached;

  try {
    const params = new URLSearchParams({
      q,
      format: 'jsonv2',
      limit: '6',
      'accept-language': 'vi',
      countrycodes: 'vn',
    });
    if (near) {
      const d = 0.4; // ~45km quanh vị trí hiện tại (chỉ ưu tiên, không loại kết quả ở xa)
      params.set('viewbox', `${near.longitude - d},${near.latitude + d},${near.longitude + d},${near.latitude - d}`);
    }
    const search = async () => {
      const res = await nominatimFetch(`https://nominatim.openstreetmap.org/search?${params}`);
      if (!res.ok) throw new Error(`Nominatim ${res.status}`);
      return (await res.json()) as {
        place_id: number;
        lat: string;
        lon: string;
        name?: string;
        display_name: string;
      }[];
    };
    let rows = await search();
    // OpenStreetMap thiếu hầu hết số nhà ở Việt Nam ("123/4 Nguyễn Trãi") → tìm theo tên đường, ghép lại số nhà
    const house = rows.length === 0 ? /^(\d[\w/.-]*)\s+(.{3,})$/.exec(q) : null;
    if (house) {
      params.set('q', house[2]);
      rows = await search();
    }
    const list = rows.map((r) => {
      const parts = r.display_name.split(',').map((x) => x.trim());
      const title = r.name || parts[0] || q;
      // Bỏ phần đầu trùng tên, rút gọn còn 4 cụm cho dễ đọc
      const rest = (r.name ? parts.filter((x) => x !== r.name) : parts.slice(1)).slice(0, 4).join(', ');
      return {
        id: String(r.place_id),
        title: house ? `${house[1]} ${title}` : title,
        subtitle: rest,
        address: house ? `${house[1]} ${r.display_name}` : r.display_name,
        lat: parseFloat(r.lat),
        lng: parseFloat(r.lon),
      };
    });
    if (addressCache.size >= ADDRESS_CACHE_MAX) addressCache.delete(addressCache.keys().next().value!);
    addressCache.set(cacheKey, list);
    if (list.length > 0) return list;
  } catch (e) {
    console.warn('Nominatim lỗi, thử geocoder trên máy:', e);
  }

  // Dự phòng: geocoder có sẵn trên máy (chỉ trả toạ độ)
  try {
    const found = await Location.geocodeAsync(q);
    return found.slice(0, 3).map((f, i) => ({
      id: `device-${i}`,
      title: q,
      subtitle: 'Theo bản đồ trên máy',
      address: q,
      lat: f.latitude,
      lng: f.longitude,
    }));
  } catch {
    return [];
  }
}
