import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions, useMicrophonePermissions, type CameraType } from 'expo-camera';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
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
import { DRAW_COLORS, DRAW_WIDTHS, DrawLayer } from '@/components/DrawLayer';
import { FilteredPhoto, FILTERS_SUPPORTED, PhotoEditPanel, type OutlineStatus } from '@/components/FilterPreview';
import { IconButton } from '@/components/IconButton';
import { LocationPickerSheet } from '@/components/LocationPickerSheet';
import { PostVideo } from '@/components/PostVideo';
import { StarRating } from '@/components/StarRating';
import { TagPicker } from '@/components/TagPicker';
import { colors, radius, statusBarStyle } from '@/constants/theme';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { usePinch } from '@/hooks/usePinch';
import { useRecheckOnForeground } from '@/hooks/useRecheckOnForeground';
import { useVerticalSwipe } from '@/hooks/useVerticalSwipe';
import { mustOpenSettings, openAppSettings } from '@/lib/permissions';
import {
  contributeNewPlace,
  setPlaceInfo,
  fetchNearbyRecommendations,
  findDuplicatePlace,
  getCurrentLocationAndAddress,
  searchRadiusFor,
  type CurrentLocation,
  type MapPlace,
  type NearbyPlace,
} from '@/services/placeService';
import { MAX_AMOUNT, parseAmount } from '@/lib/money';
import { createPost, squarePhoto, videoPoster } from '@/services/postService';
import { PREMIUM_UPSELL } from '@/constants/app';
import { applyEdit } from '@/lib/applyFilter';
import { foodOutline } from '@/lib/foodOutline';
import { isEdited, NO_EDIT, usesPremium, withoutPremium, type FoodOutline, type PhotoEdit } from '@/lib/photoFilters';
import { askPremium, handlePremiumError, MAX_VIDEO_SECONDS, openPremium, usePremium } from '@/lib/premium';
import { saveReview } from '@/services/reviewService';
import { appAlert } from '@/lib/appAlert';
import { goBack } from '@/lib/navigation';
import { askPushAtGoodMoment } from '@/lib/push';
import { refreshWidget } from '@/lib/widget';

type PlaceChoice = { kind: 'existing'; place: NearbyPlace } | { kind: 'new' } | null;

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
  const { premium } = usePremium();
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

  const [loc, setLoc] = useState<CurrentLocation | null>(null);
  const [locFailed, setLocFailed] = useState(false);
  // Mở từ nút "Check-in" của 1 quán trên bản đồ → chọn sẵn quán đó
  const params = useLocalSearchParams<{ placeId?: string; placeName?: string }>();
  const presetPlace: NearbyPlace | null =
    params.placeId && params.placeName
      ? { id: params.placeId, name: params.placeName, distance_meters: 0 }
      : null;
  const [nearby, setNearby] = useState<NearbyPlace[]>(() => (presetPlace ? [presetPlace] : []));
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

  // Zoom camera bằng 2 ngón (0 = không zoom, 1 = tối đa)
  const [zoom, setZoom] = useState(0);
  const zoomStart = useRef(0);
  const pinchHandlers = usePinch({
    onStart: () => {
      zoomStart.current = zoom;
    },
    onScale: (ratio) => setZoom(Math.min(1, Math.max(0, zoomStart.current + Math.log2(ratio) * 0.25))),
    enabled: () => !captured && !recording,
  });

  // Vuốt xuống (khi chưa chụp) → đóng camera
  const swipeHandlers = useVerticalSwipe({
    onSwipeDown: () => goBack(),
    enabled: () => !captured && !recording && !keyboard.visible,
  });

  // Lấy vị trí ngầm khi mở app để gợi ý quán gần đây
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const current = await getCurrentLocationAndAddress();
        if (cancelled) return;
        setLoc(current);
        // Bán kính giãn theo sai số GPS để không bỏ sót quán ngay cạnh
        const found = await fetchNearbyRecommendations(
          current.latitude,
          current.longitude,
          searchRadiusFor(current.accuracy)
        ).catch((e) => {
          console.warn('Không tải được quán gần đây:', e);
          return [] as NearbyPlace[];
        });
        if (cancelled) return;
        setNearby((prev) => {
          const preset = prev.filter((p) => !found.some((f) => f.id === p.id));
          return [...preset, ...found];
        });
        // Chưa chọn quán nào → gợi ý quán gần nhất
        if (found.length > 0) setChoice((prev) => prev ?? { kind: 'existing', place: found[0] });
      } catch (e) {
        console.warn('Không lấy được vị trí:', e);
        if (!cancelled) setLocFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** Đổi sang vị trí khác (địa chỉ / quán đã chọn, hoặc quay về GPS) và tải lại quán xung quanh */
  const applyLocation = async (next: CurrentLocation, preferred?: NearbyPlace) => {
    setLoc(next);
    setLocFailed(false);
    const radius = next.custom ? 150 : searchRadiusFor(next.accuracy);
    const found = await fetchNearbyRecommendations(next.latitude, next.longitude, radius).catch((e) => {
      console.warn('Không tải được quán gần đây:', e);
      return [] as NearbyPlace[];
    });
    const list = preferred ? [preferred, ...found.filter((f) => f.id !== preferred.id)] : found;
    setNearby(list);
    // Đang tạo quán mới thì giữ nguyên; không thì chọn quán đã chọn / gần nhất ở vị trí mới
    setChoice((prev) => (prev?.kind === 'new' ? prev : list[0] ? { kind: 'existing', place: list[0] } : null));
  };

  const useGps = async () => {
    const current = await getCurrentLocationAndAddress();
    await applyLocation(current);
  };

  const pickAddress = (next: CurrentLocation) => applyLocation(next);

  const pickSavedPlace = (place: MapPlace) =>
    applyLocation(
      { latitude: place.lat, longitude: place.lng, accuracy: 0, address: place.address ?? place.name, custom: true },
      { id: place.id, name: place.name, address: place.address, distance_meters: 0 }
    );

  const takePhoto = async () => {
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    try {
      const pic = await cameraRef.current.takePictureAsync({ quality: premium ? 1 : 0.8 });
      setPhotoUri(await squarePhoto(pic.uri, pic.width, pic.height, premium));
      setOutline(null);
      setOutlineStatus('idle');
    } catch (e: any) {
      appAlert('Không chụp được ảnh', e?.message ?? String(e));
    } finally {
      setCapturing(false);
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
      const result = await camera.recordAsync({ maxDuration: MAX_VIDEO_SECONDS, maxFileSize: 18 * 1024 * 1024 });
      if (result?.uri) setVideoUri(result.uri);
    } catch (e: any) {
      appAlert('Không quay được video', e?.message ?? String(e));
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
  };

  const send = async (photoEdit: PhotoEdit = edit): Promise<void> => {
    if (!captured || sending) return;
    // Cú chạm để đóng bàn phím lỡ rơi trúng nút Gửi → bỏ qua, chưa gửi
    if (keyboard.visible || keyboard.justHidden()) {
      Keyboard.dismiss();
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
    const price = priceText.trim() ? parseAmount(priceText) : null;
    if (priceText.trim() && (price === null || price > MAX_AMOUNT)) {
      appAlert('Giá chưa hợp lệ', 'Nhập giá như 50000, 50k hoặc 1.5tr, hoặc để trống.');
      return;
    }
    if (choice?.kind === 'new' && !newPlaceName.trim()) {
      appAlert('Thiếu tên quán', 'Nhập tên quán để ghim lên bản đồ nhé!');
      return;
    }

    setSending(true);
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
        const created = await contributeNewPlace(
          newPlaceName,
          loc.latitude,
          loc.longitude,
          loc.address,
          newPlaceTags
        );
        placeId = created.id;
        // Giờ mở cửa là tuỳ chọn; lưu lỗi (vd server chưa bật) không làm hỏng lần check-in
        if (newPlaceHours.trim()) {
          await setPlaceInfo(created.id, { open_hours: newPlaceHours.trim(), price_level: null }).catch(() => {});
        }
        const added = { id: created.id, name: created.name, distance_meters: 0 };
        setNearby((prev) => [added, ...prev]);
        setChoice({ kind: 'existing', place: added });
        setNewPlaceName('');
        setNewPlaceTags([]);
        setNewPlaceHours('');
      }

      // Video: ảnh bìa = khung hình đầu. Ảnh: áp bộ lọc + chỉnh sửa
      const localUri = videoUri ? await videoPoster(videoUri) : await applyEdit(photoUri!, photoEdit, premium ? 92 : 80, outline);
      const postId = await createPost({
        localUri,
        videoUri,
        caption,
        placeId,
        lat: loc?.latitude,
        lng: loc?.longitude,
        dish,
        price,
      });
      // Chấm sao nhanh → thành 1 đánh giá mới của tôi, gắn với đúng món vừa check-in.
      // (Server chưa chạy SQL gắn món thì lưu đánh giá không gắn, không để mất sao.)
      if (placeId && rating > 0) {
        await saveReview(placeId, rating, undefined, undefined, postId)
          .catch(() => saveReview(placeId, rating))
          .catch((e) => console.warn('Không lưu được đánh giá:', e?.message ?? e));
      }
      discard();
      // Vừa đăng ảnh → hỏi quyền báo khi bạn bè thả tim / bình luận
      askPushAtGoodMoment();
      refreshWidget();
      // Đóng camera → mở Bảng tin để thấy món vừa đăng
      goBack();
      router.navigate('/feed');
    } catch (e: any) {
      if (!handlePremiumError(e)) appAlert('Gửi thất bại', e?.message ?? String(e));
    } finally {
      setSending(false);
    }
  };

  if (!permission) return <View style={styles.screen} />;

  if (!permission.granted) {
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
        <Text style={styles.permissionText}>
          để bạn chụp và chia sẻ món ngon cùng bạn bè.
        </Text>
        <Pressable style={styles.primaryBtn} onPress={settings ? openAppSettings : requestPermission}>
          <Text style={styles.primaryBtnText}>{settings ? 'Mở Cài đặt' : 'Cho phép camera'}</Text>
        </Pressable>
      </View>
    );
  }

  const locationLabel =
    choice?.kind === 'existing'
      ? choice.place.name
      : choice?.kind === 'new'
        ? newPlaceName.trim() || 'Quán mới'
        : loc
          ? loc.address.split(',')[0] || 'Vị trí hiện tại'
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
            <Ionicons name={loc?.custom ? 'pin' : 'location'} size={14} color={loc?.custom ? colors.caramel : colors.accent} />
            <Text style={styles.locationText} numberOfLines={1}>
              {locationLabel}
            </Text>
            <Ionicons name="chevron-down" size={14} color={colors.textMuted} />
          </Pressable>
          <View style={styles.controlSpacer} />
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
            onPress={captured ? Keyboard.dismiss : undefined}
            disabled={!captured}
            accessible={false}
          >
            {videoUri ? (
              <PostVideo uri={videoUri} />
            ) : photoUri ? (
              isEdited(edit) ? (
                <FilteredPhoto uri={photoUri} edit={edit} size={size} outline={outline} />
              ) : (
                <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
              )
            ) : (
              <View style={StyleSheet.absoluteFill} {...pinchHandlers}>
                <CameraView
                  ref={cameraRef}
                  style={StyleSheet.absoluteFill}
                  facing={facing}
                  flash={flash ? 'on' : 'off'}
                  mirror={facing === 'front'}
                  zoom={zoom}
                  mode={mode === 'video' ? 'video' : 'picture'}
                  videoQuality="720p"
                  videoBitrate={3_000_000}
                  mute={!micPermission?.granted}
                />
              </View>
            )}

            {recording && (
              <View style={styles.recBadge} pointerEvents="none">
                <View style={styles.recDot} />
                <Text style={styles.recText}>
                  0:{String(elapsed).padStart(2, '0')} / 0:{String(MAX_VIDEO_SECONDS).padStart(2, '0')}
                </Text>
              </View>
            )}

            {!captured && zoom > 0.01 && (
              <View style={styles.zoomWrap} pointerEvents="box-none">
                <Pressable style={styles.zoomPill} onPress={() => setZoom(0)} accessibilityLabel="Đặt lại zoom">
                  <Ionicons name="search" size={13} color={colors.onPhoto} />
                  <View style={styles.zoomTrack}>
                    <View style={[styles.zoomFill, { width: `${Math.round(zoom * 100)}%` }]} />
                  </View>
                  <Text style={styles.zoomText}>Đặt lại</Text>
                </Pressable>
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
                  accessibilityLabel="Bộ lọc và chỉnh ảnh"
                  hitSlop={6}
                >
                  <Ionicons name="color-filter" size={22} color={panel === 'adjust' ? colors.onAccent : colors.onPhoto} />
                </Pressable>
                <Pressable
                  style={[styles.toolBtn, panel === 'draw' && styles.toolBtnOn]}
                  onPress={() => setPanel(panel === 'draw' ? 'none' : 'draw')}
                  accessibilityLabel="Vẽ lên ảnh"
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
            <View style={styles.drawCard}>
              <View style={styles.swatchRow}>
                {DRAW_COLORS.map((c) => (
                  <Pressable
                    key={c}
                    onPress={() => setDrawColor(c)}
                    hitSlop={4}
                    accessibilityLabel={`Màu ${c}`}
                    accessibilityState={{ selected: drawColor === c }}
                    style={[styles.swatchRing, drawColor === c && styles.swatchRingOn]}
                  >
                    <View style={[styles.swatch, { backgroundColor: c }]} />
                  </Pressable>
                ))}
              </View>
              <View style={styles.drawFooter}>
                <View style={styles.sizeGroup}>
                  {DRAW_WIDTHS.map((w) => (
                    <Pressable
                      key={w}
                      onPress={() => setDrawWidth(w)}
                      hitSlop={4}
                      accessibilityLabel="Cỡ nét"
                      accessibilityState={{ selected: drawWidth === w }}
                      style={[styles.widthBtn, drawWidth === w && styles.widthBtnOn]}
                    >
                      <View style={{ width: 6 + w * 500, height: 6 + w * 500, borderRadius: 20, backgroundColor: colors.text }} />
                    </Pressable>
                  ))}
                </View>
                <View style={styles.drawActions}>
                  <Pressable
                    style={[styles.drawAction, edit.strokes.length === 0 && styles.dimmed]}
                    disabled={edit.strokes.length === 0}
                    onPress={() => setEdit((prev) => ({ ...prev, strokes: prev.strokes.slice(0, -1) }))}
                    accessibilityLabel="Hoàn tác nét vẽ"
                  >
                    <Ionicons name="return-up-back" size={24} color={colors.text} />
                  </Pressable>
                  <Pressable style={styles.drawDone} onPress={() => setPanel('none')}>
                    <Text style={styles.drawDoneText}>Xong</Text>
                  </Pressable>
                </View>
              </View>
            </View>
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
                    <Pressable
                      key={p.id}
                      style={[styles.chip, selected && styles.chipSelected]}
                      onPress={() => setChoice(selected ? null : { kind: 'existing', place: p })}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                        🍽️ {p.name} · {Math.round(p.distance_meters)}m
                      </Text>
                    </Pressable>
                  );
                })}
                <Pressable
                  disabled={!loc}
                  style={[
                    styles.chip,
                    choice?.kind === 'new' && styles.chipSelected,
                    !loc && styles.chipDisabled,
                  ]}
                  onPress={() => setChoice(choice?.kind === 'new' ? null : { kind: 'new' })}
                >
                  <Text style={[styles.chipText, choice?.kind === 'new' && styles.chipTextSelected]}>
                    ＋ Quán mới
                  </Text>
                </Pressable>
              </ScrollView>

              {choice?.kind === 'new' && (
                <TextInput
                  style={styles.newPlaceInput}
                  value={newPlaceName}
                  onChangeText={setNewPlaceName}
                  placeholder="Tên quán (VD: Bún bò cô Ba)"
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
                  placeholder="Giờ mở cửa (không bắt buộc), vd 06:00 – 21:00"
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
                    placeholder="Món bạn ăn (không bắt buộc)"
                    placeholderTextColor={colors.textMuted}
                    maxLength={60}
                    returnKeyType="next"
                  />
                  <TextInput
                    style={[styles.newPlaceInput, styles.priceInput]}
                    value={priceText}
                    onChangeText={setPriceText}
                    placeholder="Giá, vd 50k"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numbers-and-punctuation"
                    maxLength={14}
                    returnKeyType="done"
                    submitBehavior="blurAndSubmit"
                  />
                </View>
              )}
              {choice && (
                <View style={styles.ratingRow}>
                  <Text style={styles.ratingLabel}>Chấm điểm quán</Text>
                  <StarRating value={rating} onChange={setRating} size={26} />
                </View>
              )}
              {choice?.kind === 'new' && loc && (
                <Text style={[styles.gpsHint, !loc.custom && loc.accuracy > 50 && styles.gpsHintWarn]}>
                  {loc.custom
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
            <Pressable style={styles.doneBtn} onPress={Keyboard.dismiss}>
              <Ionicons name="checkmark" size={18} color={colors.onAccent} />
              <Text style={styles.doneText}>Xong</Text>
            </Pressable>
          ) : captured ? (
            <>
              <IconButton icon="close" label="Huỷ ảnh" size={28} large onPress={discard} disabled={sending} />
              <Pressable
                accessibilityLabel="Gửi"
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
              {mode === 'photo' ? (
                <IconButton
                  icon={flash ? 'flash' : 'flash-off'}
                  label="Đèn flash"
                  size={24}
                  large
                  color={flash ? colors.accent : colors.text}
                  onPress={() => setFlash((f) => !f)}
                />
              ) : (
                <View style={styles.controlSpacer} />
              )}
              <Pressable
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
          <View style={styles.modeRow}>
            {(['photo', 'video'] as const).map((m) => (
              <Pressable
                key={m}
                style={[styles.modeBtn, mode === m && styles.modeBtnActive]}
                onPress={() => switchMode(m)}
                disabled={recording}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === m }}
              >
                {m === 'video' && !premium && <Ionicons name="lock-closed" size={11} color={colors.textMuted} />}
                <Text style={[styles.modeText, mode === m && styles.modeTextActive]}>
                  {m === 'photo' ? 'Ảnh' : 'Video'}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
      <LocationPickerSheet
        visible={locSheetOpen}
        onClose={() => setLocSheetOpen(false)}
        current={loc}
        onUseGps={useGps}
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
  zoomWrap: { position: 'absolute', left: 0, right: 0, bottom: 14, alignItems: 'center' },
  zoomPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.overlay,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  zoomTrack: { width: 80, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  zoomFill: { height: 4, backgroundColor: colors.onPhoto },
  zoomText: { color: colors.onPhoto, fontWeight: '700', fontSize: 12 },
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
  drawCard: {
    alignSelf: 'stretch',
    marginHorizontal: 16,
    padding: 14,
    gap: 12,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  swatchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  swatchRing: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchRingOn: { borderColor: colors.accent },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  drawFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sizeGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  widthBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceHigh,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  widthBtnOn: { borderColor: colors.accent },
  drawActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  drawAction: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dimmed: { opacity: 0.4 },
  drawDone: {
    backgroundColor: colors.accent,
    paddingHorizontal: 22,
    height: 44,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  drawDoneText: { color: colors.onAccent, fontWeight: '800', fontSize: 15 },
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
  chip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
  },
  chipSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipDisabled: { opacity: 0.4 },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  chipTextSelected: { color: colors.onAccent },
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
  doneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    paddingHorizontal: 22,
    height: 48,
    borderRadius: radius.pill,
  },
  doneText: { color: colors.onAccent, fontWeight: '800', fontSize: 16 },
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
  modeRow: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingBottom: 4 },
  modeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.pill,
    minHeight: 36,
  },
  modeBtnActive: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  modeText: { color: colors.textMuted, fontWeight: '700', fontSize: 14 },
  modeTextActive: { color: colors.text },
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
  permissionText: { color: colors.textMuted, fontSize: 15, textAlign: 'center' },
  primaryBtn: {
    marginTop: 12,
    backgroundColor: colors.accent,
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: radius.pill,
  },
  primaryBtnText: { color: colors.onAccent, fontWeight: '800', fontSize: 16 },
});
