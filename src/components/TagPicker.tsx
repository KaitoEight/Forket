import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Text, TextInput } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';
import { MAX_PLACE_TAGS, tagsInGroup, useCategories, type PlaceTag } from '@/constants/placeTags';
import { normalizeName } from '@/services/placeService';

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
  const [query, setQuery] = useState('');
  const q = normalizeName(query);
  // Tìm không phân biệt hoa thường / dấu: "pho" ra "Phở"
  const matches = (t: PlaceTag) => !q || normalizeName(t.label).includes(q);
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

  const search = (
    <View style={[styles.searchWrap, compact && styles.searchCompact]}>
      <Ionicons name="search" size={16} color={colors.textMuted} />
      <TextInput
        style={styles.searchInput}
        value={query}
        onChangeText={setQuery}
        placeholder="Tìm loại quán (vd: phở, bánh, chè…)"
        placeholderTextColor={colors.textMuted}
        returnKeyType="search"
        autoCorrect={false}
        accessibilityLabel="Tìm loại quán"
      />
      {query.length > 0 && (
        <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Xoá tìm kiếm">
          <Ionicons name="close-circle" size={18} color={colors.textMuted} />
        </Pressable>
      )}
    </View>
  );

  if (compact) {
    // Đưa loại đã chọn lên đầu để luôn nhìn thấy, không bị khuất khi cuộn ngang
    const visible = tags.filter(matches);
    const sorted = [...visible.filter((t) => value.includes(t.key)), ...visible.filter((t) => !value.includes(t.key))];
    return (
      <View>
        {search}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.compactRow}
          keyboardShouldPersistTaps="handled"
        >
          {sorted.map(chip)}
          {sorted.length === 0 && <Text style={styles.empty}>Không có loại phù hợp</Text>}
        </ScrollView>
        {status}
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {search}
      {status}
      {groups.map((g) => {
        const list = tagsInGroup(g.key).filter(matches);
        if (list.length === 0) return null;
        return (
          <View key={g.key} style={styles.group}>
            <Text style={styles.groupTitle}>{g.label}</Text>
            <View style={styles.chips}>{list.map(chip)}</View>
          </View>
        );
      })}
      {q && !tags.some(matches) && <Text style={styles.empty}>Không có loại phù hợp</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceHigh,
  },
  searchCompact: { marginHorizontal: 16, marginBottom: 8, height: 36 },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, padding: 0 },
  empty: { color: colors.textMuted, fontSize: 13, paddingVertical: 8 },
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
