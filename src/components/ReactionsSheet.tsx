import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { colors, radius } from '@/constants/theme';
import type { Reaction } from '@/services/reactionService';

type Props = {
  /** Danh sách cảm xúc của ảnh đang xem; null = đóng */
  reactions: Reaction[] | null;
  meId?: string;
  onClose: () => void;
};

/** Bảng dưới: ai đã thả cảm xúc gì lên ảnh (tóm tắt theo emoji ở trên, danh sách người ở dưới) */
export function ReactionsSheet({ reactions, meId, onClose }: Props) {
  const insets = useSafeAreaInsets();
  // Giữ nội dung trong lúc bảng đang mờ dần
  const [shown, setShown] = useState(reactions);
  if (reactions && reactions !== shown) setShown(reactions);
  const list = shown ?? [];

  const counts = new Map<string, number>();
  for (const r of list) counts.set(r.emoji, (counts.get(r.emoji) ?? 0) + 1);

  return (
    <Modal visible={!!reactions} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Đóng">
        <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
          <View style={styles.handle} />
          <Text style={styles.title} accessibilityRole="header">
            Cảm xúc
          </Text>
          <View style={styles.summary}>
            {[...counts].map(([emoji, n]) => (
              <View key={emoji} style={styles.sumChip} accessibilityLabel={`${n} ${emoji}`}>
                <Text style={styles.sumEmoji}>{emoji}</Text>
                <Text style={styles.sumCount}>{n}</Text>
              </View>
            ))}
          </View>
          <ScrollView style={styles.list} contentContainerStyle={styles.listBody}>
            {list.map((r, i) => {
              const name = r.user_id === meId ? 'Bạn' : (r.user?.display_name ?? 'Bạn bè');
              return (
                <View key={`${r.user_id}-${r.emoji}-${i}`} style={styles.row} accessibilityLabel={`${name} ${r.emoji}`}>
                  <Avatar name={r.user?.display_name ?? 'Bạn bè'} seed={r.user?.username ?? r.user_id} size={40} />
                  <Text style={styles.name} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text style={styles.emoji}>{r.emoji}</Text>
                </View>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '60%',
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 10,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  summary: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  sumChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sumEmoji: { fontSize: 16 },
  sumCount: { color: colors.text, fontSize: 13, fontWeight: '700' },
  list: { flexGrow: 0 },
  listBody: { paddingTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 56 },
  name: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  emoji: { fontSize: 22 },
});
