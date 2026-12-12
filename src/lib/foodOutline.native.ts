import { AlphaType, ColorType, Skia } from '@shopify/react-native-skia';

import { FOOD_MASK_SUPPORTED, subjectMask } from '../../modules/food-mask';
import type { FoodOutline } from './photoFilters';

/** Có tách nền được không (bản build iOS 17+ / Android; Expo Go thì không) */
export const OUTLINE_SUPPORTED = FOOD_MASK_SUPPORTED;

const GRID = 96; // thu mặt nạ về lưới 96×96 cho nhanh
const RAYS = 48; // số điểm trên đường viền
const PAD = 0.035; // nét vẽ cách món ăn ~3.5% cạnh ảnh

/**
 * Tìm đường viền quanh món ăn: tách nền → tia từ tâm món ra mọi hướng, lấy điểm xa nhất còn là món.
 * Hợp với món ăn (khối tròn / gần tròn trên đĩa). null nếu không thấy món hoặc món chiếm gần hết ảnh.
 */
export async function foodOutline(photoUri: string): Promise<FoodOutline | null> {
  const mask = await subjectMask(photoUri, 384);
  if (!mask) return null;

  const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(mask.uri));
  if (!image) return null;
  const surface = Skia.Surface.Make(GRID, GRID);
  if (!surface) return null;
  surface
    .getCanvas()
    .drawImageRect(
      image,
      Skia.XYWHRect(0, 0, image.width(), image.height()),
      Skia.XYWHRect(0, 0, GRID, GRID),
      Skia.Paint()
    );
  surface.flush();
  const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
    width: GRID,
    height: GRID,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  if (!pixels) return null;

  // Điểm thuộc món: kênh đỏ > 50% (mặt nạ thang xám)
  const fg: number[] = [];
  let sx = 0;
  let sy = 0;
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      if (pixels[(y * GRID + x) * 4] > 127) {
        fg.push(x, y);
        sx += x + 0.5;
        sy += y + 0.5;
      }
    }
  }
  const count = fg.length / 2;
  if (count < GRID * GRID * 0.01 || count > GRID * GRID * 0.9) return null;
  const cx = sx / count;
  const cy = sy / count;

  // Bán kính xa nhất theo từng hướng
  const radius = new Array<number>(RAYS).fill(-1);
  for (let i = 0; i < fg.length; i += 2) {
    const dx = fg[i] + 0.5 - cx;
    const dy = fg[i + 1] + 0.5 - cy;
    const k = Math.floor(((Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI)) * RAYS) % RAYS;
    radius[k] = Math.max(radius[k], Math.hypot(dx, dy) + 0.7);
  }

  // Hướng không có điểm nào → nội suy từ 2 hướng gần nhất
  const known = radius.map((r, k) => (r >= 0 ? k : -1)).filter((k) => k >= 0);
  if (known.length < 3) return null;
  for (let k = 0; k < RAYS; k++) {
    if (radius[k] >= 0) continue;
    let a = k;
    while (radius[a] < 0) a = (a - 1 + RAYS) % RAYS;
    let b = k;
    while (radius[b] < 0) b = (b + 1) % RAYS;
    const da = (k - a + RAYS) % RAYS;
    const db = (b - k + RAYS) % RAYS;
    radius[k] = (radius[a] * db + radius[b] * da) / (da + db);
  }

  // Làm mượt 2 lượt (bớt răng cưa của lưới)
  let smooth = radius;
  for (let pass = 0; pass < 2; pass++) {
    smooth = smooth.map((r, k) => 0.25 * smooth[(k - 1 + RAYS) % RAYS] + 0.5 * r + 0.25 * smooth[(k + 1) % RAYS]);
  }

  const clamp = (v: number) => Math.min(0.97, Math.max(0.03, v));
  return smooth.map((r, k) => {
    const angle = ((k + 0.5) / RAYS) * 2 * Math.PI - Math.PI;
    const dist = r / GRID + PAD;
    return { x: clamp(cx / GRID + Math.cos(angle) * dist), y: clamp(cy / GRID + Math.sin(angle) * dist) };
  });
}
