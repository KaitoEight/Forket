import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, useWindowDimensions, View, type ListViewToken } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { CommentsSheet } from '@/components/CommentsSheet';
import { PlaceRatingChip } from '@/components/PlaceRatingChip';
import { PostActionButton, PostInfo, type PostInfoData } from '@/components/PostInfo';
import { PostVideo } from '@/components/PostVideo';
import { ZoomableImage } from '@/components/ZoomableImage';
import { Button } from '@/components/ui/Button';
import { colors, radius } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { fetchCommentCounts } from '@/services/commentService';

export type ViewerPost = PostInfoData & {
  id: string;
  image_url: string;
  /** Bài video (Premium): image_url là ảnh bìa */
  video_url?: string | null;
  caption?: string | null;
};

/** Nội dung hộp xác nhận xoá (có thể khác nhau theo ảnh) */
export type ViewerDeleteInfo = { title: string; message: string; confirmText: string };

// Ảnh đang xem = ảnh hiện quá nửa màn hình (chạy cả trên web, nơi không có sự kiện onMomentumScrollEnd)
const VIEWABILITY = { itemVisiblePercentThreshold: 60 };

/**
 * Xem ảnh check-in toàn màn hình với giao diện giống Bảng tin: khung ảnh bo tròn (sao của quán ở góc phải trên),
 * bên dưới là người đăng · quán · thời gian · món. Vuốt ngang để qua ảnh khác, chụm 2 ngón / chạm đúp để phóng to.
 */
export function PostViewer<I extends ViewerDeleteInfo = ViewerDeleteInfo>({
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
  /**
   * Xoá ảnh của mình (menu "…" → xác nhận ngay trong màn này). Ném lỗi nếu thất bại.
   * `info` = kết quả `deleteInfo` của ảnh đó (null nếu không có).
   */
  onDelete?: (post: ViewerPost, info: I | null) => Promise<void>;
  /** Nội dung hộp xác nhận xoá (có thể hỏi server trước) */
  deleteInfo?: (post: ViewerPost) => Promise<I>;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const size = Math.min(width - 16, 520);
  const [current, setCurrent] = useState(index ?? 0);
  const [openedAt, setOpenedAt] = useState<number | null>(index);
  const [menuFor, setMenuFor] = useState<ViewerPost | null>(null);
  const [confirmFor, setConfirmFor] = useState<ViewerPost | null>(null);
  // Nội dung xác nhận của ảnh đang hỏi xoá (đang hỏi server → null)
  const [plan, setPlan] = useState<{ postId: string; info: I } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const listRef = useRef<FlatList<ViewerPost>>(null);
  // FlatList không cho đổi hàm này giữa chừng → giữ cố định
  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const i = viewableItems[0]?.index;
    if (i != null) setCurrent(i);
  }, []);

  // Bình luận: số bình luận của các ảnh (tải 1 lần khi mở), bảng bình luận của ảnh đang chọn
  const meId = useAuth().session?.user.id;
  const open = index != null;
  const idsKey = posts.map((p) => p.id).join(',');
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  // Server chưa có bảng bình luận → ẩn nút
  const [commentsOff, setCommentsOff] = useState(false);
  const [commentsFor, setCommentsFor] = useState<ViewerPost | null>(null);
  useEffect(() => {
    if (!open || !idsKey) return;
    let active = true;
    fetchCommentCounts(idsKey.split(','))
      .then((counts) => {
        if (!active) return;
        if (counts) setCommentCounts(counts);
        else setCommentsOff(true);
      })
      .catch((e) => console.warn('Không tải được số bình luận:', e?.message ?? e));
    return () => {
      active = false;
    };
  }, [open, idsKey]);
  const onCommentCount = useCallback(
    (postId: string, n: number) => setCommentCounts((c) => (c[postId] === n ? c : { ...c, [postId]: n })),
    []
  );
  const closeComments = useCallback(() => setCommentsFor(null), []);
  const hideComments = useCallback(() => setCommentsOff(true), []);

  const askingFor = useRef<string | null>(null);
  const askDelete = (post: ViewerPost) => {
    setDeleteError(null);
    setPlan(null);
    setConfirmFor(post);
    askingFor.current = post.id;
    deleteInfo?.(post)
      .then((info) => askingFor.current === post.id && setPlan({ postId: post.id, info }))
      .catch((e: any) => askingFor.current === post.id && setDeleteError(e?.message ?? String(e)));
  };
  const planInfo = confirmFor && plan?.postId === confirmFor.id ? plan.info : null;
  const planPending = !!deleteInfo && !planInfo && !deleteError;

  const runDelete = async (post: ViewerPost) => {
    if (!onDelete) return;
    const at = posts.findIndex((p) => p.id === post.id);
    const remaining = posts.length - 1;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(post, planInfo);
      setConfirmFor(null);
      // Hết ảnh → đóng luôn (cuộn danh sách rỗng sẽ làm app lỗi)
      if (remaining <= 0) {
        onClose();
        return;
      }
      // Xoá ảnh cuối danh sách → lùi về ảnh liền trước
      const target = Math.max(0, Math.min(at, remaining - 1));
      setCurrent(target);
      setTimeout(() => {
        const list = listRef.current;
        // Cuộn tới vị trí ngoài danh sách (VD: danh sách vừa rỗng) sẽ làm app lỗi → kiểm tra lại
        if (list && target < (list.props.data?.length ?? 0)) list.scrollToIndex({ index: target, animated: false });
      }, 50);
    } catch (e: any) {
      setDeleteError(e?.message ?? String(e));
    } finally {
      setDeleting(false);
    }
  };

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
          <Pressable style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" hitSlop={8}>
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
          viewabilityConfig={VIEWABILITY}
          onViewableItemsChanged={onViewable}
          extraData={current}
          windowSize={3}
          initialNumToRender={1}
          maxToRenderPerBatch={2}
          renderItem={({ item, index: i }) => (
            <View style={[styles.page, { width }]}>
              <View style={[styles.photo, { width: size, height: size }]}>
                {item.video_url ? (
                  <PostVideo
                    uri={item.video_url}
                    poster={item.image_url}
                    active={i === current}
                    preload={Math.abs(i - current) === 1}
                  />
                ) : (
                  <ZoomableImage uri={item.image_url} contentFit="cover" />
                )}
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
                  <>
                    {!commentsOff && (
                      <PostActionButton
                        icon="chatbubble-outline"
                        color={colors.text}
                        label="Bình luận"
                        count={commentCounts[item.id]}
                        onPress={() => setCommentsFor(item)}
                      />
                    )}
                    {(onShare || onDelete) && (
                      <PostActionButton
                        icon="ellipsis-horizontal"
                        color={colors.text}
                        label="Thêm tuỳ chọn"
                        onPress={() => setMenuFor(item)}
                      />
                    )}
                  </>
                }
              />
            </View>
          )}
        />

        {/* Menu "…" nằm trong chính Modal này (hộp thoại hệ thống sẽ bị Modal che) */}
        {menuFor && (
          <View style={styles.menuBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setMenuFor(null)}
              accessibilityRole="button"
              accessibilityLabel="Đóng menu"
            />
            <View style={[styles.menu, { paddingBottom: insets.bottom + 12 }]}>
              <View style={styles.menuGrip} />
              {onShare && (
                <Pressable
                  style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
                  accessibilityRole="button"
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
                  accessibilityRole="button"
                  onPress={() => {
                    askDelete(menuFor);
                    setMenuFor(null);
                  }}
                >
                  <Ionicons name="trash-outline" size={20} color={colors.danger} />
                  <Text style={styles.menuDanger}>Xoá ảnh</Text>
                </Pressable>
              )}
              <Pressable
                style={({ pressed }) => [styles.menuCancel, pressed && styles.menuRowPressed]}
                onPress={() => setMenuFor(null)}
                accessibilityRole="button"
              >
                <Text style={styles.menuCancelText}>Huỷ</Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Xác nhận xoá ngay trong màn xem ảnh */}
        {confirmFor && (
          <View style={styles.confirmBackdrop}>
            <View style={styles.confirmBox}>
              <Text style={styles.confirmTitle}>{planInfo?.title ?? 'Xoá ảnh?'}</Text>
              {planInfo ? (
                <Text style={styles.confirmMsg}>{planInfo.message}</Text>
              ) : !deleteInfo ? (
                <Text style={styles.confirmMsg}>Ảnh sẽ bị xoá vĩnh viễn.</Text>
              ) : null}
              {deleteError && <Text style={styles.confirmError}>{deleteError}</Text>}
              <View style={styles.confirmActions}>
                <Button label="Thôi" variant="ghost" disabled={deleting} onPress={() => setConfirmFor(null)} />
                <Button
                  label={planInfo?.confirmText ?? 'Xoá'}
                  variant="danger"
                  loading={deleting || planPending}
                  // Chưa biết sẽ xoá kèm đánh giá nào → chưa cho xoá
                  disabled={!!deleteInfo && !planInfo}
                  onPress={() => runDelete(confirmFor)}
                />
              </View>
            </View>
          </View>
        )}

        {/* Nằm trong Modal của trình xem → mở chồng lên được (cả iOS) */}
        <CommentsSheet
          postId={commentsFor?.id ?? null}
          postOwnerId={isMine ? meId : (commentsFor?.author?.id ?? null)}
          onClose={closeComments}
          onCountChange={onCommentCount}
          onNavigate={onClose}
          onUnavailable={hideComments}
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
  confirmBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.overlay, justifyContent: 'center', padding: 28 },
  confirmBox: { backgroundColor: colors.bg, borderRadius: 22, padding: 20, gap: 10, maxWidth: 420, width: '100%', alignSelf: 'center' },
  confirmTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  confirmMsg: { color: colors.textMuted, fontSize: 15, lineHeight: 21 },
  confirmError: { color: colors.danger, fontSize: 14 },
  confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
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
