import { requireUserId, type Profile } from '../lib/auth';
import { askPushAtGoodMoment } from '../lib/push';
import { setupError } from '../lib/setupError';
import { supabase } from '../lib/supabase';

export type Relation = 'none' | 'friends' | 'outgoing' | 'incoming';

export type FriendEntry = {
  friendshipId: string;
  relation: Exclude<Relation, 'none'>;
  user: Profile;
};

const PROFILE_FIELDS = 'id, username, display_name, avatar_url';

export type { Profile };

/** Tất cả quan hệ của tôi: bạn bè, lời mời đã gửi, lời mời nhận được */
export async function fetchFriendships(): Promise<FriendEntry[]> {
  const me = await requireUserId();
  const { data, error } = await supabase
    .from('friendships')
    .select(
      `id, status, requester_id, addressee_id,
       requester:profiles!friendships_requester_id_fkey(${PROFILE_FIELDS}),
       addressee:profiles!friendships_addressee_id_fkey(${PROFILE_FIELDS})`
    )
    .order('created_at', { ascending: false });
  if (error) throw error;

  return (data ?? []).map((row: any) => {
    const iAmRequester = row.requester_id === me;
    return {
      friendshipId: row.id,
      relation: row.status === 'accepted' ? 'friends' : iAmRequester ? 'outgoing' : 'incoming',
      user: (iAmRequester ? row.addressee : row.requester) as Profile,
    };
  });
}

/** Tìm người dùng theo username hoặc tên hiển thị (trừ chính mình, người ẩn khỏi tìm kiếm, người đã chặn) */
export async function searchUsers(query: string): Promise<Profile[]> {
  const me = await requireUserId();
  const q = query.trim().replace(/^@/, '').replace(/[%_,()"\\]/g, '');
  if (q.length < 2) return [];
  const rpc = await supabase.rpc('search_users', { q });
  if (!rpc.error) return (rpc.data ?? []) as Profile[];
  if (rpc.error.code !== 'PGRST202') throw rpc.error;

  // Server chưa chạy migration quyền riêng tư → tìm trực tiếp như cũ
  const { data, error } = await supabase
    .from('profiles')
    .select(PROFILE_FIELDS)
    // Bọc giá trị trong "…" để username có dấu chấm (an.nguyen) không làm hỏng bộ lọc
    .or(`username.ilike."${q}%",display_name.ilike."%${q}%"`)
    .neq('id', me)
    .limit(20);
  if (error) throw error;
  return (data ?? []) as Profile[];
}

export async function sendFriendRequest(userId: string) {
  const me = await requireUserId();
  const { error } = await supabase
    .from('friendships')
    .insert({ requester_id: me, addressee_id: userId, status: 'pending' });
  if (error?.code === '23505') throw new Error('Hai bạn đã có lời mời hoặc đã là bạn bè.');
  if (error) throw error;
  // Vừa mời kết bạn → lúc hợp lý nhất để xin quyền báo khi họ đồng ý
  askPushAtGoodMoment();
}

export async function acceptFriendRequest(friendshipId: string) {
  const { data, error } = await supabase
    .from('friendships')
    .update({ status: 'accepted' })
    .eq('id', friendshipId)
    .select('id');
  if (error) throw error;
  // Không dòng nào được cập nhật = người kia đã huỷ lời mời
  if (!data || data.length === 0) throw new Error('Lời mời không còn');
  askPushAtGoodMoment();
}

/** Từ chối lời mời / huỷ lời mời đã gửi / huỷ kết bạn */
export async function removeFriendship(friendshipId: string) {
  const { error } = await supabase.from('friendships').delete().eq('id', friendshipId);
  if (error) throw error;
}

export async function countIncomingRequests() {
  const me = await requireUserId();
  const { count, error } = await supabase
    .from('friendships')
    .select('id', { count: 'exact', head: true })
    .eq('addressee_id', me)
    .eq('status', 'pending');
  if (error) throw error;
  return count ?? 0;
}

/** Tìm người theo mã kết bạn (quét QR) */
export async function findUserByCode(code: string): Promise<Profile | null> {
  const { data, error } = await supabase.rpc('find_user_by_code', { code });
  if (error) {
    if (error.code === 'PGRST202') {
      throw setupError('Server chưa bật mã QR: hãy chạy file SQL 20261112000000_profile_privacy.sql trong Supabase.');
    }
    throw error;
  }
  return ((data ?? []) as Profile[])[0] ?? null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Quan hệ giữa tôi và 1 người */
export async function fetchRelation(userId: string): Promise<{ relation: Relation; friendshipId: string | null }> {
  const me = await requireUserId();
  // userId thường lấy từ tham số đường dẫn → kiểm tra trước khi ghép vào bộ lọc .or()
  if (!UUID_RE.test(userId)) return { relation: 'none', friendshipId: null };
  const { data, error } = await supabase
    .from('friendships')
    .select('id, status, requester_id')
    .or(
      `and(requester_id.eq.${me},addressee_id.eq.${userId}),and(requester_id.eq.${userId},addressee_id.eq.${me})`
    )
    .maybeSingle();
  if (error) throw error;
  if (!data) return { relation: 'none', friendshipId: null };
  const relation: Relation =
    data.status === 'accepted' ? 'friends' : data.requester_id === me ? 'outgoing' : 'incoming';
  return { relation, friendshipId: data.id };
}

/** Danh sách bạn bè (đã chấp nhận) */
export async function fetchFriends(): Promise<Profile[]> {
  return (await fetchFriendships()).filter((e) => e.relation === 'friends').map((e) => e.user);
}

// ---------- Chặn ----------

export async function blockUser(userId: string) {
  const { error } = await supabase.rpc('block_user', { target: userId });
  if (error) {
    if (error.code === 'PGRST202') {
      throw setupError('Server chưa bật tính năng chặn: hãy chạy file SQL 20261112000000_profile_privacy.sql.');
    }
    throw error;
  }
}

export async function unblockUser(userId: string) {
  const me = await requireUserId();
  const { error } = await supabase.from('blocks').delete().eq('blocker_id', me).eq('blocked_id', userId);
  if (error) throw error;
}

export async function fetchBlockedUsers(): Promise<Profile[]> {
  const { data, error } = await supabase.rpc('get_blocked_users');
  if (error) throw error;
  return (data ?? []) as Profile[];
}

/** Tôi và người này có chặn nhau không (theo bất kỳ chiều nào) */
export async function isBlockedBetween(userId: string) {
  const rpc = await supabase.rpc('is_blocked_with', { other: userId });
  if (!rpc.error) return !!rpc.data;
  if (rpc.error.code !== 'PGRST202') return false;
  // Server chưa có is_blocked_with → hàm cũ
  const me = await requireUserId();
  const { data, error } = await supabase.rpc('is_blocked_between', { a: me, b: userId });
  if (error) return false; // chưa chạy migration → coi như không chặn
  return !!data;
}

/** Chính tôi đã chặn người này (để hiện nút Bỏ chặn). RLS chỉ cho thấy dòng chặn của mình. */
export async function isBlockedByMe(userId: string) {
  const me = await requireUserId();
  const { data, error } = await supabase
    .from('blocks')
    .select('blocked_id')
    .eq('blocker_id', me)
    .eq('blocked_id', userId)
    .maybeSingle();
  if (error) return false;
  return !!data;
}

// ---------- Gợi ý bạn bè, bạn chung, hợp gu, nhắc đăng món ----------

type PgError = { code?: string; message?: string } | null | undefined;

// Server chưa chạy 20261218000200_social_features.sql: thiếu hàm / bảng / cột → ẩn tính năng, không báo lỗi
const MISSING_CODES = new Set(['PGRST202', 'PGRST205', '42P01', '42703', 'PGRST204', '42883']);
const warned = new Set<string>();

function isMissing(error: PgError, feature: string) {
  if (!error?.code || !MISSING_CODES.has(error.code)) return false;
  if (!warned.has(feature)) {
    warned.add(feature);
    console.warn(`Server chưa có ${feature} (chạy 20261218000200_social_features.sql)`);
  }
  return true;
}

export type SuggestedFriend = Profile & { mutual_count: number };

/** Bạn của bạn bè mà tôi chưa có quan hệ nào. Server chưa hỗ trợ → []. */
export async function suggestFriends(lim = 20): Promise<SuggestedFriend[]> {
  const { data, error } = await supabase.rpc('suggest_friends', { lim });
  if (error) {
    if (isMissing(error, 'suggest_friends')) return [];
    throw error;
  }
  return ((data ?? []) as SuggestedFriend[]).map((u) => ({ ...u, mutual_count: Number(u.mutual_count) || 0 }));
}

/** Bạn chung giữa tôi và 1 người. Server chưa hỗ trợ → []. */
export async function mutualFriends(userId: string): Promise<Profile[]> {
  if (!UUID_RE.test(userId)) return [];
  const { data, error } = await supabase.rpc('mutual_friends', { other: userId });
  if (error) {
    if (isMissing(error, 'mutual_friends')) return [];
    throw error;
  }
  return (data ?? []) as Profile[];
}

export type TasteMatch = { score: number | null; sharedPlaces: number };

/** Độ hợp gu ăn uống (0–100) + số quán cùng đi. null = server chưa hỗ trợ. score null = chưa đủ dữ liệu. */
export async function tasteMatch(userId: string): Promise<TasteMatch | null> {
  if (!UUID_RE.test(userId)) return null;
  const { data, error } = await supabase.rpc('taste_match', { other: userId });
  if (error) {
    if (isMissing(error, 'taste_match')) return null;
    throw error;
  }
  const d = (data ?? {}) as { score?: unknown; shared_places?: unknown };
  const score = typeof d.score === 'number' && Number.isFinite(d.score) ? Math.round(d.score) : null;
  return { score, sharedPlaces: Number(d.shared_places) || 0 };
}

export type NudgeResult = 'sent' | 'limit' | 'not_friends' | 'unavailable';

/** Server có nudge_friend không: null = chưa biết (chưa thử / lần thử trước lỗi mạng) */
let nudgeOn: boolean | null = null;
let nudgeProbe: Promise<boolean> | null = null;

/** Kết quả đã biết (không gọi server): true = có, false = chưa có, null = chưa biết → gọi probeNudge() */
export function nudgeAvailable(): boolean | null {
  return nudgeOn;
}

/**
 * Hỏi server có nhắc đăng món chưa (trước khi hiện nút), nhớ kết quả.
 * Gọi nudge_friend với target null: server mới báo 'not_friends' trước khi ghi gì; chưa có hàm → PGRST202.
 * Lỗi mạng → false lần này, lần sau hỏi lại.
 */
export function probeNudge(): Promise<boolean> {
  if (nudgeOn !== null) return Promise.resolve(nudgeOn);
  if (!nudgeProbe) {
    nudgeProbe = (async () => {
      try {
        const { error } = await supabase.rpc('nudge_friend', { target: null });
        if (!error || error.message?.includes('not_friends')) nudgeOn = true;
        else if (isMissing(error, 'nudge_friend')) nudgeOn = false;
      } catch {
        // mất mạng: chưa biết
      }
      nudgeProbe = null;
      return nudgeOn === true;
    })();
  }
  return nudgeProbe;
}

/** Nhắc bạn đăng món hôm nay (mỗi người 1 lần / 24 giờ). Lỗi mạng thì ném lỗi. */
export async function nudgeFriend(userId: string): Promise<NudgeResult> {
  const { error } = await supabase.rpc('nudge_friend', { target: userId });
  if (!error) {
    nudgeOn = true;
    return 'sent';
  }
  if (error.message?.includes('nudge_limit')) return 'limit';
  if (error.message?.includes('not_friends')) return 'not_friends';
  if (isMissing(error, 'nudge_friend')) {
    nudgeOn = false;
    return 'unavailable';
  }
  throw error;
}

export type FriendActivity = { friendId: string; lastPostAt: string | null; lastThumbUrl: string | null };

/** Lần đăng gần nhất của từng bạn bè. null = server chưa hỗ trợ (giữ thứ tự cũ). */
export async function fetchFriendsActivity(): Promise<FriendActivity[] | null> {
  const { data, error } = await supabase.rpc('friends_activity');
  if (error) {
    if (isMissing(error, 'friends_activity')) return null;
    throw error;
  }
  return ((data ?? []) as { friend_id: string; last_post_at: string | null; last_thumb_url: string | null }[]).map(
    (r) => ({ friendId: r.friend_id, lastPostAt: r.last_post_at, lastThumbUrl: r.last_thumb_url })
  );
}

export type FriendReview = {
  id: string;
  rating: number;
  comment: string | null;
  updated_at: string;
  post_id?: string | null;
  place: { id: string; name: string; lat: number; lng: number } | null;
};

/** Số đánh giá tải mặc định trên trang hồ sơ (tải đủ số này → có thể còn nữa) */
export const REVIEWS_LIMIT = 50;

/** Đánh giá của 1 người mà tôi được xem (RLS: bạn bè đang chia sẻ hoạt động) */
export async function fetchReviewsOf(userId: string, limit = REVIEWS_LIMIT): Promise<FriendReview[]> {
  if (!UUID_RE.test(userId)) return [];
  const query = (fields: string) =>
    supabase
      .from('reviews')
      .select(fields)
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(limit);
  let { data, error } = await query('id, rating, comment, updated_at, post_id, place:places(id, name, lat, lng)');
  // Chưa chạy 20261215020000_review_post_link.sql → chưa có cột post_id
  if (error?.code === '42703') {
    ({ data, error } = await query('id, rating, comment, updated_at, place:places(id, name, lat, lng)'));
  }
  if (error) throw error;
  return (data ?? []) as unknown as FriendReview[];
}

/** Lỗi khi gửi lời mời kết bạn → câu báo ngắn (chỉ tiêu đề). null = không phải lỗi đã biết. */
export function friendRequestErrorTitle(e: unknown): string | null {
  const err = e as { hint?: string } | null;
  if (err?.hint === 'qr_only') return 'Người này chỉ nhận kết bạn qua mã QR';
  return null;
}

/** Lắng nghe lời mời kết bạn MỚI gửi tới tôi (để hiện thông báo). Trả về hàm huỷ. */
export function subscribeToIncomingRequests(userId: string, onRequest: (requesterId: string) => void) {
  const channel = supabase
    .channel(`friend-requests-${userId}-${Math.random().toString(36).slice(2)}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'friendships', filter: `addressee_id=eq.${userId}` },
      (payload) => {
        const row = payload.new as { requester_id?: string; status?: string };
        if (row.requester_id && row.status === 'pending') onRequest(row.requester_id);
      }
    )
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Lắng nghe lời mời mới / lời mời được chấp nhận liên quan tới tôi. Trả về hàm huỷ.
 * Sự kiện xoá (từ chối, huỷ, huỷ kết bạn, chặn) KHÔNG tới được: Realtime không lọc được DELETE theo cột
 * → màn hình phải tự tải lại khi được mở lại / sau thao tác.
 */
export function subscribeToFriendships(userId: string, onChange: () => void) {
  const channel = supabase
    .channel(`friendships-${userId}-${Math.random().toString(36).slice(2)}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'friendships', filter: `addressee_id=eq.${userId}` },
      onChange
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'friendships', filter: `addressee_id=eq.${userId}` },
      onChange
    )
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'friendships', filter: `requester_id=eq.${userId}` },
      onChange
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'friendships', filter: `requester_id=eq.${userId}` },
      onChange
    )
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}
