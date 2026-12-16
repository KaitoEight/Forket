import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

type Props = {
  label: string;
  icon?: IconName;
  /** Nội dung thay cho icon (VD: avatar nhỏ) */
  leading?: ReactNode;
  /** Đang được chọn → nền xanh, chữ trắng */
  selected?: boolean;
  onPress?: () => void;
  /** 30px thay vì 36px (hàng lọc phụ) */
  small?: boolean;
  /** Mũi tên xuống ở cuối (chip mở bảng chọn) */
  caret?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

/** Chip lọc / chọn dùng chung: viền mảnh trên nền sáng, icon màu caramel; chọn thì đổi sang nền xanh. */
export function Chip({ label, icon, leading, selected, onPress, small, caret, disabled, style, accessibilityLabel }: Props) {
  const fg = selected ? colors.onAccent : colors.text;
  const iconColor = selected ? colors.onAccent : colors.caramel;
  const content = (
    <>
      {leading ?? (icon ? <Ionicons name={icon} size={small ? 12 : 14} color={iconColor} /> : null)}
      <Text style={[styles.text, small && styles.textSmall, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
      {caret && <Ionicons name="chevron-down" size={12} color={selected ? colors.onAccent : colors.textMuted} />}
    </>
  );
  const base = [styles.chip, small && styles.small, selected && styles.selected, disabled && styles.disabled, style];
  if (!onPress) return <View style={base}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      hitSlop={4}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [...base, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  small: { height: 30, paddingHorizontal: 12, gap: 5 },
  selected: { backgroundColor: colors.accent, borderColor: colors.accent },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.75 },
  text: { fontSize: 13, fontWeight: '700', includeFontPadding: false },
  textSmall: { fontSize: 12 },
});
