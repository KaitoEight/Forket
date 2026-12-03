import { Alert, Linking, Platform } from 'react-native';

import { appAlert } from './appAlert';

type Permission = { granted: boolean; canAskAgain: boolean };

/**
 * Đã từ chối hẳn: hệ điều hành không hiện hộp hỏi quyền nữa (iOS chỉ hỏi đúng 1 lần),
 * bấm "Cho phép" sẽ không có gì xảy ra → phải mở Cài đặt của máy.
 */
export function mustOpenSettings(permission: Permission | null | undefined) {
  return !!permission && !permission.granted && !permission.canAskAgain && Platform.OS !== 'web';
}

/** Mở trang cài đặt của Forket trong Cài đặt của máy */
export function openAppSettings() {
  Linking.openSettings().catch(() => {});
}

/**
 * Hộp "Cần quyền …" kèm nút mở Cài đặt (dùng khi quyền đã bị từ chối hẳn).
 * Dùng Alert gốc của máy: iOS không mở được 2 Modal ngang hàng, mà hộp này hay được gọi
 * từ trong một bảng đang mở (VD: "Hôm nay ăn gì?").
 */
export function askOpenSettings(title: string) {
  if (Platform.OS === 'web') {
    appAlert(title);
    return;
  }
  Alert.alert(title, undefined, [
    { text: 'Đóng', style: 'cancel' },
    { text: 'Mở Cài đặt', onPress: openAppSettings },
  ]);
}
