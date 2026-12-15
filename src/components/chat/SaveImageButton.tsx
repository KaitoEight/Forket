import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { Text } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';
import { saveImageToDevice } from '@/lib/saveImage';

type Status = 'idle' | 'saving' | 'saved' | 'denied' | 'error';

/** Nút "Lưu ảnh" trong màn xem ảnh toàn màn hình (báo kết quả ngay trên nút vì hộp thoại sẽ nằm sau màn xem ảnh) */
export function SaveImageButton({ url }: { url: string }) {
  const [status, setStatus] = useState<Status>('idle');

  const save = async () => {
    if (status === 'saving') return;
    setStatus('saving');
    try {
      const result = await saveImageToDevice(url);
      setStatus(result === 'saved' ? 'saved' : result === 'denied' ? 'denied' : 'idle');
    } catch {
      setStatus('error');
    }
  };

  const label =
    status === 'saved'
      ? 'Đã lưu vào thư viện'
      : status === 'denied'
        ? 'Chưa có quyền lưu ảnh (bật trong Cài đặt)'
        : status === 'error'
          ? 'Không lưu được, bấm để thử lại'
          : 'Lưu ảnh';

  return (
    <Pressable style={styles.btn} onPress={save} disabled={status === 'saved'} accessibilityLabel="Lưu ảnh vào máy">
      {status === 'saving' ? (
        <ActivityIndicator color={colors.onPhoto} />
      ) : (
        <Ionicons name={status === 'saved' ? 'checkmark-circle' : 'download-outline'} size={20} color={colors.onPhoto} />
      )}
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  text: { color: colors.onPhoto, fontWeight: '700', fontSize: 14 },
});
