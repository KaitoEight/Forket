import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Button } from '@/components/ui/Button';
import { colors, radius } from '@/constants/theme';
import { MAX_PLACE_TAGS, tagLabel, tagsInGroup, useCategories, type PlaceTag } from '@/constants/placeTags';
import { normalizeName } from '@/services/placeService';

/**
 * Chọn 1–3 loại cho quán, chia theo nhóm (Đồ ăn / Đồ uống / Giải trí…) lấy từ database.
 * - Chip đã chọn có dấu ✓ (không chỉ dựa vào màu) và đứng yên tại chỗ, không nhảy đi nơi khác
 * - Luôn hiện x/3 + tên loại đã chọn; bấm khi đã đủ → báo ngay trên chip vừa bấm
 */
export function TagPicker({
  value,
  onChange,
  compact,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  /** 1 hàng cuộn ngang + nút mở bảng đầy đủ có ô tìm (dùng ở màn camera, ít chỗ) */
  compact?: boolean;
}) {
  const { groups, tags } = useCategories();
  // Loại vừa bấm khi đã đủ số → chip đó tạm hiện "Tối đa 3"
  const [warn, setWarn] = useState<string | null>(null);
  const warnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (warnTimer.current) clearTimeout(warnTimer.current);
    },
    []
  );
  const [sheetOpen, setSheetOpen] = useState(false);
  const [query, setQuery] = useState('');
  const q = normalizeName(query);
  // Tìm không phân biệt hoa thường / dấu: "pho" ra "Phở"
  const matches = (t: PlaceTag) => !q || normalizeName(t.label).includes(q);
  const full = value.length >= MAX_PLACE_TAGS;

  const toggle = (key: string) => {
    if (warnTimer.current) clearTimeout(warnTimer.current);
    setWarn(null);
    if (value.includes(key)) {
      onChange(value.filter((k) => k !== key));
    } else if (!full) {
      onChange([...value, key]);
    } else {
      setWarn(key);
      warnTimer.current = setTimeout(() => setWarn(null), 1500);
    }
  };

  const chip = (t: PlaceTag) => {
    const on = value.includes(t.key);
    const warned = warn === t.key;
    return (
      <Pressable
        key={t.key}
        style={({ pressed }) => [
          styles.chip,
          on && styles.chipOn,
          !on && full && !warned && styles.chipFull,
          warned && styles.chipWarn,
          pressed && styles.chipPressed,
        ]}
        onPress={() => toggle(t.key)}
        hitSlop={4}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on, disabled: !on && full }}
        accessibilityLabel={t.label}
      >
        {on && <Ionicons name="checkmark" size={14} color={colors.onAccent} />}
        <Text style={[styles.chipText, on && styles.chipTextOn, warned && styles.chipTextWarn]}>
          {warned ? `Tối đa ${MAX_PLACE_TAGS}` : t.label}
        </Text>
      </Pressable>
    );
  };

  const status = (
    <View style={[styles.statusRow, compact && styles.statusCompact]}>
      <Text style={styles.hint} accessibilityLiveRegion="polite">
        {[`${value.length}/${MAX_PLACE_TAGS}`, value.map(tagLabel).join(', ')].filter(Boolean).join(' · ')}
      </Text>
      {value.length > 0 && (
        <Pressable
          onPress={() => {
            setWarn(null);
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
    <View style={styles.searchWrap}>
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
    return (
      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.compactRow}
          keyboardShouldPersistTaps="handled"
        >
          <Pressable
            style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
            onPress={() => setSheetOpen(true)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel="Tìm loại quán"
          >
            <Ionicons name="search" size={14} color={colors.caramel} />
            <Text style={styles.chipText}>Tìm loại</Text>
          </Pressable>
          {tags.map(chip)}
        </ScrollView>
        {status}
        {sheetOpen && <TagSheet value={value} onChange={onChange} onClose={() => setSheetOpen(false)} />}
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

/** Bảng chọn loại quán: ô tìm nằm trên cùng, kết quả ngay bên dưới nên không bị bàn phím che */
function TagSheet({
  value,
  onChange,
  onClose,
}: {
  value: string[];
  onChange: (tags: string[]) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <Pressable style={styles.backdropTap} onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>Loại quán</Text>
            <Button size="sm" label="Xong" onPress={onClose} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetBody}>
            <TagPicker value={value} onChange={onChange} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  backdropTap: { flex: 15 },
  sheet: {
    flex: 85,
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 16,
    paddingHorizontal: 16,
    gap: 12,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  sheetBody: { paddingBottom: 16 },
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
  chipWarn: { borderColor: colors.danger },
  chipPressed: { transform: [{ scale: 0.96 }] },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  chipTextOn: { color: colors.onAccent },
  chipTextWarn: { color: colors.danger },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  statusCompact: { paddingHorizontal: 16, paddingTop: 6 },
  hint: { flex: 1, color: colors.textMuted, fontSize: 12 },
  clear: { color: colors.accent, fontSize: 12, fontWeight: '700' },
});
