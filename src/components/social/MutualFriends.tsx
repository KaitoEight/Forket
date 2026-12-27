import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { colors, radius, type } from '@/constants/theme';
import { mutualFriends, type Profile } from '@/services/friendService';

/** Dòng "N bạn chung" (ảnh chồng nhau) → bấm mở bảng danh sách. Không có bạn chung → không hiện. */
export function MutualFriendsRow({ userId, refreshKey = 0 }: { userId: string; refreshKey?: number }) {
  const [people, setPeople] = useState<Profile[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    mutualFriends(userId)
      .then((list) => active && setPeople(list))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId, refreshKey]);

  if (people.length === 0) return null;

  const label = `${people.length} bạn chung`;
  return (
    <>
      <Pressable
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        onPress={() => setOpen(true)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <View style={styles.stack}>
          {people.slice(0, 3).map((p, i) => (
            <View key={p.id} style={[styles.stackItem, i > 0 && styles.stackOverlap]}>
              <Avatar name={p.display_name} seed={p.username} uri={p.avatar_url} size={24} />
            </View>
          ))}
        </View>
        <Text style={styles.label}>{label}</Text>
        <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
      </Pressable>
      <MutualFriendsSheet people={open ? people : null} onClose={() => setOpen(false)} />
    </>
  );
}

function MutualFriendsSheet({ people, onClose }: { people: Profile[] | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const open = !!people;
  // Giữ nội dung trong lúc bảng đang mờ dần
  const [shown, setShown] = useState(people);
  if (open && people !== shown) setShown(people);

  const openProfile = (id: string) => {
    onClose();
    router.push({ pathname: '/user/[id]', params: { id } });
  };

  return (
    <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Đóng">
        <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
          <View style={styles.handle} />
          <Text style={styles.title} accessibilityRole="header">
            Bạn chung
          </Text>
          <ScrollView style={styles.list}>
            {(shown ?? []).map((p) => (
              <Pressable
                key={p.id}
                style={({ pressed }) => [styles.person, pressed && styles.personPressed]}
                onPress={() => openProfile(p.id)}
                accessibilityRole="button"
                accessibilityLabel={`${p.display_name}, @${p.username}`}
              >
                <Avatar name={p.display_name} seed={p.username} uri={p.avatar_url} size={40} />
                <View style={styles.flex}>
                  <Text style={styles.name} numberOfLines={1}>
                    {p.display_name}
                  </Text>
                  <Text style={styles.username} numberOfLines={1}>
                    @{p.username}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
              </Pressable>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 8,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
  },
  pressed: { backgroundColor: colors.surface },
  stack: { flexDirection: 'row' },
  stackItem: { borderRadius: 14, borderWidth: 2, borderColor: colors.bg },
  stackOverlap: { marginLeft: -10 },
  label: { ...type.label, color: colors.text },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '60%',
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 10,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  list: { flexGrow: 0 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderRadius: radius.md, paddingHorizontal: 4 },
  personPressed: { backgroundColor: colors.surface },
  name: { color: colors.text, fontSize: 15, fontWeight: '700' },
  username: { color: colors.textMuted, fontSize: 13 },
});
