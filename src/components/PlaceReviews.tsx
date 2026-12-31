import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { StarRating } from '@/components/StarRating';
import { Button } from '@/components/ui/Button';
import { colors, radius } from '@/constants/theme';
import { askReport } from '@/lib/report';
import { friendlyError } from '@/services/placeService';
import { timeAgo, type PlacePhoto } from '@/services/postService';
import {
  deleteReview,
  fetchMyUnreviewedPosts,
  fetchReviews,
  REVIEWS_PAGE,
  reviewStats,
  saveReview,
  subscribeToReviews,
  type Review,
  type ReviewPost,
} from '@/services/reviewService';
import { appAlert } from '@/lib/appAlert';

type Props = {
  placeId: string;
  meId: string | undefined;
  /** Ảnh check-in của quán (để hiện ảnh món trong từng đánh giá) */
  photos: PlacePhoto[];
  /** Bấm ảnh trong đánh giá → mở xem ảnh đó */
  onOpenPhoto: (postId: string) => void;
  /** Báo điểm trung bình + số đánh giá mới để cập nhật thẻ quán / marker */
  onStatsChange?: (avg: number | null, count: number) => void;
  /** Mở sẵn ô viết / sửa: id đánh giá cần sửa, hoặc 'new' để viết mới (đi từ hồ sơ) */
  autoEditId?: string | null;
  /** Đã dùng xong yêu cầu mở sẵn ô sửa */
  onAutoEditDone?: () => void;
};

const MAX_PER_PLACE = 10;

// Điểm quán = trung bình điểm trung bình của từng người (khớp server)
const stats = reviewStats;

export function PlaceReviews({ placeId, meId, photos, onOpenPhoto, onStatsChange, autoEditId, onAutoEditDone }: Props) {
  // Chỉ xét lúc mở thẻ quán (component được tạo lại theo từng quán / từng lần đi từ hồ sơ)
  const wantEdit = useRef(autoEditId ?? null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  // 'new' = đang viết đánh giá mới, id = đang sửa đánh giá đó, null = không mở ô soạn
  const [editingId, setEditingId] = useState<string | null>(null);
  // Món (lần check-in) của tôi ở quán này để gắn vào đánh giá; postId = món đang chọn
  const [myPosts, setMyPosts] = useState<ReviewPost[]>([]);
  const [postId, setPostId] = useState<string | null>(null);
  // Danh sách mới nhất, để realtime biết đánh giá bị xoá có phải của quán này không
  const reviewsRef = useRef<Review[]>([]);
  useEffect(() => {
    reviewsRef.current = reviews;
  }, [reviews]);

  const mineList = reviews.filter((r) => r.user_id === meId);
  const others = reviews.filter((r) => r.user_id !== meId);

  // Đủ REVIEWS_PAGE đánh giá thì danh sách có thể bị cắt → giữ điểm do server tính, không tự tính lại
  const reportStats = (list: Review[]) => {
    if (list.length >= REVIEWS_PAGE) return;
    const s = stats(list);
    onStatsChange?.(s.avg, s.count);
  };

  const applyList = (list: Review[]) => {
    setReviews(list);
    reportStats(list);
  };

  // Nạp các món chưa có đánh giá (cộng món của chính đánh giá đang sửa)
  const loadPosts = (ignoreReviewId?: string) => {
    fetchMyUnreviewedPosts(placeId, ignoreReviewId)
      .then(setMyPosts)
      .catch(() => setMyPosts([]));
  };

  const startNew = () => {
    setRating(0);
    setComment('');
    setPostId(null);
    setEditingId('new');
    loadPosts();
  };

  const startEdit = (r: Review) => {
    setRating(r.rating);
    setComment(r.comment ?? '');
    setPostId(r.post_id ?? null);
    setEditingId(r.id);
    loadPosts(r.id);
  };

  useEffect(() => {
    let cancelled = false;
    fetchReviews(placeId)
      .then((list) => {
        if (cancelled) return;
        setReviews(list);
        const mine = list.filter((r) => r.user_id === meId);
        const want = wantEdit.current;
        const target = want && want !== 'new' ? mine.find((r) => r.id === want) : null;
        if (target) {
          setRating(target.rating);
          setComment(target.comment ?? '');
          setPostId(target.post_id ?? null);
          setEditingId(target.id);
          loadPosts(target.id);
        } else if (want === 'new' || mine.length === 0) {
          setRating(0);
          setComment('');
          setPostId(null);
          setEditingId('new');
          loadPosts();
        }
        if (want) {
          wantEdit.current = null;
          onAutoEditDone?.();
        }
      })
      .catch((e) => console.warn('Không tải được đánh giá:', e?.message ?? e))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // onAutoEditDone chỉ dùng 1 lần lúc tải xong, không cần chạy lại khi nó đổi
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeId, meId]);

  // Người khác thêm / sửa / xoá đánh giá → danh sách và điểm sao tự cập nhật (không đụng vào ô đang gõ của mình)
  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeToReviews(placeId, (deletedId) => {
      if (deletedId) {
        // Sự kiện xoá chỉ có id: đánh giá mình đang giữ thì bỏ khỏi danh sách, id lạ (quán khác) thì thôi
        const current = reviewsRef.current;
        if (!current.some((r) => r.id === deletedId)) return;
        const list = current.filter((r) => r.id !== deletedId);
        reviewsRef.current = list;
        setReviews(list);
        // Danh sách đang bị cắt (đủ 1 trang) thì giữ điểm do server tính
        if (current.length < REVIEWS_PAGE) {
          const st = stats(list);
          onStatsChange?.(st.avg, st.count);
        }
        setEditingId((cur) => (cur === deletedId ? null : cur));
        return;
      }
      fetchReviews(placeId)
        .then((list) => {
          if (!active) return;
          setReviews(list);
          if (list.length < REVIEWS_PAGE) {
            const st = stats(list);
            onStatsChange?.(st.avg, st.count);
          }
        })
        .catch(() => {});
    });
    return () => {
      active = false;
      unsubscribe();
    };
    // onStatsChange đổi mỗi lần render, chỉ cần đăng ký lại khi đổi quán
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeId]);

  const save = async () => {
    if (rating < 1) return;
    setSaving(true);
    try {
      const editing = editingId && editingId !== 'new' ? editingId : undefined;
      // Đánh giá cũ chưa gắn món và tôi không chọn thì để nguyên (undefined), tránh đụng cột khi server chưa có
      const keepOld = editing ? (mineList.find((r) => r.id === editing)?.post_id ?? null) : null;
      await saveReview(placeId, rating, comment, editing, postId === keepOld ? undefined : postId);
      applyList(await fetchReviews(placeId));
      setEditingId(null);
    } catch (e) {
      appAlert('Không lưu được đánh giá', friendlyError(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = (r: Review) =>
    appAlert('Xoá đánh giá này?', undefined, [
      { text: 'Thôi', style: 'cancel' },
      {
        text: 'Xoá',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteReview(r.id, placeId);
            const list = await fetchReviews(placeId);
            applyList(list);
            if (editingId === r.id) setEditingId(null);
            // Không còn đánh giá nào của tôi → mở sẵn ô viết
            if (!list.some((x) => x.user_id === meId)) startNew();
          } catch (e) {
            appAlert('Không xoá được', friendlyError(e));
          }
        },
      },
    ]);

  if (loading) return <ActivityIndicator color={colors.text} style={styles.loader} />;

  const hasMine = mineList.length > 0;

  // Ảnh của từng đánh giá, giống mục Đánh giá ở hồ sơ: gắn món → đúng ảnh món đó;
  // chưa gắn → các ảnh chưa gắn của người đó ở quán này (chỉ ở đánh giá đầu tiên của họ, khỏi lặp)
  const linked = new Set(reviews.map((r) => r.post_id).filter(Boolean));
  const photosOf = (r: Review): ReviewThumb[] => {
    if (r.post) return [r.post];
    if (reviews.find((x) => !x.post_id && x.user_id === r.user_id)?.id !== r.id) return [];
    return photos.filter((p) => p.author?.id === r.user_id && !linked.has(p.id));
  };

  return (
    <View style={styles.wrap}>
      {/* Ô viết / sửa đánh giá */}
      {editingId ? (
        <View style={styles.editor}>
          <View style={styles.editorHeader}>
            <Text style={styles.editorTitle}>
              {editingId !== 'new' ? 'Sửa đánh giá' : hasMine ? 'Thêm đánh giá mới' : 'Bạn thấy quán này thế nào?'}
            </Text>
            <StarRating value={rating} onChange={setRating} size={26} />
          </View>
          <TextInput
            style={styles.input}
            value={comment}
            onChangeText={setComment}
            placeholder="Món nào ngon, giá cả, phục vụ… (tuỳ chọn)"
            placeholderTextColor={colors.textMuted}
            maxLength={300}
            multiline
          />
          {myPosts.length > 0 && (
            <View style={styles.dishPick}>
              <Text style={styles.dishPickLabel}>Gắn món</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dishPickRow}>
                {myPosts.map((p) => {
                  const on = postId === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      style={[styles.dishChip, on && styles.dishChipOn]}
                      onPress={() => setPostId(on ? null : p.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Gắn món ${p.dish ?? 'đã check-in'}`}
                      accessibilityState={{ selected: on }}
                    >
                      <Image source={{ uri: p.thumb_url ?? p.image_url }} style={styles.dishChipImg} contentFit="cover" />
                      <View style={styles.dishChipText}>
                        <Text style={[styles.dishChipName, on && styles.dishChipNameOn]} numberOfLines={1}>
                          {p.dish || 'Món chưa đặt tên'}
                        </Text>
                        <Text style={styles.dishChipSub} numberOfLines={1}>
                          {timeAgo(p.created_at)}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          )}
          <View style={styles.editorActions}>
            {hasMine && <Button variant="ghost" size="sm" label="Huỷ" onPress={() => setEditingId(null)} disabled={saving} />}
            {/* Chưa chấm sao thì chưa lưu được (nút mờ) */}
            <Button size="sm" label="Lưu đánh giá" onPress={save} loading={saving} disabled={rating < 1} />
          </View>
        </View>
      ) : (
        <Button
          variant="secondary"
          icon="add-circle-outline"
          label={hasMine ? 'Thêm đánh giá mới' : 'Viết đánh giá'}
          full
          onPress={() => (mineList.length >= MAX_PER_PLACE ? appAlert(`Tối đa ${MAX_PER_PLACE} đánh giá mỗi quán`) : startNew())}
        />
      )}

      {/* Đánh giá của tôi luôn nằm trên cùng (mới nhất trước), người khác xếp theo ngày bên dưới */}
      {mineList.map((r) => (
        <ReviewRow
          key={r.id}
          review={r}
          photos={photosOf(r)}
          onOpenPhoto={onOpenPhoto}
          actions={
            <MoreButton
              label="Tuỳ chọn đánh giá"
              onPress={() =>
                appAlert('Đánh giá của bạn', undefined, [
                  { text: 'Sửa đánh giá', icon: 'create-outline', onPress: () => startEdit(r) },
                  { text: 'Xoá đánh giá', icon: 'trash-outline', style: 'destructive', onPress: () => remove(r) },
                  { text: 'Đóng', style: 'cancel' },
                ])
              }
            />
          }
        />
      ))}

      {/* Đánh giá của mọi người: bấm tên → trang người đó, "…" → báo cáo */}
      {others.length > 0 && (
        <View style={styles.list}>
          <Text style={styles.sectionTitle}>Đánh giá ({others.length})</Text>
          {others.map((r) => (
            <ReviewRow
              key={r.id}
              review={r}
              photos={photosOf(r)}
              onOpenPhoto={onOpenPhoto}
              onOpenAuthor={() => router.push({ pathname: '/user/[id]', params: { id: r.user_id } })}
              actions={
                <MoreButton
                  label="Tuỳ chọn đánh giá"
                  onPress={() =>
                    appAlert(r.author?.display_name ?? 'Đánh giá', undefined, [
                      {
                        text: 'Báo cáo đánh giá',
                        icon: 'flag-outline',
                        style: 'destructive',
                        onPress: () =>
                          askReport(
                            { userId: r.user_id, details: `Đánh giá ${r.id} (quán ${placeId}): ${r.comment ?? ''}` },
                            'đánh giá này'
                          ),
                      },
                      { text: 'Đóng', style: 'cancel' },
                    ])
                  }
                />
              }
            />
          ))}
        </View>
      )}
      {others.length === 0 && !hasMine && !editingId && <Text style={styles.empty}>Chưa có đánh giá</Text>}
    </View>
  );
}

function MoreButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable style={styles.moreBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>
      <Ionicons name="ellipsis-horizontal" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

type ReviewThumb = { id: string; image_url: string; thumb_url?: string | null; dish?: string | null };

function ReviewRow({
  review,
  photos,
  onOpenPhoto,
  actions,
  onOpenAuthor,
}: {
  review: Review;
  photos: ReviewThumb[];
  onOpenPhoto: (postId: string) => void;
  actions?: React.ReactNode;
  /** Có → bấm ảnh / tên để mở trang người viết */
  onOpenAuthor?: () => void;
}) {
  const name = review.author?.display_name ?? 'Ai đó';
  const head = (
    <>
      <Avatar name={name} seed={review.author?.username ?? review.user_id} uri={review.author?.avatar_url} size={36} />
      <View style={styles.rowInfo}>
        <View style={styles.rowNameLine}>
          <Text style={styles.rowName} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.rowTime}>{timeAgo(review.updated_at)}</Text>
        </View>
        <StarRating value={review.rating} size={14} />
      </View>
    </>
  );
  return (
    <View style={styles.row}>
      {/* Tên + sao xếp thành 1 cột, cao bằng và căn giữa theo ảnh đại diện */}
      {onOpenAuthor ? (
        <Pressable
          style={({ pressed }) => [styles.rowTop, pressed && styles.dim]}
          onPress={onOpenAuthor}
          accessibilityRole="button"
          accessibilityLabel={`${name}, ${review.rating} sao`}
        >
          {head}
        </Pressable>
      ) : (
        <View style={styles.rowTop}>{head}</View>
      )}
      {review.comment ? (
        <View style={styles.rowBody}>
          <Text style={styles.comment}>{review.comment}</Text>
        </View>
      ) : null}
      {photos.length > 0 && (
        <View style={[styles.rowBody, styles.thumbs]}>
          {photos.map((p) => (
            <Pressable
              key={p.id}
              style={({ pressed }) => [styles.thumb, pressed && styles.dim]}
              onPress={() => onOpenPhoto(p.id)}
              accessibilityRole="imagebutton"
              accessibilityLabel={p.dish ? `Xem ảnh ${p.dish}` : 'Xem ảnh check-in'}
            >
              <Image source={{ uri: p.thumb_url ?? p.image_url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
            </Pressable>
          ))}
        </View>
      )}
      {/* Nút "…" ghim ở góc phải trên của thẻ */}
      {actions && <View style={styles.rowActions}>{actions}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16, paddingHorizontal: 16 },
  loader: { marginVertical: 12 },
  editor: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 20, padding: 14, gap: 12 },
  editorHeader: { gap: 4 },
  editorTitle: { color: colors.text, fontWeight: '800', fontSize: 15 },
  input: {
    backgroundColor: colors.surfaceHigh,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 10,
    minHeight: 64,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  editorActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  dim: { opacity: 0.6 },
  list: { gap: 12 },
  sectionTitle: { color: colors.textMuted, fontWeight: '700', fontSize: 13, textTransform: 'uppercase' },
  // Mỗi đánh giá là 1 thẻ bo tròn: ảnh đại diện nằm gọn trong khung cùng nội dung
  row: {
    gap: 8,
    padding: 12,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 36 },
  rowInfo: { flex: 1, justifyContent: 'center', gap: 2 },
  rowNameLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBody: { paddingLeft: 46 },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  thumb: { width: 58, height: 58, borderRadius: 10, overflow: 'hidden', backgroundColor: colors.caramelSoft },
  dishPick: { gap: 8 },
  dishPickLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  dishPickRow: { gap: 8 },
  dishChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: 190,
    padding: 5,
    paddingRight: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceHigh,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  dishChipOn: { borderColor: colors.accent },
  dishChipImg: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.surface },
  dishChipText: { flexShrink: 1 },
  dishChipName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  dishChipNameOn: { color: colors.accent },
  dishChipSub: { color: colors.textMuted, fontSize: 11 },
  moreBtn: {
    width: 34,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowName: { color: colors.text, fontWeight: '700', fontSize: 14, flexShrink: 1 },
  rowTime: { color: colors.textMuted, fontSize: 12 },
  rowActions: { position: 'absolute', top: 8, right: 8 },
  comment: { color: colors.text, fontSize: 14, lineHeight: 20 },
  empty: { color: colors.textMuted, fontSize: 14 },
});
