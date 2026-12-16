import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

type Props = {
  label: string;
  onPress: () => void;
  icon?: IconName;
  /** primary: nút chính · secondary: viền · soft: nền xanh nhạt · ghost: chỉ chữ · danger: đỏ */
  variant?: ButtonVariant;
  /** sm 40px · md 48px · lg 54px */
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
  /** Kéo dài hết chiều ngang */
  full?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

const SIZE = {
  sm: { height: 40, paddingHorizontal: 14, fontSize: 13, icon: 16, gap: 6 },
  md: { height: 48, paddingHorizontal: 20, fontSize: 15, icon: 18, gap: 8 },
  lg: { height: 54, paddingHorizontal: 24, fontSize: 16, icon: 18, gap: 8 },
} as const;

const TONE: Record<ButtonVariant, { bg: string; fg: string; border?: string }> = {
  primary: { bg: colors.accent, fg: colors.onAccent },
  secondary: { bg: colors.surface, fg: colors.text, border: colors.border },
  soft: { bg: colors.accentSoft, fg: colors.accentText },
  ghost: { bg: 'transparent', fg: colors.accent },
  danger: { bg: colors.danger, fg: '#FFFFFF' },
};

/** Nút bo tròn dùng chung toàn app. Chiều cao tối thiểu 40px, luôn có vai trò "button" cho trình đọc màn hình. */
export function Button({
  label,
  onPress,
  icon,
  variant = 'primary',
  size = 'md',
  loading,
  disabled,
  full,
  style,
  accessibilityLabel,
}: Props) {
  const s = SIZE[size];
  const t = TONE[variant];
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy: loading }}
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        styles.btn,
        { height: s.height, paddingHorizontal: s.paddingHorizontal, gap: s.gap, backgroundColor: t.bg },
        t.border ? { borderWidth: 1, borderColor: t.border } : null,
        full && styles.full,
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={t.fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={s.icon} color={t.fg} />}
          <Text style={[styles.label, { color: t.fg, fontSize: s.fontSize }]} numberOfLines={1}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  full: { alignSelf: 'stretch' },
  label: { fontWeight: '800' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  disabled: { opacity: 0.5 },
});
