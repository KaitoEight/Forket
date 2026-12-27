import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { colors } from '@/constants/theme';
import { joinTypingRoom, type TypingRoomHandle } from '@/services/chatService';

/** Báo "đang nhập" tối đa 1 lần mỗi khoảng này */
const SEND_GAP_MS = 2000;
/** Không nhận thêm tín hiệu sau chừng này → coi như đã ngừng gõ */
const SHOW_MS = 4000;

type Typing = { conv: string | undefined; ids: string[] };
const NONE: string[] = [];

/**
 * "Đang nhập…" qua kênh broadcast của cuộc trò chuyện (không lưu gì trên server).
 * Rời kênh khi rời màn hoặc app xuống nền, vào lại khi app quay lại.
 */
export function useTypingIndicator(conversationId: string | undefined, meId: string | undefined) {
  const [typing, setTyping] = useState<Typing>({ conv: conversationId, ids: NONE });
  const room = useRef<TypingRoomHandle | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const lastSent = useRef(0);

  /** Bỏ 1 người khỏi danh sách đang nhập (VD: tin của họ vừa tới) */
  const clearTyping = useCallback((userId: string) => {
    const t = timers.current.get(userId);
    if (t) clearTimeout(t);
    timers.current.delete(userId);
    setTyping((prev) => (prev.ids.includes(userId) ? { ...prev, ids: prev.ids.filter((x) => x !== userId) } : prev));
  }, []);

  useEffect(() => {
    if (!conversationId || !meId) return;
    const timerMap = timers.current;
    const onTyping = (uid: string) => {
      const old = timerMap.get(uid);
      if (old) clearTimeout(old);
      timerMap.set(
        uid,
        setTimeout(() => {
          timerMap.delete(uid);
          setTyping((prev) => (prev.ids.includes(uid) ? { ...prev, ids: prev.ids.filter((x) => x !== uid) } : prev));
        }, SHOW_MS)
      );
      setTyping((prev) =>
        prev.conv === conversationId
          ? prev.ids.includes(uid)
            ? prev
            : { conv: conversationId, ids: [...prev.ids, uid] }
          : { conv: conversationId, ids: [uid] }
      );
    };
    const stopTimers = () => {
      timerMap.forEach(clearTimeout);
      timerMap.clear();
    };
    const join = () => {
      if (!room.current) room.current = joinTypingRoom(conversationId, meId, onTyping);
    };
    const leave = () => {
      room.current?.leave();
      room.current = null;
      stopTimers();
    };
    join();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') join();
      else if (state === 'background') {
        leave();
        setTyping({ conv: conversationId, ids: NONE });
      }
    });
    return () => {
      sub.remove();
      leave();
    };
  }, [conversationId, meId]);

  /** Gọi mỗi khi ô nhập đổi chữ; tự giãn cách */
  const notifyTyping = useCallback(() => {
    const now = Date.now();
    if (now - lastSent.current < SEND_GAP_MS) return;
    lastSent.current = now;
    room.current?.send();
  }, []);

  const typingIds = typing.conv === conversationId ? typing.ids : NONE;
  return { typingIds, notifyTyping, clearTyping };
}

type Person = { id: string; username: string; display_name: string; avatar_url: string | null };

/** Dưới cùng danh sách tin: nhóm → "<tên> đang nhập…", chat 1-1 → bong bóng 3 chấm */
export function TypingIndicator({ people, isGroup }: { people: Person[]; isGroup: boolean }) {
  if (people.length === 0) return null;
  if (isGroup) {
    const names =
      people.length <= 2
        ? people.map((p) => p.display_name).join(', ')
        : `${people[0].display_name} và ${people.length - 1} người khác`;
    return (
      <Text style={styles.groupText} numberOfLines={1} accessibilityLiveRegion="polite">
        {names} đang nhập…
      </Text>
    );
  }
  const p = people[0];
  return (
    <View style={styles.row} accessible accessibilityLabel={`${p.display_name} đang nhập`} accessibilityLiveRegion="polite">
      <Avatar name={p.display_name} seed={p.username} uri={p.avatar_url} size={28} />
      <View style={styles.bubble}>
        <Dot delay={0} />
        <Dot delay={160} />
        <Dot delay={320} />
      </View>
    </View>
  );
}

function Dot({ delay }: { delay: number }) {
  const v = useSharedValue(0.3);
  useEffect(() => {
    v.value = withDelay(
      delay,
      withRepeat(withSequence(withTiming(1, { duration: 320 }), withTiming(0.3, { duration: 320 })), -1, false)
    );
  }, [v, delay]);
  const style = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ translateY: (1 - v.value) * 2 }] }));
  return <Animated.View style={[styles.dot, style]} />;
}

const styles = StyleSheet.create({
  groupText: { color: colors.textMuted, fontSize: 12, fontStyle: 'italic', marginTop: 8, marginLeft: 4 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 10, alignSelf: 'flex-start' },
  bubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.textMuted },
});
