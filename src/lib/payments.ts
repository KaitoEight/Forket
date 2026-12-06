import { formatMoney } from './money';

export type PlanId = 'month' | 'year';

export type Plan = {
  id: PlanId;
  title: string;
  /** Giá hiển thị: native lấy từ store (đúng tiền tệ của máy), web lấy từ bảng dưới */
  price: string;
};

export type BuyResult = 'done' | 'cancelled' | 'redirect';

/** Giá web (VietQR). Giá trên App Store / Google Play đặt trong store, phải khớp bảng này. */
export const PLAN_PRICES: Record<PlanId, number> = { month: 29000, year: 249000 };

export const DEFAULT_PLANS: Plan[] = [
  { id: 'month', title: '1 tháng', price: formatMoney(PLAN_PRICES.month) },
  { id: 'year', title: '1 năm', price: formatMoney(PLAN_PRICES.year) },
];
