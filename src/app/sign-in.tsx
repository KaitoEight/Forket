import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { IconButton } from '@/components/IconButton';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { SecureInput } from '@/components/ui/SecureInput';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { colors, statusBarStyle } from '@/constants/theme';
import { authErrorField, isUsernameAvailable, signIn, signUp, USERNAME_RULE, type AuthField } from '@/lib/auth';
import { appAlert } from '@/lib/appAlert';

type Mode = 'signin' | 'signup';
type Errors = Partial<Record<AuthField | 'form', string>>;

const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FIELD_ORDER: AuthField[] = ['email', 'password', 'username'];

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
  const [errors, setErrors] = useState<Errors>({});
  // Username đã có người dùng (kiểm tra ngay khi gõ xong)
  const [taken, setTaken] = useState<string | null>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const usernameRef = useRef<TextInputInstance>(null);
  const displayNameRef = useRef<TextInputInstance>(null);

  const isSignUp = mode === 'signup';

  useEffect(() => {
    const name = username.trim();
    if (!isSignUp || !USERNAME_RULE.test(name)) return;
    let active = true;
    const t = setTimeout(() => {
      isUsernameAvailable(name).then((ok) => {
        if (active) setTaken(ok === false ? name : null);
      });
    }, 400);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [username, isSignUp]);

  /** Lỗi của từng ô theo những gì đang nhập (rỗng = hợp lệ) */
  const checkField = (field: AuthField): string | undefined => {
    if (field === 'email') {
      const mail = email.trim();
      if (!mail) return 'Nhập email';
      if (!EMAIL_RULE.test(mail)) return 'Email không hợp lệ';
    } else if (field === 'password') {
      if (!password) return 'Nhập mật khẩu';
      if (isSignUp && password.length < 6) return 'Mật khẩu cần ít nhất 6 ký tự';
    } else if (isSignUp) {
      const name = username.trim();
      if (!name) return 'Nhập username';
      if (!USERNAME_RULE.test(name)) return 'Username 3–20 ký tự: chữ thường không dấu, số, "_" hoặc "."';
      if (taken === name) return `@${name} đã có người dùng`;
    }
    return undefined;
  };

  /** Rời khỏi ô đã nhập → báo lỗi ngay dưới ô đó */
  const blurCheck = (field: AuthField, value: string) => {
    if (!value) return;
    const msg = checkField(field);
    setErrors((prev) => (prev[field] === msg ? prev : { ...prev, [field]: msg }));
  };

  /** Đang sửa ô nào thì bỏ lỗi của ô đó */
  const clearError = (field: AuthField) =>
    setErrors((prev) => (prev[field] || prev.form ? { ...prev, [field]: undefined, form: undefined } : prev));

  const focusField = (field: AuthField) => {
    const ref = field === 'email' ? emailRef : field === 'password' ? passwordRef : usernameRef;
    ref.current?.focus();
  };

  const submit = async () => {
    if (busy) return;
    const next: Errors = {};
    for (const f of FIELD_ORDER) next[f] = checkField(f);
    setErrors(next);
    const first = FIELD_ORDER.find((f) => next[f]);
    if (first) {
      focusField(first);
      return;
    }
    setBusy(true);
    try {
      if (isSignUp) {
        const { needsEmailConfirm } = await signUp({ email, password, username, displayName });
        if (needsEmailConfirm) {
          appAlert('Mở email để xác nhận tài khoản');
          setMode('signin');
        }
      } else {
        await signIn(email, password);
      }
      // Đăng nhập thành công → layout tự chuyển sang màn camera
    } catch (e: any) {
      const message = e?.message ?? String(e);
      const field = authErrorField(e);
      // Lỗi của ô username chỉ có ở màn đăng ký
      if (field && (field !== 'username' || isSignUp)) {
        setErrors({ [field]: message });
        focusField(field);
      } else {
        setErrors({ form: message });
      }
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
            setErrors({});
          }}
          style={styles.tabs}
        />

        <View style={styles.form}>
          <Field
            ref={emailRef}
            label="Email"
            value={email}
            onChangeText={(t) => {
              setEmail(t);
              clearError('email');
            }}
            onBlur={() => blurCheck('email', email)}
            error={errors.email}
            placeholder="ban@email.com"
            keyboardType="email-address"
            autoComplete="email"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            submitBehavior="submit"
          />
          <Field
            ref={passwordRef}
            label="Mật khẩu"
            value={password}
            onChangeText={(t) => {
              setPassword(t);
              clearError('password');
            }}
            onBlur={() => blurCheck('password', password)}
            error={errors.password}
            placeholder="Ít nhất 6 ký tự"
            secure
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            returnKeyType={isSignUp ? 'next' : 'go'}
            onSubmitEditing={isSignUp ? () => usernameRef.current?.focus() : submit}
            submitBehavior={isSignUp ? 'submit' : 'blurAndSubmit'}
          />
          {isSignUp && (
            <>
              <Field
                ref={usernameRef}
                label="Username"
                value={username}
                onChangeText={(t) => {
                  setUsername(t.toLowerCase().replace(/\s/g, ''));
                  setTaken(null);
                  clearError('username');
                }}
                onBlur={() => blurCheck('username', username)}
                placeholder="vd: an.nguyen"
                error={errors.username ?? (taken && taken === username.trim() ? `@${taken} đã có người dùng` : undefined)}
                autoComplete="username"
                returnKeyType="next"
                onSubmitEditing={() => displayNameRef.current?.focus()}
                submitBehavior="submit"
              />
              <Field
                ref={displayNameRef}
                label="Tên hiển thị"
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="vd: An Nguyễn"
                autoCapitalize="words"
                autoComplete="name"
                returnKeyType="go"
                onSubmitEditing={submit}
              />
            </>
          )}

          {errors.form && (
            <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
              {errors.form}
            </Text>
          )}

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
              accessibilityRole="button"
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
  error,
  secure,
  ...input
}: { label: string; error?: string; secure?: boolean } & ComponentProps<typeof TextInput>) {
  const Input = secure ? SecureInput : TextInput;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Input
        style={[styles.input, !!error && styles.inputError]}
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={label}
        accessibilityHint={error}
        {...input}
      />
      {!!error && (
        <View style={styles.fieldErrorRow} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle" size={14} color={colors.danger} />
          <Text style={styles.fieldError}>{error}</Text>
        </View>
      )}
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
  inputError: { borderColor: colors.danger },
  fieldErrorRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  fieldError: { color: colors.danger, fontSize: 13, flexShrink: 1 },
  error: { color: colors.danger, fontSize: 14 },
  submit: { marginTop: 8 },
  consent: { color: colors.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  consentLink: { color: colors.accent, fontWeight: '700' },
  forgot: { alignSelf: 'center', minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
  forgotText: { color: colors.accent, fontWeight: '700', fontSize: 14 },
});
