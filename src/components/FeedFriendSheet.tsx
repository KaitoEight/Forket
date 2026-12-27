import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, radius } from '@/constants/theme';
import { fetchFriends, type Profile } from '@/services/friendService';

/** Người được chọn để lọc Bảng tin */
export type FeedFriend = Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>;

type Props = {
  visible: boolean;
  /** Bạn đang lọc; null = Mọi người */
  selectedId: string | null;
  onSelect: (friend: FeedFriend | null) => void;
  onClose: () => void;
};

/** Bỏ dấu + chữ thường để tìm "thu" ra "Thư", "@thu.nguyen" */
function fold(s: string) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Chọn xem ảnh của mọi người hay của riêng 1 bạn */
export function FeedFriendSheet({ visible, selectedId, onSelect, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const [friends, setFriends] = useState<FeedFriend[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');

  // Mỗi lần mở → tải lại danh sách bạn (giữ danh sách cũ trong lúc tải)
  useEffect(() => {
    if (!visible) return;
    let active = true;
    fetchFriends()
      .then((list) => {
        if (!active) return;
        setFriends([...list].sort((a, b) => a.display_name.localeCompare(b.display_name, 'vi')));
        setFailed(false);
      })
      .catch((e) => {
        if (!active) return;
        console.warn('Không tải được danh sách bạn:', e?.message ?? e);
        setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [visible, attempt]);

  const q = fold(query.trim().replace(/^@/, ''));
  const shown = q && friends ? friends.filter((f) => fold(`${f.display_name} ${f.username}`).includes(q)) : friends;

  // Đóng bảng → lần mở sau bắt đầu với ô tìm trống
  const close = () => {
    setQuery('');
    onClose();
  };

  const choose = (friend: FeedFriend | null) => {
    onSelect(friend);
    close();
  };

  const addFriends = () => {
    close();
    router.push('/friends');
  };

  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  const renderList = () => {
    if (!friends) {
      if (failed) {
        return (
          <EmptyState
            compact
            icon="cloud-offline-outline"
            tone="danger"
            title="Không tải được"
            action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
          />
        );
      }
      return <ActivityIndicator color={colors.accent} style={styles.loader} />;
    }
    if (friends.length === 0) {
      return (
        <EmptyState
          compact
          icon="people-outline"
          title="Chưa có bạn bè"
          action={{ label: 'Thêm bạn', icon: 'person-add', onPress: addFriends }}
        />
      );
    }
    return (
      <FlatList
        data={shown ?? []}
        keyExtractor={(f) => f.id}
        keyboardShouldPersistTaps="handled"
        style={styles.list}
        ListHeaderComponent={
          q ? undefined : (
            <OptionRow
              label="Mọi người"
              selected={selectedId === null}
              onPress={() => choose(null)}
              leading={
                <View style={styles.allIcon}>
                  <Ionicons name="people" size={20} color={colors.accentText} />
                </View>
              }
            />
          )
        }
        ListEmptyComponent={<Text style={styles.none}>Không tìm thấy</Text>}
        renderItem={({ item }) => (
          <OptionRow
            label={item.display_name}
            sub={`@${item.username}`}
            selected={selectedId === item.id}
            onPress={() => choose(item)}
            leading={<Avatar name={item.display_name} seed={item.username} uri={item.avatar_url} size={40} />}
          />
        )}
      />
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={close}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <Pressable style={styles.flex} onPress={close} accessibilityRole="button" accessibilityLabel="Đóng" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.handle} />
          <Text style={styles.title} accessibilityRole="header">
            Xem ảnh của
          </Text>
          {friends && friends.length > 0 && (
            <View style={styles.search}>
              <Ionicons name="search" size={18} color={colors.textMuted} />
              <TextInput
                style={styles.searchInput}
                value={query}
                onChangeText={setQuery}
                placeholder="Tìm bạn"
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel="Tìm bạn"
              />
              {query ? (
                <Pressable
                  onPress={() => setQuery('')}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel="Xoá tìm kiếm"
                >
                  <Ionicons name="close-circle" size={18} color={colors.textMuted} />
                </Pressable>
              ) : null}
            </View>
          )}
          {renderList()}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function OptionRow({
  label,
  sub,
  selected,
  leading,
  onPress,
}: {
  label: string;
  sub?: string;
  selected: boolean;
  leading: ReactNode;
  onPress: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, selected }}
      accessibilityLabel={label}
    >
      {leading}
      <View style={styles.rowText}>
        <Text style={styles.name} numberOfLines={1}>
          {label}
        </Text>
        {sub ? (
          <Text style={styles.sub} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      {selected && <Ionicons name="checkmark-circle" size={24} color={colors.accent} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    maxHeight: '80%',
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 10,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: { flex: 1, height: '100%', color: colors.text, fontSize: 15 },
  loader: { marginVertical: 32 },
  list: { flexGrow: 0 },
  none: { color: colors.textMuted, fontSize: 14, textAlign: 'center', paddingVertical: 24 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 4, borderRadius: radius.md },
  pressed: { backgroundColor: colors.surface },
  allIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: { flex: 1, gap: 1 },
  name: { color: colors.text, fontSize: 15, fontWeight: '700' },
  sub: { color: colors.textMuted, fontSize: 12 },
});
