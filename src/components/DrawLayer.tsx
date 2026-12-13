import { useEffect, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import type { Stroke } from '@/lib/photoFilters';

export const DRAW_COLORS = ['#FFFFFF', '#111111', '#E0412F', '#F4B63D', '#3A9158', '#3D8BE0', '#E05AA6'];
export const DRAW_WIDTHS = [0.008, 0.016, 0.032];

function pathOf(stroke: Stroke, size: number) {
  const [first, ...rest] = stroke.points;
  if (!first) return '';
  let d = `M ${first.x * size} ${first.y * size}`;
  if (rest.length === 0) d += ` L ${first.x * size + 0.01} ${first.y * size}`;
  for (const p of rest) d += ` L ${p.x * size} ${p.y * size}`;
  return d;
}

/**
 * Lớp vẽ tay phủ lên ảnh vuông `size`. active = true → nhận cử chỉ vẽ; false → chỉ hiển thị các nét đã vẽ.
 * Toạ độ lưu theo 0–1 nên xuất ảnh ở độ phân giải nào cũng khớp.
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

  // eslint-disable-next-line react-hooks/refs -- PanResponder chỉ đọc ref bên trong các hàm xử lý cử chỉ, không đọc lúc render
  const [responder] = useState(() => {
    const point = (e: { nativeEvent: { locationX: number; locationY: number } }) => {
      const s = latest.current.size;
      return {
        x: Math.min(1, Math.max(0, e.nativeEvent.locationX / s)),
        y: Math.min(1, Math.max(0, e.nativeEvent.locationY / s)),
      };
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const { color: c, width: w } = latest.current;
        current.current = { color: c, width: w, points: [point(e)] };
        latest.current.onChange([...latest.current.strokes, current.current]);
      },
      onPanResponderMove: (e) => {
        const cur = current.current;
        if (!cur) return;
        const p = point(e);
        const last = cur.points[cur.points.length - 1];
        if (Math.abs(p.x - last.x) + Math.abs(p.y - last.y) < 0.003) return;
        const next = { ...cur, points: [...cur.points, p] };
        current.current = next;
        const list = latest.current.strokes;
        latest.current.onChange([...list.slice(0, -1), next]);
      },
      onPanResponderRelease: () => {
        current.current = null;
      },
      onPanResponderTerminate: () => {
        current.current = null;
      },
    });
  });

  if (strokes.length === 0 && !active) return null;
  return (
    <View
      style={[StyleSheet.absoluteFill]}
      pointerEvents={active ? 'auto' : 'none'}
      {...(active ? responder.panHandlers : {})}
    >
      <Svg width={size} height={size} pointerEvents="none">
        {strokes.map((s, i) => (
          <Path
            key={i}
            d={pathOf(s, size)}
            stroke={s.color}
            strokeWidth={s.width * size}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
      </Svg>
    </View>
  );
}
