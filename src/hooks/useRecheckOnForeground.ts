import { useEffect } from 'react';
import { AppState } from 'react-native';

/** Quay lại app (VD: vừa bật quyền trong Cài đặt của máy) → chạy lại `recheck` */
export function useRecheckOnForeground(recheck: () => unknown) {
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') recheck();
    });
    return () => sub.remove();
  }, [recheck]);
}
