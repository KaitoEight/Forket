import { StatusBar } from 'expo-status-bar';
import { KeyboardAvoidingView, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PayoutAccountForm } from '@/components/chat/PayoutAccountSheet';
import { ScreenHeader } from '@/components/SettingsUI';
import { colors, statusBarStyle } from '@/constants/theme';
import { goBack } from '@/lib/navigation';

/** Cài đặt › Tài khoản nhận tiền (bạn bè quét VietQR để trả lại tiền bill) */
export default function PayoutScreen() {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={[styles.screen, { paddingTop: insets.top + 8 }]} behavior="padding">
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title="Tài khoản nhận tiền" />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <PayoutAccountForm onDone={() => goBack('/profile')} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, width: '100%', maxWidth: 560, alignSelf: 'center' },
});
