import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { StarRating } from '@/components/StarRating';
import { colors, radius } from '@/constants/theme';
import { formatMoney } from '@/lib/money';
import { timeAgo } from '@/services/postService';
import {
  deleteReview,
  fetchMyUnreviewedPosts,
  fetchReviews,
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

export function PlaceReviews({ placeId, meId, onStatsChange, autoEditId, onAutoEditDone }: Props) {
  // Chỉ xét lúc mở thẻ quán (component được tạo lại theo từng quán)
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

  const mineList = reviews.filter((r) => r.user_id === meId);
  const others = reviews.filter((r) => r.user_id !== meId);

  const applyList = (list: Review[]) => {
    setReviews(list);
    const s = stats(list);
    onStatsChange?.(s.avg, s.count);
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
    const unsubscribe = subscribeToReviews(placeId, () => {
      fetchReviews(placeId)
        .then((list) => {
          if (!active) return;
          setReviews(list);
          const st = stats(list);
          onStatsChange?.(st.avg, st.count);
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
    if (rating < 1) {
      appAlert('Chưa chấm sao', 'Chọn từ 1 đến 5 sao nhé.');
      return;
    }
    setSaving(true);
    try {
      const editing = editingId && editingId !== 'new' ? editingId : undefined;
      // Đánh giá cũ chưa gắn món và tôi không chọn thì để nguyên (undefined), tránh đụng cột khi server chưa có
      const keepOld = editing ? (mineList.find((r) => r.id === editing)?.post_id ?? null) : null;
      await saveReview(placeId, rating, comment, editing, postId === keepOld ? undefined : postId);
      applyList(await fetchReviews(placeId));
      setEditingId(null);
    } catch (e: any) {
      appAlert('Không lưu được đánh giá', e?.message ?? String(e));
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
          } catch (e: any) {
            appAlert('Không xoá được', e?.message ?? String(e));
          }
        },
      },
    ]);

  if (loading) return <ActivityIndicator color={colors.text} style={styles.loader} />;

  const hasMine = mineList.length > 0;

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
              <Text style={styles.dishPickLabel}>Gắn với món bạn đã check-in (tuỳ chọn)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dishPickRow}>
                {myPosts.map((p) => {
                  const on = postId === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      style={[styles.dishChip, on && styles.dishChipOn]}
                      onPress={() => setPostId(on ? null : p.id)}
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
            {hasMine && (
              <Pressable style={styles.ghostBtn} onPress={() => setEditingId(null)}>
                <Text style={styles.ghostText}>Huỷ</Text>
              </Pressable>
            )}
            <Pressable
              style={({ pressed }) => [styles.saveBtn, (pressed || saving) && styles.dim]}
              onPress={save}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={styles.saveText}>Lưu đánh giá</Text>
              )}
            </Pressable>
          </View>
        </View>
      ) : (
        <Pressable
          style={({ pressed }) => [styles.addBtn, pressed && styles.dim]}
          onPress={() =>
            mineList.length >= MAX_PER_PLACE
              ? appAlert('Đủ số đánh giá', `Bạn viết được tối đa ${MAX_PER_PLACE} đánh giá cho mỗi quán. Hãy sửa hoặc xoá bớt.`)
              : startNew()
          }
          accessibilityLabel="Thêm đánh giá"
        >
          <Ionicons name="add-circle-outline" size={20} color={colors.textMuted} />
          <Text style={styles.addText}>{hasMine ? 'Thêm đánh giá mới' : 'Viết đánh giá'}</Text>
        </Pressable>
      )}

      {/* Đánh giá của tôi luôn nằm trên cùng (mới nhất trước), người khác xếp theo ngày bên dưới */}
      {mineList.map((r) => (
        <ReviewRow
          key={r.id}
          review={r}
          actions={
            <Pressable
              style={styles.moreBtn}
              hitSlop={8}
              accessibilityLabel="Tuỳ chọn đánh giá"
              onPress={() =>
                appAlert('Đánh giá của bạn', undefined, [
                  { text: 'Sửa đánh giá', icon: 'create-outline', onPress: () => startEdit(r) },
                  { text: 'Xoá đánh giá', icon: 'trash-outline', style: 'destructive', onPress: () => remove(r) },
                  { text: 'Đóng', style: 'cancel' },
                ])
              }
            >
              <Ionicons name="ellipsis-horizontal" size={18} color={colors.textMuted} />
            </Pressable>
          }
        />
      ))}

      {/* Đánh giá của mọi người */}
      {others.length > 0 && (
        <View style={styles.list}>
          <Text style={styles.sectionTitle}>Đánh giá ({others.length})</Text>
          {others.map((r) => (
            <ReviewRow key={r.id} review={r} />
          ))}
        </View>
      )}
      {others.length === 0 && !hasMine && !editingId && <Text style={styles.empty}>Chưa có đánh giá nào.</Text>}
    </View>
  );
}

function ReviewRow({ review, actions }: { review: Review; actions?: React.ReactNode }) {
  const name = review.author?.display_name ?? 'Ai đó';
  return (
    <View style={styles.row}>
      {/* Tên + sao xếp thành 1 cột, cao bằng và căn giữa theo ảnh đại diện */}
      <View style={styles.rowTop}>
        <Avatar name={name} seed={review.author?.username ?? review.user_id} size={36} />
        <View style={styles.rowInfo}>
          <View style={styles.rowNameLine}>
            <Text style={styles.rowName} numberOfLines={1}>
              {name}
            </Text>
            <Text style={styles.rowTime}>{timeAgo(review.updated_at)}</Text>
          </View>
          <StarRating value={review.rating} size={14} />
        </View>
      </View>
      {review.post ? (
        <View style={styles.rowBody}>
          <View style={styles.dishLine}>
            <Image
              source={{ uri: review.post.thumb_url ?? review.post.image_url }}
              style={styles.dishLineImg}
              contentFit="cover"
            />
            <Text style={styles.dishLineText} numberOfLines={1}>
              {review.post.dish || 'Món đã check-in'}
              {review.post.price ? ` · ${formatMoney(review.post.price)}` : ''}
            </Text>
          </View>
        </View>
      ) : null}
      {review.comment ? (
        <View style={styles.rowBody}>
          <Text style={styles.comment}>{review.comment}</Text>
        </View>
      ) : null}
      {/* Nút "…" ghim ở góc phải trên của thẻ */}
      {actions && <View style={styles.rowActions}>{actions}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 16, paddingHorizontal: 16 },
  flex: { flex: 1, gap: 4 },
  loader: { marginVertical: 12 },
  editor: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 20, padding: 14, gap: 12 },
  editorHeader: { gap: 10 },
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
  ghostBtn: { paddingHorizontal: 16, height: 40, justifyContent: 'center' },
  ghostText: { color: colors.textMuted, fontWeight: '700' },
  saveBtn: {
    backgroundColor: colors.accent,
    paddingHorizontal: 18,
    height: 40,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  saveText: { color: colors.onAccent, fontWeight: '800' },
  dim: { opacity: 0.6 },
  list: { gap: 12 },
  sectionTitle: { color: colors.textMuted, fontWeight: '700', fontSize: 13, textTransform: 'uppercase' },
  // Mỗi đánh giá là 1 thẻ: ảnh đại diện nằm gọn trong khung cùng nội dung
  // Mỗi đánh giá là 1 thẻ bo tròn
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
  dishLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingRight: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceHigh,
  },
  dishLineImg: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.surface },
  dishLineText: { color: colors.text, fontSize: 13, fontWeight: '600', flexShrink: 1 },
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
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceHigh,
  },
  addText: { color: colors.textMuted, fontWeight: '700', fontSize: 15 },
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
  link: { color: colors.accent, fontWeight: '700', fontSize: 13 },
  linkDanger: { color: colors.danger },
  comment: { color: colors.text, fontSize: 14, lineHeight: 20 },
  empty: { color: colors.textMuted, fontSize: 14 },
});
