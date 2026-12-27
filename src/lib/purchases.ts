import { FunctionsHttpError } from '@supabase/supabase-js';

import { DEFAULT_PLANS, type BuyResult, type Plan, type PlanId } from './payments';
import { supabase } from './supabase';

/** Bản web: chuyển khoản VietQR qua PayOS (Edge Function payos-create / payos-webhook) */

export const PAYMENTS_ENABLED = true;
export const CAN_RESTORE = false;
/** Web mua theo từng lần (không tự gia hạn) → không có trang quản lý gói */
export const CAN_MANAGE = false;

export async function loadPlans(_userId: string): Promise<Plan[]> {
  return DEFAULT_PLANS;
}

const PAY_ERROR = 'Không tạo được mã thanh toán.';

export async function buyPlan(_userId: string, plan: PlanId): Promise<BuyResult> {
  const { data, error } = await supabase.functions.invoke<{ checkoutUrl?: string; error?: string }>('payos-create', {
    body: { plan },
  });
  // Server trả lỗi (4xx / 5xx) thì data = null, lý do nằm trong body của response
  if (error instanceof FunctionsHttpError) {
    const body = (await error.context.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? PAY_ERROR);
  }
  if (error || !data?.checkoutUrl) throw new Error(data?.error ?? PAY_ERROR);
  window.location.assign(data.checkoutUrl);
  return 'redirect';
}

export async function restorePlan(_userId: string): Promise<boolean> {
  return false;
}

export async function manageSubscription(_userId: string) {}
