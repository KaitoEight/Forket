import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { memo, useState, type ComponentProps } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { colors, isDark } from '@/constants/theme';

// Nền khung chat: hoạ tiết món ăn vẽ nét, rất mờ (kiểu giấy gói bánh), đứng yên khi cuộn tin nhắn.
const ICONS: ComponentProps<typeof Ionicons>['name'][] = [
  'pizza-outline',
  'ice-cream-outline',
  'cafe-outline',
  'fast-food-outline',
  'fish-outline',
  'nutrition-outline',
  'egg-outline',
  'restaurant-outline',
  'wine-outline',
  'beer-outline',
  'leaf-outline',
  'heart-outline',
];

const CELL = 76;

/** Số giả ngẫu nhiên cố định theo ô → hoạ tiết không nhảy mỗi lần vẽ lại */
function rand(seed: number) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/** Màu chữ của theme pha trong suốt (#RRGGBB → rgba) */
function faint(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

const INK = faint(colors.text, isDark ? 0.05 : 0.06);

/** uri có giá trị → hình nền riêng của người dùng; không có → hoạ tiết món ăn mặc định */
export const ChatWallpaper = memo(function ChatWallpaper({ uri }: { uri?: string | null }) {
  const [size, setSize] = useState({ w: 0, h: 0 });

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    // Chỉ vẽ lại khi khung to ra (bàn phím mở làm khung thấp đi thì giữ nguyên hoạ tiết)
    if (width > size.w + 1 || height > size.h + 1) {
      setSize({ w: Math.max(width, size.w), h: Math.max(height, size.h) });
    }
  };

  const cols = Math.ceil(size.w / CELL) + 1;
  const rows = Math.ceil(size.h / CELL) + 1;
  const doodles = [];
  if (size.w > 0) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const seed = r * 37 + c * 11 + 1;
        doodles.push(
          <Ionicons
            key={`${r}-${c}`}
            name={ICONS[Math.floor(rand(seed) * ICONS.length)]}
            size={20 + Math.round(rand(seed + 3) * 8)}
            color={INK}
            style={{
              position: 'absolute',
              left: c * CELL + (r % 2 ? CELL / 2 : 0) + (rand(seed + 7) - 0.5) * 20,
              top: r * CELL + (rand(seed + 13) - 0.5) * 20,
              transform: [{ rotate: `${Math.round((rand(seed + 29) - 0.5) * 56)}deg` }],
            }}
          />
        );
      }
    }
  }

  if (uri) {
    return (
      <View style={styles.wall} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
        {/* Phủ nhẹ màu nền để chữ vẫn dễ đọc trên ảnh sáng / tối */}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: faint(colors.bg, 0.35) }]} />
      </View>
    );
  }

  return (
    <View style={styles.wall} onLayout={onLayout} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {doodles}
    </View>
  );
});

const styles = StyleSheet.create({
  wall: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', pointerEvents: 'none' },
});
