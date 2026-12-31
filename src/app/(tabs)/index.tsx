import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import FreeFoodMap, { type FoodMapHandle, type MapViewport } from '@/components/FreeFoodMap';
import { FriendFilterSheet } from '@/components/FriendFilterSheet';
import { IconButton } from '@/components/IconButton';
import { PhotoViewer } from '@/components/PhotoViewer';
import { PlaceEditSheet } from '@/components/PlaceEditSheet';
import { PlaceReviews } from '@/components/PlaceReviews';
import { MustTryButton } from '@/components/MustTryButton';
import { WhatToEatSheet } from '@/components/WhatToEatSheet';
import { useShake } from '@/hooks/useShake';
import { StarRating } from '@/components/StarRating';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import {
  MAX_PLACE_TAGS,
  placeInGroup,
  tagLabel,
  tagsInGroup,
  useCategories,
  type PlaceGroup,
  type PlaceTag,
} from '@/constants/placeTags';
import { colors, radius, shadow, shadowSm, statusBarStyle, type } from '@/constants/theme';
import { useAuth, type Profile } from '@/lib/auth';
import { loadMapCamera, loadMapPlaces, saveMapCamera, saveMapPlaces } from '@/lib/mapCache';
import { fetchFriends } from '@/services/friendService';
import { formatMoney } from '@/lib/money';
import { useMustTryIds } from '@/services/mustTryService';
import {
  deletePlace,
  distanceMeters,
  fetchMyVisitedPlaceIds,
  fetchPlaceInfo,
  fetchPlacePermissions,
  fetchPlacesByIds,
  fetchPlacesInView,
  fetchVisitedBy,
  formatDistance,
  friendlyError,
  priceLevelLabel,
  getQuickPosition,
  normalizeName,
  releasePlace,
  searchPlaces,
  subscribeToPlaceChanges,
  watchUserPosition,
  type Bounds,
  type MapPlace,
  type PlaceInfo,
  type PlacePermissions,
} from '@/services/placeService';
import { formatPricePerPerson, peekPlacePrice, rememberPlacePrice } from '@/services/placeStats';
import { fetchPostsByPlace, timeAgo, useMinuteNow, type PlacePhoto } from '@/services/postService';
import { fetchMyPosts, groupVisits, type VisitedPlace } from '@/services/profileService';
import { appAlert, type AppAlertButton } from '@/lib/appAlert';
import { showLocationError } from '@/lib/locationError';
import { pageMeta } from '@/lib/pageMeta';

export const generateMetadata = pageMeta('Forket');

const MIN_ZOOM = 12; // Phóng xa hơn mức này thì không tải quán (quá nhiều)
const FOCUS_ZOOM = 16;
const CARD_OFFSET = 110; // đẩy quán lên trên để không bị thẻ thông tin che
const MAX_CACHED = 500;
// Mỗi lần tải 1 vùng lấy tối đa chừng này quán (server ưu tiên quán nhiều ảnh nhất)
const VIEW_LIMIT = 200;
// Vùng tải bị cắt (đủ VIEW_LIMIT quán) chỉ coi là "đã tải" khi zoom không lệch quá mức này
const TRUNCATED_ZOOM_SLACK = 1.5;
// Chờ GPS tối đa chừng này trước khi tải quán ở vị trí mặc định
const LOCATE_WAIT_MS = 4000;
// Lọc theo 1 người bạn: chỉ căn bản đồ theo các quán trong bán kính này quanh mình (nếu có), khỏi thu ra cả nước
const FRIEND_FIT_RADIUS_M = 30_000;
// Chừa phía trên khi căn bản đồ (ô tìm kiếm + hàng chip lọc)
const FIT_TOP_SPACE = 130;
// Quay lại tab Bản đồ: danh sách quán tôi đã đi cũ hơn chừng này thì tải lại (có thể vừa check-in)
const MY_VISITED_REFRESH_MS = 10_000;
// Màn hình đủ rộng (tính theo cỡ chữ của máy) mới ghi đủ "Check-in tại đây" trên nút
const WIDE_ACTIONS_MIN_WIDTH = 380;

/** Vùng đã tải: `complete` = server trả ít hơn VIEW_LIMIT quán, tức là đã có đủ mọi quán trong vùng */
type LoadedArea = { bounds: Bounds; zoom: number; complete: boolean };

function paddedBounds(v: Bounds, pad = 0.25): Bounds {
  const dLat = (v.maxLat - v.minLat) * pad;
  const dLng = (v.maxLng - v.minLng) * pad;
  return {
    minLat: v.minLat - dLat,
    maxLat: v.maxLat + dLat,
    minLng: v.minLng - dLng,
    maxLng: v.maxLng + dLng,
  };
}

function contains(outer: Bounds, inner: Bounds) {
  return (
    inner.minLat >= outer.minLat &&
    inner.maxLat <= outer.maxLat &&
    inner.minLng >= outer.minLng &&
    inner.maxLng <= outer.maxLng
  );
}

function inBounds(b: Bounds, p: { lat: number; lng: number }) {
  return p.lat >= b.minLat && p.lat <= b.maxLat && p.lng >= b.minLng && p.lng <= b.maxLng;
}

export default function MapScreen() {
  const insets = useSafeAreaInsets();
  const { height: windowHeight, width: windowWidth, fontScale } = useWindowDimensions();
  const { session, profile } = useAuth();
  const meId = session?.user.id;
  const params = useLocalSearchParams<{
    focusPlace?: string;
    lat?: string;
    lng?: string;
    review?: string;
    reviewId?: string;
    /** Lọc bản đồ theo đúng 1 người bạn (đi từ trang cá nhân của họ) */
    friend?: string;
  }>();
  // Đi từ hồ sơ → "Xem / Sửa đánh giá": mở thẻ quán rồi cuộn tới phần đánh giá (và mở ô sửa).
  // n: mỗi lần đi tới là 1 số mới → kể cả thẻ quán đó đang mở sẵn vẫn mở ô sửa / cuộn lại được
  const [reviewIntent, setReviewIntent] = useState<{ placeId: string; editId: string | null; n: number } | null>(null);
  const cardScroll = useRef<ScrollViewInstance>(null);

  const [cardHeight, setCardHeight] = useState(0);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const mapRef = useRef<FoodMapHandle>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedBounds = useRef<LoadedArea[]>([]);
  const viewport = useRef<Bounds | null>(null);
  // Người dùng đã tự kéo bản đồ / mở quán → đừng tự bay về vị trí GPS nữa
  const userMovedRef = useRef(false);
  // Chưa có GPS: giữ lại vùng đầu tiên (vị trí mặc định), có GPS rồi mới tải để khỏi tải nhầm chỗ
  const locateGate = useRef<{ open: boolean; pending: MapViewport | null }>({ open: false, pending: null });
  // Mở bản đồ tức thì: góc nhìn + quán của lần trước (lưu trên máy), rồi mới tải mới ở nền
  const cameraRestoreDone = useRef(false); // đã thử khôi phục góc nhìn → từ giờ mới ghi lại góc nhìn
  const cameraRestored = useRef(false); // đã đặt bản đồ về góc nhìn lần trước
  const gpsFocused = useRef(false); // đã bay tới vị trí GPS → khôi phục về muộn thì thôi
  const lastView = useRef<MapViewport | null>(null);
  // Quán lấy từ bộ nhớ máy mà server chưa xác nhận còn hay mất
  const unverifiedIds = useRef<Set<string>>(new Set());

  const [placesById, setPlacesById] = useState<Map<string, MapPlace>>(new Map());
  const [loading, setLoading] = useState(false);
  const [tooFar, setTooFar] = useState(false);
  const [userPos, setUserPos] = useState<{ latitude: number; longitude: number } | null>(null);

  const [selected, setSelected] = useState<MapPlace | null>(null);
  const [photos, setPhotos] = useState<PlacePhoto[]>([]);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [perm, setPerm] = useState<PlacePermissions | null>(null);
  const [info, setInfo] = useState<PlaceInfo | null>(null);
  // Giá mỗi người (trung vị giá các lần check-in gần đây) của quán đang mở; null = chưa đủ dữ liệu
  const [price, setPrice] = useState<{ placeId: string; value: number | null } | null>(null);
  const [editing, setEditing] = useState(false);
  const [eatOpen, setEatOpen] = useState(false);
  const [locating, setLocating] = useState(false);

  // ---------- Tìm kiếm ----------
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  // Kết quả kèm từ khoá đã tìm: kết quả về trễ của từ khoá cũ không đè lên, Enter không mở nhầm quán
  const [found, setFound] = useState<{ q: string; list: MapPlace[]; error: string | null }>({ q: '', list: [], error: null });
  const [searching, setSearching] = useState(false);
  const [myVisits, setMyVisits] = useState<VisitedPlace[] | null>(null);

  // ---------- Bộ lọc ----------
  const [group, setGroup] = useState<PlaceGroup | null>(null);
  // Nhiều loại con cùng lúc (VD: Cà phê + Trà sữa) → quán khớp BẤT KỲ loại nào
  const [subTags, setSubTags] = useState<string[]>([]);
  const [onlyPhotos, setOnlyPhotos] = useState(false);
  const [onlyTop, setOnlyTop] = useState(false);
  const [onlyFav, setOnlyFav] = useState(false);
  const [people, setPeople] = useState<string[]>([]);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [friends, setFriends] = useState<Profile[]>([]);
  const [visitedBy, setVisitedBy] = useState<Map<string, Set<string>> | null>(null);
  const [visitedLoading, setVisitedLoading] = useState(false);
  // "Chưa đi": ẩn quán tôi đã check-in hoặc đã đánh giá
  const [onlyNew, setOnlyNew] = useState(false);
  const [myVisited, setMyVisited] = useState<ReadonlySet<string> | null>(null);
  const [myVisitedLoading, setMyVisitedLoading] = useState(false);

  const categories = useCategories();
  const favIds = useMustTryIds();

  // Chiều cao bàn phím: thu thẻ quán cho vừa phần màn hình còn lại khi đang gõ đánh giá
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (e) => setKeyboardHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // Lắc máy → "Hôm nay ăn gì?" (chỉ khi tab Bản đồ đang mở, không có bảng nào đè lên và không đang gõ)
  const focused = useIsFocused();
  useShake(
    () => setEatOpen(true),
    focused && !eatOpen && !searchOpen && !editing && !peopleOpen && viewerIndex === null && keyboardHeight === 0
  );
  const places = useMemo(() => [...placesById.values()], [placesById]);

  // Bản mới nhất của vài giá trị, để đọc trong callback realtime / khi dọn bớt quán khỏi bộ nhớ
  const selectedIdRef = useRef<string | null>(null);
  const placesRef = useRef<Map<string, MapPlace>>(placesById);
  const photosRef = useRef<PlacePhoto[]>([]);
  const favIdsRef = useRef<ReadonlySet<string>>(favIds);
  const visitedByRef = useRef<Map<string, Set<string>> | null>(null);
  const userPosRef = useRef<{ latitude: number; longitude: number } | null>(null);
  useEffect(() => {
    selectedIdRef.current = selected?.id ?? null;
  }, [selected?.id]);
  useEffect(() => {
    placesRef.current = placesById;
  }, [placesById]);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => {
    favIdsRef.current = favIds;
  }, [favIds]);
  useEffect(() => {
    visitedByRef.current = visitedBy;
  }, [visitedBy]);
  useEffect(() => {
    userPosRef.current = userPos;
  }, [userPos]);

  // Có ảnh / đánh giá mới → cập nhật ngay marker, thẻ quán, ảnh và điểm sao
  useEffect(() => {
    const pending = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const flush = async () => {
      timer = null;
      const wanted = new Set(pending);
      pending.clear();
      if (wanted.size === 0) return;

      try {
        const fresh = await fetchPlacesByIds([...wanted]);
        if (cancelled) return;
        const known = new Set(placesRef.current.keys());
        const view = viewport.current;
        const keep: MapPlace[] = [];
        const drop = new Set<string>();
        for (const p of fresh) {
          const empty = p.post_count === 0 && p.review_count === 0;
          if (empty) drop.add(p.id); // không còn ảnh / đánh giá nào → ẩn khỏi bản đồ
          else if (known.has(p.id) || (view && inBounds(view, p))) keep.push(p); // quán mới trong vùng đang xem
        }
        if (keep.length > 0) addPlaces(keep);
        if (drop.size > 0) {
          setPlacesById((prev) => {
            const next = new Map(prev);
            drop.forEach((id) => next.delete(id));
            return next;
          });
        }
        // Thẻ quán đang mở: cập nhật thông tin + tải lại ảnh
        const open = fresh.find((p) => p.id === selectedIdRef.current);
        if (open) {
          setSelected((cur) => (cur && cur.id === open.id ? { ...cur, ...open } : cur));
          fetchPostsByPlace(open.id)
            .then((list) => {
              if (cancelled || selectedIdRef.current !== open.id) return;
              setPhotos(list);
              setPrice({ placeId: open.id, value: rememberPlacePrice(open.id, list.map((ph) => ph.price)) });
            })
            .catch(() => {});
        }
      } catch (e) {
        console.warn('Không cập nhật được bản đồ:', e);
      }
    };

    const unsubscribe = subscribeToPlaceChanges((change) => {
      let placeId: string | null;
      if ('placeId' in change) placeId = change.placeId;
      else {
        // Ảnh bị xoá (sự kiện chỉ có id ảnh): chỉ xử lý khi đó là ảnh của quán đang mở thẻ, id lạ thì bỏ qua
        const open = selectedIdRef.current;
        const deleted = change.deletedPostId;
        if (!open || !photosRef.current.some((ph) => ph.id === deleted)) return;
        setPhotos((cur) => cur.filter((ph) => ph.id !== deleted));
        placeId = open;
      }
      if (!placeId) return;
      pending.add(placeId);
      if (!timer) timer = setTimeout(flush, 700);
    });
    return () => {
      cancelled = true;
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, []);

  const visiblePlaces = useMemo(
    () =>
      places.filter((p) => {
        if (visitedBy && !visitedBy.has(p.id)) return false;
        if (subTags.length > 0) {
          if (!subTags.some((t) => p.tags.includes(t))) return false;
        } else if (group && !placeInGroup(p.tags, group)) return false;
        if (onlyPhotos && p.post_count === 0) return false;
        if (onlyTop && (p.avg_rating ?? 0) < 4) return false;
        if (onlyFav && !favIds.has(p.id)) return false;
        if (onlyNew && myVisited?.has(p.id)) return false;
        return true;
      }),
    [places, visitedBy, group, subTags, onlyPhotos, onlyTop, onlyFav, favIds, onlyNew, myVisited]
  );

  /** Bỏ hẳn các quán khỏi bản đồ (đã bị xoá / không còn xem được) */
  const dropPlaces = (ids: ReadonlySet<string>) => {
    if (ids.size === 0) return;
    setPlacesById((prev) => {
      if (![...ids].some((id) => prev.has(id))) return prev;
      const next = new Map(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  };

  /**
   * Vừa tải mới 1 vùng: quán lấy từ bộ nhớ máy có trong kết quả → đã được xác nhận.
   * Vùng tải đủ hết (không bị cắt) mà thiếu quán cũ nằm trong vùng → quán đó đã mất, bỏ khỏi bản đồ.
   */
  const confirmCached = (fresh: MapPlace[], completeArea: Bounds | null) => {
    const pending = unverifiedIds.current;
    if (pending.size === 0) return;
    fresh.forEach((p) => pending.delete(p.id));
    if (!completeArea) return;
    const gone = new Set<string>();
    for (const id of pending) {
      const p = placesRef.current.get(id);
      if (p && inBounds(completeArea, p)) gone.add(id);
    }
    gone.forEach((id) => pending.delete(id));
    dropPlaces(gone);
  };

  /** Hỏi server 1 lượt về các quán vừa lấy từ bộ nhớ máy: còn thì cập nhật, mất / không còn xem được thì bỏ */
  const verifyCached = (ids: string[]) => {
    if (ids.length === 0) return;
    fetchPlacesByIds(ids)
      .then((list) => {
        const got = new Map(list.map((p) => [p.id, p]));
        const keep: MapPlace[] = [];
        const gone = new Set<string>();
        for (const id of ids) {
          // Đã được 1 lượt tải vùng xác nhận / bỏ rồi, hoặc đã bị dọn khỏi bộ nhớ
          if (!unverifiedIds.current.has(id)) continue;
          unverifiedIds.current.delete(id);
          if (!placesRef.current.has(id)) continue;
          const p = got.get(id);
          if (!p || (p.post_count === 0 && p.review_count === 0)) gone.add(id);
          else keep.push(p);
        }
        addPlaces(keep);
        dropPlaces(gone);
      })
      // Mất mạng: vẫn hiện quán đã lưu, lượt tải vùng sau sẽ xác nhận lại
      .catch((e) => console.warn('Không kiểm tra được quán đã lưu:', e));
  };

  const addPlaces = (list: MapPlace[]) => {
    if (list.length === 0) return;
    setPlacesById((prev) => {
      const next = new Map(prev);
      for (const p of list) next.set(p.id, p);
      if (next.size <= MAX_CACHED) return next;
      // Quá nhiều quán trong bộ nhớ → chỉ giữ quán quanh vùng đang xem, quán vừa thêm, quán đang mở,
      // quán Yêu thích và quán đang lọc theo bạn bè; bỏ phần còn lại (không xoá trắng cả bản đồ)
      const view = viewport.current;
      const keepBox = view ? paddedBounds(view, 0.5) : null;
      const added = new Set(list.map((p) => p.id));
      const fav = favIdsRef.current;
      const visited = visitedByRef.current;
      for (const [id, p] of next) {
        if (added.has(id) || id === selectedIdRef.current || fav.has(id) || visited?.has(id)) continue;
        if (keepBox && inBounds(keepBox, p)) continue;
        next.delete(id);
      }
      // Vùng đã tải mà nằm ngoài phần giữ lại thì coi như chưa tải → kéo tới đó sẽ tải lại
      loadedBounds.current = keepBox ? loadedBounds.current.filter((a) => contains(keepBox, a.bounds)) : [];
      return next;
    });
  };

  const openLocateGate = () => {
    const gate = locateGate.current;
    if (gate.open) return;
    gate.open = true;
    const region = gate.pending;
    gate.pending = null;
    if (region) loadRegion(region);
  };

  // Căn bản đồ về vị trí hiện tại khi mở
  useEffect(() => {
    let cancelled = false;
    // Góc nhìn lần trước (đọc từ máy, rất nhanh) → đặt ngay để khỏi thấy vị trí mặc định
    loadMapCamera().then((cam) => {
      if (cancelled) return;
      // Người dùng đã tự kéo / mở quán, hoặc GPS đã bay tới → không giật bản đồ về chỗ cũ
      if (cam && !userMovedRef.current && !gpsFocused.current) {
        mapRef.current?.jump(cam.latitude, cam.longitude, cam.zoom);
        cameraRestored.current = true;
      }
      cameraRestoreDone.current = true;
    });
    // GPS chậm quá thì cứ tải quán ở chỗ bản đồ đang đứng
    const waitTimer = setTimeout(openLocateGate, LOCATE_WAIT_MS);
    getQuickPosition()
      .then((c) => {
        if (cancelled) return;
        setUserPos({ latitude: c.latitude, longitude: c.longitude });
        mapRef.current?.setUser(c.latitude, c.longitude);
        // Góc nhìn lần trước đã chứa vị trí hiện tại → giữ nguyên (cả mức zoom), khỏi bay
        const view = lastView.current;
        const alreadyHere = cameraRestored.current && !!view && inBounds(view, { lat: c.latitude, lng: c.longitude });
        // Người dùng đã tự kéo bản đồ / mở quán trong lúc chờ GPS → không kéo họ đi chỗ khác
        if (!params.focusPlace && !params.friend && !userMovedRef.current && !alreadyHere) {
          mapRef.current?.focus(c.latitude, c.longitude, FOCUS_ZOOM);
          gpsFocused.current = true;
          locateGate.current.pending = null; // sắp bay tới vị trí thật → khỏi tải vùng mặc định
        }
      })
      .catch((e) => console.warn('Không lấy được vị trí:', e))
      .finally(() => {
        clearTimeout(waitTimer);
        if (!cancelled) openLocateGate();
      });
    fetchFriends()
      .then((f) => !cancelled && setFriends(f))
      .catch(() => {});
    return () => {
      cancelled = true;
      clearTimeout(waitTimer);
      if (debounce.current) clearTimeout(debounce.current);
    };
    // Chỉ chạy 1 lần khi mở bản đồ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Quán của lần trước (đúng tài khoản này) → hiện ngay, rồi hỏi server xem quán nào còn / mất
  useEffect(() => {
    if (!meId) return;
    let cancelled = false;
    loadMapPlaces(meId).then((cached) => {
      if (cancelled || cached.length === 0) return;
      // Quán đã có bản mới tải từ server thì giữ bản mới
      const add = cached.filter((p) => !placesRef.current.has(p.id));
      if (add.length === 0) return;
      add.forEach((p) => unverifiedIds.current.add(p.id));
      setPlacesById((prev) => {
        const next = new Map(prev);
        for (const p of add) if (!next.has(p.id)) next.set(p.id, p);
        return next;
      });
      verifyCached(add.map((p) => p.id));
    });
    return () => {
      cancelled = true;
    };
    // Chỉ đọc lại khi đổi tài khoản
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meId]);

  // Lưu lại quán đang có (gom lại, ghi sau vài giây) cho lần mở sau
  useEffect(() => {
    if (!meId || placesById.size === 0) return;
    const v = lastView.current;
    saveMapPlaces(meId, [...placesById.values()], v ? { lat: (v.minLat + v.maxLat) / 2, lng: (v.minLng + v.maxLng) / 2 } : null);
  }, [meId, placesById]);

  // Đang mở tab Bản đồ → theo dõi vị trí (chấm xanh, khoảng cách, "Gần tôi" luôn mới); rời tab thì thôi.
  // Bắt đầu khi đã lấy được vị trí 1 lần (tức là đã có quyền), không tự hỏi quyền.
  const hasLocation = userPos !== null;
  useFocusEffect(
    useCallback(() => {
      if (!hasLocation) return;
      return watchUserPosition((pos) => {
        setUserPos(pos);
        mapRef.current?.setUser(pos.latitude, pos.longitude);
      });
    }, [hasLocation])
  );

  // Android: nút Back đóng ô tìm kiếm / thẻ quán trước, chưa thoát app ngay
  const hasSelected = !!selected;
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (searchOpen) {
          setSearchOpen(false);
          Keyboard.dismiss();
          return true;
        }
        if (hasSelected) {
          selectedIdRef.current = null;
          setSelected(null);
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [searchOpen, hasSelected])
  );

  // Mở quán từ nơi khác (hồ sơ bạn bè, chat…) → bay tới và mở thẻ quán
  useEffect(() => {
    const id = params.focusPlace;
    if (!id) return;
    const lat = Number(params.lat);
    const lng = Number(params.lng);
    const review = params.review;
    const reviewId = params.reviewId;
    userMovedRef.current = true;
    if (Number.isFinite(lat) && Number.isFinite(lng)) mapRef.current?.focus(lat, lng, FOCUS_ZOOM, CARD_OFFSET);
    fetchPlacesByIds([id])
      .then(([p]) => {
        if (!p) return;
        setReviewIntent(
          review ? { placeId: id, editId: review === 'edit' ? (reviewId ?? 'new') : null, n: Date.now() } : null
        );
        addPlaces([p]);
        openPlace(p);
      })
      .catch((e) => console.warn('Không mở được quán:', e));
    router.setParams({ focusPlace: undefined, lat: undefined, lng: undefined, review: undefined, reviewId: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.focusPlace]);

  // Có yêu cầu xem đánh giá và thẻ quán đó đã mở → cuộn xuống phần đánh giá
  const intentPlace = reviewIntent?.placeId;
  const intentN = reviewIntent?.n;
  const openedId = selected?.id;
  useEffect(() => {
    if (!intentPlace || intentPlace !== openedId) return;
    const t = setTimeout(() => cardScroll.current?.scrollToEnd({ animated: true }), 700);
    return () => clearTimeout(t);
  }, [intentPlace, intentN, openedId]);

  // Tìm quán trên toàn bộ dữ liệu (đợi ngừng gõ 300ms). Gõ tiếp thì bỏ kết quả của lượt tìm cũ.
  useEffect(() => {
    const q = query.trim();
    // Ô trống → bảng hiện "đi gần đây" thay vì kết quả, khỏi xoá kết quả cũ
    if (!q) return;
    let cancelled = false;
    const t = setTimeout(() => {
      setSearching(true);
      searchPlaces(q, userPosRef.current)
        .then((list) => !cancelled && setFound({ q, list, error: null }))
        .catch((e) => !cancelled && setFound({ q, list: [], error: friendlyError(e) ?? 'Không tìm được' }))
        .finally(() => !cancelled && setSearching(false));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
      setSearching(false);
    };
  }, [query]);

  /** Căn bản đồ cho vừa các quán; quán rải khắp nơi thì chỉ lấy các quán quanh mình (nếu có) */
  const fitPlaces = (list: MapPlace[]) => {
    if (list.length === 0) return;
    const v = viewport.current ?? lastView.current;
    const ref =
      userPosRef.current ?? (v ? { latitude: (v.minLat + v.maxLat) / 2, longitude: (v.minLng + v.maxLng) / 2 } : null);
    const near = ref
      ? list.filter((p) => distanceMeters(ref.latitude, ref.longitude, p.lat, p.lng) <= FRIEND_FIT_RADIUS_M)
      : [];
    mapRef.current?.fit(near.length > 0 ? near : list, { top: insets.top + FIT_TOP_SPACE, bottom: 48, left: 48, right: 48 });
  };

  // Lọc theo người: tải danh sách quán họ đã đi (trên toàn bản đồ, không chỉ vùng đang xem)
  const peopleRequest = useRef(0);
  // Danh sách người đang áp dụng lọc (đóng bảng chọn mà không đổi gì thì khỏi tải lại)
  const appliedPeople = useRef('');
  /** fit: căn bản đồ cho vừa các quán của họ (đi từ trang cá nhân của 1 người bạn) */
  const applyPeople = (ids: string[], opts?: { fit?: boolean }) => {
    setPeople(ids);
    const key = [...ids].sort().join(',');
    if (key === appliedPeople.current && !opts?.fit) return;
    appliedPeople.current = key;
    const req = ++peopleRequest.current;
    const stale = () => req !== peopleRequest.current;
    if (ids.length === 0) {
      setVisitedBy(null);
      setVisitedLoading(false);
      return;
    }
    setVisitedLoading(true);
    (async () => {
      try {
        const map = await fetchVisitedBy(ids);
        if (stale()) return;
        const missing = [...map.keys()].filter((id) => !placesById.has(id));
        const fetched = await fetchPlacesByIds(missing);
        if (stale()) return;
        addPlaces(fetched);
        setVisitedBy(map);
        const all = [...[...map.keys()].map((id) => placesById.get(id)).filter(Boolean), ...fetched] as MapPlace[];
        if (opts?.fit) {
          fitPlaces(all);
          return;
        }
        // Không quán nào trong vùng đang xem → bay tới quán gần nhất trong danh sách
        const v = viewport.current;
        if (all.length > 0 && v && !all.some((p) => inBounds(v, p))) {
          const ref = userPos ?? { latitude: all[0].lat, longitude: all[0].lng };
          const nearest = [...all].sort(
            (a, b) =>
              distanceMeters(ref.latitude, ref.longitude, a.lat, a.lng) -
              distanceMeters(ref.latitude, ref.longitude, b.lat, b.lng)
          )[0];
          mapRef.current?.focus(nearest.lat, nearest.lng, 14);
        }
      } catch (e) {
        if (stale()) return;
        // Lần sau chọn lại đúng những người này vẫn thử tải lại
        appliedPeople.current = '';
        appAlert('Không lọc được', friendlyError(e));
      } finally {
        if (!stale()) setVisitedLoading(false);
      }
    })();
  };

  // Đi từ trang cá nhân của 1 người bạn → chỉ hiện quán người đó đã đi, căn bản đồ cho vừa các quán đó
  useEffect(() => {
    const id = params.friend;
    if (!id) return;
    // Không để GPS / góc nhìn lần trước kéo bản đồ đi chỗ khác
    userMovedRef.current = true;
    router.setParams({ friend: undefined });
    // Đổi bộ lọc ngay sau lượt hiệu ứng này (không huỷ khi param bị xoá: chính hiệu ứng này xoá nó)
    Promise.resolve().then(() => {
      // Đóng ô tìm kiếm / thẻ quán đang mở để thấy hết các quán
      setSearchOpen(false);
      openPlace(null);
      applyPeople([id], { fit: true });
    });
    // Chỉ chạy khi có yêu cầu mới
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.friend]);

  // ---------- "Chưa đi": quán tôi đã check-in / đánh giá ----------
  const myVisitedRequest = useRef(0);
  const onlyNewRef = useRef(false);
  useEffect(() => {
    onlyNewRef.current = onlyNew;
  }, [onlyNew]);

  /** quiet: tải lại ở nền (đang có danh sách cũ) → không hiện đang tải, lỗi thì giữ danh sách cũ */
  const loadMyVisited = useCallback((quiet: boolean) => {
    const req = ++myVisitedRequest.current;
    if (!quiet) setMyVisitedLoading(true);
    fetchMyVisitedPlaceIds(MY_VISITED_REFRESH_MS)
      .then((ids) => {
        if (req === myVisitedRequest.current) setMyVisited(ids);
      })
      .catch((e) => {
        if (req !== myVisitedRequest.current) return;
        console.warn('Không tải được quán đã đi:', e);
        // Tải ở nền, hoặc người dùng đã tắt lọc trong lúc chờ → im lặng
        if (quiet || !onlyNewRef.current) return;
        setOnlyNew(false);
        appAlert('Không lọc được');
      })
      .finally(() => {
        if (req === myVisitedRequest.current) setMyVisitedLoading(false);
      });
  }, []);

  const setNewFilter = (on: boolean) => {
    setOnlyNew(on);
    if (on) loadMyVisited(myVisited !== null);
    // Tắt lọc → thôi hiện "đang tải" (lượt tải dở vẫn được giữ kết quả cho lần bật sau)
    else setMyVisitedLoading(false);
  };

  // Quay lại tab Bản đồ (VD: vừa check-in xong) → cập nhật danh sách quán đã đi
  useFocusEffect(
    useCallback(() => {
      if (onlyNewRef.current) loadMyVisited(true);
    }, [loadMyVisited])
  );

  // Lần tải "Đã đi gần đây" gần nhất: mở lại ô tìm sau chừng này thì tải lại (có thể vừa check-in quán mới)
  const visitsLoadedAt = useRef(0);
  const openSearch = () => {
    setSearchOpen(true);
    if (myVisits !== null && Date.now() - visitsLoadedAt.current < 60_000) return;
    visitsLoadedAt.current = Date.now();
    // Trong lúc chờ vẫn hiện danh sách cũ
    fetchMyPosts()
      .then((posts) => setMyVisits(groupVisits(posts)))
      .catch(() => setMyVisits((cur) => cur ?? []));
  };

  const openPeople = () => {
    setPeopleOpen(true);
    // Bạn bè có thể vừa thay đổi (kết bạn / huỷ kết bạn) → tải lại danh sách
    fetchFriends()
      .then(setFriends)
      .catch(() => {});
  };

  const closeSearch = () => {
    setSearchOpen(false);
    Keyboard.dismiss();
  };

  const pickResult = (p: MapPlace) => {
    addPlaces([p]);
    closeSearch();
    openPlace(p);
  };

  const pickVisited = async (v: VisitedPlace) => {
    closeSearch();
    userMovedRef.current = true;
    mapRef.current?.focus(v.lat, v.lng, FOCUS_ZOOM, CARD_OFFSET);
    const cached = placesById.get(v.id);
    if (cached) return openPlace(cached);
    try {
      const [p] = await fetchPlacesByIds([v.id]);
      if (p) {
        addPlaces([p]);
        openPlace(p);
      }
    } catch (e) {
      console.warn('Không mở được quán:', e);
    }
  };

  const loadRegion = async (region: MapViewport) => {
    viewport.current = paddedBounds(region, 0);
    if (region.zoom < MIN_ZOOM) {
      setTooFar(true);
      return;
    }
    setTooFar(false);

    // Vùng này đã tải rồi → khỏi gọi lại server. Lần tải trước bị cắt (server chỉ trả quán nhiều ảnh nhất)
    // mà giờ đã phóng to hơn hẳn → tải lại để hiện cả quán ít ảnh trong khu vực nhỏ hơn này
    const view = paddedBounds(region, 0);
    const covered = loadedBounds.current.some(
      (a) => contains(a.bounds, view) && (a.complete || region.zoom - a.zoom < TRUNCATED_ZOOM_SLACK)
    );
    if (covered) return;

    const bounds = paddedBounds(region);
    setLoading(true);
    try {
      const list = await fetchPlacesInView(bounds, VIEW_LIMIT);
      const complete = list.length < VIEW_LIMIT;
      loadedBounds.current = [...loadedBounds.current.slice(-9), { bounds, zoom: region.zoom, complete }];
      addPlaces(list);
      confirmCached(list, complete ? bounds : null);
    } catch (e) {
      console.warn('Không tải được quán:', e);
    } finally {
      setLoading(false);
    }
  };

  const onViewportChange = (region: MapViewport) => {
    if (region.user) userMovedRef.current = true;
    lastView.current = region;
    // Ghi lại góc nhìn cho lần mở sau (sau khi đã thử khôi phục, để vị trí mặc định lúc mới mở không đè lên)
    if (cameraRestoreDone.current) {
      saveMapCamera({
        latitude: (region.minLat + region.maxLat) / 2,
        longitude: (region.minLng + region.maxLng) / 2,
        zoom: region.zoom,
      });
    }
    if (debounce.current) clearTimeout(debounce.current);
    // Chưa có GPS và người dùng chưa đụng vào bản đồ → đợi (sắp bay tới vị trí thật)
    if (!locateGate.current.open && !userMovedRef.current) {
      locateGate.current.pending = region;
      return;
    }
    debounce.current = setTimeout(() => loadRegion(region), 350);
  };

  function openPlace(place: MapPlace | null) {
    // Ghi ngay (không đợi effect) để kết quả về trễ của quán mở trước biết mình đã cũ
    selectedIdRef.current = place?.id ?? null;
    setSelected(place);
    setPhotos([]);
    setPhotosLoading(false);
    setPerm(null);
    setInfo(null);
    // Giá mỗi người đã tính lần trước → hiện ngay, tải ảnh xong thì tính lại
    const knownPrice = place ? peekPlacePrice(place.id) : undefined;
    setPrice(place && knownPrice !== undefined ? { placeId: place.id, value: knownPrice } : null);
    // Mở quán khác → bỏ yêu cầu "xem đánh giá" cũ (để khỏi tự cuộn khi mở lại quán đó)
    setReviewIntent((cur) => (cur && cur.placeId === place?.id ? cur : null));
    if (!place) return;

    userMovedRef.current = true;
    const stillOpen = () => selectedIdRef.current === place.id;
    mapRef.current?.focus(place.lat, place.lng, FOCUS_ZOOM, CARD_OFFSET);
    fetchPlacePermissions(place.id).then((p) => stillOpen() && setPerm(p));
    fetchPlaceInfo(place.id).then((i) => stillOpen() && setInfo(i));
    if (place.post_count === 0) return;

    setPhotosLoading(true);
    fetchPostsByPlace(place.id)
      .then((list) => {
        if (!stillOpen()) return;
        setPhotos(list);
        setPrice({ placeId: place.id, value: rememberPlacePrice(place.id, list.map((ph) => ph.price)) });
      })
      .catch((e) => console.warn('Không tải được ảnh của quán:', e))
      .finally(() => stillOpen() && setPhotosLoading(false));
  }

  const checkInHere = (p: MapPlace) => router.push({ pathname: '/camera', params: { placeId: p.id, placeName: p.name } });

  const selectPlace = (placeId: string | null) => {
    if (searchOpen) closeSearch();
    openPlace(placeId ? (placesById.get(placeId) ?? null) : null);
  };

  const patchPlace = (placeId: string, patch: Partial<MapPlace>) => {
    setSelected((cur) => (cur?.id === placeId ? { ...cur, ...patch } : cur));
    setPlacesById((prev) => {
      const p = prev.get(placeId);
      if (!p) return prev;
      const next = new Map(prev);
      next.set(placeId, { ...p, ...patch });
      return next;
    });
  };

  // Có đánh giá mới → cập nhật điểm trên thẻ quán và dữ liệu marker
  const updateRating = (placeId: string, avg: number | null, count: number) =>
    patchPlace(placeId, { avg_rating: avg, review_count: count });

  const goToMe = async () => {
    // Đã biết vị trí → bay tới ngay cho nút phản hồi liền, rồi mới hỏi vị trí mới
    const known = userPos;
    if (known) mapRef.current?.focus(known.latitude, known.longitude, FOCUS_ZOOM);
    setLocating(true);
    try {
      const c = await getQuickPosition();
      setUserPos({ latitude: c.latitude, longitude: c.longitude });
      mapRef.current?.setUser(c.latitude, c.longitude);
      if (!known || distanceMeters(known.latitude, known.longitude, c.latitude, c.longitude) > 30) {
        mapRef.current?.focus(c.latitude, c.longitude, FOCUS_ZOOM);
      }
    } catch (e) {
      // Đã bay tới vị trí vừa biết rồi thì lỗi làm mới không đáng làm phiền
      if (known) console.warn('Không làm mới được vị trí:', e);
      else showLocationError(e);
    } finally {
      setLocating(false);
    }
  };

  const openDirections = (p: MapPlace) => {
    const dest = `${p.lat},${p.lng}`;
    const google = `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
    if (Platform.OS !== 'ios') {
      Linking.openURL(google);
      return;
    }
    // iOS: cho chọn Apple Maps hoặc Google Maps. Có thể đang trong bảng "Ăn gì?" (Modal) → dùng hộp thoại gốc
    Alert.alert('Chỉ đường', undefined, [
      {
        text: 'Apple Maps',
        onPress: () => Linking.openURL(`https://maps.apple.com/?daddr=${dest}&q=${encodeURIComponent(p.name)}`),
      },
      { text: 'Google Maps', onPress: () => Linking.openURL(google) },
      { text: 'Thôi', style: 'cancel' },
    ]);
  };

  const removeFromMap = (placeId: string) => {
    setPlacesById((prev) => {
      const next = new Map(prev);
      next.delete(placeId);
      return next;
    });
    setSelected(null);
  };

  const placeMenu = (p: MapPlace) => {
    if (!perm) return;
    const options: AppAlertButton[] = [];
    if (perm.can_edit_tags) {
      options.push({
        text: perm.is_owner ? 'Sửa thông tin quán' : 'Sửa loại, giờ mở cửa',
        icon: 'create-outline',
        onPress: () => setEditing(true),
      });
    }
    if (perm.can_delete) {
      options.push({
        text: 'Xoá quán',
        icon: 'trash-outline',
        style: 'destructive',
        onPress: () =>
          appAlert('Xoá quán này?', 'Ảnh check-in của bạn vẫn giữ trên Bảng tin, chỉ bỏ gắn quán.', [
            { text: 'Thôi', style: 'cancel' },
            {
              text: 'Xoá quán',
              style: 'destructive',
              onPress: async () => {
                try {
                  await deletePlace(p.id);
                  removeFromMap(p.id);
                } catch (e) {
                  appAlert('Không xoá được', friendlyError(e));
                }
              },
            },
          ]),
      });
    } else if (perm.is_owner) {
      options.push({
        text: 'Bỏ quyền quản lý quán',
        icon: 'key-outline',
        style: 'destructive',
        onPress: () =>
          appAlert('Bỏ quyền quản lý?', 'Bạn sẽ không sửa được tên, địa chỉ quán nữa.', [
            { text: 'Thôi', style: 'cancel' },
            {
              text: 'Bỏ quyền',
              style: 'destructive',
              onPress: async () => {
                try {
                  await releasePlace(p.id);
                  patchPlace(p.id, { created_by: null });
                  const next = await fetchPlacePermissions(p.id);
                  if (selectedIdRef.current === p.id) setPerm(next);
                } catch (e) {
                  appAlert('Không thực hiện được', friendlyError(e));
                }
              },
            },
          ]),
      });
    }
    options.push({ text: 'Đóng', style: 'cancel' });
    appAlert(p.name, undefined, options);
  };

  // Món được nhắc nhiều nhất trong các lần check-in (kèm giá trung bình)
  const topDishes = useMemo(() => {
    const byKey = new Map<string, { key: string; name: string; count: number; prices: number[] }>();
    for (const ph of photos) {
      const name = ph.dish?.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const cur = byKey.get(key) ?? { key, name, count: 0, prices: [] };
      cur.count += 1;
      if (ph.price) cur.prices.push(ph.price);
      byKey.set(key, cur);
    }
    return [...byKey.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map((d) => ({
        ...d,
        avgPrice: d.prices.length ? Math.round(d.prices.reduce((a, b) => a + b, 0) / d.prices.length / 1000) * 1000 : null,
      }));
  }, [photos]);

  const distance =
    selected && userPos
      ? formatDistance(distanceMeters(userPos.latitude, userPos.longitude, selected.lat, selected.lng))
      : null;

  // Thẻ quán cao tối đa 65% màn hình; đang gõ đánh giá thì thu lại cho vừa phần trên bàn phím
  // (chừa thanh trạng thái + một khoảng để tên quán và nút đóng không bị đẩy ra khỏi màn hình)
  const cardMaxHeight =
    keyboardHeight > 0
      ? Math.max(180, Math.min(windowHeight * 0.65, windowHeight - keyboardHeight - insets.top - 72))
      : windowHeight * 0.65;

  const peopleList = useMemo(
    () => [...(profile ? [{ ...profile, isMe: true }] : []), ...friends],
    [profile, friends]
  );
  const peopleById = useMemo(() => new Map(peopleList.map((p) => [p.id, p])), [peopleList]);
  // Chừa chỗ cho nút … / × ở cuối dòng tên quán (mỗi nút 44px)
  const headerBtnsWidth = (perm && (perm.can_edit_tags || perm.is_owner) ? 2 : 1) * 44 + 8;
  const visitorsOfSelected = selected && visitedBy ? [...(visitedBy.get(selected.id) ?? [])] : [];

  const topVisited = useMemo(
    () => (myVisits ? [...myVisits].sort((a, b) => b.visits - a.visits || b.lastVisit.localeCompare(a.lastVisit)).slice(0, 5) : []),
    [myVisits]
  );

  const chooseGroup = (g: PlaceGroup | null) => {
    setSubTags([]);
    setGroup((cur) => (cur === g ? null : g));
  };

  /** Bấm 1 loại (trên thẻ quán, trong ô tìm) → bản đồ chỉ hiện quán loại đó */
  const filterByTag = (key: string) => {
    const tag = categories.tags.find((t) => t.key === key);
    if (!tag) return;
    if (searchOpen) closeSearch();
    setQuery('');
    openPlace(null);
    setGroup(tag.group);
    setSubTags([key]);
  };

  const filterActive = group || onlyPhotos || onlyTop || onlyFav || onlyNew || people.length > 0;
  const pricePerPerson = selected && price?.placeId === selected.id ? price.value : null;
  const wideActions = windowWidth / Math.max(1, fontScale) >= WIDE_ACTIONS_MIN_WIDTH;

  // Bật lọc "Yêu thích": tải các quán đã lưu (kể cả ngoài vùng đang xem) rồi bay tới quán gần nhất
  const toggleFavFilter = () => {
    const on = !onlyFav;
    setOnlyFav(on);
    if (!on) return;
    const missing = [...favIds].filter((id) => !placesById.has(id));
    fetchPlacesByIds(missing)
      .then((fetched) => {
        addPlaces(fetched);
        const all = [...[...favIds].map((id) => placesById.get(id)).filter(Boolean), ...fetched] as MapPlace[];
        const v = viewport.current;
        if (all.length > 0 && v && !all.some((p) => inBounds(v, p))) {
          const ref = userPos ?? { latitude: all[0].lat, longitude: all[0].lng };
          const nearest = [...all].sort(
            (a, b) =>
              distanceMeters(ref.latitude, ref.longitude, a.lat, a.lng) -
              distanceMeters(ref.latitude, ref.longitude, b.lat, b.lng)
          )[0];
          mapRef.current?.focus(nearest.lat, nearest.lng, 14);
        }
      })
      .catch((e) => console.warn('Không tải được quán Yêu thích:', e));
  };

  return (
    <View style={styles.screen}>
      <StatusBar style={statusBarStyle} />
      <FreeFoodMap
        ref={mapRef}
        places={visiblePlaces}
        selectedId={selected?.id}
        onSelect={selectPlace}
        onViewportChange={onViewportChange}
      />

      {/* Thanh trên: tìm quán + bộ lọc */}
      <View style={[styles.topBar, { top: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.searchBox}>
          {searchOpen ? (
            <Pressable hitSlop={12} onPress={closeSearch} accessibilityRole="button" accessibilityLabel="Đóng tìm kiếm">
              <Ionicons name="arrow-back" size={20} color={colors.text} />
            </Pressable>
          ) : (
            <Ionicons name="search" size={18} color={colors.textMuted} />
          )}
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            onFocus={openSearch}
            // Enter chỉ mở quán đầu tiên khi kết quả đúng là của chữ đang gõ
            onSubmitEditing={() => {
              const first = found.q === query.trim() ? found.list[0] : undefined;
              if (first) pickResult(first);
            }}
            placeholder="Tìm quán"
            placeholderTextColor={colors.textMuted}
            returnKeyType="search"
            autoCorrect={false}
          />
          {searching && <ActivityIndicator size="small" color={colors.textMuted} />}
          {!!query && !searching && (
            <Pressable hitSlop={12} onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Xoá nội dung tìm kiếm">
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          )}
        </View>

        {searchOpen ? (
          <SearchPanel
            query={query.trim()}
            tags={categories.tags}
            onPickTag={filterByTag}
            results={found.list}
            error={found.error}
            searching={searching || found.q !== query.trim()}
            recent={myVisits?.slice(0, 5) ?? null}
            top={topVisited}
            userPos={userPos}
            maxHeight={windowHeight * 0.6}
            onPick={pickResult}
            onPickVisited={pickVisited}
          />
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {/* Đang lọc → nút bỏ lọc đứng đầu hàng cho dễ thấy */}
              {filterActive && (
                <Chip
                  icon="close"
                  label="Bỏ lọc"
                  accessibilityLabel="Bỏ hết bộ lọc"
                  onPress={() => {
                    setGroup(null);
                    setSubTags([]);
                    setOnlyPhotos(false);
                    setOnlyTop(false);
                    setOnlyFav(false);
                    setNewFilter(false);
                    applyPeople([]);
                  }}
                />
              )}
              <Chip
                icon="people"
                label={people.length > 0 ? `Bạn bè · ${people.length}` : 'Quán bạn bè đi'}
                selected={people.length > 0}
                onPress={openPeople}
                caret
              />
              {categories.groups.map((g) => (
                <Chip
                  key={g.key}
                  icon={g.icon as React.ComponentProps<typeof Ionicons>['name']}
                  label={g.label}
                  selected={group === g.key}
                  onPress={() => chooseGroup(g.key)}
                />
              ))}
              <Chip icon="heart" label="Yêu thích" selected={onlyFav} onPress={toggleFavFilter} />
              <Chip
                icon="compass"
                label="Chưa đi"
                accessibilityLabel="Quán chưa đi"
                selected={onlyNew}
                onPress={() => setNewFilter(!onlyNew)}
              />
              <Chip icon="camera" label="Có ảnh" selected={onlyPhotos} onPress={() => setOnlyPhotos((v) => !v)} />
              <Chip icon="star" label="Ngon 4★+" selected={onlyTop} onPress={() => setOnlyTop((v) => !v)} />
            </ScrollView>
            {group && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {tagsInGroup(group).map((t) => (
                  <Chip
                    key={t.key}
                    small
                    label={t.label}
                    selected={subTags.includes(t.key)}
                    onPress={() =>
                      setSubTags((cur) => (cur.includes(t.key) ? cur.filter((k) => k !== t.key) : [...cur, t.key]))
                    }
                  />
                ))}
              </ScrollView>
            )}
            {(loading || tooFar || visitedLoading || myVisitedLoading) && (
              <View style={styles.statusPill}>
                {loading || visitedLoading || myVisitedLoading ? (
                  <ActivityIndicator size="small" color={colors.onAccent} />
                ) : (
                  <Ionicons name="search" size={14} color={colors.onAccent} />
                )}
                <Text style={styles.statusText}>
                  {visitedLoading
                    ? 'Đang tìm quán bạn bè đã đi…'
                    : loading || myVisitedLoading
                      ? 'Đang tải quán…'
                      : 'Phóng to để xem quán'}
                </Text>
              </View>
            )}
            {filterActive && !loading && !visitedLoading && !myVisitedLoading && !tooFar && visiblePlaces.length === 0 && (
              <View style={styles.statusPill} accessibilityLiveRegion="polite">
                <Text style={styles.statusText}>Không có quán phù hợp</Text>
              </View>
            )}
          </>
        )}
      </View>

      {/* Nút nổi bên phải: "Ăn gì?" (random quán, ẩn khi đang mở thẻ quán) và về vị trí của tôi */}
      {!searchOpen && (
        <View style={[styles.fabs, { bottom: selected ? cardHeight + 12 : 20 }]} pointerEvents="box-none">
          {!selected && (
            <Pressable
              style={({ pressed }) => [styles.dice, pressed && styles.dicePressed]}
              onPress={() => setEatOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Hôm nay ăn gì? Chọn ngẫu nhiên một quán"
            >
              <Ionicons name="dice" size={18} color={colors.onCaramel} />
              <Text style={styles.diceText}>Ăn gì?</Text>
            </Pressable>
          )}
          <IconButton icon="locate" label="Vị trí của tôi" onPress={goToMe} loading={locating} />
        </View>
      )}

      {/* Thẻ thông tin quán đang chọn */}
      {selected && !searchOpen && (
        <KeyboardAvoidingView behavior="padding" style={styles.cardWrap} pointerEvents="box-none">
          <View
            style={[styles.card, { maxHeight: cardMaxHeight }]}
            onLayout={(e) => setCardHeight(e.nativeEvent.layout.height)}
          >
            <View style={styles.cardHeader}>
              <Pressable
                style={styles.cardThumb}
                onPress={() => photos.length > 0 && setViewerIndex(0)}
                disabled={photos.length === 0}
                accessibilityRole="imagebutton"
                accessibilityLabel={`Xem ảnh ${selected.name}`}
                accessibilityState={{ disabled: photos.length === 0 }}
              >
                {selected.cover_url ? (
                  <Image source={{ uri: selected.cover_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <Ionicons name="restaurant" size={28} color={colors.caramel} />
                )}
                {selected.avg_rating != null && (
                  <View style={styles.cardThumbBadge}>
                    <Text style={styles.cardThumbBadgeText}>★ {selected.avg_rating.toFixed(1)}</Text>
                  </View>
                )}
              </Pressable>
              <View style={styles.flex}>
                <Text style={[styles.placeName, { paddingRight: headerBtnsWidth }]} numberOfLines={1}>
                  {selected.name}
                </Text>
                <View style={styles.ratingLine}>
                  {selected.avg_rating != null ? (
                    <>
                      <StarRating value={selected.avg_rating} size={14} />
                      <Text style={styles.ratingText}>
                        {selected.avg_rating.toFixed(1)} ({selected.review_count})
                      </Text>
                    </>
                  ) : (
                    <Text style={styles.placeMeta}>Chưa có đánh giá</Text>
                  )}
                  {pricePerPerson != null && (
                    <Text style={styles.priceText} numberOfLines={1}>
                      · {formatPricePerPerson(pricePerPerson)}
                    </Text>
                  )}
                </View>
                <Text style={styles.placeMeta} numberOfLines={1}>
                  {[distance, selected.address].filter(Boolean).join(' · ')}
                </Text>
              </View>
              {/* Nút … và × cùng hàng với tên quán, bên phải */}
              <View style={styles.cardHeaderBtns}>
                {perm && (perm.can_edit_tags || perm.is_owner) && (
                  <IconButton icon="ellipsis-horizontal" label="Quản lý quán" subtle size={18} onPress={() => placeMenu(selected)} />
                )}
                <IconButton icon="close" label="Đóng" subtle size={18} onPress={() => selectPlace(null)} />
              </View>
            </View>

            {/* Hành động chính: luôn thấy ngay, không phải cuộn */}
            <View style={styles.cardActions}>
              <Button
                icon="camera"
                label={wideActions ? 'Check-in tại đây' : 'Check-in'}
                accessibilityLabel="Check-in tại đây"
                onPress={() => checkInHere(selected)}
                style={styles.checkInBtn}
              />
              <Pressable
                style={({ pressed }) => [styles.actionTile, pressed && styles.actionPressed]}
                accessibilityRole="button"
                accessibilityLabel="Chỉ đường"
                onPress={() => openDirections(selected)}
              >
                <Ionicons name="navigate" size={22} color={colors.caramelText} />
              </Pressable>
              <MustTryButton placeId={selected.id} compact tile />
              <Pressable
                style={({ pressed }) => [styles.actionTile, pressed && styles.actionPressed]}
                accessibilityRole="button"
                accessibilityLabel="Gửi vào chat"
                onPress={() => router.push({ pathname: '/share-place', params: { placeId: selected.id } })}
              >
                <Ionicons name="arrow-redo" size={22} color={colors.caramelText} />
              </Pressable>
            </View>

            <ScrollView
              ref={cardScroll}
              // Chừa chỗ cho nút Check-in nhô lên từ thanh tab (~30px) để dòng cuối không bị che
              contentContainerStyle={[styles.cardBody, { paddingBottom: 40 }]}
              keyboardShouldPersistTaps="handled"
            >
              {(selected.tags.length > 0 || perm?.can_edit_tags) && (
                <View style={styles.tagRow}>
                  {selected.tags.map((t) => (
                    <Chip
                      key={t}
                      small
                      label={tagLabel(t)}
                      accessibilityLabel={`Lọc quán ${tagLabel(t)}`}
                      onPress={() => filterByTag(t)}
                    />
                  ))}
                  {perm?.can_edit_tags && (
                    <Chip
                      small
                      icon={selected.tags.length < MAX_PLACE_TAGS ? 'add' : 'create-outline'}
                      label={
                        selected.tags.length === 0
                          ? 'Thêm loại quán'
                          : selected.tags.length < MAX_PLACE_TAGS
                            ? 'Thêm loại'
                            : 'Sửa loại'
                      }
                      onPress={() => setEditing(true)}
                    />
                  )}
                </View>
              )}

              {(info?.open_hours || info?.price_level) && (
                <View style={styles.infoRow}>
                  {info.open_hours && (
                    <View style={styles.infoItem}>
                      <Ionicons name="time-outline" size={15} color={colors.textMuted} />
                      <Text style={styles.infoLine}>{info.open_hours}</Text>
                    </View>
                  )}
                  {info.price_level && (
                    <View style={styles.infoItem}>
                      <Ionicons name="wallet-outline" size={15} color={colors.textMuted} />
                      <Text style={styles.infoLine}>{priceLevelLabel(info.price_level)}/người</Text>
                    </View>
                  )}
                </View>
              )}

              {topDishes.length > 0 && (
                <View style={styles.dishBlock}>
                  <Text style={styles.dishTitle}>Món nên thử</Text>
                  <View style={styles.tagRowInner}>
                    {topDishes.map((d) => (
                      <Chip
                        key={d.key}
                        small
                        label={`${d.name}${d.avgPrice ? ` · ${formatMoney(d.avgPrice)}` : ''}${d.count > 1 ? ` (${d.count})` : ''}`}
                      />
                    ))}
                  </View>
                </View>
              )}

              {visitorsOfSelected.length > 0 && (
                <View style={styles.visitors}>
                  {visitorsOfSelected.slice(0, 5).map((id) => {
                    const p = peopleById.get(id);
                    return p ? <Avatar key={id} name={p.display_name} seed={p.username} uri={p.avatar_url} size={24} /> : null;
                  })}
                  <Text style={styles.placeMeta} numberOfLines={1}>
                    {visitorsOfSelected
                      .map((id) => (id === meId ? 'Bạn' : peopleById.get(id)?.display_name))
                      .filter(Boolean)
                      .join(', ')}{' '}
                    đã đến đây
                  </Text>
                </View>
              )}

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
                {photosLoading && <ActivityIndicator color={colors.text} style={styles.photo} />}
                {!photosLoading && photos.length === 0 && (
                  <View style={[styles.photo, styles.noPhoto]}>
                    <Text style={styles.noPhotoText}>Chưa có ảnh</Text>
                  </View>
                )}
                {photos.map((ph, i) => (
                  <PlacePhotoThumb key={ph.id} photo={ph} index={i} onPress={() => setViewerIndex(i)} />
                ))}
              </ScrollView>

              <PlaceReviews
                // Đi từ hồ sơ tới (n mới) → tạo lại để mở ô sửa, kể cả khi thẻ quán này đang mở sẵn
                key={`${selected.id}:${reviewIntent?.placeId === selected.id ? reviewIntent.n : 0}`}
                placeId={selected.id}
                meId={meId}
                photos={photos}
                onOpenPhoto={(postId) => {
                  const i = photos.findIndex((ph) => ph.id === postId);
                  if (i >= 0) setViewerIndex(i);
                }}
                onStatsChange={(avg, count) => updateRating(selected.id, avg, count)}
                autoEditId={reviewIntent?.placeId === selected.id ? reviewIntent.editId : null}
                onAutoEditDone={() => setReviewIntent((cur) => (cur?.placeId === selected.id ? { ...cur, editId: null } : cur))}
              />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      )}

      <PhotoViewer
        photos={photos}
        index={viewerIndex}
        onClose={() => setViewerIndex(null)}
        title={selected?.name}
      />

      {eatOpen && (
        <WhatToEatSheet
          userPos={userPos}
          onClose={() => setEatOpen(false)}
          onOpenPlace={(p) => {
            setEatOpen(false);
            addPlaces([p]);
            openPlace(p);
          }}
          onDirections={openDirections}
          onInvite={(p) => {
            setEatOpen(false);
            router.push({ pathname: '/share-place', params: { placeId: p.id } });
          }}
        />
      )}

      <FriendFilterSheet
        visible={peopleOpen}
        people={peopleList}
        selected={people}
        onChange={setPeople}
        onClose={() => {
          setPeopleOpen(false);
          applyPeople(people);
        }}
      />

      {editing && selected && perm && (
        <PlaceEditSheet
          place={selected}
          info={info}
          isOwner={perm.is_owner}
          onClose={() => setEditing(false)}
          onSaved={(patch, nextInfo) => {
            patchPlace(selected.id, patch);
            setInfo(nextInfo);
          }}
        />
      )}
    </View>
  );
}

/** Ảnh nhỏ trong thẻ quán + thời gian đăng (tự làm mới mỗi phút, chỉ vẽ lại ảnh này) */
function PlacePhotoThumb({ photo, index, onPress }: { photo: PlacePhoto; index: number; onPress: () => void }) {
  const now = useMinuteNow();
  const ago = timeAgo(photo.created_at, now);
  return (
    <Pressable
      style={styles.photo}
      onPress={onPress}
      accessibilityRole="imagebutton"
      accessibilityLabel={`Ảnh ${index + 1}${photo.dish ? `, ${photo.dish}` : ''}, ${ago}`}
    >
      <Image
        source={{ uri: photo.thumb_url ?? photo.image_url }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={150}
      />
      <Text style={styles.photoTime}>{ago}</Text>
    </Pressable>
  );
}

/** Bảng dưới ô tìm kiếm: chưa gõ → quán đi gần đây / đi nhiều nhất; đã gõ → kết quả */
function SearchPanel({
  query,
  tags,
  onPickTag,
  results,
  error,
  searching,
  recent,
  top,
  userPos,
  maxHeight,
  onPick,
  onPickVisited,
}: {
  query: string;
  tags: PlaceTag[];
  onPickTag: (key: string) => void;
  results: MapPlace[];
  error: string | null;
  searching: boolean;
  recent: VisitedPlace[] | null;
  top: VisitedPlace[];
  userPos: { latitude: number; longitude: number } | null;
  maxHeight: number;
  onPick: (p: MapPlace) => void;
  onPickVisited: (v: VisitedPlace) => void;
}) {
  const now = useMinuteNow();
  const dist = (lat: number, lng: number) =>
    userPos ? formatDistance(distanceMeters(userPos.latitude, userPos.longitude, lat, lng)) : null;
  // Gõ "phở" → ngoài quán có tên đó, còn cho lọc theo loại quán
  const key = normalizeName(query);
  const matchedTags = key ? tags.filter((t) => normalizeName(t.label).includes(key)).slice(0, 8) : [];

  return (
    <View style={[styles.panel, { maxHeight }]}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.panelBody}>
        {matchedTags.length > 0 && (
          <View style={styles.panelTags}>
            {matchedTags.map((t) => (
              <Chip key={t.key} small label={t.label} accessibilityLabel={`Lọc quán ${t.label}`} onPress={() => onPickTag(t.key)} />
            ))}
          </View>
        )}
        {query ? (
          error ? (
            <Text style={styles.panelEmpty}>{error}</Text>
          ) : results.length === 0 ? (
            <Text style={styles.panelEmpty}>{searching ? 'Đang tìm…' : `Không tìm thấy “${query}”`}</Text>
          ) : (
            results.map((p) => (
              <ResultRow
                key={p.id}
                cover={p.cover_url}
                title={p.name}
                sub={[
                  dist(p.lat, p.lng),
                  p.avg_rating != null ? `★ ${p.avg_rating.toFixed(1)}` : null,
                  p.tags.map(tagLabel).join(', ') || p.address,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onPress={() => onPick(p)}
              />
            ))
          )
        ) : recent === null ? (
          <ActivityIndicator color={colors.accent} style={styles.panelLoader} />
        ) : recent.length === 0 ? (
          <Text style={styles.panelEmpty}>Chưa check-in quán nào</Text>
        ) : (
          <>
            <Text style={styles.panelTitle}>Đã đi gần đây</Text>
            {recent.map((v) => (
              <ResultRow
                key={`r-${v.id}`}
                cover={v.cover}
                icon="time-outline"
                title={v.name}
                sub={[timeAgo(v.lastVisit, now), dist(v.lat, v.lng)].filter(Boolean).join(' · ')}
                onPress={() => onPickVisited(v)}
              />
            ))}
            {top.some((v) => v.visits > 1) && (
              <>
                <Text style={styles.panelTitle}>Đi nhiều nhất</Text>
                {top
                  .filter((v) => v.visits > 1)
                  .map((v) => (
                    <ResultRow
                      key={`t-${v.id}`}
                      cover={v.cover}
                      icon="flame-outline"
                      title={v.name}
                      sub={`${v.visits} lần${dist(v.lat, v.lng) ? ` · ${dist(v.lat, v.lng)}` : ''}`}
                      onPress={() => onPickVisited(v)}
                    />
                  ))}
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function ResultRow({
  cover,
  icon,
  title,
  sub,
  onPress,
}: {
  cover: string | null;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  sub: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.resultRow, pressed && styles.resultPressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={sub ? `${title}, ${sub}` : title}
    >
      <View style={styles.resultThumb}>
        {cover ? (
          <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : (
          <Ionicons name={icon ?? 'restaurant'} size={18} color={colors.caramel} />
        )}
      </View>
      <View style={styles.flex}>
        <Text style={styles.resultTitle} numberOfLines={1}>
          {title}
        </Text>
        {!!sub && (
          <Text style={styles.placeMeta} numberOfLines={1}>
            {sub}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  topBar: { position: 'absolute', left: 0, right: 0, gap: 10 },
  searchBox: {
    marginHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingLeft: 16,
    paddingRight: 6,
    height: 50,
    ...shadow,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, height: '100%' },
  chips: { paddingHorizontal: 16, gap: 8 },
  statusPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.brown,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  statusText: { color: colors.onAccent, fontWeight: '700', fontSize: 13 },
  panel: {
    marginHorizontal: 16,
    backgroundColor: colors.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadow,
  },
  panelBody: { paddingVertical: 8 },
  panelTitle: { ...type.overline, color: colors.textMuted, marginHorizontal: 16, marginTop: 8, marginBottom: 2 },
  panelEmpty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', padding: 20, lineHeight: 20 },
  panelTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16, paddingVertical: 6 },
  panelLoader: { marginVertical: 20 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  resultPressed: { backgroundColor: colors.surfaceHigh },
  resultThumb: {
    width: 42,
    height: 42,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.caramelSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  fabs: { position: 'absolute', right: 16, alignItems: 'flex-end', gap: 10 },
  dice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.caramel,
    ...shadowSm,
  },
  dicePressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
  diceText: { color: colors.onCaramel, fontWeight: '800', fontSize: 14 },
  cardWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  card: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    // Không có thanh kéo (thẻ không kéo được) → chừa sẵn khoảng trên cho nút … / × ở góc
    paddingTop: 20,
    gap: 14,
    ...shadow,
    shadowOffset: { width: 0, height: -4 },
  },
  // Ngang hàng với dòng tên quán (cao 24px, nút 44px → lệch lên 10px để tâm nút trùng tâm dòng tên)
  cardHeaderBtns: { position: 'absolute', right: 12, top: -10, flexDirection: 'row', alignItems: 'center', gap: 4 },
  cardThumb: {
    width: 64,
    height: 64,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.caramelSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardThumbBadge: {
    position: 'absolute',
    left: 4,
    top: 4,
    backgroundColor: colors.caramel,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 8,
  },
  cardThumbBadgeText: { color: colors.onCaramel, fontSize: 12, fontWeight: '800' },
  cardActions: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginTop: 4 },
  cardBody: { gap: 14, paddingTop: 6 },
  ratingLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  ratingText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  priceText: { color: colors.text, fontWeight: '700', fontSize: 13, flexShrink: 1 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  placeName: { color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: '800' },
  placeMeta: { color: colors.textMuted, fontSize: 13, marginTop: 2, flexShrink: 1 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16 },
  infoRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6, paddingHorizontal: 16 },
  infoItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  infoLine: { color: colors.text, fontSize: 13, fontWeight: '600' },
  dishBlock: { gap: 6, paddingHorizontal: 16 },
  dishTitle: { ...type.overline, color: colors.textMuted },
  tagRowInner: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  visitors: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 16 },
  photos: { paddingHorizontal: 16, gap: 8 },
  photo: {
    width: 96,
    height: 96,
    borderRadius: 20,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  photoTime: {
    position: 'absolute',
    bottom: 6,
    left: 8,
    color: colors.onPhoto,
    fontSize: 12,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 4,
  },
  noPhoto: { alignItems: 'center' },
  noPhotoText: { color: colors.textMuted, fontSize: 12 },
  // Nút Check-in giãn hết phần còn lại, bo góc giống các ô vuông bên cạnh
  checkInBtn: { flex: 1, borderRadius: radius.md, paddingHorizontal: 12 },
  actionTile: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.caramelSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionPressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
});
