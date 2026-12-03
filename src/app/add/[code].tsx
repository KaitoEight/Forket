import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { pageMeta } from '@/lib/pageMeta';
import { rememberInvite } from '@/lib/pendingInvite';
import { findUserByCode } from '@/services/friendService';
import { parseFriendCode } from '@/services/profileService';

// Bản xem trước khi link mời được gửi vào Zalo, Messenger…
export const generateMetadata = pageMeta('Kết bạn với mình trên Forket nhé!');

/**
 * Mở từ link mời (https://…/add/CODE hoặc forket://add/CODE) → chuyển tới trang người đó.
 * Chưa đăng nhập → giữ mã lại, đăng nhập / đăng ký xong sẽ mở lại trang này (xem _layout).
 */
export default function AddByCodeScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { session } = useAuth();
  const signedIn = !!session;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) return;
    if (!signedIn) {
      const valid = parseFriendCode(code);
      (valid ? rememberInvite(valid) : Promise.resolve()).then(() => router.replace('/welcome'));
      return;
    }
    let cancelled = false;
    findUserByCode(code)
      .then((user) => {
        if (cancelled) return;
        if (user) router.replace({ pathname: '/user/[id]', params: { id: user.id } });
        else setError('Mã kết bạn này không còn dùng được.');
      })
      .catch((e) => {
        if (!cancelled) setError(e?.message ?? String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [code, signedIn]);

  return (
    <View style={styles.screen}>
      {error ? (
        <>
          <Text style={styles.text}>{error}</Text>
          <Pressable style={styles.btn} onPress={() => router.replace('/')}>
            <Text style={styles.btnText}>Về trang chính</Text>
          </Pressable>
        </>
      ) : (
        <ActivityIndicator color={colors.accent} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32 },
  text: { color: colors.textMuted, fontSize: 15, textAlign: 'center' },
  btn: { backgroundColor: colors.accent, paddingHorizontal: 22, paddingVertical: 12, borderRadius: radius.pill },
  btnText: { color: colors.onAccent, fontWeight: '800' },
});
