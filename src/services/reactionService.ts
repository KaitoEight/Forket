import { requireUserId } from '../lib/auth';
import { supabase } from '../lib/supabase';

export const QUICK_EMOJIS = ['❤️', '🔥', '😋', '😂', '😍'] as const;

export type Reaction = {
  /** id dòng cảm xúc (để nhận biết khi bị gỡ qua realtime) */
  id?: string;
  emoji: string;
  user_id: string;
  user: { display_name: string; username: string; avatar_url?: string | null } | null;
};

/**
 * Bấm emoji: chưa thả → thả; đã thả rồi → bỏ.
 * Trả về id dòng cảm xúc vừa thả (để nhận ra khi nó bị gỡ qua realtime); bỏ thả / không rõ id → null.
 */
export async function toggleReaction(postId: string, emoji: string, alreadyReacted: boolean): Promise<string | null> {
  const me = await requireUserId();
  if (alreadyReacted) {
    const { error } = await supabase
      .from('reactions')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', me)
      .eq('emoji', emoji);
    if (error) throw error;
    return null;
  }
  const { data, error } = await supabase
    .from('reactions')
    .insert({ post_id: postId, user_id: me, emoji })
    .select('id')
    .maybeSingle();
  if (error) {
    // Đã thả rồi (bấm 2 lần quá nhanh) → coi như thành công
    if (error.code === '23505') return null;
    throw error;
  }
  return (data as { id?: string } | null)?.id ?? null;
}

/** Gom cảm xúc: [{ emoji, count, mine }] theo số lượng giảm dần */
export function summarizeReactions(reactions: Reaction[], meId: string | undefined) {
  const map = new Map<string, { emoji: string; count: number; mine: boolean }>();
  for (const r of reactions) {
    const e = map.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false };
    e.count++;
    if (r.user_id === meId) e.mine = true;
    map.set(r.emoji, e);
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

export type ReactionChange =
  | { type: 'added'; postId: string; userId: string | null }
  /** Realtime DELETE (bảng có RLS) chỉ gửi khoá chính → chỉ biết id của dòng cảm xúc */
  | { type: 'removed'; reactionId: string };

/**
 * Lắng nghe cảm xúc được thả / gỡ (để chủ ảnh thấy ngay). Trả về hàm huỷ.
 * Sự kiện gỡ chỉ mang id dòng cảm xúc và đến cho cả những ảnh mình không xem
 * → `isKnown` (id mình đang giữ) lọc bỏ id lạ trước khi báo.
 */
export function subscribeToReactions(
  onChange: (change: ReactionChange) => void,
  opts?: { isKnown?: (reactionId: string) => boolean }
) {
  const channel = supabase
    .channel(`reactions-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'reactions' }, (payload) => {
      const row = payload.new as { post_id?: string; user_id?: string };
      if (row.post_id) onChange({ type: 'added', postId: row.post_id, userId: row.user_id ?? null });
    })
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'reactions' }, (payload) => {
      const id = (payload.old as { id?: string }).id;
      if (!id || (opts?.isKnown && !opts.isKnown(id))) return;
      onChange({ type: 'removed', reactionId: id });
    })
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}
