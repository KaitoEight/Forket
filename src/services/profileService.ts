import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { WEB_URL } from '../constants/app';
import { friendlyAuthError, requireUserId, signOut, type MyProfile } from '../lib/auth';
import { forgetLastAccount } from '../lib/lastAccount';
import { cleanText } from '../lib/profanity';
import { setupError } from '../lib/setupError';
import { supabase } from '../lib/supabase';
import { readBytes, storagePathFromUrl } from './postService';

export type MyPost = {
  id: string;
  /** Bài video: đây là ảnh bìa */
  image_url: string;
  thumb_url: string | null;
  /** Bài video (Premium); server chưa có cột → không có */
  video_url?: string | null;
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

/** Ảnh check-in của tôi, mới nhất trước. `before` = created_at của ảnh cũ nhất đã có → trang kế tiếp. */
export async function fetchMyPosts(limit = 90, before?: string | null): Promise<MyPost[]> {
  const me = await requireUserId();
  return fetchPostsOf(me, limit, before);
}

const MY_POST_FIELDS = 'id, image_url, thumb_url, video_url, caption, created_at, dish, price, place:places(id, name, lat, lng)';

/**
 * Ảnh check-in của 1 người, mới nhất trước (RLS tự lọc: chỉ thấy khi là bạn bè và họ đang chia sẻ).
 * `before` = created_at của ảnh cũ nhất đã có → tải trang kế tiếp.
 */
export async function fetchPostsOf(userId: string, limit = 90, before?: string | null): Promise<MyPost[]> {
  const query = (fields: string) => {
    let q = supabase.from('posts').select(fields).eq('created_by', userId);
    if (before) q = q.lt('created_at', before);
    return q.order('created_at', { ascending: false }).limit(limit);
  };
  let { data, error } = await query(MY_POST_FIELDS);
  // Chưa chạy SQL Premium (video_url) → bỏ cột đó; vẫn lỗi (chưa có món + giá) → bỏ thêm 2 cột đó
  if (error?.code === '42703') ({ data, error } = await query(MY_POST_FIELDS.replace(' video_url,', '')));
  if (error?.code === '42703') {
    ({ data, error } = await query(MY_POST_FIELDS.replace(' video_url,', '').replace(' dish, price,', '')));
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

/** Ảnh đại diện đang dùng (để xoá file cũ sau khi đổi / gỡ) */
async function currentAvatar(me: string) {
  const { data } = await supabase.from('profiles').select('avatar_url').eq('id', me).maybeSingle();
  return (data as { avatar_url?: string | null } | null)?.avatar_url ?? null;
}

/** Xoá file ảnh đại diện cũ (chỉ file trong thư mục của tôi) → link cũ không mở được nữa */
async function removeAvatarFile(me: string, url: string | null) {
  const path = url ? storagePathFromUrl(url) : null;
  if (!path || !path.startsWith(`avatars/${me}/`)) return;
  const { error } = await supabase.storage.from('photos').remove([path]);
  if (error) console.warn('Không xoá được ảnh đại diện cũ:', error.message);
}

/** Đổi ảnh đại diện của tôi */
export async function uploadAvatar(image: { uri: string; width: number; height: number }) {
  const me = await requireUserId();
  const old = await currentAvatar(me);
  const url = await uploadSquareImage(image, `avatars/${me}/${Date.now()}.jpg`);
  try {
    await updateMyProfile({ avatar_url: url });
  } catch (e) {
    await removeAvatarFile(me, url);
    throw e;
  }
  await removeAvatarFile(me, old);
  return url;
}

export async function removeAvatar() {
  const me = await requireUserId();
  const old = await currentAvatar(me);
  await updateMyProfile({ avatar_url: null });
  await removeAvatarFile(me, old);
}

export async function resetFriendCode(): Promise<string> {
  const { data, error } = await supabase.rpc('reset_friend_code');
  if (error) throw mapMigrationError(error);
  return data as string;
}

export async function changePassword(newPassword: string) {
  if (newPassword.length < 6) throw new Error('Mật khẩu mới cần ít nhất 6 ký tự.');
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw friendlyAuthError(error);
}

// ---------- Xoá tài khoản ----------

const PAGE = 1000;

/** Mọi file trong 1 thư mục của tôi (RLS chỉ cho liệt kê file do chính mình upload), đọc hết từng trang */
async function listMyFolder(bucket: string, folder: string): Promise<string[]> {
  const out: string[] = [];
  for (let offset = 0; ; ) {
    const { data, error } = await supabase.storage.from(bucket).list(folder, { limit: PAGE, offset });
    if (error) {
      // Bucket chưa có (chưa chạy migration Premium) → không có file nào
      if (/not found/i.test(error.message)) return out;
      throw error;
    }
    if (!data?.length) return out;
    // id null = thư mục con (app không tạo thư mục con trong các thư mục này)
    for (const f of data) if (f.id) out.push(`${folder}/${f.name}`);
    offset += data.length;
  }
}

/** Link ảnh của các dòng do tôi tạo, đọc hết từng trang (PostgREST trả tối đa ~1000 dòng mỗi lần) */
async function myImageUrls(table: 'posts' | 'messages', ownerColumn: string, me: string): Promise<string[]> {
  const out: string[] = [];
  for (let from = 0; ; ) {
    const { data, error } = await supabase
      .from(table)
      .select('id, image_url')
      .eq(ownerColumn, me)
      .not('image_url', 'is', null)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    if (!data?.length) return out;
    for (const r of data as { image_url: string | null }[]) if (r.image_url) out.push(r.image_url);
    from += data.length;
  }
}

/** Danh sách file của tôi: ảnh check-in + thumbnail, ảnh chat, ảnh đại diện (cả ảnh cũ), video */
async function collectMyFiles(me: string) {
  const [posts, messages, own, thumbs, avatars, chat, videos] = await Promise.all([
    myImageUrls('posts', 'created_by', me),
    myImageUrls('messages', 'sender_id', me),
    listMyFolder('photos', me),
    listMyFolder('photos', `thumbs/${me}`),
    listMyFolder('photos', `avatars/${me}`),
    listMyFolder('photos', `chat/${me}`),
    listMyFolder('videos', me),
  ]);
  const photos = new Set([...own, ...thumbs, ...avatars, ...chat]);
  // File nằm ngoài các thư mục trên (bài / tin nhắn cũ): lấy từ link trong dữ liệu
  for (const url of posts) {
    const path = storagePathFromUrl(url);
    if (path) {
      photos.add(path);
      photos.add(`thumbs/${path}`);
    }
  }
  for (const url of messages) {
    const path = storagePathFromUrl(url);
    if (path) photos.add(path);
  }
  return { photos: [...photos], videos };
}

/** Xoá theo từng nhóm 100 file, lỗi thì thử lại 1 lần. Trả về số file chưa xoá được. */
async function removeAll(bucket: string, paths: string[]) {
  let failed = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100);
    let { error } = await supabase.storage.from(bucket).remove(batch);
    if (error) ({ error } = await supabase.storage.from(bucket).remove(batch));
    if (error) failed += batch.length;
  }
  return failed;
}

/**
 * Xoá vĩnh viễn tài khoản + toàn bộ dữ liệu (ảnh, đánh giá, tin nhắn).
 * Thứ tự an toàn: gom danh sách file → xoá tài khoản trên server → chỉ khi đã xoá xong mới xoá file.
 * Bước nào trước khi xoá tài khoản lỗi thì dừng, tài khoản và ảnh còn nguyên.
 */
export async function deleteMyAccount() {
  const me = await requireUserId();
  // Lấy token mới (hạn ~1 giờ): xoá tài khoản xong thì không làm mới token được nữa, mà vẫn cần token để dọn file
  const { error: refreshError } = await supabase.auth.refreshSession();
  if (refreshError) throw friendlyAuthError(refreshError);

  // Phải gom TRƯỚC: xoá tài khoản xong thì không còn bài / tin nhắn để biết file nào là của mình
  const files = await collectMyFiles(me);

  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw mapMigrationError(error);

  // Storage chỉ kiểm tra chữ ký token, file vẫn mang owner_id của tôi → token cũ vẫn xoá được
  const failed = (await removeAll('photos', files.photos)) + (await removeAll('videos', files.videos));
  if (failed) console.warn(`Xoá tài khoản: còn ${failed} file chưa xoá được`);

  // Quên tài khoản TRƯỚC khi đăng xuất (màn chào mở ra ngay khi đăng xuất, không được hiện "Chào lại")
  await forgetLastAccount();
  // Dọn widget, push và phiên đăng nhập trên máy này (dữ liệu trên server đã xoá theo tài khoản)
  await signOut();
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
