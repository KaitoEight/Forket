import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';

import { colors } from '@/constants/theme';

const TRIGGER = 56;
const MAX_PULL = 72;

/**
 * Kéo 1 tin nhắn sang PHẢI để trả lời (thả tay khi đã qua ngưỡng → gọi onReply, tin tự trượt về chỗ cũ).
 * Chỉ nhận cử chỉ ngang, cuộn dọc danh sách tin nhắn không bị ảnh hưởng.
 */
export function SwipeToReply({
  children,
  onReply,
  enabled = true,
}: {
  children: ReactNode;
  onReply: () => void;
  enabled?: boolean;
}) {
  const [x] = useState(() => new Animated.Value(0));
  // PanResponder chỉ tạo 1 lần → đọc callback mới nhất qua ref (cập nhật trong effect, không đụng ref lúc render)
  const latest = useRef({ onReply, enabled });
  useEffect(() => {
    latest.current = { onReply, enabled };
  });

  // PanResponder tạo 1 lần; callback đọc ref chỉ chạy khi có cử chỉ (không phải lúc render)
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() => {
    let triggered = false;
    const back = () => Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) =>
        latest.current.enabled && g.dx > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        triggered = false;
      },
      onPanResponderMove: (_e, g) => {
        const pull = Math.max(0, Math.min(MAX_PULL, g.dx * 0.6));
        x.setValue(pull);
        if (!triggered && pull >= TRIGGER * 0.6) triggered = true;
        else if (triggered && pull < TRIGGER * 0.6) triggered = false;
      },
      onPanResponderRelease: () => {
        if (triggered) latest.current.onReply();
        back();
      },
      onPanResponderTerminate: back,
    });
  });

  const iconOpacity = x.interpolate({ inputRange: [0, 24, TRIGGER * 0.6], outputRange: [0, 0.4, 1], extrapolate: 'clamp' });
  const iconScale = x.interpolate({ inputRange: [0, TRIGGER * 0.6], outputRange: [0.6, 1], extrapolate: 'clamp' });

  return (
    <View {...pan.panHandlers}>
      <Animated.View style={[styles.icon, { opacity: iconOpacity, transform: [{ scale: iconScale }] }]} pointerEvents="none">
        <Ionicons name="arrow-undo" size={18} color={colors.accent} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: {
    position: 'absolute',
    left: 4,
    top: 0,
    bottom: 0,
    width: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
