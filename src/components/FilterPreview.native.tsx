import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Canvas,
  ColorMatrix,
  Image as SkiaImage,
  RadialGradient,
  Rect,
  useImage,
  vec,
  type SkImage,
} from '@shopify/react-native-skia';
import { useState, type ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AdjustSlider } from '@/components/AdjustSlider';
import { Text } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';
import {
  ADJUST_TOOLS,
  editMatrix,
  PHOTO_FILTERS,
  vignetteAlpha,
  type AdjustKey,
  type ColorMatrix as Matrix,
  type PhotoEdit,
} from '@/lib/photoFilters';

export const FILTERS_SUPPORTED = true;

type IconName = ComponentProps<typeof Ionicons>['name'];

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

/** Ảnh vuông đã chỉnh (xem trước) */
export function FilteredPhoto({ uri, edit, size }: { uri: string; edit: PhotoEdit; size: number }) {
  const image = useImage(uri);
  if (!image) return null;
  return (
    <Canvas style={{ width: size, height: size }}>
      <Picture image={image} matrix={editMatrix(edit)} size={size} />
      <Vignette size={size} alpha={vignetteAlpha(edit)} />
    </Canvas>
  );
}

const THUMB = 64;

/**
 * Bảng chỉnh ảnh dưới ảnh vừa chụp: tab Bộ lọc (kèm độ mạnh) · tab Chỉnh sửa (các thanh kéo).
 * locked (chưa Premium): mọi thao tác gọi onLocked thay vì đổi ảnh.
 */
export function PhotoEditPanel({
  uri,
  edit,
  onChange,
  locked,
  onLocked,
}: {
  uri: string;
  edit: PhotoEdit;
  onChange: (edit: PhotoEdit) => void;
  locked: boolean;
  onLocked: () => void;
}) {
  const image = useImage(uri);
  const [tab, setTab] = useState<'filter' | 'adjust'>('filter');
  const [tool, setTool] = useState<AdjustKey>('brightness');
  const current = ADJUST_TOOLS.find((t) => t.key === tool)!;

  const guard = (fn: () => void) => () => (locked ? onLocked() : fn());

  return (
    <View style={styles.panel}>
      <View style={styles.tabs}>
        {(
          [
            ['filter', 'Bộ lọc'],
            ['adjust', 'Chỉnh sửa'],
          ] as const
        ).map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setTab(key)}
            style={[styles.tab, tab === key && styles.tabActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === key }}
          >
            {locked && <Ionicons name="lock-closed" size={11} color={colors.textMuted} />}
            <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {tab === 'filter' ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.row}
            keyboardShouldPersistTaps="handled"
          >
            {PHOTO_FILTERS.map((f) => {
              const selected = f.id === edit.filterId;
              return (
                <Pressable
                  key={f.id}
                  style={styles.item}
                  onPress={
                    f.matrix ? guard(() => onChange({ ...edit, filterId: f.id, strength: 100 })) : () => onChange({ ...edit, filterId: 'none' })
                  }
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
              onChange={(strength) => onChange({ ...edit, strength })}
            />
          )}
        </>
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.row}
            keyboardShouldPersistTaps="handled"
          >
            {ADJUST_TOOLS.map((t) => {
              const selected = t.key === tool;
              const changed = edit.adjust[t.key] !== 0;
              return (
                <Pressable
                  key={t.key}
                  style={styles.item}
                  onPress={guard(() => setTool(t.key))}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={t.name}
                >
                  <View style={[styles.toolIcon, selected && styles.thumbSelected]}>
                    <Ionicons name={t.icon as IconName} size={24} color={selected ? colors.accent : colors.text} />
                    {changed && <View style={styles.changedDot} />}
                  </View>
                  <Text style={[styles.name, selected && styles.nameSelected]}>{t.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          {!locked && (
            <AdjustSlider
              label={current.name}
              value={edit.adjust[tool]}
              min={current.min}
              onChange={(v) => onChange({ ...edit, adjust: { ...edit.adjust, [tool]: v } })}
            />
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { width: '100%', gap: 10 },
  tabs: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    minHeight: 36,
    borderRadius: radius.pill,
  },
  tabActive: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  tabText: { color: colors.textMuted, fontWeight: '700', fontSize: 14 },
  tabTextActive: { color: colors.text },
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
  name: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  nameSelected: { color: colors.accent, fontWeight: '800' },
});
