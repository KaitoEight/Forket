import { router } from 'expo-router';

import { PREMIUM_UPSELL } from '../constants/app';
import { appAlert } from './appAlert';
import { useAuth } from './auth';

export const FREE_FRIEND_LIMIT = 50;
export const PREMIUM_FRIEND_LIMIT = 100;
/** Video tối đa (giây) */
export const MAX_VIDEO_SECONDS = 10;
const PREMIUM_REQUIRED_TITLE = 'Tính năng dành cho Premium';

export function isPremiumUntil(premiumUntil: string | null | undefined) {
  return !!premiumUntil && new Date(premiumUntil).getTime() > Date.now();
}

/** Tài khoản đang dùng có Premium không (+ ngày hết hạn) */
export function usePremium() {
  const { profile } = useAuth();
  const until = profile?.premium_until ?? null;
  return { premium: isPremiumUntil(until), until, friendLimit: isPremiumUntil(until) ? PREMIUM_FRIEND_LIMIT : FREE_FRIEND_LIMIT };
}

export function openPremium() {
  router.push('/premium');
}

/** Bấm vào tính năng Premium khi chưa có Premium */
export function askPremium(title: string) {
  if (!PREMIUM_UPSELL) return;
  appAlert(title, undefined, [
    { text: 'Để sau', style: 'cancel' },
    { text: 'Xem Premium', onPress: openPremium },
  ]);
}

/**
 * Lỗi khi kết bạn / đăng bài: nếu là lỗi giới hạn Premium thì hiện lời nhắn kèm nút "Xem Premium".
 * Trả về true nếu đã xử lý.
 */
export function handlePremiumError(e: unknown): boolean {
  const err = e as { hint?: string; message?: string } | null;
  const hint = err?.hint;
  if (hint === 'friend_limit') {
    appAlert('Đã đủ bạn bè', undefined, [
      { text: 'Đóng', style: 'cancel' },
      ...(PREMIUM_UPSELL ? [{ text: 'Premium', onPress: openPremium }] : []),
    ]);
    return true;
  }
  if (hint === 'friend_limit_other') {
    appAlert('Người này đã đủ bạn');
    return true;
  }
  if (hint === 'premium_required') {
    // Đang ẩn lời mời mua (askPremium không hiện gì) → vẫn báo để người dùng biết vì sao không được
    if (PREMIUM_UPSELL) askPremium(PREMIUM_REQUIRED_TITLE);
    else appAlert(PREMIUM_REQUIRED_TITLE);
    return true;
  }
  return false;
}
