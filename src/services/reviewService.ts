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
  author: { id: string; username: string; display_name: string } | null;
};

export async function fetchReviews(placeId: string): Promise<Review[]> {
  const { data, error } = await supabase
    .from('reviews')
    .select(
      'id, place_id, user_id, rating, comment, updated_at, author:profiles(id, username, display_name)'
    )
    .eq('place_id', placeId)
    .order('updated_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as unknown as Review[];
}

/**
 * Viết đánh giá mới (không có reviewId) hoặc sửa 1 đánh giá của tôi (có reviewId).
 * Mỗi người viết được nhiều đánh giá cho 1 quán (tối đa 10).
 */
export async function saveReview(placeId: string, rating: number, comment?: string | null, reviewId?: string) {
  const userId = await requireUserId();
  const cleaned = comment === undefined ? undefined : cleanText(comment ?? '').trim() || null;
  if (reviewId) {
    const patch: Record<string, unknown> = { rating, updated_at: new Date().toISOString() };
    if (cleaned !== undefined) patch.comment = cleaned;
    const { error } = await supabase.from('reviews').update(patch).eq('id', reviewId).eq('user_id', userId);
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from('reviews')
      .insert({ place_id: placeId, user_id: userId, rating, comment: cleaned ?? null });
    if (error) {
      // Server chưa bỏ ràng buộc "1 đánh giá / quán"
      if (error.code === '23505') {
        throw setupError(
          'Server chưa cho viết nhiều đánh giá: hãy chạy file SQL 20261214020000_multi_reviews.sql trong Supabase.'
        );
      }
      throw error;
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
