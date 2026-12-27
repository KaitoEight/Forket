import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { IconButton } from '@/components/IconButton';
import { PostViewer } from '@/components/PostViewer';
import { ScreenHeader } from '@/components/SettingsUI';
import { MutualFriendsRow } from '@/components/social/MutualFriends';
import { NudgeButton } from '@/components/social/NudgeButton';
import { TasteMatchBadge } from '@/components/social/TasteMatchBadge';
import { StarRating } from '@/components/StarRating';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SegmentedControl, type SegmentOption } from '@/components/ui/SegmentedControl';
import { colors, radius, statusBarStyle, type } from '@/constants/theme';
import { refreshUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { openChatWith } from '@/services/chatService';
import {
  acceptFriendRequest,
  blockUser,
  fetchRelation,
  fetchReviewsOf,
  friendRequestErrorTitle,
  isBlockedBetween,
  isBlockedByMe,
  removeFriendship,
  REVIEWS_LIMIT,
  sendFriendRequest,
  unblockUser,
  type FriendReview,
  type Relation,
} from '@/services/friendService';
import { friendlyError } from '@/services/placeService';
import { timeAgo } from '@/services/postService';
import { fetchPostsOf, groupVisits, type MyPost, type VisitedPlace } from '@/services/profileService';
import { appAlert } from '@/lib/appAlert';
import { handlePremiumError } from '@/lib/premium';
import { askReport } from '@/lib/report';
import { goBack } from '@/lib/navigation';

type UserInfo = {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  share_activity: boolean;
};

async function fetchUser(id: string): Promise<UserInfo | null> {
  let res = await supabase
    .from('profiles')
    .select('id, username, display_name, avatar_url, bio, share_activity')
    .eq('id', id)
    .maybeSingle();
  if (res.error?.code === '42703') {
    res = (await supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url')
      .eq('id', id)
      .maybeSingle()) as typeof res;
  }
  // Link hỏng (id không phải uuid) → coi như không có người này, không phải lỗi mạng
  if (res.error?.code === '22P02') return null;
  if (res.error) throw res.error;
  const d = res.data as Partial<UserInfo> | null;
  return d ? ({ bio: null, share_activity: true, ...d } as UserInfo) : null;
}

/** Có chặn nhau không, và nếu có thì có phải do mình chặn (để hiện nút Bỏ chặn) */
async function fetchBlockState(id: string) {
  const blocked = await isBlockedBetween(id);
  return { blocked, byMe: blocked ? await isBlockedByMe(id) : false };
}

type Tab = 'posts' | 'places' | 'reviews';

const TABS: readonly SegmentOption<Tab>[] = [
  { key: 'posts', label: 'Món', icon: 'images-outline' },
  { key: 'places', label: 'Quán', icon: 'storefront-outline' },
  { key: 'reviews', label: 'Đánh giá', icon: 'star-outline' },
];

// Danh sách cuộn ảo: hàng 3 ảnh, từng quán đã đi, từng đánh giá, hoặc mục trống của tab
type Row =
  | { kind: 'tiles'; key: string; items: { post: MyPost; index: number }[] }
  | { kind: 'visit'; key: string; visit: VisitedPlace }
  | { kind: 'review'; key: string; review: FriendReview }
  | { kind: 'empty'; key: string; tab: Tab };

/** Số ảnh mỗi lần tải (cuộn tới cuối thì tải tiếp) */
const POSTS_PAGE = 90;

const EMPTY: Record<Tab, { icon: 'images-outline' | 'storefront-outline' | 'star-outline'; title: string }> = {
  posts: { icon: 'images-outline', title: 'Chưa có món nào' },
  places: { icon: 'storefront-outline', title: 'Chưa đi quán nào' },
  reviews: { icon: 'star-outline', title: 'Chưa có đánh giá' },
};

export default function UserProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const meId = session?.user.id;

  const [user, setUser] = useState<UserInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [relation, setRelation] = useState<Relation>('none');
  const [friendshipId, setFriendshipId] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [posts, setPosts] = useState<MyPost[]>([]);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Số ảnh đã tải (kể cả các trang cuộn thêm) → tải lại khi quay lại trang không bị mất các trang đó
  const loadedCount = useRef(POSTS_PAGE);
  const [reviews, setReviews] = useState<FriendReview[]>([]);
  const [tab, setTab] = useState<Tab>('posts');
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const { width } = useWindowDimensions();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  // Đổi số này → tải lại "Hợp gu" và "Bạn chung"
  const [extrasKey, setExtrasKey] = useState(0);

  useEffect(() => {
    loadedCount.current = Math.max(POSTS_PAGE, posts.length);
  }, [posts]);

  const load = useCallback(async () => {
    if (!id) return;
    const limit = loadedCount.current;
    const [u, rel, blk, ps, rv] = await Promise.allSettled([
      fetchUser(id),
      fetchRelation(id),
      fetchBlockState(id),
      fetchPostsOf(id, limit),
      fetchReviewsOf(id),
    ]);
    if (u.status === 'fulfilled') {
      setUser(u.value);
      setFailed(false);
    } else {
      // Mất mạng / hết giờ chờ: khác với "không xem được" → cho thử lại
      setFailed(true);
    }
    if (rel.status === 'fulfilled') {
      setRelation(rel.value.relation);
      setFriendshipId(rel.value.friendshipId);
    }
    if (blk.status === 'fulfilled') {
      setBlocked(blk.value.blocked);
      setBlockedByMe(blk.value.byMe);
    }
    if (ps.status === 'fulfilled') {
      setPosts(ps.value);
      setHasMorePosts(ps.value.length >= limit);
    }
    if (rv.status === 'fulfilled') setReviews(rv.value);
  }, [id]);

  const loadMorePosts = async () => {
    const last = posts[posts.length - 1];
    if (!id || !hasMorePosts || loadingMore || !last) return;
    setLoadingMore(true);
    try {
      const page = await fetchPostsOf(id, POSTS_PAGE, last.created_at);
      setPosts((list) => {
        const seen = new Set(list.map((p) => p.id));
        return [...list, ...page.filter((p) => !seen.has(p.id))];
      });
      setHasMorePosts(page.length === POSTS_PAGE);
    } catch {
      // mất mạng: cuộn tiếp sẽ thử lại
    } finally {
      setLoadingMore(false);
    }
  };

  const visits = useMemo(() => groupVisits(posts), [posts]);

  // Mỗi lần mở / quay lại trang → cập nhật (vừa kết bạn, vừa được chấp nhận…)
  useFocusEffect(
    useCallback(() => {
      // Mở trang của chính mình → về tab Hồ sơ
      if (id && id === meId) {
        router.replace('/profile');
        return;
      }
      let active = true;
      load().finally(() => active && setLoading(false));
      return () => {
        active = false;
      };
    }, [id, meId, load])
  );

  const retry = () => {
    setLoading(true);
    load().finally(() => setLoading(false));
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      await load();
      setExtrasKey((k) => k + 1);
    } catch (e: any) {
      if (!handlePremiumError(e)) {
        const known = friendRequestErrorTitle(e);
        if (known) appAlert(known);
        else appAlert('Không thực hiện được', friendlyError(e));
      }
      // VD: lời mời đã bị huỷ → cập nhật lại nút
      await load();
    } finally {
      setBusy(false);
      // Trả lời / huỷ lời mời, huỷ kết bạn, chặn đều xoá hoặc đổi thông báo → đếm lại chấm đỏ
      refreshUnreadNotifications();
    }
  };

  const tile = (width - 16 * 2 - 8 * 2) / 3;
  const canSeeActivity = relation === 'friends' && !!user?.share_activity;
  const hasActivity = posts.length > 0 || reviews.length > 0;
  const showList = canSeeActivity && hasActivity;

  const rows = useMemo<Row[]>(() => {
    if (!showList) return [];
    const list: Row[] = [];
    if (tab === 'posts') {
      for (let i = 0; i < posts.length; i += 3) {
        list.push({
          kind: 'tiles',
          key: `tiles-${posts[i].id}`,
          items: posts.slice(i, i + 3).map((post, j) => ({ post, index: i + j })),
        });
      }
    } else if (tab === 'places') {
      for (const v of visits) list.push({ kind: 'visit', key: `visit-${v.id}`, visit: v });
    } else {
      for (const r of reviews) list.push({ kind: 'review', key: `review-${r.id}`, review: r });
    }
    if (list.length === 0) list.push({ kind: 'empty', key: `empty-${tab}`, tab });
    return list;
  }, [showList, tab, posts, visits, reviews]);

  const viewerPosts = useMemo(
    () =>
      user
        ? posts.map((p) => ({
            ...p,
            author: { id: user.id, username: user.username, display_name: user.display_name, avatar_url: user.avatar_url },
          }))
        : [],
    [posts, user]
  );

  const openMenu = () => {
    if (!user) return;
    appAlert(user.display_name, `@${user.username}`, [
      ...(relation === 'friends' && friendshipId
        ? [
            {
              text: 'Nhắn tin',
              icon: 'chatbubble-ellipses-outline' as const,
              onPress: () =>
                openChatWith(user.id).catch((e) => appAlert('Không mở được chat', friendlyError(e))),
            },
            {
              text: 'Huỷ kết bạn',
              icon: 'person-remove-outline' as const,
              style: 'destructive' as const,
              onPress: () =>
                appAlert('Huỷ kết bạn?', `Bạn và ${user.display_name} sẽ không thấy ảnh của nhau nữa.`, [
                  { text: 'Thôi', style: 'cancel' },
                  { text: 'Huỷ kết bạn', style: 'destructive', onPress: () => run(() => removeFriendship(friendshipId)) },
                ]),
            },
          ]
        : []),
      {
        text: 'Báo cáo',
        icon: 'flag-outline' as const,
        onPress: () => askReport({ userId: user.id }, `@${user.username}`),
      },
      {
        text: 'Chặn',
        icon: 'ban-outline' as const,
        style: 'destructive' as const,
        onPress: () =>
          appAlert(
            `Chặn ${user.display_name}?`,
            'Hai bạn sẽ huỷ kết bạn, không tìm thấy nhau, không nhắn tin và không thêm nhau vào nhóm được.',
            [
              { text: 'Thôi', style: 'cancel' },
              {
                text: 'Chặn',
                style: 'destructive',
                onPress: () =>
                  run(async () => {
                    await blockUser(user.id);
                    goBack();
                  }),
              },
            ]
          ),
      },
      { text: 'Đóng', style: 'cancel' as const },
    ]);
  };

  if (loading) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (blocked || !user) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
        <StatusBar style={statusBarStyle} />
        <ScreenHeader title="Hồ sơ" />
        {blocked && blockedByMe && id ? (
          <EmptyState
            icon="ban-outline"
            title={user ? `Đã chặn ${user.display_name}` : 'Đã chặn'}
            action={{ label: 'Bỏ chặn', icon: 'lock-open-outline', onPress: () => run(() => unblockUser(id)) }}
          />
        ) : !user && failed ? (
          <EmptyState
            icon="cloud-offline-outline"
            tone="danger"
            title="Không tải được"
            action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
          />
        ) : (
          <EmptyState icon="person-outline" title="Không xem được hồ sơ này" />
        )}
      </View>
    );
  }

  const isFriend = relation === 'friends';

  const relationButtons = () => {
    switch (relation) {
      case 'none':
        return (
          <ActionBtn icon="person-add" label="Kết bạn" primary busy={busy} onPress={() => run(() => sendFriendRequest(user.id))} />
        );
      case 'incoming':
        return (
          <>
            <ActionBtn
              icon="checkmark"
              label="Chấp nhận"
              primary
              busy={busy}
              onPress={() => run(() => acceptFriendRequest(friendshipId!))}
            />
            <ActionBtn
              icon="close"
              label="Từ chối"
              disabled={busy}
              onPress={() => run(() => removeFriendship(friendshipId!))}
            />
          </>
        );
      case 'outgoing':
        return (
          <ActionBtn icon="time-outline" label="Huỷ lời mời" busy={busy} onPress={() => run(() => removeFriendship(friendshipId!))} />
        );
      case 'friends':
        return (
          <>
            <ActionBtn
              icon="chatbubble-ellipses"
              label="Nhắn tin"
              primary
              busy={busy}
              onPress={() =>
                openChatWith(user.id).catch((e) => appAlert('Không mở được chat', friendlyError(e)))
              }
            />
            <NudgeButton userId={user.id} name={user.display_name} style={[styles.actionBtn, styles.tightBtn]} />
          </>
        );
    }
  };

  const header = (
    <View style={[styles.header, showList && styles.headerGap]}>
      <View style={styles.top}>
        <Avatar name={user.display_name} seed={user.username} uri={user.avatar_url} size={92} />
        <Text style={styles.name}>{user.display_name}</Text>
        {user.bio ? <Text style={styles.bio}>{user.bio}</Text> : null}
        <View style={styles.chips}>
          {isFriend && (
            <View style={styles.friendChip}>
              <Ionicons name="people" size={13} color={colors.accentText} />
              <Text style={styles.friendChipText}>Bạn bè</Text>
            </View>
          )}
          {isFriend && <TasteMatchBadge userId={user.id} refreshKey={extrasKey} />}
        </View>
        <MutualFriendsRow userId={user.id} refreshKey={extrasKey} />
      </View>

      {canSeeActivity && (
        <View style={styles.stats}>
          {/* Còn trang ảnh chưa tải → số đếm là "ít nhất" */}
          <Stat value={`${visits.length}${hasMorePosts ? '+' : ''}`} label="Quán đã đi" />
          <Stat value={`${posts.length}${hasMorePosts ? '+' : ''}`} label="Món check-in" />
          <Stat value={`${reviews.length}${reviews.length >= REVIEWS_LIMIT ? '+' : ''}`} label="Đánh giá" />
        </View>
      )}

      <View style={styles.actions}>{relationButtons()}</View>

      {canSeeActivity && visits.length > 0 && (
        <Button
          label="Xem trên bản đồ"
          icon="map-outline"
          variant="soft"
          full
          onPress={() => router.navigate({ pathname: '/', params: { friend: user.id } })}
          accessibilityLabel={`Xem quán của ${user.display_name} trên bản đồ`}
        />
      )}

      {!isFriend ? (
        <Notice icon="lock-closed-outline" text="Chỉ bạn bè mới xem được" />
      ) : !user.share_activity ? (
        <Notice icon="eye-off-outline" text={`${user.display_name} đang ở chế độ riêng tư.`} />
      ) : !hasActivity ? (
        <Notice icon="restaurant-outline" text="Chưa check-in quán nào." />
      ) : (
        <SegmentedControl options={TABS} value={tab} onChange={setTab} />
      )}
    </View>
  );

  const openPlace = (place: { id: string; lat: number; lng: number }, reviewId?: string) =>
    router.navigate({
      pathname: '/',
      params: {
        focusPlace: place.id,
        lat: String(place.lat),
        lng: String(place.lng),
        ...(reviewId ? { review: 'view', reviewId } : {}),
      },
    });

  const renderRow = ({ item }: { item: Row }) => {
    switch (item.kind) {
      case 'tiles':
        return (
          <View style={styles.tileRow}>
            {item.items.map(({ post: p, index }) => (
              <Pressable
                key={p.id}
                style={[styles.tile, { width: tile, height: tile * 1.2 }]}
                onPress={() => setViewerIndex(index)}
                accessibilityRole="button"
                accessibilityLabel={p.place ? `Xem món ở ${p.place.name}` : 'Xem món'}
              >
                <Image
                  source={{ uri: p.thumb_url ?? p.image_url }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  transition={150}
                  recyclingKey={p.id}
                />
              </Pressable>
            ))}
          </View>
        );
      case 'visit': {
        const v = item.visit;
        return (
          <Pressable
            style={({ pressed }) => [styles.placeRow, pressed && styles.pressed]}
            onPress={() => openPlace(v)}
            accessibilityRole="button"
            accessibilityLabel={`${v.name}, xem trên bản đồ`}
          >
            <View style={styles.placeThumb}>
              {v.cover ? (
                <Image source={{ uri: v.cover }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={v.id} />
              ) : (
                <Ionicons name="restaurant" size={20} color={colors.caramel} />
              )}
            </View>
            <View style={styles.flex}>
              <Text style={styles.placeName} numberOfLines={1}>
                {v.name}
              </Text>
              <Text style={styles.muted} numberOfLines={1}>
                {v.visits > 1 ? `Đã đi ${v.visits} lần · ` : ''}
                {timeAgo(v.lastVisit)}
              </Text>
            </View>
            <Ionicons name="map-outline" size={18} color={colors.textMuted} />
          </Pressable>
        );
      }
      case 'review': {
        const r = item.review;
        const place = r.place;
        return (
          <Pressable
            style={({ pressed }) => [styles.reviewCard, pressed && place && styles.cardPressed]}
            onPress={place ? () => openPlace(place, r.id) : undefined}
            disabled={!place}
            accessibilityRole={place ? 'button' : undefined}
            accessibilityLabel={`${place?.name ?? 'Quán đã xoá'}, ${r.rating} sao${r.comment ? `, ${r.comment}` : ''}`}
          >
            <View style={styles.reviewHead}>
              <View style={styles.reviewBody}>
                <Text style={styles.placeName} numberOfLines={1}>
                  {place?.name ?? 'Quán đã xoá'}
                </Text>
                <View style={styles.reviewMeta}>
                  <StarRating value={r.rating} size={12} />
                  <Text style={styles.reviewTime}>{timeAgo(r.updated_at)}</Text>
                </View>
              </View>
              {place && <Ionicons name="map-outline" size={18} color={colors.textMuted} />}
            </View>
            {r.comment ? <Text style={styles.reviewComment}>{r.comment}</Text> : null}
          </Pressable>
        );
      }
      case 'empty':
        return <EmptyState compact icon={EMPTY[item.tab].icon} title={EMPTY[item.tab].title} />;
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader
        title={`@${user.username}`}
        right={<IconButton icon="ellipsis-horizontal" label="Tuỳ chọn" onPress={openMenu} />}
      />

      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        renderItem={renderRow}
        ListHeaderComponent={header}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        initialNumToRender={8}
        windowSize={7}
        onEndReached={showList && tab !== 'reviews' ? loadMorePosts : undefined}
        onEndReachedThreshold={0.5}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.accent} style={styles.more} /> : undefined}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.accent}
            onRefresh={async () => {
              setRefreshing(true);
              setExtrasKey((k) => k + 1);
              await load();
              setRefreshing(false);
            }}
          />
        }
      />

      <PostViewer posts={viewerPosts} index={viewerIndex} isMine={false} onClose={() => setViewerIndex(null)} />
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${value} ${label}`}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function Notice({ icon, text }: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string }) {
  return (
    <View style={styles.notice}>
      <Ionicons name={icon} size={28} color={colors.textMuted} />
      <Text style={styles.noticeText}>{text}</Text>
    </View>
  );
}

function ActionBtn({
  icon,
  label,
  primary,
  busy,
  disabled,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  primary?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      label={label}
      icon={icon}
      variant={primary ? 'primary' : 'secondary'}
      loading={busy}
      disabled={disabled}
      onPress={onPress}
      style={styles.actionBtn}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  content: { padding: 16 },
  header: { gap: 18 },
  headerGap: { marginBottom: 14 },
  top: { alignItems: 'center', gap: 8 },
  name: { color: colors.text, fontSize: 24, fontWeight: '900', marginTop: 4 },
  bio: { color: colors.text, fontSize: 15, lineHeight: 21, textAlign: 'center', paddingHorizontal: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  friendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  friendChipText: { color: colors.accentText, fontWeight: '800', fontSize: 12 },
  stats: { flexDirection: 'row', gap: 10 },
  stat: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 4,
  },
  statValue: { color: colors.text, fontSize: 20, fontWeight: '900' },
  statLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 10 },
  actionBtn: { flex: 1 },
  // 2 nút cạnh nhau trên máy hẹp: bớt lề để chữ không bị cắt
  tightBtn: { paddingHorizontal: 12 },
  notice: { alignItems: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 24 },
  noticeText: { color: colors.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  muted: { color: colors.textMuted, fontSize: 13 },
  more: { marginVertical: 16 },
  tileRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  tile: { borderRadius: 14, overflow: 'hidden', backgroundColor: colors.caramelSoft },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderRadius: 14, marginBottom: 6 },
  pressed: { backgroundColor: colors.surface },
  cardPressed: { opacity: 0.8 },
  placeThumb: {
    width: 52,
    height: 52,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: colors.caramelSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeName: { color: colors.text, fontWeight: '800', fontSize: 15 },
  reviewCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 12,
    gap: 8,
    marginBottom: 10,
  },
  reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reviewBody: { flex: 1, gap: 3 },
  reviewMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  reviewTime: { ...type.caption, color: colors.textMuted },
  reviewComment: { color: colors.text, fontSize: 14, lineHeight: 20 },
});
