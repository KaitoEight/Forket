import type { ComponentProps } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/AppText';
import { EmptyArt } from '@/components/EmptyArt';
import { Button } from '@/components/ui/Button';
import { colors } from '@/constants/theme';

type Props = {
  icon: ComponentProps<typeof EmptyArt>['icon'];
  tone?: ComponentProps<typeof EmptyArt>['tone'];
  title: string;
  /** Nút hành động duy nhất dưới lời nhắn */
  action?: { label: string; onPress: () => void; icon?: ComponentProps<typeof Button>['icon'] };
  /** Gọn hơn: hình nhỏ, không chiếm hết màn (dùng trong một mục của trang) */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};

/** Màn / mục trống dùng chung: hình chiếc lá + một dòng + (nút). */
export function EmptyState({ icon, tone = 'leaf', title, action, compact, style }: Props) {
  return (
    <View style={[styles.wrap, compact ? styles.compact : styles.fill, style]}>
      <EmptyArt icon={icon} tone={tone} size={compact ? 80 : 96} />
      <Text style={styles.title}>{title}</Text>
      {action && <Button label={action.label} icon={action.icon} onPress={action.onPress} style={styles.action} />}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 12 },
  fill: { flex: 1, justifyContent: 'center', padding: 32 },
  compact: { paddingVertical: 32, paddingHorizontal: 16 },
  title: { color: colors.textMuted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  action: { marginTop: 4 },
});
