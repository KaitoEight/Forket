/**
 * Mã VietQR (NAPAS 247, chuẩn EMVCo "merchant-presented") để chuyển khoản tới 1 tài khoản ngân hàng.
 * Tự dựng chuỗi trên máy, không gọi server nào.
 *
 * Cấu trúc (mỗi trường = ID 2 số + độ dài 2 số + giá trị):
 *   00 "01"                       phiên bản
 *   01 "12" | "11"                có số tiền (dynamic) | không có số tiền (static)
 *   38 thông tin người nhận:
 *      00 "A000000727"            NAPAS
 *      01 { 00 BIN ngân hàng, 01 số tài khoản }
 *      02 "QRIBFTTA"              chuyển tới số tài khoản
 *   53 "704"                      VND
 *   54 số tiền (số nguyên, chỉ khi > 0)
 *   58 "VN"
 *   62 { 08 nội dung chuyển khoản (ASCII, tối đa 25 ký tự) }
 *   63 CRC16-CCITT (poly 0x1021, init 0xFFFF) của cả chuỗi tính cả "6304", 4 chữ số hex viết hoa
 *
 * Tự kiểm (đã chạy thử, khớp từng ký tự với ví dụ công khai trong README gói npm "vietnam-qr-pay"):
 *   buildVietQR({ bankBin: '970416', accountNo: '257678859', amount: 10000, purpose: 'Chuyen tien' })
 *   → '00020101021238530010A0000007270123000697041601092576788590208QRIBFTTA53037045405100005802VN62150811Chuyen tien630453E6'
 *   buildVietQR({ bankBin: '970416', accountNo: '257678859' })
 *   → '00020101021138530010A0000007270123000697041601092576788590208QRIBFTTA53037045802VN6304AE9F'
 *   crc16Ccitt('123456789') → '29B1' (giá trị kiểm chuẩn của CRC-16/CCITT-FALSE)
 */

export type VietQRInput = {
  /** BIN 6 số của ngân hàng (xem lib/banks.ts) */
  bankBin: string;
  /** Số tài khoản: 4–19 ký tự chữ / số */
  accountNo: string;
  /** Số tiền (đồng). Bỏ trống hoặc 0 → mã không kèm số tiền */
  amount?: number | null;
  /** Nội dung chuyển khoản (tự bỏ dấu, cắt còn 25 ký tự) */
  purpose?: string | null;
};

export const PURPOSE_MAX = 25;

/** "Lẩu thứ 6 – Đà Lạt" → "Lau thu 6 Da Lat": bỏ dấu tiếng Việt, chỉ giữ ký tự ASCII in được */
export function toAscii(text: string) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Nội dung chuyển khoản hợp lệ cho VietQR: ASCII, tối đa 25 ký tự */
export function vietQRPurpose(text: string) {
  return toAscii(text).slice(0, PURPOSE_MAX).trim();
}

/** CRC-16/CCITT-FALSE: đa thức 0x1021, giá trị đầu 0xFFFF, không đảo bit → 4 chữ số hex viết hoa */
export function crc16Ccitt(data: string) {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= (data.charCodeAt(i) & 0xff) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** 1 trường TLV: ID + độ dài 2 số + giá trị */
function tlv(id: string, value: string) {
  if (value.length > 99) throw new Error(`VietQR: trường ${id} quá dài`);
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

export const BANK_BIN_RE = /^\d{6}$/;
export const ACCOUNT_NO_RE = /^[0-9A-Za-z]{4,19}$/;

/** Dựng chuỗi VietQR. Ném lỗi nếu BIN / số tài khoản sai định dạng. */
export function buildVietQR({ bankBin, accountNo, amount, purpose }: VietQRInput) {
  if (!BANK_BIN_RE.test(bankBin)) throw new Error('VietQR: BIN ngân hàng không hợp lệ');
  if (!ACCOUNT_NO_RE.test(accountNo)) throw new Error('VietQR: số tài khoản không hợp lệ');

  const money = amount && amount > 0 ? Math.round(amount) : 0;
  const note = purpose ? vietQRPurpose(purpose) : '';

  const beneficiary = tlv('00', bankBin) + tlv('01', accountNo);
  const merchant = tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA');

  let payload =
    tlv('00', '01') +
    tlv('01', money > 0 ? '12' : '11') +
    tlv('38', merchant) +
    tlv('53', '704') +
    (money > 0 ? tlv('54', String(money)) : '') +
    tlv('58', 'VN') +
    (note ? tlv('62', tlv('08', note)) : '');

  payload += '6304';
  return payload + crc16Ccitt(payload);
}
