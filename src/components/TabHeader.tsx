import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { colors, type } from '@/constants/theme';

/** Thanh tiêu đề của các tab chính: tiêu đề lớn bên trái, nút bên phải */
export function TabHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <View style={styles.header}>
      <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
        {title}
      </Text>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 20,
    paddingBottom: 6,
  },
  title: { ...type.display, flex: 1, color: colors.text },
  actions: { flexDirection: 'row', gap: 10 },
});
