import type { ComponentProps } from 'react';
import type Ionicons from '@expo/vector-icons/Ionicons';

import { formatMoney } from '../lib/money';
import { requireUserId } from '../lib/auth';
import { openActivity } from '../lib/push';
import { setupError } from '../lib/setupError';
import { supabase } from '../lib/supabase';

export type NotificationType =
  | 'friend_request'
  | 'friend_accepted'
  | 'reaction'
  | 'group_added'
  | 'mention'
  | 'mention_all'
  | 'bill_item'
  | 'comment'
  | 'group_join_request'
  | 'nudge';

export type AppNotification = {
  id: string;
  type: NotificationType;
  actor: { id: string; username: string; display_name: string; avatar_url: string | null } | null;
  post_id: string | null;
  conversation_id: string | null;
  message_id: string | null;
  data: Record<string, any>;
  read_at: string | null;
  created_at: string;
};

const NEEDS_SQL =
  'Server chưa bật thông báo: hãy chạy file SQL 20261113000000_notifications_mentions.sql trong Supabase.';

const FIELDS =
  'id, type, post_id, conversation_id, message_id, data, read_at, created_at, ' +
  'actor:profiles!notifications_actor_id_fkey(id, username, display_name, avatar_url)';

export const NOTIFICATIONS_PAGE = 50;

/** Một trang thông báo, mới nhất trước. `before` = created_at của mục cuối trang trước. */
export async function fetchNotifications(limit = NOTIFICATIONS_PAGE, before?: string): Promise<AppNotification[]> {
  const me = await requireUserId();
  let query = supabase.from('notifications').select(FIELDS).eq('user_id', me);
  if (before) query = query.lt('created_at', before);
  const { data, error } = await query.order('created_at', { ascending: false }).limit(limit);
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01' || error.code === 'PGRST200') throw setupError(NEEDS_SQL);
    throw error;
  }
  return (data ?? []) as unknown as AppNotification[];
}

/** Số thông báo chưa đọc. Lỗi (mất mạng, chưa chạy SQL) → ném lỗi để nơi gọi giữ số cũ thay vì về 0 */
export async function countUnreadNotifications() {
  const me = await requireUserId();
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', me)
    .is('read_at', null);
  if (error) throw error;
  return count ?? 0;
}

/** Đánh dấu đã đọc: không truyền ids → tất cả */
export async function markNotificationsRead(ids?: string[]) {
  const { error } = await supabase.rpc('mark_notifications_read', { ids: ids ?? null });
  if (error) console.warn('Không đánh dấu đã đọc được:', error.message);
}

/**
 * Đánh dấu đã đọc MỌI thông báo chưa đọc trên server (không chỉ các mục đang tải),
 * trừ lời mời kết bạn đang chờ. `upTo` = chỉ những thông báo tạo trước / đúng lúc này.
 */
export async function markAllNotificationsRead(upTo?: string) {
  let me: string;
  try {
    me = await requireUserId();
  } catch {
    return; // vừa đăng xuất
  }
  const PAGE = 500;
  // Lặp theo trang (PostgREST giới hạn số dòng mỗi lần), tối đa vài lượt cho chắc
  for (let round = 0; round < 10; round++) {
    let query = supabase
      .from('notifications')
      .select('id')
      .eq('user_id', me)
      .is('read_at', null)
      .neq('type', 'friend_request');
    if (upTo) query = query.lte('created_at', upTo);
    const { data, error } = await query.limit(PAGE);
    if (error) {
      console.warn('Không đánh dấu đã đọc được:', error.message);
      return;
    }
    const ids = (data ?? []).map((r: { id: string }) => r.id);
    if (ids.length === 0) return;
    const rpc = await supabase.rpc('mark_notifications_read', { ids });
    if (rpc.error) {
      console.warn('Không đánh dấu đã đọc được:', rpc.error.message);
      return;
    }
    if (ids.length < PAGE) return;
  }
}

export async function deleteNotification(id: string) {
  await deleteNotifications([id]);
}

const DELETE_CHUNK = 100;

/**
 * Xoá thông báo của tôi. Trả về số dòng đã xoá: 0 khi server chưa cho xoá
 * (chưa chạy 20261218000200_social_features.sql: RLS lặng lẽ bỏ qua) hoặc thông báo đã mất từ trước.
 */
export async function deleteNotifications(ids: string[]): Promise<number> {
  let total = 0;
  // Chia nhỏ để đường dẫn yêu cầu không quá dài; chỉ xoá đúng các mục đã truyền (không xoá hàng loạt theo điều kiện)
  for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
    const { error, count } = await supabase
      .from('notifications')
      .delete({ count: 'exact' })
      .in('id', ids.slice(i, i + DELETE_CHUNK));
    if (error) throw error;
    total += count ?? 0;
  }
  return total;
}

type NotificationHandlers = { onInsert?: (notificationId: string) => void; onChange?: () => void };

// Một kênh realtime cho mỗi tài khoản, dùng chung cho thanh tab, chuông, banner và màn Thông báo
const channels = new Map<string, { handlers: Set<NotificationHandlers>; stop: () => void }>();

function openChannel(userId: string, handlers: Set<NotificationHandlers>) {
  const channel = supabase
    .channel(`notifications-${userId}-${Math.random().toString(36).slice(2)}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      (payload) => {
        const id = (payload.new as { id?: string }).id;
        handlers.forEach((h) => {
          if (id) h.onInsert?.(id);
          h.onChange?.();
        });
      }
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      () => handlers.forEach((h) => h.onChange?.())
    )
    // Không nghe DELETE: Realtime không lọc được sự kiện xoá (cả theo cột lẫn RLS) nên mọi máy
    // sẽ nhận việc xoá của mọi người. Xoá thì đếm lại khi quay lại app / sau thao tác của chính mình.
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Lắng nghe thông báo của tôi (thêm mới / đánh dấu đã đọc).
 * onInsert: thông báo mới (id) · onChange: có thay đổi (để cập nhật số chưa đọc)
 */
export function subscribeToNotifications(userId: string, handlers: NotificationHandlers) {
  let entry = channels.get(userId);
  if (!entry) {
    const set = new Set<NotificationHandlers>();
    entry = { handlers: set, stop: openChannel(userId, set) };
    channels.set(userId, entry);
  }
  // Bọc lại để cùng 1 object handlers đăng ký 2 lần vẫn huỷ được riêng từng lần
  const own: NotificationHandlers = { onInsert: handlers.onInsert, onChange: handlers.onChange };
  entry.handlers.add(own);
  return () => {
    const current = channels.get(userId);
    if (!current) return;
    current.handlers.delete(own);
    if (current.handlers.size === 0) {
      current.stop();
      channels.delete(userId);
    }
  };
}

export async function fetchNotificationById(id: string): Promise<AppNotification | null> {
  const { data, error } = await supabase.from('notifications').select(FIELDS).eq('id', id).maybeSingle();
  if (error) return null;
  return data as unknown as AppNotification | null;
}

type IconName = ComponentProps<typeof Ionicons>['name'];

/** Nội dung hiển thị của 1 thông báo */
export function describeNotification(n: AppNotification): { text: string; icon: IconName; tint: 'accent' | 'caramel' | 'danger' } {
  const who = n.actor?.display_name ?? 'Ai đó';
  const preview = typeof n.data?.preview === 'string' && n.data.preview ? `: “${n.data.preview}”` : '';
  switch (n.type) {
    case 'friend_request':
      return { text: `${who} muốn kết bạn với bạn`, icon: 'person-add', tint: 'caramel' };
    case 'friend_accepted':
      return { text: `${who} đã chấp nhận lời mời kết bạn`, icon: 'people', tint: 'accent' };
    case 'reaction':
      return { text: `${who} đã thả ${n.data?.emoji ?? '❤️'} vào ảnh của bạn`, icon: 'heart', tint: 'danger' };
    case 'group_added':
      return {
        text: `${who} đã thêm bạn vào nhóm${n.data?.name ? ` “${n.data.name}”` : ''}`,
        icon: 'people-circle',
        tint: 'accent',
      };
    case 'group_join_request':
      return {
        text: `${who} xin vào nhóm${n.data?.name ? ` “${n.data.name}”` : ''}`,
        icon: 'person-add',
        tint: 'caramel',
      };
    case 'mention':
      return { text: `${who} đã nhắc đến bạn${preview}`, icon: 'at', tint: 'accent' };
    case 'mention_all':
      return { text: `${who} đã nhắc mọi người trong nhóm${preview}`, icon: 'megaphone', tint: 'caramel' };
    case 'comment':
      return { text: `${who} đã bình luận ảnh của bạn${preview}`, icon: 'chatbubble', tint: 'accent' };
    case 'bill_item': {
      const amount = Number(n.data?.amount);
      return {
        text: `${who} ghi bạn vào bảng tính tiền${Number.isFinite(amount) ? `: ${formatMoney(amount)}` : ''}`,
        icon: 'receipt',
        tint: 'caramel',
      };
    }
    case 'nudge':
      return { text: `${who} nhắc bạn đăng món hôm nay`, icon: 'hand-left', tint: 'caramel' };
    default:
      // Server đã có loại thông báo mới mà bản app này chưa biết
      return { text: `${who} có hoạt động mới`, icon: 'notifications', tint: 'accent' };
  }
}

// ---------- Gộp thông báo (danh sách) ----------

/** Nhiều thông báo liền nhau cùng loại trên cùng 1 ảnh (cảm xúc / bình luận) gộp thành 1 dòng */
export type NotificationGroup = {
  /** id của thông báo mới nhất trong nhóm */
  key: string;
  /** Thông báo mới nhất (dùng để mở, hiện icon) */
  lead: AppNotification;
  items: AppNotification[];
  ids: string[];
  /** Người khác nhau trong nhóm, mới nhất trước */
  actors: NonNullable<AppNotification['actor']>[];
  unread: boolean;
  created_at: string;
};

const GROUPABLE = new Set<NotificationType>(['reaction', 'comment']);

/** Danh sách đã xếp mới nhất trước → các nhóm, giữ nguyên thứ tự */
export function groupNotifications(list: AppNotification[]): NotificationGroup[] {
  const groups: NotificationGroup[] = [];
  for (const n of list) {
    const prev = groups[groups.length - 1];
    const joinable =
      !!prev &&
      GROUPABLE.has(n.type) &&
      prev.lead.type === n.type &&
      !!n.post_id &&
      prev.lead.post_id === n.post_id;
    if (joinable) {
      prev.items.push(n);
      prev.ids.push(n.id);
      if (n.actor && !prev.actors.some((a) => a.id === n.actor!.id)) prev.actors.push(n.actor);
      if (!n.read_at) prev.unread = true;
      continue;
    }
    groups.push({
      key: n.id,
      lead: n,
      items: [n],
      ids: [n.id],
      actors: n.actor ? [n.actor] : [],
      unread: !n.read_at,
      created_at: n.created_at,
    });
  }
  return groups;
}

/** Nội dung hiển thị của 1 nhóm: 1 người → như thông báo đơn; nhiều người → "Lan và 3 người khác …" */
export function describeGroup(g: NotificationGroup): ReturnType<typeof describeNotification> {
  const single = describeNotification(g.lead);
  if (g.actors.length < 2) return single;
  const first = g.actors[0].display_name;
  const who = g.actors.length === 2 ? `${first} và ${g.actors[1].display_name}` : `${first} và ${g.actors.length - 1} người khác`;
  if (g.lead.type === 'reaction') return { ...single, text: `${who} đã thả cảm xúc vào ảnh của bạn` };
  if (g.lead.type === 'comment') return { ...single, text: `${who} đã bình luận ảnh của bạn` };
  return single;
}

/** Mở màn tương ứng với thông báo (cùng bảng chuyển màn với push) */
export function openNotification(n: AppNotification) {
  openActivity({ type: n.type, post_id: n.post_id, conversation_id: n.conversation_id, actor_id: n.actor?.id ?? null });
}
