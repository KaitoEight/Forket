import { DEFAULT_PLANS, type BuyResult, type Plan, type PlanId } from './payments';
import { supabase } from './supabase';

/** Bản web: chuyển khoản VietQR qua PayOS (Edge Function payos-create / payos-webhook) */

export const PAYMENTS_ENABLED = true;
export const CAN_RESTORE = false;

export async function loadPlans(_userId: string): Promise<Plan[]> {
  return DEFAULT_PLANS;
}

export async function buyPlan(_userId: string, plan: PlanId): Promise<BuyResult> {
  const { data, error } = await supabase.functions.invoke<{ checkoutUrl?: string; error?: string }>('payos-create', {
    body: { plan },
  });
  if (error || !data?.checkoutUrl) throw new Error(data?.error ?? 'Không tạo được mã thanh toán.');
  window.location.assign(data.checkoutUrl);
  return 'redirect';
}

export async function restorePlan(_userId: string): Promise<boolean> {
  return false;
}
