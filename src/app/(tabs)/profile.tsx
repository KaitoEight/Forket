import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useFocusEffect, useScrollToTop } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { IconButton } from '@/components/IconButton';
import { MustTryButton } from '@/components/MustTryButton';
import { NotificationBell } from '@/components/NotificationBell';
import { PostViewer } from '@/components/PostViewer';
import { PlaceRow } from '@/components/PlaceRow';
import { TimeAgo } from '@/components/PostInfo';
import { SetupChecklist } from '@/components/SetupChecklist';
import { ShareCardSheet, canShareCard, type ShareCardPost } from '@/components/ShareCardSheet';
import { StarRating } from '@/components/StarRating';
import { TabHeader } from '@/components/TabHeader';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SegmentedControl, type SegmentOption } from '@/components/ui/SegmentedControl';
import { colors, radius, shadowSm, statusBarStyle, type } from '@/constants/theme';
import { usePlacesByIds } from '@/hooks/usePlacesByIds';
import { useAuth } from '@/lib/auth';
import { computeStreak, fetchCheckInDays, type Streak } from '@/services/diaryService';
import { useMustTryIds } from '@/services/mustTryService';
import { friendlyError } from '@/services/placeService';
import { deleteReview } from '@/services/reviewService';
import {
  deletePostWithReviews,
  fetchMyCheckInStats,
  planPostDelete,
  type PostDeletePlan,
} from '@/services/postService';
import {
  countFriends,
  fetchMyPosts,
  fetchMyReviews,
  type MyPost,
  type MyReview,
} from '@/services/profileService';
import { appAlert } from '@/lib/appAlert';
import { formatMoney } from '@/lib/money';

type Section = 'posts' | 'saved' | 'reviews';

/** Số ảnh mỗi lần tải lưới Check-in */
const POSTS_PAGE = 90;

/**
 * Gộp trang đầu vừa tải lại vào lưới: trong khoảng thời gian trang đó phủ, server là đúng (bỏ ảnh đã xoá);
 * ảnh cũ hơn đã tải bằng "Xem thêm" giữ nguyên.
 */
function mergeFirstPage(current: MyPost[], page: MyPost[]) {
  const oldest = page[page.length - 1]?.created_at;
  if (page.length < POSTS_PAGE || !oldest) return page;
  const ids = new Set(page.map((p) => p.id));
  return [...page, ...current.filter((p) => p.created_at < oldest && !ids.has(p.id))];
}

const SECTIONS: SegmentOption<Section>[] = [
  { key: 'posts', label: 'Check-in', icon: 'camera-outline' },
  { key: 'saved', label: 'Đã lưu', icon: 'heart-outline' },
  { key: 'reviews', label: 'Đánh giá', icon: 'star-outline' },
];

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { profile } = useAuth();

  const [posts, setPosts] = useState<MyPost[]>([]);
  const [reviews, setReviews] = useState<MyReview[]>([]);
  const [friends, setFriends] = useState(0);
  // Tổng số check-in / quán đã đi đếm trên server (lưới ảnh chỉ tải từng trang)
  const [stats, setStats] = useState<{ posts: number; places: number } | null>(null);
  const [postsFailed, setPostsFailed] = useState(false);
  const [reviewsFailed, setReviewsFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Trang cuối đã tải về ít hơn 1 trang → hết ảnh cũ hơn (dùng khi chưa đếm được tổng trên server)
  const [postsEnded, setPostsEnded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [section, setSection] = useState<Section>('posts');
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [sharePost, setSharePost] = useState<ShareCardPost | null>(null);
  const [streak, setStreak] = useState<Streak | null>(null);
  const savedIds = useMustTryIds();
  const saved = usePlacesByIds(savedIds);

  // Bấm lại tab Hồ sơ → cuộn lên đầu
  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTop(scrollRef);

  const load = useCallback(async () => {
    const [p, r, f, d, s] = await Promise.allSettled([
      fetchMyPosts(POSTS_PAGE),
      fetchMyReviews(),
      countFriends(),
      fetchCheckInDays(),
      fetchMyCheckInStats(),
    ]);
    // Lỗi tải → giữ dữ liệu cũ (nếu có), màn trống thì hiện "Không tải được" thay vì "Chưa có…"
    if (p.status === 'fulfilled') {
      const page = p.value;
      // Trang đầu làm mới phần mới nhất; ảnh cũ hơn đã tải bằng "Xem thêm" vẫn giữ
      setPosts((prev) => mergeFirstPage(prev, page));
      if (page.length < POSTS_PAGE) setPostsEnded(true);
    }
    setPostsFailed(p.status === 'rejected');
    if (r.status === 'fulfilled') setReviews(r.value);
    setReviewsFailed(r.status === 'rejected');
    if (f.status === 'fulfilled') setFriends(f.value);
    if (d.status === 'fulfilled') setStreak(computeStreak(d.value));
    if (s.status === 'fulfilled') setStats(s.value);
  }, []);

  const retry = () => {
    setLoading(true);
    load().finally(() => setLoading(false));
  };

  // Tải trang ảnh cũ hơn vào lưới (theo created_at của ảnh cũ nhất đang có)
  const hasMorePosts = stats ? posts.length < stats.posts : !postsEnded && posts.length >= POSTS_PAGE;
  const loadMorePosts = async () => {
    const oldest = posts[posts.length - 1]?.created_at;
    if (loadingMore || !oldest) return;
    setLoadingMore(true);
    try {
      const older = await fetchMyPosts(POSTS_PAGE, oldest);
      if (older.length < POSTS_PAGE) setPostsEnded(true);
      setPosts((prev) => {
        const ids = new Set(prev.map((p) => p.id));
        return [...prev, ...older.filter((p) => !ids.has(p.id))];
      });
    } catch (e: any) {
      console.warn('Không tải thêm được ảnh:', e?.message ?? e);
      appAlert('Không tải được');
    } finally {
      setLoadingMore(false);
    }
  };

  // Mỗi lần mở tab Hồ sơ → cập nhật (vừa check-in món mới, vừa kết bạn…)
  useFocusEffect(
    useCallback(() => {
      let active = true;
      load().finally(() => active && setLoading(false));
      return () => {
        active = false;
      };
    }, [load])
  );

  // Xoá ảnh kèm đánh giá liên quan (planPostDelete hỏi server: ảnh cuối ở quán? đánh giá gắn món?).
  // Ném lỗi chỉ khi chưa xoá được ảnh; ảnh đã xoá thì gỡ khỏi lưới ngay dù đánh giá xoá hỏng.
  const performDelete = async (post: MyPost, plan: PostDeletePlan | null) => {
    const { deletedReviewIds, failedReviews } = await deletePostWithReviews(post, plan);
    setPosts((prev) => prev.filter((p) => p.id !== post.id));
    if (deletedReviewIds.length > 0) setReviews((prev) => prev.filter((r) => !deletedReviewIds.includes(r.id)));
    fetchMyCheckInStats()
      .then(setStats)
      .catch(() => {});
    if (failedReviews > 0) appAlert('Không xoá được đánh giá');
  };

  const deleteFailed = (e: any) => {
    console.warn('Không xoá được ảnh:', e?.message ?? e);
    appAlert('Không xoá được');
  };

  // Xoá từ lưới ảnh (nhấn giữ): hộp xác nhận hệ thống
  const confirmDelete = async (post: MyPost) => {
    let plan: PostDeletePlan;
    try {
      plan = await planPostDelete(post);
    } catch (e) {
      deleteFailed(e);
      return;
    }
    appAlert(plan.title, plan.message, [
      { text: 'Thôi', style: 'cancel' },
      {
        text: plan.confirmText,
        style: 'destructive',
        onPress: () => performDelete(post, plan).catch(deleteFailed),
      },
    ]);
  };

  // Mở quán trên bản đồ, cuộn tới phần đánh giá (edit = mở sẵn ô sửa)
  const openReviewOnMap = (r: MyReview, edit: boolean) => {
    if (!r.place) return;
    router.navigate({
      pathname: '/',
      params: {
        focusPlace: r.place.id,
        lat: String(r.place.lat),
        lng: String(r.place.lng),
        review: edit ? 'edit' : 'view',
        reviewId: r.id,
      },
    });
  };

  const reviewMenu = (r: MyReview) =>
    appAlert(r.place?.name ?? 'Đánh giá', undefined, [
      { text: 'Xem trên bản đồ', icon: 'map-outline', onPress: () => openReviewOnMap(r, false) },
      { text: 'Sửa đánh giá', icon: 'create-outline', onPress: () => openReviewOnMap(r, true) },
      { text: 'Xoá đánh giá', icon: 'trash-outline', style: 'destructive', onPress: () => confirmDeleteReview(r) },
      { text: 'Đóng', style: 'cancel' },
    ]);

  const confirmDeleteReview = (r: MyReview) =>
    appAlert('Xoá đánh giá?', `Đánh giá của bạn về ${r.place?.name ?? 'quán này'} sẽ bị xoá.`, [
      { text: 'Thôi', style: 'cancel' },
      {
        text: 'Xoá',
        style: 'destructive',
        onPress: async () => {
          if (!r.place) return;
          try {
            await deleteReview(r.id, r.place.id);
            setReviews((prev) => prev.filter((x) => x.id !== r.id));
          } catch (e: any) {
            appAlert('Không xoá được', friendlyError(e));
          }
        },
      },
    ]);

  const placesVisited = stats?.places ?? new Set(posts.map((p) => p.place?.id).filter(Boolean)).size;
  const checkIns = stats?.posts ?? posts.length;
  const tile = (width - 16 * 2 - 8 * 2) / 3;
  // Ảnh đã gắn với 1 đánh giá món (không hiện lại ở đánh giá chung của quán)
  const linkedPostIds = useMemo(() => new Set(reviews.map((x) => x.post_id).filter(Boolean)), [reviews]);

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <TabHeader
        title="Hồ sơ"
        actions={
          <>
            {/* Lời mời kết bạn đã có trong số trên chuông → nút này không cần số riêng */}
            <NotificationBell />
            <IconButton icon="person-add-outline" label="Thêm bạn" onPress={() => router.push('/friends')} />
            <IconButton icon="settings-outline" label="Cài đặt" onPress={() => router.push('/settings')} />
          </>
        }
      />

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.accent}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        {/* Việc cần làm cho tài khoản mới (tự ẩn khi xong / bị tắt) */}
        <SetupChecklist />

        {/* Ảnh đại diện + tên */}
        <View style={styles.top}>
          <Pressable
            style={styles.avatarRing}
            onPress={() => router.push('/settings/profile')}
            accessibilityRole="button"
            accessibilityLabel="Sửa hồ sơ"
          >
            {profile && (
              <Avatar name={profile.display_name} seed={profile.username} uri={profile.avatar_url} size={72} />
            )}
          </Pressable>
          <View style={styles.identity}>
            <Text style={styles.name} numberOfLines={1}>
              {profile?.display_name}
            </Text>
            <Text style={styles.username} numberOfLines={1}>
              @{profile?.username}
            </Text>
            {profile?.bio ? (
              <Text style={styles.bio}>{profile.bio}</Text>
            ) : (
              <Pressable
                style={styles.addBioBtn}
                onPress={() => router.push('/settings/profile')}
                accessibilityRole="button"
                accessibilityLabel="Thêm bio"
              >
                <Text style={styles.addBio}>+ Thêm bio</Text>
              </Pressable>
            )}
          </View>
        </View>

        {(profile?.share_activity === false || reviews.length > 0) && (
          <View style={styles.chips}>
            {profile?.share_activity === false && (
              <View style={styles.privateChip}>
                <Ionicons name="eye-off" size={13} color={colors.textMuted} />
                <Text style={styles.privateText}>Đang ở chế độ riêng tư</Text>
              </View>
            )}
            {reviews.length > 0 && (
              <View style={styles.tasteChip}>
                <Ionicons name="star" size={12} color={colors.caramel} />
                <Text style={styles.tasteText}>
                  Đã đánh giá {new Set(reviews.map((r) => r.place?.id)).size} quán
                </Text>
              </View>
            )}
          </View>
        )}

        {/* Chỉ số */}
        <View style={styles.stats}>
          <Stat value={placesVisited} label="Quán đã đi" />
          <View style={styles.statDivider} />
          <Stat value={checkIns} label="Check-in" />
          <View style={styles.statDivider} />
          <Stat value={friends} label="Bạn bè" onPress={() => router.push('/friends')} />
        </View>

        <View style={styles.navTiles}>
          <Pressable
            style={({ pressed }) => [styles.navTile, pressed && styles.pressed]}
            onPress={() => router.push('/diary')}
            accessibilityLabel={
              streak && streak.current > 0 ? `Nhật ký, chuỗi ${streak.current} ngày` : 'Nhật ký'
            }
          >
            <View style={[styles.navIcon, streak?.today ? styles.flameOn : styles.flameOff]}>
              <Ionicons
                name={streak?.today ? 'flame' : 'flame-outline'}
                size={18}
                color={streak?.today ? colors.onCaramel : colors.caramelText}
              />
            </View>
            <View style={styles.navText}>
              <Text style={styles.navTitle}>Nhật ký</Text>
              {streak && streak.current > 0 ? (
                <Text style={styles.navSub} numberOfLines={1}>
                  {streak.current} ngày liên tiếp
                </Text>
              ) : null}
            </View>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.navTile, pressed && styles.pressed]}
            onPress={() => router.push('/wrapped')}
          >
            <View style={[styles.navIcon, styles.sparkIcon]}>
              <Ionicons name="sparkles" size={18} color={colors.accentText} />
            </View>
            <View style={styles.navText}>
              <Text style={styles.navTitle}>Tổng kết</Text>
              <Text style={styles.navSub}>{new Date().getFullYear()}</Text>
            </View>
          </Pressable>
        </View>

        {/* Chuyển giữa ảnh món ăn, quán đã lưu và đánh giá */}
        <SegmentedControl options={SECTIONS} value={section} onChange={setSection} />

        {loading ? (
          <ActivityIndicator color={colors.accent} style={styles.loader} />
        ) : section === 'posts' ? (
          posts.length === 0 ? (
            postsFailed ? (
              <EmptyState
                compact
                icon="cloud-offline-outline"
                tone="danger"
                title="Không tải được"
                action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
              />
            ) : (
              <EmptyState
                compact
                icon="camera-outline"
                title="Chưa có món nào"
                action={{ label: 'Check-in', icon: 'camera', onPress: () => router.push('/camera') }}
              />
            )
          ) : (
            <View style={styles.gridWrap}>
              <View style={styles.grid}>
                {posts.map((p, i) => (
                  <Pressable
                    key={p.id}
                    style={[styles.tile, { width: tile, height: tile * 1.2 }]}
                    onPress={() => setViewerIndex(i)}
                    onLongPress={() => confirmDelete(p)}
                    delayLongPress={450}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.video_url ? 'Video' : 'Ảnh'} ${p.place?.name ? `ở ${p.place.name}` : 'check-in'}`}
                  >
                    <Image
                      source={{ uri: p.thumb_url ?? p.image_url }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      transition={150}
                    />
                    <View style={styles.tileShade} />
                    {p.video_url ? (
                      <View style={styles.tileVideo} pointerEvents="none">
                        <Ionicons name="play" size={12} color={colors.onPhoto} />
                      </View>
                    ) : null}
                    <Text style={styles.tileText} numberOfLines={2}>
                      {p.place?.name ?? <TimeAgo iso={p.created_at} />}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {hasMorePosts && (
                <Button
                  label="Xem thêm"
                  variant="secondary"
                  size="sm"
                  loading={loadingMore}
                  onPress={loadMorePosts}
                  style={styles.more}
                />
              )}
            </View>
          )
        ) : section === 'saved' ? (
          saved.loading ? (
            <ActivityIndicator color={colors.accent} style={styles.loader} />
          ) : saved.error ? (
            <EmptyState
              compact
              icon="cloud-offline-outline"
              tone="danger"
              title="Không tải được"
              action={{ label: 'Thử lại', icon: 'refresh', onPress: saved.reload }}
            />
          ) : saved.rows.length === 0 ? (
            <EmptyState compact icon="heart-outline" title="Chưa lưu quán nào" />
          ) : (
            <View>
              {saved.rows.map((place) => (
                <PlaceRow key={place.id} place={place} action={<MustTryButton placeId={place.id} compact />} />
              ))}
            </View>
          )
        ) : reviews.length === 0 ? (
          reviewsFailed ? (
            <EmptyState
              compact
              icon="cloud-offline-outline"
              tone="danger"
              title="Không tải được"
              action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
            />
          ) : (
            <EmptyState compact icon="star-outline" title="Chưa đánh giá quán nào" />
          )
        ) : (
          <View style={styles.reviewList}>
            {reviews.map((r, ri) => {
              // Mọi ảnh check-in của tôi ở quán này (1 quán có thể có nhiều ảnh)
              // (chỉ hiện ở đánh giá đầu tiên của mỗi quán để không lặp ảnh)
              // Đánh giá gắn với món → hiện đúng ảnh món đó; đánh giá chưa gắn → hiện các ảnh chưa gắn của quán
              const firstOfPlace =
                !r.place || reviews.findIndex((x) => !x.post_id && x.place?.id === r.place!.id) === ri;
              const placePosts = r.post_id
                ? posts.filter((p) => p.id === r.post_id)
                : r.place && firstOfPlace
                  ? posts.filter((p) => p.place?.id === r.place!.id && !linkedPostIds.has(p.id))
                  : [];
              const dishPost = r.post_id ? placePosts[0] : undefined;
              return (
                <Pressable
                  key={r.id}
                  style={({ pressed }) => [styles.reviewCard, pressed && styles.pressed]}
                  onPress={() => openReviewOnMap(r, false)}
                  accessibilityLabel={`Xem đánh giá ${r.place?.name ?? ''} trên bản đồ`}
                >
                  <View style={styles.reviewHead}>
                    <View style={styles.reviewBody}>
                      <Text style={styles.reviewPlace} numberOfLines={1}>
                        {r.place?.name ?? 'Quán đã xoá'}
                      </Text>
                      {dishPost?.dish ? (
                        <Text style={styles.reviewDish} numberOfLines={1}>
                          {dishPost.dish}
                          {dishPost.price ? ` · ${formatMoney(dishPost.price)}` : ''}
                        </Text>
                      ) : null}
                      <View style={styles.reviewMeta}>
                        <StarRating value={r.rating} size={12} />
                        <TimeAgo iso={r.updated_at} style={styles.reviewTime} />
                      </View>
                    </View>
                    {r.place && (
                      <Pressable
                        style={styles.reviewMore}
                        hitSlop={8}
                        accessibilityLabel="Tuỳ chọn đánh giá"
                        onPress={() => reviewMenu(r)}
                      >
                        <Ionicons name="ellipsis-horizontal" size={18} color={colors.textMuted} />
                      </Pressable>
                    )}
                  </View>
                  {r.comment ? <Text style={styles.reviewComment}>{r.comment}</Text> : null}
                  {placePosts.length > 0 && (
                    <View style={styles.reviewPhotos}>
                      {placePosts.map((p) => (
                        <Pressable
                          key={p.id}
                          style={styles.reviewThumb}
                          onPress={() => setViewerIndex(posts.findIndex((x) => x.id === p.id))}
                          accessibilityLabel="Xem ảnh check-in"
                        >
                          <Image
                            source={{ uri: p.thumb_url ?? p.image_url }}
                            style={StyleSheet.absoluteFill}
                            contentFit="cover"
                            transition={150}
                          />
                        </Pressable>
                      ))}
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>

      <PostViewer
        posts={posts}
        index={viewerIndex}
        isMine
        onClose={() => setViewerIndex(null)}
        onShare={
          canShareCard
            ? (post) => {
                // Đóng bảng xem ảnh trước, để thẻ chia sẻ không bị nằm dưới Modal
                setViewerIndex(null);
                setTimeout(() => setSharePost(post as MyPost), 300);
              }
            : undefined
        }
        // Xác nhận ngay trong màn xem ảnh, xoá xong ở lại xem ảnh còn lại (hết ảnh thì trình xem tự đóng)
        deleteInfo={(post) => planPostDelete(post)}
        onDelete={(post, plan) => performDelete(post as MyPost, plan)}
      />

      <ShareCardSheet post={sharePost} onClose={() => setSharePost(null)} />
    </View>
  );
}

function Stat({ value, label, onPress }: { value: number; label: string; onPress?: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.stat, pressed && styles.pressed]}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`${value} ${label}`}
    >
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  bio: { color: colors.text, fontSize: 14, lineHeight: 20, marginTop: 2 },
  addBioBtn: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginVertical: -8 },
  addBio: { color: colors.accent, fontSize: 14, fontWeight: '700' },
  privateChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceHigh,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  privateText: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  content: { padding: 16, gap: 16, paddingBottom: 32 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  avatarRing: {
    padding: 3,
    borderRadius: 999,
    borderWidth: 2.5,
    borderColor: colors.accent,
  },
  identity: { flex: 1, gap: 2 },
  name: { ...type.title, color: colors.text },
  username: { color: colors.textMuted, fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: -4 },
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingVertical: 14,
    ...shadowSm,
  },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: colors.border },
  statValue: { color: colors.text, fontSize: 20, lineHeight: 26, fontWeight: '800' },
  statLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '500' },
  tasteChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: colors.caramelSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  tasteText: { color: colors.brown, fontSize: 12, fontWeight: '700' },
  pressed: { opacity: 0.85 },
  navTiles: { flexDirection: 'row', gap: 10 },
  navTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 60,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    ...shadowSm,
  },
  navIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  flameOn: { backgroundColor: colors.caramel },
  flameOff: { backgroundColor: colors.caramelSoft },
  sparkIcon: { backgroundColor: colors.accentSoft },
  navText: { flex: 1, gap: 1 },
  navTitle: { color: colors.text, fontWeight: '800', fontSize: 14 },
  navSub: { color: colors.textMuted, fontWeight: '500', fontSize: 12 },
  loader: { marginTop: 24 },
  gridWrap: { gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  more: { alignSelf: 'center' },
  tileVideo: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tile: { borderRadius: 16, overflow: 'hidden', backgroundColor: colors.surfaceHigh, justifyContent: 'flex-end' },
  tileShade: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.18)' },
  tileText: {
    color: colors.onPhoto,
    fontWeight: '800',
    fontSize: 12,
    padding: 8,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 4,
  },
  reviewList: { gap: 10 },
  reviewCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 12,
    gap: 8,
  },
  reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reviewBody: { flex: 1, gap: 3 },
  reviewMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  reviewMore: {
    width: 36,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewPhotos: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  reviewThumb: {
    width: 58,
    height: 58,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: colors.caramelSoft,
  },
  reviewPlace: { color: colors.text, fontWeight: '800', fontSize: 15 },
  reviewTime: { color: colors.textMuted, fontSize: 11 },
  reviewDish: { color: colors.text, fontSize: 13, fontWeight: '600' },
  reviewComment: { color: colors.text, fontSize: 14, lineHeight: 20 },
});
