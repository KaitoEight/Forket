import type { Session } from '@supabase/supabase-js';
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { saveLastAccount } from './lastAccount';
import { clearMapCache } from './mapCache';
import { cleanText, hasProfanity } from './profanity';
import { unregisterPush } from './push';
import { clearWidget } from './widget';
import { GENERIC_ERROR, setupError } from './setupError';
import { supabase } from './supabase';

/** Thông tin công khai tối thiểu của 1 người dùng */
export type Profile = {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio?: string | null;
};

/** Hồ sơ của chính tôi (thêm các cài đặt riêng tư) */
export type MyProfile = Profile & {
  bio: string | null;
  share_activity: boolean;
  discoverable: 'everyone' | 'qr_only';
  friend_code: string | null;
  /** Hết hạn Premium (null = chưa có) */
  premium_until: string | null;
};

type AuthState = {
  session: Session | null;
  profile: MyProfile | null;
  /** true cho tới khi đọc xong phiên đăng nhập đã lưu */
  loading: boolean;
  /** Tải lại hồ sơ (sau khi sửa tên, bio, cài đặt…). Lỗi thì giữ hồ sơ cũ. */
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthState>({
  session: null,
  profile: null,
  loading: true,
  refreshProfile: async () => {},
});

// Đọc thẳng bảng profiles khi server chưa có RPC get_my_profile; thiếu cột (chưa chạy migration) thì bớt dần
const FIELD_SETS = [
  'id, username, display_name, avatar_url, bio, share_activity, discoverable, friend_code, premium_until',
  'id, username, display_name, avatar_url, bio, share_activity, discoverable, friend_code',
  'id, username, display_name, avatar_url',
];

function toMyProfile(d: Partial<MyProfile>): MyProfile {
  return {
    id: d.id!,
    username: d.username!,
    display_name: d.display_name!,
    avatar_url: d.avatar_url ?? null,
    bio: d.bio ?? null,
    share_activity: d.share_activity ?? true,
    discoverable: d.discoverable ?? 'everyone',
    friend_code: d.friend_code ?? null,
    premium_until: d.premium_until ?? null,
  };
}

/**
 * Hồ sơ của tôi: null nếu chưa có hồ sơ, NÉM LỖI nếu không tải được (mất mạng…) để nơi gọi thử lại.
 * Các cột riêng tư (friend_code, discoverable, premium_until) chỉ đọc được qua RPC get_my_profile;
 * server chưa có RPC này (PGRST202) thì đọc thẳng bảng như trước.
 */
export async function fetchMyProfile(userId: string): Promise<MyProfile | null> {
  const rpc = await supabase.rpc('get_my_profile');
  if (!rpc.error) {
    // Hàm trả về dạng bảng → mảng 1 dòng
    const rows = (Array.isArray(rpc.data) ? rpc.data : rpc.data ? [rpc.data] : []) as Partial<MyProfile>[];
    return rows[0] ? toMyProfile(rows[0]) : null;
  }
  if (rpc.error.code !== 'PGRST202') throw rpc.error;
  for (const fields of FIELD_SETS) {
    const res = await supabase.from('profiles').select(fields).eq('id', userId).maybeSingle();
    if (res.error?.code === '42703') continue;
    if (res.error) throw res.error;
    return res.data ? toMyProfile(res.data as unknown as Partial<MyProfile>) : null;
  }
  return null;
}

/** Mạng chậm lúc mở app: chờ hồ sơ tối đa chừng này rồi vào app luôn (hồ sơ tải xong sẽ tự hiện) */
const PROFILE_WAIT_MS = 4000;
/** Tải hồ sơ lỗi → thử lại sau các khoảng này (và mỗi lần quay lại app) */
const RETRY_DELAYS_MS = [3000, 10000, 30000];

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [loading, setLoading] = useState(true);
  // Lượt tải mới nhất (kết quả của lượt cũ về muộn thì bỏ), id hồ sơ đã tải xong, lượt gần nhất có lỗi không
  const seq = useRef(0);
  const loadedId = useRef<string | null>(null);
  const failed = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async function run(s: Session | null, attempt = 0): Promise<void> {
    const mine = ++seq.current;
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    if (!s) {
      loadedId.current = null;
      failed.current = false;
      setProfile(null);
      return;
    }
    try {
      const p = await fetchMyProfile(s.user.id);
      if (mine !== seq.current) return;
      failed.current = false;
      loadedId.current = s.user.id;
      setProfile(p);
      // Nhớ tài khoản này để lần sau đăng xuất hiện màn "Chào lại"
      if (s.user.email && p) {
        saveLastAccount({
          email: s.user.email,
          username: p.username,
          display_name: p.display_name,
          avatar_url: p.avatar_url,
        });
      }
    } catch (e: any) {
      if (mine !== seq.current) return;
      console.warn('Không tải được hồ sơ:', e?.message ?? e);
      failed.current = true;
      // Không để lại hồ sơ của tài khoản khác
      if (loadedId.current !== s.user.id) setProfile(null);
      if (attempt < RETRY_DELAYS_MS.length) {
        retryTimer.current = setTimeout(() => run(s, attempt + 1), RETRY_DELAYS_MS[attempt]);
      }
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) await load(data.session);
  }, [load]);

  useEffect(() => {
    let cancelled = false;

    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      await Promise.race([load(data.session), new Promise((r) => setTimeout(r, PROFILE_WAIT_MS))]);
      if (!cancelled) setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      // INITIAL_SESSION: đã tải ở trên. TOKEN_REFRESHED: chỉ đổi token, hồ sơ giữ nguyên.
      // SIGNED_IN của chính tài khoản đang dùng (xác nhận lại mật khẩu, web quay lại tab): hồ sơ đã có.
      if (!failed.current) {
        if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') return;
        if (event === 'SIGNED_IN' && s && loadedId.current === s.user.id) return;
      }
      // Không await trong callback của Supabase (tránh deadlock) → chạy sau
      setTimeout(() => load(s), 0);
    });

    // Quay lại app mà hồ sơ còn đang lỗi → thử lại
    const appState = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !failed.current) return;
      supabase.auth.getSession().then(({ data }) => {
        if (data.session && failed.current) load(data.session);
      });
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
      appState.remove();
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, [load]);

  return (
    <AuthContext value={{ session, profile, loading, refreshProfile }}>{children}</AuthContext>
  );
}

export function useAuth() {
  return use(AuthContext);
}

/** Id người dùng đang đăng nhập (ném lỗi nếu chưa đăng nhập) */
export async function requireUserId() {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('Bạn cần đăng nhập lại.');
  return id;
}

// ---------- Đăng ký / đăng nhập ----------

/** Ô nhập bị lỗi (để màn đăng nhập / đăng ký báo ngay dưới ô đó) */
export type AuthField = 'email' | 'password' | 'username';

function fieldError(message: string, field: AuthField) {
  return Object.assign(new Error(message), { field });
}

export function authErrorField(e: unknown): AuthField | undefined {
  const f = (e as { field?: unknown } | null)?.field;
  return f === 'email' || f === 'password' || f === 'username' ? f : undefined;
}

/** Đổi lỗi kỹ thuật của Supabase thành lời nhắn dễ hiểu */
export function friendlyAuthError(e: { message?: string; code?: string; status?: number }): Error {
  const msg = e.message ?? '';
  if (e.code === 'PGRST202' || e.code === 'PGRST205' || msg.includes('schema cache')) {
    return setupError(
      'Server chưa được cài đặt tài khoản: hãy chạy file SQL 20261110030000_accounts_friends_reviews.sql trong Supabase.'
    );
  }
  if (msg.includes('Database error saving new user')) {
    return setupError('Không tạo được hồ sơ người dùng. Kiểm tra lại file SQL tài khoản đã chạy đủ chưa.');
  }
  if (msg.includes('rate limit') || e.status === 429) {
    return new Error('Bạn thao tác hơi nhanh, đợi một lát rồi thử lại nhé.');
  }
  if (msg.includes('already registered') || msg.includes('already been registered')) {
    return fieldError('Email này đã có tài khoản. Chuyển sang Đăng nhập nhé.', 'email');
  }
  if (msg.includes('Invalid login')) return fieldError('Sai email hoặc mật khẩu.', 'password');
  if (msg.includes('Email not confirmed')) return fieldError('Email chưa được xác nhận.', 'email');
  if (msg.includes('valid email') || msg.includes('invalid format')) {
    return fieldError('Email không hợp lệ.', 'email');
  }
  if (msg.includes('Password should be') || e.code === 'weak_password') {
    return fieldError('Mật khẩu quá yếu, cần ít nhất 6 ký tự.', 'password');
  }
  if (msg.includes('Token has expired or is invalid') || msg.includes('otp_expired')) {
    return new Error('Mã không đúng hoặc đã hết hạn.');
  }
  if (msg.includes('security purposes')) return new Error('Đợi 1 phút rồi gửi lại mã nhé.');
  // SMTP mặc định của Supabase chỉ gửi được tới email thành viên team (xem README → Trước khi phát hành)
  if (msg.includes('not authorized') || e.code === 'email_address_not_authorized') {
    return setupError('Supabase chưa cấu hình SMTP riêng nên chưa gửi được email: xem README → Trước khi phát hành.');
  }
  if (msg.includes('different from the old') || e.code === 'same_password') {
    return fieldError('Mật khẩu mới phải khác mật khẩu cũ.', 'password');
  }
  // Bật "Secure password change" trên Supabase: phiên đăng nhập đã cũ thì phải đăng nhập lại
  if (msg.includes('reauthentication') || e.code === 'reauthentication_needed') {
    return new Error('Cần đăng nhập lại để đổi mật khẩu.');
  }
  if (msg.includes('Network request failed') || msg.includes('Failed to fetch')) {
    return new Error('Không có kết nối mạng.');
  }
  return new Error(msg || GENERIC_ERROR);
}

export const USERNAME_RULE = /^[a-z0-9_.]{3,20}$/;

/** Username còn trống không (null = không kiểm tra được) */
export async function isUsernameAvailable(name: string): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('is_username_available', { name });
  return error ? null : !!data;
}

export async function signUp(input: {
  email: string;
  password: string;
  username: string;
  displayName: string;
}) {
  const username = input.username.trim().toLowerCase();
  if (!USERNAME_RULE.test(username)) {
    throw fieldError('Username 3–20 ký tự, chỉ gồm chữ thường không dấu, số, "_" hoặc ".".', 'username');
  }
  if (hasProfanity(username)) throw fieldError('Username này không dùng được, chọn tên khác nhé.', 'username');
  const taken = fieldError(`@${username} đã có người dùng, chọn tên khác nhé.`, 'username');

  const { data: available, error: checkError } = await supabase.rpc('is_username_available', {
    name: username,
  });
  if (checkError) throw friendlyAuthError(checkError);
  if (!available) throw taken;

  const { data, error } = await supabase.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: { data: { username, display_name: cleanText(input.displayName).trim() || username } },
  });
  if (error) {
    // Có người vừa lấy mất username giữa lúc kiểm tra và lúc tạo tài khoản → trigger tạo hồ sơ báo lỗi
    if (error.message.includes('Database error saving new user') && (await isUsernameAvailable(username)) === false) {
      throw taken;
    }
    throw friendlyAuthError(error);
  }
  // Nếu Supabase còn bật "Confirm email" thì chưa có phiên đăng nhập ngay
  return { needsEmailConfirm: !data.session };
}

export async function signIn(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw friendlyAuthError(error);
}

/** Xác nhận mật khẩu của tài khoản đang đăng nhập (trước khi xoá tài khoản / đổi mật khẩu) */
export async function verifyPassword(password: string) {
  const { data } = await supabase.auth.getSession();
  const email = data.session?.user.email;
  if (!email) throw new Error('Bạn cần đăng nhập lại.');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.message.includes('Invalid login')) throw new Error('Sai mật khẩu.');
    throw friendlyAuthError(error);
  }
}

export async function signOut() {
  recoveryVerifiedFor = null;
  await unregisterPush();
  await clearWidget();
  // Quán của bạn bè + vị trí bản đồ lưu trên máy không được ở lại cho tài khoản sau
  await clearMapCache().catch(() => {});
  const { error } = await supabase.auth.signOut();
  // Mất mạng: đăng xuất mặc định (mọi máy) báo lỗi và GIỮ phiên → đăng xuất riêng máy này (xoá phiên trước, không cần mạng)
  if (error) await supabase.auth.signOut({ scope: 'local' });
}

// ---------- Quên mật khẩu: mã gửi qua email ----------

export async function sendPasswordResetCode(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
  if (error) throw friendlyAuthError(error);
}

/** Email vừa nhập đúng mã khôi phục trong lượt đặt lại này (chỉ nhớ trong bộ nhớ, đăng xuất thì quên) */
let recoveryVerifiedFor: string | null = null;

/** Mã trong email đúng → đăng nhập luôn rồi đặt mật khẩu mới */
export async function resetPasswordWithCode(email: string, code: string, newPassword: string) {
  if (newPassword.length < 6) throw new Error('Mật khẩu mới cần ít nhất 6 ký tự.');
  const address = email.trim().toLowerCase();
  const { data } = await supabase.auth.getSession();
  // Lần trước mã đã đúng (đã đăng nhập) nhưng đặt mật khẩu lỗi → không cần mã nữa (mã chỉ dùng được 1 lần).
  // Chỉ bỏ qua khi chính lượt này đã xác nhận mã: đang đăng nhập sẵn thì vẫn phải nhập đúng mã.
  const verified = recoveryVerifiedFor === address && data.session?.user.email?.toLowerCase() === address;
  if (!verified) {
    recoveryVerifiedFor = null;
    const { error } = await supabase.auth.verifyOtp({ email: address, token: code.trim(), type: 'recovery' });
    if (error) throw friendlyAuthError(error);
    recoveryVerifiedFor = address;
  }
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  // Mật khẩu mới trùng mật khẩu cũ → coi như xong
  if (error && !error.message.includes('different from the old') && error.code !== 'same_password') {
    throw friendlyAuthError(error);
  }
  recoveryVerifiedFor = null;
}
