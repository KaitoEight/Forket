import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/AppText';
import { colors, isDark, radius, shadowSm } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

export type SegmentOption<K extends string> = { key: K; label: string; icon?: IconName };

type Props<K extends string> = {
  options: readonly SegmentOption<K>[];
  value: K;
  onChange: (key: K) => void;
  style?: StyleProp<ViewStyle>;
};

/** Thanh chọn 2–4 mục kiểu iOS: rãnh nền nhạt, mục đang chọn nổi lên bằng ô trắng. */
export function SegmentedControl<K extends string>({ options, value, onChange, style }: Props<K>) {
  return (
    <View style={[styles.track, style]} accessibilityRole="tablist">
      {options.map((o) => {
        const active = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={o.label}
            onPress={() => !active && onChange(o.key)}
            style={({ pressed }) => [styles.item, active && styles.itemActive, pressed && !active && styles.pressed]}
          >
            {o.icon && <Ionicons name={o.icon} size={15} color={active ? colors.accent : colors.textMuted} />}
            <Text
              style={[styles.label, active && styles.labelActive]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceHigh,
    borderRadius: radius.pill,
    padding: 4,
    gap: 2,
  },
  item: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 8,
    borderRadius: radius.pill,
  },
  itemActive: {
    backgroundColor: colors.surface,
    borderWidth: isDark ? StyleSheet.hairlineWidth : 0,
    borderColor: colors.border,
    ...shadowSm,
  },
  pressed: { opacity: 0.7 },
  label: { color: colors.textMuted, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  labelActive: { color: colors.accent },
});
