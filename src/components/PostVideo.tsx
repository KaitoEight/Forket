import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors } from '@/constants/theme';

/** 2 lần chạm cách nhau dưới chừng này ms = chạm đúp */
export const DOUBLE_TAP_MS = 280;

/**
 * Video của bài đăng: tự phát lặp lại khi đang hiện trên màn hình, tắt tiếng sẵn.
 * Bấm vào video để bật/tắt tiếng. Có `onDoubleTap` → chạm đúp gọi hàm đó (không đổi tiếng);
 * khi đó chạm 1 lần đổi tiếng sau một nhịp ngắn (đợi xem có chạm lần 2 không).
 * Chỉ nạp video khi đang xem hoặc nằm sát bên (`preload`); xa hơn thì chỉ hiện ảnh bìa
 * → không tải nhiều video cùng lúc.
 */
export function PostVideo({
  uri,
  poster,
  active = true,
  preload = false,
  onDoubleTap,
}: {
  uri: string;
  poster?: string;
  active?: boolean;
  /** Nạp sẵn (ảnh liền trước / liền sau ảnh đang xem) */
  preload?: boolean;
  onDoubleTap?: () => void;
}) {
  const [muted, setMuted] = useState(true);
  const loaded = active || preload;
  const player = useVideoPlayer(loaded ? uri : null, (p) => {
    p.loop = true;
    p.muted = true;
  });
  const lastTap = useRef(0);
  const pendingToggle = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (active && loaded) player.play();
    else player.pause();
  }, [active, loaded, player]);

  // Rời màn hình khi đang chờ lần chạm thứ 2 → bỏ lượt đổi tiếng đang chờ
  useEffect(() => {
    const timer = pendingToggle;
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const toggleMuted = () => {
    const next = !muted;
    setPlayerMuted(player, next);
    setMuted(next);
  };

  const onPress = () => {
    if (!onDoubleTap) {
      toggleMuted();
      return;
    }
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      if (pendingToggle.current) clearTimeout(pendingToggle.current);
      pendingToggle.current = null;
      onDoubleTap();
      return;
    }
    lastTap.current = now;
    pendingToggle.current = setTimeout(() => {
      pendingToggle.current = null;
      toggleMuted();
    }, DOUBLE_TAP_MS);
  };

  return (
    <Pressable
      style={StyleSheet.absoluteFill}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={muted ? 'Bật tiếng video' : 'Tắt tiếng video'}
    >
      {poster && <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} contentFit="cover" />}
      {loaded && (
        <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
      )}
      <View style={styles.sound} pointerEvents="none">
        <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={17} color={colors.onPhoto} />
      </View>
    </Pressable>
  );
}

// VideoPlayer là đối tượng native, đổi thuộc tính trực tiếp theo đúng cách expo-video hướng dẫn
function setPlayerMuted(player: VideoPlayer, muted: boolean) {
  player.muted = muted;
}

const styles = StyleSheet.create({
  // Cạnh nút ⋯ (góc trái trên) của Bảng tin
  sound: {
    position: 'absolute',
    top: 16,
    left: 60,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
