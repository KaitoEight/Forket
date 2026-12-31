import { Platform } from 'react-native';

/** Đang chạy bản web trên iPhone / iPad (Safari, Chrome iOS, hoặc đã thêm vào màn hình chính) */
export function isIosWeb() {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}
