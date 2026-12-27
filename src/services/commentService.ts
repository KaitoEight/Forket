import { requireUserId } from '../lib/auth';
import { cleanText } from '../lib/profanity';
import { supabase } from '../lib/supabase';

/** Bình luận dưới 1 ảnh check-in */
export type PostComment = {
  id: string;
  post_id: string;
  user_id: string;
  body: string;
  created_at: string;
  author: { id: string; username: string; display_name: string; avatar_url: string | null } | null;
};

/** Độ dài tối đa 1 bình luận (khớp ràng buộc trên server) */
export const COMMENT_MAX = 500;
/** Số ảnh tối đa mỗi lần gọi hàm đếm bình luận (khớp giới hạn của comment_counts trên server) */
const COUNT_CHUNK = 200;
/** Server chưa có hàm đếm: id ảnh nằm trên đường dẫn → mỗi lần ít ảnh hơn để đường dẫn không quá dài */
const FALLBACK_CHUNK = 100;

function chunked(ids: string[], size: number) {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

const FIELDS = 'id, post_id, user_id, body, created_at, author:profiles(id, username, display_name, avatar_url)';

// Server chưa có bảng / hàm bình luận → ẩn tính năng (không báo lỗi)
const MISSING_TABLE = new Set(['PGRST205', '42P01']);
let unavailable = false;
let warned = false;

function markUnavailable(e: { code?: string; message?: string }) {
  unavailable = true;
  if (!warned) {
    warned = true;
    console.warn('Server chưa bật bình luận:', e.message ?? e.code);
  }
}

/** Lỗi do server chưa có bảng bình luận (nơi gọi ẩn tính năng, không báo lỗi) */
export function isCommentsUnavailable(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code;
  return !!code && MISSING_TABLE.has(code);
}

/** false khi server chưa có bảng bình luận (đã thử gọi ít nhất 1 lần) */
export function commentsAvailable() {
  return !unavailable;
}

function check(error: { code?: string; message?: string } | null) {
  if (!error) return;
  if (isCommentsUnavailable(error)) markUnavailable(error);
  throw error;
}

/** Bình luận của 1 ảnh, cũ trước mới sau */
export async function fetchComments(postId: string): Promise<PostComment[]> {
  const { data, error } = await supabase
    .from('post_comments')
    .select(FIELDS)
    .eq('post_id', postId)
    .order('created_at', { ascending: true })
    .limit(300);
  check(error);
  return (data ?? []) as unknown as PostComment[];
}

/** Gửi bình luận (lọc từ thô tục). Trả về bình luận đã lưu kèm người viết. */
export async function addComment(postId: string, body: string): Promise<PostComment> {
  const me = await requireUserId();
  const text = cleanText(body).trim();
  if (text.length < 1) throw new Error('Bình luận trống.');
  if (text.length > COMMENT_MAX) throw new Error(`Bình luận tối đa ${COMMENT_MAX} ký tự.`);
  const { data, error } = await supabase
    .from('post_comments')
    .insert({ post_id: postId, user_id: me, body: text })
    .select(FIELDS)
    .single();
  check(error);
  return data as unknown as PostComment;
}

/** Xoá bình luận (của mình, hoặc bất kỳ bình luận nào dưới ảnh của mình) */
export async function deleteComment(id: string) {
  const { data, error } = await supabase.from('post_comments').delete().eq('id', id).select('id');
  check(error);
  // RLS không cho xoá → không báo lỗi mà chỉ xoá 0 dòng
  if (!data?.length) throw new Error('Không xoá được bình luận này.');
}

/**
 * Số bình luận của nhiều ảnh trong 1 lần gọi: { [postId]: số }. Ảnh không có bình luận → không có trong kết quả.
 * null = server chưa có bảng bình luận (ẩn tính năng).
 */
export async function fetchCommentCounts(postIds: string[]): Promise<Record<string, number> | null> {
  const ids = [...new Set(postIds)].filter(Boolean);
  if (unavailable) return null;
  if (ids.length === 0) return {};

  // Hàm đếm trên server chỉ nhận tối đa COUNT_CHUNK ảnh mỗi lần → chia nhỏ rồi gộp kết quả
  const rpcs = await Promise.all(
    chunked(ids, COUNT_CHUNK).map((chunk) => supabase.rpc('comment_counts', { post_ids: chunk }))
  );
  const rpcError = rpcs.find((r) => r.error)?.error ?? null;
  if (!rpcError) {
    const out: Record<string, number> = {};
    for (const rpc of rpcs) {
      for (const row of (rpc.data ?? []) as { post_id: string; n: number | string }[]) {
        const n = Number(row.n);
        if (row.post_id && n > 0) out[row.post_id] = n;
      }
    }
    return out;
  }
  if (rpcError.code !== 'PGRST202') throw rpcError;

  // Server chưa có hàm đếm → đếm từ chính bảng bình luận (RLS đã lọc theo ảnh mình xem được)
  const results = await Promise.all(
    chunked(ids, FALLBACK_CHUNK).map((chunk) =>
      supabase.from('post_comments').select('post_id').in('post_id', chunk).limit(1000)
    )
  );
  const out: Record<string, number> = {};
  for (const { data, error } of results) {
    if (error) {
      if (isCommentsUnavailable(error)) {
        markUnavailable(error);
        return null;
      }
      throw error;
    }
    for (const row of (data ?? []) as { post_id: string }[]) out[row.post_id] = (out[row.post_id] ?? 0) + 1;
  }
  return out;
}

async function fetchCommentById(id: string): Promise<PostComment | null> {
  const { data, error } = await supabase.from('post_comments').select(FIELDS).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as unknown as PostComment | null) ?? null;
}

/**
 * Lắng nghe bình luận mới / bị xoá của 1 ảnh (Supabase Realtime). Trả về hàm huỷ.
 * Sự kiện xoá (bảng có RLS) chỉ mang id của bình luận và đến cho mọi ảnh: chỉ áp dụng id mình đang giữ.
 */
export function subscribeToComments(
  postId: string,
  handlers: { onInsert?: (comment: PostComment) => void; onDelete?: (commentId: string) => void }
) {
  const channel = supabase
    .channel(`comments-${postId}-${Math.random().toString(36).slice(2)}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'post_comments', filter: `post_id=eq.${postId}` },
      (payload) => {
        const id = (payload.new as { id?: string }).id;
        if (!id || !handlers.onInsert) return;
        // Payload realtime không có tên / ảnh đại diện người viết → tải lại đầy đủ
        fetchCommentById(id)
          .then((c) => c && handlers.onInsert?.(c))
          .catch((e) => console.warn('Không tải được bình luận mới:', e?.message ?? e));
      }
    )
    // Sự kiện xoá không lọc theo ảnh được (bản ghi cũ chỉ có khoá chính) → nơi nhận bỏ qua id lạ
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'post_comments' }, (payload) => {
      const id = (payload.old as { id?: string }).id;
      if (id) handlers.onDelete?.(id);
    })
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}
