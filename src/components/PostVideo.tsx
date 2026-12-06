import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors } from '@/constants/theme';

/**
 * Video của bài đăng: tự phát lặp lại khi đang hiện trên màn hình, tắt tiếng sẵn.
 * Bấm vào video để bật/tắt tiếng.
 */
export function PostVideo({ uri, poster, active = true }: { uri: string; poster?: string; active?: boolean }) {
  const [muted, setMuted] = useState(true);
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
  });

  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [active, player]);

  const toggleMuted = () => {
    const next = !muted;
    setPlayerMuted(player, next);
    setMuted(next);
  };

  return (
    <Pressable
      style={StyleSheet.absoluteFill}
      onPress={toggleMuted}
      accessibilityRole="button"
      accessibilityLabel={muted ? 'Bật tiếng video' : 'Tắt tiếng video'}
    >
      {poster && <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} contentFit="cover" />}
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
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
