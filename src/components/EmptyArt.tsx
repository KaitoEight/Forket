import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { colors } from '@/constants/theme';

/** Hình minh hoạ cho màn trống: icon trên nền chiếc lá (thay cho emoji, đồng bộ với logo) */
export function EmptyArt({
  icon,
  size = 96,
  tone = 'leaf',
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  size?: number;
  tone?: 'leaf' | 'caramel' | 'danger';
}) {
  const bg = tone === 'caramel' ? colors.caramelSoft : tone === 'danger' ? colors.dangerSoft : colors.accentSoft;
  const fg = tone === 'caramel' ? colors.caramelText : tone === 'danger' ? colors.danger : colors.accent;
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        {/* Chiếc lá nghiêng, gân giữa nhạt */}
        <Path d="M50 4 C 86 20 92 70 50 96 C 8 70 14 20 50 4 Z" fill={bg} transform="rotate(-28 50 50)" />
        <Path d="M50 10 V90" stroke={colors.surface} strokeOpacity={0.6} strokeWidth={2} transform="rotate(-28 50 50)" />
      </Svg>
      <View style={styles.center}>
        <View style={[styles.badge, { backgroundColor: colors.surface }]}>
          <Ionicons name={icon} size={size * 0.3} color={fg} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  badge: {
    padding: 10,
    borderRadius: 999,
    shadowColor: '#3B2A14',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
});
