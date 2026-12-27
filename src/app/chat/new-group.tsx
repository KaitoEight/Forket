import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { FriendSelectList } from '@/components/chat/FriendSelectList';
import { ScreenHeader } from '@/components/SettingsUI';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, statusBarStyle, type } from '@/constants/theme';
import type { Profile } from '@/lib/auth';
import { createGroup } from '@/services/chatService';
import { fetchFriends } from '@/services/friendService';
import { appAlert } from '@/lib/appAlert';
import { friendlyError } from '@/services/placeService';

export default function NewGroupScreen() {
  const insets = useSafeAreaInsets();
  const [friends, setFriends] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const loadFriends = useCallback(() => {
    fetchFriends()
      .then((list) => {
        setFriends(list);
        setLoadError(false);
      })
      .catch((e) => {
        console.warn('Không tải được bạn bè:', e?.message ?? e);
        setLoadError(true);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadFriends();
  }, [loadFriends]);

  const retry = () => {
    setLoading(true);
    loadFriends();
  };

  const toggle = (id: string) =>
    setSelected((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  const ready = name.trim().length > 0 && selected.length > 0;

  const create = async () => {
    if (!ready) return;
    setCreating(true);
    try {
      const id = await createGroup(name, selected);
      router.replace({ pathname: '/chat/[id]', params: { id } });
    } catch (e: any) {
      appAlert('Không tạo được nhóm', friendlyError(e));
      setCreating(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: insets.top + 8 }]}
      behavior="padding"
    >
      <StatusBar style={statusBarStyle} />
      <ScreenHeader
        title="Nhóm mới"
        right={<Button label="Tạo" size="sm" loading={creating} disabled={!ready} onPress={create} />}
      />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="Tên nhóm"
          placeholderTextColor={colors.textMuted}
          maxLength={60}
          autoFocus
        />
        <Text style={styles.section}>Thêm bạn bè{selected.length > 0 ? ` · ${selected.length}` : ''}</Text>
        {loading ? (
          <ActivityIndicator color={colors.accent} />
        ) : loadError && friends.length === 0 ? (
          <EmptyState
            compact
            icon="cloud-offline-outline"
            tone="danger"
            title="Không tải được bạn bè"
            action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
          />
        ) : friends.length === 0 ? (
          <EmptyState
            compact
            icon="people-outline"
            title="Chưa có bạn bè"
            action={{ label: 'Tìm bạn bè', icon: 'person-add-outline', onPress: () => router.push('/friends') }}
          />
        ) : (
          <FriendSelectList friends={friends} selected={selected} onToggle={toggle} emptyText="Chưa có bạn bè" />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 50,
    fontSize: 16,
  },
  section: { ...type.overline, color: colors.textMuted, marginTop: 8 },
});
