import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { ScreenHeader } from '@/components/SettingsUI';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, statusBarStyle } from '@/constants/theme';
import { fetchBlockedUsers, unblockUser, type Profile } from '@/services/friendService';
import { friendlyError } from '@/services/placeService';
import { appAlert } from '@/lib/appAlert';
import { setupError } from '@/lib/setupError';

export default function BlockedScreen() {
  const insets = useSafeAreaInsets();
  const [users, setUsers] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    fetchBlockedUsers()
      .then((list) => {
        if (!active) return;
        setUsers(list);
        setFailed(false);
      })
      .catch((e) => {
        if (!active) return;
        const msg: string = e?.message ?? String(e);
        if (msg.includes('get_blocked_users')) {
          setupError('Server chưa bật tính năng chặn: hãy chạy file SQL 20261112000000_profile_privacy.sql.');
        } else {
          console.warn('Không tải được người đã chặn:', msg);
        }
        setFailed(true);
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [reload]);

  const retry = () => {
    setLoading(true);
    setReload((n) => n + 1);
  };

  const unblock = (u: Profile) =>
    appAlert(`Bỏ chặn ${u.display_name}?`, undefined, [
      { text: 'Thôi', style: 'cancel' },
      {
        text: 'Bỏ chặn',
        onPress: async () => {
          try {
            await unblockUser(u.id);
            setUsers((list) => list.filter((x) => x.id !== u.id));
          } catch (e: any) {
            appAlert('Không bỏ chặn được', friendlyError(e));
          }
        },
      },
    ]);

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title="Người đã chặn" />
      {loading ? (
        <ActivityIndicator color={colors.accent} style={styles.loader} />
      ) : failed ? (
        <EmptyState
          icon="cloud-offline-outline"
          title="Không tải được"
          action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
        />
      ) : users.length === 0 ? (
        <EmptyState icon="ban-outline" title="Chưa chặn ai" />
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
          {users.map((u) => (
            <View key={u.id} style={styles.row}>
              <Avatar name={u.display_name} seed={u.username} uri={u.avatar_url} />
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={1}>
                  {u.display_name}
                </Text>
                <Text style={styles.user}>@{u.username}</Text>
              </View>
              <Button
                label="Bỏ chặn"
                variant="secondary"
                size="sm"
                onPress={() => unblock(u)}
                accessibilityLabel={`Bỏ chặn ${u.display_name}`}
              />
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  loader: { marginTop: 32 },
  content: { padding: 16, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  name: { color: colors.text, fontWeight: '700', fontSize: 15 },
  user: { color: colors.textMuted, fontSize: 13 },
});
