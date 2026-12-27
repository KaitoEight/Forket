import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';

import { Text } from '@/components/AppText';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, lightColors, radius, type } from '@/constants/theme';
import { findBank } from '@/lib/banks';
import { formatMoney } from '@/lib/money';
import { saveToPhotos } from '@/lib/saveToPhotos';
import { buildVietQR, vietQRPurpose } from '@/lib/vietqr';
import { usePayoutAccount } from '@/services/payoutService';

type Props = {
  /** Người tạo bảng — người nhận tiền */
  ownerId: string;
  ownerName?: string | null;
  /** Số tiền mình còn nợ trong bảng này */
  amount: number;
  billTitle?: string | null;
  /** Bấm "Đã chuyển" → đánh dấu các dòng của mình là đã trả */
  onMarkPaid?: () => void;
  onClose: () => void;
};

type CopyKey = 'account' | 'amount' | 'note';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'denied' | 'error';

const QR_SIZE = 200;
const QR_DARK = lightColors.text;
const QR_LIGHT = '#FFFFFF';
const COPIED_MS = 1500;

/** Trả lại tiền cho người tạo bảng: mã VietQR (đã điền số tiền + nội dung), số tài khoản, nút chép */
export function PayBackSheet({ ownerId, ownerName, amount, billTitle, onMarkPaid, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const { account, loading } = usePayoutAccount(ownerId);
  const [copied, setCopied] = useState<CopyKey | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cardRef = useRef<ComponentRef<typeof View>>(null);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    []
  );

  const note = vietQRPurpose(`Forket ${billTitle?.trim() || 'Tinh tien'}`);
  const qr = useMemo(() => {
    if (!account) return null;
    try {
      return buildVietQR({ bankBin: account.bankBin, accountNo: account.accountNo, amount, purpose: note });
    } catch {
      return null;
    }
  }, [account, amount, note]);
  const bank = account ? findBank(account.bankBin) : undefined;
  const receiver = ownerName?.trim() || account?.accountName || '';

  const copy = async (key: CopyKey, value: string) => {
    try {
      await Clipboard.setStringAsync(value);
    } catch {
      return;
    }
    setCopied(key);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(null), COPIED_MS);
  };

  const saveQr = async () => {
    if (saveStatus === 'saving' || !cardRef.current) return;
    setSaveStatus('saving');
    try {
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
      const result = await saveToPhotos(uri);
      setSaveStatus(result === 'saved' ? 'saved' : result === 'denied' ? 'denied' : 'idle');
    } catch (e) {
      console.warn('Không lưu được mã QR:', e);
      setSaveStatus('error');
    }
  };

  const saveLabel =
    saveStatus === 'saved'
      ? 'Đã lưu'
      : saveStatus === 'denied'
        ? 'Chưa có quyền'
        : saveStatus === 'error'
          ? 'Không lưu được'
          : 'Lưu mã QR';

  const infoRow = (key: CopyKey, label: string, value: string, copyValue = value) => (
    <View style={[styles.infoRow, key === 'note' && styles.infoRowLast]}>
      <View style={styles.flex}>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue} numberOfLines={1} selectable>
          {value}
        </Text>
      </View>
      <Pressable
        style={({ pressed }) => [styles.copyBtn, pressed && styles.pressed]}
        hitSlop={4}
        onPress={() => copy(key, copyValue)}
        accessibilityRole="button"
        accessibilityLabel={copied === key ? 'Đã chép' : `Chép ${label.toLowerCase()}`}
      >
        <Ionicons
          name={copied === key ? 'checkmark' : 'copy-outline'}
          size={18}
          color={copied === key ? colors.fresh : colors.accentText}
        />
      </Pressable>
    </View>
  );

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Pressable style={styles.flex} onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" />
        {/* Giữ chạm trong bảng (thẻ tính tiền nằm trong 1 Pressable giữ lâu của chat) */}
        <View
          style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}
          onStartShouldSetResponder={() => true}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
        >
          <View style={styles.handle} />
          {amount <= 0 ? (
            // Đã trả hết trong lúc bảng đang mở (người tạo tick hộ)
            <EmptyState compact icon="checkmark-done" title="Đã trả đủ" />
          ) : loading ? (
            <View style={styles.center}>
              <ActivityIndicator color={colors.accent} />
            </View>
          ) : !account || !qr ? (
            <EmptyState compact icon="card-outline" title="Chưa có tài khoản nhận tiền" />
          ) : (
            <ScrollView contentContainerStyle={styles.body}>
              <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
                {receiver ? `Trả lại ${receiver}` : 'Trả lại'}
              </Text>

              {/* Phần này được lưu thành ảnh: luôn nền sáng để app ngân hàng quét được */}
              <View ref={cardRef} collapsable={false} style={styles.qrCard}>
                <View accessible accessibilityRole="image" accessibilityLabel="Mã VietQR">
                  <QRCode value={qr} size={QR_SIZE} color={QR_DARK} backgroundColor={QR_LIGHT} ecl="M" />
                </View>
                <Text style={styles.qrAmount}>{formatMoney(amount)}</Text>
                <Text style={styles.qrName} numberOfLines={1}>
                  {account.accountName}
                </Text>
                <Text style={styles.qrBank} numberOfLines={1}>
                  {bank?.short ?? account.bankBin} · {account.accountNo}
                </Text>
              </View>

              <View style={styles.info}>
                {infoRow('account', 'Số tài khoản', `${account.accountNo} · ${bank?.short ?? account.bankBin}`, account.accountNo)}
                {infoRow('amount', 'Số tiền', formatMoney(amount), String(Math.round(amount)))}
                {infoRow('note', 'Nội dung', note)}
              </View>

              <View style={styles.actions}>
                {Platform.OS !== 'web' && (
                  <Button
                    label={saveLabel}
                    icon={saveStatus === 'saved' ? 'checkmark-circle' : 'download-outline'}
                    variant="secondary"
                    loading={saveStatus === 'saving'}
                    disabled={saveStatus === 'saved'}
                    onPress={saveQr}
                    style={styles.flex}
                  />
                )}
                {onMarkPaid && (
                  <Button
                    label="Đã chuyển"
                    icon="checkmark-done"
                    onPress={() => {
                      onMarkPaid();
                      onClose();
                    }}
                    style={styles.flex}
                  />
                )}
              </View>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

const L = lightColors;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { paddingVertical: 48, alignItems: 'center' },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 10,
    paddingHorizontal: 16,
    maxHeight: '92%',
    gap: 10,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border },
  body: { gap: 14, paddingBottom: 4 },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  qrCard: {
    alignSelf: 'center',
    alignItems: 'center',
    gap: 2,
    padding: 16,
    borderRadius: radius.card,
    backgroundColor: QR_LIGHT,
    borderWidth: 1,
    borderColor: L.border,
  },
  qrAmount: { color: L.accent, fontSize: 22, fontWeight: '900', marginTop: 10 },
  qrName: { color: L.text, fontSize: 14, fontWeight: '800', maxWidth: QR_SIZE + 20 },
  qrBank: { color: L.textMuted, fontSize: 13, fontWeight: '600', maxWidth: QR_SIZE + 20 },
  info: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.card,
    overflow: 'hidden',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  infoRowLast: { borderBottomWidth: 0 },
  infoLabel: { ...type.overline, color: colors.textMuted },
  infoValue: { color: colors.text, fontSize: 15, fontWeight: '700' },
  copyBtn: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: colors.accentSoft },
  actions: { flexDirection: 'row', gap: 10 },
});
