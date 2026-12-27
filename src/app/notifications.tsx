import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
} from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { IconButton } from '@/components/IconButton';
import { ScreenHeader } from '@/components/SettingsUI';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, radius, statusBarStyle, type } from '@/constants/theme';
import { refreshUnreadNotifications, useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { useRecheckOnForeground } from '@/hooks/useRecheckOnForeground';
import { useAuth } from '@/lib/auth';
import { appAlert } from '@/lib/appAlert';
import { openAppSettings } from '@/lib/permissions';
import { handlePremiumError } from '@/lib/premium';
import { nativePushPermission, registerForPush, type PushPermission } from '@/lib/push';
import { registerWebPush, subscribeWebPushPermission, webPushPermission } from '@/lib/webPush';
import { acceptFriendRequest, removeFriendship } from '@/services/friendService';
import {
  deleteNotifications,
  describeGroup,
  fetchNotificationById,
  fetchNotifications,
  groupNotifications,
  markAllNotificationsRead,
  markNotificationsRead,
  NOTIFICATIONS_PAGE,
  openNotification,
  subscribeToNotifications,
  type AppNotification,
  type NotificationGroup,
} from '@/services/notificationService';
import { friendlyError } from '@/services/placeService';
import { timeAgo } from '@/services/postService';

/** Đánh dấu đã đọc tại chỗ, trừ lời mời kết bạn đang chờ (chỉ hết "chưa đọc" khi chấp nhận / từ chối) */
function markReadLocally(list: AppNotification[]) {
  const now = new Date().toISOString();
  return list.map((i) => (i.type === 'friend_request' ? i : { ...i, read_at: i.read_at ?? now }));
}

/** Lời mời kết bạn chưa trả lời: giữ lại khi "Xoá tất cả" */
const isPendingRequest = (n: AppNotification) => n.type === 'friend_request' && !n.read_at;

/** Ghép lại các thông báo vừa xoá thất bại, giữ thứ tự mới nhất trước */
function restore(list: AppNotification[], back: AppNotification[]) {
  const seen = new Set(list.map((i) => i.id));
  return [...list, ...back.filter((i) => !seen.has(i.id))].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

const DAY_MS = 24 * 60 * 60 * 1000;

type Section = { key: string; title: string; data: NotificationGroup[] };

/** Chia theo thời gian: Hôm nay · Tuần này (6 ngày trước đó) · Trước đó */
function toSections(groups: NotificationGroup[]): Section[] {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startWeek = startToday - 6 * DAY_MS;
  const today: NotificationGroup[] = [];
  const week: NotificationGroup[] = [];
  const older: NotificationGroup[] = [];
  for (const g of groups) {
    const t = Date.parse(g.created_at);
    if (t >= startToday) today.push(g);
    else if (t >= startWeek) week.push(g);
    else older.push(g);
  }
  return [
    { key: 'today', title: 'Hôm nay', data: today },
    { key: 'week', title: 'Tuần này', data: week },
    { key: 'older', title: 'Trước đó', data: older },
  ].filter((s) => s.data.length > 0);
}

const TINT = { accent: colors.accent, caramel: colors.caramel, danger: colors.danger } as const;

let warnedNoDelete = false;

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const userId = session?.user.id;
  const totalUnread = useUnreadNotifications();

  // Web/PWA: trình duyệt chỉ cho hỏi quyền khi người dùng bấm
  const webPerm = useSyncExternalStore(subscribeWebPushPermission, webPushPermission, () => 'unsupported' as const);
  const enableWebPush = () => {
    registerWebPush(true);
  };

  // Điện thoại: đã từ chối push thì vẫn có đường bật lại (hỏi lại, hoặc mở Cài đặt nếu đã từ chối hẳn)
  const [nativePerm, setNativePerm] = useState<PushPermission>('unsupported');
  const recheckPush = useCallback(() => {
    if (Platform.OS === 'web') return;
    nativePushPermission().then(setNativePerm);
  }, []);
  useEffect(() => {
    recheckPush();
  }, [recheckPush]);
  useRecheckOnForeground(recheckPush);
  const enableNativePush = () => {
    if (nativePerm === 'settings') openAppSettings();
    else registerForPush(true).then(recheckPush);
  };

  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Server chưa cho xoá thông báo (chưa chạy SQL) → ẩn vuốt để xoá và nút Xoá tất cả
  const [canDelete, setCanDelete] = useState(true);
  const itemsRef = useRef<AppNotification[]>([]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  /** Tải lại trang đầu. Trả về trang vừa tải (null nếu lỗi). */
  const load = useCallback(async () => {
    try {
      const page = await fetchNotifications();
      setItems(page);
      setHasMore(page.length === NOTIFICATIONS_PAGE);
      setError(null);
      return page;
    } catch (e: any) {
      setError(friendlyError(e) ?? 'Không tải được');
      return null;
    }
  }, []);

  const loadMore = async () => {
    const last = items[items.length - 1];
    if (!hasMore || loadingMore || !last) return;
    setLoadingMore(true);
    try {
      const page = await fetchNotifications(NOTIFICATIONS_PAGE, last.created_at);
      setItems((list) => {
        const seen = new Set(list.map((i) => i.id));
        return [...list, ...page.filter((i) => !seen.has(i.id))];
      });
      setHasMore(page.length === NOTIFICATIONS_PAGE);
    } catch {
      // lỗi mạng: kéo tiếp sẽ thử lại
    } finally {
      setLoadingMore(false);
    }
  };

  // Mở màn → tải + nghe thông báo mới; rời màn → đánh dấu tất cả đã đọc (chấm đỏ trên chuông tắt)
  useFocusEffect(
    useCallback(() => {
      let active = true;
      load().finally(() => active && setLoading(false));
      // Thông báo bị xoá (huỷ lời mời, bỏ cảm xúc…) không có realtime → đếm lại khi mở màn
      refreshUnreadNotifications();
      const unsubscribe = userId
        ? subscribeToNotifications(userId, {
            onInsert: async (id) => {
              const n = await fetchNotificationById(id);
              if (!active || !n) return;
              setItems((list) => (list.some((i) => i.id === n.id) ? list : [n, ...list]));
            },
          })
        : () => {};
      return () => {
        active = false;
        unsubscribe();
        // Mọi thông báo tới lúc mục mới nhất đang hiện, kể cả các trang chưa cuộn tới
        const newest = itemsRef.current[0]?.created_at;
        if (newest) markAllNotificationsRead(newest);
      };
    }, [load, userId])
  );

  const groups = useMemo(() => groupNotifications(items), [items]);
  const sections = useMemo(() => toSections(groups), [groups]);

  const unreadCount = items.filter((i) => !i.read_at && i.type !== 'friend_request').length;
  const pendingCount = items.filter(isPendingRequest).length;
  // Còn thông báo chưa đọc ở các trang chưa tải → nút vẫn bấm được
  const canMarkAll = unreadCount > 0 || totalUnread > pendingCount;
  const canDeleteAll = canDelete && items.some((i) => !isPendingRequest(i));

  const markAll = async () => {
    setItems(markReadLocally);
    await markAllNotificationsRead();
    refreshUnreadNotifications();
  };

  /** Server trả về 0 dòng đã xoá: tải lại; thông báo vẫn còn → server chưa cho xoá */
  const checkDeleteSupport = async (ids: string[]) => {
    const page = await load();
    if (page && page.some((i) => ids.includes(i.id))) {
      setCanDelete(false);
      if (!warnedNoDelete) {
        warnedNoDelete = true;
        console.warn('Server chưa cho xoá thông báo (chạy 20261218000200_social_features.sql)');
      }
    }
  };

  const removeGroup = async (g: NotificationGroup) => {
    const ids = new Set(g.ids);
    setItems((list) => list.filter((i) => !ids.has(i.id)));
    try {
      const deleted = await deleteNotifications(g.ids);
      if (deleted === 0) await checkDeleteSupport(g.ids);
    } catch {
      setItems((list) => restore(list, g.items));
      appAlert('Không xoá được');
    } finally {
      refreshUnreadNotifications();
    }
  };

  // Chỉ xoá các thông báo đã tải (các trang đã cuộn tới), theo id: không xoá hàng loạt trên server
  const deleteAll = async () => {
    const removed = items.filter((i) => !isPendingRequest(i));
    if (removed.length === 0) return;
    const ids = removed.map((i) => i.id);
    setItems((list) => list.filter(isPendingRequest));
    setHasMore(false);
    try {
      const deleted = await deleteNotifications(ids);
      if (deleted === 0) await checkDeleteSupport(ids);
      else await load();
    } catch {
      setItems((list) => restore(list, removed));
      appAlert('Không xoá được');
    } finally {
      refreshUnreadNotifications();
    }
  };

  const confirmDeleteAll = () =>
    appAlert('Xoá tất cả thông báo?', undefined, [
      { text: 'Thôi', style: 'cancel' },
      { text: 'Xoá tất cả', style: 'destructive', onPress: deleteAll },
    ]);

  const answerRequest = async (n: AppNotification, accept: boolean) => {
    const friendshipId = n.data?.friendship_id as string | undefined;
    if (!friendshipId) return;
    setBusyId(n.id);
    try {
      if (accept) await acceptFriendRequest(friendshipId);
      else await removeFriendship(friendshipId);
      await load();
    } catch (e: any) {
      if (!handlePremiumError(e)) appAlert('Không thực hiện được', friendlyError(e));
      // Lời mời đã bị huỷ → tải lại cho khỏi hiện nút nữa
      await load();
    } finally {
      setBusyId(null);
      refreshUnreadNotifications();
    }
  };

  const openGroup = (g: NotificationGroup) => {
    if (g.lead.type !== 'friend_request') {
      const unreadIds = g.items.filter((i) => !i.read_at).map((i) => i.id);
      if (unreadIds.length > 0) {
        markNotificationsRead(unreadIds);
        const ids = new Set(unreadIds);
        const now = new Date().toISOString();
        setItems((list) => list.map((i) => (ids.has(i.id) ? { ...i, read_at: now } : i)));
      }
    }
    openNotification(g.lead);
  };

  const showPushButton = webPerm === 'default' || nativePerm === 'ask' || nativePerm === 'settings';

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader
        title="Thông báo"
        right={
          <View style={styles.headerActions}>
            <IconButton
              icon="checkmark-done"
              label="Đánh dấu tất cả đã đọc"
              color={colors.accent}
              onPress={markAll}
              disabled={!canMarkAll}
            />
            {canDelete && (
              <IconButton
                icon="trash-outline"
                label="Xoá tất cả"
                color={colors.danger}
                onPress={confirmDeleteAll}
                disabled={!canDeleteAll}
              />
            )}
          </View>
        }
      />

      {showPushButton && (
        <Button
          label="Bật thông báo"
          icon="notifications"
          onPress={webPerm === 'default' ? enableWebPush : enableNativePush}
          style={styles.enablePush}
        />
      )}

      {loading ? (
        <ActivityIndicator color={colors.accent} style={styles.loader} />
      ) : error ? (
        <EmptyState
          icon="cloud-offline-outline"
          tone="danger"
          title={error}
          action={{ label: 'Thử lại', icon: 'refresh', onPress: load }}
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(g) => g.key}
          renderItem={({ item }) => (
            <NotificationRow
              group={item}
              busyId={busyId}
              deletable={canDelete}
              onOpen={openGroup}
              onAnswer={answerRequest}
              onDelete={removeGroup}
            />
          )}
          renderSectionHeader={({ section }) => (
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {section.title}
            </Text>
          )}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }, items.length === 0 && styles.flex]}
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.accent} style={styles.more} /> : undefined}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              tintColor={colors.accent}
              onRefresh={async () => {
                setRefreshing(true);
                await load();
                refreshUnreadNotifications();
                setRefreshing(false);
              }}
            />
          }
          ListEmptyComponent={<EmptyState icon="notifications-outline" title="Chưa có thông báo" />}
        />
      )}
    </View>
  );
}

function NotificationRow({
  group,
  busyId,
  deletable,
  onOpen,
  onAnswer,
  onDelete,
}: {
  group: NotificationGroup;
  busyId: string | null;
  deletable: boolean;
  onOpen: (g: NotificationGroup) => void;
  onAnswer: (n: AppNotification, accept: boolean) => void;
  onDelete: (g: NotificationGroup) => void;
}) {
  const item = group.lead;
  const d = describeGroup(group);
  const unread = group.unread;
  // Lời mời còn chờ: lời mời đã được chấp nhận thì thông báo đã được đánh dấu đã đọc
  const pendingRequest = item.type === 'friend_request' && unread;
  const busy = busyId === item.id;

  const onAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'delete') onDelete(group);
  };

  const row = (
    <View style={[styles.row, unread && styles.rowUnread]}>
      <Pressable
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
        onPress={() => onOpen(group)}
        onLongPress={
          deletable
            ? () =>
                appAlert('Thông báo', undefined, [
                  { text: 'Xoá', icon: 'trash-outline', style: 'destructive', onPress: () => onDelete(group) },
                  { text: 'Thôi', style: 'cancel' },
                ])
            : undefined
        }
        accessibilityRole="button"
        accessibilityLabel={unread ? `${d.text}, chưa đọc` : d.text}
        accessibilityActions={deletable ? [{ name: 'delete', label: 'Xoá' }] : undefined}
        onAccessibilityAction={deletable ? onAction : undefined}
      >
        <View>
          <Actors group={group} />
          <View style={[styles.typeBadge, { backgroundColor: TINT[d.tint] }]}>
            <Ionicons name={d.icon} size={11} color={colors.onAccent} />
          </View>
        </View>
        <View style={styles.flex}>
          <Text style={[styles.text, unread && styles.textUnread]} numberOfLines={3}>
            {d.text}
          </Text>
          <Text style={styles.time}>{timeAgo(group.created_at)}</Text>
        </View>
        {unread && !pendingRequest && <View style={styles.dot} />}
      </Pressable>
      {pendingRequest && (
        <View style={styles.requestActions}>
          <Button
            label="Chấp nhận"
            size="sm"
            loading={busy}
            disabled={!!busyId && !busy}
            onPress={() => onAnswer(item, true)}
          />
          <Button
            label="Từ chối"
            size="sm"
            variant="secondary"
            disabled={!!busyId}
            onPress={() => onAnswer(item, false)}
          />
        </View>
      )}
    </View>
  );

  if (!deletable) return row;
  return (
    <ReanimatedSwipeable
      containerStyle={styles.swipe}
      friction={1.5}
      rightThreshold={44}
      overshootRight={false}
      renderRightActions={() => (
        <Pressable
          style={({ pressed }) => [styles.deleteAction, pressed && styles.pressed]}
          onPress={() => onDelete(group)}
          accessibilityRole="button"
          accessibilityLabel="Xoá"
        >
          <Ionicons name="trash-outline" size={20} color="#FFFFFF" />
          <Text style={styles.deleteText}>Xoá</Text>
        </Pressable>
      )}
    >
      {row}
    </ReanimatedSwipeable>
  );
}

/** Ảnh người gửi; nhóm nhiều người → 2 ảnh chồng nhau */
function Actors({ group }: { group: NotificationGroup }) {
  const [a, b] = group.actors;
  if (a && b) {
    return (
      <View style={styles.pair}>
        <View style={styles.pairBack}>
          <Avatar name={b.display_name} seed={b.username} uri={b.avatar_url} size={34} />
        </View>
        <View style={styles.pairFront}>
          <Avatar name={a.display_name} seed={a.username} uri={a.avatar_url} size={34} />
        </View>
      </View>
    );
  }
  if (a) return <Avatar name={a.display_name} seed={a.username} uri={a.avatar_url} size={46} />;
  return <View style={styles.noActor} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  loader: { marginTop: 32 },
  more: { marginVertical: 16 },
  list: { paddingHorizontal: 12, gap: 6 },
  headerActions: { flexDirection: 'row', gap: 8 },
  sectionTitle: { ...type.overline, color: colors.textMuted, marginTop: 12, marginBottom: 2, marginLeft: 6 },
  swipe: { borderRadius: 18, overflow: 'hidden' },
  row: { borderRadius: 18, overflow: 'hidden', backgroundColor: colors.bg },
  rowUnread: { backgroundColor: colors.accentSoft },
  rowMain: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12 },
  pressed: { opacity: 0.7 },
  noActor: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.surfaceHigh },
  pair: { width: 46, height: 46 },
  pairBack: { position: 'absolute', top: 0, left: 0 },
  pairFront: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  typeBadge: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { color: colors.text, fontSize: 15, lineHeight: 21 },
  textUnread: { fontWeight: '700' },
  time: { color: colors.textMuted, fontSize: 12, marginTop: 3 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent, marginTop: 6 },
  // Thẳng hàng với chữ (12 lề + 46 ảnh + 12 khoảng cách)
  requestActions: { flexDirection: 'row', gap: 8, paddingLeft: 70, paddingRight: 12, paddingBottom: 12, marginTop: -4 },
  enablePush: { alignSelf: 'center', marginBottom: 12 },
  deleteAction: {
    width: 88,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    backgroundColor: colors.danger,
    borderRadius: radius.card,
    marginLeft: 6,
  },
  deleteText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
});
