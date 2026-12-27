import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { TagPicker } from '@/components/TagPicker';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { colors } from '@/constants/theme';
import {
  friendlyError,
  PRICE_LEVELS,
  setPlaceInfo,
  updatePlace,
  type MapPlace,
  type PlaceInfo,
} from '@/services/placeService';
import { appAlert } from '@/lib/appAlert';

type Props = {
  place: MapPlace;
  /** Giờ mở cửa + mức giá hiện có */
  info: PlaceInfo | null;
  /** Người ghim quán: sửa được tên + địa chỉ; người khác chỉ sửa tag */
  isOwner: boolean;
  onClose: () => void;
  onSaved: (patch: Pick<MapPlace, 'name' | 'address' | 'tags'>, info: PlaceInfo) => void;
};

export function PlaceEditSheet({ place, info, isOwner, onClose, onSaved }: Props) {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(place.name);
  const [address, setAddress] = useState(place.address ?? '');
  const [tags, setTags] = useState<string[]>(place.tags ?? []);
  const [hours, setHours] = useState(info?.open_hours ?? '');
  const [level, setLevel] = useState<number | null>(info?.price_level ?? null);
  const [saving, setSaving] = useState(false);

  const oldInfo: PlaceInfo = { open_hours: info?.open_hours ?? null, price_level: info?.price_level ?? null };
  const sameTags = tags.length === (place.tags ?? []).length && tags.every((t) => place.tags.includes(t));
  const dirty =
    (isOwner && (name.trim() !== place.name || (address.trim() || null) !== (place.address ?? null))) ||
    !sameTags ||
    (hours.trim() || null) !== oldInfo.open_hours ||
    level !== oldInfo.price_level;

  // Đã sửa mà bấm ra ngoài / nút Huỷ / nút back → hỏi lại cho khỏi mất.
  // Bảng này là Modal: iOS không mở được bảng chọn của appAlert chồng lên → dùng hộp thoại gốc.
  const requestClose = () => {
    if (saving) return;
    if (!dirty) return onClose();
    const ask = Platform.OS === 'ios' ? Alert.alert : appAlert;
    ask('Bỏ thay đổi?', undefined, [
      { text: 'Sửa tiếp', style: 'cancel' },
      { text: 'Bỏ', style: 'destructive', onPress: onClose },
    ]);
  };

  const save = async () => {
    if (isOwner && !name.trim()) {
      appAlert('Thiếu tên quán');
      return;
    }
    setSaving(true);
    const patch = isOwner
      ? { name: name.trim(), address: address.trim() || null, tags }
      : { name: place.name, address: place.address, tags };
    try {
      await updatePlace(place.id, patch);
    } catch (e) {
      appAlert('Không lưu được', friendlyError(e));
      setSaving(false);
      return;
    }
    // Tên / loại quán đã lưu → cập nhật thẻ quán ngay, dù bước sau có lỗi
    onSaved(patch, oldInfo);
    const nextInfo: PlaceInfo = { open_hours: hours.trim() || null, price_level: level };
    try {
      // Chỉ gọi khi có thay đổi (server cũ chưa có hàm này vẫn lưu được loại quán)
      if (nextInfo.open_hours !== oldInfo.open_hours || nextInfo.price_level !== oldInfo.price_level) {
        await setPlaceInfo(place.id, nextInfo);
        onSaved(patch, nextInfo);
      }
      onClose();
    } catch (e) {
      appAlert('Chưa lưu được giờ mở cửa, mức giá', friendlyError(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={requestClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <Pressable style={styles.flex} onPress={requestClose} accessibilityLabel="Đóng" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />
          <Text style={styles.title}>Sửa thông tin quán</Text>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            {isOwner && (
              <>
                <Text style={styles.label}>Tên quán</Text>
                <TextInput
                  style={styles.input}
                  value={name}
                  onChangeText={setName}
                  maxLength={120}
                  placeholderTextColor={colors.textMuted}
                />
                <Text style={styles.label}>Địa chỉ</Text>
                <TextInput
                  style={styles.input}
                  value={address}
                  onChangeText={setAddress}
                  placeholder="Số nhà, đường…"
                  placeholderTextColor={colors.textMuted}
                />
              </>
            )}
            <Text style={styles.label}>Loại quán</Text>
            <TagPicker value={tags} onChange={setTags} />

            <Text style={styles.label}>Giờ mở cửa</Text>
            <TextInput
              style={styles.input}
              value={hours}
              onChangeText={setHours}
              placeholder="vd: 06:00 – 21:00, nghỉ thứ Hai"
              placeholderTextColor={colors.textMuted}
              maxLength={80}
            />

            <Text style={styles.label}>Mức giá / người</Text>
            <View style={styles.levels}>
              {PRICE_LEVELS.map((p) => {
                const on = level === p.level;
                return <Chip key={p.level} label={p.label} selected={on} onPress={() => setLevel(on ? null : p.level)} />;
              })}
            </View>
          </ScrollView>
          <View style={styles.actions}>
            <Button variant="ghost" label="Huỷ" onPress={requestClose} disabled={saving} />
            <Button label="Lưu" onPress={save} loading={saving} style={styles.save} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: 16,
    maxHeight: '85%',
    gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  body: { gap: 8, paddingBottom: 8 },
  label: { color: colors.text, fontWeight: '700', fontSize: 14, marginTop: 4 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 46,
    fontSize: 15,
  },
  levels: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  save: { minWidth: 96 },
});
