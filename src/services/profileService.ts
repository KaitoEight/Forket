import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { WEB_URL } from '../constants/app';
import { requireUserId, type MyProfile } from '../lib/auth';
import { cleanText } from '../lib/profanity';
import { setupError } from '../lib/setupError';
import { supabase } from '../lib/supabase';
import { readBytes, storagePathFromUrl } from './postService';

export type MyPost = {
  id: string;
  image_url: string;
  thumb_url: string | null;
  caption: string | null;
  created_at: string;
  dish?: string | null;
  price?: number | null;
  place: { id: string; name: string; lat: number; lng: number } | null;
};

export type MyReview = {
  id: string;
  rating: number;
  comment: string | null;
  updated_at: string;
  /** Lần check-in (món) mà đánh giá này gắn vào */
  post_id?: string | null;
  place: { id: string; name: string; lat: number; lng: number } | null;
};

export async function fetchMyPosts(limit = 90): Promise<MyPost[]> {
  const me = await requireUserId();
  return fetchPostsOf(me, limit);
}

/** Ảnh check-in của 1 người (RLS tự lọc: chỉ thấy khi là bạn bè và họ đang chia sẻ) */
export async function fetchPostsOf(userId: string, limit = 90): Promise<MyPost[]> {
  const query = (fields: string) =>
    supabase
      .from('posts')
      .select(fields)
      .eq('created_by', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
  let { data, error } = await query(
    'id, image_url, thumb_url, caption, created_at, dish, price, place:places(id, name, lat, lng)'
  );
  // Chưa chạy SQL món + giá → bỏ 2 cột đó
  if (error?.code === '42703') {
    ({ data, error } = await query('id, image_url, thumb_url, caption, created_at, place:places(id, name, lat, lng)'));
  }
  if (error) throw error;
  return (data ?? []) as unknown as MyPost[];
}

export async function fetchMyReviews(): Promise<MyReview[]> {
  const me = await requireUserId();
  const query = (fields: string) =>
    supabase.from('reviews').select(fields).eq('user_id', me).order('updated_at', { ascending: false }).limit(100);
  let { data, error } = await query('id, rating, comment, updated_at, post_id, place:places(id, name, lat, lng)');
  // Server chưa chạy 20261215020000_review_post_link.sql → chưa có cột post_id
  if (error?.code === '42703') {
    ({ data, error } = await query('id, rating, comment, updated_at, place:places(id, name, lat, lng)'));
  }
  if (error) throw error;
  return (data ?? []) as unknown as MyReview[];
}

export async function countFriends() {
  const { count, error } = await supabase
    .from('friendships')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'accepted');
  if (error) throw error;
  return count ?? 0;
}

// ---------- Quán đã đi (gom từ ảnh check-in) ----------

export type VisitedPlace = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  visits: number;
  lastVisit: string;
  cover: string | null;
};

/** Gom ảnh check-in theo quán: số lần đi, lần gần nhất, ảnh mới nhất */
export function groupVisits(posts: MyPost[]): VisitedPlace[] {
  const map = new Map<string, VisitedPlace>();
  for (const p of posts) {
    if (!p.place) continue;
    const cur = map.get(p.place.id);
    if (cur) {
      cur.visits++;
      if (p.created_at > cur.lastVisit) {
        cur.lastVisit = p.created_at;
        cur.cover = p.thumb_url ?? p.image_url;
      }
    } else {
      map.set(p.place.id, {
        id: p.place.id,
        name: p.place.name,
        lat: Number(p.place.lat),
        lng: Number(p.place.lng),
        visits: 1,
        lastVisit: p.created_at,
        cover: p.thumb_url ?? p.image_url,
      });
    }
  }
  return [...map.values()].sort((a, b) => b.lastVisit.localeCompare(a.lastVisit));
}

// ---------- Sửa hồ sơ ----------

function mapMigrationError(e: { code?: string; message?: string }) {
  if (e.code === '42703' || e.code === 'PGRST204' || e.code === 'PGRST202') {
    return setupError(
      'Server chưa bật tính năng này: hãy chạy file SQL 20261112000000_profile_privacy.sql trong Supabase.'
    );
  }
  return e as Error;
}

export async function updateMyProfile(
  patch: Partial<Pick<MyProfile, 'display_name' | 'bio' | 'share_activity' | 'discoverable' | 'avatar_url'>>
) {
  const me = await requireUserId();
  const row: Record<string, unknown> = { ...patch };
  if (typeof patch.display_name === 'string') {
    const name = cleanText(patch.display_name).trim();
    if (name.length < 1 || name.length > 40) throw new Error('Tên hiển thị 1–40 ký tự.');
    row.display_name = name;
  }
  if (patch.bio !== undefined) {
    const bio = cleanText(patch.bio ?? '').trim();
    if (bio.length > 150) throw new Error('Bio tối đa 150 ký tự.');
    row.bio = bio || null;
  }
  const { error } = await supabase.from('profiles').update(row).eq('id', me);
  if (error) throw mapMigrationError(error);
}

const AVATAR_SIZE = 400;

/** Cắt giữa thành ảnh vuông 400px rồi upload lên bucket photos → trả về public URL */
export async function uploadSquareImage(image: { uri: string; width: number; height: number }, path: string) {
  const size = Math.min(image.width, image.height);
  const rendered = await ImageManipulator.manipulate(image.uri)
    .crop({
      originX: Math.round((image.width - size) / 2),
      originY: Math.round((image.height - size) / 2),
      width: size,
      height: size,
    })
    .resize({ width: AVATAR_SIZE, height: AVATAR_SIZE })
    .renderAsync();
  const saved = await rendered.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });

  const bytes = await readBytes(saved.uri);
  if (bytes.byteLength < 1024) throw new Error('Đọc ảnh thất bại, thử lại nhé.');
  const { error } = await supabase.storage.from('photos').upload(path, bytes, { contentType: 'image/jpeg' });
  if (error) throw error;
  return supabase.storage.from('photos').getPublicUrl(path).data.publicUrl;
}

/** Đổi ảnh đại diện của tôi */
export async function uploadAvatar(image: { uri: string; width: number; height: number }) {
  const me = await requireUserId();
  const url = await uploadSquareImage(image, `avatars/${me}/${Date.now()}.jpg`);
  await updateMyProfile({ avatar_url: url });
  return url;
}

export async function removeAvatar() {
  await updateMyProfile({ avatar_url: null });
}

export async function resetFriendCode(): Promise<string> {
  const { data, error } = await supabase.rpc('reset_friend_code');
  if (error) throw mapMigrationError(error);
  return data as string;
}

export async function changePassword(newPassword: string) {
  if (newPassword.length < 6) throw new Error('Mật khẩu mới cần ít nhất 6 ký tự.');
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) {
    if (error.message.includes('different from the old')) throw new Error('Mật khẩu mới phải khác mật khẩu cũ.');
    throw new Error(error.message);
  }
}

/**
 * Xoá file ảnh của tôi trong Storage: ảnh check-in + thumbnail, ảnh gửi trong chat, ảnh đại diện (cả ảnh cũ).
 * Phải chạy TRƯỚC khi xoá tài khoản (sau đó không còn bài / tin nhắn để biết file nào là của mình).
 * Lỗi thì bỏ qua: việc chính là xoá tài khoản.
 */
async function deleteMyFiles(me: string) {
  try {
    const [posts, messages, profile, avatars] = await Promise.all([
      supabase.from('posts').select('image_url').eq('created_by', me),
      supabase.from('messages').select('image_url').eq('sender_id', me).not('image_url', 'is', null),
      supabase.from('profiles').select('avatar_url').eq('id', me).maybeSingle(),
      supabase.storage.from('photos').list(`avatars/${me}`, { limit: 1000 }),
    ]);
    const paths = new Set<string>();
    for (const p of posts.data ?? []) {
      const path = p.image_url ? storagePathFromUrl(p.image_url) : null;
      if (path) {
        paths.add(path);
        paths.add(`thumbs/${path}`);
      }
    }
    for (const m of messages.data ?? []) {
      const path = m.image_url ? storagePathFromUrl(m.image_url) : null;
      if (path) paths.add(path);
    }
    const avatar = profile.data?.avatar_url ? storagePathFromUrl(profile.data.avatar_url) : null;
    if (avatar) paths.add(avatar);
    for (const f of avatars.data ?? []) paths.add(`avatars/${me}/${f.name}`);

    const all = [...paths];
    for (let i = 0; i < all.length; i += 100) {
      const { error } = await supabase.storage.from('photos').remove(all.slice(i, i + 100));
      if (error) console.warn('Không xoá được một số ảnh:', error.message);
    }
    // Video (Premium): mọi file nằm trong thư mục videos/<id của tôi>
    const videos = await supabase.storage.from('videos').list(me, { limit: 1000 });
    const videoPaths = (videos.data ?? []).map((f) => `${me}/${f.name}`);
    for (let i = 0; i < videoPaths.length; i += 100) {
      const { error } = await supabase.storage.from('videos').remove(videoPaths.slice(i, i + 100));
      if (error) console.warn('Không xoá được một số video:', error.message);
    }
  } catch (e: any) {
    console.warn('Không dọn được ảnh:', e?.message ?? e);
  }
}

/** Xoá vĩnh viễn tài khoản + toàn bộ dữ liệu (ảnh, đánh giá, tin nhắn) */
export async function deleteMyAccount() {
  const me = await requireUserId();
  await deleteMyFiles(me);
  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw mapMigrationError(error);
  await supabase.auth.signOut();
}

/**
 * Link mời kết bạn (trong mã QR và khi chia sẻ). Dùng link web vì link forket:// không bấm được trong
 * Zalo / Messenger và không mở được khi người nhận chưa cài app.
 */
export function friendLink(code: string) {
  return `${WEB_URL}/add/${code}`;
}

/** Lấy mã kết bạn từ nội dung QR (link https://…/add/CODE, forket://add/CODE hoặc chỉ mã) */
export function parseFriendCode(data: string): string | null {
  const t = data.trim();
  const m = t.match(/add\/([A-Za-z0-9]{6,12})\/?$/) ?? t.match(/^([A-Za-z0-9]{6,12})$/);
  return m ? m[1].toUpperCase() : null;
}
