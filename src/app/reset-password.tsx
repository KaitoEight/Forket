import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { IconButton } from '@/components/IconButton';
import { colors, radius, statusBarStyle } from '@/constants/theme';
import { appAlert } from '@/lib/appAlert';
import { resetPasswordWithCode, sendPasswordResetCode } from '@/lib/auth';
import { goBack } from '@/lib/navigation';

/** Quên mật khẩu: nhập email → nhận mã → nhập mã + mật khẩu mới (đăng nhập luôn) */
export default function ResetPasswordScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? '');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await task();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () =>
    run(async () => {
      if (!email.trim()) throw new Error('Nhập email của bạn.');
      await sendPasswordResetCode(email);
      setSent(true);
    });

  const submit = () =>
    run(async () => {
      if (code.trim().length < 6) throw new Error('Nhập mã trong email.');
      await resetPasswordWithCode(email, code, password);
      appAlert('Đã đổi mật khẩu');
      router.replace('/');
    });

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <StatusBar style={statusBarStyle} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.backRow}>
          <IconButton icon="chevron-back" label="Quay lại" onPress={() => goBack()} />
        </View>
        <Text style={styles.title}>Quên mật khẩu</Text>

        {!sent ? (
          <View style={styles.form}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="ban@email.com"
              placeholderTextColor={colors.textMuted}
              keyboardType="email-address"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="send"
              onSubmitEditing={sendCode}
            />
            {error && <Text style={styles.error}>{error}</Text>}
            <Pressable style={[styles.submit, busy && styles.dim]} onPress={sendCode} disabled={busy}>
              {busy ? <ActivityIndicator color={colors.onAccent} /> : <Text style={styles.submitText}>Gửi mã</Text>}
            </Pressable>
          </View>
        ) : (
          <View style={styles.form}>
            <Text style={styles.sentTo}>Mã đã gửi tới {email.trim()}</Text>
            <Text style={styles.label}>Mã xác nhận</Text>
            <TextInput
              style={[styles.input, styles.codeInput]}
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
              placeholder="123456"
              placeholderTextColor={colors.textMuted}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={10}
            />
            <Text style={styles.label}>Mật khẩu mới</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="Ít nhất 6 ký tự"
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              autoComplete="new-password"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={submit}
            />
            {error && <Text style={styles.error}>{error}</Text>}
            <Pressable style={[styles.submit, busy && styles.dim]} onPress={submit} disabled={busy}>
              {busy ? <ActivityIndicator color={colors.onAccent} /> : <Text style={styles.submitText}>Đổi mật khẩu</Text>}
            </Pressable>
            <Pressable onPress={sendCode} disabled={busy} hitSlop={8} style={styles.resend}>
              <Text style={styles.link}>Gửi lại mã</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 24 },
  backRow: { height: 52, marginBottom: 8 },
  title: { color: colors.text, fontSize: 28, fontWeight: '900' },
  form: { marginTop: 24, gap: 10 },
  sentTo: { color: colors.textMuted, fontSize: 14, marginBottom: 6 },
  label: { color: colors.text, fontWeight: '700', fontSize: 14, marginTop: 4 },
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
  codeInput: { fontSize: 20, letterSpacing: 6, fontWeight: '800' },
  error: { color: colors.danger, fontSize: 14 },
  submit: {
    marginTop: 10,
    backgroundColor: colors.accent,
    height: 52,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { color: colors.onAccent, fontWeight: '800', fontSize: 16 },
  dim: { opacity: 0.7 },
  resend: { alignSelf: 'center', marginTop: 8 },
  link: { color: colors.accent, fontWeight: '700', fontSize: 14 },
});
