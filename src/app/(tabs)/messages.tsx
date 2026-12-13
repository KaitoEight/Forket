import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { GroupAvatar } from '@/components/GroupAvatar';
import { IconButton } from '@/components/IconButton';
import { TabHeader } from '@/components/TabHeader';
import { EmptyArt } from '@/components/EmptyArt';
import { colors, radius, shadowSm, statusBarStyle } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { daysFromToday, formatInviteTime } from '@/lib/inviteTime';
import {
  fetchConversations,
  fetchUpcomingInvites,
  getDirectConversation,
  onConversationRead,
  previewText,
  subscribeToMessages,
  subscribeToVotes,
  type Conversation,
  type UpcomingInvite,
} from '@/services/chatService';
import { timeAgo } from '@/services/postService';
import { appAlert } from '@/lib/appAlert';

export default function ChatListScreen() {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const meId = session?.user.id;
  const [items, setItems] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [upcoming, setUpcoming] = useState<UpcomingInvite[]>([]);

  // Tải lại mỗi khi quay về màn này (VD: vừa đọc xong 1 cuộc trò chuyện) + khi có tin mới / vote mới
  useFocusEffect(
    useCallback(() => {
      if (!meId) return;
      let active = true;
      const loadUpcoming = () =>
        fetchUpcomingInvites()
          .then((data) => active && setUpcoming(data))
          .catch(() => {});
      const load = () => {
        loadUpcoming();
        return fetchConversations()
          .then((data) => {
            if (!active) return;
            setItems(data);
            setError(null);
          })
          .catch((e) => active && setError(e?.message ?? String(e)))
          .finally(() => active && setLoading(false));
      };
      load();
      const unsubscribe = subscribeToMessages(() => load());
      const unsubVotes = subscribeToVotes(() => loadUpcoming());
      // Thoát khung chat: lệnh "đã đọc" có thể xong SAU lần tải lại ở trên → xoá số chưa đọc + tải lại
      const unsubRead = onConversationRead((conversationId) => {
        if (!active) return;
        setItems((prev) => prev.map((c) => (c.conversation_id === conversationId ? { ...c, unread: 0 } : c)));
        load();
      });
      return () => {
        active = false;
        unsubscribe();
        unsubVotes();
        unsubRead();
      };
    }, [meId])
  );

  const open = async (c: Conversation) => {
    if (c.conversation_id) {
      router.push({ pathname: '/chat/[id]', params: { id: c.conversation_id } });
      return;
    }
    // Bạn bè chưa từng nhắn → tạo cuộc trò chuyện rồi mở
    if (!c.other_id) return;
    setOpening(c.other_id);
    try {
      const id = await getDirectConversation(c.other_id);
      router.push({ pathname: '/chat/[id]', params: { id } });
    } catch (e: any) {
      appAlert('Không mở được chat', e?.message ?? String(e));
    } finally {
      setOpening(null);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <TabHeader
        title="Tin nhắn"
        actions={
          <>
            <IconButton icon="people-outline" label="Tạo nhóm" onPress={() => router.push('/chat/new-group')} />
            <IconButton icon="person-add-outline" label="Kết bạn" onPress={() => router.push('/friends')} />
          </>
        }
      />

      {loading ? (
        <ActivityIndicator color={colors.text} style={styles.loader} />
      ) : error ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{`Không tải được: ${error}`}</Text>
        </View>
      ) : items.length === 0 ? (
        <View style={styles.empty}>
          <EmptyArt icon="chatbubbles-outline" />
          <Text style={styles.emptyText}>Chưa có tin nhắn</Text>
          <Pressable style={styles.primaryBtn} onPress={() => router.push('/friends')}>
            <Text style={styles.primaryText}>Tìm bạn bè</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(c) => c.conversation_id ?? `friend-${c.other_id}`}
          contentContainerStyle={{ paddingBottom: 16 }}
          ListHeaderComponent={
            upcoming.length > 0 ? <UpcomingPlans invites={upcoming} conversations={items} /> : undefined
          }
          renderItem={({ item }) => {
            const unread = item.unread > 0;
            // Chỉ dòng bạn bè (chưa có cuộc trò chuyện) mới có trạng thái "đang mở"; nhóm có other_id = null
            const isOpening = !!item.other_id && opening === item.other_id;
            const fromMe = item.last_sender_id === meId;
            const prefix = !item.last_at
              ? ''
              : fromMe
                ? 'Bạn: '
                : item.is_group && item.last_sender_name
                  ? `${item.last_sender_name}: `
                  : '';
            return (
              <Pressable
                style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                onPress={() => open(item)}
                disabled={isOpening}
              >
                {item.is_group ? (
                  <GroupAvatar uri={item.other_avatar_url} size={52} />
                ) : (
                  <Avatar
                    name={item.title}
                    seed={item.other_username ?? item.title}
                    uri={item.other_avatar_url}
                    size={52}
                  />
                )}
                <View style={styles.flex}>
                  <View style={styles.rowTop}>
                    <Text style={styles.name} numberOfLines={1}>
                      {item.title}
                    </Text>
                    {item.last_at && (
                      <Text style={[styles.time, unread && styles.timeUnread]}>{timeAgo(item.last_at)}</Text>
                    )}
                  </View>
                  <View style={styles.rowTop}>
                    <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>
                      {item.is_group && !item.last_at ? 'Nhóm mới' : `${prefix}${previewText(item)}`}
                    </Text>
                    {isOpening && <ActivityIndicator size="small" color={colors.accent} />}
                    {unread && (
                      <View style={styles.unread}>
                        <Text style={styles.unreadText}>{item.unread > 9 ? '9+' : item.unread}</Text>
                      </View>
                    )}
                  </View>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

/** Dải "Kèo sắp tới": lời rủ có giờ hẹn trong mọi nhóm / cuộc trò chuyện, gần nhất trước */
function UpcomingPlans({ invites, conversations }: { invites: UpcomingInvite[]; conversations: Conversation[] }) {
  const titleOf = (id: string) => conversations.find((c) => c.conversation_id === id)?.title ?? 'Tin nhắn';
  return (
    <View style={styles.plans}>
      <Text style={styles.plansTitle} accessibilityRole="header">
        Kèo sắp tới
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.plansRow}>
        {invites.map((u) => {
          const today = daysFromToday(new Date(u.invite_at)) === 0;
          const meta = [titleOf(u.conversation_id), u.going > 0 ? `${u.going} người đi` : null]
            .filter(Boolean)
            .join(' · ');
          return (
            <Pressable
              key={u.id}
              style={({ pressed }) => [styles.planCard, pressed && styles.planPressed]}
              onPress={() => router.push({ pathname: '/chat/[id]', params: { id: u.conversation_id } })}
            >
              <View style={styles.planTop}>
                <Ionicons name="time-outline" size={14} color={today ? colors.accentText : colors.caramelText} />
                <Text style={[styles.planTime, today && styles.planTimeToday]} numberOfLines={1}>
                  {formatInviteTime(u.invite_at)}
                </Text>
                {u.myChoice === 'go' ? (
                  <View style={styles.goChip} accessibilityLabel="Bạn đã bấm Đi">
                    <Ionicons name="checkmark" size={12} color={colors.onAccent} />
                    <Text style={styles.goText}>Đi</Text>
                  </View>
                ) : (
                  <View style={styles.pendingChip}>
                    <Text style={styles.pendingText}>Chưa chọn</Text>
                  </View>
                )}
              </View>
              <Text style={styles.planPlace} numberOfLines={1}>
                {u.place?.name ?? 'Đi ăn'}
              </Text>
              <Text style={styles.planMeta} numberOfLines={1}>
                {meta}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  plans: { paddingTop: 4, paddingBottom: 12, gap: 8 },
  plansTitle: { color: colors.textMuted, fontSize: 13, fontWeight: '700', paddingHorizontal: 16 },
  plansRow: { paddingHorizontal: 16, gap: 10 },
  planCard: {
    width: 232,
    gap: 4,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    ...shadowSm,
  },
  planPressed: { opacity: 0.85 },
  planTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  planTime: { flex: 1, color: colors.caramelText, fontSize: 13, fontWeight: '700' },
  planTimeToday: { color: colors.accentText },
  planPlace: { color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '800' },
  planMeta: { color: colors.textMuted, fontSize: 13 },
  goChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
    height: 22,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  goText: { color: colors.onAccent, fontSize: 12, fontWeight: '800' },
  pendingChip: {
    paddingHorizontal: 8,
    height: 22,
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.caramelSoft,
  },
  pendingText: { color: colors.caramelText, fontSize: 12, fontWeight: '700' },
  flex: { flex: 1, gap: 4 },
  loader: { marginTop: 32 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  emptyText: { color: colors.textMuted, fontSize: 15, textAlign: 'center', lineHeight: 22 },
  primaryBtn: {
    backgroundColor: colors.accent,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: radius.pill,
  },
  primaryText: { color: colors.onAccent, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 10 },
  rowPressed: { backgroundColor: colors.surface },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { color: colors.text, fontWeight: '800', fontSize: 16, flex: 1 },
  time: { color: colors.textMuted, fontSize: 12 },
  timeUnread: { color: colors.accentText, fontWeight: '700' },
  preview: { color: colors.textMuted, fontSize: 14, flex: 1 },
  previewUnread: { color: colors.text, fontWeight: '700' },
  unread: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Căn giữa số cả trên Android (bỏ đệm font) + chữ trắng cố định trên nền cam
  unreadText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 12,
    lineHeight: 14,
    textAlign: 'center',
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
});
