import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { memo, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { colors, radius } from '@/constants/theme';
import type { MessageReaction } from '@/services/chatService';

/** Hàng cảm xúc nhanh khi giữ lâu 1 tin nhắn */
export const MESSAGE_REACTIONS = ['❤️', '😂', '😋', '😮', '😢', '👍'] as const;

type Person = { id: string; username: string; display_name: string; avatar_url: string | null };

/** Đếm theo emoji, nhiều nhất trước */
function countByEmoji(list: MessageReaction[]) {
  const counts = new Map<string, number>();
  for (const r of list) counts.set(r.emoji, (counts.get(r.emoji) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** Viên nhỏ dưới bong bóng: các emoji đã thả + tổng số; viền xanh khi có cảm xúc của tôi */
export const ReactionPill = memo(function ReactionPill({
  reactions,
  meId,
  mine,
  onPress,
}: {
  reactions: MessageReaction[];
  meId: string | undefined;
  /** Tin của tôi → viên nằm bên phải */
  mine: boolean;
  onPress: () => void;
}) {
  if (reactions.length === 0) return null;
  const counts = countByEmoji(reactions);
  const picked = reactions.some((r) => r.user_id === meId);
  return (
    <Pressable
      onPress={onPress}
      hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
      style={({ pressed }) => [
        styles.pill,
        mine ? styles.pillRight : styles.pillLeft,
        picked && styles.pillPicked,
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Cảm xúc: ${counts.map(([e, n]) => `${e} ${n}`).join(', ')}`}
    >
      {counts.slice(0, 3).map(([e]) => (
        <Text key={e} style={styles.pillEmoji}>
          {e}
        </Text>
      ))}
      {reactions.length > 1 && <Text style={[styles.pillCount, picked && styles.pillCountPicked]}>{reactions.length}</Text>}
    </Pressable>
  );
});

/** Bảng dưới: ai đã thả cảm xúc gì lên 1 tin; dòng của tôi có nút gỡ */
export function MessageReactionsSheet({
  reactions,
  people,
  meId,
  onRemoveMine,
  onClose,
}: {
  /** null = đóng */
  reactions: MessageReaction[] | null;
  people: Map<string, Person>;
  meId: string | undefined;
  onRemoveMine: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const open = !!reactions && reactions.length > 0;
  // Giữ nội dung trong lúc bảng đang mờ dần
  const [shown, setShown] = useState(reactions);
  if (open && reactions !== shown) setShown(reactions);
  const list = shown ?? [];

  // Cảm xúc cuối cùng bị gỡ trong lúc bảng đang mở → đóng luôn
  const emptied = !!reactions && reactions.length === 0;
  useEffect(() => {
    if (emptied) onClose();
  }, [emptied, onClose]);

  const counts = countByEmoji(list);
  // Tôi lên đầu, còn lại theo thứ tự thả
  const rows = [...list].sort((a, b) => Number(b.user_id === meId) - Number(a.user_id === meId));

  const openProfile = (userId: string) => {
    onClose();
    router.push({ pathname: '/user/[id]', params: { id: userId } });
  };

  return (
    <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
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
            {counts.map(([emoji, n]) => (
              <View key={emoji} style={styles.sumChip} accessible accessibilityLabel={`${emoji} ${n}`}>
                <Text style={styles.sumEmoji}>{emoji}</Text>
                <Text style={styles.sumCount}>{n}</Text>
              </View>
            ))}
          </View>
          <ScrollView style={styles.list}>
            {rows.map((r) => {
              const isMe = r.user_id === meId;
              const p = people.get(r.user_id);
              const name = isMe ? 'Bạn' : (p?.display_name ?? 'Thành viên');
              const avatar = (
                <Avatar name={p?.display_name ?? name} seed={p?.username ?? r.user_id} uri={p?.avatar_url} size={40} />
              );
              if (isMe) {
                return (
                  <View key={r.user_id} style={styles.row}>
                    {avatar}
                    <Text style={styles.name} numberOfLines={1}>
                      {name}
                    </Text>
                    <Text style={styles.emoji}>{r.emoji}</Text>
                    <Pressable
                      style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}
                      onPress={onRemoveMine}
                      accessibilityRole="button"
                      accessibilityLabel={`Gỡ ${r.emoji}`}
                    >
                      <Ionicons name="close-circle" size={24} color={colors.textMuted} />
                    </Pressable>
                  </View>
                );
              }
              return (
                <Pressable
                  key={r.user_id}
                  style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                  onPress={() => openProfile(r.user_id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${name} ${r.emoji}`}
                >
                  {avatar}
                  <Text style={styles.name} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text style={styles.emoji}>{r.emoji}</Text>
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
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 24,
    marginTop: -6,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillLeft: { alignSelf: 'flex-start', marginLeft: 8 },
  pillRight: { alignSelf: 'flex-end', marginRight: 8 },
  pillPicked: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  pillEmoji: { fontSize: 13, lineHeight: 17 },
  pillCount: { color: colors.textMuted, fontSize: 12, fontWeight: '700', marginLeft: 2 },
  pillCountPicked: { color: colors.accentText },
  pressed: { opacity: 0.7 },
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
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderRadius: radius.md, paddingHorizontal: 4 },
  rowPressed: { backgroundColor: colors.surface },
  name: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  emoji: { fontSize: 22 },
  removeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
