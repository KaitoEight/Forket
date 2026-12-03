/** Lời nhắn chung khi có lỗi mà người dùng không tự sửa được */
export const GENERIC_ERROR = 'Có lỗi xảy ra, thử lại sau nhé.';

/**
 * Lỗi do server thiếu bước cài đặt (chưa chạy file SQL…).
 * Lúc phát triển: hiện hướng dẫn cho người làm app. Bản phát hành: người dùng chỉ thấy lời nhắn chung.
 */
export function setupError(devHint: string) {
  if (__DEV__) return new Error(devHint);
  console.warn(devHint);
  return new Error(GENERIC_ERROR);
}
