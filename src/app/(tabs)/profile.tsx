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
import { SHARE_ICON, ShareCardSheet, canShareCard, type ShareCardPost } from '@/components/ShareCardSheet';
import { StarRating } from '@/components/StarRating';
import { EmptyArt } from '@/components/EmptyArt';
import { TabHeader } from '@/components/TabHeader';
import { colors, radius, shadowSm, statusBarStyle, type } from '@/constants/theme';
import { usePlacesByIds } from '@/hooks/usePlacesByIds';
import { useAuth } from '@/lib/auth';
import { computeStreak, fetchCheckInDays, type Streak } from '@/services/diaryService';
import { useMustTryIds } from '@/services/mustTryService';
import { invalidatePlaceStats } from '@/services/placeStats';
import { deleteMyReview } from '@/services/reviewService';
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

  const confirmDelete = (post: MyPost) => {
    const remove = async (withReview: boolean) => {
      try {
        await deletePost(post);
        if (withReview && post.place) {
          await deleteMyReview(post.place.id);
          setReviews((prev) => prev.filter((r) => r.place?.id !== post.place!.id));
        }
        setPosts((prev) => prev.filter((p) => p.id !== post.id));
        setViewerIndex(null);
      } catch (e: any) {
        appAlert('Không xoá được', e?.message ?? String(e));
      }
    };

    // Ảnh cuối của quán + tôi đã đánh giá quán đó → hỏi xoá luôn đánh giá (nếu không, quán vẫn hiện sao trên bản đồ)
    const placeId = post.place?.id;
    const isLast = !!placeId && !posts.some((p) => p.id !== post.id && p.place?.id === placeId);
    const hasReview = !!placeId && reviews.some((r) => r.place?.id === placeId);
    if (isLast && hasReview) {
      appAlert(
        'Xoá ảnh này?',
        `Đây là ảnh cuối của bạn ở ${post.place?.name}. Bạn cũng đã đánh giá quán này, muốn xoá luôn đánh giá không?`,
        [
          { text: 'Thôi', style: 'cancel' },
          { text: 'Chỉ xoá ảnh', onPress: () => remove(false) },
          { text: 'Xoá ảnh và đánh giá', style: 'destructive', onPress: () => remove(true) },
        ]
      );
      return;
    }
    appAlert('Xoá ảnh này?', 'Ảnh, lời nhắn và cảm xúc trên ảnh sẽ bị xoá vĩnh viễn.', [
      { text: 'Thôi', style: 'cancel' },
      { text: 'Xoá', style: 'destructive', onPress: () => remove(false) },
    ]);
  };

  const confirmDeleteReview = (r: MyReview) =>
    appAlert('Xoá đánh giá?', `Đánh giá của bạn về ${r.place?.name ?? 'quán này'} sẽ bị xoá.`, [
      { text: 'Thôi', style: 'cancel' },
      {
        text: 'Xoá',
        style: 'destructive',
        onPress: async () => {
          if (!r.place) return;
          try {
            await deleteMyReview(r.place.id);
            setReviews((prev) => prev.filter((x) => x.id !== r.id));
            invalidatePlaceStats(r.place.id);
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
                <Text style={styles.tasteText}>Đã đánh giá {reviews.length} quán</Text>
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
            {reviews.map((r) => (
              <View key={r.id} style={styles.reviewCard}>
                <View style={styles.reviewTop}>
                  <Text style={styles.reviewPlace} numberOfLines={1}>
                    {r.place?.name ?? 'Quán đã xoá'}
                  </Text>
                  <Text style={styles.reviewTime}>{timeAgo(r.updated_at)}</Text>
                  {r.place && (
                    <Pressable
                      hitSlop={10}
                      accessibilityLabel="Xoá đánh giá"
                      onPress={() => confirmDeleteReview(r)}
                    >
                      <Ionicons name="trash-outline" size={17} color={colors.danger} />
                    </Pressable>
                  )}
                </View>
                <StarRating value={r.rating} size={15} />
                {r.comment ? <Text style={styles.reviewComment}>{r.comment}</Text> : null}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <PostViewer
        posts={posts}
        index={viewerIndex}
        isMine
        onClose={() => setViewerIndex(null)}
        footer={(post) => (
          <View style={styles.viewerActions}>
            {canShareCard && (
              <Pressable
                style={styles.viewerShare}
                onPress={() => {
                  // Đóng bảng xem ảnh trước, để thẻ chia sẻ không bị nằm dưới Modal
                  setViewerIndex(null);
                  setTimeout(() => setSharePost(post as MyPost), 300);
                }}
              >
                <Ionicons name={SHARE_ICON} size={18} color={colors.onAccent} />
                <Text style={styles.viewerBtnText}>Chia sẻ</Text>
              </Pressable>
            )}
            <Pressable
              style={styles.viewerDelete}
              accessibilityLabel="Xoá ảnh"
              onPress={() => {
                // Đóng bảng xem ảnh trước, để hộp xác nhận không bị nằm dưới Modal
                setViewerIndex(null);
                setTimeout(() => confirmDelete(post as MyPost), 300);
              }}
            >
              <Ionicons name="trash-outline" size={18} color="#fff" />
              <Text style={styles.viewerBtnText}>Xoá ảnh</Text>
            </Pressable>
          </View>
        )}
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
    padding: 14,
    gap: 6,
  },
  reviewTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reviewPlace: { flex: 1, color: colors.text, fontWeight: '800', fontSize: 15 },
  reviewTime: { color: colors.textMuted, fontSize: 12 },
  reviewComment: { color: colors.text, fontSize: 14, lineHeight: 20 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 32 },
  emptyText: { color: colors.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  viewerActions: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', paddingHorizontal: 24 },
  viewerShare: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  viewerDelete: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.danger,
  },
  viewerBtnText: { color: colors.onPhoto, fontWeight: '800', fontSize: 14 },
});
