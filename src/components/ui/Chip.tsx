import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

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
  /** Mũi tên › ở cuối (chip mở màn khác) */
  chevron?: boolean;
  /**
   * Màu khác kiểu mặc định: `soft` = nền xanh nhạt, chữ xanh (chip bấm để mở);
   * `muted` = nền sáng viền mảnh, chữ xám (chỉ là thông tin). Đang chọn thì vẫn nền xanh.
   */
  tone?: 'soft' | 'muted';
  /** Chữ dài thì rút gọn cho vừa hàng (chip nằm trong hàng giới hạn bề ngang) */
  shrink?: boolean;
  /** Nới vùng chạm (mặc định 4) */
  hitSlop?: PressableProps['hitSlop'];
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

/** Chip lọc / chọn dùng chung: viền mảnh trên nền sáng, icon màu caramel; chọn thì đổi sang nền xanh. */
export function Chip({
  label,
  icon,
  leading,
  selected,
  onPress,
  small,
  caret,
  chevron,
  tone,
  shrink,
  hitSlop = 4,
  disabled,
  style,
  accessibilityLabel,
}: Props) {
  const fg = selected
    ? colors.onAccent
    : tone === 'soft'
      ? colors.accentText
      : tone === 'muted'
        ? colors.textMuted
        : colors.text;
  const iconColor = selected ? colors.onAccent : tone ? fg : colors.caramel;
  const trailColor = selected ? colors.onAccent : tone ? fg : colors.textMuted;
  const content = (
    <>
      {leading ?? (icon ? <Ionicons name={icon} size={small ? 12 : 14} color={iconColor} /> : null)}
      <Text style={[styles.text, small && styles.textSmall, shrink && styles.textShrink, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
      {caret && <Ionicons name="chevron-down" size={12} color={trailColor} />}
      {chevron && <Ionicons name="chevron-forward" size={12} color={trailColor} />}
    </>
  );
  const base = [
    styles.chip,
    small && styles.small,
    tone === 'soft' && styles.soft,
    tone === 'muted' && styles.muted,
    shrink && styles.chipShrink,
    selected && styles.selected,
    disabled && styles.disabled,
    style,
  ];
  if (!onPress) return <View style={base}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      hitSlop={hitSlop}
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
  soft: { backgroundColor: colors.accentSoft, borderColor: colors.accentSoft },
  muted: { borderWidth: StyleSheet.hairlineWidth },
  chipShrink: { maxWidth: '100%' },
  selected: { backgroundColor: colors.accent, borderColor: colors.accent },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.75 },
  text: { fontSize: 13, fontWeight: '700', includeFontPadding: false },
  textSmall: { fontSize: 12 },
  textShrink: { flexShrink: 1 },
});
