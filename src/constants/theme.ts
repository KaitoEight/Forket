import { Appearance, Platform } from 'react-native';

// Forket — tông "lá dong & caramel": xanh lá dong làm màu chính, caramel nâu vàng cho điểm nhấn,
// nền màu bánh chưng / giấy gạo. Cảm giác ẩm thực Việt, tách hẳn các app chia sẻ ảnh nền đen.
const light = {
  bg: '#F6F0E1', // nền bánh chưng
  surface: '#FFFCF5', // thẻ, ô nhập, nút tròn
  surfaceHigh: '#EDE3CC', // nền phụ
  border: '#E2D5B8',
  overlay: 'rgba(36,26,18,0.5)', // nền mờ đè lên ảnh
  text: '#241A12', // nâu đen
  textMuted: '#6E5B46', // ≥4.5:1 trên cả bg lẫn surfaceHigh
  onPhoto: '#FFFFFF', // chữ / icon đè lên ảnh

  accent: '#1E5631', // xanh lá dong — màu chính (nút, tab đang chọn)
  accentDark: '#133A21',
  accentSoft: '#DCEBD9', // lá non — chip đang chọn, nền nhạt
  accentText: '#1E5631', // chữ / icon xanh trên nền accentSoft
  onAccent: '#FFFFFF',

  caramel: '#C8892E', // điểm nhấn: nút phụ, huy hiệu, sao
  caramelSoft: '#F5E3C3',
  caramelText: '#8A5A14', // chữ caramel đậm hơn để đọc được trên nền kem (5.2:1)
  onCaramel: '#241A12', // chữ trên nền caramel (huy hiệu) — trắng chỉ đạt 3:1
  brown: '#6B4423', // nước màu — nút tối, chữ đậm
  star: '#C8892E',

  fresh: '#3E8E4E',
  danger: '#B83227',
  dangerSoft: '#F6DAD6', // nền icon / nút nguy hiểm
  dangerFaint: '#FBEDEB',
  dangerBorder: '#F1C9C4',
};

type Palette = { [K in keyof typeof light]: string };

// Bản tối: nền nâu than ấm (không đen tuyền), giữ nguyên tinh thần lá dong & caramel
const dark: Palette = {
  bg: '#17130E',
  surface: '#221C14',
  surfaceHigh: '#2E261B',
  border: '#3A3022',
  overlay: 'rgba(0,0,0,0.6)',
  text: '#F3EBDD',
  textMuted: '#A39580',
  onPhoto: '#FFFFFF',

  accent: '#3A9158',
  accentDark: '#2A6C41',
  accentSoft: '#1F3526',
  accentText: '#6BC283', // xanh sáng hơn để đọc được trên nền tối (6:1)
  onAccent: '#FFFFFF',

  caramel: '#D9A04A',
  caramelSoft: '#3A2D17',
  caramelText: '#D9A04A',
  onCaramel: '#241A12',
  brown: '#9C6B3A',
  star: '#D9A04A',

  fresh: '#5BB06C',
  danger: '#E0645A',
  dangerSoft: '#4A2420',
  dangerFaint: '#3A1E1B',
  dangerBorder: '#6B332D',
};

/**
 * Theo giao diện của máy (đọc 1 lần lúc mở app → đổi chế độ sáng/tối của máy thì mở lại app để áp dụng).
 * Bản web luôn dùng nền sáng, vì trang được dựng sẵn trên server không biết máy đang ở chế độ nào.
 */
export const isDark = Platform.OS !== 'web' && Appearance.getColorScheme() === 'dark';

export const colors: Palette = isDark ? dark : light;

/** Bảng màu sáng cố định: ảnh xuất ra ngoài app (thẻ chia sẻ) trông giống nhau dù máy đang ở chế độ tối */
export const lightColors: Palette = light;

/** Màu chữ thanh trạng thái: nền sáng → chữ tối, nền tối → chữ sáng */
export const statusBarStyle = isDark ? 'light' : 'dark';

/** Khoảng cách theo bước 4 */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = {
  sm: 10, // thumbnail nhỏ, ô icon
  md: 14, // ô nhập, nút vuông
  card: 20, // thẻ
  sheet: 28, // mép trên bottom sheet
  viewfinder: 32,
  pill: 999,
} as const;

/** Cỡ chữ + độ đậm dùng chung (font Be Vietnam Pro tự chọn theo fontWeight) */
export const type = {
  display: { fontSize: 28, lineHeight: 34, fontWeight: '800' },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '800' },
  headline: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  /** Tiêu đề mục nhỏ, viết hoa (VD: "MÓN NÊN THỬ") */
  overline: { fontSize: 12, lineHeight: 16, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
} as const;

/** Bóng rất nhẹ cho nút tròn, chip nổi trên bản đồ */
export const shadowSm = {
  shadowColor: '#3B2A14',
  shadowOpacity: isDark ? 0.35 : 0.1,
  shadowRadius: 6,
  shadowOffset: { width: 0, height: 2 },
  elevation: 2,
} as const;

/** Bóng đổ nhẹ cho thẻ trên nền sáng */
export const shadow = {
  shadowColor: '#3B2A14',
  shadowOpacity: isDark ? 0.4 : 0.12,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 3,
} as const;
