import { Alert, Platform } from 'react-native';

import { friendlyError, LocationPermissionError } from '@/services/placeService';

import { appAlert } from './appAlert';
import { askOpenSettings } from './permissions';

/** Bấm nút định vị mà không lấy được vị trí → báo rõ lý do (trước đây im lặng, tưởng nút hỏng) */
export function showLocationError(e: unknown) {
  console.warn('Không lấy được vị trí:', e);
  if (e instanceof LocationPermissionError) {
    // Vừa bấm "Không cho phép" thì thôi; đã chặn hẳn mới chỉ chỗ bật lại
    if (e.blocked) askOpenSettings('Cần quyền vị trí');
    return;
  }
  const title = friendlyError(e) ?? 'Không lấy được vị trí';
  // Hay được gọi từ trong một bảng (Modal) đang mở: iOS không mở chồng được appAlert → dùng hộp thoại gốc
  if (Platform.OS === 'web') appAlert(title);
  else Alert.alert(title);
}
