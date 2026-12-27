import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState, type ComponentProps } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { colors } from '@/constants/theme';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { useAuth } from '@/lib/auth';
import { setAppBadge } from '@/lib/push';
import { countUnreadMessages, onConversationRead, subscribeToMessages } from '@/services/chatService';

type IconName = ComponentProps<typeof Ionicons>['name'];

const TAB_META: Record<string, { label: string; icon: IconName; iconActive: IconName }> = {
  index: { label: 'Bản đồ', icon: 'map-outline', iconActive: 'map' },
  feed: { label: 'Bảng tin', icon: 'leaf-outline', iconActive: 'leaf' },
  messages: { label: 'Tin nhắn', icon: 'chatbubbles-outline', iconActive: 'chatbubbles' },
  profile: { label: 'Hồ sơ', icon: 'person-circle-outline', iconActive: 'person-circle' },
};

/** Thanh tab dưới: 4 tab + nút Check-in (mở camera) nổi ở giữa */
export function FoodTabBar({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [unread, setUnread] = useState(0);
  // Chấm đỏ trên tab Hồ sơ = thông báo chưa đọc (lời mời kết bạn, cảm xúc, nhắc tên…)
  const requests = useUnreadNotifications();

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const refreshUnread = () =>
      countUnreadMessages()
        .then((n) => active && setUnread(n))
        .catch(() => {});
    refreshUnread();
    const unsubMessages = subscribeToMessages(
      (_id, _conv, senderId) => {
        if (senderId !== userId) refreshUnread();
      },
      // Kênh realtime vừa nối lại (mất mạng, app ngủ) → có thể đã lỡ tin nhắn
      refreshUnread
    );
    // Vừa đọc 1 cuộc trò chuyện (server đã lưu) → đếm lại
    const unsubRead = onConversationRead(() => refreshUnread());
    // Quay lại app từ nền → đếm lại (đã đọc ở máy khác, hoặc lỡ sự kiện lúc app ngủ)
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshUnread();
    });
    return () => {
      active = false;
      unsubMessages();
      unsubRead();
      appState.remove();
    };
  }, [userId]);

  // Số trên icon app = thông báo chưa đọc + tin nhắn chưa đọc
  const badgeTotal = userId ? unread + requests : 0;
  useEffect(() => {
    setAppBadge(badgeTotal);
    // Vừa cho phép thông báo ở Cài đặt rồi quay lại → đặt lại số
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setAppBadge(badgeTotal);
    });
    return () => sub.remove();
  }, [badgeTotal]);

  // Mở tab Tin nhắn → tải lại số tin chưa đọc (vừa đọc xong ở khung chat)
  const focusedName = state.routes[state.index]?.name;
  useEffect(() => {
    if (focusedName !== 'messages' || !userId) return;
    countUnreadMessages()
      .then(setUnread)
      .catch(() => {});
  }, [focusedName, userId]);

  const badges: Record<string, number> = { messages: unread, profile: requests };

  const renderTab = (index: number) => {
    const route = state.routes[index];
    if (!route) return null;
    const meta = TAB_META[route.name] ?? { label: route.name, icon: 'ellipse-outline', iconActive: 'ellipse' };
    const focused = state.index === index;
    const badge = badges[route.name] ?? 0;

    const onPress = () => {
      const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!focused && !event.defaultPrevented) navigateToTab(route.key);
    };

    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        // Trình đọc màn hình đọc luôn số trên chấm đỏ
        accessibilityLabel={badge > 0 ? `${meta.label}, ${badge} chưa đọc` : meta.label}
        style={({ pressed }) => [styles.tab, pressed && styles.tabPressed]}
        onPress={onPress}
      >
        <View>
          <Ionicons
            name={focused ? meta.iconActive : meta.icon}
            size={24}
            color={focused ? colors.accent : colors.textMuted}
          />
          {badge > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{badge > 9 ? '9+' : badge}</Text>
            </View>
          )}
        </View>
        <Text style={[styles.label, focused && styles.labelActive]}>{meta.label}</Text>
      </Pressable>
    );
  };

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {renderTab(0)}
      {renderTab(1)}

      <View style={styles.centerSlot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Check-in món mới"
          style={({ pressed }) => [styles.checkin, pressed && styles.pressed]}
          onPress={() => router.push('/camera')}
        >
          <Ionicons name="camera" size={28} color={colors.onAccent} />
        </Pressable>
        <Text style={[styles.label, styles.checkinLabel]}>Check-in</Text>
      </View>

      {renderTab(2)}
      {renderTab(3)}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    paddingHorizontal: 6,
  },
  tab: { flex: 1, alignItems: 'center', gap: 3, paddingVertical: 2 },
  tabPressed: { opacity: 0.6 },
  label: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  labelActive: { color: colors.accent, fontWeight: '800' },
  centerSlot: { flex: 1, alignItems: 'center', gap: 3 },
  checkin: {
    width: 62,
    height: 62,
    borderRadius: 31,
    marginTop: -30,
    backgroundColor: colors.accent,
    borderWidth: 4,
    borderColor: colors.caramel,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.accentDark,
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  checkinLabel: { color: colors.accent, fontWeight: '800' },
  pressed: { transform: [{ scale: 0.94 }] },
  badge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.danger,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    lineHeight: 13,
    fontWeight: '800',
    textAlign: 'center',
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
});
