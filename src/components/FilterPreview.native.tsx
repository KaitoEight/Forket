import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Canvas,
  ColorMatrix,
  createPicture,
  Picture as SkiaPicture,
  Image as SkiaImage,
  RadialGradient,
  Rect,
  Skia,
  vec,
  type SkImage,
} from '@shopify/react-native-skia';
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AdjustSlider } from '@/components/AdjustSlider';
import { Text } from '@/components/AppText';
import { SegmentedControl, type SegmentOption } from '@/components/ui/SegmentedControl';
import { colors, radius } from '@/constants/theme';
import { drawDoodle } from '@/lib/doodleDraw';
import { OUTLINE_SUPPORTED } from '@/lib/foodOutline';
import {
  ADJUST_TOOLS,
  DOODLES,
  editMatrix,
  PHOTO_FILTERS,
  vignetteAlpha,
  type AdjustKey,
  type DoodleId,
  type FoodOutline,
  type ColorMatrix as Matrix,
  type PhotoEdit,
} from '@/lib/photoFilters';

export const FILTERS_SUPPORTED = true;

export type OutlineStatus = 'idle' | 'loading' | 'ready' | 'none';

type IconName = ComponentProps<typeof Ionicons>['name'];

// ---------- Ảnh gốc giải mã 1 lần ----------
// Ảnh xem trước và các ô bộ lọc dùng chung 1 ảnh đã giải mã (ảnh full-res 1080–2048px, giải mã 2 lần là tốn gấp đôi bộ nhớ)

type DecodedImage = { image: SkImage | null; promise: Promise<SkImage | null>; users: number };
const decodedImages = new Map<string, DecodedImage>();

function acquireImage(uri: string) {
  let entry = decodedImages.get(uri);
  if (!entry) {
    const created: DecodedImage = {
      image: null,
      users: 0,
      promise: Skia.Data.fromURI(uri)
        .then((data) => Skia.Image.MakeImageFromEncoded(data))
        .catch(() => null),
    };
    created.promise.then((image) => {
      created.image = image;
    });
    decodedImages.set(uri, created);
    entry = created;
  }
  entry.users += 1;
  return entry;
}

function releaseImage(uri: string, entry: DecodedImage) {
  entry.users -= 1;
  // Đợi chút rồi mới bỏ: ảnh xem trước và bảng chỉnh hay tắt / mở nối nhau
  setTimeout(() => {
    if (entry.users <= 0 && decodedImages.get(uri) === entry) decodedImages.delete(uri);
  }, 1000);
}

function useSharedImage(uri: string): SkImage | null {
  // Đã có nơi khác giải mã xong → dùng ngay, không nháy trống
  const [loaded, setLoaded] = useState(() => ({ uri, image: decodedImages.get(uri)?.image ?? null }));
  useEffect(() => {
    const entry = acquireImage(uri);
    let active = true;
    entry.promise.then((image) => {
      if (active) setLoaded((prev) => (prev.uri === uri && prev.image === image ? prev : { uri, image }));
    });
    return () => {
      active = false;
      releaseImage(uri, entry);
    };
  }, [uri]);
  return loaded.uri === uri ? loaded.image : null;
}

function Picture({ image, matrix, size }: { image: SkImage; matrix: Matrix | null; size: number }) {
  return (
    <SkiaImage image={image} x={0} y={0} width={size} height={size} fit="cover">
      {matrix && <ColorMatrix matrix={matrix} />}
    </SkiaImage>
  );
}

/** Tối 4 góc ảnh (cùng công thức với lúc xuất ảnh trong applyFilter) */
export function Vignette({ size, alpha }: { size: number; alpha: number }) {
  if (alpha <= 0) return null;
  return (
    <Rect x={0} y={0} width={size} height={size}>
      <RadialGradient
        c={vec(size / 2, size / 2)}
        r={size * 0.75}
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0)', `rgba(0,0,0,${alpha})`]}
        positions={[0, 0.45, 1]}
      />
    </Rect>
  );
}

/** Nét vẽ quanh món (cùng hàm vẽ với lúc xuất ảnh) */
function Doodle({ outline, doodle, size }: { outline: FoodOutline | null; doodle: DoodleId; size: number }) {
  const picture = useMemo(
    () =>
      outline && doodle !== 'none'
        ? createPicture((canvas) => drawDoodle(canvas, outline, doodle, size, size), { width: size, height: size })
        : null,
    [outline, doodle, size]
  );
  return picture ? <SkiaPicture picture={picture} /> : null;
}

/** Ảnh vuông đã chỉnh (xem trước) */
export function FilteredPhoto({
  uri,
  edit,
  size,
  outline = null,
}: {
  uri: string;
  edit: PhotoEdit;
  size: number;
  outline?: FoodOutline | null;
}) {
  const image = useSharedImage(uri);
  if (!image) return null;
  return (
    <Canvas style={{ width: size, height: size }}>
      <Picture image={image} matrix={editMatrix(edit)} size={size} />
      <Vignette size={size} alpha={vignetteAlpha(edit)} />
      <Doodle outline={outline} doodle={edit.doodle} size={size} />
    </Canvas>
  );
}

/** Ổ khoá nhỏ trên mục Premium (vẫn bấm thử được, khi gửi mới cần Premium) */
function LockBadge() {
  return (
    <View style={styles.lock}>
      <Ionicons name="lock-closed" size={10} color="#FFFFFF" />
    </View>
  );
}

const THUMB = 64;

type Tab = 'filter' | 'adjust' | 'doodle';

/**
 * Bảng chỉnh ảnh dưới ảnh vừa chụp: Bộ lọc (kèm độ mạnh) · Chỉnh sửa (thanh kéo) · Vẽ (nét quanh món).
 * Người dùng Free thử được mọi mục; mục Premium có ổ khoá, khi gửi ảnh mới hỏi mua.
 * showPremium = false: ẩn hẳn các mục Premium (khi tắt lời mời mua).
 */
export function PhotoEditPanel({
  uri,
  edit,
  onChange,
  premium,
  showPremium,
  outlineStatus,
  onNeedOutline,
}: {
  uri: string;
  edit: PhotoEdit;
  onChange: (edit: PhotoEdit) => void;
  premium: boolean;
  showPremium: boolean;
  outlineStatus: OutlineStatus;
  onNeedOutline: () => void;
}) {
  const image = useSharedImage(uri);
  const [tab, setTab] = useState<Tab>('filter');
  const [tool, setTool] = useState<AdjustKey>('brightness');

  const visible = (item: { free?: boolean }) => premium || showPremium || !!item.free;
  const locked = (item: { free?: boolean }) => !premium && !item.free;
  const filters = PHOTO_FILTERS.filter(visible);
  const tools = ADJUST_TOOLS.filter(visible);
  const doodles = DOODLES.filter(visible);
  const current = tools.find((t) => t.key === tool) ?? tools[0];

  const tabs: SegmentOption<Tab>[] = [
    { key: 'filter', label: 'Bộ lọc' },
    { key: 'adjust', label: 'Chỉnh sửa' },
    ...(OUTLINE_SUPPORTED ? [{ key: 'doodle' as const, label: 'Vẽ' }] : []),
  ];

  const pickDoodle = (id: DoodleId) => {
    onChange({ ...edit, doodle: id });
    if (id !== 'none' && outlineStatus === 'idle') onNeedOutline();
  };

  return (
    <View style={styles.panel}>
      <SegmentedControl options={tabs} value={tab} onChange={setTab} style={styles.tabs} />

      {tab === 'filter' ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.row}
            keyboardShouldPersistTaps="handled"
          >
            {filters.map((f) => {
              const selected = f.id === edit.filterId;
              return (
                <Pressable
                  key={f.id}
                  style={styles.item}
                  onPress={() => onChange({ ...edit, filterId: f.id, strength: 100 })}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Bộ lọc ${f.name}`}
                >
                  <View style={[styles.thumb, selected && styles.thumbSelected]}>
                    {image && (
                      <Canvas style={styles.canvas}>
                        <Picture image={image} matrix={f.matrix} size={THUMB} />
                      </Canvas>
                    )}
                    {locked(f) && <LockBadge />}
                  </View>
                  <Text style={[styles.name, selected && styles.nameSelected]}>{f.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {edit.filterId !== 'none' && (
            <AdjustSlider
              label="Độ mạnh bộ lọc"
              value={edit.strength}
              min={0}
              defaultValue={100}
              onChange={(strength) => onChange({ ...edit, strength })}
            />
          )}
        </>
      ) : tab === 'adjust' ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.row}
            keyboardShouldPersistTaps="handled"
          >
            {tools.map((t) => {
              const selected = t.key === tool;
              const changed = edit.adjust[t.key] !== 0;
              return (
                <Pressable
                  key={t.key}
                  style={styles.item}
                  onPress={() => setTool(t.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={t.name}
                >
                  <View style={[styles.toolIcon, selected && styles.thumbSelected]}>
                    <Ionicons name={t.icon as IconName} size={24} color={selected ? colors.accent : colors.text} />
                    {changed && <View style={styles.changedDot} />}
                    {locked(t) && <LockBadge />}
                  </View>
                  <Text style={[styles.name, selected && styles.nameSelected]}>{t.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <AdjustSlider
            label={current.name}
            value={edit.adjust[current.key]}
            min={current.min}
            onChange={(v) => onChange({ ...edit, adjust: { ...edit.adjust, [current.key]: v } })}
          />
        </>
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.row}
            keyboardShouldPersistTaps="handled"
          >
            {doodles.map((d) => {
              const selected = d.id === edit.doodle;
              return (
                <Pressable
                  key={d.id}
                  style={styles.item}
                  onPress={() => pickDoodle(d.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={d.name}
                >
                  <View style={[styles.toolIcon, selected && styles.thumbSelected]}>
                    <Ionicons name={d.icon as IconName} size={24} color={selected ? colors.accent : colors.text} />
                    {locked(d) && <LockBadge />}
                  </View>
                  <Text style={[styles.name, selected && styles.nameSelected]}>{d.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {edit.doodle !== 'none' && outlineStatus === 'loading' && (
            <View style={styles.status}>
              <ActivityIndicator color={colors.textMuted} />
            </View>
          )}
          {edit.doodle !== 'none' && outlineStatus === 'none' && (
            <View style={styles.status}>
              <Text style={styles.statusText}>Không thấy món ăn</Text>
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { width: '100%', gap: 10 },
  tabs: { marginHorizontal: 16 },
  row: { paddingHorizontal: 16, gap: 10 },
  item: { alignItems: 'center', gap: 4, minWidth: THUMB + 4 },
  thumb: {
    width: THUMB + 4,
    height: THUMB + 4,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: 'transparent',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbSelected: { borderColor: colors.accent },
  canvas: { width: THUMB, height: THUMB, borderRadius: 12, overflow: 'hidden' },
  toolIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changedDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: colors.accent,
  },
  lock: {
    position: 'absolute',
    right: 3,
    bottom: 3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  status: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  statusText: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  name: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  nameSelected: { color: colors.accent, fontWeight: '800' },
});
