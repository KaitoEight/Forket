import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, radius } from '@/constants/theme';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { appAlert, type AppAlertButton } from '@/lib/appAlert';
import { useAuth } from '@/lib/auth';
import { cleanText } from '@/lib/profanity';
import {
  COMMENT_MAX,
  addComment,
  deleteComment,
  fetchComments,
  isCommentsUnavailable,
  subscribeToComments,
  type PostComment,
} from '@/services/commentService';
import { timeAgo, useMinuteNow } from '@/services/postService';

/** Bình luận đang gửi (hiện ngay, chưa có id thật) */
type Row = PostComment & { pending?: boolean };

type Props = {
  /** Ảnh đang mở bình luận; null = đóng */
  postId: string | null;
  /** Người đăng ảnh (chủ ảnh xoá được mọi bình luận) */
  postOwnerId?: string | null;
  onClose: () => void;
  /** Số bình luận vừa đổi (tải xong, gửi, xoá, realtime) */
  onCountChange?: (postId: string, count: number) => void;
  /** Gọi trước khi mở hồ sơ người bình luận (VD: đóng trình xem ảnh đang chứa bảng này) */
  onNavigate?: () => void;
  /** Server chưa có bảng bình luận → nơi gọi ẩn tính năng */
  onUnavailable?: () => void;
};

const byTime = (a: Row, b: Row) => a.created_at.localeCompare(b.created_at);

/** Thêm / thay 1 bình luận từ server (realtime hoặc vừa gửi xong) vào danh sách, không trùng */
function upsert(list: Row[], comment: PostComment, meId: string | undefined): Row[] {
  if (list.some((c) => c.id === comment.id)) return list.map((c) => (c.id === comment.id ? comment : c));
  // Bình luận của chính mình về qua realtime trước khi lệnh gửi xong → thay chỗ bản đang gửi
  const temp = comment.user_id === meId ? list.find((c) => c.pending && c.body === comment.body) : undefined;
  if (temp) return list.map((c) => (c.id === temp.id ? comment : c));
  return [...list, comment].sort(byTime);
}

/** Lý do server trả về (VD: gửi quá nhanh) — chỉ hiện lỗi do trigger trên server tự đặt lời */
function serverReason(e: unknown) {
  const err = e as { code?: string; message?: string } | null;
  return err?.code === 'P0001' && err.message ? err.message : undefined;
}

/** Bảng dưới: bình luận của 1 ảnh (realtime), ô nhập ở cuối; nhấn giữ bình luận để xoá */
export function CommentsSheet({ postId, postOwnerId, onClose, onCountChange, onNavigate, onUnavailable }: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardVisible();
  const { session, profile } = useAuth();
  const meId = session?.user.id;

  // Ảnh đang hiện (giữ lại trong lúc bảng trượt xuống khi đóng)
  const [shownId, setShownId] = useState<string | null>(null);
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [comments, setComments] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState('');
  // Mỗi lần mở (kể cả mở lại đúng ảnh cũ) → bắt đầu trống rồi tải mới; lúc đóng thì giữ nội dung cho đến khi trượt xuống hẳn
  if (postId !== openFor) {
    setOpenFor(postId);
    if (postId) {
      setShownId(postId);
      setComments(null);
      setFailed(false);
      setText('');
    }
  }

  const listRef = useRef<FlatList<Row>>(null);
  const tempSeq = useRef(0);
  // Vừa tải xong / vừa gửi → cuộn xuống bình luận mới nhất khi danh sách đổi cỡ
  const stickToEnd = useRef(true);

  const closeQuietly = useEffectEvent(() => {
    onUnavailable?.();
    onClose();
  });
  const reportCount = useEffectEvent((id: string, n: number) => onCountChange?.(id, n));

  useEffect(() => {
    if (!postId) return;
    let active = true;
    stickToEnd.current = true;
    fetchComments(postId)
      .then((list) => {
        if (!active) return;
        setComments((prev) => {
          // Bình luận vừa gửi / vừa về qua realtime trong lúc đang tải (danh sách bắt đầu trống mỗi lần mở) → giữ lại
          const extra = (prev ?? []).filter((c) => !list.some((x) => x.id === c.id));
          return extra.length ? [...list, ...extra].sort(byTime) : list;
        });
        setFailed(false);
      })
      .catch((e) => {
        if (!active) return;
        if (isCommentsUnavailable(e)) {
          closeQuietly();
          return;
        }
        console.warn('Không tải được bình luận:', e?.message ?? e);
        setFailed(true);
      });
    const unsubscribe = subscribeToComments(postId, {
      onInsert: (c) => {
        if (!active) return;
        stickToEnd.current = true;
        setComments((prev) => upsert(prev ?? [], c, meId));
      },
      // Sự kiện xoá đến cho mọi ảnh → chỉ gỡ id đang có trong danh sách
      onDelete: (id) => {
        if (!active) return;
        setComments((prev) => (prev?.some((c) => c.id === id) ? prev.filter((c) => c.id !== id) : prev));
      },
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [postId, attempt, meId]);

  // Báo số bình luận cho nơi gọi (chip trên ảnh)
  useEffect(() => {
    if (shownId && comments) reportCount(shownId, comments.length);
  }, [shownId, comments]);

  const send = async () => {
    const body = text.trim();
    const target = shownId;
    if (!body || !target || !meId) return;
    const temp: Row = {
      id: `temp-${++tempSeq.current}`,
      post_id: target,
      user_id: meId,
      body: cleanText(body),
      created_at: new Date().toISOString(),
      author: profile
        ? {
            id: meId,
            username: profile.username,
            display_name: profile.display_name,
            avatar_url: profile.avatar_url ?? null,
          }
        : null,
      pending: true,
    };
    stickToEnd.current = true;
    setText('');
    setComments((prev) => [...(prev ?? []), temp]);
    try {
      const saved = await addComment(target, body);
      setComments((prev) => {
        if (!prev?.some((c) => c.id === temp.id)) return prev;
        return prev.filter((c) => c.id !== saved.id).map((c) => (c.id === temp.id ? saved : c));
      });
    } catch (e: any) {
      console.warn('Không gửi được bình luận:', e?.message ?? e);
      setComments((prev) => prev?.filter((c) => c.id !== temp.id) ?? prev);
      // Trả lại chữ vừa gõ để gửi lại (nếu ô nhập vẫn trống)
      setText((t) => t || body);
      appAlert('Không gửi được', serverReason(e));
    }
  };

  const remove = async (c: Row) => {
    setComments((prev) => prev?.filter((x) => x.id !== c.id) ?? prev);
    try {
      await deleteComment(c.id);
    } catch (e: any) {
      console.warn('Không xoá được bình luận:', e?.message ?? e);
      setComments((prev) => (prev && !prev.some((x) => x.id === c.id) ? [...prev, c].sort(byTime) : prev));
      appAlert('Không xoá được');
    }
  };

  const askDelete = (c: Row) => {
    const buttons: AppAlertButton[] = [
      { text: 'Huỷ', style: 'cancel' },
      { text: 'Xoá', style: 'destructive', onPress: () => remove(c) },
    ];
    // Bảng chọn của appAlert cũng là 1 Modal: trên iOS không mở chồng lên bảng này được → dùng hộp thoại hệ thống
    if (Platform.OS === 'ios') Alert.alert('Xoá bình luận?', undefined, buttons);
    else appAlert('Xoá bình luận?', undefined, buttons);
  };

  const iOwnPost = !!meId && postOwnerId === meId;
  const canDelete = (c: Row) => !c.pending && !!meId && (c.user_id === meId || iOwnPost);

  const openProfile = (userId: string) => {
    onClose();
    onNavigate?.();
    router.push({ pathname: '/user/[id]', params: { id: userId } });
  };

  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  const renderBody = () => {
    if (failed && !comments) {
      return (
        <EmptyState
          compact
          icon="cloud-offline-outline"
          tone="danger"
          title="Không tải được"
          action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
        />
      );
    }
    if (!comments) return <ActivityIndicator color={colors.accent} style={styles.loader} />;
    if (comments.length === 0) return <EmptyState compact icon="chatbubbles-outline" title="Chưa có bình luận" />;
    return (
      <FlatList
        ref={listRef}
        data={comments}
        keyExtractor={(c) => c.id}
        style={styles.list}
        contentContainerStyle={styles.listBody}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          if (!stickToEnd.current) return;
          stickToEnd.current = false;
          listRef.current?.scrollToEnd({ animated: false });
        }}
        renderItem={({ item }) => (
          <CommentRow
            comment={item}
            mine={item.user_id === meId}
            deletable={canDelete(item)}
            onOpenProfile={() => openProfile(item.user_id)}
            onDelete={() => askDelete(item)}
          />
        )}
      />
    );
  };

  const canSend = text.trim().length > 0;

  return (
    <Modal visible={!!postId} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <Pressable style={styles.flex} onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" />
        <View style={[styles.sheet, { paddingBottom: keyboard.visible ? 10 : insets.bottom + 10 }]}>
          <View style={styles.handle} />
          <Text style={styles.title} accessibilityRole="header">
            Bình luận
          </Text>

          <View style={styles.body}>{renderBody()}</View>

          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={setText}
              placeholder="Thêm bình luận…"
              placeholderTextColor={colors.textMuted}
              maxLength={COMMENT_MAX}
              multiline
              accessibilityLabel="Bình luận"
            />
            <Pressable
              style={[styles.send, !canSend && styles.sendOff]}
              onPress={send}
              disabled={!canSend}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel="Gửi bình luận"
              accessibilityState={{ disabled: !canSend }}
            >
              <Ionicons name="arrow-up" size={20} color={colors.onAccent} />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function CommentRow({
  comment,
  mine,
  deletable,
  onOpenProfile,
  onDelete,
}: {
  comment: Row;
  mine: boolean;
  deletable: boolean;
  onOpenProfile: () => void;
  onDelete: () => void;
}) {
  const name = mine ? 'Bạn' : (comment.author?.display_name ?? 'Bạn bè');
  // "vừa xong", "5 phút"… tự làm mới mỗi phút
  const now = useMinuteNow();
  const onAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'delete') onDelete();
    else if (e.nativeEvent.actionName === 'activate' && !mine) onOpenProfile();
  };
  return (
    <Pressable
      style={({ pressed }) => [styles.row, comment.pending && styles.pending, pressed && styles.pressed]}
      onPress={mine ? undefined : onOpenProfile}
      onLongPress={deletable ? onDelete : undefined}
      delayLongPress={400}
      accessibilityRole={mine ? undefined : 'button'}
      accessibilityLabel={`${name}: ${comment.body}`}
      accessibilityActions={deletable ? [{ name: 'delete', label: 'Xoá' }] : undefined}
      onAccessibilityAction={onAction}
    >
      <Avatar
        name={comment.author?.display_name ?? name}
        seed={comment.author?.username ?? comment.user_id}
        uri={comment.author?.avatar_url}
        size={34}
      />
      <View style={styles.rowText}>
        <View style={styles.rowHead}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.time}>{comment.pending ? 'Đang gửi…' : timeAgo(comment.created_at, now)}</Text>
        </View>
        <Text style={styles.commentBody} selectable={!deletable}>
          {comment.body}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    height: '72%',
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 8,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  body: { flex: 1, minHeight: 80, justifyContent: 'center' },
  loader: { alignSelf: 'center' },
  list: { flex: 1, alignSelf: 'stretch' },
  listBody: { paddingVertical: 4, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8, paddingHorizontal: 4, borderRadius: radius.md },
  pending: { opacity: 0.55 },
  pressed: { backgroundColor: colors.surface },
  rowText: { flex: 1, gap: 2 },
  rowHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  name: { flexShrink: 1, color: colors.text, fontSize: 14, fontWeight: '700' },
  time: { color: colors.textMuted, fontSize: 12 },
  commentBody: { color: colors.text, fontSize: 15, lineHeight: 21 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 24,
    paddingLeft: 16,
    paddingRight: 4,
    paddingVertical: 4,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    color: colors.text,
    fontSize: 15,
    paddingTop: 10,
    paddingBottom: 10,
  },
  send: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendOff: { opacity: 0.45 },
});
