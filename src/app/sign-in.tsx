import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState, type ComponentProps } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { IconButton } from '@/components/IconButton';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { SecureInput } from '@/components/ui/SecureInput';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { colors, statusBarStyle } from '@/constants/theme';
import { signIn, signUp } from '@/lib/auth';
import { appAlert } from '@/lib/appAlert';

type Mode = 'signin' | 'signup';

const MODES: { key: Mode; label: string }[] = [
  { key: 'signin', label: 'Đăng nhập' },
  { key: 'signup', label: 'Đăng ký' },
];

export default function SignInScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ mode?: Mode }>();
  const [mode, setMode] = useState<Mode>(params.mode === 'signup' ? 'signup' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSignUp = mode === 'signup';

  const submit = async () => {
    setError(null);
    if (!email.trim() || password.length < 6) {
      setError('Nhập email và mật khẩu (ít nhất 6 ký tự).');
      return;
    }
    setBusy(true);
    try {
      if (isSignUp) {
        const { needsEmailConfirm } = await signUp({ email, password, username, displayName });
        if (needsEmailConfirm) {
          appAlert(
            'Kiểm tra email',
            'Mở link xác nhận trong email rồi quay lại đăng nhập nhé.'
          );
          setMode('signin');
        }
      } else {
        await signIn(email, password);
      }
      // Đăng nhập thành công → layout tự chuyển sang màn camera
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior="padding"
    >
      <StatusBar style={statusBarStyle} />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.backRow}>
          {router.canGoBack() && <IconButton icon="chevron-back" label="Quay lại" onPress={() => router.back()} />}
        </View>
        <BrandMark size={72} />
        <Text style={styles.title}>Forket</Text>
        <Text style={styles.subtitle}>Review chân thật, từ bạn bè</Text>

        <SegmentedControl
          options={MODES}
          value={mode}
          onChange={(m) => {
            setMode(m);
            setError(null);
          }}
          style={styles.tabs}
        />

        <View style={styles.form}>
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="ban@email.com"
            keyboardType="email-address"
            autoComplete="email"
          />
          <Field
            label="Mật khẩu"
            value={password}
            onChangeText={setPassword}
            placeholder="Ít nhất 6 ký tự"
            secure
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
          />
          {isSignUp && (
            <>
              <Field
                label="Username"
                value={username}
                onChangeText={(t) => setUsername(t.toLowerCase().replace(/\s/g, ''))}
                placeholder="vd: an.nguyen"
                hint="Bạn bè tìm bạn bằng @username"
                autoComplete="username"
              />
              <Field
                label="Tên hiển thị"
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="vd: An Nguyễn"
                autoCapitalize="words"
                autoComplete="name"
              />
            </>
          )}

          {error && <Text style={styles.error}>{error}</Text>}

          <Button
            label={isSignUp ? 'Tạo tài khoản' : 'Đăng nhập'}
            size="lg"
            full
            loading={busy}
            onPress={submit}
            style={styles.submit}
          />

          {isSignUp ? (
            <Text style={styles.consent}>
              Khi tạo tài khoản, bạn đồng ý với{' '}
              <Text style={styles.consentLink} onPress={() => router.push('/legal/terms')}>
                Điều khoản sử dụng
              </Text>{' '}
              và{' '}
              <Text style={styles.consentLink} onPress={() => router.push('/legal/privacy')}>
                Chính sách quyền riêng tư
              </Text>
              .
            </Text>
          ) : (
            <Pressable
              style={styles.forgot}
              hitSlop={8}
              onPress={() => router.push({ pathname: '/reset-password', params: { email: email.trim() } })}
            >
              <Text style={styles.forgotText}>Quên mật khẩu?</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({
  label,
  hint,
  secure,
  ...input
}: { label: string; hint?: string; secure?: boolean } & ComponentProps<typeof TextInput>) {
  const Input = secure ? SecureInput : TextInput;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Input
        style={styles.input}
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        {...input}
      />
      {hint && <Text style={styles.hint}>{hint}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 24, alignItems: 'center' },
  backRow: { alignSelf: 'stretch', height: 52, marginBottom: 8 },
  title: { color: colors.text, fontSize: 34, fontWeight: '900', marginTop: 8 },
  subtitle: { color: colors.textMuted, fontSize: 15, marginTop: 6, textAlign: 'center' },
  tabs: { marginTop: 32, alignSelf: 'stretch' },
  form: { alignSelf: 'stretch', marginTop: 24, gap: 14 },
  field: { gap: 6 },
  label: { color: colors.text, fontWeight: '700', fontSize: 14 },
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
  hint: { color: colors.textMuted, fontSize: 12 },
  error: { color: colors.danger, fontSize: 14 },
  submit: { marginTop: 8 },
  consent: { color: colors.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  consentLink: { color: colors.accent, fontWeight: '700' },
  forgot: { alignSelf: 'center', paddingVertical: 4 },
  forgotText: { color: colors.accent, fontWeight: '700', fontSize: 14 },
});
