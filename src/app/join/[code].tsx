import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { GroupAvatar } from '@/components/GroupAvatar';
import { colors, radius } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { pageMeta } from '@/lib/pageMeta';
import { rememberInvite } from '@/lib/pendingInvite';
import { joinGroupByCode, previewGroupInvite, type GroupInvitePreview } from '@/services/chatService';

export const generateMetadata = pageMeta('Vào nhóm chat trên Forket nhé!');

/** Mở từ link / QR mời vào nhóm: xem trước nhóm rồi bấm "Vào nhóm" */
export default function JoinGroupScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { session } = useAuth();
  const signedIn = !!session;
  const [preview, setPreview] = useState<GroupInvitePreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) return;
    if (!signedIn) {
      // Giữ mã lại: đăng nhập / đăng ký xong sẽ mở lại màn này (xem _layout)
      rememberInvite(code, 'group').then(() => router.replace('/welcome'));
      return;
    }
    let cancelled = false;
    previewGroupInvite(code)
      .then((p) => {
        if (cancelled) return;
        if (!p) setError('Link nhóm này không còn hiệu lực.');
        else if (p.already_member) router.replace({ pathname: '/chat/[id]', params: { id: p.conversation_id } });
        else setPreview(p);
      })
      .catch((e) => !cancelled && setError(e?.message ?? String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [code, signedIn]);

  const join = async () => {
    if (!code) return;
    setBusy(true);
    try {
      const res = await joinGroupByCode(code);
      if (res.status === 'pending') {
        setPreview((p) => (p ? { ...p, request_pending: true } : p));
      } else {
        router.replace({ pathname: '/chat/[id]', params: { id: res.conversation_id } });
      }
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.screen}>
      {loading ? (
        <ActivityIndicator color={colors.accent} />
      ) : error || !preview ? (
        <>
          <Text style={styles.text}>{error ?? 'Link nhóm này không còn hiệu lực.'}</Text>
          <Pressable style={styles.btn} onPress={() => router.replace('/')}>
            <Text style={styles.btnText}>Về trang chính</Text>
          </Pressable>
        </>
      ) : (
        <>
          <GroupAvatar uri={preview.avatar_url} size={96} />
          <Text style={styles.name}>{preview.name}</Text>
          <Text style={styles.text}>{preview.member_count} thành viên</Text>
          <Text style={styles.warn}>
            {preview.request_pending
              ? 'Đã gửi yêu cầu. Trưởng nhóm duyệt xong bạn sẽ được thêm vào nhóm và nhận thông báo.'
              : preview.requires_approval
                ? 'Nhóm này cần trưởng nhóm duyệt. Sau khi được duyệt, mọi người trong nhóm xem được tên và ảnh đại diện của bạn.'
                : 'Khi vào nhóm, mọi người trong nhóm xem được tên và ảnh đại diện của bạn.'}
          </Text>
          {!preview.request_pending && (
            <Pressable style={[styles.btn, busy && styles.dim]} onPress={join} disabled={busy}>
              {busy ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={styles.btnText}>{preview.requires_approval ? 'Xin vào nhóm' : 'Vào nhóm'}</Text>
              )}
            </Pressable>
          )}
          <Pressable onPress={() => router.replace('/')} hitSlop={8}>
            <Text style={styles.text}>{preview?.request_pending ? 'Đóng' : 'Để sau'}</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 },
  name: { color: colors.text, fontSize: 22, fontWeight: '900', textAlign: 'center' },
  text: { color: colors.textMuted, fontSize: 15, textAlign: 'center' },
  warn: { color: colors.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19, marginBottom: 8 },
  btn: {
    backgroundColor: colors.accent,
    paddingHorizontal: 28,
    height: 48,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { color: colors.onAccent, fontWeight: '800', fontSize: 16 },
  dim: { opacity: 0.6 },
});
