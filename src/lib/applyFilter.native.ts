import { ImageFormat, PaintStyle, Skia, StrokeCap, StrokeJoin, TileMode } from '@shopify/react-native-skia';
import { File, Paths } from 'expo-file-system';

import { drawDoodle } from './doodleDraw';
import { editMatrix, isEdited, vignetteAlpha, type FoodOutline, type PhotoEdit } from './photoFilters';

/** Áp bộ lọc + chỉnh sửa (+ nét vẽ quanh món) lên ảnh → file JPEG mới trong cache (không chỉnh gì thì trả lại ảnh cũ) */
export async function applyEdit(
  uri: string,
  edit: PhotoEdit,
  quality = 92,
  outline: FoodOutline | null = null
): Promise<string> {
  if (!isEdited(edit)) return uri;
  const image = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(uri));
  if (!image) throw new Error('Không đọc được ảnh để chỉnh.');

  const w = image.width();
  const h = image.height();
  const surface = Skia.Surface.Make(w, h);
  if (!surface) throw new Error('Không chỉnh được ảnh, thử lại nhé.');
  const canvas = surface.getCanvas();

  const paint = Skia.Paint();
  const matrix = editMatrix(edit);
  if (matrix) paint.setColorFilter(Skia.ColorFilter.MakeMatrix(matrix));
  canvas.drawImage(image, 0, 0, paint);

  // Tối viền: giống hệt <Vignette> lúc xem trước (ảnh vuông, bán kính 0.75 cạnh)
  const alpha = vignetteAlpha(edit);
  if (alpha > 0) {
    const size = Math.min(w, h);
    const shade = Skia.Paint();
    shade.setShader(
      Skia.Shader.MakeRadialGradient(
        Skia.Point(w / 2, h / 2),
        size * 0.75,
        [Skia.Color('rgba(0,0,0,0)'), Skia.Color('rgba(0,0,0,0)'), Skia.Color(`rgba(0,0,0,${alpha})`)],
        [0, 0.45, 1],
        TileMode.Clamp
      )
    );
    canvas.drawRect(Skia.XYWHRect(0, 0, w, h), shade);
  }

  drawDoodle(canvas, outline, edit.doodle, w, h);

  // Nét vẽ tay: toạ độ 0–1 theo cạnh ảnh (ảnh đã cắt vuông)
  for (const stroke of edit.strokes) {
    if (stroke.points.length === 0) continue;
    const pen = Skia.Paint();
    pen.setAntiAlias(true);
    pen.setStyle(PaintStyle.Stroke);
    pen.setStrokeCap(StrokeCap.Round);
    pen.setStrokeJoin(StrokeJoin.Round);
    pen.setStrokeWidth(stroke.width * Math.min(w, h));
    pen.setColor(Skia.Color(stroke.color));
    const path = Skia.PathBuilder.Make();
    const [first, ...rest] = stroke.points;
    path.moveTo(first.x * w, first.y * h);
    // Chạm 1 cái (không kéo) → chấm tròn
    if (rest.length === 0) path.lineTo(first.x * w + 0.01, first.y * h);
    for (const pt of rest) path.lineTo(pt.x * w, pt.y * h);
    canvas.drawPath(path.detach(), pen);
  }

  surface.flush();
  const bytes = surface.makeImageSnapshot().encodeToBytes(ImageFormat.JPEG, quality);
  const file = new File(Paths.cache, `edited-${Date.now()}.jpg`);
  file.create();
  await file.write(bytes);
  return file.uri;
}
