import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';

// Màu nền ảnh đại diện mặc định: tông ấm / lá (hợp chủ đề lá dong & caramel), đủ sáng cho chữ tối
const PALETTE = ['#E8A66B', '#9CC59A', '#E9C46A', '#D98B6F', '#A7C4A0', '#C9A27E', '#F2B880', '#B5CFA8'];

function colorFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}

/** Ký tự đầu của 1 từ: Array.from tách theo ký tự thật, không cắt đôi emoji (🍜) */
function firstChar(word: string) {
  return Array.from(word)[0] ?? '';
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = firstChar(parts[0]);
  const last = parts.length > 1 ? firstChar(parts[parts.length - 1]) : '';
  return (first + last).toUpperCase();
}

/** Avatar tròn: ảnh đại diện nếu có, không thì chữ cái đầu (màu cố định theo username) */
export function Avatar({
  name,
  seed,
  size = 40,
  uri,
}: {
  name: string;
  seed: string;
  size?: number;
  uri?: string | null;
}) {
  // Ảnh không tải được (đã xoá, link hỏng) → hiện chữ cái đầu. Lưu theo uri để đổi ảnh thì thử lại.
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const src = uri && failedUri !== uri ? uri : null;
  return (
    <View
      style={[
        styles.circle,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: colorFor(seed) },
      ]}
    >
      {src ? (
        <Image
          source={{ uri: src }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={120}
          onError={() => setFailedUri(src)}
        />
      ) : (
        <Text style={[styles.text, { fontSize: size * 0.4 }]}>{initials(name)}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  text: { color: '#241A12', fontWeight: '800' },
});
