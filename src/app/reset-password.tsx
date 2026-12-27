import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { IconButton } from '@/components/IconButton';
import { Button } from '@/components/ui/Button';
import { SecureInput } from '@/components/ui/SecureInput';
import { colors, statusBarStyle } from '@/constants/theme';
import { appAlert } from '@/lib/appAlert';
import { resetPasswordWithCode, sendPasswordResetCode } from '@/lib/auth';
import { goBack } from '@/lib/navigation';

/** Supabase chỉ cho gửi lại mã sau 60 giây */
const RESEND_SECONDS = 60;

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
  const [cooldown, setCooldown] = useState(0);
  const passwordRef = useRef<TextInputInstance>(null);

  // Đếm ngược tới lúc gửi lại mã được
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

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
      setCooldown(RESEND_SECONDS);
    });

  const resend = () => {
    if (cooldown <= 0) sendCode();
  };

  const changeEmail = () => {
    setSent(false);
    setCode('');
    setError(null);
  };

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
            <Button label="Gửi mã" size="lg" full loading={busy} onPress={sendCode} style={styles.submit} />
          </View>
        ) : (
          <View style={styles.form}>
            <View style={styles.sentRow}>
              <Text style={styles.sentTo} numberOfLines={1}>
                Mã đã gửi tới {email.trim()}
              </Text>
              <Pressable onPress={changeEmail} disabled={busy} style={styles.linkBox} accessibilityRole="button">
                <Text style={styles.link}>Đổi email</Text>
              </Pressable>
            </View>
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
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              submitBehavior="submit"
            />
            <Text style={styles.label}>Mật khẩu mới</Text>
            <SecureInput
              ref={passwordRef}
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="Ít nhất 6 ký tự"
              autoComplete="new-password"
              returnKeyType="done"
              onSubmitEditing={submit}
            />
            {error && <Text style={styles.error}>{error}</Text>}
            <Button label="Đổi mật khẩu" size="lg" full loading={busy} onPress={submit} style={styles.submit} />
            <Pressable
              onPress={resend}
              disabled={busy || cooldown > 0}
              style={[styles.linkBox, styles.resend]}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy || cooldown > 0 }}
            >
              <Text style={[styles.link, cooldown > 0 && styles.linkMuted]}>
                {cooldown > 0 ? `Gửi lại mã (${cooldown}s)` : 'Gửi lại mã'}
              </Text>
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
  sentRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  sentTo: { flex: 1, color: colors.textMuted, fontSize: 14 },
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
  submit: { marginTop: 10 },
  linkBox: { minHeight: 44, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  resend: { alignSelf: 'center' },
  link: { color: colors.accent, fontWeight: '700', fontSize: 14 },
  linkMuted: { color: colors.textMuted },
});
