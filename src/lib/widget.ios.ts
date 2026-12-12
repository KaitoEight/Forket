import { ExtensionStorage } from '@bacons/apple-targets';

import { supabase } from './supabase';

/**
 * Widget màn hình chính (targets/widget): app ghi khoá widget + địa chỉ Supabase vào App Group,
 * widget tự gọi RPC widget_feed để lấy ảnh mới nhất của bạn bè (kể cả khi app đang tắt).
 * Expo Go không có module ExtensionStorage → các lệnh dưới đây không làm gì.
 */
const APP_GROUP = 'group.com.flycody.forket';
const storage = new ExtensionStorage(APP_GROUP);

/** Đăng nhập xong / mở app: đảm bảo widget có khoá của tài khoản đang dùng */
export async function syncWidget() {
  try {
    const { data, error } = await supabase.rpc('get_widget_token');
    if (error || typeof data !== 'string') return; // chưa chạy migration widget → bỏ qua
    storage.set('widgetToken', data);
    storage.set('supabaseUrl', process.env.EXPO_PUBLIC_SUPABASE_URL ?? '');
    storage.set('supabaseAnonKey', process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '');
    ExtensionStorage.reloadWidget();
  } catch {
    // widget là tính năng thêm, lỗi không chặn app
  }
}

/** Có ảnh mới (vừa đăng / bảng tin có ảnh mới) → widget tải lại ngay thay vì chờ 15 phút */
export function refreshWidget() {
  try {
    ExtensionStorage.reloadWidget();
  } catch {}
}

/** Đăng xuất (gọi TRƯỚC khi đăng xuất): thu hồi khoá, widget hiện "Mở Forket để đăng nhập" */
export async function clearWidget() {
  try {
    await supabase.rpc('revoke_widget_token');
  } catch {}
  try {
    storage.remove('widgetToken');
    ExtensionStorage.reloadWidget();
  } catch {}
}
