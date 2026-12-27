import Ionicons from '@expo/vector-icons/Ionicons';
import { useFonts } from 'expo-font';
import { DefaultTheme, router, Stack, type Href, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Text } from '@/components/AppText';
import { InAppNotifications } from '@/components/InAppNotifications';
import { Button } from '@/components/ui/Button';
import { fontAssets } from '@/constants/fonts';
import { colors, isDark } from '@/constants/theme';
import { markActive } from '@/lib/activity';
import { AlertHost } from '@/lib/appAlert';
import { AuthProvider, useAuth } from '@/lib/auth';
import { installGlobalErrorLogging, logError } from '@/lib/errorLog';
import { takeInvite } from '@/lib/pendingInvite';
import { openFromPush, registerForPush } from '@/lib/push';
import { cancelReminders, isReminderData, syncReminders } from '@/lib/reminders';
import { onWebPushOpen } from '@/lib/webPush';
import { syncWidget } from '@/lib/widget';
import { loadCategories } from '@/services/categoryService';
import { clearMustTry, loadMustTry } from '@/services/mustTryService';

installGlobalErrorLogging();

// Giữ màn chờ (splash) của hệ thống tới khi đọc xong phiên đăng nhập + font → không chớp sang màn xoay vòng
SplashScreen.preventAutoHideAsync().catch(() => {});
/** Phòng khi tải mãi không xong: quá chừng này thì vẫn ẩn splash (màn xoay vòng hiện ra) */
const SPLASH_MAX_MS = 8000;
/** Đặt lại lời nhắc trên máy khi quay lại app: tối đa 1 lần trong chừng này (trừ khi đã sang ngày mới) */
const REMINDER_SYNC_MS = 10 * 60 * 1000;

/** Lỗi khi vẽ màn hình (bất kỳ màn nào) → màn "Thử lại" thay vì app trắng / văng ra */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    logError(error, 'render');
    SplashScreen.hide();
  }, [error]);

  return (
    <View style={styles.crash}>
      <Ionicons name="cloud-offline-outline" size={44} color={colors.textMuted} />
      <Text style={styles.crashTitle}>Có lỗi xảy ra</Text>
      {__DEV__ && <Text style={styles.crashDetail}>{error.message}</Text>}
      <Button label="Thử lại" icon="refresh" size="md" onPress={retry} style={styles.crashBtn} />
    </View>
  );
}

const navTheme = {
  ...DefaultTheme,
  dark: isDark,
  colors: {
    ...DefaultTheme.colors,
    background: colors.bg,
    card: colors.bg,
    text: colors.text,
    primary: colors.accent,
    border: colors.border,
  },
};

// Tab bar (Bản đồ · Bảng tin · Check-in · Tin nhắn · Hồ sơ) là màn chính.
// Camera mở toàn màn hình từ nút Check-in; Bạn bè, chat, hồ sơ, cài đặt mở chồng lên trên.
export default function RootLayout() {
  return (
    <ThemeProvider value={navTheme}>
      <AuthProvider>
        <RootStack />
      </AuthProvider>
      {/* Hộp thoại xác nhận/menu trên web (Alert của react-native-web không hiện nhiều nút) */}
      <AlertHost />
    </ThemeProvider>
  );
}

function RootStack() {
  const { session, loading } = useAuth();
  // Font Be Vietnam Pro (lỗi tải font thì vẫn chạy bằng font hệ thống)
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const userId = session?.user.id;
  const ready = !loading && (fontsLoaded || !!fontError);

  // Đã sẵn sàng (hoặc chờ quá lâu) → ẩn splash của hệ thống
  useEffect(() => {
    if (ready) {
      SplashScreen.hide();
      return;
    }
    const t = setTimeout(() => SplashScreen.hide(), SPLASH_MAX_MS);
    return () => clearTimeout(t);
  }, [ready]);

  // Đăng nhập xong → nạp danh sách loại quán từ server (lỗi thì dùng danh sách dự phòng trong app)
  useEffect(() => {
    if (userId) loadCategories().catch((e) => console.warn('Không nạp được loại quán:', e?.message ?? e));
  }, [userId]);

  // Đăng nhập xong → đăng ký nhận thông báo đẩy cho máy này (chỉ khi đã cho phép; chưa thì hỏi sau, đúng lúc)
  useEffect(() => {
    if (userId) registerForPush();
  }, [userId]);

  // Web: bấm thông báo lúc app đang mở → chuyển màn tại chỗ
  useEffect(() => onWebPushOpen((path) => router.push(path as Href)), []);

  // Widget màn hình chính (iOS): ghi khoá widget của tài khoản đang dùng
  useEffect(() => {
    if (userId) syncWidget();
  }, [userId]);

  // Danh sách quán "Yêu thích" của tài khoản đang dùng (đăng xuất thì xoá khỏi bộ nhớ)
  useEffect(() => {
    if (userId) loadMustTry().catch(() => {});
    else clearMustTry();
  }, [userId]);

  // Lời nhắc check-in / giữ chuỗi (đặt trên máy, chỉ khi đã có quyền thông báo): lúc mở app + khi quay lại app.
  // Đăng xuất / đổi tài khoản → huỷ lời nhắc của tài khoản cũ.
  useEffect(() => {
    if (!userId || Platform.OS === 'web') return;
    let last = new Date();
    syncReminders();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const now = new Date();
      if (now.getTime() - last.getTime() < REMINDER_SYNC_MS && now.getDate() === last.getDate()) return;
      last = now;
      syncReminders();
    });
    return () => {
      sub.remove();
      cancelReminders();
    };
  }, [userId]);

  // Ghi nhận ngày có mở app (mở lần đầu + mỗi lần quay lại app)
  useEffect(() => {
    if (!userId) return;
    markActive();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') markActive();
    });
    return () => sub.remove();
  }, [userId]);

  // Mở link mời khi chưa đăng nhập → đăng nhập / đăng ký xong thì mở trang người mời
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    takeInvite().then((invite) => {
      if (!invite || cancelled) return;
      if (invite.kind === 'group') router.push({ pathname: '/join/[code]', params: { code: invite.code } });
      else router.push({ pathname: '/add/[code]', params: { code: invite.code } });
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Nằm dưới splash của hệ thống (chỉ thấy trên web hoặc khi tải quá lâu)
  if (!ready) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const signedIn = !!session;
  return (
    <GestureHandlerRootView style={styles.root}>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="camera"
            options={{
              presentation: 'fullScreenModal',
              animation: 'slide_from_bottom',
            }}
          />
          <Stack.Screen name="friends" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="chat/[id]" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="chat/new-group" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="chat/info/[id]" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="share-place" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="user/[id]" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="notifications" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="wrapped" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="diary" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="qr" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="settings/index" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="settings/profile" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="settings/privacy" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="settings/blocked" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="settings/password" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="settings/notifications" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="settings/payout" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="premium" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen
            name="intro"
            options={{
              presentation: 'fullScreenModal',
              animation: 'slide_from_bottom',
            }}
          />
        </Stack.Protected>
        {/* Chưa đăng nhập: màn chào (người mới / chào lại) → đăng nhập, đăng ký */}
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="welcome" />
          <Stack.Screen name="sign-in" options={{ animation: 'slide_from_right' }} />
        </Stack.Protected>
        {/* Mở được cả khi chưa / đã đăng nhập (đặt lại mật khẩu xong là đăng nhập luôn; link mời tự xử lý khi chưa đăng nhập) */}
        <Stack.Screen name="add/[code]" />
        <Stack.Screen name="join/[code]" />
        <Stack.Screen name="reset-password" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="support" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="legal/terms" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="legal/privacy" options={{ animation: 'slide_from_right' }} />
      </Stack>
      {/* Banner khi có lời mời kết bạn / tin nhắn mới */}
      {session && <InAppNotifications userId={session.user.id} />}
      {session && Platform.OS !== 'web' && <PushTaps />}
    </GestureHandlerRootView>
  );
}

/** Bấm vào thông báo đẩy (kể cả lúc app đang đóng) → mở đúng màn */
function PushTaps() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response) return;
    if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
      const data = response.notification.request.content.data;
      // Lời nhắc check-in / giữ chuỗi → mở camera
      if (isReminderData(data)) router.push('/camera');
      else openFromPush(data as Parameters<typeof openFromPush>[0]);
    }
    Notifications.clearLastNotificationResponseAsync();
  }, [response]);
  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  splash: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  crash: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 32,
  },
  crashTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  crashDetail: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  crashBtn: { marginTop: 8, alignSelf: 'center' },
});
