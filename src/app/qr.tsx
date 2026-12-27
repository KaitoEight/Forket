import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { ScreenHeader } from '@/components/SettingsUI';
import { Button } from '@/components/ui/Button';
import { SegmentedControl, type SegmentOption } from '@/components/ui/SegmentedControl';
import { colors, lightColors, statusBarStyle } from '@/constants/theme';
import { useRecheckOnForeground } from '@/hooks/useRecheckOnForeground';
import { useAuth } from '@/lib/auth';
import { mustOpenSettings, openAppSettings } from '@/lib/permissions';
import { downloadQrPng, saveToPhotos } from '@/lib/saveToPhotos';
import { setupError } from '@/lib/setupError';
import { findUserByCode } from '@/services/friendService';
import { parseGroupCode } from '@/services/chatService';
import { friendlyError } from '@/services/placeService';
import { friendLink, parseFriendCode, resetFriendCode } from '@/services/profileService';
import { appAlert } from '@/lib/appAlert';

type Tab = 'mine' | 'scan' | 'enter';

const TABS: readonly SegmentOption<Tab>[] = [
  { key: 'mine', label: 'Mã của tôi', icon: 'qr-code' },
  { key: 'scan', label: 'Quét mã', icon: 'scan' },
  { key: 'enter', label: 'Nhập mã', icon: 'keypad' },
];

// Mã QR luôn là mô-đun tối trên nền trắng: mã đảo màu (sáng trên tối) nhiều máy quét không đọc được
const QR_DARK = lightColors.text;
const QR_LIGHT = '#FFFFFF';

export default function QrScreen() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('mine');

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title="Kết bạn bằng QR" />

      <SegmentedControl options={TABS} value={tab} onChange={setTab} style={styles.tabs} />

      {tab === 'mine' ? <MyCode /> : tab === 'scan' ? <Scanner /> : <EnterCode />}
    </View>
  );
}

function MyCode() {
  const { profile, refreshProfile } = useAuth();
  const [resetting, setResetting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const cardRef = useRef<ComponentRef<typeof View>>(null);
  const code = profile?.friend_code;

  const copyText = async (text: string) => {
    try {
      await Clipboard.setStringAsync(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (e: any) {
      appAlert('Không copy được', friendlyError(e));
    }
  };

  if (!profile) return null;
  if (!code) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>
          {setupError('Server chưa bật mã QR: hãy chạy file SQL 20261112000000_profile_privacy.sql trong Supabase.').message}
        </Text>
      </View>
    );
  }

  // Trình duyệt không có navigator.share (VD: Firefox máy tính) → copy link thay vì không làm gì
  const share = () => {
    Share.share({ message: `Kết bạn với mình trên Forket nhé! Mã: ${code}\n${friendLink(code)}` }).catch(() =>
      copyText(friendLink(code))
    );
  };

  /** Lưu thẻ mã QR thành ảnh (web: tải file PNG) để gửi cho bạn bè */
  const saveImage = async () => {
    if (saving || !cardRef.current) return;
    setSaving(true);
    try {
      if (Platform.OS === 'web') {
        const ok = await downloadQrPng(cardRef.current, `forket-${profile.username}.png`, `@${profile.username} · ${code}`);
        if (!ok) throw new Error('Không tìm thấy mã QR');
      } else {
        const uri = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
        const result = await saveToPhotos(uri);
        if (result === 'denied') appAlert('Chưa có quyền lưu ảnh');
        else if (result === 'saved') {
          setSaved(true);
          setTimeout(() => setSaved(false), 1800);
        }
      }
    } catch (e: any) {
      appAlert('Không lưu được ảnh', friendlyError(e));
    } finally {
      setSaving(false);
    }
  };

  const confirmReset = () =>
    appAlert('Đổi mã QR?', 'Mã cũ sẽ không dùng được nữa.', [
      { text: 'Thôi', style: 'cancel' },
      {
        text: 'Đổi mã',
        onPress: async () => {
          setResetting(true);
          try {
            await resetFriendCode();
            await refreshProfile();
          } catch (e: any) {
            appAlert('Không đổi được mã', friendlyError(e));
          } finally {
            setResetting(false);
          }
        },
      },
    ]);

  return (
    <View style={styles.center}>
      <View style={styles.qrCard} ref={cardRef} collapsable={false}>
        <View style={styles.qrUser}>
          <Avatar name={profile.display_name} seed={profile.username} uri={profile.avatar_url} size={44} />
          <View>
            <Text style={styles.qrName}>{profile.display_name}</Text>
            <Text style={styles.muted}>@{profile.username}</Text>
          </View>
        </View>
        <View style={styles.qrBox}>
          {resetting ? (
            <ActivityIndicator color={lightColors.accent} />
          ) : (
            <QRCode value={friendLink(code)} size={220} color={QR_DARK} backgroundColor={QR_LIGHT} />
          )}
        </View>
        <View style={styles.codeRow}>
          <Text style={styles.code} selectable>
            {code}
          </Text>
          <Pressable
            style={({ pressed }) => [styles.copyBtn, copied && styles.copyBtnDone, pressed && styles.copyPressed]}
            onPress={() => copyText(code)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={copied ? 'Đã copy' : 'Copy mã kết bạn'}
          >
            <Ionicons
              name={copied ? 'checkmark' : 'copy-outline'}
              size={20}
              color={copied ? colors.onAccent : colors.accent}
            />
          </Pressable>
        </View>
        {copied && <Text style={styles.copiedText}>Đã copy</Text>}
      </View>

      <View style={styles.actions}>
        <Button label="Chia sẻ mã" icon="share-outline" onPress={share} />
        <Button
          label={saved ? 'Đã lưu' : 'Lưu ảnh'}
          icon={saved ? 'checkmark' : 'download-outline'}
          variant="secondary"
          onPress={saveImage}
          loading={saving}
          disabled={resetting}
        />
      </View>
      <Button label="Đổi mã" icon="refresh" variant="ghost" onPress={confirmReset} disabled={resetting} />
    </View>
  );
}

/** Gõ hoặc dán mã kết bạn (hoặc cả link mời …/add/…) của bạn bè */
function EnterCode() {
  const { profile } = useAuth();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const code = parseFriendCode(text);

  const submit = async () => {
    if (busy || !text.trim()) return;
    setError(null);
    if (!code) {
      setError('Mã không hợp lệ');
      return;
    }
    if (code === profile?.friend_code) {
      setError('Đây là mã của bạn');
      return;
    }
    setBusy(true);
    try {
      const user = await findUserByCode(code);
      if (!user) {
        setError('Không tìm thấy mã này');
        return;
      }
      router.replace({ pathname: '/user/[id]', params: { id: user.id } });
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.center} behavior="padding">
      <Ionicons name="keypad" size={44} color={colors.accent} />
      <Text style={styles.enterTitle}>Nhập mã kết bạn</Text>

      <TextInput
        style={[styles.codeInput, !!error && styles.codeInputError]}
        value={text}
        onChangeText={(t) => {
          setText(t.toUpperCase());
          setError(null);
        }}
        placeholder="K7MQ2XW9"
        placeholderTextColor={colors.border}
        autoCapitalize="characters"
        autoCorrect={false}
        autoFocus
        maxLength={60}
        returnKeyType="go"
        onSubmitEditing={submit}
        accessibilityLabel="Mã kết bạn"
      />
      {error && (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}

      {/* Bấm được ngay khi đã gõ, để mã sai định dạng cũng có báo lỗi */}
      <Button label="Tìm bạn" onPress={submit} loading={busy} disabled={!text.trim()} full />
    </KeyboardAvoidingView>
  );
}

function Scanner() {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  useRecheckOnForeground(getPermission);
  const [looking, setLooking] = useState(false);
  const handled = useRef(false);

  if (!permission) return <View style={styles.flex} />;
  if (!permission.granted) {
    const settings = mustOpenSettings(permission);
    return (
      <View style={styles.center}>
        <Ionicons name="scan" size={48} color={colors.accent} />
        <Text style={styles.muted}>Cần quyền camera để quét mã</Text>
        <Button
          label={settings ? 'Mở Cài đặt' : 'Cho phép camera'}
          icon={settings ? 'settings-outline' : 'camera'}
          onPress={settings ? openAppSettings : requestPermission}
        />
      </View>
    );
  }

  // Nút duy nhất là nút "đóng" của hộp → đóng bằng cách nào (kể cả bấm ra ngoài trên web) cũng quét tiếp được
  const scanAgain = [{ text: 'Quét lại', style: 'cancel' as const, onPress: () => (handled.current = false) }];

  const onScanned = async ({ data }: BarcodeScanningResult) => {
    if (handled.current) return;
    // QR mời vào nhóm chat → mở màn xem trước nhóm
    const groupCode = parseGroupCode(data);
    if (groupCode) {
      handled.current = true;
      router.replace({ pathname: '/join/[code]', params: { code: groupCode } });
      return;
    }
    const code = parseFriendCode(data);
    if (!code) return; // QR không phải của Forket → bỏ qua, quét tiếp
    handled.current = true;
    setLooking(true);
    try {
      const user = await findUserByCode(code);
      if (!user) {
        appAlert('Không tìm thấy', undefined, scanAgain);
        return;
      }
      router.replace({ pathname: '/user/[id]', params: { id: user.id } });
    } catch (e: any) {
      appAlert('Có lỗi', friendlyError(e), scanAgain);
    } finally {
      setLooking(false);
    }
  };

  return (
    <View style={styles.center}>
      <View style={styles.scanFrame}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={looking ? undefined : onScanned}
        />
        {looking && (
          <View style={[StyleSheet.absoluteFill, styles.scanBusy]}>
            <ActivityIndicator color={colors.onPhoto} />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  tabs: { marginHorizontal: 16, marginTop: 8 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  muted: { color: colors.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  qrCard: {
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 28,
    padding: 20,
  },
  qrUser: { flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'flex-start' },
  qrName: { color: colors.text, fontSize: 17, fontWeight: '800' },
  // Nền trắng cả ở chế độ tối → viền yên tĩnh (quiet zone) quanh mã luôn sáng
  qrBox: {
    width: 244,
    height: 244,
    borderRadius: 16,
    backgroundColor: QR_LIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  code: { color: colors.text, fontSize: 22, fontWeight: '900', letterSpacing: 4 },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  copyBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyBtnDone: { backgroundColor: colors.accent },
  copyPressed: { opacity: 0.7 },
  copiedText: { color: colors.accent, fontSize: 12, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 10 },
  enterTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  codeInput: {
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: 16,
    paddingHorizontal: 16,
    height: 58,
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 4,
    textAlign: 'center',
  },
  codeInputError: { borderColor: colors.danger },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  scanFrame: {
    width: 280,
    height: 280,
    borderRadius: 32,
    overflow: 'hidden',
    borderWidth: 4,
    borderColor: colors.accent,
    backgroundColor: colors.surfaceHigh,
  },
  scanBusy: { backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center' },
});
