import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';
import { MAX_PLACE_TAGS, tagsInGroup, useCategories, type PlaceTag } from '@/constants/placeTags';

/**
 * Chọn 1–3 loại cho quán, chia theo nhóm (Đồ ăn / Đồ uống / Giải trí…) lấy từ database.
 * - Chip đã chọn có dấu ✓ (không chỉ dựa vào màu)
 * - Luôn hiện "Đã chọn x/3"; bấm khi đã đủ → báo rõ thay vì im lặng
 */
export function TagPicker({
  value,
  onChange,
  compact,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  /** 1 hàng cuộn ngang (dùng ở màn camera, ít chỗ) */
  compact?: boolean;
}) {
  const { groups, tags } = useCategories();
  const [warn, setWarn] = useState(false);
  const full = value.length >= MAX_PLACE_TAGS;

  const toggle = (key: string) => {
    if (value.includes(key)) {
      setWarn(false);
      onChange(value.filter((k) => k !== key));
    } else if (!full) {
      onChange([...value, key]);
    } else {
      setWarn(true);
    }
  };

  const chip = (t: PlaceTag) => {
    const on = value.includes(t.key);
    return (
      <Pressable
        key={t.key}
        style={({ pressed }) => [
          styles.chip,
          on && styles.chipOn,
          !on && full && styles.chipFull,
          pressed && styles.chipPressed,
        ]}
        onPress={() => toggle(t.key)}
        hitSlop={4}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on, disabled: !on && full }}
        accessibilityLabel={t.label}
      >
        {on && <Ionicons name="checkmark" size={14} color={colors.onAccent} />}
        <Text style={[styles.chipText, on && styles.chipTextOn]}>{t.label}</Text>
      </Pressable>
    );
  };

  const status = (
    <View style={[styles.statusRow, compact && styles.statusCompact]}>
      <Text style={[styles.hint, warn && styles.hintWarn]} accessibilityLiveRegion="polite">
        {warn
          ? `Tối đa ${MAX_PLACE_TAGS} loại`
          : value.length === 0
            ? `0/${MAX_PLACE_TAGS}`
            : `${value.length}/${MAX_PLACE_TAGS}`}
      </Text>
      {value.length > 0 && (
        <Pressable
          onPress={() => {
            setWarn(false);
            onChange([]);
          }}
          hitSlop={8}
          accessibilityRole="button"
        >
          <Text style={styles.clear}>Bỏ chọn</Text>
        </Pressable>
      )}
    </View>
  );

  if (compact) {
    // Đưa loại đã chọn lên đầu để luôn nhìn thấy, không bị khuất khi cuộn ngang
    const sorted = [...tags.filter((t) => value.includes(t.key)), ...tags.filter((t) => !value.includes(t.key))];
    return (
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.compactRow}
          keyboardShouldPersistTaps="handled"
        >
          {sorted.map(chip)}
        </ScrollView>
        {status}
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {status}
      {groups.map((g) => (
        <View key={g.key} style={styles.group}>
          <Text style={styles.groupTitle}>{g.label}</Text>
          <View style={styles.chips}>{tagsInGroup(g.key).map(chip)}</View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  compactRow: { paddingHorizontal: 16, gap: 8 },
  group: { gap: 8 },
  groupTitle: { color: colors.textMuted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipFull: { opacity: 0.45 },
  chipPressed: { transform: [{ scale: 0.96 }] },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  chipTextOn: { color: colors.onAccent },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  statusCompact: { paddingHorizontal: 16, paddingTop: 6 },
  hint: { flex: 1, color: colors.textMuted, fontSize: 12 },
  hintWarn: { color: colors.danger, fontWeight: '700' },
  clear: { color: colors.accent, fontSize: 12, fontWeight: '700' },
});
