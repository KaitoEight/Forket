import { router, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { ScreenHeader, SettingsRow, SettingsSection } from '@/components/SettingsUI';
import { Button } from '@/components/ui/Button';
import { SecureInput } from '@/components/ui/SecureInput';
import { colors, statusBarStyle } from '@/constants/theme';
import { signOut, useAuth, verifyPassword } from '@/lib/auth';
import { forgetLastAccount } from '@/lib/lastAccount';
import { getMyPayoutAccount, isPayoutUnavailable } from '@/services/payoutService';
import { friendlyError } from '@/services/placeService';
import { deleteMyAccount } from '@/services/profileService';
import { appAlert, type AppAlertButton } from '@/lib/appAlert';
import { openPremium, usePremium } from '@/lib/premium';
import { CAN_MANAGE, manageSubscription } from '@/lib/purchases';
import { PREMIUM_UPSELL } from '@/constants/app';

// Màn mới: danh sách đường dẫn có kiểu (.expo/types) chỉ cập nhật khi chạy dev server
const NOTIFICATIONS_ROUTE = '/settings/notifications' as Href;
const PAYOUT_ROUTE = '/settings/payout' as Href;

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { profile, session } = useAuth();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { premium, until } = usePremium();
  const userId = session?.user.id;
  // Server chưa có tài khoản nhận tiền (chưa chạy SQL) → ẩn mục này
  const [payoutOn, setPayoutOn] = useState(() => !isPayoutUnavailable());

  useEffect(() => {
    let active = true;
    getMyPayoutAccount()
      .catch(() => null)
      .finally(() => active && setPayoutOn(!isPayoutUnavailable()));
    return () => {
      active = false;
    };
  }, []);

  const confirmSignOut = () =>
    appAlert('Đăng xuất?', undefined, [
      { text: 'Thôi', style: 'cancel' },
      { text: 'Đăng xuất', icon: 'log-out-outline', style: 'destructive', onPress: () => signOut() },
      {
        text: 'Đăng xuất và quên tài khoản',
        icon: 'person-remove-outline',
        style: 'destructive',
        onPress: async () => {
          // Quên trước: màn chào mở ra ngay khi đăng xuất, không được hiện "Chào lại"
          await forgetLastAccount();
          await signOut();
        },
      },
    ]);

  const manage = () => {
    if (userId) manageSubscription(userId).catch(() => appAlert('Không mở được trang quản lý gói'));
  };

  // Bước 1: xác nhận (gói Premium của store không tự huỷ theo tài khoản). Bước 2: nhập mật khẩu.
  const confirmDelete = () => {
    const storePlan = premium && CAN_MANAGE;
    const buttons: AppAlertButton[] = [
      { text: 'Thôi', style: 'cancel' },
      ...(storePlan ? [{ text: 'Quản lý gói', icon: 'card-outline' as const, onPress: manage }] : []),
      { text: 'Tiếp tục', style: 'destructive', onPress: () => setDeleteOpen(true) },
    ];
    appAlert(
      'Xoá tài khoản?',
      `Ảnh, đánh giá, tin nhắn và bạn bè sẽ bị xoá vĩnh viễn.${storePlan ? ' Gói Premium trên store vẫn gia hạn cho tới khi bạn huỷ.' : ''}`,
      buttons
    );
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title="Cài đặt" />

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        {profile && (
          <View style={styles.me}>
            <Avatar name={profile.display_name} seed={profile.username} uri={profile.avatar_url} size={56} />
            <View style={styles.flex}>
              <Text style={styles.meName} numberOfLines={1}>
                {profile.display_name}
              </Text>
              <Text style={styles.meSub} numberOfLines={1}>
                @{profile.username} · {session?.user.email}
              </Text>
            </View>
          </View>
        )}

        {(premium || PREMIUM_UPSELL) && (
          <SettingsSection>
            <SettingsRow
              icon="diamond-outline"
              label="Forket Premium"
              value={premium && until ? `đến ${new Date(until).toLocaleDateString('vi-VN')}` : undefined}
              onPress={openPremium}
              last
            />
          </SettingsSection>
        )}

        <SettingsSection title="Tài khoản">
          <SettingsRow icon="person-outline" label="Sửa hồ sơ" onPress={() => router.push('/settings/profile')} />
          <SettingsRow icon="qr-code-outline" label="Mã QR kết bạn" onPress={() => router.push('/qr')} />
          {payoutOn && (
            <SettingsRow icon="card-outline" label="Tài khoản nhận tiền" onPress={() => router.push(PAYOUT_ROUTE)} />
          )}
          <SettingsRow
            icon="key-outline"
            label="Đổi mật khẩu"
            onPress={() => router.push('/settings/password')}
            last
          />
        </SettingsSection>

        <SettingsSection>
          <SettingsRow
            icon="notifications-outline"
            label="Thông báo"
            onPress={() => router.push(NOTIFICATIONS_ROUTE)}
            last
          />
        </SettingsSection>

        <SettingsSection title="Quyền riêng tư">
          <SettingsRow
            icon="eye-outline"
            label="Chia sẻ hoạt động"
            value={profile ? (profile.share_activity ? 'Bạn bè' : 'Đang tắt') : undefined}
            onPress={() => router.push('/settings/privacy')}
          />
          <SettingsRow
            icon="search-outline"
            label="Ai tìm được tôi"
            value={profile ? (profile.discoverable === 'qr_only' ? 'Chỉ qua QR' : 'Mọi người') : undefined}
            onPress={() => router.push('/settings/privacy')}
          />
          <SettingsRow
            icon="ban-outline"
            label="Người đã chặn"
            onPress={() => router.push('/settings/blocked')}
            last
          />
        </SettingsSection>

        <SettingsSection title="Khác">
          <SettingsRow icon="sparkles-outline" label="Giới thiệu Forket" onPress={() => router.push('/intro')} />
          <SettingsRow icon="help-circle-outline" label="Hỗ trợ" onPress={() => router.push('/support')} />
          <SettingsRow
            icon="document-text-outline"
            label="Điều khoản sử dụng"
            onPress={() => router.push('/legal/terms')}
          />
          <SettingsRow
            icon="shield-checkmark-outline"
            label="Chính sách quyền riêng tư"
            onPress={() => router.push('/legal/privacy')}
            last
          />
        </SettingsSection>

        <SettingsSection>
          <SettingsRow icon="log-out-outline" label="Đăng xuất" onPress={confirmSignOut} />
          <SettingsRow icon="trash-outline" label="Xoá tài khoản" danger onPress={confirmDelete} last />
        </SettingsSection>
      </ScrollView>

      {deleteOpen && <DeleteAccountSheet username={profile?.username} onClose={() => setDeleteOpen(false)} />}
    </View>
  );
}

/** Bước cuối khi xoá tài khoản: nhập lại mật khẩu (máy đang mở khoá trong tay người khác không xoá được) */
function DeleteAccountSheet({ username, onClose }: { username?: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (!busy) onClose();
  };

  const submit = async () => {
    if (busy || password.length < 6) return;
    setBusy(true);
    setError(null);
    try {
      await verifyPassword(password);
      await deleteMyAccount();
      // Đã đăng xuất → layout tự chuyển về màn chào
    } catch (e: any) {
      setError(friendlyError(e) ?? 'Không xoá được tài khoản');
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel="Đóng" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} accessibilityViewIsModal>
          <Text style={styles.sheetTitle} numberOfLines={2}>
            {username ? `Xoá @${username}?` : 'Xoá tài khoản?'}
          </Text>
          <SecureInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="Mật khẩu"
            autoComplete="current-password"
            returnKeyType="done"
            onSubmitEditing={submit}
            editable={!busy}
            autoFocus
          />
          {error && <Text style={styles.error}>{error}</Text>}
          <Button
            label="Xoá vĩnh viễn"
            variant="danger"
            size="lg"
            full
            loading={busy}
            disabled={password.length < 6}
            onPress={submit}
          />
          <Button label="Thôi" variant="secondary" size="lg" full disabled={busy} onPress={close} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { padding: 16, gap: 22 },
  me: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  meName: { color: colors.text, fontSize: 18, fontWeight: '800' },
  meSub: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 20,
    paddingHorizontal: 16,
    gap: 12,
  },
  sheetTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 50,
    fontSize: 16,
  },
  error: { color: colors.danger, fontSize: 14 },
});
