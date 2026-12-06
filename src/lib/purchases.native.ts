import { Platform } from 'react-native';
import Purchases, { PACKAGE_TYPE, type PurchasesPackage } from 'react-native-purchases';

import { DEFAULT_PLANS, type BuyResult, type Plan, type PlanId } from './payments';

/** Mua trong app qua RevenueCat (App Store / Google Play). Webhook revenuecat-webhook cập nhật premium_until. */

const API_KEY = Platform.select({
  ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
  android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
});

/** Chưa có key RevenueCat → màn Premium hiện "Sắp mở bán" */
export const PAYMENTS_ENABLED = !!API_KEY;
export const CAN_RESTORE = true;

let configured = false;
function ensureConfigured() {
  if (!API_KEY) throw new Error('Chưa bật thanh toán.');
  if (!configured) {
    Purchases.configure({ apiKey: API_KEY });
    configured = true;
  }
}

/** Gắn giao dịch với tài khoản Forket (webhook dựa vào id này) */
async function identify(userId: string) {
  ensureConfigured();
  const current = await Purchases.getAppUserID();
  if (current !== userId) await Purchases.logIn(userId);
}

const PACKAGE_PLAN: Partial<Record<PACKAGE_TYPE, PlanId>> = {
  [PACKAGE_TYPE.MONTHLY]: 'month',
  [PACKAGE_TYPE.ANNUAL]: 'year',
};

let packages: Partial<Record<PlanId, PurchasesPackage>> = {};

export async function loadPlans(userId: string): Promise<Plan[]> {
  if (!PAYMENTS_ENABLED) return DEFAULT_PLANS;
  await identify(userId);
  const offerings = await Purchases.getOfferings();
  packages = {};
  for (const p of offerings.current?.availablePackages ?? []) {
    const plan = PACKAGE_PLAN[p.packageType];
    if (plan) packages[plan] = p;
  }
  return DEFAULT_PLANS.filter((p) => packages[p.id]).map((p) => ({
    ...p,
    price: packages[p.id]!.product.priceString,
  }));
}

export async function buyPlan(userId: string, plan: PlanId): Promise<BuyResult> {
  await identify(userId);
  const pkg = packages[plan];
  if (!pkg) throw new Error('Gói này chưa có trên store.');
  try {
    await Purchases.purchasePackage(pkg);
    return 'done';
  } catch (e) {
    const err = e as { userCancelled?: boolean | null; code?: string };
    if (err.userCancelled || err.code === Purchases.PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) {
      return 'cancelled';
    }
    throw e;
  }
}

/** Khôi phục gói đã mua (đổi máy / cài lại). Trả về true nếu có gói còn hạn. */
export async function restorePlan(userId: string): Promise<boolean> {
  await identify(userId);
  const info = await Purchases.restorePurchases();
  return Object.keys(info.entitlements.active).length > 0;
}
