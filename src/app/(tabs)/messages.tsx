import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, useScrollToTop } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { memo, useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type ListRenderItemInfo,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { askMuteDuration } from '@/components/chat/muteOptions';
import { GroupAvatar } from '@/components/GroupAvatar';
import { IconButton } from '@/components/IconButton';
import { TabHeader } from '@/components/TabHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, radius, shadowSm, statusBarStyle, type } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { daysFromToday, formatInviteTime } from '@/lib/inviteTime';
import { cancelInviteReminder } from '@/lib/push';
import {
  chatErrorTitle,
  fetchConversations,
  fetchUpcomingInvites,
  getDirectConversation,
  hasChatFeature,
  isMutedUntil,
  onConversationRead,
  previewText,
  setConversationMute,
  setConversationPin,
  subscribeToMessageUpdates,
  subscribeToMessages,
  subscribeToVotes,
  type Conversation,
  type UpcomingInvite,
} from '@/services/chatService';
import { timeAgo } from '@/services/postService';
import { appAlert, type AppAlertButton } from '@/lib/appAlert';

/** Tin đến dồn dập (nhóm đông) → gom lại, tải lại danh sách tối đa 1 lần mỗi khoảng này */
const RELOAD_GAP_MS = 600;
/** "Kèo sắp tới": tải lại khi các sự kiện (lời rủ mới, vote) đã ngớt chừng này */
const UPCOMING_DEBOUNCE_MS = 1000;

/** Cuộc trò chuyện đã ghim lên đầu (giữ nguyên thứ tự trong từng phần) */
function pinnedFirst(list: Conversation[]) {
  return [...list.filter((c) => c.pinned_at), ...list.filter((c) => !c.pinned_at)];
}

const keyOf = (c: Conversation) => c.conversation_id ?? `friend-${c.other_id}`;

export default function ChatListScreen() {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const meId = session?.user.id;
  const [items, setItems] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [upcoming, setUpcoming] = useState<UpcomingInvite[]>([]);
  // Số thứ tự lần tải: kết quả của lần tải cũ về muộn thì bỏ (không đè lên dữ liệu mới hơn)
  const listSeq = useRef(0);
  const upcomingSeq = useRef(0);
  const upcomingIds = useRef(new Set<string>());
  const timers = useRef<{ list?: ReturnType<typeof setTimeout>; upcoming?: ReturnType<typeof setTimeout> }>({});
  // Bấm lại tab "Tin nhắn" → cuộn lên đầu
  const listRef = useRef<FlatList<Conversation>>(null);
  useScrollToTop(listRef);

  const load = useCallback(() => {
    const seq = ++listSeq.current;
    return fetchConversations()
      .then((data) => {
        if (seq !== listSeq.current) return;
        setItems(data);
        setError(null);
      })
      .catch((e) => {
        if (seq === listSeq.current) setError(e?.message ?? String(e));
      })
      .finally(() => {
        if (seq === listSeq.current) setLoading(false);
      });
  }, []);

  const loadUpcoming = useCallback(() => {
    const seq = ++upcomingSeq.current;
    fetchUpcomingInvites()
      .then((data) => {
        if (seq !== upcomingSeq.current) return;
        upcomingIds.current = new Set(data.map((u) => u.id));
        setUpcoming(data);
      })
      .catch(() => {});
  }, []);

  // Gom nhiều sự kiện liền nhau thành 1 lần tải
  const scheduleLoad = useCallback(() => {
    const t = timers.current;
    if (t.list) return;
    t.list = setTimeout(() => {
      t.list = undefined;
      load();
    }, RELOAD_GAP_MS);
  }, [load]);

  // Debounce: mỗi sự kiện mới dời lần tải thêm ~1 giây (vote dồn dập chỉ tải 1 lần)
  const scheduleUpcoming = useCallback(() => {
    const t = timers.current;
    clearTimeout(t.upcoming);
    t.upcoming = setTimeout(() => {
      t.upcoming = undefined;
      loadUpcoming();
    }, UPCOMING_DEBOUNCE_MS);
  }, [loadUpcoming]);

  // Tải lại mỗi khi quay về màn này (VD: vừa đọc xong 1 cuộc trò chuyện), khi app quay lại, khi mạng nối lại,
  // khi có tin mới (gom lại); "Kèo sắp tới" chỉ tải lại khi có lời rủ mới / vote của kèo đang hiện
  useFocusEffect(
    useCallback(() => {
      if (!meId) return;
      const t = timers.current;
      const reloadAll = () => {
        load();
        loadUpcoming();
      };
      reloadAll();
      const unsubscribe = subscribeToMessages((_id, _conv, _sender, kind) => {
        scheduleLoad();
        if (kind === 'invite') scheduleUpcoming();
      }, reloadAll);
      const unsubVotes = subscribeToVotes((messageId) => {
        if (!messageId || upcomingIds.current.has(messageId)) scheduleUpcoming();
      });
      // Tin bị thu hồi → dòng xem trước đổi thành "Tin nhắn đã thu hồi"; lời rủ bị thu hồi → bỏ lời nhắc giờ hẹn,
      // bỏ khỏi "Kèo sắp tới"
      const unsubUpdates = subscribeToMessageUpdates((id, _conv, deletedAt) => {
        if (!deletedAt) return;
        scheduleLoad();
        void cancelInviteReminder(id);
        if (upcomingIds.current.has(id)) scheduleUpcoming();
      });
      // Thoát khung chat: lệnh "đã đọc" có thể xong SAU lần tải lại ở trên → xoá số chưa đọc + tải lại
      const unsubRead = onConversationRead((conversationId) => {
        setItems((prev) => prev.map((c) => (c.conversation_id === conversationId ? { ...c, unread: 0 } : c)));
        scheduleLoad();
      });
      // Realtime không gửi bù tin đến lúc app ở nền → quay lại app thì tải lại
      let lastState = AppState.currentState;
      const appState = AppState.addEventListener('change', (state) => {
        if (state === 'active' && lastState === 'background') reloadAll();
        lastState = state;
      });
      return () => {
        unsubscribe();
        unsubVotes();
        unsubUpdates();
        unsubRead();
        appState.remove();
        clearTimeout(t.list);
        clearTimeout(t.upcoming);
        t.list = undefined;
        t.upcoming = undefined;
      };
    }, [meId, load, loadUpcoming, scheduleLoad, scheduleUpcoming])
  );

  const refresh = async () => {
    setRefreshing(true);
    loadUpcoming();
    await load();
    setRefreshing(false);
  };

  const retry = () => {
    setLoading(true);
    void load();
  };

  const open = useCallback(async (c: Conversation) => {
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
      console.warn('Không mở được chat:', e?.message ?? e);
      appAlert('Không mở được chat');
    } finally {
      setOpening(null);
    }
  }, []);

  /** Ghim / bỏ ghim: đổi ngay trên màn hình, xong thì tải lại theo thứ tự của server */
  const togglePin = useCallback(
    async (c: Conversation) => {
      const id = c.conversation_id;
      if (!id) return;
      const pinned = !c.pinned_at;
      const at = pinned ? new Date().toISOString() : null;
      setItems((prev) => pinnedFirst(prev.map((x) => (x.conversation_id === id ? { ...x, pinned_at: at } : x))));
      try {
        await setConversationPin(id, pinned);
      } catch (e) {
        const title = chatErrorTitle(e, pinned ? 'Không ghim được' : 'Không bỏ ghim được');
        if (title) appAlert(title);
      }
      void load();
    },
    [load]
  );

  /** Tắt thông báo đến `until` / bật lại (null) */
  const changeMute = useCallback(async (c: Conversation, until: Date | 'infinity' | null) => {
    const id = c.conversation_id;
    if (!id) return;
    const value = until === null ? null : until === 'infinity' ? 'infinity' : until.toISOString();
    const patch = (muted_until: string | null, muted: boolean) =>
      setItems((prev) => prev.map((x) => (x.conversation_id === id ? { ...x, muted_until, muted } : x)));
    patch(value, value !== null);
    try {
      await setConversationMute(id, until);
    } catch (e) {
      patch(c.muted_until, c.muted);
      const title = chatErrorTitle(e, 'Không đổi được');
      if (title) appAlert(title);
    }
  }, []);

  /** Giữ lâu 1 cuộc trò chuyện: ghim, tắt / bật thông báo */
  const openMenu = useCallback(
    (c: Conversation) => {
      if (!c.conversation_id) return;
      const buttons: AppAlertButton[] = [];
      if (hasChatFeature('pin')) {
        buttons.push({
          text: c.pinned_at ? 'Bỏ ghim' : 'Ghim',
          icon: c.pinned_at ? 'pin' : 'pin-outline',
          onPress: () => void togglePin(c),
        });
      }
      if (hasChatFeature('mute')) {
        buttons.push(
          isMutedUntil(c.muted_until)
            ? { text: 'Bật thông báo', icon: 'notifications-outline', onPress: () => void changeMute(c, null) }
            : {
                text: 'Tắt thông báo',
                icon: 'notifications-off-outline',
                onPress: () => askMuteDuration('Tắt thông báo', (until) => void changeMute(c, until)),
              }
        );
      }
      if (buttons.length === 0) return;
      appAlert(c.title, undefined, [...buttons, { text: 'Đóng', style: 'cancel' }]);
    },
    [togglePin, changeMute]
  );

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<Conversation>) => (
      <ConversationRow
        item={item}
        meId={meId}
        // Chỉ dòng bạn bè (chưa có cuộc trò chuyện) mới có trạng thái "đang mở"; nhóm có other_id = null
        opening={!!item.other_id && opening === item.other_id}
        onOpen={open}
        onMenu={openMenu}
      />
    ),
    [meId, opening, open, openMenu]
  );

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

      {loading && items.length === 0 ? (
        <ActivityIndicator color={colors.text} style={styles.loader} />
      ) : error && items.length === 0 ? (
        // Chỉ thay cả màn khi chưa có gì; đã có danh sách thì giữ bản cũ (lần tải nền lỗi không xoá mất)
        <EmptyState
          icon="cloud-offline-outline"
          tone="danger"
          title="Không tải được"
          action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon="chatbubbles-outline"
          title="Chưa có tin nhắn"
          action={{ label: 'Tìm bạn bè', icon: 'person-add', onPress: () => router.push('/friends') }}
        />
      ) : (
        <FlatList
          ref={listRef}
          data={items}
          keyExtractor={keyOf}
          contentContainerStyle={{ paddingBottom: 16 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} />}
          ListHeaderComponent={
            upcoming.length > 0 ? <UpcomingPlans invites={upcoming} conversations={items} /> : undefined
          }
          renderItem={renderItem}
        />
      )}
    </View>
  );
}

/** 1 dòng cuộc trò chuyện. memo: tải lại danh sách chỉ vẽ lại những dòng có đổi */
const ConversationRow = memo(function ConversationRow({
  item,
  meId,
  opening,
  onOpen,
  onMenu,
}: {
  item: Conversation;
  meId: string | undefined;
  opening: boolean;
  onOpen: (c: Conversation) => void;
  onMenu: (c: Conversation) => void;
}) {
  const unread = item.unread > 0;
  // Đã tắt thông báo: vẫn giữ số tin chưa đọc nhưng không tô đậm / tô màu
  const loud = unread && !item.muted;
  const fromMe = item.last_sender_id === meId;
  const prefix = !item.last_at
    ? ''
    : fromMe
      ? 'Bạn: '
      : item.is_group && item.last_sender_name
        ? `${item.last_sender_name}: `
        : '';
  const label = [
    item.title,
    item.pinned_at ? 'đã ghim' : null,
    item.muted ? 'đã tắt thông báo' : null,
    unread ? `${item.unread} tin chưa đọc` : null,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      onPress={() => onOpen(item)}
      onLongPress={item.conversation_id ? () => onMenu(item) : undefined}
      delayLongPress={350}
      disabled={opening}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: opening }}
    >
      {item.is_group ? (
        <GroupAvatar uri={item.other_avatar_url} size={52} />
      ) : (
        <Avatar name={item.title} seed={item.other_username ?? item.title} uri={item.other_avatar_url} size={52} />
      )}
      <View style={styles.flex}>
        <View style={styles.rowTop}>
          <Text style={styles.name} numberOfLines={1}>
            {item.title}
          </Text>
          {item.muted && <Ionicons name="notifications-off" size={14} color={colors.textMuted} />}
          {!!item.pinned_at && <Ionicons name="pin" size={14} color={colors.caramel} />}
          {item.last_at && <Text style={[styles.time, loud && styles.timeUnread]}>{timeAgo(item.last_at)}</Text>}
        </View>
        <View style={styles.rowTop}>
          <Text
            style={[styles.preview, loud && styles.previewUnread, item.last_deleted && styles.previewDeleted]}
            numberOfLines={1}
          >
            {item.is_group && !item.last_at ? 'Nhóm mới' : `${prefix}${previewText(item)}`}
          </Text>
          {opening && <ActivityIndicator size="small" color={colors.accent} />}
          {unread && (
            <View style={[styles.unread, item.muted && styles.unreadMuted]}>
              <Text style={[styles.unreadText, item.muted && styles.unreadTextMuted]}>
                {item.unread > 9 ? '9+' : item.unread}
              </Text>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
});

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
              accessibilityRole="button"
              accessibilityLabel={[
                u.place?.name ?? 'Đi ăn',
                formatInviteTime(u.invite_at),
                meta,
                u.myChoice === 'go' ? 'Bạn đã bấm Đi' : 'Chưa chọn',
              ].join(', ')}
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
  plansTitle: { ...type.overline, color: colors.textMuted, paddingHorizontal: 16 },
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
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 10 },
  rowPressed: { backgroundColor: colors.surface },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { color: colors.text, fontWeight: '800', fontSize: 16, flex: 1 },
  time: { color: colors.textMuted, fontSize: 12 },
  timeUnread: { color: colors.accentText, fontWeight: '700' },
  preview: { color: colors.textMuted, fontSize: 14, flex: 1 },
  previewUnread: { color: colors.text, fontWeight: '700' },
  previewDeleted: { fontStyle: 'italic' },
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
  unreadMuted: { backgroundColor: colors.surfaceHigh },
  unreadTextMuted: { color: colors.textMuted },
});
