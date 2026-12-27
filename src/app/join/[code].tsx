import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { GroupAvatar } from '@/components/GroupAvatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { pageMeta } from '@/lib/pageMeta';
import { rememberInvite } from '@/lib/pendingInvite';
import { joinGroupByCode, previewGroupInvite, type GroupInvitePreview } from '@/services/chatService';
import { friendlyError } from '@/services/placeService';

export const generateMetadata = pageMeta('Vào nhóm chat trên Forket nhé!');

const DEAD_LINK = 'Link nhóm này không còn hiệu lực';

/** Mở từ link / QR mời vào nhóm: xem trước nhóm rồi bấm "Vào nhóm" */
export default function JoinGroupScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const signedIn = !!session;
  const [preview, setPreview] = useState<GroupInvitePreview | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  // Lỗi lúc xem trước (thay cả màn) / lỗi lúc bấm vào nhóm (hiện ngay dưới nút, giữ nguyên phần xem trước)
  const [loadError, setLoadError] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!code || !signedIn) return;
    let cancelled = false;
    previewGroupInvite(code)
      .then((p) => {
        if (cancelled) return;
        if (p?.already_member) {
          router.replace({ pathname: '/chat/[id]', params: { id: p.conversation_id } });
          return;
        }
        setPreview(p);
        setLoadError(false);
      })
      .catch((e) => {
        console.warn('Không tải được nhóm:', e?.message ?? e);
        if (!cancelled) setLoadError(true);
      })
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [code, signedIn, attempt]);

  // Chưa đăng nhập: giữ mã lại, đăng nhập / đăng ký xong sẽ mở lại màn này (xem _layout)
  useEffect(() => {
    if (!code || signedIn) return;
    rememberInvite(code, 'group').then(() => router.replace('/welcome'));
  }, [code, signedIn]);

  const join = async () => {
    if (!code || busy) return;
    setBusy(true);
    setJoinError(null);
    try {
      const res = await joinGroupByCode(code);
      if (res.status === 'pending') {
        setPreview((p) => (p ? { ...p, request_pending: true } : p));
      } else {
        router.replace({ pathname: '/chat/[id]', params: { id: res.conversation_id } });
      }
    } catch (e) {
      setJoinError(friendlyError(e) ?? 'Không vào được nhóm');
    }
    setBusy(false);
  };

  const retry = () => {
    setLoaded(false);
    setLoadError(false);
    setAttempt((n) => n + 1);
  };

  const home = () => router.replace('/');
  const pad = { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 32 };

  // Link không có mã → không có gì để tải
  if (!code) {
    return (
      <View style={[styles.screen, pad]}>
        <EmptyState icon="link-outline" title={DEAD_LINK} action={{ label: 'Về trang chính', onPress: home }} />
      </View>
    );
  }

  if (!signedIn || !loaded) {
    return (
      <View style={[styles.screen, styles.centerContent, pad]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={[styles.screen, pad]}>
        <EmptyState
          icon="cloud-offline-outline"
          tone="danger"
          title="Không tải được nhóm"
          action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
        />
        <Button label="Về trang chính" variant="ghost" onPress={home} style={styles.selfCenter} />
      </View>
    );
  }

  if (!preview) {
    return (
      <View style={[styles.screen, pad]}>
        <EmptyState icon="link-outline" title={DEAD_LINK} action={{ label: 'Về trang chính', onPress: home }} />
      </View>
    );
  }

  return (
    <View style={[styles.screen, styles.centerContent, styles.content, pad]}>
      <GroupAvatar uri={preview.avatar_url} size={96} />
      <Text style={styles.name}>{preview.name}</Text>
      <Text style={styles.text}>{preview.member_count} thành viên</Text>
      <Text style={styles.warn}>
        {preview.request_pending
          ? 'Đã gửi yêu cầu'
          : preview.requires_approval
            ? 'Nhóm này cần trưởng nhóm duyệt. Sau khi được duyệt, mọi người trong nhóm xem được tên và ảnh đại diện của bạn.'
            : 'Khi vào nhóm, mọi người trong nhóm xem được tên và ảnh đại diện của bạn.'}
      </Text>
      {!preview.request_pending && (
        <Button
          label={preview.requires_approval ? 'Xin vào nhóm' : 'Vào nhóm'}
          size="lg"
          loading={busy}
          onPress={join}
          style={styles.selfCenter}
        />
      )}
      {!!joinError && <Text style={styles.error}>{joinError}</Text>}
      <Button label={preview.request_pending ? 'Đóng' : 'Để sau'} variant="ghost" onPress={home} style={styles.selfCenter} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 32 },
  centerContent: { alignItems: 'center', justifyContent: 'center' },
  selfCenter: { alignSelf: 'center' },
  content: { gap: 14 },
  name: { color: colors.text, fontSize: 22, fontWeight: '900', textAlign: 'center' },
  text: { color: colors.textMuted, fontSize: 15, textAlign: 'center' },
  warn: { color: colors.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19, marginBottom: 8 },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
});
