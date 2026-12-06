import Ionicons from '@expo/vector-icons/Ionicons';
import { StatusBar } from 'expo-status-bar';
import type { ComponentProps } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { ScreenHeader } from '@/components/SettingsUI';
import { colors, radius, statusBarStyle } from '@/constants/theme';
import { PREMIUM_FRIEND_LIMIT, usePremium } from '@/lib/premium';

type IconName = ComponentProps<typeof Ionicons>['name'];

const PERKS: { icon: IconName; title: string }[] = [
  { icon: 'people', title: `${PREMIUM_FRIEND_LIMIT} bạn bè` },
  { icon: 'videocam', title: 'Video' },
  { icon: 'color-filter', title: 'Bộ lọc' },
  { icon: 'image', title: 'Ảnh HD' },
];

export default function PremiumScreen() {
  const insets = useSafeAreaInsets();
  const { premium, until } = usePremium();

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title="Forket Premium" />

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.hero}>
          <View style={styles.badge}>
            <Ionicons name="diamond" size={34} color={colors.onAccent} />
          </View>
          <Text style={styles.title}>Forket Premium</Text>
        </View>

        <View style={styles.card}>
          {PERKS.map((p, i) => (
            <View key={p.title} style={[styles.perk, i < PERKS.length - 1 && styles.perkBorder]}>
              <View style={styles.perkIcon}>
                <Ionicons name={p.icon} size={20} color={colors.accent} />
              </View>
              <Text style={styles.perkTitle}>{p.title}</Text>
            </View>
          ))}
        </View>

        {premium ? (
          <View style={styles.active}>
            <Ionicons name="checkmark-circle" size={20} color={colors.accent} />
            <Text style={styles.activeText}>
              {until ? `Đến ${new Date(until).toLocaleDateString('vi-VN')}` : 'Premium'}
            </Text>
          </View>
        ) : (
          <View style={[styles.buy, styles.buyDisabled]} accessibilityRole="button" accessibilityState={{ disabled: true }}>
            <Text style={styles.buyText}>Sắp mở bán</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 20 },
  hero: { alignItems: 'center', gap: 12, marginTop: 8 },
  badge: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 14 },
  perkBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  perkIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perkTitle: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 16 },
  active: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
  },
  activeText: { color: colors.text, fontWeight: '700', fontSize: 15 },
  buy: {
    height: 54,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buyDisabled: { opacity: 0.5 },
  buyText: { color: colors.onAccent, fontWeight: '800', fontSize: 16 },
});
