import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Button } from '@/components/ui/Button';
import { colors, radius } from '@/constants/theme';
import type { Stroke } from '@/lib/photoFilters';

/** Màu bút vẽ + tên đọc cho trình đọc màn hình */
const PALETTE = [
  { color: '#FFFFFF', name: 'Trắng' },
  { color: '#111111', name: 'Đen' },
  { color: '#E0412F', name: 'Đỏ' },
  { color: '#F4B63D', name: 'Vàng' },
  { color: '#3A9158', name: 'Xanh lá' },
  { color: '#3D8BE0', name: 'Xanh dương' },
  { color: '#E05AA6', name: 'Hồng' },
] as const;

export const DRAW_COLORS: string[] = PALETTE.map((p) => p.color);
export const DRAW_WIDTHS = [0.008, 0.016, 0.032];
const WIDTH_LABELS = ['Nhỏ', 'Vừa', 'Lớn'];

/** '#E0412F' → 'Đỏ' */
export function drawColorName(color: string) {
  return PALETTE.find((p) => p.color.toLowerCase() === color.toLowerCase())?.name ?? 'Màu khác';
}

/** Cỡ nét → 'Nhỏ' / 'Vừa' / 'Lớn' */
export function drawWidthLabel(width: number) {
  return WIDTH_LABELS[DRAW_WIDTHS.indexOf(width)] ?? 'Cỡ nét';
}

function pathOf(stroke: Stroke, size: number) {
  const [first, ...rest] = stroke.points;
  if (!first) return '';
  let d = `M ${first.x * size} ${first.y * size}`;
  if (rest.length === 0) d += ` L ${first.x * size + 0.01} ${first.y * size}`;
  for (const p of rest) d += ` L ${p.x * size} ${p.y * size}`;
  return d;
}

function StrokePath({ stroke, size }: { stroke: Stroke; size: number }) {
  return (
    <Path
      d={pathOf(stroke, size)}
      stroke={stroke.color}
      strokeWidth={stroke.width * size}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />
  );
}

/**
 * Lớp vẽ tay phủ lên ảnh vuông `size`. active = true → nhận cử chỉ vẽ; false → chỉ hiển thị các nét đã vẽ.
 * Toạ độ lưu theo 0–1 nên xuất ảnh ở độ phân giải nào cũng khớp.
 * Nét đang vẽ giữ ở đây, nhấc tay mới báo onChange 1 lần (không bắt cả màn hình vẽ lại mỗi lần ngón tay di chuyển).
 */
export function DrawLayer({
  size,
  strokes,
  active,
  color,
  width,
  onChange,
}: {
  size: number;
  strokes: Stroke[];
  active: boolean;
  color: string;
  width: number;
  onChange: (strokes: Stroke[]) => void;
}) {
  // PanResponder tạo 1 lần → đọc giá trị mới nhất qua ref
  const latest = useRef({ strokes, color, width, size, onChange });
  useEffect(() => {
    latest.current = { strokes, color, width, size, onChange };
  });
  const current = useRef<Stroke | null>(null);
  const [drawing, setDrawing] = useState<Stroke | null>(null);

  // eslint-disable-next-line react-hooks/refs -- PanResponder chỉ đọc ref bên trong các hàm xử lý cử chỉ, không đọc lúc render
  const [responder] = useState(() => {
    const point = (e: { nativeEvent: { locationX: number; locationY: number } }) => {
      const s = latest.current.size;
      return {
        x: Math.min(1, Math.max(0, e.nativeEvent.locationX / s)),
        y: Math.min(1, Math.max(0, e.nativeEvent.locationY / s)),
      };
    };
    // Nhấc tay (hoặc cử chỉ bị huỷ) → thêm nét vừa vẽ vào danh sách
    const finish = () => {
      const done = current.current;
      current.current = null;
      setDrawing(null);
      if (done) latest.current.onChange([...latest.current.strokes, done]);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const { color: c, width: w } = latest.current;
        current.current = { color: c, width: w, points: [point(e)] };
        setDrawing(current.current);
      },
      onPanResponderMove: (e) => {
        const cur = current.current;
        if (!cur) return;
        const p = point(e);
        const last = cur.points[cur.points.length - 1];
        if (Math.abs(p.x - last.x) + Math.abs(p.y - last.y) < 0.003) return;
        const next = { ...cur, points: [...cur.points, p] };
        current.current = next;
        setDrawing(next);
      },
      onPanResponderRelease: finish,
      onPanResponderTerminate: finish,
    });
  });

  // Các nét đã xong không đổi khi đang vẽ nét mới → không dựng lại
  const finished = useMemo(
    () => strokes.map((s, i) => <StrokePath key={i} stroke={s} size={size} />),
    [strokes, size]
  );

  if (strokes.length === 0 && !drawing && !active) return null;
  return (
    <View
      style={[StyleSheet.absoluteFill]}
      pointerEvents={active ? 'auto' : 'none'}
      {...(active ? responder.panHandlers : {})}
    >
      <Svg width={size} height={size} pointerEvents="none">
        {finished}
        {drawing && <StrokePath stroke={drawing} size={size} />}
      </Svg>
    </View>
  );
}

/** Thanh công cụ vẽ tay dưới ảnh: màu, cỡ nét, hoàn tác, Xong */
export function DrawTools({
  color,
  width,
  onColor,
  onWidth,
  canUndo,
  onUndo,
  onDone,
  doneSize = 'md',
  style,
}: {
  color: string;
  width: number;
  onColor: (color: string) => void;
  onWidth: (width: number) => void;
  canUndo: boolean;
  onUndo: () => void;
  onDone: () => void;
  doneSize?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.card, style]}>
      <View style={styles.swatchRow}>
        {PALETTE.map((p) => {
          const selected = color === p.color;
          return (
            <Pressable
              key={p.color}
              onPress={() => onColor(p.color)}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={`Màu ${p.name}`}
              accessibilityState={{ selected }}
              style={[styles.swatchRing, selected && styles.ringOn]}
            >
              <View style={[styles.swatch, { backgroundColor: p.color }]} />
            </Pressable>
          );
        })}
      </View>
      <View style={styles.footer}>
        <View style={styles.sizeGroup}>
          {DRAW_WIDTHS.map((w, i) => {
            const selected = width === w;
            const dot = 6 + w * 500;
            return (
              <Pressable
                key={w}
                onPress={() => onWidth(w)}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel={`Nét ${WIDTH_LABELS[i].toLowerCase()}`}
                accessibilityState={{ selected }}
                style={[styles.widthBtn, selected && styles.ringOn]}
              >
                <View style={[styles.widthDot, { width: dot, height: dot }]} />
              </Pressable>
            );
          })}
        </View>
        <View style={styles.actions}>
          <Pressable
            style={[styles.undo, !canUndo && styles.dimmed]}
            disabled={!canUndo}
            onPress={onUndo}
            accessibilityRole="button"
            accessibilityLabel="Hoàn tác nét vẽ"
            accessibilityState={{ disabled: !canUndo }}
          >
            <Ionicons name="return-up-back" size={24} color={colors.text} />
          </Pressable>
          <Button label="Xong" size={doneSize} onPress={onDone} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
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
  ringOn: { borderColor: colors.accent },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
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
  widthDot: { borderRadius: 20, backgroundColor: colors.text },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  undo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dimmed: { opacity: 0.4 },
});
