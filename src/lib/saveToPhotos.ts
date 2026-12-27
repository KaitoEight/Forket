import * as Sharing from 'expo-sharing';

/** Lưu ảnh vào thư viện ảnh; máy chưa có module thư viện ảnh thì mở bảng chia sẻ */
export async function saveToPhotos(uri: string): Promise<'saved' | 'shared' | 'denied'> {
  let media: typeof import('expo-media-library') | null = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    media = require('expo-media-library');
  } catch {
    media = null;
  }
  if (media) {
    try {
      const perm = await media.requestPermissionsAsync(true);
      if (!perm.granted) return 'denied';
      await media.Asset.create(uri);
      return 'saved';
    } catch (e) {
      console.warn('Không lưu thẳng ảnh vào thư viện được, mở bảng chia sẻ:', e);
    }
  }
  await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Lưu ảnh' });
  return 'shared';
}

/**
 * Web: tải mã QR (thẻ <svg> nằm trong `root`) về máy dưới dạng PNG nền trắng, kèm 1 dòng chữ bên dưới.
 * Trả về false nếu không tìm thấy mã.
 */
export async function downloadQrPng(root: unknown, fileName: string, caption: string): Promise<boolean> {
  const svg = (root as HTMLElement | null)?.querySelector?.('svg');
  if (!svg) return false;
  const size = 880;
  const pad = 60;
  const xml = new XMLSerializer().serializeToString(svg);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Không đọc được mã QR'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  });
  const canvas = document.createElement('canvas');
  canvas.width = size + pad * 2;
  canvas.height = size + pad * 2 + 90;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, pad, pad, size, size);
  ctx.fillStyle = '#1F1A14';
  ctx.font = '700 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(caption, canvas.width / 2, size + pad + 80);
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = fileName;
  a.click();
  return true;
}
