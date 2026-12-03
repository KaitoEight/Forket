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

let installed = false;

/** Lỗi JS không ai bắt (VD: trong onPress) → ghi lại, rồi để React Native xử lý như cũ */
export function installGlobalErrorLogging() {
  const errorUtils = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
  if (installed || !errorUtils) return;
  installed = true;
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error, isFatal) => {
    logError(error, isFatal ? 'fatal' : 'uncaught');
    previous(error, isFatal);
  });
}
