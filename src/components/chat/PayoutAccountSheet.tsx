import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, radius, type } from '@/constants/theme';
import { findBank, searchBanks } from '@/lib/banks';
import {
  deleteMyPayoutAccount,
  getMyPayoutAccount,
  isPayoutUnavailable,
  normalizeAccountName,
  payoutInputError,
  saveMyPayoutAccount,
  type PayoutAccount,
} from '@/services/payoutService';
import { friendlyError } from '@/services/placeService';

type FormProps = {
  /** Lưu xong (account) hoặc xoá xong (null) */
  onDone?: (account: PayoutAccount | null) => void;
  /** Có → hiện nút Huỷ cạnh nút Lưu (dùng trong bảng trượt) */
  onCancel?: () => void;
};

type LoadState = 'loading' | 'ready' | 'unavailable' | 'error';

// Android không có bàn phím "số + dấu" → bàn phím có hàng số, không tự sửa chữ
const ACCOUNT_KEYBOARD = Platform.OS === 'ios' ? 'numbers-and-punctuation' : Platform.OS === 'android' ? 'visible-password' : 'default';

/**
 * Form tài khoản nhận tiền: chọn ngân hàng (có tìm kiếm), số tài khoản, tên chủ tài khoản, lưu / xoá.
 * Tự tải tài khoản hiện có. Không tự cuộn: đặt trong ScrollView của màn / bảng chứa nó.
 */
export function PayoutAccountForm({ onDone, onCancel }: FormProps) {
  const [load, setLoad] = useState<LoadState>('loading');
  const [attempt, setAttempt] = useState(0);
  const [existing, setExisting] = useState<PayoutAccount | null>(null);
  const [bin, setBin] = useState('');
  const [accountNo, setAccountNo] = useState('');
  const [accountName, setAccountName] = useState('');
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Xoá cần bấm 2 lần (hộp thoại chồng lên Modal không mở được trên iOS)
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let active = true;
    getMyPayoutAccount()
      .then((acc) => {
        if (!active) return;
        if (isPayoutUnavailable()) {
          setLoad('unavailable');
          return;
        }
        setExisting(acc);
        if (acc) {
          setBin(acc.bankBin);
          setAccountNo(acc.accountNo);
          setAccountName(acc.accountName);
        }
        setLoad('ready');
        // Chưa có tài khoản → mở sẵn danh sách ngân hàng
        if (!acc) setPicking(true);
      })
      .catch(() => {
        if (active) setLoad('error');
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const bank = findBank(bin);
  const results = useMemo(() => (picking ? searchBanks(query) : []), [picking, query]);

  const retry = () => {
    setLoad('loading');
    setAttempt((n) => n + 1);
  };

  const pickBank = (next: string) => {
    setBin(next);
    setPicking(false);
    setQuery('');
    setError(null);
  };

  const save = async () => {
    if (busy) return;
    setError(null);
    const input = { bankBin: bin, accountNo, accountName };
    const invalid = payoutInputError(input);
    if (invalid) {
      setError(invalid);
      if (!bin) setPicking(true);
      return;
    }
    setBusy(true);
    try {
      const saved = await saveMyPayoutAccount(input);
      setExisting(saved);
      setAccountNo(saved.accountNo);
      setAccountName(saved.accountName);
      onDone?.(saved);
    } catch (e) {
      setError(friendlyError(e) ?? 'Không lưu được');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      await deleteMyPayoutAccount();
      setExisting(null);
      setBin('');
      setAccountNo('');
      setAccountName('');
      setConfirmDelete(false);
      onDone?.(null);
    } catch (e) {
      setError(friendlyError(e) ?? 'Không xoá được');
    } finally {
      setBusy(false);
    }
  };

  if (load === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  if (load === 'unavailable') return <EmptyState compact icon="card-outline" title="Chưa dùng được" />;
  if (load === 'error') {
    return (
      <EmptyState
        compact
        icon="cloud-offline-outline"
        tone="danger"
        title="Không tải được"
        action={{ label: 'Thử lại', onPress: retry, icon: 'refresh' }}
      />
    );
  }

  return (
    <View style={styles.form}>
      <Text style={styles.label}>Ngân hàng</Text>
      <Pressable
        style={({ pressed }) => [styles.field, styles.bankField, picking && styles.fieldActive, pressed && styles.pressed]}
        onPress={() => setPicking((p) => !p)}
        accessibilityRole="button"
        accessibilityLabel={bank || bin ? `Ngân hàng ${bank?.short ?? bin}` : 'Chọn ngân hàng'}
        accessibilityState={{ expanded: picking }}
      >
        <View style={styles.flex}>
          <Text style={bank || bin ? styles.bankShort : styles.placeholder} numberOfLines={1}>
            {bank?.short ?? (bin || 'Chọn ngân hàng')}
          </Text>
          {bank && (
            <Text style={styles.bankName} numberOfLines={1}>
              {bank.name}
            </Text>
          )}
        </View>
        <Ionicons name={picking ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
      </Pressable>

      {picking && (
        <View style={styles.picker}>
          <View style={styles.search}>
            <Ionicons name="search" size={16} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Tìm ngân hàng"
              placeholderTextColor={colors.textMuted}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              accessibilityLabel="Tìm ngân hàng"
            />
          </View>
          {results.length === 0 ? (
            <Text style={styles.noResult}>Không tìm thấy</Text>
          ) : (
            results.map((b) => {
              const selected = b.bin === bin;
              return (
                <Pressable
                  key={b.bin}
                  style={({ pressed }) => [styles.bankRow, pressed && styles.rowPressed]}
                  onPress={() => pickBank(b.bin)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected, checked: selected }}
                  accessibilityLabel={`${b.short}, ${b.name}`}
                >
                  <View style={styles.flex}>
                    <Text style={styles.rowShort} numberOfLines={1}>
                      {b.short}
                    </Text>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {b.name}
                    </Text>
                  </View>
                  {selected && <Ionicons name="checkmark-circle" size={20} color={colors.accent} />}
                </Pressable>
              );
            })
          )}
        </View>
      )}

      <Text style={styles.label}>Số tài khoản</Text>
      <TextInput
        style={styles.field}
        value={accountNo}
        onChangeText={(t) => {
          setAccountNo(t);
          setConfirmDelete(false);
        }}
        placeholder="Số tài khoản"
        placeholderTextColor={colors.textMuted}
        keyboardType={ACCOUNT_KEYBOARD}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        maxLength={24}
        accessibilityLabel="Số tài khoản"
      />

      <Text style={styles.label}>Chủ tài khoản</Text>
      <TextInput
        style={styles.field}
        value={accountName}
        onChangeText={(t) => {
          setAccountName(t);
          setConfirmDelete(false);
        }}
        // Gõ xong mới bỏ dấu + viết hoa (sửa ngay lúc gõ sẽ phá bộ gõ tiếng Việt)
        onBlur={() => setAccountName((v) => normalizeAccountName(v))}
        placeholder="NGUYEN VAN A"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        maxLength={50}
        accessibilityLabel="Tên chủ tài khoản"
      />

      {error && (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}

      <View style={styles.actions}>
        {existing &&
          (confirmDelete ? (
            <Button label="Xoá thật?" variant="danger" size="sm" disabled={busy} onPress={remove} />
          ) : (
            <Pressable
              style={styles.deleteBtn}
              onPress={remove}
              disabled={busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy }}
            >
              <Text style={styles.deleteText}>Xoá</Text>
            </Pressable>
          ))}
        <View style={styles.flex} />
        {(onCancel || confirmDelete) && (
          <Button
            label="Huỷ"
            variant="ghost"
            disabled={busy}
            onPress={confirmDelete ? () => setConfirmDelete(false) : () => onCancel?.()}
          />
        )}
        <Button label="Lưu" loading={busy && !confirmDelete} disabled={confirmDelete} onPress={save} />
      </View>
    </View>
  );
}

/** Bảng trượt chứa form tài khoản nhận tiền (mở từ thẻ tính tiền trong chat) */
export function PayoutAccountSheet({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved?: (account: PayoutAccount | null) => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <Pressable style={styles.flex} onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" />
        {/* Giữ chạm trong bảng (thẻ tính tiền nằm trong 1 Pressable giữ lâu của chat) */}
        <View
          style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}
          onStartShouldSetResponder={() => true}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
        >
          <View style={styles.handle} />
          <Text style={styles.title} accessibilityRole="header">
            Tài khoản nhận tiền
          </Text>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <PayoutAccountForm
              onCancel={onClose}
              onDone={(acc) => {
                onSaved?.(acc);
                onClose();
              }}
            />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { paddingVertical: 40, alignItems: 'center' },
  form: { gap: 8 },
  label: { ...type.overline, color: colors.textMuted, marginTop: 6 },
  field: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    minHeight: 48,
    fontSize: 16,
  },
  fieldActive: { borderColor: colors.accent },
  bankField: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  bankShort: { color: colors.text, fontSize: 16, fontWeight: '700' },
  bankName: { color: colors.textMuted, fontSize: 12 },
  placeholder: { color: colors.textMuted, fontSize: 16 },
  pressed: { opacity: 0.8 },
  picker: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  searchInput: { flex: 1, height: 44, color: colors.text, fontSize: 15 },
  noResult: { color: colors.textMuted, fontSize: 14, textAlign: 'center', paddingVertical: 16 },
  bankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowPressed: { backgroundColor: colors.surfaceHigh },
  rowShort: { color: colors.text, fontSize: 15, fontWeight: '700' },
  rowName: { color: colors.textMuted, fontSize: 12 },
  error: { color: colors.danger, fontSize: 14 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  deleteBtn: { height: 44, justifyContent: 'center', paddingHorizontal: 6 },
  deleteText: { color: colors.danger, fontWeight: '800', fontSize: 15 },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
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
  body: { paddingBottom: 8 },
});
