import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { colors } from '@/constants/theme';
import { MAX_AMOUNT, formatMoney, parseAmount } from '@/lib/money';
import type { BillItem, BillItemInput } from '@/services/chatService';
import { friendlyError } from '@/services/placeService';

export type BillPerson = { id: string; display_name: string };

type Props = {
  /** Thành viên cuộc trò chuyện (chọn nhanh tên người ăn) */
  people: BillPerson[];
  /** Có → đang sửa dòng này; không → thêm dòng mới */
  item?: BillItem;
  onClose: () => void;
  onSave: (input: BillItemInput) => Promise<void>;
  onDelete?: () => Promise<void>;
};

/** Thêm / sửa 1 dòng: tên người ăn, số tiền, tên món (không bắt buộc) */
export function BillItemSheet({ people, item, onClose, onSave, onDelete }: Props) {
  const insets = useSafeAreaInsets();
  const [userId, setUserId] = useState<string | null>(item?.user_id ?? null);
  const [name, setName] = useState(item?.person_name ?? '');
  const [amountText, setAmountText] = useState(item ? String(item.amount) : '');
  const [dish, setDish] = useState(item?.item_name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = parseAmount(amountText);
  const amountInvalid = amountText.trim().length > 0 && (amount === null || amount > MAX_AMOUNT);

  const pickPerson = (p: BillPerson) => {
    // Bấm lại người đang chọn → bỏ chọn
    if (userId === p.id) {
      setUserId(null);
      return;
    }
    setUserId(p.id);
    setName(p.display_name);
  };

  const save = async () => {
    setError(null);
    if (!name.trim()) return setError('Nhập tên người ăn.');
    if (amount === null || amount > MAX_AMOUNT) return setError('Số tiền chưa hợp lệ.');
    setBusy(true);
    try {
      await onSave({
        person_name: name.trim(),
        user_id: userId,
        amount,
        item_name: dish.trim() || null,
      });
      onClose();
    } catch (e) {
      setError(friendlyError(e) ?? 'Không lưu được');
      setBusy(false);
    }
  };

  // Xoá dòng cần bấm 2 lần (xác nhận ngay trong bảng: hộp thoại chồng lên Modal không mở được trên iOS)
  const [confirmDelete, setConfirmDelete] = useState(false);

  const remove = async () => {
    if (!onDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      await onDelete();
      onClose();
    } catch (e) {
      setError(friendlyError(e) ?? 'Không xoá được');
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <Pressable style={styles.flex} onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" />
        <View
          style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
        >
          <View style={styles.handle} />
          <Text style={styles.title} accessibilityRole="header">
            {item ? 'Sửa dòng' : 'Thêm dòng'}
          </Text>

          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>Người ăn</Text>
            {people.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {people.map((p) => (
                  <Chip key={p.id} label={p.display_name} selected={userId === p.id} onPress={() => pickPerson(p)} />
                ))}
              </ScrollView>
            )}
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={(t) => {
                setName(t);
                // Gõ tay khác với tên đã chọn → coi là người ngoài app
                const picked = people.find((p) => p.id === userId);
                if (picked && picked.display_name !== t) setUserId(null);
              }}
              placeholder="Tên người ăn"
              placeholderTextColor={colors.textMuted}
              maxLength={40}
            />

            <Text style={styles.label}>Số tiền</Text>
            <TextInput
              style={[styles.input, amountInvalid && styles.inputError]}
              value={amountText}
              onChangeText={setAmountText}
              placeholder="vd: 50000, 50k, 1.5tr"
              placeholderTextColor={colors.textMuted}
              keyboardType="numbers-and-punctuation"
              maxLength={14}
            />
            {amount !== null && amount <= MAX_AMOUNT && <Text style={styles.hint}>= {formatMoney(amount)}</Text>}

            <Text style={styles.label}>Tên món (không bắt buộc)</Text>
            <TextInput
              style={styles.input}
              value={dish}
              onChangeText={setDish}
              placeholder="vd: Bún bò đặc biệt"
              placeholderTextColor={colors.textMuted}
              maxLength={60}
            />

            {error && <Text style={styles.error}>{error}</Text>}
          </ScrollView>

          <View style={styles.actions}>
            {onDelete &&
              (confirmDelete ? (
                <Button label="Xoá thật?" variant="danger" size="sm" disabled={busy} onPress={remove} />
              ) : (
                <Pressable
                  style={styles.deleteBtn}
                  onPress={remove}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel="Xoá dòng"
                  accessibilityState={{ disabled: busy }}
                >
                  <Text style={styles.deleteText}>Xoá dòng</Text>
                </Pressable>
              ))}
            <View style={styles.flex} />
            <Button
              label="Huỷ"
              variant="ghost"
              disabled={busy}
              onPress={confirmDelete ? () => setConfirmDelete(false) : onClose}
            />
            <Button label="Lưu" loading={busy} disabled={confirmDelete} onPress={save} />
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
    maxHeight: '88%',
    gap: 10,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  body: { gap: 8, paddingBottom: 8 },
  label: { color: colors.text, fontWeight: '700', fontSize: 14, marginTop: 4 },
  chips: { gap: 6, paddingVertical: 2 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 16,
  },
  inputError: { borderColor: colors.danger },
  hint: { color: colors.accent, fontWeight: '700', fontSize: 13 },
  error: { color: colors.danger, fontSize: 14 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  deleteBtn: { height: 44, justifyContent: 'center', paddingHorizontal: 6 },
  deleteText: { color: colors.danger, fontWeight: '800', fontSize: 15 },
});
