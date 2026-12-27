import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, StyleSheet, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { ScreenHeader } from '@/components/SettingsUI';
import { Button } from '@/components/ui/Button';
import { SecureInput } from '@/components/ui/SecureInput';
import { colors, statusBarStyle } from '@/constants/theme';
import { verifyPassword } from '@/lib/auth';
import { changePassword } from '@/services/profileService';
import { appAlert } from '@/lib/appAlert';
import { goBack } from '@/lib/navigation';

export default function PasswordScreen() {
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const newRef = useRef<TextInputInstance>(null);
  const confirmRef = useRef<TextInputInstance>(null);

  const ready = current.length >= 6 && password.length >= 6 && confirm.length > 0;

  const submit = async () => {
    if (busy || !ready) return;
    setError(null);
    if (password !== confirm) {
      setError('Hai mật khẩu chưa khớp.');
      return;
    }
    setBusy(true);
    try {
      // Xác nhận mật khẩu hiện tại (cũng làm mới phiên đăng nhập nếu server yêu cầu đăng nhập gần đây)
      await verifyPassword(current);
      await changePassword(password);
      appAlert('Đã đổi mật khẩu');
      goBack();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={[styles.screen, { paddingTop: insets.top + 8 }]} behavior="padding">
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title="Đổi mật khẩu" />
      <View style={styles.content}>
        <SecureInput
          style={styles.input}
          value={current}
          onChangeText={setCurrent}
          placeholder="Mật khẩu hiện tại"
          autoComplete="current-password"
          returnKeyType="next"
          onSubmitEditing={() => newRef.current?.focus()}
          submitBehavior="submit"
          autoFocus
        />
        <SecureInput
          ref={newRef}
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          placeholder="Mật khẩu mới (ít nhất 6 ký tự)"
          autoComplete="new-password"
          returnKeyType="next"
          onSubmitEditing={() => confirmRef.current?.focus()}
          submitBehavior="submit"
        />
        <SecureInput
          ref={confirmRef}
          style={styles.input}
          value={confirm}
          onChangeText={setConfirm}
          placeholder="Nhập lại mật khẩu mới"
          autoComplete="new-password"
          returnKeyType="done"
          onSubmitEditing={submit}
        />
        {error && <Text style={styles.error}>{error}</Text>}
        <Button
          label="Đổi mật khẩu"
          size="lg"
          full
          loading={busy}
          disabled={!ready}
          onPress={submit}
          style={styles.submit}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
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
  error: { color: colors.danger, fontSize: 14 },
  submit: { marginTop: 4 },
});
