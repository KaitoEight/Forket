import { toAscii } from './vietqr';

/** Ngân hàng nhận chuyển khoản VietQR: BIN 6 số (NAPAS), tên ngắn, tên đầy đủ */
export type Bank = { bin: string; short: string; name: string };

/**
 * Các ngân hàng phổ biến ở Việt Nam. Mọi BIN đã đối chiếu với danh sách công khai của VietQR
 * (https://api.vietqr.io/v2/banks, 12/2026). Ngân hàng hay dùng nhất đứng trước.
 */
export const BANKS: Bank[] = [
  { bin: '970436', short: 'Vietcombank', name: 'Ngân hàng TMCP Ngoại thương Việt Nam' },
  { bin: '970415', short: 'VietinBank', name: 'Ngân hàng TMCP Công thương Việt Nam' },
  { bin: '970418', short: 'BIDV', name: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam' },
  { bin: '970405', short: 'Agribank', name: 'Ngân hàng Nông nghiệp và Phát triển Nông thôn Việt Nam' },
  { bin: '970407', short: 'Techcombank', name: 'Ngân hàng TMCP Kỹ thương Việt Nam' },
  { bin: '970422', short: 'MB', name: 'Ngân hàng TMCP Quân đội' },
  { bin: '970416', short: 'ACB', name: 'Ngân hàng TMCP Á Châu' },
  { bin: '970432', short: 'VPBank', name: 'Ngân hàng TMCP Việt Nam Thịnh Vượng' },
  { bin: '970423', short: 'TPBank', name: 'Ngân hàng TMCP Tiên Phong' },
  { bin: '970403', short: 'Sacombank', name: 'Ngân hàng TMCP Sài Gòn Thương Tín' },
  { bin: '970437', short: 'HDBank', name: 'Ngân hàng TMCP Phát triển TP. Hồ Chí Minh' },
  { bin: '970441', short: 'VIB', name: 'Ngân hàng TMCP Quốc tế Việt Nam' },
  { bin: '970443', short: 'SHB', name: 'Ngân hàng TMCP Sài Gòn – Hà Nội' },
  { bin: '970431', short: 'Eximbank', name: 'Ngân hàng TMCP Xuất Nhập khẩu Việt Nam' },
  { bin: '970426', short: 'MSB', name: 'Ngân hàng TMCP Hàng Hải' },
  { bin: '970448', short: 'OCB', name: 'Ngân hàng TMCP Phương Đông' },
  { bin: '970440', short: 'SeABank', name: 'Ngân hàng TMCP Đông Nam Á' },
  { bin: '970449', short: 'LPBank', name: 'Ngân hàng TMCP Lộc Phát Việt Nam' },
  { bin: '970428', short: 'Nam A Bank', name: 'Ngân hàng TMCP Nam Á' },
  { bin: '970409', short: 'Bac A Bank', name: 'Ngân hàng TMCP Bắc Á' },
  { bin: '970425', short: 'ABBANK', name: 'Ngân hàng TMCP An Bình' },
  { bin: '970433', short: 'VietBank', name: 'Ngân hàng TMCP Việt Nam Thương Tín' },
  { bin: '970412', short: 'PVcomBank', name: 'Ngân hàng TMCP Đại Chúng Việt Nam' },
  { bin: '970452', short: 'Kienlongbank', name: 'Ngân hàng TMCP Kiên Long' },
  { bin: '970419', short: 'NCB', name: 'Ngân hàng TMCP Quốc Dân' },
  { bin: '970438', short: 'BaoViet Bank', name: 'Ngân hàng TMCP Bảo Việt' },
  { bin: '970429', short: 'SCB', name: 'Ngân hàng TMCP Sài Gòn' },
  { bin: '970400', short: 'Saigonbank', name: 'Ngân hàng TMCP Sài Gòn Công Thương' },
  { bin: '970454', short: 'Viet Capital Bank', name: 'Ngân hàng TMCP Bản Việt' },
  { bin: '970427', short: 'VietABank', name: 'Ngân hàng TMCP Việt Á' },
  { bin: '970408', short: 'GPBank', name: 'Ngân hàng TM TNHH MTV Dầu Khí Toàn Cầu' },
  { bin: '970430', short: 'PG Bank', name: 'Ngân hàng TMCP Thịnh vượng và Phát triển' },
  { bin: '970414', short: 'MBV', name: 'Ngân hàng TNHH MTV Việt Nam Hiện Đại' },
  { bin: '970406', short: 'Vikki', name: 'Ngân hàng TNHH MTV số Vikki' },
  { bin: '970444', short: 'CBBank', name: 'Ngân hàng TM TNHH MTV Ngoại thương Công nghệ số' },
  { bin: '970446', short: 'Co-opBank', name: 'Ngân hàng Hợp tác xã Việt Nam' },
  { bin: '970434', short: 'Indovina', name: 'Ngân hàng TNHH Indovina' },
  { bin: '546034', short: 'CAKE', name: 'Ngân hàng số CAKE by VPBank' },
  { bin: '546035', short: 'Ubank', name: 'Ngân hàng số Ubank by VPBank' },
  { bin: '963388', short: 'Timo', name: 'Ngân hàng số Timo by Bản Việt' },
  { bin: '668888', short: 'KBank', name: 'Ngân hàng Kasikornbank' },
  { bin: '970424', short: 'Shinhan Bank', name: 'Ngân hàng TNHH MTV Shinhan Việt Nam' },
  { bin: '970457', short: 'Woori', name: 'Ngân hàng TNHH MTV Woori Việt Nam' },
  { bin: '422589', short: 'CIMB', name: 'Ngân hàng TNHH MTV CIMB Việt Nam' },
  { bin: '458761', short: 'HSBC', name: 'Ngân hàng TNHH MTV HSBC (Việt Nam)' },
  { bin: '970410', short: 'Standard Chartered', name: 'Ngân hàng TNHH MTV Standard Chartered Việt Nam' },
  { bin: '970458', short: 'UOB', name: 'Ngân hàng United Overseas Bank Việt Nam' },
  { bin: '970439', short: 'Public Bank', name: 'Ngân hàng TNHH MTV Public Việt Nam' },
  { bin: '970442', short: 'Hong Leong', name: 'Ngân hàng TNHH MTV Hong Leong Việt Nam' },
  { bin: '970421', short: 'VRB', name: 'Ngân hàng Liên doanh Việt – Nga' },
];

const byBin = new Map(BANKS.map((b) => [b.bin, b]));

export function findBank(bin: string | null | undefined): Bank | undefined {
  return bin ? byBin.get(bin) : undefined;
}

const keyOf = (s: string) => toAscii(s).toLowerCase().replace(/[^a-z0-9]+/g, '');

// Khoá tìm kiếm (bỏ dấu) của từng ngân hàng, tính 1 lần ở lần tìm đầu tiên
let keys: string[] | null = null;

/** Tìm ngân hàng theo tên ngắn / tên đầy đủ / BIN, không phân biệt dấu, hoa thường, khoảng trắng */
export function searchBanks(query: string): Bank[] {
  const q = keyOf(query);
  if (!q) return BANKS;
  keys ??= BANKS.map((b) => `${keyOf(b.short)}|${keyOf(b.name)}|${b.bin}`);
  const index = keys;
  return BANKS.filter((_, i) => index[i].includes(q));
}
