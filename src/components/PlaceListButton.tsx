import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { Text } from '@/components/AppText';
import { appAlert } from '@/lib/appAlert';
import { friendlyError } from '@/services/placeService';

type Props = {
  placeId: string;
  active: boolean;
  toggle: (placeId: string) => Promise<unknown>;
  icon: { on: React.ComponentProps<typeof Ionicons>['name']; off: React.ComponentProps<typeof Ionicons>['name'] };
  label: { on: string; off: string };
  /** Màu viền / icon, nền nhạt khi tắt, nền đậm khi bật */
  tone: { main: string; soft: string; onText: string; offText: string };
  /** Chỉ icon */
  compact?: boolean;
  /** Ô vuông bo góc 48px, không viền (hàng nút của thẻ quán) */
  tile?: boolean;
};

/** Nút bật / tắt một danh sách quán của tôi ("Yêu thích"…) */
export function PlaceListButton({ placeId, active, toggle, icon, label, tone, compact, tile }: Props) {
  const [busy, setBusy] = useState(false);

  const press = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await toggle(placeId);
    } catch (e) {
      appAlert('Không lưu được', friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Pressable
      onPress={press}
      accessibilityRole="button"
      accessibilityLabel={active ? label.on : label.off}
      accessibilityState={{ selected: active, busy }}
      style={({ pressed }) => [
        styles.btn,
        compact && styles.compact,
        { borderColor: tone.main, backgroundColor: active ? tone.main : tone.soft },
        tile && styles.tile,
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={active ? icon.on : icon.off} size={tile ? 20 : 17} color={active ? tone.onText : tone.main} />
      {!compact && <Text style={[styles.text, { color: active ? tone.onText : tone.offText }]}>{active ? label.on : label.off}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  compact: { width: 44, paddingHorizontal: 0 },
  tile: { width: 48, height: 48, borderRadius: 14, borderWidth: 0 },
  pressed: { opacity: 0.8 },
  text: { fontWeight: '800', fontSize: 14 },
});
