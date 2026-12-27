import { useEffect, useSyncExternalStore } from 'react';

import { requireUserId } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { ACCOUNT_NO_RE, BANK_BIN_RE, toAscii } from '../lib/vietqr';

/** Tài khoản nhận tiền (để bạn bè quét VietQR trả lại tiền bill) */
export type PayoutAccount = { bankBin: string; accountNo: string; accountName: string };

type Row = { bank_bin: string; account_no: string; account_name: string };

const FIELDS = 'bank_bin, account_no, account_name';

// Server chưa chạy migration (thiếu bảng payout_accounts / hàm get_payout_account / cột) → ẩn tính năng, không báo lỗi
const MISSING_CODES = new Set(['PGRST202', 'PGRST205', '42P01', '42703', 'PGRST204']);
let unavailable = false;
let warned = false;

function isMissing(e: { code?: string } | null | undefined) {
  if (!e?.code || !MISSING_CODES.has(e.code)) return false;
  unavailable = true;
  if (!warned) {
    warned = true;
    console.warn('Server chưa có payout_accounts / get_payout_account: ẩn tính năng nhận tiền.');
  }
  return true;
}

/** true khi server chưa hỗ trợ tài khoản nhận tiền (ẩn mọi nút liên quan) */
export function isPayoutUnavailable() {
  return unavailable;
}

/** Lỗi khác (mất mạng, lỗi server…): ghi log chi tiết, người dùng chỉ thấy 1 câu ngắn */
function failure(error: { message?: string }, title: string) {
  console.warn(`${title}:`, error.message);
  return new Error(title);
}

const fromRow = (r: Row): PayoutAccount => ({
  bankBin: r.bank_bin,
  accountNo: r.account_no,
  accountName: r.account_name,
});

// ---------- Chuẩn hoá + kiểm tra ----------

/** "Nguyễn Văn Á" → "NGUYEN VAN A" (giống tên in trên tài khoản ngân hàng) */
export function normalizeAccountName(name: string) {
  return toAscii(name)
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Bỏ khoảng trắng, dấu chấm, gạch ngang người dùng gõ kèm số tài khoản */
export function normalizeAccountNo(no: string) {
  return no.replace(/[\s.\-]/g, '');
}

/** Lỗi nhập (null = hợp lệ) — chữ ngắn để hiện ngay dưới ô nhập */
export function payoutInputError(input: PayoutAccount): string | null {
  if (!BANK_BIN_RE.test(input.bankBin)) return 'Chọn ngân hàng';
  if (!ACCOUNT_NO_RE.test(normalizeAccountNo(input.accountNo))) return 'Số tài khoản chưa đúng';
  const name = normalizeAccountName(input.accountName);
  if (name.length < 2 || name.length > 50) return 'Tên chủ tài khoản chưa đúng';
  return null;
}

// ---------- Bộ nhớ đệm dùng chung (thẻ bill trong chat + màn cài đặt) ----------

type Entry = { at: number; ttl: number; account: PayoutAccount | null };

const FOUND_TTL_MS = 5 * 60_000;
const EMPTY_TTL_MS = 60_000;
const FAILED_TTL_MS = 15_000;

const cache = new Map<string, Entry>();
const pending = new Map<string, Promise<PayoutAccount | null>>();
const listeners = new Set<() => void>();

function setCache(userId: string, account: PayoutAccount | null, ttl = account ? FOUND_TTL_MS : EMPTY_TTL_MS) {
  cache.set(userId, { at: Date.now(), ttl, account });
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// ---------- API ----------

/** Tài khoản nhận tiền của tôi (null = chưa có, hoặc server chưa hỗ trợ) */
export async function getMyPayoutAccount(): Promise<PayoutAccount | null> {
  const me = await requireUserId();
  const { data, error } = await supabase.from('payout_accounts').select(FIELDS).eq('user_id', me).maybeSingle();
  if (error) {
    if (isMissing(error)) {
      setCache(me, null);
      return null;
    }
    throw failure(error, 'Không tải được');
  }
  const account = data ? fromRow(data as Row) : null;
  setCache(me, account);
  return account;
}

/** Lưu (thêm / sửa) tài khoản nhận tiền của tôi. Tên chủ tài khoản tự viết hoa, bỏ dấu. */
export async function saveMyPayoutAccount(input: PayoutAccount): Promise<PayoutAccount> {
  const invalid = payoutInputError(input);
  if (invalid) throw new Error(invalid);
  const me = await requireUserId();
  const account: PayoutAccount = {
    bankBin: input.bankBin,
    accountNo: normalizeAccountNo(input.accountNo),
    accountName: normalizeAccountName(input.accountName),
  };
  const { error } = await supabase.from('payout_accounts').upsert({
    user_id: me,
    bank_bin: account.bankBin,
    account_no: account.accountNo,
    account_name: account.accountName,
  });
  if (error) {
    if (isMissing(error)) throw new Error('Chưa dùng được');
    if (error.code === '23514') throw new Error('Thông tin tài khoản chưa đúng');
    throw failure(error, 'Không lưu được');
  }
  setCache(me, account);
  return account;
}

export async function deleteMyPayoutAccount(): Promise<void> {
  const me = await requireUserId();
  const { error } = await supabase.from('payout_accounts').delete().eq('user_id', me);
  if (error) {
    if (isMissing(error)) {
      setCache(me, null);
      return;
    }
    throw failure(error, 'Không xoá được');
  }
  setCache(me, null);
}

/**
 * Tài khoản nhận tiền của 1 người (chính mình, hoặc người đang chung 1 cuộc trò chuyện).
 * null = chưa có / không được xem / server chưa hỗ trợ / lỗi mạng.
 */
export async function getPayoutAccount(userId: string): Promise<PayoutAccount | null> {
  const { data, error } = await supabase.rpc('get_payout_account', { target: userId });
  if (error) {
    if (isMissing(error)) {
      setCache(userId, null);
      return null;
    }
    throw failure(error, 'Không tải được');
  }
  const rows = (Array.isArray(data) ? data : data ? [data] : []) as Row[];
  const account = rows[0]?.bank_bin ? fromRow(rows[0]) : null;
  setCache(userId, account);
  return account;
}

/** Tải (có bộ nhớ đệm, gộp các lần gọi trùng) — lỗi mạng trả về null và thử lại sau ít giây */
export function loadPayoutAccount(userId: string): Promise<PayoutAccount | null> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < hit.ttl) return Promise.resolve(hit.account);
  let p = pending.get(userId);
  if (!p) {
    p = getPayoutAccount(userId)
      .catch(() => {
        setCache(userId, hit?.account ?? null, FAILED_TTL_MS);
        return hit?.account ?? null;
      })
      .finally(() => pending.delete(userId));
    pending.set(userId, p);
  }
  return p;
}

/**
 * Server có tính năng tài khoản nhận tiền chưa (false = chưa chạy migration → ẩn mục cài đặt / nút liên quan).
 * Rẻ: đọc tài khoản của chính mình qua bộ nhớ đệm ở trên (gộp lần gọi trùng). Lỗi mạng / chưa đăng nhập → true
 * (chưa biết thì không ẩn). Kết quả cũng nằm sẵn trong bộ nhớ đệm cho usePayoutAccount(tôi).
 */
export async function probePayout(): Promise<boolean> {
  if (unavailable) return false;
  const me = await requireUserId().catch(() => null);
  if (!me) return true;
  await loadPayoutAccount(me);
  return !unavailable;
}

/**
 * Tài khoản nhận tiền của `userId` (truyền null/undefined để không tải).
 * Tự cập nhật khi chính mình lưu / xoá tài khoản ở nơi khác trong app.
 */
export function usePayoutAccount(userId: string | null | undefined) {
  const entry = useSyncExternalStore(
    subscribe,
    () => (userId ? cache.get(userId) : undefined),
    () => undefined
  );
  useEffect(() => {
    if (userId) void loadPayoutAccount(userId);
  }, [userId]);
  return {
    account: entry?.account ?? null,
    /** Đang tải lần đầu */
    loading: !!userId && !entry,
    unavailable: isPayoutUnavailable(),
  };
}
