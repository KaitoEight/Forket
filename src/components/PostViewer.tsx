import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { PlaceRatingChip } from '@/components/PlaceRatingChip';
import { PostActionButton, PostInfo, type PostInfoData } from '@/components/PostInfo';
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
  onShare,
  onDelete,
  deleteInfo,
}: {
  posts: ViewerPost[];
  /** Vị trí ảnh đang mở; null = đóng */
  index: number | null;
  isMine: boolean;
  onClose: () => void;
  /** Chia sẻ ảnh: nút icon dưới thông tin ảnh */
  onShare?: (post: ViewerPost) => void;
  /** Xoá ảnh của mình (menu "…" → xác nhận ngay trong màn này). Ném lỗi nếu thất bại. */
  onDelete?: (post: ViewerPost) => Promise<void>;
  /** Nội dung hộp xác nhận xoá (có thể khác nhau theo ảnh) */
  deleteInfo?: (post: ViewerPost) => { title: string; message: string; confirmText: string };
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const size = Math.min(width - 16, 520);
  const [current, setCurrent] = useState(index ?? 0);
  const [openedAt, setOpenedAt] = useState<number | null>(index);
  const [menuFor, setMenuFor] = useState<ViewerPost | null>(null);
  const [confirmFor, setConfirmFor] = useState<ViewerPost | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const listRef = useRef<FlatList<ViewerPost>>(null);

  const runDelete = async (post: ViewerPost) => {
    if (!onDelete) return;
    const at = posts.findIndex((p) => p.id === post.id);
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(post);
      setConfirmFor(null);
      // Xoá ảnh cuối danh sách → lùi về ảnh liền trước
      const target = Math.max(0, Math.min(at, posts.length - 2));
      setCurrent(target);
      setTimeout(() => listRef.current?.scrollToIndex({ index: target, animated: false }), 50);
    } catch (e: any) {
      setDeleteError(e?.message ?? String(e));
    } finally {
      setDeleting(false);
    }
  };
  const plan = confirmFor && deleteInfo ? deleteInfo(confirmFor) : null;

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
          ref={listRef}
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
              <PostInfo
                post={item}
                isMine={isMine}
                onOpenPlace={onClose}
                trailing={
                  onShare || onDelete ? (
                    <PostActionButton
                      icon="ellipsis-horizontal"
                      color={colors.text}
                      label="Thêm tuỳ chọn"
                      onPress={() => setMenuFor(item)}
                    />
                  ) : undefined
                }
              />
            </View>
          )}
        />

        {/* Menu "…" nằm trong chính Modal này (hộp thoại hệ thống sẽ bị Modal che) */}
        {menuFor && (
          <View style={styles.menuBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenuFor(null)} accessibilityLabel="Đóng menu" />
            <View style={[styles.menu, { paddingBottom: insets.bottom + 12 }]}>
              <View style={styles.menuGrip} />
              {onShare && (
                <Pressable
                  style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
                  onPress={() => {
                    const post = menuFor;
                    setMenuFor(null);
                    onShare(post);
                  }}
                >
                  <Ionicons name="share-outline" size={20} color={colors.text} />
                  <Text style={styles.menuText}>Chia sẻ ảnh</Text>
                </Pressable>
              )}
              {onDelete && (
                <Pressable
                  style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
                  onPress={() => {
                    setDeleteError(null);
                    setConfirmFor(menuFor);
                    setMenuFor(null);
                  }}
                >
                  <Ionicons name="trash-outline" size={20} color={colors.danger} />
                  <Text style={styles.menuDanger}>Xoá ảnh</Text>
                </Pressable>
              )}
              <Pressable style={({ pressed }) => [styles.menuCancel, pressed && styles.menuRowPressed]} onPress={() => setMenuFor(null)}>
                <Text style={styles.menuCancelText}>Huỷ</Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Xác nhận xoá ngay trong màn xem ảnh */}
        {confirmFor && (
          <View style={styles.confirmBackdrop}>
            <View style={styles.confirmBox}>
              <Text style={styles.confirmTitle}>{plan?.title ?? 'Xoá ảnh?'}</Text>
              <Text style={styles.confirmMsg}>{plan?.message ?? 'Ảnh sẽ bị xoá vĩnh viễn.'}</Text>
              {deleteError && <Text style={styles.confirmError}>{deleteError}</Text>}
              <View style={styles.confirmActions}>
                <Pressable style={styles.confirmGhost} disabled={deleting} onPress={() => setConfirmFor(null)}>
                  <Text style={styles.confirmGhostText}>Thôi</Text>
                </Pressable>
                <Pressable
                  style={[styles.confirmDanger, deleting && styles.dim]}
                  disabled={deleting}
                  onPress={() => runDelete(confirmFor)}
                >
                  {deleting ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.confirmDangerText}>{plan?.confirmText ?? 'Xoá'}</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        )}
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
  menuBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  menu: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 8,
    gap: 6,
  },
  menuGrip: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 8 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, height: 52, borderRadius: 14 },
  menuRowPressed: { backgroundColor: colors.surface },
  menuText: { color: colors.text, fontWeight: '700', fontSize: 16 },
  menuDanger: { color: colors.danger, fontWeight: '700', fontSize: 16 },
  menuCancel: { height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  menuCancelText: { color: colors.text, fontWeight: '700', fontSize: 16 },
  dim: { opacity: 0.6 },
  confirmBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.overlay, justifyContent: 'center', padding: 28 },
  confirmBox: { backgroundColor: colors.bg, borderRadius: 22, padding: 20, gap: 10, maxWidth: 420, width: '100%', alignSelf: 'center' },
  confirmTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  confirmMsg: { color: colors.textMuted, fontSize: 15, lineHeight: 21 },
  confirmError: { color: colors.danger, fontSize: 14 },
  confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  confirmGhost: { paddingHorizontal: 16, height: 44, justifyContent: 'center' },
  confirmGhostText: { color: colors.textMuted, fontWeight: '700', fontSize: 15 },
  confirmDanger: {
    backgroundColor: colors.danger,
    paddingHorizontal: 18,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmDangerText: { color: '#fff', fontWeight: '800', fontSize: 15 },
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
