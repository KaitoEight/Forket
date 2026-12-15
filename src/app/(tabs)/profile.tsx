import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useState, type ComponentProps } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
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
import { ShareCardSheet, canShareCard, type ShareCardPost } from '@/components/ShareCardSheet';
import { StarRating } from '@/components/StarRating';
import { EmptyArt } from '@/components/EmptyArt';
import { TabHeader } from '@/components/TabHeader';
import { colors, radius, shadowSm, statusBarStyle, type } from '@/constants/theme';
import { usePlacesByIds } from '@/hooks/usePlacesByIds';
import { useAuth } from '@/lib/auth';
import { computeStreak, fetchCheckInDays, type Streak } from '@/services/diaryService';
import { useMustTryIds } from '@/services/mustTryService';
import { deleteReview } from '@/services/reviewService';
import { countIncomingRequests } from '@/services/friendService';
import { deletePost, timeAgo } from '@/services/postService';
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

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { profile } = useAuth();

  const [posts, setPosts] = useState<MyPost[]>([]);
  const [reviews, setReviews] = useState<MyReview[]>([]);
  const [friends, setFriends] = useState(0);
  const [requests, setRequests] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [section, setSection] = useState<Section>('posts');
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [sharePost, setSharePost] = useState<ShareCardPost | null>(null);
  const [streak, setStreak] = useState<Streak | null>(null);
  const savedIds = useMustTryIds();
  const saved = usePlacesByIds(savedIds);

  const load = useCallback(async () => {
    const [p, r, f, q, d] = await Promise.allSettled([
      fetchMyPosts(),
      fetchMyReviews(),
      countFriends(),
      countIncomingRequests(),
      fetchCheckInDays(),
    ]);
    if (p.status === 'fulfilled') setPosts(p.value);
    if (r.status === 'fulfilled') setReviews(r.value);
    if (f.status === 'fulfilled') setFriends(f.value);
    if (q.status === 'fulfilled') setRequests(q.value);
    if (d.status === 'fulfilled') setStreak(computeStreak(d.value));
  }, []);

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

  // Ảnh cuối của quán + tôi đã đánh giá quán đó → xoá luôn mọi đánh giá của tôi ở quán (nếu không, quán vẫn hiện sao trên bản đồ).
  // Ảnh có đánh giá gắn riêng với món đó → xoá luôn đánh giá ấy (món không còn thì đánh giá món đó cũng hết nghĩa).
  const deletePlan = (post: MyPost) => {
    const placeId = post.place?.id;
    const isLast = !!placeId && !posts.some((p) => p.id !== post.id && p.place?.id === placeId);
    const atPlace = placeId ? reviews.filter((r) => r.place?.id === placeId) : [];
    const linked = reviews.filter((r) => r.post_id === post.id);
    if (isLast && atPlace.length > 0) {
      return {
        reviewIds: atPlace.map((r) => r.id),
        title: 'Xoá ảnh?',
        message: `Đây là ảnh cuối của bạn ở ${post.place?.name}. Đánh giá của bạn về quán này cũng sẽ bị xoá.`,
        confirmText: 'Xoá ảnh và đánh giá',
      };
    }
    if (linked.length > 0) {
      return {
        reviewIds: linked.map((r) => r.id),
        title: 'Xoá ảnh?',
        message: 'Đánh giá bạn đã gắn với món này cũng sẽ bị xoá.',
        confirmText: 'Xoá ảnh và đánh giá',
      };
    }
    return {
      reviewIds: [] as string[],
      title: 'Xoá ảnh?',
      message: 'Ảnh, lời nhắn và cảm xúc trên ảnh sẽ bị xoá vĩnh viễn.',
      confirmText: 'Xoá',
    };
  };

  // Xoá thật (ném lỗi nếu thất bại để nơi gọi báo)
  const performDelete = async (post: MyPost, reviewIds: string[]) => {
    await deletePost(post);
    if (reviewIds.length > 0 && post.place) {
      for (const id of reviewIds) await deleteReview(id, post.place.id);
      setReviews((prev) => prev.filter((r) => !reviewIds.includes(r.id)));
    }
    setPosts((prev) => prev.filter((p) => p.id !== post.id));
  };

  // Xoá từ lưới ảnh (nhấn giữ): hộp xác nhận hệ thống
  const confirmDelete = (post: MyPost) => {
    const plan = deletePlan(post);
    appAlert(plan.title, plan.message, [
      { text: 'Thôi', style: 'cancel' },
      {
        text: plan.confirmText,
        style: 'destructive',
        onPress: () =>
          performDelete(post, plan.reviewIds).catch((e) => appAlert('Không xoá được', e?.message ?? String(e))),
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
            appAlert('Không xoá được', e?.message ?? String(e));
          }
        },
      },
    ]);

  const placesVisited = new Set(posts.map((p) => p.place?.id).filter(Boolean)).size;
  const tile = (width - 16 * 2 - 8 * 2) / 3;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <TabHeader
        title="Hồ sơ"
        actions={
          <>
            <NotificationBell />
            <IconButton
              icon="person-add-outline"
              label="Thêm bạn"
              badge={requests}
              onPress={() => router.push('/friends')}
            />
            <IconButton icon="settings-outline" label="Cài đặt" onPress={() => router.push('/settings')} />
          </>
        }
      />

      <ScrollView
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
        {/* Ảnh đại diện + tên */}
        <View style={styles.top}>
          <Pressable
            style={styles.avatarRing}
            onPress={() => router.push('/settings/profile')}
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
              <Pressable onPress={() => router.push('/settings/profile')} hitSlop={6}>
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
          <Stat value={posts.length} label="Check-in" />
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
        <View style={styles.segment}>
          <SegmentButton label="Món đã check-in" active={section === 'posts'} onPress={() => setSection('posts')} />
          <SegmentButton label="Quán đã lưu" active={section === 'saved'} onPress={() => setSection('saved')} />
          <SegmentButton label="Đánh giá" active={section === 'reviews'} onPress={() => setSection('reviews')} />
        </View>

        {loading ? (
          <ActivityIndicator color={colors.accent} style={styles.loader} />
        ) : section === 'posts' ? (
          posts.length === 0 ? (
            <Empty
              icon="camera-outline"
              text="Chưa có món nào"
            />
          ) : (
            <View style={styles.grid}>
              {posts.map((p, i) => (
                <Pressable
                  key={p.id}
                  style={[styles.tile, { width: tile, height: tile * 1.2 }]}
                  onPress={() => setViewerIndex(i)}
                  onLongPress={() => confirmDelete(p)}
                  delayLongPress={450}
                >
                  <Image
                    source={{ uri: p.thumb_url ?? p.image_url }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    transition={150}
                  />
                  <View style={styles.tileShade} />
                  <Text style={styles.tileText} numberOfLines={2}>
                    {p.place?.name ?? timeAgo(p.created_at)}
                  </Text>
                </Pressable>
              ))}
            </View>
          )
        ) : section === 'saved' ? (
          saved.loading ? (
            <ActivityIndicator color={colors.accent} style={styles.loader} />
          ) : saved.rows.length === 0 ? (
            <Empty
              icon="heart-outline"
              text="Chưa lưu quán nào"
            />
          ) : (
            <View>
              {saved.rows.map((place) => (
                <PlaceRow key={place.id} place={place} action={<MustTryButton placeId={place.id} compact />} />
              ))}
            </View>
          )
        ) : reviews.length === 0 ? (
          <Empty icon="star-outline" text="Chưa đánh giá quán nào" />
        ) : (
          <View style={styles.reviewList}>
            {reviews.map((r, ri) => {
              // Mọi ảnh check-in của tôi ở quán này (1 quán có thể có nhiều ảnh)
              // (chỉ hiện ở đánh giá đầu tiên của mỗi quán để không lặp ảnh)
              // Đánh giá gắn với món → hiện đúng ảnh món đó; đánh giá chưa gắn → hiện các ảnh chưa gắn của quán
              const linkedPostIds = new Set(reviews.map((x) => x.post_id).filter(Boolean));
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
                        <Text style={styles.reviewTime}>{timeAgo(r.updated_at)}</Text>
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
        // Xác nhận ngay trong màn xem ảnh, xoá xong ở lại xem ảnh còn lại
        deleteInfo={(post) => deletePlan(post as MyPost)}
        onDelete={async (post) => {
          await performDelete(post as MyPost, deletePlan(post as MyPost).reviewIds);
          if (posts.length <= 1) setViewerIndex(null);
        }}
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
    >
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function SegmentButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable style={[styles.segmentBtn, active && styles.segmentBtnActive]} onPress={onPress}>
      <Text
        style={[styles.segmentText, active && styles.segmentTextActive]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function Empty({ icon, text }: { icon: ComponentProps<typeof EmptyArt>['icon']; text: string }) {
  return (
    <View style={styles.empty}>
      <EmptyArt icon={icon} size={80} />
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  bio: { color: colors.text, fontSize: 14, lineHeight: 20, marginTop: 2 },
  addBio: { color: colors.accent, fontSize: 14, fontWeight: '700', marginTop: 2 },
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
  segment: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    paddingVertical: 12,
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
    marginBottom: -1,
  },
  segmentBtnActive: { borderBottomColor: colors.accent },
  segmentText: { color: colors.textMuted, fontWeight: '700', fontSize: 13, textAlign: 'center' },
  segmentTextActive: { color: colors.accent },
  loader: { marginTop: 24 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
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
  empty: { alignItems: 'center', gap: 8, paddingVertical: 32 },
  emptyText: { color: colors.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
