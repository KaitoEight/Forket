import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScreenHeader, SettingsRow, SettingsSection, SettingsSwitchRow } from '@/components/SettingsUI';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, statusBarStyle } from '@/constants/theme';
import { useRecheckOnForeground } from '@/hooks/useRecheckOnForeground';
import { appAlert } from '@/lib/appAlert';
import { useAuth } from '@/lib/auth';
import { formatInviteTime } from '@/lib/inviteTime';
import { askOpenSettings, openAppSettings } from '@/lib/permissions';
import { registerForPush } from '@/lib/push';
import {
  getReminderSettings,
  REMINDER_TIMES,
  REMINDERS_SUPPORTED,
  reminderPermission,
  requestReminderPermission,
  setReminderSettings,
  syncReminders,
  type ReminderPermission,
  type ReminderSettings,
} from '@/lib/reminders';
import { registerWebPush, subscribeWebPushPermission, webPushPermission } from '@/lib/webPush';
import { getNotifyPrefs, setNotifyPrefs, type NotifyCategory, type NotifySettings } from '@/services/notifyService';

type IconName = ComponentProps<typeof SettingsRow>['icon'];

/** Quyền thông báo của máy / trình duyệt. blocked = trình duyệt đã chặn (không mở Cài đặt giúp được) */
type Permission = ReminderPermission | 'blocked';

const CATEGORIES: { key: NotifyCategory; label: string; icon: IconName }[] = [
  { key: 'new_post', label: 'Ảnh mới của bạn bè', icon: 'images-outline' },
  { key: 'social', label: 'Bạn bè & cảm xúc', icon: 'heart-outline' },
  { key: 'chat', label: 'Tin nhắn', icon: 'chatbubble-outline' },
  { key: 'plans', label: 'Kèo & hoá đơn', icon: 'receipt-outline' },
];

const HOUR_MS = 60 * 60 * 1000;
/** "Đến sáng mai" = 8 giờ sáng */
const MORNING_HOUR = 8;

/** Hạn tạm dừng cho từng lựa chọn (tính lúc bấm) */
const PAUSES: { key: string; label: string; until: () => string }[] = [
  { key: '1h', label: '1 giờ', until: () => new Date(Date.now() + HOUR_MS).toISOString() },
  { key: '8h', label: '8 giờ', until: () => new Date(Date.now() + 8 * HOUR_MS).toISOString() },
  {
    key: 'morning',
    label: 'Đến sáng mai',
    until: () => {
      const now = new Date();
      // Đang khuya (trước 4 giờ) thì "sáng mai" là sáng nay
      const addDay = now.getHours() < 4 ? 0 : 1;
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() + addDay, MORNING_HOUR).toISOString();
    },
  },
];

export default function NotificationSettingsScreen() {
  const insets = useSafeAreaInsets();

  // Web: trình duyệt chỉ cho hỏi quyền ngay trong cú bấm
  const webPerm = useSyncExternalStore(subscribeWebPushPermission, webPushPermission, () => 'unsupported' as const);
  // Điện thoại: quyền hiện thông báo của máy (dùng chung cho push và lời nhắc)
  const [nativePerm, setNativePerm] = useState<ReminderPermission | null>(null);
  const lastPerm = useRef<ReminderPermission | null>(null);
  const applyNativePerm = useCallback((p: ReminderPermission) => {
    // Vừa bật quyền (hỏi trong app hoặc từ Cài đặt của máy quay lại) → đăng ký push + đặt lời nhắc ngay
    if (p === 'granted' && lastPerm.current !== null && lastPerm.current !== 'granted') {
      registerForPush();
      syncReminders();
    }
    lastPerm.current = p;
    setNativePerm(p);
  }, []);
  const recheck = useCallback(() => {
    if (Platform.OS === 'web') return;
    reminderPermission().then(applyNativePerm);
  }, [applyNativePerm]);
  useEffect(() => {
    recheck();
  }, [recheck]);
  useRecheckOnForeground(recheck);

  const perm: Permission | null =
    Platform.OS === 'web'
      ? webPerm === 'granted'
        ? 'granted'
        : webPerm === 'default'
          ? 'ask'
          : webPerm === 'denied'
            ? 'blocked'
            : 'unsupported'
      : nativePerm;

  /** Xin quyền (hoặc mở Cài đặt nếu đã từ chối hẳn). Trả về quyền sau đó. */
  const enable = async (): Promise<Permission | null> => {
    if (Platform.OS === 'web') {
      registerWebPush(true);
      return perm;
    }
    if (perm === 'settings') {
      openAppSettings();
      return perm;
    }
    const next = await requestReminderPermission();
    applyNativePerm(next);
    return next;
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title="Thông báo" />

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        {perm && perm !== 'unsupported' && (
          <SettingsSection>
            <SettingsRow
              icon={perm === 'granted' ? 'notifications-outline' : 'notifications-off-outline'}
              label="Thông báo"
              value={perm === 'granted' ? 'Đang bật' : perm === 'blocked' ? 'Bị chặn' : 'Đang tắt'}
              last={perm === 'granted' || perm === 'blocked'}
            />
            {(perm === 'ask' || perm === 'settings') && (
              <View style={styles.enableWrap}>
                <Button label="Bật thông báo" icon="notifications" full onPress={enable} />
              </View>
            )}
          </SettingsSection>
        )}

        <PushPrefs />

        {REMINDERS_SUPPORTED && <Reminders perm={perm} enable={enable} />}
      </ScrollView>
    </View>
  );
}

/** Bật / tắt từng nhóm push + tạm dừng (lưu trên server, áp dụng cho mọi máy) */
function PushPrefs() {
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [draft, setDraft] = useState<NotifySettings | null>(null);
  const [reload, setReload] = useState(0);
  // Bản mới nhất (kể cả đang chờ lưu) + hàng đợi lưu: các lần đổi nhanh liên tiếp gửi lên đúng thứ tự
  const latest = useRef<NotifySettings | null>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    getNotifyPrefs()
      .then((s) => {
        if (!active) return;
        latest.current = s;
        setDraft(s);
        setStatus(s ? 'ready' : 'missing');
      })
      .catch((e) => {
        if (!active) return;
        console.warn('Không tải được cài đặt thông báo:', e?.message ?? e);
        setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [reload]);

  // Hiện ngay lựa chọn mới, lưu sau; lỗi thì quay về như cũ (nếu chưa có thay đổi nào mới hơn)
  const commit = (change: (current: NotifySettings) => NotifySettings) => {
    const prev = latest.current;
    if (!prev) return;
    const next = change(prev);
    latest.current = next;
    setDraft(next);
    saving.current = saving.current.then(async () => {
      try {
        await setNotifyPrefs(next.prefs, next.pausedUntil);
      } catch (e: any) {
        console.warn('Không lưu được cài đặt thông báo:', e?.message ?? e);
        if (latest.current === next) {
          latest.current = prev;
          setDraft(prev);
        }
        appAlert('Không lưu được');
      }
    });
  };

  if (status === 'missing') return null;
  if (status === 'loading') return <ActivityIndicator color={colors.accent} style={styles.loader} />;
  if (status === 'error' || !draft) {
    return (
      <EmptyState
        compact
        icon="cloud-offline-outline"
        title="Không tải được"
        action={{
          label: 'Thử lại',
          icon: 'refresh',
          onPress: () => {
            setStatus('loading');
            setReload((n) => n + 1);
          },
        }}
      />
    );
  }

  const paused = draft.pausedUntil;

  return (
    <>
      <SettingsSection title="Nhận thông báo">
        {CATEGORIES.map((c, i) => (
          <SettingsSwitchRow
            key={c.key}
            icon={c.icon}
            label={c.label}
            value={draft.prefs[c.key]}
            onValueChange={(v) => commit((s) => ({ ...s, prefs: { ...s.prefs, [c.key]: v } }))}
            last={i === CATEGORIES.length - 1}
          />
        ))}
      </SettingsSection>

      <SettingsSection>
        <SettingsRow
          icon={paused ? 'moon' : 'moon-outline'}
          label="Tạm dừng"
          value={paused ? `đến ${formatInviteTime(paused)}` : 'Tắt'}
        />
        <View style={styles.chips}>
          {PAUSES.map((p) => (
            <Chip
              key={p.key}
              label={p.label}
              accessibilityLabel={`Tạm dừng ${p.label}`}
              onPress={() => {
                const until = p.until();
                commit((s) => ({ ...s, pausedUntil: until }));
              }}
            />
          ))}
          {paused && (
            <Chip label="Tắt tạm dừng" icon="close" onPress={() => commit((s) => ({ ...s, pausedUntil: null }))} />
          )}
        </View>
      </SettingsSection>
    </>
  );
}

/** Lời nhắc đặt trên máy: check-in mỗi ngày + giữ chuỗi (chỉ app điện thoại) */
function Reminders({ perm, enable }: { perm: Permission | null; enable: () => Promise<Permission | null> }) {
  const { session } = useAuth();
  const userId = session?.user.id;
  // Cài đặt lưu theo từng tài khoản: nhớ kèm id để đổi tài khoản không hiện cài đặt của người trước
  const [loaded, setLoaded] = useState<{ userId: string; settings: ReminderSettings } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    getReminderSettings(userId).then((s) => active && setLoaded({ userId, settings: s }));
    return () => {
      active = false;
    };
  }, [userId]);

  const settings = loaded && loaded.userId === userId ? loaded.settings : null;
  if (!settings || !userId) return null;
  const setSettings = (s: ReminderSettings) => setLoaded({ userId, settings: s });

  const save = async (next: ReminderSettings, turningOn: boolean) => {
    // Bật lời nhắc mà máy chưa cho hiện thông báo → xin quyền trước
    if (turningOn && perm !== 'granted' && perm !== 'unsupported') {
      if (perm === 'settings') {
        askOpenSettings('Cần quyền thông báo');
        return;
      }
      if ((await enable()) !== 'granted') return;
    }
    const prev = settings;
    setSettings(next);
    try {
      await setReminderSettings(userId, next);
    } catch {
      setSettings(prev);
      appAlert('Không lưu được');
      return;
    }
    syncReminders();
  };

  return (
    <SettingsSection title="Nhắc nhở">
      <SettingsSwitchRow
        icon="alarm-outline"
        label="Nhắc check-in mỗi ngày"
        value={settings.daily}
        onValueChange={(v) => save({ ...settings, daily: v }, v)}
      />
      {settings.daily && (
        <View style={[styles.chips, styles.border]} accessibilityRole="radiogroup">
          {REMINDER_TIMES.map((t) => (
            <Chip
              key={t}
              label={t}
              accessibilityLabel={`Nhắc lúc ${t}`}
              selected={settings.time === t}
              onPress={() => t !== settings.time && save({ ...settings, time: t }, false)}
            />
          ))}
        </View>
      )}
      <SettingsSwitchRow
        icon="flame-outline"
        label="Giữ chuỗi"
        value={settings.streak}
        onValueChange={(v) => save({ ...settings, streak: v }, v)}
        last
      />
    </SettingsSection>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 22, width: '100%', maxWidth: 560, alignSelf: 'center' },
  loader: { marginVertical: 24 },
  enableWrap: { paddingHorizontal: 14, paddingBottom: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 14, paddingTop: 4, paddingBottom: 14 },
  border: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
