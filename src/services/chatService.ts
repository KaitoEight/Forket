import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { WEB_URL } from '../constants/app';
import { requireUserId } from '../lib/auth';
import { cleanText } from '../lib/profanity';
import { setupError } from '../lib/setupError';
import { supabase } from '../lib/supabase';
import { readBytes } from './postService';
import { uploadSquareImage } from './profileService';

const NEEDS_CHAT_SQL =
  'Server chưa bật chat nhóm: hãy chạy file SQL 20261112020000_group_chat.sql trong Supabase.';

function chatError(e: { code?: string; message?: string }) {
  if (e.code === 'PGRST202' || e.code === '42703' || e.code === 'PGRST204') return setupError(NEEDS_CHAT_SQL);
  return new Error(e.message ?? String(e));
}

// ---------- Tính năng mới chưa có trên server → ẩn đi, không báo lỗi ----------

/** Tính năng chat cần file SQL 20261218000200_social_features.sql */
export type ChatFeature = 'reactions' | 'unsend' | 'mute' | 'pin';

const missingFeatures = new Set<ChatFeature>();

/** false = server chưa có tính năng này (đã thử gọi và bị báo thiếu hàm / bảng / cột) */
export function hasChatFeature(feature: ChatFeature) {
  return !missingFeatures.has(feature);
}

function markFeatureMissing(feature: ChatFeature, e?: { code?: string; message?: string }) {
  if (missingFeatures.has(feature)) return;
  missingFeatures.add(feature);
  console.warn(`Server chưa bật tính năng chat "${feature}":`, e?.code ?? '', e?.message ?? '');
}

/** PGRST202 hàm chưa có, PGRST205 / 42P01 bảng chưa có, 42703 / PGRST204 cột chưa có */
const MISSING_CODES = new Set(['PGRST202', 'PGRST205', '42P01', '42703', 'PGRST204']);
const isMissing = (e: { code?: string } | null | undefined) => !!e?.code && MISSING_CODES.has(e.code);

/** Server chưa có tính năng → nơi gọi ẩn tính năng đi, không báo lỗi */
export class FeatureMissingError extends Error {
  feature: ChatFeature;
  constructor(feature: ChatFeature) {
    super(`missing:${feature}`);
    this.feature = feature;
  }
}

/** Lỗi đã có sẵn 1 câu ngắn cho người dùng (dùng làm tiêu đề thông báo) */
export class ChatNotice extends Error {}

/** Tiêu đề thông báo cho 1 lỗi: câu có sẵn (ChatNotice) / `fallback`; null = không cần báo (tính năng chưa có) */
export function chatErrorTitle(e: unknown, fallback: string): string | null {
  if (e instanceof FeatureMissingError) return null;
  if (e instanceof ChatNotice) return e.message;
  return fallback;
}

const errorText = (e: { message?: string } | null | undefined) => String(e?.message ?? '');

export type Conversation = {
  /** null = bạn bè chưa từng nhắn (bấm vào sẽ tạo cuộc trò chuyện) */
  conversation_id: string | null;
  is_group: boolean;
  title: string;
  other_id: string | null;
  other_username: string | null;
  other_avatar_url: string | null;
  member_count: number;
  last_body: string | null;
  last_kind: MessageKind | null;
  last_image_url: string | null;
  last_sender_id: string | null;
  last_sender_name: string | null;
  last_post_id: string | null;
  last_at: string | null;
  unread: number;
  /** Tắt thông báo đến lúc này ('infinity' = luôn tắt); null = đang bật */
  muted_until: string | null;
  /** Đang tắt thông báo (tính lúc tải danh sách) */
  muted: boolean;
  /** Đã ghim (lúc ghim); null = không ghim */
  pinned_at: string | null;
  /** Tin cuối cùng đã bị thu hồi */
  last_deleted: boolean;
};

export type MessageKind = 'text' | 'image' | 'place' | 'invite' | 'bill' | 'wheel';

export type ChatPlace = {
  id: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  tags: string[] | null;
};

/** Bản xem trước của tin được trả lời */
export type ReplyPreview = {
  id: string;
  kind: MessageKind;
  body: string | null;
  image_url: string | null;
  /** Tin được trả lời đã bị thu hồi */
  deleted_at?: string | null;
  sender: { id: string; display_name: string } | null;
};

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string;
  kind: MessageKind;
  body: string | null;
  image_url: string | null;
  post_id: string | null;
  place_id: string | null;
  created_at: string;
  /** Đánh giá của người gửi cho quán trong card (chủ động chia sẻ) */
  place_rating?: number | null;
  /** Giờ hẹn của lời "Rủ đi" (nếu có) */
  invite_at?: string | null;
  /** Người được nhắc tên (@tên) trong tin này (chat nhóm) */
  mentions?: string[];
  /** @all: nhắc mọi người trong nhóm */
  mention_all?: boolean;
  sender: { id: string; username: string; display_name: string; avatar_url: string | null } | null;
  /** Tin nhắn mà tin này trả lời (kéo sang phải để reply) */
  reply_to?: string | null;
  reply?: ReplyPreview | null;
  /** Đã thu hồi (người gửi gỡ trong vòng 24 giờ): server xoá nội dung, chỉ còn dòng "Tin nhắn đã thu hồi" */
  deleted_at?: string | null;
  /** Chỉ có ở tin đang gửi (hiện ngay, chưa lưu lên server) */
  pending?: boolean;
  /** Ảnh được trả lời (nếu có) */
  post: { id: string; image_url: string; thumb_url: string | null } | null;
  place: ChatPlace | null;
};

export type ConversationInfo = {
  id: string;
  is_group: boolean;
  name: string | null;
  avatar_url?: string | null;
  created_by: string | null;
  members: {
    user_id: string;
    role: 'admin' | 'member';
    /** Lần cuối người này mở cuộc trò chuyện → hiện "Đã xem" */
    last_read_at?: string;
    profile: { id: string; username: string; display_name: string; avatar_url: string | null };
  }[];
};

const BASE_MESSAGE_FIELDS =
  'id, conversation_id, sender_id, kind, body, image_url, post_id, place_id, created_at, ' +
  'sender:profiles!messages_sender_id_fkey(id, username, display_name, avatar_url), ' +
  'post:posts(id, image_url, thumb_url), place:places(id, name, address, lat, lng, tags)';
const MENTION_MESSAGE_FIELDS = BASE_MESSAGE_FIELDS.replace(
  'place_id, created_at,',
  'place_id, created_at, mentions, mention_all,'
);
const INVITE_MESSAGE_FIELDS = MENTION_MESSAGE_FIELDS.replace('mention_all,', 'mention_all, invite_at,');
const RATING_MESSAGE_FIELDS = INVITE_MESSAGE_FIELDS.replace('invite_at,', 'invite_at, place_rating,');
const MESSAGE_FIELDS = RATING_MESSAGE_FIELDS.replace(
  'place_rating,',
  'place_rating, reply_to, reply:messages!messages_reply_to_fkey(id, kind, body, image_url, sender:profiles!messages_sender_id_fkey(id, display_name)),'
);

// Thu hồi tin: cột deleted_at của tin và của tin được trả lời
const UNSEND_MESSAGE_FIELDS = MESSAGE_FIELDS.replace('place_rating, reply_to,', 'place_rating, deleted_at, reply_to,').replace(
  'reply:messages!messages_reply_to_fkey(id, kind, body, image_url,',
  'reply:messages!messages_reply_to_fkey(id, kind, body, image_url, deleted_at,'
);

// Từ đầy đủ cột nhất → ít cột nhất
const FIELD_LEVELS = [
  UNSEND_MESSAGE_FIELDS,
  MESSAGE_FIELDS,
  RATING_MESSAGE_FIELDS,
  INVITE_MESSAGE_FIELDS,
  MENTION_MESSAGE_FIELDS,
  BASE_MESSAGE_FIELDS,
];
// Mức cột server nhận lần gần nhất → lần sau bắt đầu luôn từ mức đó (không gửi lại truy vấn chắc chắn lỗi)
let fieldLevel = 0;

// 42703 = cột chưa có, PGRST200 = quan hệ (reply) chưa có → thử bản ít cột hơn
const missingColumn = (e: { code?: string } | null) => e?.code === '42703' || e?.code === 'PGRST200';

/** Thử từ đầy đủ cột → ít cột dần, để app vẫn chạy khi server chưa chạy hết các file SQL mới */
async function withFieldFallback<T>(
  run: (fields: string) => PromiseLike<{ data: T | null; error: { code?: string; message?: string } | null }>
) {
  let level = fieldLevel;
  let res = await run(FIELD_LEVELS[level]);
  while (missingColumn(res.error) && level < FIELD_LEVELS.length - 1) {
    level += 1;
    res = await run(FIELD_LEVELS[level]);
  }
  if (!res.error && level !== fieldLevel) {
    fieldLevel = level;
    // Không đọc được deleted_at → server chưa có thu hồi tin
    if (level > 0) markFeatureMissing('unsend', { code: '42703', message: 'messages.deleted_at' });
  }
  return res;
}


// ---------- Danh sách / mở cuộc trò chuyện ----------

/** Đang tắt thông báo không ('infinity' = luôn tắt) */
export function isMutedUntil(until: string | null | undefined, now = Date.now()) {
  if (!until) return false;
  if (until === 'infinity') return true;
  const t = Date.parse(until);
  return Number.isFinite(t) && t > now;
}

// Cuộc trò chuyện đang tắt thông báo (theo lần tải danh sách / lần đổi gần nhất) → thông báo trong app bỏ qua
const mutedConversations = new Map<string, string>();

/** Cuộc trò chuyện này đang tắt thông báo không (theo lần tải danh sách chat gần nhất) */
export function isConversationMuted(conversationId: string) {
  return isMutedUntil(mutedConversations.get(conversationId));
}

function rememberMute(conversationId: string, until: string | null) {
  if (until) mutedConversations.set(conversationId, until);
  else mutedConversations.delete(conversationId);
}

// Đã tải danh sách chat ít nhất 1 lần → bảng tắt thông báo ở trên dùng được
let muteCacheReady = false;
let muteCacheLoading: Promise<void> | null = null;
let muteCacheUser: string | null = null;

/** Như isConversationMuted; chưa tải danh sách chat lần nào (hoặc vừa đổi tài khoản) thì tải trước */
export async function checkConversationMuted(conversationId: string, userId?: string): Promise<boolean> {
  if (userId && userId !== muteCacheUser) {
    muteCacheUser = userId;
    muteCacheReady = false;
    muteCacheLoading = null;
    mutedConversations.clear();
  }
  if (!muteCacheReady && hasChatFeature('mute')) {
    muteCacheLoading ??= fetchConversations().then(
      () => undefined,
      () => {
        muteCacheLoading = null;
      }
    );
    await muteCacheLoading;
  }
  return isConversationMuted(conversationId);
}

export async function fetchConversations(): Promise<Conversation[]> {
  const { data, error } = await supabase.rpc('get_conversations');
  if (error) throw chatError(error);
  muteCacheReady = true;
  const rows = (data ?? []) as (Omit<Conversation, 'muted' | 'muted_until' | 'pinned_at' | 'last_deleted'> &
    Partial<Pick<Conversation, 'muted_until' | 'pinned_at' | 'last_deleted'>>)[];
  // Server chưa chạy SQL tắt thông báo / ghim → danh sách không có 2 cột này → ẩn 2 tính năng
  if (rows.length > 0) {
    if ('muted_until' in rows[0]) {
      missingFeatures.delete('mute');
      missingFeatures.delete('pin');
    } else {
      markFeatureMissing('mute');
      markFeatureMissing('pin');
    }
  }
  const now = Date.now();
  return rows.map((c) => {
    const mutedUntil = c.muted_until ?? null;
    if (c.conversation_id) rememberMute(c.conversation_id, mutedUntil);
    return {
      ...c,
      unread: Number(c.unread ?? 0),
      member_count: Number(c.member_count ?? 0),
      muted_until: mutedUntil,
      muted: isMutedUntil(mutedUntil, now),
      pinned_at: c.pinned_at ?? null,
      last_deleted: !!c.last_deleted,
    };
  });
}

/** Tắt thông báo đến `until` ('infinity' = luôn tắt, null = bật lại) */
export async function setConversationMute(conversationId: string, until: Date | 'infinity' | null) {
  const value = until === null ? null : until === 'infinity' ? 'infinity' : until.toISOString();
  const { error } = await supabase.rpc('set_conversation_mute', { conv: conversationId, until: value });
  if (error) {
    if (isMissing(error)) {
      markFeatureMissing('mute', error);
      throw new FeatureMissingError('mute');
    }
    throw chatError(error);
  }
  rememberMute(conversationId, value);
}

/** Ghim / bỏ ghim (tối đa 5 cuộc trò chuyện) */
export async function setConversationPin(conversationId: string, pinned: boolean) {
  const { error } = await supabase.rpc('set_conversation_pin', { conv: conversationId, pinned });
  if (error) {
    if (isMissing(error)) {
      markFeatureMissing('pin', error);
      throw new FeatureMissingError('pin');
    }
    if (errorText(error).includes('pin_limit')) throw new ChatNotice('Chỉ ghim tối đa 5');
    throw chatError(error);
  }
}

export type Membership = { muted_until: string | null; muted: boolean; pinned_at: string | null };

/**
 * Tuỳ chọn riêng của tôi trong 1 cuộc trò chuyện; null = server chưa có (ẩn tuỳ chọn).
 * Cột muted_until / pinned_at của conversation_members không đọc trực tiếp được (42501) → đọc qua get_conversations().
 */
export async function fetchMyMembership(conversationId: string): Promise<Membership | null> {
  if (missingFeatures.has('mute')) return null;
  const { data, error } = await supabase
    .rpc('get_conversations')
    .select('conversation_id, muted_until, pinned_at')
    .eq('conversation_id', conversationId)
    .maybeSingle();
  if (error) {
    if (isMissing(error)) {
      markFeatureMissing('mute', error);
      return null;
    }
    throw chatError(error);
  }
  if (!data) return null;
  const row = data as { muted_until: string | null; pinned_at: string | null };
  rememberMute(conversationId, row.muted_until);
  return { muted_until: row.muted_until, muted: isMutedUntil(row.muted_until), pinned_at: row.pinned_at };
}

/** Id chat 1-1 với 1 người bạn (tạo nếu chưa có) */
export async function getDirectConversation(friendId: string): Promise<string> {
  const { data, error } = await supabase.rpc('get_or_create_direct', { friend: friendId });
  if (error) throw chatError(error);
  return data as string;
}

/** Mở khung chat 1-1 với 1 người bạn */
export async function openChatWith(friendId: string) {
  const id = await getDirectConversation(friendId);
  router.push({ pathname: '/chat/[id]', params: { id } });
}

const INFO_FIELDS =
  'id, is_group, name, avatar_url, created_by, members:conversation_members(user_id, role, last_read_at, profile:profiles(id, username, display_name, avatar_url))';

export async function fetchConversationInfo(conversationId: string): Promise<ConversationInfo | null> {
  const query = (fields: string) =>
    supabase.from('conversations').select(fields).eq('id', conversationId).maybeSingle();
  let res = await query(INFO_FIELDS);
  // Chưa chạy migration ảnh nhóm → tải không kèm ảnh
  if (res.error?.code === '42703') res = await query(INFO_FIELDS.replace(' avatar_url,', ''));
  if (res.error) throw chatError(res.error);
  return res.data as unknown as ConversationInfo | null;
}

// ---------- Tin nhắn ----------

/** Số tin mỗi lần tải (lúc mở chat và mỗi lần kéo lên xem tin cũ hơn) */
export const MESSAGE_PAGE = 50;

/**
 * Tin nhắn mới nhất trước. `before` = chỉ lấy tin cũ hơn mốc này (tải thêm tin cũ),
 * `after` = chỉ lấy tin mới hơn mốc này (đồng bộ lại sau khi app quay lại / mạng nối lại).
 */
export async function fetchMessages(
  conversationId: string,
  opts: { before?: string; after?: string; limit?: number } = {}
): Promise<Message[]> {
  const res = await withFieldFallback((fields) => {
    let q = supabase.from('messages').select(fields).eq('conversation_id', conversationId);
    if (opts.before) q = q.lt('created_at', opts.before);
    if (opts.after) q = q.gt('created_at', opts.after);
    return q.order('created_at', { ascending: false }).limit(opts.limit ?? MESSAGE_PAGE);
  });
  if (res.error) throw chatError(res.error);
  return (res.data ?? []) as unknown as Message[];
}

export async function fetchMessageById(id: string): Promise<Message | null> {
  const res = await withFieldFallback((fields) => supabase.from('messages').select(fields).eq('id', id).maybeSingle());
  if (res.error) throw chatError(res.error);
  return res.data as unknown as Message | null;
}

/** Số id mỗi lần hỏi theo danh sách id (giữ link truy vấn ngắn) */
const ID_BATCH = 100;

function idBatches(ids: string[]) {
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += ID_BATCH) batches.push(ids.slice(i, i + ID_BATCH));
  return batches;
}

export type MessageState = { id: string; body: string | null; deleted_at: string | null };

/**
 * Nội dung hiện tại (body, đã thu hồi chưa) của các tin đang hiện: đồng bộ lại sau khi mất kết nối
 * (realtime không gửi bù sự kiện thu hồi / đổi tên bảng tính tiền).
 */
export async function fetchMessageStates(ids: string[]): Promise<MessageState[]> {
  if (ids.length === 0) return [];
  const query = (batch: string[], fields: string) => supabase.from('messages').select(fields).in('id', batch);
  const withDeleted = hasChatFeature('unsend');
  const out: MessageState[] = [];
  const results = await Promise.all(
    idBatches(ids).map(async (batch) => {
      let res = await query(batch, withDeleted ? 'id, body, deleted_at' : 'id, body');
      // Server chưa có cột deleted_at → chỉ đọc body
      if (withDeleted && res.error?.code === '42703') res = await query(batch, 'id, body');
      return res;
    })
  );
  for (const { data, error } of results) {
    if (error) throw chatError(error);
    for (const r of (data ?? []) as unknown as Partial<MessageState>[]) {
      if (r.id) out.push({ id: r.id, body: r.body ?? null, deleted_at: r.deleted_at ?? null });
    }
  }
  return out;
}

async function insertMessage(row: Record<string, unknown>) {
  const me = await requireUserId();
  const { data, error } = await withFieldFallback((fields) =>
    supabase
      .from('messages')
      .insert({ sender_id: me, ...row })
      .select(fields)
      .single()
  );
  if (error) {
    if (error.code === '42501') throw new Error('Không gửi được: hai bạn không còn là bạn bè hoặc bạn đã rời nhóm.');
    // Cột của tính năng mới chưa có trên server → giữ nguyên lời báo để nơi gọi nói rõ file SQL cần chạy
    if (error.code === 'PGRST204' && /invite_at|mention|reply_to/i.test(error.message ?? '')) throw new Error(error.message);
    throw chatError(error);
  }
  return data as unknown as Message;
}

export async function sendMessage(
  conversationId: string,
  body: string,
  postId?: string | null,
  mentions?: { userIds: string[]; all: boolean },
  replyTo?: string | null
) {
  const text = body.trim();
  if (!text) return null;
  const row: Record<string, unknown> = {
    conversation_id: conversationId,
    kind: 'text',
    body: text,
    post_id: postId ?? null,
  };
  if (replyTo) row.reply_to = replyTo;
  if (mentions && (mentions.userIds.length > 0 || mentions.all)) {
    row.mentions = mentions.userIds;
    row.mention_all = mentions.all;
  }
  try {
    return await insertMessage(row);
  } catch (e: any) {
    // Chưa chạy SQL nhắc tên → báo rõ thay vì "Could not find column"
    if (row.reply_to && /reply_to/i.test(String(e?.message))) {
      throw setupError('Server chưa bật trả lời tin nhắn: hãy chạy file SQL 20261215000000_chat_reply.sql trong Supabase.');
    }
    if (row.mentions && /mention/i.test(String(e?.message))) {
      throw setupError('Server chưa bật nhắc tên: hãy chạy file SQL 20261113000000_notifications_mentions.sql trong Supabase.');
    }
    throw e;
  }
}

/** Trả lời 1 ảnh trên Bảng tin → gửi vào chat 1-1 với chủ ảnh */
export async function replyToPost(authorId: string, postId: string, body: string) {
  const conv = await getDirectConversation(authorId);
  return sendMessage(conv, body, postId);
}

/** Gửi card quán: 'place' = chia sẻ, 'invite' = rủ đi ăn (có vote) */
export async function sendPlaceMessage(
  conversationId: string,
  placeId: string,
  kind: 'place' | 'invite',
  body?: string,
  inviteAt?: Date | null,
  /** Đánh giá của tôi cho quán này (nếu có) → gửi kèm để người nhận (kể cả không là bạn bè) xem được */
  rating?: number | null
) {
  const row: Record<string, unknown> = {
    conversation_id: conversationId,
    kind,
    place_id: placeId,
    body: body?.trim() || null,
  };
  // Tự đính kèm đánh giá của tôi cho quán này (nếu có) → người nhận thấy dù không là bạn bè
  if (rating === undefined) {
    const me = await requireUserId();
    const { data } = await supabase.from('reviews').select('rating').eq('place_id', placeId).eq('user_id', me).order('updated_at', { ascending: false }).limit(1).maybeSingle();
    rating = (data as { rating?: number } | null)?.rating ?? null;
  }
  if (rating) row.place_rating = rating;
  if (kind === 'invite' && inviteAt) row.invite_at = inviteAt.toISOString();
  try {
    return await insertMessage(row);
  } catch (e: any) {
    // Server chưa chạy SQL mới → gửi card như cũ, không kèm đánh giá
    if (row.place_rating && /place_rating/i.test(String(e?.message))) {
      delete row.place_rating;
      return await insertMessage(row);
    }
    if (row.invite_at && /invite_at/i.test(String(e?.message))) {
      throw setupError('Server chưa bật giờ hẹn: hãy chạy file SQL 20261114010000_wishlist_invite_time.sql trong Supabase.');
    }
    throw e;
  }
}

const CHAT_IMAGE_MAX = 1280;

/** Gửi ảnh (từ thư viện hoặc camera) trong chat, kèm chữ nếu có */
export async function sendImageMessage(
  conversationId: string,
  image: { uri: string; width: number; height: number },
  body?: string,
  replyTo?: string | null
) {
  const me = await requireUserId();

  // Thu nhỏ cạnh dài nhất còn 1280px để gửi nhanh, tiết kiệm dung lượng
  let context = ImageManipulator.manipulate(image.uri);
  const longest = Math.max(image.width, image.height);
  if (longest > CHAT_IMAGE_MAX) {
    context =
      image.width >= image.height
        ? context.resize({ width: CHAT_IMAGE_MAX })
        : context.resize({ height: CHAT_IMAGE_MAX });
  }
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ compress: 0.75, format: SaveFormat.JPEG });

  const bytes = await readBytes(saved.uri);
  if (bytes.byteLength < 1024) throw new Error('Đọc ảnh thất bại, thử lại nhé.');
  const imageUrl = await uploadChatImage(me, bytes, saved.width, saved.height);

  return insertMessage({
    conversation_id: conversationId,
    kind: 'image',
    body: body?.trim() || null,
    image_url: imageUrl,
    ...(replyTo ? { reply_to: replyTo } : {}),
  });
}

/** Đưa ảnh chat (JPEG) lên photos/chat/<tôi>/…; trả về link công khai */
async function uploadChatImage(me: string, bytes: ArrayBuffer, width: number, height: number) {
  // Kích thước ảnh nằm trong tên file → bong bóng chat dựng đúng tỉ lệ ngay, không cần chờ tải ảnh
  const dims = width > 0 && height > 0 ? `.${width}x${height}` : '';
  const path = `chat/${me}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${dims}.jpg`;
  const { error: uploadError } = await supabase.storage.from('photos').upload(path, bytes, { contentType: 'image/jpeg' });
  if (uploadError) throw uploadError;
  return supabase.storage.from('photos').getPublicUrl(path).data.publicUrl;
}

const CHAT_IMAGE_DIMS = /\.(\d{2,5})x(\d{2,5})\.jpg(?:\?|$)/;

/** Tỉ lệ rộng / cao của ảnh chat, đọc từ tên file (…-abc123.1280x960.jpg). Ảnh cũ không có → null. */
export function chatImageAspect(url: string | null | undefined): number | null {
  const m = url?.match(CHAT_IMAGE_DIMS);
  if (!m) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  return w > 0 && h > 0 ? w / h : null;
}

/** Ảnh nằm trong thư mục chat của tôi → gửi lại đúng link được (server chỉ nhận ảnh trong photos/chat/<người gửi>/) */
function isMyChatImage(url: string, me: string) {
  return url.includes(`/storage/v1/object/public/photos/chat/${me}/`);
}

/** Chép ảnh chat của người khác thành ảnh của tôi (tải về rồi đưa lên lại, giữ nguyên kích thước trong tên file) */
async function copyChatImage(url: string, me: string) {
  let bytes: ArrayBuffer;
  if (Platform.OS === 'web') {
    bytes = await (await fetch(url)).arrayBuffer();
  } else {
    const dir = new Directory(Paths.cache, 'chat-forward');
    if (!dir.exists) dir.create();
    // Tên riêng mỗi lần: gửi cùng 1 ảnh cho nhiều người liền nhau không đè lên nhau
    const target = new File(dir, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`);
    const file = await File.downloadFileAsync(url, target, { idempotent: true });
    try {
      bytes = await readBytes(file.uri);
    } finally {
      try {
        file.delete();
      } catch {
        // file tạm không xoá được → hệ điều hành tự dọn cache
      }
    }
  }
  if (bytes.byteLength < 1024) throw new Error('Đọc ảnh thất bại, thử lại nhé.');
  const m = url.match(CHAT_IMAGE_DIMS);
  return uploadChatImage(me, bytes, m ? Number(m[1]) : 0, m ? Number(m[2]) : 0);
}

/** Loại tin chuyển tiếp được: chữ, ảnh, quán (lời rủ được gửi đi như 1 quán) */
export function canForward(m: Pick<Message, 'kind' | 'body' | 'image_url' | 'place_id' | 'deleted_at' | 'pending'>) {
  if (m.pending || m.deleted_at) return false;
  if (m.kind === 'text') return !!m.body?.trim();
  if (m.kind === 'image') return !!m.image_url;
  if (m.kind === 'place' || m.kind === 'invite') return !!m.place_id;
  return false;
}

/** Gửi 1 bản sao của tin `m` vào cuộc trò chuyện khác (chữ, ảnh, quán) */
export async function forwardMessage(
  conversationId: string,
  m: Pick<Message, 'kind' | 'body' | 'image_url' | 'place_id'>
): Promise<Message | null> {
  if (m.kind === 'image' && m.image_url) {
    const me = await requireUserId();
    const imageUrl = isMyChatImage(m.image_url, me) ? m.image_url : await copyChatImage(m.image_url, me);
    return insertMessage({ conversation_id: conversationId, kind: 'image', body: m.body?.trim() || null, image_url: imageUrl });
  }
  if ((m.kind === 'place' || m.kind === 'invite') && m.place_id) {
    return sendPlaceMessage(conversationId, m.place_id, 'place', m.kind === 'place' ? (m.body ?? undefined) : undefined);
  }
  return sendMessage(conversationId, m.body ?? '');
}

// ---------- Thu hồi tin ----------

/**
 * Thu hồi tin của mình (trong vòng 24 giờ). Server xoá nội dung và trả về link ảnh của tin nếu không còn
 * tin nào khác dùng (ảnh chuyển tiếp dùng chung link) → xoá luôn file ảnh, không chờ, lỗi thì bỏ qua.
 */
export async function unsendMessage(messageId: string) {
  const { data, error } = await supabase.rpc('unsend_message', { msg: messageId });
  if (error) {
    if (isMissing(error)) {
      markFeatureMissing('unsend', error);
      throw new FeatureMissingError('unsend');
    }
    if (errorText(error).includes('unsend_window')) throw new ChatNotice('Đã quá 24 giờ');
    if (errorText(error).includes('not_sender')) throw new ChatNotice('Không thu hồi được');
    throw chatError(error);
  }
  // Server cũ không trả về gì
  if (typeof data === 'string' && data) void removeMyChatImage(data);
}

const PUBLIC_PHOTOS = '/storage/v1/object/public/photos/';

/** Xoá file ảnh chat của chính mình (photos/chat/<tôi>/…) theo link công khai; lỗi thì bỏ qua */
async function removeMyChatImage(url: string) {
  try {
    const me = await requireUserId();
    const at = url.indexOf(PUBLIC_PHOTOS);
    if (at < 0) return;
    const path = decodeURIComponent(url.slice(at + PUBLIC_PHOTOS.length).split(/[?#]/)[0]);
    if (!path.startsWith(`chat/${me}/`) || path.includes('..')) return;
    const { error } = await supabase.storage.from('photos').remove([path]);
    if (error) console.warn('Không xoá được ảnh đã thu hồi:', error.message);
  } catch (e: any) {
    console.warn('Không xoá được ảnh đã thu hồi:', e?.message ?? e);
  }
}

// ---------- Cảm xúc trên tin nhắn ----------

export type MessageReaction = { message_id: string; user_id: string; emoji: string };

/**
 * Cảm xúc của các tin `messageIds` (gộp vào ít truy vấn nhất). Server chưa có → FeatureMissingError.
 * Gỡ cảm xúc = dòng còn lại với emoji null (để realtime báo được qua UPDATE) → bỏ các dòng đó.
 */
export async function fetchMessageReactions(messageIds: string[]): Promise<MessageReaction[]> {
  if (missingFeatures.has('reactions')) throw new FeatureMissingError('reactions');
  if (messageIds.length === 0) return [];
  const results = await Promise.all(
    idBatches(messageIds).map((ids) =>
      supabase.from('message_reactions').select('message_id, user_id, emoji').in('message_id', ids).not('emoji', 'is', null)
    )
  );
  const out: MessageReaction[] = [];
  for (const { data, error } of results) {
    if (error) {
      if (isMissing(error)) {
        markFeatureMissing('reactions', error);
        throw new FeatureMissingError('reactions');
      }
      throw chatError(error);
    }
    out.push(...((data ?? []) as MessageReaction[]));
  }
  return out;
}

/** Thả / đổi (emoji) hoặc gỡ (null) cảm xúc của tôi trên 1 tin */
export async function setMessageReaction(messageId: string, emoji: string | null) {
  const { error } = await supabase.rpc('set_message_reaction', { msg: messageId, emoji });
  if (error) {
    if (isMissing(error)) {
      markFeatureMissing('reactions', error);
      throw new FeatureMissingError('reactions');
    }
    throw chatError(error);
  }
}

export type MessageReactionEvent =
  | { type: 'set'; reaction: MessageReaction }
  | { type: 'remove'; message_id: string; user_id: string };

/**
 * Cảm xúc trong 1 cuộc trò chuyện thay đổi. Gỡ cảm xúc là UPDATE đặt emoji = null (không dùng DELETE:
 * sự kiện DELETE không lọc theo cuộc trò chuyện được, mọi màn chat sẽ nhận của cả app). Trả về hàm huỷ.
 */
export function subscribeToMessageReactions(conversationId: string, onEvent: (e: MessageReactionEvent) => void) {
  const onRow = (payload: { new: unknown }) => {
    const row = (payload.new ?? {}) as Partial<Omit<MessageReaction, 'emoji'>> & { emoji?: string | null };
    if (!row.message_id || !row.user_id) return;
    if (row.emoji) {
      onEvent({ type: 'set', reaction: { message_id: row.message_id, user_id: row.user_id, emoji: row.emoji } });
    } else {
      onEvent({ type: 'remove', message_id: row.message_id, user_id: row.user_id });
    }
  };
  const filter = `conversation_id=eq.${conversationId}`;
  const channel = supabase
    .channel(`message-reactions-${conversationId}-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_reactions', filter }, onRow)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'message_reactions', filter }, onRow)
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

// ---------- Đang nhập… (broadcast, không lưu gì trên server) ----------

type TypingRoom = {
  channel: ReturnType<typeof supabase.channel> | null;
  listeners: Set<(userId: string) => void>;
  ready: boolean;
  closed: boolean;
};

// 1 kênh cho mỗi cuộc trò chuyện (Supabase gộp kênh trùng tên) — nhiều màn cùng mở 1 chat thì dùng chung
const typingRooms = new Map<string, TypingRoom>();
// Kênh đang đóng dở: mở lại ngay thì phải chờ đóng xong (không thì nhận lại đúng kênh đang đóng)
const typingLeaving = new Map<string, Promise<unknown>>();

function openTypingRoom(conversationId: string): TypingRoom {
  const room: TypingRoom = { channel: null, listeners: new Set(), ready: false, closed: false };
  const start = () => {
    if (room.closed) return;
    room.channel = supabase
      .channel(`typing:${conversationId}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const uid = (payload as { user_id?: unknown } | null)?.user_id;
        if (typeof uid === 'string') room.listeners.forEach((l) => l(uid));
      })
      .subscribe((status) => {
        room.ready = status === 'SUBSCRIBED';
      });
  };
  const leaving = typingLeaving.get(conversationId);
  if (leaving) leaving.then(start, start);
  else start();
  return room;
}

/**
 * Vào "phòng" đang nhập của 1 cuộc trò chuyện: `onTyping(userId)` mỗi khi có người đang gõ (không gồm tôi).
 * `send()` báo mình đang gõ (nơi gọi tự giãn cách), `leave()` khi rời màn / app xuống nền.
 */
export function joinTypingRoom(conversationId: string, meId: string, onTyping: (userId: string) => void) {
  let room = typingRooms.get(conversationId);
  if (!room) {
    room = openTypingRoom(conversationId);
    typingRooms.set(conversationId, room);
  }
  const current = room;
  const listener = (uid: string) => {
    if (uid !== meId) onTyping(uid);
  };
  current.listeners.add(listener);
  let left = false;
  return {
    send() {
      if (left || !current.ready || !current.channel) return;
      current.channel.send({ type: 'broadcast', event: 'typing', payload: { user_id: meId } }).catch(() => {});
    },
    leave() {
      if (left) return;
      left = true;
      current.listeners.delete(listener);
      if (current.listeners.size > 0) return;
      current.closed = true;
      current.ready = false;
      if (typingRooms.get(conversationId) === current) typingRooms.delete(conversationId);
      if (current.channel) {
        const done = supabase.removeChannel(current.channel).finally(() => {
          if (typingLeaving.get(conversationId) === done) typingLeaving.delete(conversationId);
        });
        typingLeaving.set(conversationId, done);
      }
    },
  };
}

export type TypingRoomHandle = ReturnType<typeof joinTypingRoom>;

/** Còn nhắn được vào cuộc trò chuyện này không (1-1: hai người còn là bạn bè). null = chưa biết. */
export async function canSendTo(conversationId: string): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('can_send_to', { conv: conversationId });
  if (error) return null;
  return data === true;
}

// Đánh dấu đã đọc xong (đã lưu trên server) → thanh tab + danh sách chat đếm lại.
// Nếu đếm ngay khi có tin mới / khi vừa thoát chat thì server chưa kịp lưu → vẫn hiện "chưa đọc".
const readListeners = new Set<(conversationId: string) => void>();

export function onConversationRead(listener: (conversationId: string) => void) {
  readListeners.add(listener);
  return () => {
    readListeners.delete(listener);
  };
}

export async function markConversationRead(conversationId: string) {
  const { error } = await supabase.rpc('mark_conversation_read', { conv: conversationId });
  if (error) {
    console.warn('Không đánh dấu đã đọc được:', error.message);
    return;
  }
  readListeners.forEach((listener) => listener(conversationId));
}

export async function countUnreadMessages() {
  const { data, error } = await supabase.rpc('count_unread_messages');
  if (error) throw chatError(error);
  return Number(data ?? 0);
}

// ---------- Nhóm ----------

export async function createGroup(name: string, memberIds: string[]) {
  const { data, error } = await supabase.rpc('create_group', { group_name: cleanText(name), member_ids: memberIds });
  if (error) throw chatError(error);
  return data as string;
}

export async function addGroupMembers(conversationId: string, memberIds: string[]) {
  const { error } = await supabase.rpc('add_group_members', { conv: conversationId, member_ids: memberIds });
  if (error) throw chatError(error);
}

export async function removeGroupMember(conversationId: string, userId: string) {
  const { error } = await supabase.rpc('remove_group_member', { conv: conversationId, member: userId });
  if (error) throw chatError(error);
}

/** Đổi ảnh nhóm (trưởng nhóm); image = null → gỡ ảnh */
export async function setGroupAvatar(
  conversationId: string,
  image: { uri: string; width: number; height: number } | null
) {
  const url = image ? await uploadSquareImage(image, `groups/${conversationId}/${Date.now()}.jpg`) : null;
  const { error } = await supabase.rpc('set_group_avatar', { conv: conversationId, url });
  if (error) {
    if (error.code === 'PGRST202') {
      throw setupError('Server chưa bật ảnh nhóm: hãy chạy file SQL 20261112030000_group_avatar.sql trong Supabase.');
    }
    throw chatError(error);
  }
}

export async function renameGroup(conversationId: string, name: string) {
  const { error } = await supabase.rpc('rename_group', { conv: conversationId, group_name: cleanText(name) });
  if (error) throw chatError(error);
}

// ---------- Bảng tính tiền ----------

export type BillItem = {
  id: string;
  message_id: string;
  person_name: string;
  user_id: string | null;
  item_name: string | null;
  amount: number;
  created_by: string;
  created_at: string;
  /** Đã trả tiền chưa */
  paid: boolean;
};

const BILL_SQL = 'Server chưa bật bảng tính tiền: hãy chạy file SQL 20261112040000_bill_split.sql trong Supabase.';

function billError(e: { code?: string; message?: string }) {
  if (e.code === '42P01' || e.code === 'PGRST205') return setupError(BILL_SQL);
  if (e.code === '42501') return new Error('Bạn không có quyền sửa dòng này.');
  return new Error(e.message ?? String(e));
}

/** Gửi 1 bảng tính tiền (tiêu đề lưu ở body) vào cuộc trò chuyện */
export async function sendBillMessage(conversationId: string, title: string) {
  try {
    return await insertMessage({ conversation_id: conversationId, kind: 'bill', body: title.trim() || 'Tính tiền' });
  } catch (e: any) {
    // Chưa chạy migration → ràng buộc kind từ chối loại tin 'bill'
    if (String(e?.message).includes('messages_kind_check')) throw setupError(BILL_SQL);
    throw e;
  }
}

const BILL_FIELDS = 'id, message_id, person_name, user_id, item_name, amount, created_by, created_at, paid';

export async function fetchBillItems(messageIds: string[]): Promise<BillItem[]> {
  if (messageIds.length === 0) return [];
  const query = (fields: string) =>
    supabase.from('bill_items').select(fields).in('message_id', messageIds).order('created_at', { ascending: true });
  let res = await query(BILL_FIELDS);
  // Chưa chạy migration "đã trả" (chưa có cột paid) → tải không kèm paid
  if (res.error?.code === '42703') res = await query(BILL_FIELDS.replace(', paid', ''));
  if (res.error) throw billError(res.error);
  return ((res.data ?? []) as unknown as BillItem[]).map((i) => ({
    ...i,
    amount: Number(i.amount),
    paid: !!i.paid,
  }));
}

const BILL_PAID_SQL =
  'Server chưa bật tính năng này: hãy chạy file SQL 20261112050000_bill_paid_rename.sql trong Supabase.';

/** Tick / bỏ tick "đã trả" của 1 dòng */
export async function setBillItemPaid(itemId: string, paid: boolean) {
  const { error } = await supabase.rpc('set_bill_item_paid', { item: itemId, is_paid: paid });
  if (error) {
    if (error.code === 'PGRST202') throw setupError(BILL_PAID_SQL);
    throw new Error(error.message);
  }
}

/** Đổi tên bảng (người tạo bảng) */
export async function renameBill(messageId: string, title: string) {
  const { error } = await supabase.rpc('rename_bill', { msg: messageId, new_title: title });
  if (error) {
    if (error.code === 'PGRST202') throw setupError(BILL_PAID_SQL);
    throw new Error(error.message);
  }
}

export type BillItemInput = {
  person_name: string;
  user_id: string | null;
  amount: number;
  item_name: string | null;
};

export async function addBillItem(messageId: string, input: BillItemInput) {
  const me = await requireUserId();
  const { error } = await supabase.from('bill_items').insert({ ...input, message_id: messageId, created_by: me });
  if (error) throw billError(error);
}

export async function updateBillItem(itemId: string, input: BillItemInput) {
  const { data, error } = await supabase.from('bill_items').update(input).eq('id', itemId).select('id');
  if (error) throw billError(error);
  // RLS từ chối thì không báo lỗi mà trả về 0 dòng
  if (!data || data.length === 0) throw new Error('Bạn không có quyền sửa dòng này.');
}

export async function deleteBillItem(itemId: string) {
  const { data, error } = await supabase.from('bill_items').delete().eq('id', itemId).select('id');
  if (error) throw billError(error);
  if (!data || data.length === 0) throw new Error('Bạn không có quyền xoá dòng này.');
}

/** Lắng nghe dòng bảng tính tiền thay đổi (thêm/sửa/xoá). Trả về hàm huỷ. */
export function subscribeToBillItems(onChange: (messageId: string | null) => void) {
  const channel = supabase
    .channel(`bill-items-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bill_items' }, (payload) => {
      const row = (payload.new as { message_id?: string }) ?? {};
      const old = (payload.old as { message_id?: string }) ?? {};
      onChange(row.message_id ?? old.message_id ?? null);
    })
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

// ---------- Vote "Rủ đi" ----------

export type Vote = { message_id: string; user_id: string; choice: 'go' | 'no' };

export async function fetchVotes(messageIds: string[]): Promise<Vote[]> {
  if (messageIds.length === 0) return [];
  const { data, error } = await supabase
    .from('invite_votes')
    .select('message_id, user_id, choice')
    .in('message_id', messageIds);
  if (error) throw chatError(error);
  return (data ?? []) as Vote[];
}

/** Bấm "Đi"/"Thôi": chưa chọn → chọn; bấm lại đúng lựa chọn cũ → bỏ */
export async function castVote(messageId: string, choice: 'go' | 'no', current: 'go' | 'no' | null) {
  const me = await requireUserId();
  if (current === choice) {
    const { error } = await supabase.from('invite_votes').delete().eq('message_id', messageId).eq('user_id', me);
    if (error) throw chatError(error);
    return;
  }
  const { error } = await supabase
    .from('invite_votes')
    .upsert({ message_id: messageId, user_id: me, choice, updated_at: new Date().toISOString() });
  if (error) throw chatError(error);
}

// ---------- Kèo sắp tới: lời rủ có giờ hẹn trong mọi cuộc trò chuyện của tôi ----------

export type UpcomingInvite = {
  id: string;
  conversation_id: string;
  sender_id: string;
  invite_at: string;
  place: { id: string; name: string } | null;
  /** Số người bấm "Đi" */
  going: number;
  myChoice: 'go' | 'no' | null;
};

/** Lời rủ chưa tới giờ (hoặc mới qua chưa tới 1 tiếng), bỏ những kèo tôi đã bấm "Thôi". RLS tự lọc theo thành viên. */
export async function fetchUpcomingInvites(limit = 10): Promise<UpcomingInvite[]> {
  const me = await requireUserId();
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('messages')
    .select('id, conversation_id, sender_id, invite_at, place:places(id, name)')
    .eq('kind', 'invite')
    .gte('invite_at', since)
    .order('invite_at', { ascending: true })
    .limit(limit);
  // Server chưa có cột giờ hẹn → chưa có kèo nào
  if (error?.code === '42703') return [];
  if (error) throw chatError(error);
  const rows = (data ?? []) as unknown as Omit<UpcomingInvite, 'going' | 'myChoice'>[];
  const votes = await fetchVotes(rows.map((r) => r.id)).catch(() => [] as Vote[]);
  return rows
    .map((r) => ({
      ...r,
      going: votes.filter((v) => v.message_id === r.id && v.choice === 'go').length,
      myChoice: votes.find((v) => v.message_id === r.id && v.user_id === me)?.choice ?? null,
    }))
    .filter((r) => r.myChoice !== 'no');
}

// ---------- Realtime ----------

/** Thành viên đọc tin trong 1 cuộc trò chuyện (last_read_at đổi) → hiện "Đã xem" ngay. Trả về hàm huỷ. */
export function subscribeToReadReceipts(conversationId: string, onRead: (userId: string, lastReadAt: string) => void) {
  const channel = supabase
    .channel(`reads-${conversationId}-${Math.random().toString(36).slice(2)}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'conversation_members', filter: `conversation_id=eq.${conversationId}` },
      (payload) => {
        const row = payload.new as { user_id?: string; last_read_at?: string };
        if (row.user_id && row.last_read_at) onRead(row.user_id, row.last_read_at);
      }
    )
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Lắng nghe tin nhắn mới trong mọi cuộc trò chuyện của tôi (RLS tự lọc). Trả về hàm huỷ.
 * `onReconnect`: kết nối realtime vừa nối lại sau khi rớt — tin gửi trong lúc rớt mạng KHÔNG được gửi bù,
 * nơi gọi nên tải lại.
 */
export function subscribeToMessages(
  onMessage: (messageId: string, conversationId: string, senderId: string, kind: MessageKind | null) => void,
  onReconnect?: () => void
) {
  let joined = false;
  const channel = supabase
    .channel(`messages-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (payload) => {
      const row = payload.new as { id?: string; conversation_id?: string; sender_id?: string; kind?: MessageKind };
      if (row.id && row.conversation_id && row.sender_id) {
        onMessage(row.id, row.conversation_id, row.sender_id, row.kind ?? null);
      }
    })
    .subscribe((status) => {
      if (status !== 'SUBSCRIBED') return;
      // Lần đầu vào kênh thì nơi gọi vừa tải xong; các lần sau là nối lại
      if (joined) onReconnect?.();
      joined = true;
    });
  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Lắng nghe tin nhắn bị sửa (VD: đổi tên bảng tính tiền) hoặc bị thu hồi (`deletedAt` có giá trị).
 * Trả về hàm huỷ.
 */
export function subscribeToMessageUpdates(
  onUpdate: (messageId: string, conversationId: string, deletedAt: string | null) => void
) {
  const channel = supabase
    .channel(`message-updates-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (payload) => {
      const row = payload.new as { id?: string; conversation_id?: string; deleted_at?: string | null };
      if (row.id && row.conversation_id) onUpdate(row.id, row.conversation_id, row.deleted_at ?? null);
    })
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

/** Lắng nghe vote thay đổi (thêm/sửa/xoá). Trả về hàm huỷ. */
export function subscribeToVotes(onChange: (messageId: string | null) => void) {
  const channel = supabase
    .channel(`votes-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'invite_votes' }, (payload) => {
      const row = (payload.new as { message_id?: string }) ?? {};
      const old = (payload.old as { message_id?: string }) ?? {};
      onChange(row.message_id ?? old.message_id ?? null);
    })
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

export const UNSENT_TEXT = 'Tin nhắn đã thu hồi';

/** Nội dung gọn của 1 tin (danh sách chat, thông báo trong app, khung trả lời) — cùng một cách gọi ở mọi nơi */
export function messagePreview(m: {
  kind: MessageKind | null;
  body: string | null;
  image_url: string | null;
  deleted_at?: string | null;
}) {
  if (m.deleted_at) return UNSENT_TEXT;
  const body = m.body?.trim() || '';
  if (m.kind === 'bill') return `🧾 ${body || 'Bảng tính tiền'}`;
  if (m.kind === 'wheel') return `🎡 ${body || 'Vòng quay'}`;
  if (m.kind === 'invite') return '🍽️ Rủ đi ăn';
  if (m.kind === 'place') return '📍 Quán ăn';
  if (m.image_url) return body ? `📷 ${body}` : '📷 Ảnh';
  return body;
}

export function previewText(
  c: Pick<Conversation, 'last_body' | 'last_kind' | 'last_post_id' | 'last_image_url' | 'last_at'> & {
    last_deleted?: boolean;
  }
) {
  if (!c.last_at) return 'Chưa có tin nhắn';
  if (c.last_deleted) return UNSENT_TEXT;
  if (c.last_post_id && !c.last_image_url && (!c.last_kind || c.last_kind === 'text')) {
    return `💬 Trả lời ảnh: ${c.last_body ?? ''}`;
  }
  return messagePreview({ kind: c.last_kind, body: c.last_body, image_url: c.last_image_url });
}


// ---------- Bảo mật nhóm: 3 mức + link / QR ----------

export type GroupJoinMode = 'friends' | 'mutual' | 'open';

export type GroupPrivacy = { join_mode: GroupJoinMode; invite_code: string | null; requires_approval: boolean };

const PRIVACY_SQL = 'Server chưa bật bảo mật nhóm: hãy chạy file SQL 20261214000000_privacy_group_modes.sql trong Supabase.';

function privacyError(e: { code?: string; message?: string }) {
  if (e.code === 'PGRST202') return setupError(PRIVACY_SQL);
  return e as Error;
}

export async function fetchGroupPrivacy(conversationId: string): Promise<GroupPrivacy> {
  const { data, error } = await supabase.rpc('get_group_privacy', { conv: conversationId });
  if (error) {
    if (error.code === 'PGRST202') return { join_mode: 'friends', invite_code: null, requires_approval: false };
    throw error;
  }
  const row = ((data ?? []) as GroupPrivacy[])[0];
  return row ? { ...row, requires_approval: !!row.requires_approval } : { join_mode: 'friends', invite_code: null, requires_approval: false };
}

export async function setGroupPrivacy(conversationId: string, mode: GroupJoinMode) {
  const { error } = await supabase.rpc('set_group_privacy', { conv: conversationId, new_mode: mode });
  if (error) throw privacyError(error);
}

export async function resetGroupInvite(conversationId: string): Promise<string> {
  const { data, error } = await supabase.rpc('reset_group_invite', { conv: conversationId });
  if (error) throw privacyError(error);
  return data as string;
}

export type GroupInvitePreview = {
  conversation_id: string;
  name: string | null;
  avatar_url: string | null;
  member_count: number;
  already_member: boolean;
  /** Nhóm duyệt trước: bấm vào chỉ gửi yêu cầu */
  requires_approval?: boolean;
  /** Tôi đã xin vào và đang chờ */
  request_pending?: boolean;
};

export async function previewGroupInvite(code: string): Promise<GroupInvitePreview | null> {
  const { data, error } = await supabase.rpc('group_invite_preview', { code });
  if (error) throw privacyError(error);
  const row = ((data ?? []) as GroupInvitePreview[])[0];
  return row ? { ...row, member_count: Number(row.member_count) } : null;
}

export type JoinResult = { status: 'joined' | 'pending'; conversation_id: string };

export async function joinGroupByCode(code: string): Promise<JoinResult> {
  const { data, error } = await supabase.rpc('join_group_by_code', { code });
  if (error) throw privacyError(error);
  // Server cũ (chưa chạy 20261214010000) trả về thẳng id nhóm
  if (typeof data === 'string') return { status: 'joined', conversation_id: data };
  const row = (Array.isArray(data) ? data[0] : data) as JoinResult;
  return row;
}

export async function setGroupApproval(conversationId: string, required: boolean) {
  const { error } = await supabase.rpc('set_group_approval', { conv: conversationId, required });
  if (error) throw privacyError(error);
}

export type JoinRequest = { id: string; username: string; display_name: string; avatar_url: string | null };

export async function fetchJoinRequests(conversationId: string): Promise<JoinRequest[]> {
  const { data, error } = await supabase.rpc('get_join_requests', { conv: conversationId });
  if (error) {
    if (error.code === 'PGRST202') return [];
    throw error;
  }
  return (data ?? []) as JoinRequest[];
}

export async function resolveJoinRequest(conversationId: string, userId: string, approve: boolean) {
  const { error } = await supabase.rpc('resolve_join_request', { conv: conversationId, requester: userId, approve });
  if (error) throw privacyError(error);
}

/** Link mời vào nhóm (trong mã QR và khi chia sẻ) */
export function groupInviteLink(code: string) {
  return `${WEB_URL}/join/${code}`;
}

/** Lấy mã nhóm từ nội dung QR / link (https://…/join/CODE) */
export function parseGroupCode(data: string): string | null {
  const m = data.trim().match(/join\/([A-Za-z0-9]{6,12})\/?$/);
  return m ? m[1].toUpperCase() : null;
}

/** Bạn của các thành viên khác (nhóm ở mức "bạn chung" / "mở") → thêm được dù chưa là bạn của tôi */
export async function fetchMutualCandidates(conversationId: string) {
  const { data, error } = await supabase.rpc('group_mutual_candidates', { conv: conversationId });
  if (error) {
    if (error.code === 'PGRST202') return [];
    throw error;
  }
  return ((data ?? []) as { id: string; username: string; display_name: string; avatar_url: string | null; mutual_count?: number }[]).map(
    (r) => ({ ...r, mutual_count: Number(r.mutual_count ?? 0) })
  );
}
