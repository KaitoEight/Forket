import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import FreeFoodMap, { type FoodMapHandle, type MapViewport } from '@/components/FreeFoodMap';
import { IconButton } from '@/components/IconButton';
import { Button } from '@/components/ui/Button';
import { colors, radius, shadow } from '@/constants/theme';
import { showLocationError } from '@/lib/locationError';
import {
  distanceMeters,
  fetchPlacesInView,
  friendlyError,
  getQuickPosition,
  type CurrentLocation,
  type MapPlace,
} from '@/services/placeService';

const START_ZOOM = 17;
// Phóng xa hơn mức này thì không tải quán
const MIN_ZOOM = 13;
// Kéo ghim ra xa địa chỉ ban đầu hơn chừng này → địa chỉ đó không còn đúng, tra lại theo ghim
const KEEP_ADDRESS_M = 150;

type Point = { latitude: number; longitude: number };

type Props = {
  /** Điểm mở đầu; null = vị trí hiện tại (không có thì vị trí mặc định của bản đồ) */
  start: Point | null;
  /** Địa chỉ của điểm mở đầu, hoặc địa chỉ người dùng đã gõ mà không tra ra được (`typed`) */
  address?: string;
  /** Địa chỉ do người dùng gõ → giữ nguyên dù kéo ghim đi đâu */
  typed?: boolean;
  onBack: () => void;
  onPickPoint: (loc: CurrentLocation) => Promise<void>;
  onPickPlace: (place: MapPlace) => Promise<void>;
};

/** Bản đồ đặt ghim: kéo bản đồ để ghim giữa màn hình trúng quán, hoặc chạm vào quán đã có */
export function MapPointPicker({ start, address = '', typed, onBack, onPickPoint, onPickPlace }: Props) {
  const insets = useSafeAreaInsets();
  const mapRef = useRef<FoodMapHandle>(null);
  const [center, setCenter] = useState<Point | null>(start);
  const [places, setPlaces] = useState<MapPlace[]>([]);
  const [selected, setSelected] = useState<MapPlace | null>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef(0);
  const moved = useRef(false);
  useEffect(
    () => () => {
      request.current += 1;
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const fly = (c: Point) => {
    mapRef.current?.setUser(c.latitude, c.longitude);
    mapRef.current?.focus(c.latitude, c.longitude, START_ZOOM);
  };

  const locate = async () => {
    setLocating(true);
    try {
      fly(await getQuickPosition());
    } catch (e) {
      showLocationError(e);
    } finally {
      setLocating(false);
    }
  };

  // Không có điểm mở đầu → tự bay về vị trí hiện tại (đã kéo bản đồ rồi thì không giật đi chỗ khác)
  const hasStart = !!start;
  useEffect(() => {
    if (hasStart) return;
    let active = true;
    getQuickPosition()
      .then((c) => {
        if (active && !moved.current) fly(c);
      })
      .catch((e) => console.warn('Không lấy được vị trí:', e));
    return () => {
      active = false;
    };
    // Chỉ chạy 1 lần khi mở
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onViewportChange = (v: MapViewport) => {
    if (v.user) moved.current = true;
    setCenter({ latitude: v.centerLat, longitude: v.centerLng });
    if (timer.current) clearTimeout(timer.current);
    if (v.zoom < MIN_ZOOM) return;
    timer.current = setTimeout(() => {
      const id = ++request.current;
      fetchPlacesInView(v)
        .then((list) => {
          if (request.current === id) setPlaces(list);
        })
        .catch((e) => console.warn('Không tải được quán quanh ghim:', e));
    }, 350);
  };

  const confirm = async () => {
    if (!selected && !center) return;
    setBusy(true);
    setError(null);
    try {
      if (selected) await onPickPlace(selected);
      else if (center) {
        const near =
          !!start && distanceMeters(start.latitude, start.longitude, center.latitude, center.longitude) <= KEEP_ADDRESS_M;
        await onPickPoint({ ...center, accuracy: 0, address: typed || near ? address : '', custom: true });
      }
    } catch (e) {
      setError(friendlyError(e) ?? 'Không dùng được vị trí này');
      setBusy(false);
    }
  };

  return (
    <View style={styles.screen}>
      <View style={styles.flex}>
        <FreeFoodMap
          ref={mapRef}
          places={places}
          selectedId={selected?.id}
          initialCenter={start ?? undefined}
          initialZoom={START_ZOOM}
          onSelect={(id) => setSelected(id ? (places.find((p) => p.id === id) ?? null) : null)}
          onViewportChange={onViewportChange}
        />
        {/* Mũi ghim nằm đúng giữa bản đồ */}
        {!selected && (
          <View style={styles.pinWrap} pointerEvents="none">
            <Ionicons name="location" size={PIN} color={colors.accent} style={styles.pin} />
          </View>
        )}
        <View style={[styles.top, { top: insets.top + 8 }]} pointerEvents="box-none">
          <IconButton icon="arrow-back" label="Quay lại" onPress={onBack} />
        </View>
        <View style={styles.locate}>
          <IconButton icon="locate" label="Vị trí của tôi" onPress={() => void locate()} loading={locating} />
        </View>
      </View>

      <View style={[styles.bar, { paddingBottom: insets.bottom + 16 }]}>
        {selected ? (
          <View style={styles.place}>
            <View style={styles.thumb}>
              {selected.cover_url ? (
                <Image source={{ uri: selected.cover_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
              ) : (
                <Ionicons name="restaurant" size={20} color={colors.caramel} />
              )}
            </View>
            <View style={styles.flex}>
              <Text style={styles.name} numberOfLines={1}>
                {selected.name}
              </Text>
              {!!selected.address && (
                <Text style={styles.sub} numberOfLines={1}>
                  {selected.address}
                </Text>
              )}
            </View>
          </View>
        ) : (
          !!address && (
            <Text style={styles.sub} numberOfLines={2}>
              {address}
            </Text>
          )
        )}
        {!!error && <Text style={styles.error}>{error}</Text>}
        <Button
          label={selected ? 'Chọn quán này' : 'Dùng vị trí này'}
          size="lg"
          full
          loading={busy}
          disabled={!selected && !center}
          onPress={() => void confirm()}
        />
      </View>
    </View>
  );
}

const PIN = 44;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  pinWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  // Đầu nhọn của icon nằm ở đáy → nâng nửa chiều cao cho đầu nhọn trúng tâm
  pin: { transform: [{ translateY: -PIN / 2 + 2 }] },
  top: { position: 'absolute', left: 16 },
  locate: { position: 'absolute', right: 16, bottom: 28 },
  bar: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    marginTop: -16,
    padding: 16,
    gap: 12,
    ...shadow,
  },
  place: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.caramelSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { color: colors.text, fontWeight: '800', fontSize: 16 },
  sub: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  error: { color: colors.danger, fontSize: 14 },
});
