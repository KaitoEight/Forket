/** Toạ độ (độ thập phân, có dấu: âm = Nam / Tây) */
export type ExifLocation = { latitude: number; longitude: number };

type Exif = Record<string, unknown>;

// Một số dạng EXIF trả về: "10/1,45/1,3050/100", "10,45,30.5", "10° 45' 30.5\" N", "10.7625"
const NUMBER = /-?\d+(?:\.\d+)?(?:\/-?\d+(?:\.\d+)?)?/g;

/** "3050/100" → 30.5 */
function rational(text: string) {
  const [n, d] = text.split('/');
  const num = Number(n);
  if (d === undefined) return num;
  const den = Number(d);
  return den ? num / den : NaN;
}

/** [độ, phút, giây] → độ thập phân */
function fromParts(parts: number[]) {
  if (parts.length === 0 || parts.length > 3 || !parts.every(Number.isFinite)) return NaN;
  const [deg, min = 0, sec = 0] = parts;
  const abs = Math.abs(deg) + Math.abs(min) / 60 + Math.abs(sec) / 3600;
  return deg < 0 ? -abs : abs;
}

/** Một giá trị toạ độ EXIF (số, mảng độ-phút-giây hoặc chuỗi) → độ thập phân, NaN nếu không đọc được */
function toDegrees(value: unknown): number {
  if (typeof value === 'number') return value;
  if (Array.isArray(value)) {
    return fromParts(value.map((v) => (typeof v === 'number' ? v : typeof v === 'string' ? rational(v.trim()) : NaN)));
  }
  if (typeof value === 'string') {
    const parts = value.match(NUMBER)?.map(rational) ?? [];
    const deg = fromParts(parts);
    // Chuỗi tự mang hướng ở cuối ("… S", "… W")
    return /[SW]\s*$/i.test(value.trim()) ? -Math.abs(deg) : deg;
  }
  return NaN;
}

/** Hướng 'N'/'S' hoặc 'E'/'W' → dấu (0 = không có hướng, giữ dấu sẵn có của số) */
function signOf(ref: unknown, negative: 'S' | 'W', positive: 'N' | 'E') {
  if (typeof ref !== 'string') return 0;
  const r = ref.trim().toUpperCase().charAt(0);
  return r === negative ? -1 : r === positive ? 1 : 0;
}

function coordinate(value: unknown, ref: unknown, negative: 'S' | 'W', positive: 'N' | 'E') {
  const deg = toDegrees(value);
  if (!Number.isFinite(deg)) return NaN;
  const sign = signOf(ref, negative, positive);
  return sign === 0 ? deg : sign * Math.abs(deg);
}

function pick(exif: Exif, gps: Exif | null, key: string) {
  return exif[`GPS${key}`] ?? gps?.[key] ?? gps?.[`GPS${key}`];
}

/**
 * Nơi chụp ảnh, đọc từ EXIF của ảnh chọn trong thư viện (expo-image-picker với `exif: true`). Không có / hỏng → null.
 * - iOS: GPSLatitude / GPSLongitude là số dương + GPSLatitudeRef 'N'|'S', GPSLongitudeRef 'E'|'W'
 *   (có bản còn để lồng trong "{GPS}": Latitude, LatitudeRef…).
 * - Android: GPSLatitude / GPSLongitude đã là số có dấu, Ref vẫn có → lấy trị tuyệt đối rồi áp dấu theo Ref.
 *   Đọc toạ độ lỗi thì Android ghi 0 → coi như không có.
 * - Dạng độ-phút-giây (mảng hoặc chuỗi phân số) cũng đọc được.
 */
export function exifLocation(exif: unknown): ExifLocation | null {
  if (!exif || typeof exif !== 'object') return null;
  const data = exif as Exif;
  const nested = data['{GPS}'] ?? data.GPS;
  const gps = nested && typeof nested === 'object' && !Array.isArray(nested) ? (nested as Exif) : null;

  const latitude = coordinate(pick(data, gps, 'Latitude'), pick(data, gps, 'LatitudeRef'), 'S', 'N');
  const longitude = coordinate(pick(data, gps, 'Longitude'), pick(data, gps, 'LongitudeRef'), 'W', 'E');
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  if (latitude === 0 || longitude === 0) return null;
  return { latitude, longitude };
}
