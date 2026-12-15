import { requireUserId } from '../lib/auth';
import { cleanText } from '../lib/profanity';
import { setupError } from '../lib/setupError';
import { supabase } from '../lib/supabase';
import { invalidatePlaceStats } from './placeStats';

export type Review = {
  id: string;
  place_id: string;
  user_id: string;
  rating: number;
  comment: string | null;
  updated_at: string;
  /** Lần check-in (món) mà đánh giá này gắn vào */
  post_id?: string | null;
  post?: ReviewPost | null;
  author: { id: string; username: string; display_name: string } | null;
};

/** Món ăn của lần check-in được gắn với đánh giá */
export type ReviewPost = {
  id: string;
  dish: string | null;
  price: number | null;
  image_url: string;
  thumb_url: string | null;
  created_at: string;
};

const POST_EMBED = 'post:posts(id, dish, price, image_url, thumb_url, created_at)';

export async function fetchReviews(placeId: string): Promise<Review[]> {
  const query = (fields: string) =>
    supabase
      .from('reviews')
      .select(fields)
      .eq('place_id', placeId)
      .order('updated_at', { ascending: false })
      .limit(50);
  const base = 'id, place_id, user_id, rating, comment, updated_at, author:profiles(id, username, display_name)';
  let { data, error } = await query(`${base}, post_id, ${POST_EMBED}`);
  // Server chưa chạy 20261215020000_review_post_link.sql → chưa có cột post_id
  if (error && (error.code === '42703' || error.code === 'PGRST200')) {
    ({ data, error } = await query(base));
  }
  if (error) throw error;
  return (data ?? []) as unknown as Review[];
}

/**
 * Điểm quán = trung bình của "điểm trung bình mỗi người", để một người đi nhiều lần không kéo lệch điểm.
 * (Khớp với get_places_in_view / get_places_by_ids trên server.) count = tổng số đánh giá.
 */
export function reviewStats(list: Pick<Review, 'user_id' | 'rating'>[]): { avg: number | null; count: number } {
  if (list.length === 0) return { avg: null, count: 0 };
  const perUser = new Map<string, { sum: number; n: number }>();
  for (const r of list) {
    const u = perUser.get(r.user_id) ?? { sum: 0, n: 0 };
    u.sum += r.rating;
    u.n += 1;
    perUser.set(r.user_id, u);
  }
  let total = 0;
  for (const u of perUser.values()) total += u.sum / u.n;
  return { avg: Math.round((total / perUser.size) * 10) / 10, count: list.length };
}

/** Các lần check-in của tôi ở quán này chưa có đánh giá gắn vào (để chọn gắn khi viết đánh giá) */
export async function fetchMyUnreviewedPosts(placeId: string, ignoreReviewId?: string): Promise<ReviewPost[]> {
  const me = await requireUserId();
  const [posts, linked] = await Promise.all([
    supabase
      .from('posts')
      .select('id, dish, price, image_url, thumb_url, created_at')
      .eq('place_id', placeId)
      .eq('created_by', me)
      .order('created_at', { ascending: false })
      .limit(30),
    supabase.from('reviews').select('id, post_id').eq('place_id', placeId).eq('user_id', me).not('post_id', 'is', null),
  ]);
  if (posts.error) throw posts.error;
  // Chưa chạy SQL (chưa có cột post_id) → không có gì để gắn
  if (linked.error) return [];
  const used = new Set(
    ((linked.data ?? []) as { id: string; post_id: string }[]).filter((r) => r.id !== ignoreReviewId).map((r) => r.post_id)
  );
  return ((posts.data ?? []) as unknown as ReviewPost[]).filter((p) => !used.has(p.id));
}

const NEED_LINK_SQL =
  'Server chưa hỗ trợ gắn đánh giá với món: hãy chạy file SQL 20261215020000_review_post_link.sql trong Supabase.';

/**
 * Viết đánh giá mới (không có reviewId) hoặc sửa 1 đánh giá của tôi (có reviewId).
 * Mỗi người viết được nhiều đánh giá cho 1 quán (tối đa 10).
 * postId: gắn với 1 lần check-in của tôi ở quán này (undefined = giữ nguyên, null = bỏ gắn).
 */
export async function saveReview(
  placeId: string,
  rating: number,
  comment?: string | null,
  reviewId?: string,
  postId?: string | null
) {
  const userId = await requireUserId();
  const cleaned = comment === undefined ? undefined : cleanText(comment ?? '').trim() || null;
  const explain = (error: { code?: string; message?: string }) => {
    // Cột post_id chưa có trên server
    if (error.code === 'PGRST204' || error.code === '42703') return setupError(NEED_LINK_SQL);
    if (error.code === '23505' && error.message?.includes('reviews_post_uidx')) {
      return new Error('Món này đã có đánh giá rồi. Hãy sửa đánh giá cũ hoặc chọn món khác.');
    }
    return error;
  };
  if (reviewId) {
    const patch: Record<string, unknown> = { rating, updated_at: new Date().toISOString() };
    if (cleaned !== undefined) patch.comment = cleaned;
    if (postId !== undefined) patch.post_id = postId;
    const { error } = await supabase.from('reviews').update(patch).eq('id', reviewId).eq('user_id', userId);
    if (error) throw explain(error);
  } else {
    const row: Record<string, unknown> = { place_id: placeId, user_id: userId, rating, comment: cleaned ?? null };
    if (postId) row.post_id = postId;
    const { error } = await supabase.from('reviews').insert(row);
    if (error) {
      // Server chưa bỏ ràng buộc "1 đánh giá / quán"
      if (error.code === '23505' && !error.message?.includes('reviews_post_uidx')) {
        throw setupError(
          'Server chưa cho viết nhiều đánh giá: hãy chạy file SQL 20261214020000_multi_reviews.sql trong Supabase.'
        );
      }
      throw explain(error);
    }
  }
  invalidatePlaceStats(placeId);
}

/** Xoá 1 đánh giá của tôi */
export async function deleteReview(reviewId: string, placeId: string) {
  const userId = await requireUserId();
  const { error } = await supabase.from('reviews').delete().eq('id', reviewId).eq('user_id', userId);
  if (error) throw error;
  invalidatePlaceStats(placeId);
}

/** Xoá mọi đánh giá của tôi ở 1 quán */
export async function deleteMyReview(placeId: string) {
  const userId = await requireUserId();
  const { error } = await supabase.from('reviews').delete().eq('place_id', placeId).eq('user_id', userId);
  if (error) throw error;
  invalidatePlaceStats(placeId);
}

/** Lắng nghe đánh giá của 1 quán thay đổi (thêm/sửa/xoá). Trả về hàm huỷ. */
export function subscribeToReviews(placeId: string, onChange: () => void) {
  const channel = supabase
    .channel(`reviews-${placeId}-${Math.random().toString(36).slice(2)}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'reviews', filter: `place_id=eq.${placeId}` },
      onChange
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'reviews', filter: `place_id=eq.${placeId}` },
      onChange
    )
    // DELETE không lọc theo cột được → tải lại khi có bất kỳ đánh giá nào bị xoá (RLS đã lọc)
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'reviews' }, onChange)
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}
