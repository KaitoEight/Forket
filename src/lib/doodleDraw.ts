import {
  Path1DEffectStyle,
  PaintStyle,
  Skia,
  StrokeCap,
  StrokeJoin,
  type SkCanvas,
  type SkPath,
  type SkPathBuilder,
} from '@shopify/react-native-skia';

import type { DoodleId, FoodOutline } from './photoFilters';

/**
 * Vẽ nét trang trí bám quanh viền món ăn. Dùng chung cho xem trước (createPicture) và lúc xuất ảnh,
 * nên ảnh gửi đi giống hệt ảnh xem trước. Chỉ import từ file .native (Skia không vào bản web).
 */

/** Đường cong kín mượt (Catmull-Rom → Bézier) đi qua các điểm viền */
function outlinePath(outline: FoodOutline, w: number, h: number): SkPath {
  const pts = outline.map((p) => ({ x: p.x * w, y: p.y * h }));
  const n = pts.length;
  const path = Skia.PathBuilder.Make();
  path.moveTo(pts[0].x, pts[0].y);
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    path.cubicTo(
      p1.x + (p2.x - p0.x) / 6,
      p1.y + (p2.y - p0.y) / 6,
      p2.x - (p3.x - p1.x) / 6,
      p2.y - (p3.y - p1.y) / 6,
      p2.x,
      p2.y
    );
  }
  path.close();
  return path.detach();
}

function heart(size: number): SkPath {
  const s = size;
  const p = Skia.PathBuilder.Make();
  p.moveTo(0, 0.35 * s);
  p.cubicTo(-0.95 * s, -0.25 * s, -0.45 * s, -0.95 * s, 0, -0.42 * s);
  p.cubicTo(0.45 * s, -0.95 * s, 0.95 * s, -0.25 * s, 0, 0.35 * s);
  p.close();
  return p.detach();
}

/** Ngôi sao 4 cánh cong (lấp lánh) tại (cx, cy) */
function sparkle(path: SkPathBuilder, cx: number, cy: number, r: number) {
  path.moveTo(cx, cy - r);
  path.quadTo(cx, cy, cx + r, cy);
  path.quadTo(cx, cy, cx, cy + r);
  path.quadTo(cx, cy, cx - r, cy);
  path.quadTo(cx, cy, cx, cy - r);
  path.close();
}

function strokePaint(color: string, width: number) {
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setStyle(PaintStyle.Stroke);
  paint.setStrokeWidth(width);
  paint.setStrokeCap(StrokeCap.Round);
  paint.setStrokeJoin(StrokeJoin.Round);
  paint.setColor(Skia.Color(color));
  return paint;
}

function fillPaint(color: string) {
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setColor(Skia.Color(color));
  return paint;
}

const SHADOW = 'rgba(0,0,0,0.22)';

export function drawDoodle(canvas: SkCanvas, outline: FoodOutline | null, id: DoodleId, w: number, h: number) {
  if (!outline || outline.length < 3 || id === 'none') return;
  const S = Math.min(w, h);
  const path = outlinePath(outline, w, h);

  switch (id) {
    case 'sticker': {
      // Viền trắng dày kiểu sticker
      canvas.drawPath(path, strokePaint(SHADOW, S * 0.032));
      canvas.drawPath(path, strokePaint('#FFFFFF', S * 0.022));
      break;
    }
    case 'pen': {
      // Hai nét bút run tay chồng lên nhau
      for (const [seed, color, width] of [
        [3, SHADOW, S * 0.014],
        [3, '#FFFFFF', S * 0.008],
        [11, '#FFFFFF', S * 0.005],
      ] as const) {
        const paint = strokePaint(color, width);
        paint.setPathEffect(Skia.PathEffect.MakeDiscrete(S * 0.025, S * 0.006, seed));
        canvas.drawPath(path, paint);
      }
      break;
    }
    case 'dots': {
      // Gạch dài ~0 + đầu tròn = chấm tròn
      for (const [color, width] of [
        [SHADOW, S * 0.028],
        ['#FFD54A', S * 0.02],
      ] as const) {
        const paint = strokePaint(color, width);
        paint.setPathEffect(Skia.PathEffect.MakeDash([0.01, S * 0.045], 0));
        canvas.drawPath(path, paint);
      }
      break;
    }
    case 'hearts': {
      const stamp = heart(S * 0.03);
      const effect = Skia.PathEffect.MakePath1D(stamp, S * 0.075, 0, Path1DEffectStyle.Rotate);
      const fill = fillPaint('#FF5C8A');
      const edge = strokePaint('#FFFFFF', S * 0.005);
      if (effect) {
        fill.setPathEffect(effect);
        edge.setPathEffect(effect);
      }
      canvas.drawPath(path, fill);
      canvas.drawPath(path, edge);
      break;
    }
    case 'sparkles': {
      // Mỗi dấu: 1 sao lớn + 1 sao nhỏ lệch ra ngoài
      const builder = Skia.PathBuilder.Make();
      sparkle(builder, 0, 0, S * 0.03);
      sparkle(builder, S * 0.035, -S * 0.03, S * 0.013);
      const effect = Skia.PathEffect.MakePath1D(builder.detach(), S * 0.1, 0, Path1DEffectStyle.Rotate);
      const fill = fillPaint('#FFE066');
      const edge = strokePaint('rgba(0,0,0,0.25)', S * 0.004);
      if (effect) {
        fill.setPathEffect(effect);
        edge.setPathEffect(effect);
      }
      canvas.drawPath(path, edge);
      canvas.drawPath(path, fill);
      break;
    }
  }
}
