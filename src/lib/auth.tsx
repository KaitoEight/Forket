import type { Session } from '@supabase/supabase-js';
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from 'react';

import { saveLastAccount } from './lastAccount';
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
  /** Tải lại hồ sơ (sau khi sửa tên, bio, cài đặt…) */
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthState>({
  session: null,
  profile: null,
  loading: true,
  refreshProfile: async () => {},
});

const MY_FIELDS = 'id, username, display_name, avatar_url, bio, share_activity, discoverable, friend_code';
const BASIC_FIELDS = 'id, username, display_name, avatar_url';

async function fetchMyProfile(userId: string): Promise<MyProfile | null> {
  let res = await supabase.from('profiles').select(MY_FIELDS).eq('id', userId).maybeSingle();
  // Server chưa chạy migration hồ sơ/quyền riêng tư → dùng các cột cơ bản
  if (res.error?.code === '42703') {
    res = (await supabase.from('profiles').select(BASIC_FIELDS).eq('id', userId).maybeSingle()) as typeof res;
  }
  if (res.error) {
    console.warn('Không tải được hồ sơ:', res.error.message);
    return null;
  }
  const d = res.data as Partial<MyProfile> | null;
  if (!d) return null;
  // Đọc riêng: server chưa chạy migration Premium thì chỉ coi như chưa có Premium
  const premium = await supabase.from('profiles').select('premium_until').eq('id', userId).maybeSingle();
  return {
    id: d.id!,
    username: d.username!,
    display_name: d.display_name!,
    avatar_url: d.avatar_url ?? null,
    bio: d.bio ?? null,
    share_activity: d.share_activity ?? true,
    discoverable: d.discoverable ?? 'everyone',
    friend_code: d.friend_code ?? null,
    premium_until: (premium.data as { premium_until?: string | null } | null)?.premium_until ?? null,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<MyProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const applyProfile = useCallback((s: Session | null, p: MyProfile | null) => {
    setProfile(p);
    // Nhớ tài khoản này để lần sau đăng xuất hiện màn "Chào lại"
    if (s?.user.email && p) {
      saveLastAccount({
        email: s.user.email,
        username: p.username,
        display_name: p.display_name,
        avatar_url: p.avatar_url,
      });
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    applyProfile(data.session, await fetchMyProfile(data.session.user.id));
  }, [applyProfile]);

  useEffect(() => {
    let cancelled = false;

    const loadProfile = async (s: Session | null) => {
      if (!s) {
        setProfile(null);
        return;
      }
      const p = await fetchMyProfile(s.user.id);
      if (!cancelled) applyProfile(s, p);
    };

    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      await loadProfile(data.session);
      if (!cancelled) setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      // Không await trong callback của Supabase (tránh deadlock) → chạy sau
      setTimeout(() => loadProfile(s), 0);
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [applyProfile]);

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

/** Đổi lỗi kỹ thuật của Supabase thành lời nhắn dễ hiểu */
function friendlyAuthError(e: { message?: string; code?: string; status?: number }): Error {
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
    return new Error('Email này đã có tài khoản. Chuyển sang Đăng nhập nhé.');
  }
  if (msg.includes('Invalid login')) return new Error('Sai email hoặc mật khẩu.');
  if (msg.includes('Email not confirmed')) {
    return new Error('Email chưa được xác nhận. Mở link trong hộp thư để xác nhận rồi đăng nhập lại.');
  }
  if (msg.includes('valid email') || msg.includes('invalid format')) {
    return new Error('Email không hợp lệ.');
  }
  if (msg.includes('Password should be')) return new Error('Mật khẩu quá yếu, cần ít nhất 6 ký tự.');
  if (msg.includes('Token has expired or is invalid') || msg.includes('otp_expired')) {
    return new Error('Mã không đúng hoặc đã hết hạn.');
  }
  if (msg.includes('security purposes')) return new Error('Đợi 1 phút rồi gửi lại mã nhé.');
  // SMTP mặc định của Supabase chỉ gửi được tới email thành viên team (xem README → Trước khi phát hành)
  if (msg.includes('not authorized') || e.code === 'email_address_not_authorized') {
    return setupError('Supabase chưa cấu hình SMTP riêng nên chưa gửi được email: xem README → Trước khi phát hành.');
  }
  if (msg.includes('different from the old')) return new Error('Mật khẩu mới phải khác mật khẩu cũ.');
  if (msg.includes('Network request failed') || msg.includes('Failed to fetch')) {
    return new Error('Không có kết nối mạng.');
  }
  return new Error(msg || GENERIC_ERROR);
}

export const USERNAME_RULE = /^[a-z0-9_.]{3,20}$/;

export async function signUp(input: {
  email: string;
  password: string;
  username: string;
  displayName: string;
}) {
  const username = input.username.trim().toLowerCase();
  if (!USERNAME_RULE.test(username)) {
    throw new Error('Username 3–20 ký tự, chỉ gồm chữ thường không dấu, số, "_" hoặc ".".');
  }
  if (hasProfanity(username)) throw new Error('Username này không dùng được, chọn tên khác nhé.');

  const { data: available, error: checkError } = await supabase.rpc('is_username_available', {
    name: username,
  });
  if (checkError) throw friendlyAuthError(checkError);
  if (!available) throw new Error(`@${username} đã có người dùng, chọn tên khác nhé.`);

  const { data, error } = await supabase.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: { data: { username, display_name: cleanText(input.displayName).trim() || username } },
  });
  if (error) throw friendlyAuthError(error);
  // Nếu Supabase còn bật "Confirm email" thì chưa có phiên đăng nhập ngay
  return { needsEmailConfirm: !data.session };
}

export async function signIn(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw friendlyAuthError(error);
}

export async function signOut() {
  await unregisterPush();
  await clearWidget();
  await supabase.auth.signOut();
}

// ---------- Quên mật khẩu: mã gửi qua email ----------

export async function sendPasswordResetCode(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
  if (error) throw friendlyAuthError(error);
}

/** Mã trong email đúng → đăng nhập luôn rồi đặt mật khẩu mới */
export async function resetPasswordWithCode(email: string, code: string, newPassword: string) {
  if (newPassword.length < 6) throw new Error('Mật khẩu mới cần ít nhất 6 ký tự.');
  const address = email.trim().toLowerCase();
  const { data } = await supabase.auth.getSession();
  // Lần trước mã đã đúng (đã đăng nhập) nhưng đặt mật khẩu lỗi → không cần mã nữa (mã chỉ dùng được 1 lần)
  if (data.session?.user.email?.toLowerCase() !== address) {
    const { error } = await supabase.auth.verifyOtp({ email: address, token: code.trim(), type: 'recovery' });
    if (error) throw friendlyAuthError(error);
  }
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  // Mật khẩu mới trùng mật khẩu cũ → coi như xong
  if (error && !error.message.includes('different from the old')) throw friendlyAuthError(error);
}
