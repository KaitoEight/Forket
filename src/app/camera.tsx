import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType } from 'expo-camera';
import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { ImageManipulator } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { DRAW_COLORS, DRAW_WIDTHS, DrawLayer, DrawTools } from '@/components/DrawLayer';
import { FilteredPhoto, FILTERS_SUPPORTED, PhotoEditPanel, type OutlineStatus } from '@/components/FilterPreview';
import { ICON_BUTTON_SIZE, IconButton } from '@/components/IconButton';
import { LocationPickerSheet } from '@/components/LocationPickerSheet';
import { PostVideo } from '@/components/PostVideo';
import { StarRating } from '@/components/StarRating';
import { TagPicker } from '@/components/TagPicker';
import { ZoomableCamera } from '@/components/ZoomableCamera';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { colors, radius, statusBarStyle } from '@/constants/theme';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useRecheckOnForeground } from '@/hooks/useRecheckOnForeground';
import { useVerticalSwipe } from '@/hooks/useVerticalSwipe';
import { mustOpenSettings, openAppSettings } from '@/lib/permissions';
import {
  contributeNewPlace,
  setPlaceInfo,
  fetchNearbyRecommendations,
  findDuplicatePlace,
  friendlyError,
  getAddress,
  LocationPermissionError,
  searchRadiusFor,
  type CurrentLocation,
  type MapPlace,
  type NearbyPlace,
} from '@/services/placeService';
import { fetchDishHints, forgetDishHints, shortPrice, type DishHint } from '@/services/checkinHints';
import { exifLocation, type ExifLocation } from '@/lib/exifLocation';
import { formatMoney, MAX_AMOUNT, parseAmount } from '@/lib/money';
import { syncReminders } from '@/lib/reminders';
import { createPost, squarePhoto, videoPoster } from '@/services/postService';
import { PREMIUM_UPSELL } from '@/constants/app';
import { applyEdit } from '@/lib/applyFilter';
import { foodOutline } from '@/lib/foodOutline';
import { isEdited, NO_EDIT, usesPremium, withoutPremium, type FoodOutline, type PhotoEdit } from '@/lib/photoFilters';
import { askPremium, handlePremiumError, isPremiumUntil, MAX_VIDEO_SECONDS, openPremium, usePremium } from '@/lib/premium';
import { saveReview } from '@/services/reviewService';
import { appAlert } from '@/lib/appAlert';
import { goBack } from '@/lib/navigation';
import { askPushAtGoodMoment } from '@/lib/push';
import { refreshWidget } from '@/lib/widget';

/** Quán để chọn khi check-in. distance_meters chỉ có khi đo từ vị trí hiện tại (quán chọn sẵn / vừa tạo thì không có) */
type PlaceOption = Omit<NearbyPlace, 'distance_meters'> & { distance_meters?: number };

type PlaceChoice = { kind: 'existing'; place: PlaceOption } | { kind: 'new' } | null;

type Spot = { latitude: number; longitude: number };

/** Cùng một điểm (so toạ độ) */
function sameSpot(a: Spot, b: Spot) {
  return a.latitude === b.latitude && a.longitude === b.longitude;
}

/** Toạ độ GPS hiện tại (cùng cách lấy với getCurrentLocationAndAddress, nhưng chưa tra địa chỉ) */
async function getGpsFix() {
  const { status, canAskAgain } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') throw new LocationPermissionError(!canAskAgain);
  // Dùng vị trí vừa có (≤ 30s, sai số ≤ 50m) để khỏi phải đợi GPS
  const last = await Location.getLastKnownPositionAsync({ maxAge: 30_000, requiredAccuracy: 50 });
  const { latitude, longitude, accuracy } = (
    last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }))
  ).coords;
  return { latitude, longitude, accuracy: accuracy ?? 50 };
}

/** Xoá file tạm của camera trong cache (ảnh chụp gốc, ảnh cắt vuông / đã chỉnh, ảnh bìa, video quay) */
function deleteTempFile(uri: string | null | undefined) {
  if (!uri || Platform.OS === 'web' || !uri.startsWith(Paths.cache.uri)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch (e) {
    console.warn('Không xoá được file tạm:', e);
  }
}

/** Ảnh chọn từ thư viện → ảnh vuông như ảnh chụp. Thư viện báo thiếu / sai kích thước thì đo lại rồi cắt */
async function squareLibraryPhoto(asset: ImagePicker.ImagePickerAsset, hd: boolean) {
  if (asset.width > 0 && asset.height > 0) {
    try {
      return await squarePhoto(asset.uri, asset.width, asset.height, hd);
    } catch (e) {
      console.warn('Cắt ảnh theo kích thước thư viện báo bị lỗi, đo lại:', e);
    }
  }
  const image = await ImageManipulator.manipulate(asset.uri).renderAsync();
  const { width, height } = image;
  image.release();
  return squarePhoto(asset.uri, width, height, hd);
}

/** Video tối đa (kho video trên server nhận tới 20 MB) */
const MAX_VIDEO_BYTES = 18 * 1024 * 1024;

/** Video cần Premium (vd Premium hết hạn giữa lúc quay và lúc gửi) */
function needPremiumForVideo() {
  if (PREMIUM_UPSELL) askPremium('Đăng video cần Premium');
  else appAlert('Đăng video cần Premium');
}

export default function CameraScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const size = Math.min(width - 16, 520);

  const [permission, requestPermission, getPermission] = useCameraPermissions();
  // Vừa bật camera trong Cài đặt rồi quay lại → nhận quyền mới ngay
  useRecheckOnForeground(getPermission);
  const cameraRef = useRef<CameraView>(null);
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState(false);
  const [capturing, setCapturing] = useState(false);

  const [photoUri, setPhotoUri] = useState<string | null>(null);
  // Premium: quay video, bộ lọc màu, ảnh HD
  const { premium, until: premiumUntil } = usePremium();
  const canVideo = Platform.OS !== 'web' && (premium || PREMIUM_UPSELL);
  const [mode, setMode] = useState<'photo' | 'video'>('photo');
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [videoUri, setVideoUri] = useState<string | null>(null);
  const [edit, setEdit] = useState<PhotoEdit>(NO_EDIT);
  // Công cụ chỉnh ảnh ẩn sau nút trên ảnh (như story Instagram): 'adjust' = bộ lọc + chỉnh, 'draw' = vẽ tay
  const [panel, setPanel] = useState<'none' | 'adjust' | 'draw'>('none');
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[0]);
  const [drawWidth, setDrawWidth] = useState(DRAW_WIDTHS[1]);
  // Viền món ăn cho nét vẽ: chỉ tách nền khi người dùng chọn một nét vẽ (tốn ~0.5–1 giây)
  const [outline, setOutline] = useState<FoodOutline | null>(null);
  const [outlineStatus, setOutlineStatus] = useState<OutlineStatus>('idle');
  const outlineFor = useRef<string | null>(null);
  const captured = !!(photoUri || videoUri);
  const [caption, setCaption] = useState('');
  const [sending, setSending] = useState(false);
  // Đang gửi: file ảnh / video tạm còn đang được đọc để tải lên → chưa xoá (xem các effect dọn file bên dưới)
  const sendingRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const [loc, setLoc] = useState<CurrentLocation | null>(null);
  const [locFailed, setLocFailed] = useState(false);
  // Mỗi lần đổi vị trí (toạ độ trong ảnh thư viện, tự chọn địa chỉ / quán, GPS lại) tăng số này
  // → kết quả về muộn của lần trước (GPS lúc mở camera, quán gần đây…) bị bỏ
  const locGen = useRef(0);
  // Vị trí GPS thật gần nhất: bỏ ảnh thư viện mang vị trí riêng thì quay về đây
  const gpsLoc = useRef<CurrentLocation | null>(null);
  // Vị trí đang dùng lấy từ toạ độ (EXIF) của ảnh chọn trong thư viện
  const [photoLocated, setPhotoLocated] = useState(false);
  // Android: ảnh thư viện không còn toạ độ (bộ chọn ảnh của hệ thống xoá GPS khỏi ảnh) → không biết ảnh chụp ở đâu,
  // nên không tự chọn quán gần vị trí hiện tại; người dùng tự chọn trong các quán gợi ý
  const photoSpotUnknown = useRef(false);
  // Địa chỉ đang tra của vị trí đang dùng (chậm hơn toạ độ, có khi phải hỏi OpenStreetMap vài giây)
  const pendingAddress = useRef<(Spot & { promise: Promise<string> }) | null>(null);
  // Mở từ nút "Check-in" của 1 quán trên bản đồ → chọn sẵn quán đó
  const params = useLocalSearchParams<{ placeId?: string; placeName?: string }>();
  const presetPlace: PlaceOption | null =
    params.placeId && params.placeName ? { id: params.placeId, name: params.placeName } : null;
  const [nearby, setNearby] = useState<PlaceOption[]>(() => (presetPlace ? [presetPlace] : []));
  const [choice, setChoice] = useState<PlaceChoice>(() =>
    presetPlace ? { kind: 'existing', place: presetPlace } : null
  );
  const [newPlaceName, setNewPlaceName] = useState('');
  const [newPlaceTags, setNewPlaceTags] = useState<string[]>([]);
  const [newPlaceHours, setNewPlaceHours] = useState('');
  const [rating, setRating] = useState(0);
  const [dish, setDish] = useState('');
  const [priceText, setPriceText] = useState('');

  const keyboard = useKeyboardVisible();

  // Chọn vị trí thủ công (thay vì GPS)
  const [locSheetOpen, setLocSheetOpen] = useState(false);

  // Vuốt xuống (khi chưa chụp) → đóng camera
  const swipeHandlers = useVerticalSwipe({
    onSwipeDown: () => goBack(),
    enabled: () => !captured && !recording && !keyboard.visible,
  });

  // Lấy vị trí ngầm khi mở camera để gợi ý quán gần đây
  useEffect(() => {
    let cancelled = false;
    const gen = locGen.current;
    // Đã đổi sang vị trí khác (ảnh thư viện có toạ độ, tự chọn) trước khi GPS về → không ghi đè
    const stale = () => cancelled || locGen.current !== gen;
    (async () => {
      let fix: Awaited<ReturnType<typeof getGpsFix>>;
      try {
        fix = await getGpsFix();
      } catch (e) {
        console.warn('Không lấy được vị trí:', e);
        if (!stale()) setLocFailed(true);
        return;
      }
      if (cancelled) return;
      const here: CurrentLocation = { ...fix, address: '' };
      gpsLoc.current = here;
      if (stale()) return;
      setLoc(here);
      // Bán kính giãn theo sai số GPS để không bỏ sót quán ngay cạnh
      const found = await fetchNearbyRecommendations(fix.latitude, fix.longitude, searchRadiusFor(fix.accuracy)).catch(
        (e) => {
          console.warn('Không tải được quán gần đây:', e);
          return [] as NearbyPlace[];
        }
      );
      if (stale()) return;
      setNearby((prev) => {
        const preset = prev.filter((p) => !found.some((f) => f.id === p.id));
        return [...preset, ...found];
      });
      // Chưa chọn quán nào → gợi ý quán gần nhất (trừ khi đang dùng ảnh thư viện không rõ nơi chụp)
      if (found.length > 0 && !photoSpotUnknown.current) {
        setChoice((prev) => prev ?? { kind: 'existing', place: found[0] });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Vị trí chưa có địa chỉ (GPS, toạ độ trong ảnh) → tra địa chỉ chạy nền, không bắt quán gần đây phải đợi
  const lookupLat = loc && !loc.address ? loc.latitude : null;
  const lookupLng = loc && !loc.address ? loc.longitude : null;
  useEffect(() => {
    if (lookupLat == null || lookupLng == null) return;
    const spot: Spot = { latitude: lookupLat, longitude: lookupLng };
    const promise = getAddress(lookupLat, lookupLng).then(
      (address) => address ?? '',
      () => ''
    );
    pendingAddress.current = { ...spot, promise };
    promise.then((address) => {
      if (!address) return;
      const gps = gpsLoc.current;
      if (gps && !gps.address && sameSpot(gps, spot)) gpsLoc.current = { ...gps, address };
      setLoc((prev) => (prev && !prev.address && sameSpot(prev, spot) ? { ...prev, address } : prev));
    });
  }, [lookupLat, lookupLng]);

  /** Quán gợi ý cũ thuộc vị trí trước → bỏ ngay, tránh lỡ gửi vào quán ở chỗ khác khi danh sách mới chưa về */
  const resetPlaces = (preferred?: PlaceOption | null) => {
    setNearby(preferred ? [preferred] : []);
    setChoice((prev) => (prev?.kind === 'new' ? prev : preferred ? { kind: 'existing', place: preferred } : null));
  };

  /**
   * Đổi sang vị trí khác (toạ độ trong ảnh, địa chỉ / quán đã chọn, hoặc quay về GPS) và tải lại quán xung quanh.
   * preferred: quán luôn đứng đầu và được chọn (quán vừa chọn trong bảng / quán mở camera từ đó).
   */
  const applyLocation = async (next: CurrentLocation, preferred?: PlaceOption | null, fromPhoto = false) => {
    const gen = ++locGen.current;
    setPhotoLocated(fromPhoto);
    setLoc(next);
    setLocFailed(false);
    resetPlaces(preferred);
    const searchRadius = next.custom ? 150 : searchRadiusFor(next.accuracy);
    const found = await fetchNearbyRecommendations(next.latitude, next.longitude, searchRadius).catch((e) => {
      console.warn('Không tải được quán gần đây:', e);
      return [] as NearbyPlace[];
    });
    if (locGen.current !== gen) return;
    const list: PlaceOption[] = preferred ? [preferred, ...found.filter((f) => f.id !== preferred.id)] : found;
    setNearby(list);
    // Đang tạo quán mới thì giữ nguyên; không thì chọn quán đã chọn / gần nhất ở vị trí mới
    setChoice((prev) => (prev?.kind === 'new' ? prev : list[0] ? { kind: 'existing', place: list[0] } : null));
  };

  /** Lấy lại vị trí GPS hiện tại (nút trong bảng chọn vị trí, hoặc khi bỏ ảnh thư viện mang vị trí riêng) */
  const relocateByGps = async (preferred?: PlaceOption | null) => {
    const gen = locGen.current;
    const fix = await getGpsFix();
    const here: CurrentLocation = { ...fix, address: '' };
    gpsLoc.current = here;
    // Trong lúc chờ GPS đã chọn vị trí khác → giữ lựa chọn đó
    if (locGen.current !== gen) return;
    await applyLocation(here, preferred);
  };

  /** Ảnh thư viện có toạ độ nơi chụp → tìm quán quanh chỗ đó thay vì vị trí hiện tại */
  const locateFromPhoto = (spot: ExifLocation) =>
    applyLocation({ ...spot, accuracy: 0, address: '', custom: true }, presetPlace, true);

  /** Bỏ ảnh thư viện mang vị trí riêng → quay về vị trí GPS (vẫn ưu tiên quán mở camera từ đó) */
  const leavePhotoLocation = () => {
    if (!photoLocated) return;
    const gps = gpsLoc.current;
    if (gps) {
      void applyLocation(gps, presetPlace);
      return;
    }
    // GPS lúc mở camera chưa về / bị bỏ qua → lấy lại
    const gen = ++locGen.current;
    setPhotoLocated(false);
    setLoc(null);
    resetPlaces(presetPlace);
    relocateByGps(presetPlace).catch((e) => {
      console.warn('Không lấy được vị trí:', e);
      if (locGen.current === gen) setLocFailed(true);
    });
  };

  const pickAddress = (next: CurrentLocation) => applyLocation(next);

  const pickSavedPlace = (place: MapPlace) =>
    applyLocation(
      { latitude: place.lat, longitude: place.lng, accuracy: 0, address: place.address ?? place.name, custom: true },
      { id: place.id, name: place.name, address: place.address }
    );

  const takePhoto = async () => {
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    try {
      const pic = await cameraRef.current.takePictureAsync({ quality: premium ? 1 : 0.8 });
      const squared = await squarePhoto(pic.uri, pic.width, pic.height, premium);
      // Ảnh gốc của camera không dùng nữa (đã có bản cắt vuông)
      if (squared !== pic.uri) deleteTempFile(pic.uri);
      setPhotoUri(squared);
      setOutline(null);
      setOutlineStatus('idle');
    } catch (e) {
      console.warn('Không chụp được ảnh:', e);
      appAlert('Không chụp được ảnh', friendlyError(e));
    } finally {
      setCapturing(false);
    }
  };

  // Đang mở thư viện ảnh (chặn bấm 2 lần)
  const picking = useRef(false);

  /** Check-in muộn: chọn 1 ảnh có sẵn trong thư viện → cắt vuông, chỉnh, gửi y như ảnh vừa chụp */
  const pickFromLibrary = async () => {
    if (picking.current || capturing || recording) return;
    picking.current = true;
    try {
      // Web không có EXIF → dùng vị trí hiện tại
      const result = await ImagePicker.launchImageLibraryAsync({
        // Premium: chọn được cả video ngắn có sẵn
        mediaTypes: canVideo && premium ? ['images', 'videos'] : ['images'],
        exif: Platform.OS !== 'web',
        quality: 1,
      });
      const asset = result.canceled ? null : result.assets[0];
      if (!asset) return;
      if (asset.type === 'video') {
        const tooLong = (asset.duration ?? 0) > (MAX_VIDEO_SECONDS + 0.5) * 1000;
        const tooBig = (asset.fileSize ?? 0) > MAX_VIDEO_BYTES;
        const badType = !!asset.mimeType && !['video/mp4', 'video/quicktime'].includes(asset.mimeType);
        if (tooLong || tooBig || badType) {
          deleteTempFile(asset.uri);
          appAlert(tooLong ? `Video dài quá ${MAX_VIDEO_SECONDS} giây` : tooBig ? 'Video nặng quá 18 MB' : 'Chỉ nhận video MP4 hoặc MOV');
          return;
        }
        if (!mounted.current) {
          deleteTempFile(asset.uri);
          return;
        }
        setMode('video');
        setVideoUri(asset.uri);
        return;
      }
      setCapturing(true);
      const squared = await squareLibraryPhoto(asset, premium);
      // Bản sao trong cache của thư viện không dùng nữa (ảnh gốc trong thư viện không bị đụng tới)
      if (squared !== asset.uri) deleteTempFile(asset.uri);
      if (!mounted.current) {
        deleteTempFile(squared);
        return;
      }
      setPhotoUri(squared);
      setOutline(null);
      setOutlineStatus('idle');
      const spot = exifLocation(asset.exif);
      if (spot) {
        void locateFromPhoto(spot);
      } else if (Platform.OS === 'android' && !loc?.custom) {
        // Không rõ nơi chụp: bỏ quán tự chọn theo GPS hiện tại (giữ quán mở camera từ đó), vẫn giữ danh sách gợi ý
        photoSpotUnknown.current = true;
        setChoice((prev) => (prev?.kind === 'existing' && prev.place.id !== presetPlace?.id ? null : prev));
      }
    } catch (e) {
      console.warn('Không mở được ảnh:', e);
      appAlert('Không mở được ảnh', friendlyError(e));
    } finally {
      picking.current = false;
      if (mounted.current) setCapturing(false);
    }
  };

  // Đếm giây khi đang quay
  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 250);
    return () => clearInterval(timer);
  }, [recording]);

  const switchMode = async (next: 'photo' | 'video') => {
    if (next === mode || recording) return;
    if (next === 'video' && !premium) {
      askPremium('Quay video');
      return;
    }
    // Không cho micro thì vẫn quay được (video không tiếng)
    if (next === 'video' && !micPermission?.granted && micPermission?.canAskAgain !== false) {
      await requestMicPermission();
    }
    setFlash(false);
    setMode(next);
  };

  const toggleRecording = async () => {
    const camera = cameraRef.current;
    if (!camera) return;
    if (recording) {
      camera.stopRecording();
      return;
    }
    setElapsed(0);
    setRecording(true);
    try {
      const result = await camera.recordAsync({ maxDuration: MAX_VIDEO_SECONDS, maxFileSize: MAX_VIDEO_BYTES });
      if (result?.uri) setVideoUri(result.uri);
    } catch (e) {
      console.warn('Không quay được video:', e);
      appAlert('Không quay được video', friendlyError(e));
    } finally {
      setRecording(false);
    }
  };

  const findOutline = () => {
    if (!photoUri) return;
    const uri = photoUri;
    outlineFor.current = uri;
    setOutlineStatus('loading');
    foodOutline(uri)
      .catch(() => null)
      .then((found) => {
        if (outlineFor.current !== uri) return; // đã chụp ảnh khác
        setOutline(found);
        setOutlineStatus(found ? 'ready' : 'none');
      });
  };

  const discard = () => {
    setPhotoUri(null);
    setVideoUri(null);
    setEdit(NO_EDIT);
    setPanel('none');
    setOutline(null);
    setOutlineStatus('idle');
    outlineFor.current = null;
    setCaption('');
    setRating(0);
    setDish('');
    setPriceText('');
    photoSpotUnknown.current = false;
  };

  /** Bấm huỷ ảnh: bỏ ảnh, và nếu đang dùng vị trí trong ảnh thư viện thì quay về vị trí GPS */
  const cancelCapture = () => {
    const spotWasUnknown = photoSpotUnknown.current;
    discard();
    leavePhotoLocation();
    // Bỏ ảnh thư viện không rõ nơi chụp → chụp mới thì lại gợi ý quán gần nhất như lúc mở camera
    const nearest = nearby[0];
    if (spotWasUnknown && nearest && !loc?.custom) {
      setChoice((prev) => prev ?? { kind: 'existing', place: nearest });
    }
  };

  // Gợi ý món + giá hay gặp ở quán đang chọn (tải trước cả khi chưa chụp để hiện ngay)
  const hintPlaceId = choice?.kind === 'existing' ? choice.place.id : null;
  const [hintState, setHintState] = useState<{ placeId: string; list: DishHint[] } | null>(null);
  useEffect(() => {
    if (!hintPlaceId) return;
    let active = true;
    fetchDishHints(hintPlaceId)
      .then((list) => {
        if (active) setHintState({ placeId: hintPlaceId, list });
      })
      .catch((e) => console.warn('Không tải được gợi ý món:', e));
    return () => {
      active = false;
    };
  }, [hintPlaceId]);
  const dishHints = hintPlaceId && hintState?.placeId === hintPlaceId ? hintState.list : [];
  const dishKey = dish.trim().toLowerCase();

  const pickHint = (hint: DishHint) => {
    setDish(hint.dish);
    if (!priceText.trim() && hint.price) setPriceText(formatMoney(hint.price).replace(/đ$/, ''));
  };

  // Ảnh / video tạm trong cache: bỏ ảnh, gửi xong hay đóng camera → xoá file (đang gửi thì bước gửi tự dọn)
  useEffect(
    () => () => {
      if (!sendingRef.current) deleteTempFile(photoUri);
    },
    [photoUri]
  );
  useEffect(
    () => () => {
      if (!sendingRef.current) deleteTempFile(videoUri);
    },
    [videoUri]
  );

  // Đã nhập / chỉnh gì đó ngoài tấm ảnh → hỏi trước khi bỏ
  const hasDraft =
    captured &&
    !!(
      videoUri ||
      caption.trim() ||
      dish.trim() ||
      priceText.trim() ||
      rating > 0 ||
      isEdited(edit) ||
      (choice?.kind === 'new' && newPlaceName.trim())
    );

  const confirmDiscard = (onDiscard: () => void) =>
    appAlert(videoUri ? 'Bỏ video này?' : 'Bỏ ảnh này?', undefined, [
      { text: 'Thôi', style: 'cancel' },
      { text: 'Bỏ', style: 'destructive', onPress: onDiscard },
    ]);

  // Đóng camera (nút X, nút Back của Android, web) khi đang có bản nháp → hỏi trước
  usePreventRemove(hasDraft && !sending, ({ repeat }) =>
    confirmDiscard(() => {
      discard();
      repeat();
    })
  );

  const send = async (photoEdit: PhotoEdit = edit): Promise<void> => {
    if (!captured || sending) return;
    // Cú chạm để đóng bàn phím lỡ rơi trúng nút Gửi → bỏ qua, chưa gửi
    if (keyboard.visible || keyboard.justHidden()) {
      Keyboard.dismiss();
      return;
    }
    // Premium hết hạn sau khi quay → mời gia hạn, không tải video lên để rồi bị server từ chối
    if (videoUri && !isPremiumUntil(premiumUntil)) {
      needPremiumForVideo();
      return;
    }
    // Đã thử hiệu ứng Premium mà chưa có Premium → mua, hoặc gửi bản bỏ hiệu ứng đó
    if (photoUri && !premium && usesPremium(photoEdit)) {
      const plain = withoutPremium(photoEdit);
      if (!PREMIUM_UPSELL) return send(plain);
      appAlert('Hiệu ứng Premium', undefined, [
        { text: 'Để sau', style: 'cancel' },
        {
          text: 'Gửi bản thường',
          onPress: () => {
            setEdit(plain);
            send(plain);
          },
        },
        { text: 'Xem Premium', onPress: openPremium },
      ]);
      return;
    }
    // Ô món / giá chỉ hiện khi đã chọn quán → bỏ quán thì không gửi (cũng không kiểm tra) món / giá đang ẩn.
    // Vẫn giữ chữ đã gõ để chọn lại quán là có lại.
    const withPlace = !!choice;
    const price = withPlace && priceText.trim() ? parseAmount(priceText) : null;
    if (withPlace && priceText.trim() && (price === null || price > MAX_AMOUNT)) {
      appAlert('Giá chưa hợp lệ');
      return;
    }
    if (choice?.kind === 'new' && !newPlaceName.trim()) {
      appAlert('Thiếu tên quán');
      return;
    }

    setSending(true);
    sendingRef.current = true;
    // Ảnh tạm tạo riêng cho lần gửi này (ảnh đã chỉnh / ảnh bìa video) → xoá khi gửi xong
    let upload: string | null = null;
    try {
      let placeId: string | null = null;
      if (choice?.kind === 'existing') {
        placeId = choice.place.id;
      } else if (choice?.kind === 'new' && loc) {
        // Quán này đã có người ghim gần đây → dùng lại, không tạo trùng
        const duplicate = findDuplicatePlace(newPlaceName, nearby);
        if (duplicate) {
          placeId = duplicate.id;
          setChoice({ kind: 'existing', place: duplicate });
          setNewPlaceName('');
        }
      }
      if (choice?.kind === 'new' && loc && !placeId) {
        // Địa chỉ của vị trí đang dùng chưa tra xong → đợi nốt
        const pending = pendingAddress.current;
        const address = loc.address || (pending && sameSpot(pending, loc) ? await pending.promise : '');
        const created = await contributeNewPlace(newPlaceName, loc.latitude, loc.longitude, address, newPlaceTags);
        placeId = created.id;
        // Giờ mở cửa là tuỳ chọn; lưu lỗi (vd server chưa bật) không làm hỏng lần check-in
        if (newPlaceHours.trim()) {
          await setPlaceInfo(created.id, { open_hours: newPlaceHours.trim(), price_level: null }).catch(() => {});
        }
        const added: PlaceOption = { id: created.id, name: created.name };
        setNearby((prev) => [added, ...prev]);
        setChoice({ kind: 'existing', place: added });
        setNewPlaceName('');
        setNewPlaceTags([]);
        setNewPlaceHours('');
      }

      // Video: ảnh bìa = khung hình đầu. Ảnh: áp bộ lọc + chỉnh sửa
      upload = videoUri ? await videoPoster(videoUri) : await applyEdit(photoUri!, photoEdit, premium ? 92 : 80, outline);
      const postId = await createPost({
        localUri: upload,
        videoUri,
        caption,
        placeId,
        // Món / giá đi kèm quán: bài không gắn quán thì không lưu
        dish: placeId ? dish : '',
        price: placeId ? price : null,
      });
      // Chấm sao nhanh → thành 1 đánh giá mới của tôi, gắn với đúng món vừa check-in
      let reviewSaved = true;
      if (placeId && rating > 0) {
        try {
          await saveReview(placeId, rating, undefined, undefined, postId);
        } catch (e) {
          // saveReview đổi lỗi "server chưa có cột post_id" thành lỗi thường (không có code) → lưu lại không gắn món.
          // Lỗi từ server / mạng (có code: đủ 10 đánh giá ở quán, mất mạng…) thì không thử lại mà báo người dùng.
          const linkMissing = !!postId && e instanceof Error && !('code' in e);
          try {
            if (!linkMissing) throw e;
            await saveReview(placeId, rating);
          } catch (e2: any) {
            console.warn('Không lưu được đánh giá:', e2?.message ?? e2);
            reviewSaved = false;
          }
        }
      }
      // Gửi xong: ảnh / video tạm hết dùng, cho phép xoá như lúc bỏ ảnh
      sendingRef.current = false;
      if (mounted.current) discard();
      // Món vừa ghi → lần sau gợi ý món của quán có cả món này
      if (placeId && dish.trim()) forgetDishHints(placeId);
      // Hôm nay đã đăng → bỏ nhắc check-in / nhắc giữ chuỗi của hôm nay (không bắt người dùng đợi)
      syncReminders({ postedToday: true }).catch((e) => console.warn('Không cập nhật được lời nhắc:', e));
      // Vừa đăng ảnh → hỏi quyền báo khi bạn bè thả tim / bình luận
      askPushAtGoodMoment();
      refreshWidget();
      // Đóng camera → mở Bảng tin, cuộn tới món vừa đăng (nếu người dùng chưa tự rời camera)
      if (mounted.current) {
        goBack();
        router.navigate(postId ? { pathname: '/feed', params: { post: postId } } : '/feed');
      }
      if (!reviewSaved) appAlert('Chưa lưu được đánh giá');
    } catch (e: any) {
      // Premium hết hạn khi gửi video: server chặn bài (hint premium_required) hoặc kho video từ chối file (lỗi quyền RLS)
      if (videoUri && (e?.hint === 'premium_required' || /row-level security/i.test(e?.message ?? ''))) {
        needPremiumForVideo();
      } else if (!handlePremiumError(e)) {
        console.warn('Gửi check-in lỗi:', e);
        appAlert('Gửi thất bại', friendlyError(e));
      }
    } finally {
      sendingRef.current = false;
      if (upload && upload !== photoUri) deleteTempFile(upload);
      // Đã rời camera giữa lúc gửi → không còn ai dùng ảnh / video tạm
      if (!mounted.current) {
        deleteTempFile(photoUri);
        deleteTempFile(videoUri);
      }
      setSending(false);
    }
  };

  if (!permission) return <View style={styles.screen} />;

  // Chưa có quyền camera vẫn check-in được bằng ảnh có sẵn trong thư viện (không cần quyền)
  if (!permission.granted && !captured) {
    const settings = mustOpenSettings(permission);
    return (
      <View style={[styles.screen, styles.permission]}>
        <StatusBar style={statusBarStyle} />
        {/* Màn toàn màn hình trên iOS không vuốt xuống để đóng được → luôn có nút đóng */}
        <View style={[styles.permissionClose, { top: insets.top + 8 }]}>
          <IconButton icon="close" label="Đóng camera" onPress={() => goBack()} />
        </View>
        <Ionicons name="camera" size={56} color={colors.accent} />
        <Text style={styles.permissionTitle}>Forket cần dùng camera</Text>
        <Button
          label={settings ? 'Mở Cài đặt' : 'Cho phép camera'}
          size="lg"
          onPress={settings ? openAppSettings : requestPermission}
          disabled={capturing}
          style={styles.permissionBtn}
        />
        <Button
          label="Chọn từ thư viện"
          icon="images-outline"
          variant="ghost"
          loading={capturing}
          onPress={() => void pickFromLibrary()}
        />
      </View>
    );
  }

  const locationLabel =
    choice?.kind === 'existing'
      ? choice.place.name
      : choice?.kind === 'new'
        ? newPlaceName.trim() || 'Quán mới'
        : loc
          ? loc.address.split(',')[0] || (photoLocated ? 'Vị trí trong ảnh' : 'Vị trí hiện tại')
          : locFailed
            ? 'Không có vị trí'
            : 'Đang tìm vị trí…';

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <StatusBar style={statusBarStyle} />
      <View
        style={[styles.content, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}
        {...swipeHandlers}
      >
        {/* Thanh trên: đóng · vị trí */}
        <View style={styles.topBar}>
          <IconButton icon="close" label="Đóng camera" onPress={() => goBack()} />
          <Pressable
            style={({ pressed }) => [styles.locationPill, pressed && styles.pillPressed]}
            onPress={() => {
              Keyboard.dismiss();
              setLocSheetOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Vị trí: ${locationLabel}. Bấm để đổi`}
          >
            <Ionicons
              name={photoLocated ? 'image' : loc?.custom ? 'pin' : 'location'}
              size={14}
              color={loc?.custom ? colors.caramel : colors.accent}
            />
            <Text style={styles.locationText} numberOfLines={1}>
              {locationLabel}
            </Text>
            <Ionicons name="chevron-down" size={14} color={colors.textMuted} />
          </Pressable>
          {!captured && mode === 'photo' ? (
            <IconButton
              icon={flash ? 'flash' : 'flash-off'}
              label={flash ? 'Tắt đèn flash' : 'Bật đèn flash'}
              color={flash ? colors.accent : colors.text}
              onPress={() => setFlash((f) => !f)}
            />
          ) : (
            <View style={styles.topSpacer} />
          )}
        </View>

        <ScrollView
          style={styles.centerScroll}
          contentContainerStyle={styles.center}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}
          scrollEnabled={captured && panel !== 'draw'}
        >
          {/* Khung ảnh vuông bo góc — chạm vào ảnh để đóng bàn phím */}
          <Pressable
            style={[styles.viewfinder, { width: size, height: size }]}
            // Web: bấm vào ô lời nhắn cũng lan lên khung ảnh → dismiss làm ô mất focus ngay (trình duyệt tự bỏ focus khi bấm chỗ khác)
            onPress={captured && Platform.OS !== 'web' ? Keyboard.dismiss : undefined}
            disabled={!captured || Platform.OS === 'web'}
            accessible={false}
          >
            {videoUri ? (
              <PostVideo uri={videoUri} />
            ) : photoUri ? (
              // Nét vẽ tay do DrawLayer vẽ đè lên → chỉ vẽ tay thì không cần giải mã ảnh bằng Skia
              isEdited({ ...edit, strokes: [] }) ? (
                <FilteredPhoto uri={photoUri} edit={edit} size={size} outline={outline} />
              ) : (
                <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
              )
            ) : (
              <ZoomableCamera
                cameraRef={cameraRef}
                facing={facing}
                flash={flash}
                mode={mode === 'video' ? 'video' : 'picture'}
                mute={!micPermission?.granted}
                locked={recording}
              />
            )}

            {recording && (
              <View style={styles.recBadge} pointerEvents="none">
                <View style={styles.recDot} />
                <Text style={styles.recText}>
                  0:{String(elapsed).padStart(2, '0')} / 0:{String(MAX_VIDEO_SECONDS).padStart(2, '0')}
                </Text>
              </View>
            )}

            {captured && panel === 'none' && (
              <TextInput
                style={styles.captionInput}
                value={caption}
                onChangeText={setCaption}
                placeholder="Thêm lời nhắn…"
                placeholderTextColor="rgba(255,255,255,0.8)"
                maxLength={60}
                returnKeyType="done"
                submitBehavior="blurAndSubmit"
              />
            )}

            {photoUri && !videoUri && FILTERS_SUPPORTED && (
              <DrawLayer
                size={size}
                strokes={edit.strokes}
                active={panel === 'draw'}
                color={drawColor}
                width={drawWidth}
                onChange={(strokes) => setEdit((prev) => ({ ...prev, strokes }))}
              />
            )}

            {/* Nút mở công cụ chỉnh ảnh: mặc định ẩn cho gọn, bấm mới hiện */}
            {photoUri && !videoUri && FILTERS_SUPPORTED && !sending && (
              <View style={styles.toolBtns} pointerEvents="box-none">
                <Pressable
                  style={[styles.toolBtn, panel === 'adjust' && styles.toolBtnOn]}
                  onPress={() => setPanel(panel === 'adjust' ? 'none' : 'adjust')}
                  accessibilityRole="button"
                  accessibilityLabel="Bộ lọc và chỉnh ảnh"
                  accessibilityState={{ selected: panel === 'adjust' }}
                  hitSlop={6}
                >
                  <Ionicons name="color-filter" size={22} color={panel === 'adjust' ? colors.onAccent : colors.onPhoto} />
                </Pressable>
                <Pressable
                  style={[styles.toolBtn, panel === 'draw' && styles.toolBtnOn]}
                  onPress={() => setPanel(panel === 'draw' ? 'none' : 'draw')}
                  accessibilityRole="button"
                  accessibilityLabel="Vẽ lên ảnh"
                  accessibilityState={{ selected: panel === 'draw' }}
                  hitSlop={6}
                >
                  <Ionicons name="brush" size={20} color={panel === 'draw' ? colors.onAccent : colors.onPhoto} />
                </Pressable>
              </View>
            )}

            {capturing && (
              <View style={[StyleSheet.absoluteFill, styles.busy]}>
                <ActivityIndicator color={colors.onPhoto} />
              </View>
            )}
          </Pressable>

          {/* Bộ lọc + chỉnh ảnh + vẽ quanh món (một phần miễn phí, còn lại Premium) — chỉ hiện khi bấm "Aa" */}
          {photoUri && FILTERS_SUPPORTED && panel === 'adjust' && (
            <PhotoEditPanel
              uri={photoUri}
              edit={edit}
              onChange={setEdit}
              premium={premium}
              showPremium={PREMIUM_UPSELL}
              outlineStatus={outlineStatus}
              onNeedOutline={findOutline}
            />
          )}

          {/* Vẽ tay: màu, cỡ nét, hoàn tác */}
          {photoUri && FILTERS_SUPPORTED && panel === 'draw' && (
            <DrawTools
              color={drawColor}
              width={drawWidth}
              onColor={setDrawColor}
              onWidth={setDrawWidth}
              canUndo={edit.strokes.length > 0}
              onUndo={() => setEdit((prev) => ({ ...prev, strokes: prev.strokes.slice(0, -1) }))}
              onDone={() => setPanel('none')}
            />
          )}

          {/* Chọn quán (chỉ hiện sau khi chụp; ẩn khi đang chỉnh ảnh / vẽ cho gọn) */}
          {captured && panel === 'none' && (
            <View style={styles.placePicker}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chips}
                keyboardShouldPersistTaps="handled"
              >
                {nearby.map((p) => {
                  const selected = choice?.kind === 'existing' && choice.place.id === p.id;
                  return (
                    <Chip
                      key={p.id}
                      icon="restaurant"
                      label={p.distance_meters != null ? `${p.name} · ${Math.round(p.distance_meters)}m` : p.name}
                      selected={selected}
                      onPress={() => setChoice(selected ? null : { kind: 'existing', place: p })}
                    />
                  );
                })}
                <Chip
                  icon="add"
                  label="Quán mới"
                  selected={choice?.kind === 'new'}
                  disabled={!loc}
                  onPress={() => setChoice(choice?.kind === 'new' ? null : { kind: 'new' })}
                />
              </ScrollView>

              {choice?.kind === 'new' && (
                <TextInput
                  style={styles.newPlaceInput}
                  value={newPlaceName}
                  onChangeText={setNewPlaceName}
                  placeholder="Tên quán"
                  placeholderTextColor={colors.textMuted}
                  returnKeyType="done"
                  submitBehavior="blurAndSubmit"
                  autoFocus
                />
              )}
              {choice?.kind === 'new' && <TagPicker compact value={newPlaceTags} onChange={setNewPlaceTags} />}
              {choice?.kind === 'new' && (
                <TextInput
                  style={styles.newPlaceInput}
                  value={newPlaceHours}
                  onChangeText={setNewPlaceHours}
                  placeholder="Giờ mở cửa"
                  placeholderTextColor={colors.textMuted}
                  maxLength={80}
                  returnKeyType="done"
                  submitBehavior="blurAndSubmit"
                />
              )}
              {choice && (
                <View style={styles.dishRow}>
                  <TextInput
                    style={[styles.newPlaceInput, styles.dishInput]}
                    value={dish}
                    onChangeText={setDish}
                    placeholder="Món"
                    placeholderTextColor={colors.textMuted}
                    maxLength={60}
                    returnKeyType="next"
                  />
                  <TextInput
                    style={[styles.newPlaceInput, styles.priceInput]}
                    value={priceText}
                    onChangeText={setPriceText}
                    placeholder="Giá"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numbers-and-punctuation"
                    maxLength={14}
                    returnKeyType="done"
                    submitBehavior="blurAndSubmit"
                  />
                </View>
              )}
              {/* Món hay gọi ở quán này: chạm để điền món (và giá nếu chưa nhập) */}
              {choice && dishHints.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chips}
                  keyboardShouldPersistTaps="handled"
                >
                  {dishHints.map((hint) => (
                    <Chip
                      key={hint.dish}
                      label={hint.price ? `${hint.dish} · ${shortPrice(hint.price)}` : hint.dish}
                      accessibilityLabel={hint.price ? `${hint.dish}, ${formatMoney(hint.price)}` : hint.dish}
                      selected={dishKey === hint.dish.toLowerCase()}
                      onPress={() => pickHint(hint)}
                    />
                  ))}
                </ScrollView>
              )}
              {choice && (
                <View style={styles.ratingRow}>
                  <Text style={styles.ratingLabel}>Chấm điểm quán</Text>
                  <StarRating value={rating} onChange={setRating} size={26} />
                </View>
              )}
              {choice?.kind === 'new' && loc && (
                <Text style={[styles.gpsHint, !loc.custom && loc.accuracy > 50 && styles.gpsHintWarn]}>
                  {photoLocated
                    ? 'Ghim theo vị trí trong ảnh'
                    : loc.custom
                      ? 'Ghim theo địa chỉ đã chọn'
                      : loc.accuracy > 50
                        ? `GPS lệch ±${Math.round(loc.accuracy)}m`
                        : `GPS chính xác ±${Math.round(loc.accuracy)}m`}
                </Text>
              )}
            </View>
          )}
        </ScrollView>

        {/* Hàng nút điều khiển. Đang gõ phím → chỉ hiện nút "Xong", không hiện nút Gửi */}
        <View style={styles.controls}>
          {captured && keyboard.visible ? (
            <Button label="Xong" icon="checkmark" onPress={Keyboard.dismiss} />
          ) : captured ? (
            <>
              <IconButton
                icon="close"
                label="Huỷ ảnh"
                size={28}
                large
                onPress={() => (hasDraft ? confirmDiscard(cancelCapture) : cancelCapture())}
                disabled={sending}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Gửi"
                accessibilityState={{ busy: sending, disabled: sending }}
                style={({ pressed }) => [styles.sendBtn, pressed && styles.pressed]}
                onPress={() => send()}
                disabled={sending}
              >
                {sending ? (
                  <ActivityIndicator color={colors.onAccent} />
                ) : (
                  <Ionicons name="paper-plane" size={34} color={colors.onAccent} />
                )}
              </Pressable>
              <View style={styles.controlSpacer} />
            </>
          ) : (
            <>
              {/* Check-in muộn bằng ảnh có sẵn (chỉ ảnh, không video) */}
              {mode === 'photo' ? (
                <IconButton
                  icon="images"
                  label="Chọn từ thư viện"
                  size={24}
                  large
                  disabled={capturing}
                  onPress={() => void pickFromLibrary()}
                />
              ) : (
                <View style={styles.controlSpacer} />
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={mode === 'video' ? (recording ? 'Dừng quay' : 'Quay video') : 'Chụp ảnh'}
                style={({ pressed }) => [
                  styles.shutterRing,
                  mode === 'video' && styles.shutterRingVideo,
                  pressed && styles.pressed,
                ]}
                onPress={mode === 'video' ? toggleRecording : takePhoto}
                disabled={capturing}
              >
                <View
                  style={
                    mode === 'photo' ? styles.shutterInner : recording ? styles.shutterStop : styles.shutterRec
                  }
                />
              </Pressable>
              <IconButton
                icon="camera-reverse"
                label="Đổi camera"
                size={26}
                large
                disabled={recording}
                onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
              />
            </>
          )}
        </View>

        {/* Ảnh / Video (video: Premium) */}
        {!captured && canVideo && (
          <View style={[styles.modeRow, recording && styles.dimmed]} pointerEvents={recording ? 'none' : 'auto'}>
            <SegmentedControl
              options={[
                { key: 'photo', label: 'Ảnh' },
                { key: 'video', label: 'Video', icon: premium ? undefined : 'lock-closed' },
              ]}
              value={mode}
              onChange={switchMode}
            />
          </View>
        )}
      </View>
      <LocationPickerSheet
        visible={locSheetOpen}
        onClose={() => setLocSheetOpen(false)}
        current={loc}
        onUseGps={() => relocateByGps()}
        onPickAddress={pickAddress}
        onPickPlace={pickSavedPlace}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    gap: 12,
  },
  locationPill: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  locationText: { color: colors.text, fontWeight: '600', fontSize: 14, flexShrink: 1 },
  centerScroll: { flex: 1 },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  pillPressed: { opacity: 0.8 },
  toolBtns: { position: 'absolute', top: 14, right: 14, gap: 10 },
  toolBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolBtnOn: { backgroundColor: colors.accent },
  dimmed: { opacity: 0.4 },
  viewfinder: {
    borderRadius: radius.viewfinder,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderCurve: 'continuous',
  },
  captionInput: {
    position: 'absolute',
    bottom: 20,
    alignSelf: 'center',
    maxWidth: '85%',
    minWidth: 160,
    textAlign: 'center',
    color: colors.onPhoto,
    fontSize: 16,
    fontWeight: '700',
    backgroundColor: colors.overlay,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  busy: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.overlay },
  dishRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  dishInput: { flex: 1, marginHorizontal: 0 },
  priceInput: { width: 110, marginHorizontal: 0 },
  placePicker: { width: '100%', gap: 10 },
  chips: { paddingHorizontal: 16, gap: 8 },
  newPlaceInput: {
    marginHorizontal: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 44,
    fontSize: 15,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  ratingLabel: { color: colors.text, fontWeight: '600', fontSize: 14 },
  gpsHint: { color: colors.textMuted, fontSize: 12, marginHorizontal: 16 },
  gpsHintWarn: { color: colors.accent },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingVertical: 12,
  },
  controlSpacer: { width: 52 },
  topSpacer: { width: ICON_BUTTON_SIZE },
  shutterRing: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 4,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: { width: 66, height: 66, borderRadius: 33, backgroundColor: colors.accent },
  shutterRingVideo: { borderColor: colors.danger },
  shutterRec: { width: 66, height: 66, borderRadius: 33, backgroundColor: colors.danger },
  shutterStop: { width: 30, height: 30, borderRadius: 6, backgroundColor: colors.danger },
  recBadge: {
    position: 'absolute',
    top: 14,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.overlay,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  recDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
  recText: { color: colors.onPhoto, fontWeight: '700', fontSize: 13, fontVariant: ['tabular-nums'] },
  modeRow: { alignSelf: 'center', width: 220, paddingBottom: 4 },
  sendBtn: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { transform: [{ scale: 0.92 }] },
  permission: { alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  permissionClose: { position: 'absolute', left: 16 },
  permissionTitle: { color: colors.text, fontSize: 22, fontWeight: '800', textAlign: 'center' },
  permissionBtn: { alignSelf: 'center', marginTop: 12 },
});
