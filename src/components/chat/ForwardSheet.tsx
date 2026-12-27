import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { GroupAvatar } from '@/components/GroupAvatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, radius } from '@/constants/theme';
import { appAlert } from '@/lib/appAlert';
import {
  fetchConversations,
  forwardMessage,
  getDirectConversation,
  type Conversation,
  type Message,
} from '@/services/chatService';
import { normalizeName } from '@/services/placeService';

type Status = 'sending' | 'sent';

const rowKey = (c: Conversation) => c.conversation_id ?? `friend-${c.other_id}`;

/** Mới nhắn gần đây trước; bạn bè chưa từng nhắn ở cuối */
function byRecent(a: Conversation, b: Conversation) {
  const ta = a.last_at ? Date.parse(a.last_at) : 0;
  const tb = b.last_at ? Date.parse(b.last_at) : 0;
  return tb - ta;
}

/** Chuyển tiếp 1 tin (chữ, ảnh, quán) sang cuộc trò chuyện khác: mỗi dòng 1 nút Gửi */
export function ForwardSheet({
  message,
  onClose,
}: {
  message: Pick<Message, 'kind' | 'body' | 'image_url' | 'place_id'>;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<Conversation[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<Record<string, Status>>({});

  const load = useCallback(() => {
    fetchConversations()
      .then((list) => {
        setItems([...list].sort(byRecent));
        setState('ok');
      })
      .catch((e) => {
        console.warn('Không tải được cuộc trò chuyện:', e?.message ?? e);
        setState('error');
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const q = normalizeName(query.trim());
    if (!q) return items;
    return items.filter(
      (c) => normalizeName(c.title).includes(q) || (c.other_username ?? '').toLowerCase().includes(q)
    );
  }, [items, query]);

  const send = async (c: Conversation) => {
    const key = rowKey(c);
    if (status[key]) return;
    setStatus((s) => ({ ...s, [key]: 'sending' }));
    try {
      const conv = c.conversation_id ?? (c.other_id ? await getDirectConversation(c.other_id) : null);
      if (!conv) throw new Error('no conversation');
      await forwardMessage(conv, message);
      setStatus((s) => ({ ...s, [key]: 'sent' }));
    } catch (e: any) {
      console.warn('Không chuyển tiếp được:', e?.message ?? e);
      setStatus((s) => {
        const next = { ...s };
        delete next[key];
        return next;
      });
      appAlert('Không gửi được');
    }
  };

  const retry = () => {
    setState('loading');
    load();
  };

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <Pressable style={styles.flex} onPress={onClose} accessible={false} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]} accessibilityViewIsModal>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">
              Chuyển tiếp
            </Text>
            <Pressable
              style={styles.closeBtn}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              hitSlop={6}
            >
              <Ionicons name="close" size={24} color={colors.text} />
            </Pressable>
          </View>

          <View style={styles.search}>
            <Ionicons name="search" size={18} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Tìm"
              placeholderTextColor={colors.textMuted}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              accessibilityLabel="Tìm cuộc trò chuyện"
            />
            {!!query && (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={14}
                accessibilityRole="button"
                accessibilityLabel="Xoá tìm kiếm"
              >
                <Ionicons name="close-circle" size={18} color={colors.textMuted} />
              </Pressable>
            )}
          </View>

          {state === 'loading' ? (
            <ActivityIndicator color={colors.accent} style={styles.loader} />
          ) : state === 'error' ? (
            <EmptyState
              compact
              icon="cloud-offline-outline"
              tone="danger"
              title="Không tải được"
              action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
            />
          ) : (
            <FlatList
              data={shown}
              keyExtractor={rowKey}
              keyboardShouldPersistTaps="handled"
              style={styles.list}
              ListEmptyComponent={<EmptyState compact icon="search-outline" title="Không tìm thấy" />}
              renderItem={({ item }) => {
                const s = status[rowKey(item)];
                return (
                  <View style={styles.row}>
                    {item.is_group ? (
                      <GroupAvatar uri={item.other_avatar_url} size={44} />
                    ) : (
                      <Avatar
                        name={item.title}
                        seed={item.other_username ?? item.title}
                        uri={item.other_avatar_url}
                        size={44}
                      />
                    )}
                    <Text style={styles.name} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Button
                      label={s === 'sent' ? 'Đã gửi' : 'Gửi'}
                      icon={s === 'sent' ? 'checkmark' : undefined}
                      size="sm"
                      variant={s === 'sent' ? 'ghost' : 'soft'}
                      loading={s === 'sending'}
                      disabled={s === 'sent'}
                      onPress={() => void send(item)}
                      accessibilityLabel={s === 'sent' ? `Đã gửi cho ${item.title}` : `Gửi cho ${item.title}`}
                    />
                  </View>
                );
              }}
            />
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    height: '80%',
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 10,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  closeBtn: { width: 44, height: 44, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, padding: 0 },
  loader: { marginTop: 32 },
  list: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  name: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 15 },
});
