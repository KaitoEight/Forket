import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { colors, isDark, shadowSm } from '@/constants/theme';

/** Cỡ nút tròn chuẩn (thanh tiêu đề). Dùng để căn khoảng trống đối xứng. */
export const ICON_BUTTON_SIZE = 44;

type Props = {
  icon: ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  size?: number;
  color?: string;
  disabled?: boolean;
  /** Đang chạy: vòng xoay thay icon, không bấm được */
  loading?: boolean;
  /** Nút to hơn (52px) cho hàng điều khiển camera */
  large?: boolean;
  /** Nút nhỏ nền nhạt, không bóng (dùng trong thẻ / bottom sheet) */
  subtle?: boolean;
  /** Số nhỏ ở góc nút (VD: lời mời kết bạn chưa trả lời); 0 / không có = ẩn */
  badge?: number;
  badgeTone?: 'caramel' | 'danger';
};

// Nút tròn nổi nhẹ (không viền, bóng mờ) cho thanh tiêu đề, bản đồ và camera
export function IconButton({
  icon,
  label,
  onPress,
  size = 20,
  color = colors.text,
  disabled,
  loading,
  large,
  subtle,
  badge,
  badgeTone = 'caramel',
}: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label} (${badge})` : label}
      hitSlop={subtle ? 10 : 6}
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityState={{ busy: !!loading, disabled: !!disabled || !!loading }}
      style={({ pressed }) => [
        styles.btn,
        large && styles.large,
        subtle && styles.subtle,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      {loading ? <ActivityIndicator size="small" color={color} /> : <Ionicons name={icon} size={size} color={color} />}
      {!!badge && badge > 0 && (
        <View style={[styles.badge, badgeTone === 'danger' && styles.badgeDanger]} pointerEvents="none">
          <Text style={[styles.badgeText, badgeTone === 'danger' && styles.badgeTextDanger]}>
            {badge > 9 ? '9+' : badge}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: ICON_BUTTON_SIZE,
    height: ICON_BUTTON_SIZE,
    borderRadius: ICON_BUTTON_SIZE / 2,
    backgroundColor: colors.surface,
    // Nền tối: bóng không thấy → dùng viền mảnh
    borderWidth: isDark ? StyleSheet.hairlineWidth : 0,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadowSm,
  },
  large: { width: 52, height: 52, borderRadius: 26 },
  subtle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceHigh,
    borderWidth: 0,
    shadowOpacity: 0,
    elevation: 0,
  },
  pressed: { transform: [{ scale: 0.94 }], opacity: 0.85 },
  disabled: { opacity: 0.45 },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.danger,
    borderWidth: 2,
    borderColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDanger: { backgroundColor: colors.danger },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    lineHeight: 13,
    fontWeight: '800',
    textAlign: 'center',
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  badgeTextDanger: { color: colors.onAccent },
});
