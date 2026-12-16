import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Pressable } from 'react-native';

import { appAlert } from '@/lib/appAlert';
import { colors } from '@/constants/theme';

/**
 * CHỖ DÀNH CHO STICKER (chưa làm).
 * Sau này: sticker cắt từ ảnh (cut-out kiểu Instagram / TikTok) sẽ mở ở đây — thay `onPress` bằng bảng chọn
 * sticker và gửi như 1 tin nhắn ảnh (kind 'image'/'sticker'). Hiện chỉ báo "sắp có".
 * Emoji thì dùng bàn phím emoji của máy.
 */
export function StickerSlot({ onOpen }: { onOpen?: () => void }) {
  return (
    <Pressable
      accessibilityLabel="Sticker"
      hitSlop={6}
      onPress={onOpen ?? (() => appAlert('Sticker sắp có'))}
    >
      <MaterialCommunityIcons name="sticker-emoji" size={24} color={colors.textMuted} />
    </Pressable>
  );
}
