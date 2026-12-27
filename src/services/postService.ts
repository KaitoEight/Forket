import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { createVideoPlayer } from 'expo-video';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { requireUserId } from '../lib/auth';
import { cleanText } from '../lib/profanity';
import type { Reaction } from './reactionService';
import { deleteReview } from './reviewService';
import { supabase } from '../lib/supabase';

export type Post = {
  id: string;
  /** Video: đây là ảnh bìa (khung hình đầu) */
  image_url: string;
  /** Ảnh nhỏ 240px (lưới ảnh, marker bản đồ); bài cũ / server chưa có cột → không có */
  thumb_url?: string | null;
  /** Bài video (Premium) */
  video_url?: string | null;
  caption: string | null;
  created_at: string;
  /** Món ăn + giá (VND) ghi lúc check-in */
  dish?: string | null;
  price?: number | null;
  place: { id: string; name: string; address: string | null } | null;
  author: { id: string; username: string; display_name: string; avatar_url?: string | null } | null;
  reactions: Reaction[];
};

const POST_FIELDS =
  'id, image_url, thumb_url, video_url, caption, created_at, dish, price, place:places(id, name, address), author:profiles(id, username, display_name, avatar_url), reactions(id, emoji, user_id, user:profiles(display_name, username, avatar_url))';

/** Số ảnh mỗi lần tải Bảng tin (cuộn gần hết thì tải tiếp) */
export const FEED_PAGE_SIZE = 30;

const BUCKET = 'photos';
const VIDEO_BUCKET = 'videos';
const OUTPUT_SIZE = 1080;
/** Ảnh HD cho Premium */
const HD_SIZE = 2048;
const THUMB_SIZE = 240;

// Cắt ảnh vuông ở giữa + thu nhỏ còn 1080px để upload nhanh (Premium: 2048px, nén nhẹ hơn)
export async function squarePhoto(uri: string, width: number, height: number, hd = false) {
  const size = Math.min(width, height);
  const output = Math.min(size, hd ? HD_SIZE : OUTPUT_SIZE);
  const context = ImageManipulator.manipulate(uri)
    .crop({
      originX: Math.round((width - size) / 2),
      originY: Math.round((height - size) / 2),
      width: size,
      height: size,
    })
    .resize({ width: output, height: output });
  const image = await context.renderAsync();
  const result = await image.saveAsync({ compress: hd ? 0.9 : 0.75, format: SaveFormat.JPEG });
  return result.uri;
}

/** Ảnh bìa vuông của video (khung hình đầu) */
export async function videoPoster(videoUri: string) {
  const player = createVideoPlayer(videoUri);
  try {
    const [frame] = await player.generateThumbnailsAsync(0.1, { maxWidth: 1080, maxHeight: 1080 });
    if (!frame) throw new Error('Không lấy được ảnh bìa video.');
    const size = Math.min(frame.width, frame.height);
    const image = await ImageManipulator.manipulate(frame)
      .crop({
        originX: Math.round((frame.width - size) / 2),
        originY: Math.round((frame.height - size) / 2),
        width: size,
        height: size,
      })
      .renderAsync();
    return (await image.saveAsync({ compress: 0.8, format: SaveFormat.JPEG })).uri;
  } finally {
    player.release();
  }
}

// Thumbnail nhỏ dùng làm marker trên bản đồ
async function makeThumb(uri: string) {
  const image = await ImageManipulator.manipulate(uri)
    .resize({ width: THUMB_SIZE, height: THUMB_SIZE })
    .renderAsync();
  return (await image.saveAsync({ compress: 0.6, format: SaveFormat.JPEG })).uri;
}

/** Xoá file tạm trong máy (web không có file tạm: ảnh là blob trong bộ nhớ) */
function deleteLocalFile(uri: string) {
  if (Platform.OS === 'web') return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch (e: any) {
    console.warn('Không xoá được file tạm:', e?.message ?? e);
  }
}

// Đọc file ảnh thành bytes. KHÔNG dùng fetch(file://).arrayBuffer():
// trên Android nó trả về ~14 byte rác → ảnh upload lên bị rỗng.
export async function readBytes(localUri: string) {
  if (Platform.OS === 'web') return (await fetch(localUri)).arrayBuffer();
  return new File(localUri).arrayBuffer();
}

const isMov = (uri: string) => /\.mov$/i.test(uri);

async function uploadVideo(localUri: string, path: string) {
  const body = await readBytes(localUri);
  if (body.byteLength < 1024) throw new Error('Đọc video thất bại. Hãy thử quay lại.');
  const { error } = await supabase.storage
    .from(VIDEO_BUCKET)
    .upload(path, body, { contentType: isMov(localUri) ? 'video/quicktime' : 'video/mp4' });
  if (error) throw error;
  return supabase.storage.from(VIDEO_BUCKET).getPublicUrl(path).data.publicUrl;
}

async function uploadPhoto(localUri: string, path: string) {
  const body = await readBytes(localUri);
  if (body.byteLength < 1024) {
    throw new Error(`Đọc ảnh thất bại (${body.byteLength} byte). Hãy thử chụp lại.`);
  }

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(path, body, { contentType: 'image/jpeg' });
  if (error) throw error;

  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function createPost(input: {
  /** Ảnh (bài video: ảnh bìa) */
  localUri: string;
  /** Bài video (Premium) */
  videoUri?: string | null;
  caption: string;
  placeId: string | null;
  dish?: string;
  /** Giá tiền (VND) */
  price?: number | null;
}): Promise<string | null> {
  const userId = await requireUserId();
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const name = `${userId}/${stamp}.jpg`;
  const videoPath = input.videoUri ? `${userId}/${stamp}.${isMov(input.videoUri) ? 'mov' : 'mp4'}` : null;

  // Gửi hỏng giữa chừng → xoá file đã upload (bucket công khai, để lại là file mồ côi ai cũng tải được)
  const cleanup = async () => {
    await Promise.allSettled([
      supabase.storage.from(BUCKET).remove([name, `thumbs/${name}`]),
      videoPath ? supabase.storage.from(VIDEO_BUCKET).remove([videoPath]) : Promise.resolve(null),
    ]);
  };

  const [image, thumb, video] = await Promise.allSettled([
    uploadPhoto(input.localUri, name),
    // Ảnh nhỏ chỉ là file tạm để upload → xoá khỏi máy ngay sau đó (thành công hay không)
    makeThumb(input.localUri).then(async (uri) => {
      try {
        return await uploadPhoto(uri, `thumbs/${name}`);
      } finally {
        deleteLocalFile(uri);
      }
    }),
    input.videoUri && videoPath ? uploadVideo(input.videoUri, videoPath) : Promise.resolve(null),
  ]);
  if (image.status === 'rejected' || thumb.status === 'rejected' || video.status === 'rejected') {
    await cleanup();
    throw ([image, thumb, video].find((r) => r.status === 'rejected') as PromiseRejectedResult).reason;
  }
  const videoUrl = video.value;

  // Không gửi lat/lng: vị trí đã nằm ở quán (nếu có); toạ độ thô của máy không cần cho ai đọc
  const row = {
    created_by: userId,
    image_url: image.value,
    thumb_url: thumb.value,
    ...(videoUrl ? { video_url: videoUrl } : {}),
    caption: cleanText(input.caption).trim() || null,
    place_id: input.placeId,
    dish: cleanText(input.dish ?? '').trim() || null,
    price: input.price ?? null,
  };
  // Server chưa chạy migration thêm cột (thumb_url, dish, price) → bỏ cột thiếu và lưu tiếp
  let current: Record<string, unknown> = row;
  let { data, error } = await supabase.from('posts').insert(current).select('id').maybeSingle();
  for (let i = 0; i < 3 && error?.code === 'PGRST204'; i++) {
    const missing = error.message.match(/'([a-z_]+)' column/)?.[1];
    if (!missing || !(missing in current)) break;
    const { [missing]: _dropped, ...rest } = current;
    current = rest;
    ({ data, error } = await supabase.from('posts').insert(current).select('id').maybeSingle());
  }
  if (error) {
    // Server từ chối (có mã lỗi: RLS, trigger Premium…) → bài chưa lưu, dọn file.
    // Lỗi mạng (không có mã): bài có thể đã lưu rồi → hỏi lại server, chắc chắn chưa lưu mới dọn.
    const saved = error.code ? false : await postSavedWith(userId, image.value);
    if (saved === false) await cleanup();
    throw error;
  }
  // id của bài vừa đăng (để gắn đánh giá với đúng lần check-in này)
  return (data as { id: string } | null)?.id ?? null;
}

/** Bài với ảnh này đã lưu chưa (null = không hỏi được, VD: vẫn mất mạng) */
async function postSavedWith(userId: string, imageUrl: string): Promise<boolean | null> {
  try {
    const { data, error } = await supabase
      .from('posts')
      .select('id')
      .eq('created_by', userId)
      .eq('image_url', imageUrl)
      .limit(1);
    if (error) return null;
    return (data ?? []).length > 0;
  } catch {
    return null;
  }
}

// Cột thêm bởi các migration sau (thumb_url, video_url: Premium, dish + price: món + giá) → server cũ có thể chưa có
const OPTIONAL_COLUMNS = [' thumb_url,', ' video_url,', ' dish, price,'];
/** Bỏ cột mà server báo thiếu (lỗi 42703 "column posts.video_url does not exist"); không đọc được tên → bỏ hết cột tuỳ chọn */
function withoutMissingColumn(fields: string, message: string | undefined) {
  const column = message?.match(/column [a-z_]+\.([a-z_]+) does not exist/)?.[1];
  const target = column ? OPTIONAL_COLUMNS.find((c) => c.includes(` ${column},`)) : null;
  if (target && fields.includes(target)) return fields.replace(target, '');
  return OPTIONAL_COLUMNS.reduce((f, c) => f.replace(c, ''), fields);
}
// Dùng khi chưa chạy migration chat/reactions (chưa có bảng reactions)
const withoutReactions = (fields: string) => fields.replace(/, reactions\(.*\)$/, '');

function normalize(row: any): Post {
  return { ...row, reactions: row.reactions ?? [] } as Post;
}

/** Chạy query với POST_FIELDS; server thiếu cột / bảng reactions → bỏ phần thiếu rồi chạy lại */
async function selectPosts<T>(
  build: (fields: string) => PromiseLike<{ data: T; error: { code?: string; message?: string } | null }>
) {
  let fields = POST_FIELDS;
  let res = await build(fields);
  for (let i = 0; i < 4 && res.error; i++) {
    let next = fields;
    if (res.error.code === '42703') next = withoutMissingColumn(fields, res.error.message);
    else if (res.error.code === 'PGRST200') next = withoutReactions(fields);
    if (next === fields) break;
    fields = next;
    res = await build(fields);
  }
  if (res.error) throw res.error;
  return res.data;
}

/**
 * 1 trang Bảng tin, mới nhất trước. `before` = created_at của ảnh cũ nhất đã có → tải trang kế tiếp.
 * `authorId` → chỉ ảnh của 1 người (lọc trên server, cùng cách chia trang).
 */
export async function fetchPosts(before?: string | null, opts?: { authorId?: string | null }): Promise<Post[]> {
  const authorId = opts?.authorId ?? null;
  const data = await selectPosts((fields) => {
    let query = supabase.from('posts').select(fields);
    if (authorId) query = query.eq('created_by', authorId);
    if (before) query = query.lt('created_at', before);
    return query.order('created_at', { ascending: false }).limit(FEED_PAGE_SIZE);
  });
  return ((data ?? []) as unknown[]).map(normalize);
}

/**
 * Gộp trang đầu vừa tải lại vào Bảng tin. Trong khoảng thời gian trang đó phủ, server là đúng
 * → bỏ ảnh đã bị xoá / của người đã huỷ kết bạn / tắt chia sẻ. Ảnh cũ hơn (đã tải thêm) giữ nguyên.
 */
export function applyFirstPage(current: Post[], page: Post[]) {
  const oldest = page[page.length - 1]?.created_at;
  const complete = page.length < FEED_PAGE_SIZE;
  const kept = complete || !oldest ? [] : current.filter((p) => p.created_at < oldest);
  return mergePosts(kept, page);
}

export async function fetchPostById(id: string): Promise<Post | null> {
  const data = await selectPosts((fields) =>
    supabase.from('posts').select(fields).eq('id', id).maybeSingle()
  );
  return data ? normalize(data) : null;
}

/** Lắng nghe bài đăng mới của mọi người (Supabase Realtime). Trả về hàm huỷ. */
export function subscribeToNewPosts(onPost: (post: Post) => void) {
  const channel = supabase
    .channel(`posts-feed-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'posts' }, (payload) => {
      const id = (payload.new as { id?: string }).id;
      if (!id) return;
      // Payload realtime không có thông tin quán (join) → tải lại đầy đủ
      fetchPostById(id)
        .then((post) => post && onPost(post))
        .catch((e) => console.warn('Không tải được bài mới:', e));
    })
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}

/** Đường dẫn file trong bucket từ public URL (…/object/public/photos/<path>) */
export function storagePathFromUrl(url: string, bucket = BUCKET) {
  const marker = `/object/public/${bucket}/`;
  const i = url.indexOf(marker);
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length).split('?')[0]);
}

/**
 * Xoá ảnh của tôi: xoá bài đăng (cảm xúc tự xoá theo), rồi dọn file ảnh + thumbnail + video.
 * Đường dẫn file lấy từ chính dòng vừa xoá trên server (object nơi gọi có thể thiếu video_url).
 */
export async function deletePost(post: { id: string }) {
  const remove = (fields: string) => supabase.from('posts').delete().eq('id', post.id).select(fields);
  let { data, error } = await remove('id, image_url, video_url');
  // Server chưa có cột video_url → câu lệnh lỗi (chưa xoá gì) → xoá lại không kèm cột đó
  if (error?.code === '42703') ({ data, error } = await remove('id, image_url'));
  if (error) throw error;
  const row = (data as unknown as { image_url: string | null; video_url?: string | null }[] | null)?.[0];
  if (!row) throw new Error('Không xoá được: ảnh này không phải của bạn hoặc đã bị xoá.');

  // Dọn file trong Storage (lỗi ở bước này không ảnh hưởng — bài đã bị xoá)
  const path = row.image_url ? storagePathFromUrl(row.image_url) : null;
  if (path) {
    const { error: removeError } = await supabase.storage.from(BUCKET).remove([path, `thumbs/${path}`]);
    if (removeError) console.warn('Không xoá được file ảnh:', removeError.message);
  }
  const videoPath = row.video_url ? storagePathFromUrl(row.video_url, VIDEO_BUCKET) : null;
  if (videoPath) {
    const { error: removeError } = await supabase.storage.from(VIDEO_BUCKET).remove([videoPath]);
    if (removeError) console.warn('Không xoá được file video:', removeError.message);
  }
}

/** Nội dung hộp xác nhận xoá ảnh + các đánh giá của tôi sẽ bị xoá theo */
export type PostDeletePlan = {
  reviews: { id: string; place_id: string }[];
  title: string;
  message: string;
  confirmText: string;
};

type ReviewRef = { id: string; place_id: string };

/**
 * Hỏi server trước khi xoá ảnh (không dựa vào danh sách đang tải, vốn bị cắt bớt):
 * - Ảnh cuối của tôi ở quán + tôi có đánh giá quán đó → xoá luôn mọi đánh giá của tôi ở quán
 *   (nếu không, quán vẫn hiện sao trên bản đồ).
 * - Ảnh có đánh giá gắn riêng với món đó → xoá luôn đánh giá ấy (món không còn thì đánh giá món cũng hết nghĩa).
 * Bảng tin và Hồ sơ dùng chung → cùng lời nhắc, cùng kết quả.
 */
export async function planPostDelete(post: {
  id: string;
  place?: { id: string; name: string } | null;
}): Promise<PostDeletePlan> {
  const me = await requireUserId();
  const place = post.place ?? null;
  const [others, atPlace, linked] = await Promise.all([
    place
      ? supabase
          .from('posts')
          .select('id', { count: 'exact', head: true })
          .eq('created_by', me)
          .eq('place_id', place.id)
          .neq('id', post.id)
      : null,
    place ? supabase.from('reviews').select('id, place_id').eq('user_id', me).eq('place_id', place.id) : null,
    supabase.from('reviews').select('id, place_id').eq('user_id', me).eq('post_id', post.id),
  ]);
  if (others?.error) throw others.error;
  if (atPlace?.error) throw atPlace.error;
  // Server chưa có cột reviews.post_id → chưa có đánh giá gắn món
  if (linked.error && linked.error.code !== '42703') throw linked.error;

  const placeReviews = (atPlace?.data ?? []) as ReviewRef[];
  const linkedReviews = linked.error ? [] : ((linked.data ?? []) as ReviewRef[]);
  if (place && others?.count === 0 && placeReviews.length > 0) {
    return {
      reviews: placeReviews,
      title: 'Xoá ảnh?',
      message: `Đây là ảnh cuối của bạn ở ${place.name}. Đánh giá của bạn về quán này cũng sẽ bị xoá.`,
      confirmText: 'Xoá ảnh và đánh giá',
    };
  }
  if (linkedReviews.length > 0) {
    return {
      reviews: linkedReviews,
      title: 'Xoá ảnh?',
      message: 'Đánh giá bạn đã gắn với món này cũng sẽ bị xoá.',
      confirmText: 'Xoá ảnh và đánh giá',
    };
  }
  return {
    reviews: [],
    title: 'Xoá ảnh?',
    message: 'Ảnh, lời nhắn và cảm xúc trên ảnh sẽ bị xoá vĩnh viễn.',
    confirmText: 'Xoá',
  };
}

/**
 * Xoá ảnh theo kế hoạch đã xác nhận. Ném lỗi chỉ khi chưa xoá được ảnh.
 * Đánh giá xoá hỏng không làm hỏng việc xoá ảnh → trả về để nơi gọi cập nhật / báo.
 */
export async function deletePostWithReviews(post: { id: string }, plan: PostDeletePlan | null) {
  await deletePost(post);
  const reviews = plan?.reviews ?? [];
  const results = await Promise.allSettled(reviews.map((r) => deleteReview(r.id, r.place_id)));
  const deletedReviewIds = reviews.filter((_, i) => results[i].status === 'fulfilled').map((r) => r.id);
  return { deletedReviewIds, failedReviews: reviews.length - deletedReviewIds.length };
}

/** Tổng số check-in và số quán đã đi của tôi (đếm trên server, không bị giới hạn như lưới ảnh) */
export async function fetchMyCheckInStats(): Promise<{ posts: number; places: number }> {
  const me = await requireUserId();
  const places = new Set<string>();
  let total = 0;
  let from = 0;
  // Server trả tối đa ~1000 dòng mỗi lần → đọc place_id theo từng đoạn
  for (let round = 0; round < 50; round++) {
    const { data, error, count } = await supabase
      .from('posts')
      .select('place_id', from === 0 ? { count: 'exact' as const } : undefined)
      .eq('created_by', me)
      .order('id')
      .range(from, from + 999);
    if (error) throw error;
    const rows = (data ?? []) as { place_id: string | null }[];
    if (from === 0) total = count ?? rows.length;
    for (const r of rows) if (r.place_id) places.add(r.place_id);
    from += rows.length;
    if (rows.length === 0 || from >= total) break;
  }
  return { posts: total, places: places.size };
}

// ---------- Ảnh đã báo cáo: ẩn khỏi Bảng tin của tôi (nhớ cả khi mở lại app) ----------

const HIDDEN_KEY = 'forket.hiddenPosts';
const HIDDEN_MAX = 300;

async function hiddenKey() {
  return `${HIDDEN_KEY}.${await requireUserId()}`;
}

export async function loadHiddenPostIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(await hiddenKey());
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function hidePostForMe(postId: string) {
  try {
    const list = await loadHiddenPostIds();
    if (list.includes(postId)) return;
    await AsyncStorage.setItem(await hiddenKey(), JSON.stringify([...list, postId].slice(-HIDDEN_MAX)));
  } catch (e: any) {
    console.warn('Không lưu được ảnh đã ẩn:', e?.message ?? e);
  }
}

/** Lắng nghe bài đăng bị xoá (để gỡ khỏi Bảng tin của bạn bè ngay). Trả về hàm huỷ. */
export function subscribeToDeletedPosts(onDeleted: (postId: string) => void) {
  const channel = supabase
    .channel(`posts-deleted-${Math.random().toString(36).slice(2)}`)
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'posts' }, (payload) => {
      const id = (payload.old as { id?: string }).id;
      if (id) onDeleted(id);
    })
    .subscribe();
  return () => {
    supabase.removeChannel(channel);
  };
}

/** Gộp danh sách mới vào danh sách cũ, không trùng, mới nhất lên đầu */
export function mergePosts(current: Post[], incoming: Post[]) {
  const byId = new Map(current.map((p) => [p.id, p]));
  for (const p of incoming) byId.set(p.id, p);
  return [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Ảnh của 1 quán (kèm người chụp) — để hiện trên thẻ quán và xem toàn màn hình */
export type PlacePhoto = {
  id: string;
  image_url: string;
  thumb_url?: string | null;
  caption: string | null;
  created_at: string;
  dish?: string | null;
  price?: number | null;
  author: { id: string; username: string; display_name: string; avatar_url: string | null } | null;
};

export async function fetchPostsByPlace(placeId: string, limit = 30): Promise<PlacePhoto[]> {
  const query = (fields: string) =>
    supabase.from('posts').select(fields).eq('place_id', placeId).order('created_at', { ascending: false }).limit(limit);
  const fields =
    'id, image_url, thumb_url, caption, created_at, dish, price, author:profiles(id, username, display_name, avatar_url)';
  let { data, error } = await query(fields);
  if (error?.code === '42703') ({ data, error } = await query(fields.replace(' dish, price,', '')));
  if (error) throw error;
  return (data ?? []) as unknown as PlacePhoto[];
}

// Đồng hồ dùng chung (đổi mỗi phút) cho nhãn thời gian "5 phút", "2 giờ"… khi màn hình mở lâu
const minuteListeners = new Set<() => void>();
let minuteTimer: ReturnType<typeof setInterval> | null = null;
let tickedMinute = 0;
const currentMinute = () => Math.floor(Date.now() / 60000);

function subscribeMinute(listener: () => void) {
  minuteListeners.add(listener);
  if (!minuteTimer) {
    tickedMinute = currentMinute();
    minuteTimer = setInterval(() => {
      const next = currentMinute();
      if (next === tickedMinute) return;
      tickedMinute = next;
      minuteListeners.forEach((l) => l());
    }, 15000);
  }
  return () => {
    minuteListeners.delete(listener);
    if (minuteListeners.size === 0 && minuteTimer) {
      clearInterval(minuteTimer);
      minuteTimer = null;
    }
  };
}

/**
 * "Bây giờ" (ms, theo phút), đổi mỗi phút và vẽ lại component → truyền vào timeAgo(iso, now).
 * Phải truyền `now` vào: React Compiler nhớ kết quả timeAgo(iso) theo iso, gọi lại cũng không đổi nhãn.
 */
export function useMinuteNow() {
  return useSyncExternalStore(subscribeMinute, currentMinute, currentMinute) * 60000;
}

export function timeAgo(iso: string, now = Date.now()) {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'vừa xong';
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ngày`;
  return new Date(iso).toLocaleDateString('vi-VN');
}
