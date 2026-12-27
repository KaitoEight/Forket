import { Linking, Platform } from 'react-native';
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
/** Gói tự gia hạn của store → có trang quản lý / huỷ gói */
export const CAN_MANAGE = true;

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

const TRIAL_UNIT: Record<string, string> = { DAY: 'ngày', WEEK: 'tuần', MONTH: 'tháng', YEAR: 'năm' };

function trialLabel(unit: string, count: number) {
  return `${count} ${TRIAL_UNIT[unit] ?? unit.toLowerCase()}`;
}

/**
 * Dùng thử miễn phí mà người này CÒN được hưởng (đã dùng thử / mua lại thì store tính tiền ngay),
 * theo id sản phẩm. Không chắc chắn thì không hứa dùng thử.
 */
async function eligibleTrials(list: PurchasesPackage[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (Platform.OS === 'android') {
    // Google Play chỉ trả về ưu đãi người này dùng được; defaultOption là lựa chọn sẽ được mua
    for (const p of list) {
      const free = p.product.defaultOption?.freePhase;
      if (free) {
        const count = free.billingPeriod.value * Math.max(1, free.billingCycleCount ?? 1);
        out[p.product.identifier] = trialLabel(free.billingPeriod.unit, count);
      }
    }
    return out;
  }
  const withTrial = list.filter((p) => p.product.introPrice?.price === 0);
  if (!withTrial.length) return out;
  try {
    const status = await Purchases.checkTrialOrIntroductoryPriceEligibility(withTrial.map((p) => p.product.identifier));
    for (const p of withTrial) {
      const intro = p.product.introPrice!;
      if (status[p.product.identifier]?.status !== Purchases.INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE) {
        continue;
      }
      out[p.product.identifier] = trialLabel(intro.periodUnit, intro.periodNumberOfUnits * Math.max(1, intro.cycles));
    }
  } catch {
    // Không kiểm tra được → không hiện dùng thử
  }
  return out;
}

/** Các gói đang bán trên store (giá đúng tiền tệ của máy). Không có gói nào → mảng rỗng. */
export async function loadPlans(userId: string): Promise<Plan[]> {
  if (!PAYMENTS_ENABLED) return [];
  await identify(userId);
  const offerings = await Purchases.getOfferings();
  packages = {};
  for (const p of offerings.current?.availablePackages ?? []) {
    const plan = PACKAGE_PLAN[p.packageType];
    if (plan) packages[plan] = p;
  }
  const available = DEFAULT_PLANS.filter((p) => packages[p.id]);
  const trials = await eligibleTrials(available.map((p) => packages[p.id]!));
  return available.map((p) => {
    const product = packages[p.id]!.product;
    return {
      ...p,
      price: product.priceString,
      amount: product.price,
      perMonth: p.id === 'year' ? (product.pricePerMonthString ?? undefined) : undefined,
      trial: trials[product.identifier],
    };
  });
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

/** Mở trang quản lý / huỷ gói của store */
export async function manageSubscription(userId: string) {
  if (Platform.OS === 'ios') {
    try {
      ensureConfigured();
      await Purchases.showManageSubscriptions();
      return;
    } catch {
      // Chưa có key RevenueCat / iOS cũ → mở trang gói trong App Store
    }
    await Linking.openURL('https://apps.apple.com/account/subscriptions');
    return;
  }
  let url: string | null = null;
  try {
    await identify(userId);
    url = (await Purchases.getCustomerInfo()).managementURL;
  } catch {}
  await Linking.openURL(url ?? 'https://play.google.com/store/account/subscriptions');
}
