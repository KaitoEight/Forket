import { useState } from 'react';
import { Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { Text } from '@/components/AppText';
import { colors } from '@/constants/theme';

const THUMB = 26;

/**
 * Thanh kéo chỉnh ảnh. min < 0: vạch giữa là 0 (kéo trái giảm, phải tăng).
 * Bấm số ở giữa để về giá trị mặc định (defaultValue, thường là 0; độ mạnh bộ lọc là 100).
 */
export function AdjustSlider({
  value,
  min,
  max = 100,
  defaultValue = 0,
  onChange,
  label,
}: {
  value: number;
  min: number;
  max?: number;
  defaultValue?: number;
  onChange: (v: number) => void;
  label: string;
}) {
  const [width, setWidth] = useState(0);
  const track = Math.max(1, width - THUMB);
  const ratio = (value - min) / (max - min);
  const zeroRatio = (0 - min) / (max - min);

  const update = (e: GestureResponderEvent) => {
    const x = Math.min(track, Math.max(0, e.nativeEvent.locationX - THUMB / 2));
    let next = Math.round(min + (x / track) * (max - min));
    // Hút về 0 khi gần vạch giữa
    if (Math.abs(next) <= 3) next = 0;
    if (next !== value) onChange(next);
  };

  const fillLeft = Math.min(ratio, zeroRatio) * track + THUMB / 2;
  const fillWidth = Math.abs(ratio - zeroRatio) * track;

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => onChange(defaultValue)}
        hitSlop={{ top: 12, bottom: 12, left: 16, right: 16 }}
        accessibilityRole="button"
        accessibilityLabel={`Đặt lại ${label}`}
        style={styles.valueBtn}
      >
        <Text style={styles.value}>{value > 0 && min < 0 ? `+${value}` : value}</Text>
      </Pressable>
      <View
        style={styles.area}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={update}
        onResponderMove={update}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          onChange(Math.min(max, Math.max(min, value + (e.nativeEvent.actionName === 'increment' ? 10 : -10))))
        }
      >
        <View style={styles.track} pointerEvents="none" />
        {min < 0 && <View style={[styles.zero, { left: zeroRatio * track + THUMB / 2 - 1 }]} pointerEvents="none" />}
        <View style={[styles.fill, { left: fillLeft, width: fillWidth }]} pointerEvents="none" />
        <View style={[styles.thumb, { left: ratio * track }]} pointerEvents="none" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 24, gap: 4 },
  valueBtn: { alignSelf: 'center', minWidth: 44, alignItems: 'center' },
  value: { color: colors.text, fontWeight: '800', fontSize: 15, fontVariant: ['tabular-nums'] },
  area: { height: 44, justifyContent: 'center' },
  track: {
    position: 'absolute',
    left: THUMB / 2,
    right: THUMB / 2,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.border,
  },
  zero: { position: 'absolute', width: 2, height: 12, borderRadius: 1, backgroundColor: colors.textMuted },
  fill: { position: 'absolute', height: 3, borderRadius: 2, backgroundColor: colors.accent },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.accent,
  },
});
