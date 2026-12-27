import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { GroupAvatar } from '@/components/GroupAvatar';
import { ModeStep, type PickedPlace } from '@/components/chat/PlacePickerSheet';
import { ScreenHeader } from '@/components/SettingsUI';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, statusBarStyle } from '@/constants/theme';
import {
  castVote,
  fetchConversations,
  getDirectConversation,
  sendPlaceMessage,
  type Conversation,
} from '@/services/chatService';
import { markMustTryAdded } from '@/services/mustTryService';
import { fetchPlacesByIds, friendlyError, type MapPlace } from '@/services/placeService';
import { appAlert } from '@/lib/appAlert';
import { scheduleInviteReminder } from '@/lib/push';

/** Gửi 1 quán (từ bản đồ) vào 1 cuộc trò chuyện: chọn chat → chọn Chia sẻ / Rủ đi */
export default function SharePlaceScreen() {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  const insets = useSafeAreaInsets();
  const [place, setPlace] = useState<PickedPlace | null>(null);
  const [mapPlace, setMapPlace] = useState<MapPlace | null>(null);
  const [items, setItems] = useState<Conversation[]>([]);
  const [convFailed, setConvFailed] = useState(false);
  // Không có placeId thì không có gì để tải
  const [loading, setLoading] = useState(!!placeId);
  const [target, setTarget] = useState<Conversation | null>(null);

  const loadConversations = useCallback(
    () =>
      fetchConversations()
        .then((convs) => {
          setItems(convs);
          setConvFailed(false);
        })
        .catch((e) => {
          console.warn('Không tải được cuộc trò chuyện:', e);
          setConvFailed(true);
        }),
    []
  );

  // Quán và danh sách chat tải riêng: lỗi một bên vẫn dùng được bên kia (VD vẫn chia sẻ ra ngoài được)
  useEffect(() => {
    if (!placeId) return;
    const placeReq = fetchPlacesByIds([placeId])
      .then(([p]) => {
        if (!p) return;
        setPlace({ id: p.id, name: p.name, address: p.address, cover: p.cover_url });
        setMapPlace(p);
      })
      .catch((e) => console.warn('Không tải được quán:', e));
    Promise.allSettled([placeReq, loadConversations()]).then(() => setLoading(false));
  }, [placeId, loadConversations]);

  /** Gửi ra ngoài app (Zalo, Messenger, tin nhắn…) bằng link Google Maps */
  const shareOutside = async () => {
    if (!mapPlace) return;
    const link = `https://www.google.com/maps/search/?api=1&query=${mapPlace.lat},${mapPlace.lng}`;
    const message = [`🍽️ ${mapPlace.name}`, mapPlace.address, link].filter(Boolean).join('\n');
    // Trình duyệt không có bảng chia sẻ (VD Firefox trên máy tính) → chép vào bộ nhớ tạm
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !navigator.share) {
      const ok = await Clipboard.setStringAsync(message).catch(() => false);
      appAlert(ok ? 'Đã sao chép' : 'Không chia sẻ được');
      return;
    }
    try {
      await Share.share({ message });
    } catch (e) {
      // Người dùng tự đóng bảng chia sẻ trên web → không phải lỗi
      if ((e as { name?: string } | null)?.name === 'AbortError') return;
      appAlert('Không chia sẻ được', friendlyError(e));
    }
  };

  const send = async (mode: 'place' | 'invite', note: string, inviteAt: Date | null) => {
    if (!target || !place) return;
    try {
      const conv = target.conversation_id ?? (await getDirectConversation(target.other_id!));
      const sent = await sendPlaceMessage(conv, place.id, mode, note, inviteAt);
      // Người rủ cũng đi (như trong khung chat): tính vào "N người đi", quán vào Muốn đi
      if (sent && mode === 'invite') {
        castVote(sent.id, 'go', null)
          .then(() => markMustTryAdded(place.id))
          .catch(() => {});
      }
      if (inviteAt && sent) {
        scheduleInviteReminder({ messageId: sent.id, conversationId: conv, placeName: place.name, at: inviteAt });
      }
      router.replace({ pathname: '/chat/[id]', params: { id: conv } });
    } catch (e) {
      appAlert('Không gửi được', friendlyError(e));
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title={target ? `Gửi cho ${target.title}` : 'Gửi quán cho…'} />

      {loading ? (
        <ActivityIndicator color={colors.accent} style={styles.loader} />
      ) : !place ? (
        <Text style={styles.empty}>Không tìm thấy quán</Text>
      ) : target ? (
        <View style={styles.step}>
          <ModeStep place={place} onBack={() => setTarget(null)} onSend={send} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(c) => c.conversation_id ?? `friend-${c.other_id}`}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
          ListHeaderComponent={
            <View>
              <Text style={styles.placeLine}>📍 {place.name}</Text>
              <Button variant="soft" icon="share-social" label="Chia sẻ" onPress={shareOutside} full />
              <Text style={styles.sectionLabel}>Gửi trong Forket</Text>
            </View>
          }
          ListEmptyComponent={
            convFailed ? (
              <EmptyState
                compact
                icon="chatbubbles-outline"
                title="Không tải được"
                action={{ label: 'Thử lại', icon: 'refresh', onPress: loadConversations }}
              />
            ) : (
              <Text style={styles.empty}>Chưa có cuộc trò chuyện</Text>
            )
          }
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              onPress={() => setTarget(item)}
              accessibilityRole="button"
              accessibilityLabel={item.title}
            >
              {item.is_group ? (
                <GroupAvatar uri={item.other_avatar_url} size={44} />
              ) : (
                <Avatar
                  name={item.title}
                  seed={item.other_username ?? item.title}
                  uri={item.other_avatar_url}
                  size={44}
                />
              )}
              <View style={styles.flex}>
                <Text style={styles.name} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={styles.sub}>{item.is_group ? `Nhóm · ${item.member_count} người` : `@${item.other_username}`}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  loader: { marginTop: 32 },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', marginTop: 32, paddingHorizontal: 24 },
  list: { paddingHorizontal: 16 },
  placeLine: { color: colors.text, fontWeight: '800', fontSize: 15, paddingVertical: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderRadius: 12 },
  pressed: { backgroundColor: colors.surface },
  name: { color: colors.text, fontWeight: '700', fontSize: 15 },
  sub: { color: colors.textMuted, fontSize: 13 },
  step: { padding: 16 },
  sectionLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', marginTop: 16, marginBottom: 4 },
});
