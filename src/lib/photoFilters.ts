/**
 * Bộ lọc màu (Premium): ma trận màu 4x5 (R, G, B, A; cột cuối là độ cộng thêm, thang 0–1).
 * Dùng chung cho xem trước (Skia) và lúc xuất ảnh.
 */
export type ColorMatrix = number[];

/** free: người dùng Free cũng dùng được (còn lại xem thử được, khi gửi mới cần Premium) */
export type PhotoFilter = { id: string; name: string; matrix: ColorMatrix | null; free?: boolean };

const IDENTITY: ColorMatrix = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** b áp dụng SAU a */
function then(a: ColorMatrix, b: ColorMatrix): ColorMatrix {
  const out: number[] = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      let v = c === 4 ? b[r * 5 + 4] : 0;
      for (let k = 0; k < 4; k++) v += b[r * 5 + k] * a[k * 5 + c];
      out.push(v);
    }
  }
  return out;
}

const chain = (...ms: ColorMatrix[]) => ms.reduce(then, IDENTITY);

function saturation(s: number): ColorMatrix {
  const [lr, lg, lb] = [0.2126 * (1 - s), 0.7152 * (1 - s), 0.0722 * (1 - s)];
  return [lr + s, lg, lb, 0, 0, lr, lg + s, lb, 0, 0, lr, lg, lb + s, 0, 0, 0, 0, 0, 1, 0];
}

function contrast(c: number): ColorMatrix {
  const t = (1 - c) / 2;
  return [c, 0, 0, 0, t, 0, c, 0, 0, t, 0, 0, c, 0, t, 0, 0, 0, 1, 0];
}

function brightness(b: number): ColorMatrix {
  return [1, 0, 0, 0, b, 0, 1, 0, 0, b, 0, 0, 1, 0, b, 0, 0, 0, 1, 0];
}

/** > 0 ấm hơn (vàng cam), < 0 mát hơn (xanh) */
function temperature(t: number): ColorMatrix {
  return [1 + t, 0, 0, 0, 0, 0, 1 + t * 0.3, 0, 0, 0, 0, 0, 1 - t, 0, 0, 0, 0, 0, 1, 0];
}

/** Nâng vùng tối lên (ảnh "bạc màu" kiểu phim) */
function fade(f: number): ColorMatrix {
  return [1 - f, 0, 0, 0, f, 0, 1 - f, 0, 0, f, 0, 0, 1 - f, 0, f, 0, 0, 0, 1, 0];
}

const SEPIA: ColorMatrix = [
  0.393, 0.769, 0.189, 0, 0, 0.349, 0.686, 0.168, 0, 0, 0.272, 0.534, 0.131, 0, 0, 0, 0, 0, 1, 0,
];

/** Trộn ma trận m với ảnh gốc theo tỉ lệ amount (0–1) */
function mix(m: ColorMatrix, amount: number): ColorMatrix {
  return m.map((v, i) => IDENTITY[i] * (1 - amount) + v * amount);
}

export const PHOTO_FILTERS: PhotoFilter[] = [
  { id: 'none', name: 'Gốc', matrix: null, free: true },
  { id: 'ngon', name: 'Ngon', matrix: chain(saturation(1.25), temperature(0.05), contrast(1.08)), free: true },
  { id: 'tuoi', name: 'Tươi', matrix: chain(saturation(1.4), contrast(1.12)), free: true },
  { id: 'am', name: 'Ấm', matrix: chain(temperature(0.09), saturation(1.08), brightness(0.02)) },
  { id: 'mat', name: 'Mát', matrix: chain(temperature(-0.07), contrast(1.05), brightness(0.02)) },
  { id: 'sang', name: 'Sáng', matrix: chain(brightness(0.07), contrast(0.94), saturation(1.06)) },
  { id: 'phim', name: 'Phim', matrix: chain(saturation(0.85), contrast(0.92), temperature(0.03), fade(0.07)) },
  { id: 'hoaico', name: 'Hoài cổ', matrix: chain(mix(SEPIA, 0.55), contrast(1.05), fade(0.05)) },
  { id: 'dentrang', name: 'Đen trắng', matrix: chain(saturation(0), contrast(1.2)), free: true },
];

export function filterById(id: string) {
  return PHOTO_FILTERS.find((f) => f.id === id) ?? PHOTO_FILTERS[0];
}

// ---------- Chỉnh sửa (kiểu Instagram) ----------

export type AdjustKey = 'brightness' | 'contrast' | 'saturation' | 'warmth' | 'fade' | 'vignette';

/** Mỗi giá trị -100…100 (Phai màu, Tối viền: 0…100) */
export type Adjustments = Record<AdjustKey, number>;

export const ADJUST_TOOLS: { key: AdjustKey; name: string; icon: string; min: number; free?: boolean }[] = [
  { key: 'brightness', name: 'Độ sáng', icon: 'sunny-outline', min: -100, free: true },
  { key: 'contrast', name: 'Tương phản', icon: 'contrast-outline', min: -100, free: true },
  { key: 'saturation', name: 'Bão hoà', icon: 'color-palette-outline', min: -100 },
  { key: 'warmth', name: 'Độ ấm', icon: 'thermometer-outline', min: -100 },
  { key: 'fade', name: 'Phai màu', icon: 'cloudy-outline', min: 0 },
  { key: 'vignette', name: 'Tối viền', icon: 'aperture-outline', min: 0 },
];

export const NO_ADJUSTMENTS: Adjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  fade: 0,
  vignette: 0,
};

// ---------- Vẽ quanh món ăn (cần tách nền: module food-mask, chỉ có ở bản build) ----------

export type DoodleId = 'none' | 'sticker' | 'pen' | 'dots' | 'hearts' | 'sparkles';

export const DOODLES: { id: DoodleId; name: string; icon: string; free?: boolean }[] = [
  { id: 'none', name: 'Không', icon: 'close-outline', free: true },
  { id: 'sticker', name: 'Viền', icon: 'ellipse-outline', free: true },
  { id: 'pen', name: 'Nét bút', icon: 'brush-outline' },
  { id: 'dots', name: 'Chấm bi', icon: 'ellipsis-horizontal' },
  { id: 'hearts', name: 'Tim', icon: 'heart-outline' },
  { id: 'sparkles', name: 'Lấp lánh', icon: 'sparkles-outline' },
];

/** Đường viền quanh món: các điểm theo vòng, toạ độ 0–1 theo cạnh ảnh */
export type FoodOutline = { x: number; y: number }[];

/** 1 nét vẽ tay: toạ độ 0–1 theo cạnh ảnh, bề dày theo tỉ lệ cạnh ảnh (miễn phí cho mọi người) */
export type Stroke = { color: string; width: number; points: { x: number; y: number }[] };

/** Toàn bộ chỉnh sửa của 1 ảnh: bộ lọc + độ mạnh (0–100) + các thanh chỉnh + nét vẽ quanh món + nét vẽ tay */
export type PhotoEdit = {
  filterId: string;
  strength: number;
  adjust: Adjustments;
  doodle: DoodleId;
  strokes: Stroke[];
};

export const NO_EDIT: PhotoEdit = { filterId: 'none', strength: 100, adjust: NO_ADJUSTMENTS, doodle: 'none', strokes: [] };

/** Ma trận màu cuối cùng (null = không đổi màu). Tối viền vẽ riêng, không nằm trong ma trận. */
export function editMatrix(edit: PhotoEdit): ColorMatrix | null {
  const a = edit.adjust;
  const parts: ColorMatrix[] = [];
  const filter = filterById(edit.filterId).matrix;
  if (filter && edit.strength > 0) parts.push(mix(filter, edit.strength / 100));
  if (a.brightness) parts.push(brightness(a.brightness / 400));
  if (a.contrast) parts.push(contrast(1 + a.contrast / 250));
  if (a.saturation) parts.push(saturation(1 + a.saturation / 100));
  if (a.warmth) parts.push(temperature(a.warmth / 800));
  if (a.fade) parts.push(fade(a.fade / 600));
  return parts.length ? chain(...parts) : null;
}

/** Độ đậm của vùng tối ở 4 góc (0–0.75) */
export function vignetteAlpha(edit: PhotoEdit) {
  return (edit.adjust.vignette / 100) * 0.75;
}

/** Bộ lọc có tác dụng không (độ mạnh 0 = như không dùng bộ lọc) */
function hasFilter(edit: PhotoEdit) {
  return edit.filterId !== 'none' && edit.strength > 0;
}

export function isEdited(edit: PhotoEdit) {
  return hasFilter(edit) || edit.doodle !== 'none' || edit.strokes.length > 0 || Object.values(edit.adjust).some((v) => v !== 0);
}

/** Ảnh đang dùng bộ lọc / thanh chỉnh / nét vẽ chỉ dành cho Premium? */
export function usesPremium(edit: PhotoEdit) {
  if (hasFilter(edit) && !filterById(edit.filterId).free) return true;
  if (!DOODLES.find((d) => d.id === edit.doodle)?.free) return true;
  return ADJUST_TOOLS.some((t) => !t.free && edit.adjust[t.key] !== 0);
}

/** Bỏ các hiệu ứng Premium, giữ phần miễn phí */
export function withoutPremium(edit: PhotoEdit): PhotoEdit {
  const adjust = { ...edit.adjust };
  for (const t of ADJUST_TOOLS) if (!t.free) adjust[t.key] = 0;
  return {
    filterId: filterById(edit.filterId).free ? edit.filterId : 'none',
    strength: edit.strength,
    adjust,
    doodle: DOODLES.find((d) => d.id === edit.doodle)?.free ? edit.doodle : 'none',
    strokes: edit.strokes,
  };
}
