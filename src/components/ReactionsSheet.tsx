import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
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

type Person = { userId: string; user: Reaction['user']; emojis: string[] };

/** Mỗi người 1 dòng, kèm mọi emoji họ đã thả */
function groupByUser(list: Reaction[]): Person[] {
  const map = new Map<string, Person>();
  for (const r of list) {
    const p = map.get(r.user_id) ?? { userId: r.user_id, user: r.user, emojis: [] };
    if (!p.user && r.user) p.user = r.user;
    if (!p.emojis.includes(r.emoji)) p.emojis.push(r.emoji);
    map.set(r.user_id, p);
  }
  return [...map.values()];
}

/** Bảng dưới: ai đã thả cảm xúc gì lên ảnh (tóm tắt theo emoji ở trên, danh sách người ở dưới) */
export function ReactionsSheet({ reactions, meId, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const open = !!reactions && reactions.length > 0;
  // Giữ nội dung trong lúc bảng đang mờ dần
  const [shown, setShown] = useState(reactions);
  if (open && reactions !== shown) setShown(reactions);
  const list = shown ?? [];

  // Cảm xúc cuối cùng bị gỡ (realtime) trong lúc bảng đang mở → đóng luôn, không để bảng trống
  const emptied = !!reactions && reactions.length === 0;
  useEffect(() => {
    if (emptied) onClose();
  }, [emptied, onClose]);

  const counts = new Map<string, number>();
  for (const r of list) counts.set(r.emoji, (counts.get(r.emoji) ?? 0) + 1);
  const people = groupByUser(list);

  const openProfile = (userId: string) => {
    onClose();
    router.push({ pathname: '/user/[id]', params: { id: userId } });
  };

  return (
    <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      {/* 2 lớp bấm này không là phần tử trợ năng (nếu là thì VoiceOver / TalkBack không vào được các dòng bên trong) */}
      <Pressable style={styles.backdrop} onPress={onClose} accessible={false}>
        <Pressable
          style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}
          onPress={() => {}}
          accessible={false}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
        >
          <View style={styles.handle} />
          <Text style={styles.title} accessibilityRole="header">
            Cảm xúc
          </Text>
          <View style={styles.summary}>
            {[...counts].map(([emoji, n]) => (
              <View key={emoji} style={styles.sumChip} accessible accessibilityLabel={`${n} ${emoji}`}>
                <Text style={styles.sumEmoji}>{emoji}</Text>
                <Text style={styles.sumCount}>{n}</Text>
              </View>
            ))}
          </View>
          <ScrollView style={styles.list} contentContainerStyle={styles.listBody}>
            {people.map((p) => {
              const mine = p.userId === meId;
              const name = mine ? 'Bạn' : (p.user?.display_name ?? 'Bạn bè');
              const emojis = p.emojis.join(' ');
              const body = (
                <>
                  <Avatar
                    name={p.user?.display_name ?? 'Bạn bè'}
                    seed={p.user?.username ?? p.userId}
                    uri={p.user?.avatar_url}
                    size={40}
                  />
                  <Text style={styles.name} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text style={styles.emoji}>{emojis}</Text>
                </>
              );
              if (mine) {
                return (
                  <View key={p.userId} style={styles.row} accessible accessibilityLabel={`${name} ${emojis}`}>
                    {body}
                  </View>
                );
              }
              return (
                <Pressable
                  key={p.userId}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  onPress={() => openProfile(p.userId)}
                  accessibilityRole="button"
                  accessibilityLabel={`${name} ${emojis}`}
                >
                  {body}
                  <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                </Pressable>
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
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 56, borderRadius: radius.md, paddingHorizontal: 4 },
  pressed: { backgroundColor: colors.surface },
  name: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  emoji: { fontSize: 22 },
});
