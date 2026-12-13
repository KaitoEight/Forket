import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { PlaceRatingChip } from '@/components/PlaceRatingChip';
import { PostInfo, type PostInfoData } from '@/components/PostInfo';
import { ZoomableImage } from '@/components/ZoomableImage';
import { colors, radius } from '@/constants/theme';

export type ViewerPost = PostInfoData & {
  id: string;
  image_url: string;
  caption?: string | null;
};

/**
 * Xem ảnh check-in toàn màn hình với giao diện giống Bảng tin: khung ảnh bo tròn (sao của quán ở góc phải trên),
 * bên dưới là người đăng · quán · thời gian · món. Vuốt ngang để qua ảnh khác, chụm 2 ngón / chạm đúp để phóng to.
 */
export function PostViewer({
  posts,
  index,
  isMine,
  onClose,
  footer,
}: {
  posts: ViewerPost[];
  /** Vị trí ảnh đang mở; null = đóng */
  index: number | null;
  isMine: boolean;
  onClose: () => void;
  /** Nút thêm dưới thông tin ảnh (VD: Chia sẻ, Xoá ảnh của mình) */
  footer?: (post: ViewerPost) => ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const size = Math.min(width - 16, 520);
  const [current, setCurrent] = useState(index ?? 0);
  const [openedAt, setOpenedAt] = useState<number | null>(index);

  // Mở ở ảnh khác → nhảy tới ảnh đó
  if (index !== openedAt) {
    setOpenedAt(index);
    if (index != null) setCurrent(index);
  }

  return (
    <Modal visible={index != null} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      {/* Android: cử chỉ trong Modal cần GestureHandlerRootView riêng */}
      <GestureHandlerRootView style={[styles.screen, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.top}>
          <Text style={styles.counter}>{posts.length > 1 ? `${current + 1}/${posts.length}` : ''}</Text>
          <Pressable style={styles.close} onPress={onClose} accessibilityLabel="Đóng" hitSlop={8}>
            <Ionicons name="close" size={24} color={colors.text} />
          </Pressable>
        </View>

        <FlatList
          data={posts}
          horizontal
          pagingEnabled
          initialScrollIndex={index ?? 0}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          keyExtractor={(p) => p.id}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setCurrent(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => (
            <View style={[styles.page, { width }]}>
              <View style={[styles.photo, { width: size, height: size }]}>
                <ZoomableImage uri={item.image_url} contentFit="cover" />
                {item.caption ? (
                  <View style={styles.captionPill} pointerEvents="none">
                    <Text style={styles.captionText}>{item.caption}</Text>
                  </View>
                ) : null}
                {item.place && (
                  <View style={styles.rating} pointerEvents="none">
                    <PlaceRatingChip placeId={item.place.id} />
                  </View>
                )}
              </View>
              <PostInfo post={item} isMine={isMine} onOpenPlace={onClose} />
              {footer?.(item)}
            </View>
          )}
        />
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, height: 48 },
  counter: { color: colors.textMuted, fontWeight: '700', fontSize: 14 },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  page: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  photo: {
    borderRadius: radius.viewfinder,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  rating: { position: 'absolute', top: 16, right: 16 },
  captionPill: {
    position: 'absolute',
    bottom: 20,
    alignSelf: 'center',
    maxWidth: '85%',
    backgroundColor: colors.overlay,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  captionText: { color: colors.onPhoto, fontSize: 16, fontWeight: '700', textAlign: 'center' },
});
