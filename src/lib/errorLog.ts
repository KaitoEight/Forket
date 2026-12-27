import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { supabase } from './supabase';

const MAX_PER_SESSION = 20;
let sent = 0;

/**
 * Ghi lỗi lên server (bảng app_errors) để biết app hỏng ở đâu trên máy người dùng.
 * Chỉ chạy ở bản phát hành, tối đa vài lỗi mỗi lần mở app, không bao giờ ném lỗi ra ngoài.
 */
export function logError(error: unknown, context?: string) {
  if (__DEV__ || sent >= MAX_PER_SESSION) return;
  sent++;
  const e = error instanceof Error ? error : new Error(String(error));
  supabase
    .rpc('log_app_error', {
      msg: e.message.slice(0, 500),
      stack: (e.stack ?? '').slice(0, 4000),
      ctx: context?.slice(0, 200) ?? null,
      plat: Platform.OS,
      ver: Constants.expoConfig?.version ?? null,
    })
    .then(
      () => {},
      () => {}
    );
}

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsLike = { getGlobalHandler(): GlobalHandler; setGlobalHandler(handler: GlobalHandler): void };
type HermesLike = {
  enablePromiseRejectionTracker?: (options: {
    allRejections: boolean;
    onUnhandled: (id: number, error: unknown) => void;
  }) => void;
};

let installed = false;

/**
 * Lỗi JS không ai bắt (VD: trong onPress) và promise bị lỗi mà không ai .catch → ghi lại.
 * Lỗi thường vẫn để React Native xử lý như cũ.
 */
export function installGlobalErrorLogging() {
  if (installed) return;
  installed = true;

  if (Platform.OS === 'web') {
    // Lúc render trang trên server không có window
    if (typeof window === 'undefined') return;
    window.addEventListener('error', (e) => logError(e.error ?? e.message, 'uncaught'));
    window.addEventListener('unhandledrejection', (e) => logError(e.reason, 'unhandled-promise'));
    return;
  }

  const errorUtils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
  if (errorUtils) {
    const previous = errorUtils.getGlobalHandler();
    errorUtils.setGlobalHandler((error, isFatal) => {
      logError(error, isFatal ? 'fatal' : 'uncaught');
      previous(error, isFatal);
    });
  }

  // Bản dev: React Native đã tự theo dõi (hiện cảnh báo trên màn hình) → không ghi đè.
  // Bản phát hành: không ai theo dõi → bật để ghi lên server.
  const hermes = (globalThis as { HermesInternal?: HermesLike }).HermesInternal;
  if (!__DEV__ && hermes?.enablePromiseRejectionTracker) {
    hermes.enablePromiseRejectionTracker({
      allRejections: true,
      onUnhandled: (_id, error) => logError(error, 'unhandled-promise'),
    });
  }
}
