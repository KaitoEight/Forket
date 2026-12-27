import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/ui/Button';
import { colors, radius, type } from '@/constants/theme';
import { appAlert } from '@/lib/appAlert';
import { handlePremiumError } from '@/lib/premium';
import {
  friendRequestErrorTitle,
  sendFriendRequest,
  suggestFriends,
  type SuggestedFriend,
} from '@/services/friendService';

// Gợi ý đã bấm X: nhớ trên máy theo từng tài khoản
const dismissedKey = (meId: string) => `forket.dismissedSuggestions.${meId}`;
const MAX_DISMISSED = 300;

async function readDismissed(meId: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(dismissedKey(meId));
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const CARD_WIDTH = 148;

/**
 * Mục "Gợi ý" (bạn của bạn bè) ở màn Bạn bè: thẻ ngang, Kết bạn / bỏ qua.
 * Không có gợi ý hoặc server chưa hỗ trợ → không hiện gì.
 */
export function FriendSuggestions({
  meId,
  refreshKey = 0,
  onSent,
}: {
  meId: string;
  /** Đổi số này để tải lại (kéo để làm mới) */
  refreshKey?: number;
  /** Vừa gửi lời mời → màn cha tải lại danh sách lời mời đã gửi */
  onSent?: () => void;
}) {
  const [list, setList] = useState<SuggestedFriend[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [sending, setSending] = useState<string | null>(null);
  const [sent, setSent] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([suggestFriends(), readDismissed(meId)])
      .then(([found, hidden]) => {
        if (!active) return;
        setDismissed(hidden);
        setList(found);
      })
      .catch((e) => console.warn('Không tải được gợi ý kết bạn:', e?.message ?? e));
    return () => {
      active = false;
    };
  }, [meId, refreshKey]);

  const visible = list.filter((u) => !dismissed.includes(u.id));
  if (visible.length === 0) return null;

  const dismiss = (id: string) => {
    const next = [id, ...dismissed.filter((x) => x !== id)].slice(0, MAX_DISMISSED);
    setDismissed(next);
    AsyncStorage.setItem(dismissedKey(meId), JSON.stringify(next)).catch(() => {});
  };

  const add = async (u: SuggestedFriend) => {
    setSending(u.id);
    try {
      await sendFriendRequest(u.id);
      setSent((s) => [...s, u.id]);
      onSent?.();
    } catch (e: any) {
      if (!handlePremiumError(e)) appAlert(friendRequestErrorTitle(e) ?? 'Không gửi được lời mời');
    } finally {
      setSending(null);
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title} accessibilityRole="header">
        Gợi ý
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.rail}
        // Thẻ ở mép màn vẫn kéo được trọn (ScrollView cha có lề 16)
        style={styles.railOuter}
      >
        {visible.map((u) => {
          const isSent = sent.includes(u.id);
          return (
            <View key={u.id} style={styles.card}>
              <Pressable
                style={styles.cardMain}
                onPress={() => router.push({ pathname: '/user/[id]', params: { id: u.id } })}
                accessibilityRole="button"
                accessibilityLabel={`${u.display_name}${u.mutual_count > 0 ? `, ${u.mutual_count} bạn chung` : ''}`}
              >
                <Avatar name={u.display_name} seed={u.username} uri={u.avatar_url} size={60} />
                <Text style={styles.name} numberOfLines={1}>
                  {u.display_name}
                </Text>
                <Text style={styles.mutual} numberOfLines={1}>
                  {u.mutual_count > 0 ? `${u.mutual_count} bạn chung` : `@${u.username}`}
                </Text>
              </Pressable>
              <Button
                label={isSent ? 'Đã gửi' : 'Kết bạn'}
                icon={isSent ? 'checkmark' : 'person-add'}
                size="sm"
                variant={isSent ? 'secondary' : 'primary'}
                loading={sending === u.id}
                disabled={isSent || (!!sending && sending !== u.id)}
                onPress={() => add(u)}
                accessibilityLabel={isSent ? `Đã gửi lời mời cho ${u.display_name}` : `Kết bạn với ${u.display_name}`}
                full
              />
              <Pressable
                style={styles.dismiss}
                onPress={() => dismiss(u.id)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Bỏ qua ${u.display_name}`}
              >
                <Ionicons name="close" size={16} color={colors.textMuted} />
              </Pressable>
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  title: { ...type.overline, color: colors.textMuted },
  railOuter: { marginHorizontal: -16 },
  rail: { gap: 10, paddingHorizontal: 16 },
  card: {
    width: CARD_WIDTH,
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.card,
    padding: 12,
    paddingTop: 16,
  },
  cardMain: { alignItems: 'center', gap: 4, alignSelf: 'stretch' },
  name: { color: colors.text, fontWeight: '800', fontSize: 14, marginTop: 4, maxWidth: '100%' },
  mutual: { color: colors.textMuted, fontSize: 12, maxWidth: '100%' },
  dismiss: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
