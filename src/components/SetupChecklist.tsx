import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useState, type ComponentProps, type JSX } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { IconButton } from '@/components/IconButton';
import { colors, radius, type } from '@/constants/theme';
import { useRecheckOnForeground } from '@/hooks/useRecheckOnForeground';
import { useAuth } from '@/lib/auth';
import { reminderPermission } from '@/lib/reminders';
import { supabase } from '@/lib/supabase';
import { webPushPermission } from '@/lib/webPush';

type IconName = ComponentProps<typeof Ionicons>['name'];

type Step = { key: string; label: string; icon: IconName; done: boolean; href: Href };

/** Bật thông báo: done = đã bật · todo = chưa · hidden = máy / trình duyệt không hỗ trợ hoặc đã chặn hẳn */
type NotifyStep = 'done' | 'todo' | 'hidden';

const storageKey = (userId: string) => `forket.setupChecklist.${userId}`;

async function notifyStep(): Promise<NotifyStep> {
  if (Platform.OS === 'web') {
    const p = webPushPermission();
    return p === 'granted' ? 'done' : p === 'default' ? 'todo' : 'hidden';
  }
  const p = await reminderPermission();
  return p === 'granted' ? 'done' : p === 'unsupported' ? 'hidden' : 'todo';
}

/** Có ít nhất 1 bạn / 1 ảnh chưa (chỉ lấy 1 dòng, không đếm cả bảng) */
async function fetchFacts(userId: string) {
  const [friends, posts] = await Promise.all([
    supabase
      .from('friendships')
      .select('id')
      .eq('status', 'accepted')
      .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
      .limit(1),
    supabase.from('posts').select('id').eq('created_by', userId).limit(1),
  ]);
  if (friends.error) throw friends.error;
  if (posts.error) throw posts.error;
  return { hasFriend: (friends.data ?? []).length > 0, hasPost: (posts.data ?? []).length > 0 };
}

/**
 * Thẻ "Bắt đầu" cho người mới: ảnh đại diện, kết bạn, check-in đầu tiên, bật thông báo.
 * Tự ẩn khi xong hết hoặc đã bấm ẩn (nhớ theo tài khoản); đang tải / lỗi thì không hiện gì.
 */
export function SetupChecklist(): JSX.Element | null {
  const { session, profile } = useAuth();
  const userId = session?.user.id;
  // null = đang đọc
  const [hiddenFor, setHiddenFor] = useState<{ userId: string; hidden: boolean } | null>(null);
  const [facts, setFacts] = useState<{ userId: string; hasFriend: boolean; hasPost: boolean } | null>(null);
  const [notify, setNotify] = useState<NotifyStep | null>(null);

  const hidden = hiddenFor && hiddenFor.userId === userId ? hiddenFor.hidden : null;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    AsyncStorage.getItem(storageKey(userId))
      .then((v) => active && setHiddenFor({ userId, hidden: v === '1' }))
      .catch(() => active && setHiddenFor({ userId, hidden: true }));
    return () => {
      active = false;
    };
  }, [userId]);

  const refresh = useCallback(() => {
    if (!userId || hidden !== false) return;
    fetchFacts(userId)
      .then((f) => setFacts({ userId, ...f }))
      .catch((e) => console.warn('Không tải được thẻ Bắt đầu:', e?.message ?? e));
    notifyStep()
      .then(setNotify)
      .catch(() => setNotify('hidden'));
  }, [userId, hidden]);

  // Quay lại màn này (vừa kết bạn / đăng ảnh / bật thông báo) → cập nhật
  useFocusEffect(refresh);
  useRecheckOnForeground(refresh);

  const ready = hidden === false && !!profile && !!facts && facts.userId === userId && notify !== null;
  const steps: Step[] = [];
  if (ready) {
    steps.push(
      {
        key: 'avatar',
        label: 'Thêm ảnh đại diện',
        icon: 'person-circle-outline',
        done: !!profile?.avatar_url,
        href: '/settings/profile',
      },
      { key: 'friend', label: 'Kết bạn', icon: 'people-outline', done: !!facts?.hasFriend, href: '/friends' },
      { key: 'checkin', label: 'Check-in món đầu tiên', icon: 'camera-outline', done: !!facts?.hasPost, href: '/camera' }
    );
    if (notify !== 'hidden') {
      steps.push({
        key: 'notify',
        label: 'Bật thông báo',
        icon: 'notifications-outline',
        done: notify === 'done',
        href: '/settings/notifications' as Href,
      });
    }
  }
  const doneCount = steps.filter((s) => s.done).length;
  const allDone = ready && doneCount === steps.length;

  // Xong hết → nhớ luôn (sau này lỡ huỷ kết bạn / tắt thông báo cũng không hiện lại)
  useEffect(() => {
    if (allDone && userId) AsyncStorage.setItem(storageKey(userId), '1').catch(() => {});
  }, [allDone, userId]);

  if (!ready || allDone || !userId) return null;

  const dismiss = () => {
    setHiddenFor({ userId, hidden: true });
    AsyncStorage.setItem(storageKey(userId), '1').catch(() => {});
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          Bắt đầu
        </Text>
        <Text style={styles.progressText} accessibilityLabel={`Đã xong ${doneCount} trên ${steps.length}`}>
          {doneCount}/{steps.length}
        </Text>
        <View style={styles.flex} />
        <IconButton icon="close" label="Ẩn" subtle size={18} color={colors.textMuted} onPress={dismiss} />
      </View>

      <View style={styles.bar}>
        <View style={[styles.barFill, { width: `${(doneCount / steps.length) * 100}%` }]} />
      </View>

      <View>
        {steps.map((s, i) => (
          <Pressable
            key={s.key}
            disabled={s.done}
            onPress={() => router.push(s.href)}
            accessibilityRole="button"
            accessibilityLabel={s.done ? `${s.label}, đã xong` : s.label}
            accessibilityState={{ checked: s.done, disabled: s.done }}
            style={({ pressed }) => [styles.step, i > 0 && styles.stepBorder, pressed && styles.pressed]}
          >
            <Ionicons
              name={s.done ? 'checkmark-circle' : s.icon}
              size={22}
              color={s.done ? colors.accentText : colors.caramel}
            />
            <Text style={[styles.stepLabel, s.done && styles.stepDone]} numberOfLines={1}>
              {s.label}
            </Text>
            {!s.done && <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.card,
    borderCurve: 'continuous',
    paddingTop: 10,
    paddingHorizontal: 14,
    paddingBottom: 4,
    gap: 8,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  title: { ...type.headline, color: colors.text },
  progressText: { ...type.label, color: colors.textMuted },
  bar: { height: 6, borderRadius: radius.pill, backgroundColor: colors.surfaceHigh, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.accent },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  stepBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  stepLabel: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  stepDone: { color: colors.textMuted, textDecorationLine: 'line-through' },
  pressed: { opacity: 0.7 },
});
