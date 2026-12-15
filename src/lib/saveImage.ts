import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

/** Kết quả lưu ảnh: 'saved' = đã vào thư viện ảnh, 'shared' = đã mở bảng chia sẻ (không lưu thẳng được) */
export type SaveResult = 'saved' | 'shared' | 'denied';

/** Tải ảnh về cache (giữ phần mở rộng để thư viện ảnh nhận đúng định dạng) */
async function download(url: string) {
  const dir = new Directory(Paths.cache, 'saved-images');
  if (!dir.exists) dir.create();
  return File.downloadFileAsync(url, dir, { idempotent: true });
}

/**
 * Lưu ảnh (vd ảnh bạn bè gửi trong chat) vào thư viện ảnh của máy.
 * expo-media-library là module native: bản app cũ chưa có thì tự chuyển sang bảng chia sẻ thay vì lỗi.
 */
export async function saveImageToDevice(url: string): Promise<SaveResult> {
  if (Platform.OS === 'web') {
    window.open(url, '_blank');
    return 'shared';
  }
  const file = await download(url);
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
      await media.Asset.create(file.uri);
      return 'saved';
    } catch (e) {
      console.warn('Không lưu thẳng vào thư viện được, mở bảng chia sẻ:', e);
    }
  }
  await Sharing.shareAsync(file.uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg', dialogTitle: 'Lưu ảnh' });
  return 'shared';
}
