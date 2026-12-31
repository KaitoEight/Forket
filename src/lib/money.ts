/** 1250000 → "1.250.000đ" (tự định dạng, không phụ thuộc Intl của máy) */
export function formatMoney(amount: number) {
  const digits = Math.round(amount).toString();
  return `${digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}đ`;
}

/**
 * Đọc số tiền người dùng gõ → số nguyên (đồng), hoặc null nếu không hợp lệ.
 *   "50000" "50.000" "50,000" → 50000
 *   "50k" → 50000     "1.5tr" "1,5tr" "2m" → 1500000 / 2000000
 */
export function parseAmount(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, '').replace(/đ$|d$|vnd$/, '');
  if (!t) return null;

  const suffix = t.match(/^([\d.,]+)(k|tr|m)$/);
  if (suffix) {
    // Có đơn vị: dấu . hoặc , là dấu thập phân (1.5tr = 1 triệu rưỡi)
    const value = parseFloat(suffix[1].replace(',', '.'));
    if (!Number.isFinite(value)) return null;
    const unit = suffix[2] === 'k' ? 1_000 : 1_000_000;
    const result = Math.round(value * unit);
    return result > 0 ? result : null;
  }

  // Không có đơn vị: dấu . và , chỉ là dấu ngăn cách hàng nghìn
  if (!/^[\d.,]+$/.test(t)) return null;
  const result = parseInt(t.replace(/[.,]/g, ''), 10);
  return Number.isFinite(result) && result > 0 ? result : null;
}

export const MAX_AMOUNT = 1_000_000_000;

/** Giá món: như parseAmount, nhưng gõ "50" hiểu là 50.000đ (không có món nào dưới 1.000đ) */
export function parseDishPrice(text: string): number | null {
  const value = parseAmount(text);
  return value !== null && value < 1_000 ? value * 1_000 : value;
}

/**
 * Chia đều `total` cho `count` người: mỗi người `share` (làm tròn xuống tới 1.000đ),
 * phần lẻ dồn hết vào 1 người (người trả bill) → người đó trả `rest`. Tổng luôn đúng bằng `total`.
 *   splitEvenly(100000, 3) → { share: 33000, rest: 34000 }
 * Tổng quá nhỏ để làm tròn tới 1.000đ thì chia tới từng đồng; không đủ 1đ mỗi người → null.
 */
export function splitEvenly(total: number, count: number, step = 1_000): { share: number; rest: number } | null {
  if (!Number.isFinite(total) || total <= 0 || count < 1) return null;
  const whole = Math.round(total);
  let share = Math.floor(whole / count / step) * step;
  if (share <= 0) share = Math.floor(whole / count);
  if (share <= 0) return null;
  return { share, rest: whole - share * (count - 1) };
}
