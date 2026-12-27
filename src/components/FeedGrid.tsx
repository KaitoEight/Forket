import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import type { Ref } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Avatar } from '@/components/Avatar';
import { colors, radius } from '@/constants/theme';
import type { Post } from '@/services/postService';

const COLUMNS = 3;
const GAP = 4;
const PAD = 8;
/** Lưới không giãn quá rộng trên máy tính bảng / web */
const MAX_WIDTH = 640;

type Props = {
  ref?: Ref<FlatList<Post>>;
  posts: Post[];
  meId: string | undefined;
  /** Hiện avatar người đăng ở góc ô (tắt khi đang lọc 1 người) */
  showAuthors: boolean;
  /** Bấm 1 ô → quay về xem từng ảnh, đúng ảnh đó */
  onOpen: (postId: string) => void;
  onEndReached: () => void;
  loadingMore: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  /** Chừa chỗ phía trên (nút lọc nổi) */
  topInset?: number;
};

/** Lưới 3 cột các ảnh trên Bảng tin (cùng nguồn, cùng bộ lọc), cuộn tới cuối tự tải thêm */
export function FeedGrid({
  ref,
  posts,
  meId,
  showAuthors,
  onOpen,
  onEndReached,
  loadingMore,
  refreshing,
  onRefresh,
  topInset = 0,
}: Props) {
  const { width } = useWindowDimensions();
  const inner = Math.min(width, MAX_WIDTH) - PAD * 2;
  const tile = Math.floor((inner - GAP * (COLUMNS - 1)) / COLUMNS);

  return (
    <FlatList
      ref={ref}
      data={posts}
      keyExtractor={(p) => p.id}
      numColumns={COLUMNS}
      style={styles.list}
      contentContainerStyle={[styles.content, { paddingTop: topInset + PAD, width: inner + PAD * 2 }]}
      columnWrapperStyle={styles.row}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} onRefresh={onRefresh} />}
      onEndReached={onEndReached}
      onEndReachedThreshold={1.5}
      initialNumToRender={18}
      maxToRenderPerBatch={18}
      windowSize={7}
      ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.textMuted} style={styles.more} /> : undefined}
      renderItem={({ item }) => {
        const mine = item.author?.id === meId;
        const who = mine ? 'Ảnh của bạn' : `Ảnh của ${item.author?.display_name ?? 'bạn bè'}`;
        return (
          <Pressable
            style={({ pressed }) => [styles.tile, { width: tile, height: tile }, pressed && styles.pressed]}
            onPress={() => onOpen(item.id)}
            accessibilityRole="button"
            accessibilityLabel={[item.video_url ? `Video · ${who}` : who, item.place?.name, item.dish]
              .filter(Boolean)
              .join(' · ')}
          >
            <Image
              source={{ uri: item.thumb_url ?? item.image_url }}
              // Ô được tái sử dụng khi cuộn → đổi ảnh ngay, không hiện ảnh cũ thoáng qua
              recyclingKey={item.id}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={120}
            />
            {item.video_url ? (
              <View style={styles.badge} pointerEvents="none">
                <Ionicons name="play" size={11} color={colors.onPhoto} />
              </View>
            ) : null}
            {showAuthors && item.author && !mine ? (
              <View style={styles.author} pointerEvents="none">
                <Avatar
                  name={item.author.display_name}
                  seed={item.author.username}
                  uri={item.author.avatar_url}
                  size={22}
                />
              </View>
            ) : null}
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  content: { alignSelf: 'center', paddingHorizontal: PAD, paddingBottom: 24 },
  row: { gap: GAP, marginBottom: GAP },
  tile: { borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.surfaceHigh },
  pressed: { opacity: 0.8 },
  badge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  author: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.onPhoto,
  },
  more: { marginVertical: 16 },
});
