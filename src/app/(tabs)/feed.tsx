import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useIsFocused, useLocalSearchParams, useScrollToTop } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  StyleSheet,
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
  type ListViewToken,
} from 'react-native';
import Reanimated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { CommentsSheet } from '@/components/CommentsSheet';
import { FeedFriendSheet, type FeedFriend } from '@/components/FeedFriendSheet';
import { FeedGrid } from '@/components/FeedGrid';
import { IconButton } from '@/components/IconButton';
import { SHARE_ICON, ShareCardSheet, canShareCard, type ShareCardPost } from '@/components/ShareCardSheet';
import { TabHeader } from '@/components/TabHeader';
import { NotificationBell } from '@/components/NotificationBell';
import { PlaceRatingChip } from '@/components/PlaceRatingChip';
import { PostInfo } from '@/components/PostInfo';
import { DOUBLE_TAP_MS, PostVideo } from '@/components/PostVideo';
import { ReactionsSheet } from '@/components/ReactionsSheet';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, radius, shadowSm, statusBarStyle } from '@/constants/theme';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useAuth } from '@/lib/auth';
import { replyToPost } from '@/services/chatService';
import { fetchCommentCounts } from '@/services/commentService';
import { blockUser, fetchFriends } from '@/services/friendService';
import { refreshWidget } from '@/lib/widget';
import { loadPlaceStats } from '@/services/placeStats';
import {
  FEED_PAGE_SIZE,
  applyFirstPage,
  deletePostWithReviews,
  fetchPostById,
  fetchPosts,
  hidePostForMe,
  loadHiddenPostIds,
  mergePosts,
  planPostDelete,
  subscribeToDeletedPosts,
  subscribeToNewPosts,
  type Post,
  type PostDeletePlan,
} from '@/services/postService';
import {
  QUICK_EMOJIS,
  subscribeToReactions,
  summarizeReactions,
  toggleReaction,
  type Reaction,
} from '@/services/reactionService';
import { appAlert } from '@/lib/appAlert';
import { askReport } from '@/lib/report';

type Burst = { id: number; emoji: string };

// Thanh trả lời và thanh "Hoạt động" cao bằng nhau → lướt qua lại không làm lệch trang ảnh
const ACTION_BAR_HEIGHT = 52;

/** Chạm đúp vào ảnh = thả cảm xúc này */
const HEART = QUICK_EMOJIS[0];

/** Chỗ chừa phía trên cho nút lọc "Mọi người ▾" nổi trên Bảng tin */
const FILTER_SPACE = 52;

// Ảnh đang xem = trang hiện quá nửa màn hình. Chạy cả trên web (web không có sự kiện onMomentumScrollEnd)
// và tự cập nhật khi danh sách đổi (ảnh mới chèn lên đầu, ảnh bị xoá / ẩn).
const VIEWABILITY = { itemVisiblePercentThreshold: 60 };

/** Trang ảnh cần cuộn tới (mở từ thông báo, hoặc ảnh kế bên sau khi ẩn / xoá). Mỗi yêu cầu là 1 object mới. */
type Seek = { id: string; /** Chưa có trong danh sách thì tải riêng ảnh đó */ fetch?: boolean };

/** Con trỏ tải thêm: created_at của ảnh cũ nhất đã tải theo trang (không tính ảnh mở lẻ từ thông báo) */
type Paging = { cursor: string | null; hasMore: boolean; busy: boolean };

/** Cập nhật con trỏ sau khi tải lại trang đầu */
function trackFirstPage(paging: Paging, page: Post[]) {
  const oldest = page[page.length - 1]?.created_at ?? null;
  if (page.length < FEED_PAGE_SIZE) {
    // Server chỉ còn chừng này → hết ảnh để tải thêm
    paging.cursor = oldest;
    paging.hasMore = false;
    return;
  }
  // Chưa tải trang nào cũ hơn trang này → con trỏ = ảnh cũ nhất của trang
  if (!paging.cursor || (oldest && paging.cursor >= oldest)) {
    paging.cursor = oldest;
    paging.hasMore = true;
  }
}

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const meId = session?.user.id;
  const { width } = useWindowDimensions();
  const size = Math.min(width - 16, 520);
  const keyboard = useKeyboardVisible();
  // Mở từ thông báo / camera: /feed?post=<id> (thêm comments=1 → mở luôn bảng bình luận)
  const params = useLocalSearchParams<{ post?: string; comments?: string }>();
  const linkedId = typeof params.post === 'string' && params.post ? params.post : undefined;
  const linkComments = params.comments === '1';

  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageHeight, setPageHeight] = useState(0);
  const [footerHeight, setFooterHeight] = useState(0);
  const [newCount, setNewCount] = useState(0);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [seek, setSeek] = useState<Seek | null>(null);
  // Rời tab Bảng tin / mở camera → dừng video
  const focused = useIsFocused();
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [sharePost, setSharePost] = useState<ShareCardPost | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Ảnh đang mở bảng "ai đã thả cảm xúc" (đọc lại từ `posts` để cập nhật realtime)
  const [activityId, setActivityId] = useState<string | null>(null);
  // Chỉ xem ảnh của 1 bạn (null = mọi người); lọc trên server
  const [author, setAuthor] = useState<FeedFriend | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Xem từng ảnh hay lưới 3 cột
  const [view, setView] = useState<'list' | 'grid'>('list');
  // Bình luận: số bình luận theo ảnh, ảnh đang mở bảng bình luận; server chưa có bảng → ẩn hết
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [commentsOn, setCommentsOn] = useState(true);
  const [commentsFor, setCommentsFor] = useState<string | null>(null);

  const listRef = useRef<FlatList<Post>>(null);
  const gridRef = useRef<FlatList<Post>>(null);
  const pageIndex = useRef(0);
  const knownIds = useRef(new Set<string>());
  // id các dòng cảm xúc đang hiện (sự kiện gỡ cảm xúc chỉ mang id → bỏ qua id lạ)
  const knownReactionIds = useRef(new Set<string>());
  const postsRef = useRef<Post[]>([]);
  const burstId = useRef(0);
  const paging = useRef<Paging>({ cursor: null, hasMore: true, busy: false });
  // Bộ lọc người đăng mà danh sách đang tải theo (kết quả tải cho bộ lọc cũ thì bỏ)
  const activeAuthor = useRef<string | null>(null);
  // Ảnh đã báo cáo: không hiện lại khi tải lại (lưu trong máy)
  const hidden = useRef(new Set<string>());
  // Lần tải lại gần nhất của từng ảnh (kết quả cũ về sau không được đè kết quả mới)
  const refetchSeq = useRef(new Map<string, number>());
  const seekDone = useRef<Seek | null>(null);

  // Bấm lại tab Bảng tin → lên ảnh mới nhất (cả khi đang xem dạng lưới)
  useScrollToTop(listRef);
  useScrollToTop(gridRef);

  const authorId = author?.id ?? null;

  useEffect(() => {
    knownIds.current = new Set(posts.map((p) => p.id));
    knownReactionIds.current = new Set(posts.flatMap((p) => p.reactions.map((r) => r.id).filter((id): id is string => !!id)));
    postsRef.current = posts;
  }, [posts]);

  // Nhận ?post=<id> → cuộn tới ảnh đó (tải riêng nếu chưa có), rồi xoá tham số khỏi đường dẫn.
  // Đang lọc 1 bạn / xem lưới → về lại Mọi người, xem từng ảnh để thấy đúng ảnh đó.
  const [seenLink, setSeenLink] = useState<string | undefined>(undefined);
  if (linkedId !== seenLink) {
    setSeenLink(linkedId);
    if (linkedId) {
      setSeek({ id: linkedId, fetch: true });
      if (author) setAuthor(null);
      if (view !== 'list') setView('list');
      if (linkComments && commentsOn) setCommentsFor(linkedId);
    }
  }
  useEffect(() => {
    if (linkedId) router.setParams({ post: undefined, comments: undefined });
  }, [linkedId]);

  // Đổi bộ lọc người đăng → danh sách bắt đầu lại từ trang đầu
  const [postsFor, setPostsFor] = useState<string | null>(null);
  if (postsFor !== authorId) {
    setPostsFor(authorId);
    setPosts([]);
    setLoading(true);
    setLoadFailed(false);
    setNewCount(0);
    setCurrentId(null);
  }

  /** Mỗi trang vừa tải: số bình luận + điểm sao các quán, mỗi thứ 1 lần gọi cho cả trang */
  const enrichPage = useCallback((page: Post[]) => {
    if (page.length === 0) return;
    const placeIds = [...new Set(page.map((p) => p.place?.id).filter((id): id is string => !!id))];
    if (placeIds.length > 0) loadPlaceStats(placeIds).catch(() => {});
    fetchCommentCounts(page.map((p) => p.id))
      .then((counts) => {
        if (!counts) {
          setCommentsOn(false);
          return;
        }
        setCommentCounts((prev) => {
          const next = { ...prev };
          for (const p of page) next[p.id] = counts[p.id] ?? 0;
          return next;
        });
      })
      .catch((e) => console.warn('Không tải được số bình luận:', e?.message ?? e));
  }, []);

  useEffect(() => {
    if (!seek?.fetch || knownIds.current.has(seek.id)) return;
    let cancelled = false;
    const target = seek;
    fetchPostById(target.id)
      .then((p) => {
        if (cancelled) return;
        if (p) {
          setPosts((prev) => mergePosts(prev, [p]));
          enrichPage([p]);
        } else {
          setSeek((s) => (s === target ? null : s));
          setCommentsFor((c) => (c === target.id ? null : c));
          setToast('Không tìm thấy ảnh');
        }
      })
      .catch(() => {
        if (!cancelled) setSeek((s) => (s === target ? null : s));
      });
    return () => {
      cancelled = true;
    };
  }, [seek, enrichPage]);

  useEffect(() => {
    if (!seek || seekDone.current === seek || loading || pageHeight === 0) return;
    const idx = posts.findIndex((p) => p.id === seek.id);
    const list = listRef.current;
    if (idx === -1 || !list) return;
    seekDone.current = seek;
    pageIndex.current = idx;
    list.scrollToIndex({ index: idx, animated: false });
    // Danh sách vừa hiện lần đầu: cuộn lại sau 1 khung hình, khi nội dung đã được đo
    // (kiểm tra lại vị trí: danh sách có thể vừa đổi, cuộn ra ngoài danh sách sẽ làm app lỗi)
    requestAnimationFrame(() => {
      const again = postsRef.current.findIndex((p) => p.id === seek.id);
      if (again !== -1) listRef.current?.scrollToIndex({ index: again, animated: false });
    });
  }, [seek, posts, loading, pageHeight, view]);

  // Bảng tin trống: chưa có bạn nào → việc cần làm trước là thêm bạn, không phải chụp ảnh
  const [hasFriends, setHasFriends] = useState<boolean | null>(null);
  const feedEmpty = !loading && !loadFailed && posts.length === 0;
  useEffect(() => {
    if (!feedEmpty || !focused) return;
    let cancelled = false;
    fetchFriends()
      .then((list) => !cancelled && setHasFriends(list.length > 0))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [feedEmpty, focused]);

  /** Trang đầu vừa tải: thay khoảng thời gian nó phủ (bỏ ảnh đã xoá / không còn được xem), giữ ảnh cũ hơn */
  const applyPage = useCallback(
    (page: Post[]) => {
      trackFirstPage(paging.current, page);
      const hiddenNow = hidden.current;
      setPosts((prev) => applyFirstPage(prev, page).filter((p) => !hiddenNow.has(p.id)));
      setLoadFailed(false);
      enrichPage(page);
    },
    [enrichPage]
  );

  useEffect(() => {
    let cancelled = false;
    // Bộ lọc mới → bắt đầu lại con trỏ tải thêm (lượt tải thêm cũ đang chạy tự bỏ kết quả)
    activeAuthor.current = authorId;
    paging.current = { cursor: null, hasMore: true, busy: false };
    const load = () =>
      fetchPosts(null, { authorId })
        .then((page) => !cancelled && applyPage(page))
        .catch((e) => {
          if (cancelled) return;
          console.warn('Không tải được Bảng tin:', e?.message ?? e);
          setLoadFailed(true);
        });
    load().finally(() => !cancelled && setLoading(false));

    loadHiddenPostIds().then((ids) => {
      if (cancelled || ids.length === 0) return;
      ids.forEach((id) => hidden.current.add(id));
      const hiddenNow = hidden.current;
      setPosts((prev) => prev.filter((p) => !hiddenNow.has(p.id)));
    });

    // Ảnh mới của bạn bè hiện ngay lập tức (đang lọc 1 bạn → chỉ ảnh của bạn đó)
    const unsubPosts = subscribeToNewPosts((post) => {
      if (cancelled || knownIds.current.has(post.id)) return;
      refreshWidget(); // bạn bè vừa đăng → widget cập nhật ngay
      if (authorId && post.author?.id !== authorId) return;
      knownIds.current.add(post.id);
      if (pageIndex.current > 0) setNewCount((n) => n + 1);
      setPosts((prev) => mergePosts(prev, [post]));
      setLoadFailed(false);
      enrichPage([post]);
    });

    // Tải lại 1 ảnh (lấy cảm xúc kèm tên người thả); chỉ áp kết quả của lần gọi mới nhất
    const refetch = (postId: string) => {
      const seq = (refetchSeq.current.get(postId) ?? 0) + 1;
      refetchSeq.current.set(postId, seq);
      fetchPostById(postId)
        .then((p) => {
          if (!p || cancelled || refetchSeq.current.get(postId) !== seq) return;
          setPosts((prev) => prev.map((x) => (x.id === p.id ? p : x)));
        })
        .catch(() => {});
    };

    // Có người thả / gỡ cảm xúc → cập nhật ảnh đó
    const unsubReactions = subscribeToReactions(
      (change) => {
        if (cancelled) return;
        if (change.type === 'added') {
          // Cảm xúc của chính mình đã hiện sẵn trên màn hình (cập nhật ngay lúc bấm)
          if (change.userId === meId || !knownIds.current.has(change.postId)) return;
          refetch(change.postId);
          return;
        }
        const id = change.reactionId;
        setPosts((prev) => {
          let changed = false;
          const next = prev.map((p) => {
            if (!p.reactions.some((r) => r.id === id)) return p;
            changed = true;
            return { ...p, reactions: p.reactions.filter((r) => r.id !== id) };
          });
          return changed ? next : prev;
        });
      },
      // Sự kiện gỡ đến cho cả ảnh mình không xem → chỉ nhận id mình đang giữ
      { isKnown: (id) => knownReactionIds.current.has(id) }
    );

    // (Bảng places không còn phát realtime → tên quán vừa sửa hiện khi tải lại Bảng tin)

    // Bạn bè xoá ảnh → gỡ khỏi bảng tin ngay
    const unsubDeleted = subscribeToDeletedPosts((postId) => {
      if (!cancelled) setPosts((prev) => prev.filter((p) => p.id !== postId));
    });

    // Quay lại app từ nền → tải lại (phòng khi realtime bị ngắt lúc app ngủ)
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') load();
    });

    return () => {
      cancelled = true;
      unsubPosts();
      unsubReactions();
      unsubDeleted();
      appState.remove();
    };
  }, [applyPage, enrichPage, meId, authorId]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 1800);
    return () => clearTimeout(t);
  }, [toast]);

  const currentPost = posts.find((p) => p.id === currentId) ?? posts[0];
  const currentIndex = currentPost ? posts.indexOf(currentPost) : -1;

  // FlatList không cho đổi hàm này giữa chừng → giữ cố định (chỉ dùng setter + ref)
  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const v = viewableItems[0];
    if (!v || v.index == null) return;
    pageIndex.current = v.index;
    setCurrentId((v.item as Post).id);
    if (v.index === 0) setNewCount(0);
  }, []);

  const scrollToTop = () => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    setNewCount(0);
  };

  /** Tải lại trang đầu theo bộ lọc đang xem; đổi bộ lọc giữa chừng → bỏ kết quả */
  const reloadFirstPage = async () => {
    const forAuthor = activeAuthor.current;
    const page = await fetchPosts(null, { authorId: forAuthor });
    if (activeAuthor.current === forAuthor) applyPage(page);
  };

  const retry = async () => {
    setLoading(true);
    try {
      await reloadFirstPage();
    } catch (e: any) {
      console.warn('Không tải được Bảng tin:', e?.message ?? e);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  // Kéo xuống để tải lại (giữ nguyên ảnh cũ hơn đã tải thêm)
  const refresh = async () => {
    setRefreshing(true);
    try {
      await reloadFirstPage();
    } catch (e: any) {
      console.warn('Không tải được Bảng tin:', e?.message ?? e);
      setToast('Không tải được');
    } finally {
      setRefreshing(false);
    }
  };

  // Cuộn gần hết → tải trang ảnh cũ hơn
  const loadMore = async () => {
    const pg = paging.current;
    if (pg.busy || !pg.hasMore || !pg.cursor) return;
    pg.busy = true;
    setLoadingMore(true);
    try {
      const page = await fetchPosts(pg.cursor, { authorId: activeAuthor.current });
      // Đã đổi bộ lọc trong lúc tải → trang này không còn đúng
      if (paging.current !== pg) return;
      if (page.length < FEED_PAGE_SIZE) pg.hasMore = false;
      if (page.length > 0) pg.cursor = page[page.length - 1].created_at;
      const hiddenNow = hidden.current;
      setPosts((prev) => mergePosts(prev, page.filter((p) => !hiddenNow.has(p.id))));
      enrichPage(page);
    } catch (e: any) {
      console.warn('Không tải thêm được Bảng tin:', e?.message ?? e);
    } finally {
      pg.busy = false;
      setLoadingMore(false);
    }
  };

  const react = async (post: Post, emoji: string, opts?: { burst?: boolean }) => {
    if (!meId) return;
    const isMine = (r: Reaction) => r.user_id === meId && r.emoji === emoji;
    const before = post.reactions.filter(isMine);
    const already = before.length > 0;
    if (!already && opts?.burst !== false) setBursts((b) => [...b, { id: ++burstId.current, emoji }]);

    // Chỉ đổi đúng cảm xúc này của mình (không đè cảm xúc realtime của người khác vừa về)
    const setMine = (on: boolean) =>
      setPosts((prev) =>
        prev.map((p) => {
          if (p.id !== post.id) return p;
          const rest = p.reactions.filter((r) => !isMine(r));
          if (!on) return { ...p, reactions: rest };
          return { ...p, reactions: [...rest, ...(before.length ? before : [{ emoji, user_id: meId, user: null }])] };
        })
      );

    // Cập nhật ngay trên màn hình, gửi lên server sau; lỗi thì trả lại như cũ
    setMine(!already);
    try {
      const id = await toggleReaction(post.id, emoji, already);
      // Gắn id thật cho cảm xúc vừa thả → bị gỡ ở máy khác (realtime chỉ báo id) cũng nhận ra
      if (id) {
        setPosts((prev) =>
          prev.map((p) =>
            p.id !== post.id ? p : { ...p, reactions: p.reactions.map((r) => (isMine(r) && !r.id ? { ...r, id } : r)) }
          )
        );
      }
    } catch (e: any) {
      setMine(already);
      console.warn('Không thả cảm xúc được:', e?.message ?? e);
      appAlert('Không thả cảm xúc được');
    }
  };

  /** Chạm đúp vào ảnh của bạn bè → thả ❤️ (đã thả rồi thì giữ nguyên, chỉ hiện hiệu ứng) */
  const likeFromDoubleTap = (post: Post) => {
    if (!meId || post.author?.id === meId) return;
    if (post.reactions.some((r) => r.user_id === meId && r.emoji === HEART)) return;
    react(post, HEART, { burst: false });
  };

  const reply = async (post: Post, text: string) => {
    if (!post.author) return false;
    try {
      await replyToPost(post.author.id, post.id, text);
      setToast(`Đã gửi cho ${post.author.display_name} ✓`);
      return true;
    } catch (e: any) {
      console.warn('Không gửi được tin nhắn:', e?.message ?? e);
      appAlert('Không gửi được tin nhắn');
      return false;
    }
  };

  /** Bỏ ảnh khỏi Bảng tin (vừa xoá / báo cáo / chặn người đăng) và chuyển sang ảnh kế bên */
  const hidePosts = (shouldHide: (p: Post) => boolean, from: Post) => {
    const list = postsRef.current;
    const idx = list.findIndex((p) => p.id === from.id);
    const next =
      list.slice(idx + 1).find((p) => !shouldHide(p)) ??
      list
        .slice(0, Math.max(0, idx))
        .reverse()
        .find((p) => !shouldHide(p)) ??
      null;
    setPosts((prev) => prev.filter((p) => !shouldHide(p)));
    if (next) setSeek({ id: next.id });
  };

  const deleteFailed = (e: any) => {
    console.warn('Không xoá được ảnh:', e?.message ?? e);
    appAlert('Không xoá được');
  };

  // Giống Hồ sơ: hỏi server xem có đánh giá nào bị xoá theo không, xác nhận rồi xoá
  const removePost = async (post: Post) => {
    let plan: PostDeletePlan;
    try {
      plan = await planPostDelete(post);
    } catch (e) {
      deleteFailed(e);
      return;
    }
    appAlert(plan.title, plan.message, [
      { text: 'Thôi', style: 'cancel' },
      {
        text: plan.confirmText,
        style: 'destructive',
        onPress: async () => {
          try {
            const { failedReviews } = await deletePostWithReviews(post, plan);
            hidePosts((p) => p.id === post.id, post);
            if (failedReviews > 0) appAlert('Không xoá được đánh giá');
            else setToast('Đã xoá ảnh');
          } catch (e) {
            deleteFailed(e);
          }
        },
      },
    ]);
  };

  const reportPost = (post: Post) =>
    askReport({ postId: post.id, userId: post.author?.id }, 'ảnh này', () => {
      hidden.current.add(post.id);
      hidePostForMe(post.id);
      hidePosts((p) => p.id === post.id, post);
    });

  const blockAuthor = (post: Post) => {
    const author = post.author;
    if (!author) return;
    appAlert(
      `Chặn ${author.display_name}?`,
      'Hai bạn sẽ huỷ kết bạn, không tìm thấy nhau, không nhắn tin và không thêm nhau vào nhóm được.',
      [
        { text: 'Thôi', style: 'cancel' },
        {
          text: 'Chặn',
          style: 'destructive',
          onPress: async () => {
            try {
              await blockUser(author.id);
              hidePosts((p) => p.author?.id === author.id, post);
              // Đang lọc đúng người vừa chặn → về Mọi người
              if (authorId === author.id) setAuthor(null);
              setToast(`Đã chặn ${author.display_name}`);
            } catch (e: any) {
              console.warn('Không chặn được:', e?.message ?? e);
              appAlert('Không chặn được');
            }
          },
        },
      ]
    );
  };

  const showActivity = (post: Post) => {
    if (post.reactions.length === 0) return;
    setActivityId(post.id);
  };
  const closeActivity = useCallback(() => setActivityId(null), []);
  const activityPost = activityId ? (posts.find((p) => p.id === activityId) ?? null) : null;

  const closeComments = useCallback(() => setCommentsFor(null), []);
  const hideComments = useCallback(() => setCommentsOn(false), []);
  const onCommentCount = useCallback(
    (postId: string, n: number) => setCommentCounts((c) => (c[postId] === n ? c : { ...c, [postId]: n })),
    []
  );
  const commentsPostOwner = commentsFor ? (posts.find((p) => p.id === commentsFor)?.author?.id ?? null) : null;

  const toggleView = () => {
    if (view === 'grid') {
      // Về xem từng ảnh ở đúng ảnh đang xem trước đó
      setView('list');
      if (currentPost) setSeek({ id: currentPost.id });
    } else {
      Keyboard.dismiss();
      setView('grid');
    }
  };

  const openFromGrid = (postId: string) => {
    setView('list');
    setSeek({ id: postId });
  };

  const renderBody = () => {
    if (loading) return <ActivityIndicator color={colors.text} style={styles.flex} />;
    if (posts.length === 0) {
      const action = loadFailed
        ? { label: 'Thử lại', icon: 'refresh' as const, onPress: retry }
        : author
          ? { label: 'Mọi người', icon: 'people' as const, onPress: () => setAuthor(null) }
          : hasFriends === false
            ? { label: 'Thêm bạn', icon: 'person-add' as const, onPress: () => router.push('/friends') }
            : { label: 'Check-in món đầu tiên', icon: 'camera' as const, onPress: () => router.push('/camera') };
      return (
        <EmptyState
          icon={loadFailed ? 'cloud-offline-outline' : 'camera-outline'}
          tone={loadFailed ? 'danger' : 'leaf'}
          title={loadFailed ? 'Không tải được' : 'Chưa có ảnh nào'}
          action={action}
        />
      );
    }
    if (pageHeight === 0) return null;

    if (view === 'grid') {
      return (
        <FeedGrid
          ref={gridRef}
          posts={posts}
          meId={meId}
          showAuthors={!author}
          onOpen={openFromGrid}
          onEndReached={loadMore}
          loadingMore={loadingMore}
          refreshing={refreshing}
          onRefresh={refresh}
          topInset={FILTER_SPACE}
        />
      );
    }

    return (
      <FlatList
        ref={listRef}
        data={posts}
        keyExtractor={(p) => p.id}
        pagingEnabled
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} onRefresh={refresh} />}
        // Có ảnh mới chèn lên đầu: giữ nguyên ảnh đang xem (trừ khi đang ở ảnh đầu tiên)
        maintainVisibleContentPosition={{
          minIndexForVisible: 0,
          autoscrollToTopThreshold: pageHeight / 2,
        }}
        viewabilityConfig={VIEWABILITY}
        onViewableItemsChanged={onViewable}
        onEndReached={loadMore}
        onEndReachedThreshold={2}
        // Mỗi trang là 1 ảnh to toàn màn hình → chỉ giữ ảnh đang xem và 2 ảnh kề bên
        windowSize={3}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        showsVerticalScrollIndicator={false}
        getItemLayout={(_, index) => ({ length: pageHeight, offset: pageHeight * index, index })}
        renderItem={({ item, index }) => (
          <PostPage
            post={item}
            size={size}
            height={pageHeight}
            meId={meId}
            comments={commentsOn ? (commentCounts[item.id] ?? 0) : undefined}
            onPressReactions={() => showActivity(item)}
            onPressComments={() => setCommentsFor(item.id)}
            onDoubleTap={() => likeFromDoubleTap(item)}
            onDelete={() => removePost(item)}
            onShare={canShareCard ? () => setSharePost(item) : undefined}
            onReport={() => reportPost(item)}
            onBlock={() => blockAuthor(item)}
            active={focused && item.id === currentPost?.id}
            // Giữ video đang xem + 2 ảnh kề bên đã nạp (rời tab thì chỉ dừng phát, không tải lại)
            preload={Math.abs(index - currentIndex) <= 1}
          />
        )}
      />
    );
  };

  const showFooter = view === 'list';

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <TabHeader
        title="Bảng tin"
        actions={
          <>
            <IconButton
              icon={view === 'grid' ? 'albums-outline' : 'grid-outline'}
              label={view === 'grid' ? 'Xem từng ảnh' : 'Xem dạng lưới'}
              onPress={toggleView}
            />
            <NotificationBell />
            <IconButton icon="person-add-outline" label="Thêm bạn" onPress={() => router.push('/friends')} />
          </>
        }
      />

      <View style={styles.flex} onLayout={(e) => setPageHeight(e.nativeEvent.layout.height)}>
        {renderBody()}

        {/* Lọc theo người đăng: nổi phía trên ảnh */}
        <View style={styles.filterBar} pointerEvents="box-none">
          <Chip
            label={author ? author.display_name : 'Mọi người'}
            icon={author ? undefined : 'people'}
            leading={
              author ? (
                <Avatar name={author.display_name} seed={author.username} uri={author.avatar_url} size={22} />
              ) : undefined
            }
            caret
            shrink
            selected={!!author}
            onPress={() => setPickerOpen(true)}
            accessibilityLabel={author ? `Đang xem ảnh của ${author.display_name}` : 'Đang xem ảnh của mọi người'}
            style={styles.filterChip}
          />
        </View>

        {loadingMore && view === 'list' && <ActivityIndicator color={colors.textMuted} style={styles.moreSpinner} />}

        {newCount > 0 && view === 'list' && (
          <Pressable
            style={styles.newPill}
            onPress={scrollToTop}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`${newCount} ảnh mới`}
          >
            <Ionicons name="arrow-up" size={14} color={colors.onAccent} />
            <Text style={styles.newPillText}>{newCount} ảnh mới</Text>
          </Pressable>
        )}

        {/* Hiệu ứng emoji bay lên khi thả cảm xúc */}
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          {bursts.map((b) => (
            <EmojiBurst
              key={b.id}
              emoji={b.emoji}
              onDone={() => setBursts((list) => list.filter((x) => x.id !== b.id))}
            />
          ))}
        </View>

        {toast && (
          <View style={styles.toast} pointerEvents="none">
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        )}
      </View>

      {/* Chừa chỗ cho thanh dưới (thanh dưới nổi lên khi mở bàn phím, danh sách ảnh giữ nguyên) */}
      {showFooter && <View style={{ height: footerHeight }} />}

      {showFooter && (
        <KeyboardAvoidingView behavior="padding" style={styles.footerWrap} pointerEvents="box-none">
          <View
            style={styles.footer}
            onLayout={(e) => {
              if (!keyboard.visible) setFooterHeight(e.nativeEvent.layout.height);
            }}
          >
            {currentPost && !loading ? (
              <ActionBar
                key={currentPost.id}
                post={currentPost}
                meId={meId}
                keyboardOpen={keyboard.visible}
                onReact={(emoji) => react(currentPost, emoji)}
                onReply={(text) => reply(currentPost, text)}
                onShowActivity={() => showActivity(currentPost)}
                onDelete={() => removePost(currentPost)}
                onShare={canShareCard ? () => setSharePost(currentPost) : undefined}
              />
            ) : (
              <View style={styles.actionPlaceholder} />
            )}
          </View>
        </KeyboardAvoidingView>
      )}

      <ShareCardSheet post={sharePost} onClose={() => setSharePost(null)} />
      <ReactionsSheet
        // Ảnh vừa bị gỡ khỏi Bảng tin → [] để bảng tự đóng
        reactions={activityPost ? activityPost.reactions : activityId ? [] : null}
        meId={meId}
        onClose={closeActivity}
      />
      <CommentsSheet
        postId={commentsOn ? commentsFor : null}
        postOwnerId={commentsPostOwner}
        onClose={closeComments}
        onCountChange={onCommentCount}
        onUnavailable={hideComments}
      />
      <FeedFriendSheet
        visible={pickerOpen}
        selectedId={authorId}
        onSelect={setAuthor}
        onClose={() => setPickerOpen(false)}
      />
    </View>
  );
}

function PostPage({
  post,
  size,
  height,
  meId,
  comments,
  onPressReactions,
  onPressComments,
  onDoubleTap,
  onDelete,
  onShare,
  onReport,
  onBlock,
  active,
  preload,
}: {
  post: Post;
  /** Đang hiện trên màn hình → video tự phát */
  active: boolean;
  /** Ảnh liền trước / liền sau ảnh đang xem → nạp sẵn video */
  preload: boolean;
  size: number;
  height: number;
  meId: string | undefined;
  /** Số bình luận; undefined = server chưa có bình luận (ẩn nút) */
  comments: number | undefined;
  onPressReactions: () => void;
  onPressComments: () => void;
  /** Chạm đúp vào ảnh của bạn bè */
  onDoubleTap: () => void;
  onDelete: () => void;
  /** Chia sẻ thẻ ảnh ra app khác (không có trên web) */
  onShare?: () => void;
  onReport: () => void;
  onBlock: () => void;
}) {
  const isMine = post.author?.id === meId;
  const summary = summarizeReactions(post.reactions, meId);
  const photoLabel = [isMine ? 'Ảnh của bạn' : `Ảnh của ${post.author?.display_name ?? 'bạn bè'}`, post.place?.name, post.dish]
    .filter(Boolean)
    .join(' · ');
  // Mỗi lần chạm đúp → 1 tim mới bật lên giữa ảnh
  const [heartPop, setHeartPop] = useState(0);
  const lastTap = useRef(0);

  const doubleTap = () => {
    setHeartPop((n) => n + 1);
    onDoubleTap();
  };

  // Ảnh không phóng to / kéo được trên Bảng tin: chạm 1 lần giữ như cũ (đóng bàn phím), chạm đúp thả ❤️
  const onPhotoPress = () => {
    Keyboard.dismiss();
    if (isMine) return;
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      doubleTap();
    } else {
      lastTap.current = now;
    }
  };

  const onPhotoAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'like') doubleTap();
  };

  // Còn chỗ thì đẩy ảnh xuống dưới nút lọc nổi phía trên (máy nhỏ: đẩy ít hơn để ảnh + thông tin vẫn vừa trang)
  const contentHeight = size + 14 + 30 + (post.dish ? 38 : 0);
  const topSpace = Math.max(0, Math.min(FILTER_SPACE, height - contentHeight - 8));

  return (
    <Pressable
      style={[styles.page, { height, paddingTop: topSpace }]}
      onPress={Keyboard.dismiss}
      // Ảnh của mình: nhấn giữ để xoá
      onLongPress={isMine ? onDelete : undefined}
      delayLongPress={450}
      accessible={false}
    >
      <Pressable
        style={[styles.photo, { width: size, height: size }]}
        onPress={onPhotoPress}
        onLongPress={isMine ? onDelete : undefined}
        delayLongPress={450}
        accessible={false}
      >
        {post.video_url ? (
          <PostVideo
            uri={post.video_url}
            poster={post.image_url}
            active={active}
            preload={preload}
            onDoubleTap={isMine ? undefined : doubleTap}
          />
        ) : (
          // Ảnh không nhận chạm: vuốt trên ảnh vẫn cuộn bảng tin, nhấn giữ không bật menu lưu ảnh của Safari
          <View
            style={styles.photoImg}
            accessible
            accessibilityRole="image"
            accessibilityLabel={photoLabel}
            accessibilityActions={isMine ? undefined : [{ name: 'like', label: `Thả ${HEART}` }]}
            onAccessibilityAction={onPhotoAction}
          >
            <Image source={{ uri: post.image_url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
          </View>
        )}
        {post.caption ? (
          <View style={styles.captionPill} pointerEvents="none">
            <Text style={styles.captionText}>{post.caption}</Text>
          </View>
        ) : null}
        {heartPop > 0 && <HeartPop key={heartPop} />}
        {isMine && (
          <Pressable
            style={styles.photoMore}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Tuỳ chọn ảnh"
            onPress={() =>
              appAlert('Ảnh của bạn', undefined, [
                ...(onShare
                  ? [
                      {
                        text: 'Chia sẻ ảnh',
                        icon: SHARE_ICON,
                        // Đợi bảng chọn đóng hẳn rồi mới mở thẻ chia sẻ (2 Modal liền nhau dễ lỗi trên iOS)
                        onPress: () => setTimeout(onShare, 300),
                      } as const,
                    ]
                  : []),
                { text: 'Xoá ảnh này', icon: 'trash-outline', style: 'destructive', onPress: onDelete },
                { text: 'Đóng', style: 'cancel' },
              ])
            }
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={colors.onPhoto} />
          </Pressable>
        )}
        {!isMine && post.author && (
          <Pressable
            style={styles.photoMore}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Tuỳ chọn ảnh"
            onPress={() =>
              appAlert('Ảnh của bạn bè', undefined, [
                { text: 'Báo cáo ảnh này', icon: 'flag-outline', onPress: onReport },
                {
                  text: `Chặn ${post.author?.display_name ?? 'người này'}`,
                  icon: 'ban-outline',
                  style: 'destructive',
                  onPress: onBlock,
                },
                { text: 'Đóng', style: 'cancel' },
              ])
            }
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={colors.onPhoto} />
          </Pressable>
        )}
        {post.place && (
          <View style={styles.ratingOnPhoto} pointerEvents="none">
            <PlaceRatingChip placeId={post.place.id} />
          </View>
        )}
        {(summary.length > 0 || comments !== undefined) && (
          <View style={[styles.photoChips, { top: post.place ? 56 : 16 }]}>
            {summary.length > 0 && (
              <Pressable
                style={styles.photoChip}
                onPress={onPressReactions}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${post.reactions.length} cảm xúc`}
              >
                <Text style={styles.photoChipText}>
                  {summary
                    .slice(0, 3)
                    .map((s) => s.emoji)
                    .join('')}{' '}
                  {post.reactions.length}
                </Text>
              </Pressable>
            )}
            {comments !== undefined && (
              <Pressable
                style={styles.photoChip}
                onPress={onPressComments}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={comments > 0 ? `${comments} bình luận` : 'Bình luận'}
              >
                <Ionicons name="chatbubble" size={14} color={colors.onPhoto} />
                {comments > 0 && <Text style={styles.photoChipText}>{comments}</Text>}
              </Pressable>
            )}
          </View>
        )}
      </Pressable>

      <PostInfo post={post} isMine={isMine} />
    </Pressable>
  );
}

/** Tim to bật lên giữa ảnh khi chạm đúp, rồi mờ dần */
function HeartPop() {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(withTiming(1, { duration: 900, easing: Easing.linear }));
  }, [progress]);
  const animated = useAnimatedStyle(() => {
    const t = progress.get();
    return {
      opacity: interpolate(t, [0, 0.08, 0.7, 1], [0, 1, 1, 0], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(t, [0, 0.22, 0.38, 1], [0.2, 1.25, 1, 1.08], Extrapolation.CLAMP) }],
    };
  });
  return (
    <View style={styles.heartWrap} pointerEvents="none">
      <Reanimated.Text style={[styles.heart, animated]}>{HEART}</Reanimated.Text>
    </View>
  );
}

/** Thanh dưới: ảnh của bạn bè → trả lời + thả cảm xúc; ảnh của mình → xem hoạt động */
function ActionBar({
  post,
  meId,
  keyboardOpen,
  onReact,
  onReply,
  onShowActivity,
  onDelete,
  onShare,
}: {
  post: Post;
  meId: string | undefined;
  keyboardOpen: boolean;
  onReact: (emoji: string) => void;
  onReply: (text: string) => Promise<boolean>;
  onShowActivity: () => void;
  onDelete: () => void;
  onShare?: () => void;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  if (post.author?.id === meId) {
    const summary = summarizeReactions(post.reactions, meId);
    return (
      <View style={styles.mineRow}>
        <Pressable
          style={styles.activityPill}
          onPress={onShowActivity}
          disabled={summary.length === 0}
          accessibilityRole="button"
          accessibilityState={{ disabled: summary.length === 0 }}
        >
          <Ionicons name="sparkles" size={16} color={colors.accent} />
          <Text style={styles.activityText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
            {summary.length === 0
              ? 'Chưa có hoạt động nào'
              : summary.map((s) => `${s.emoji} ${s.count}`).join('   ')}
          </Text>
        </Pressable>
        {onShare && (
          <Pressable
            style={({ pressed }) => [styles.deleteBtn, pressed && styles.dim]}
            accessibilityRole="button"
            accessibilityLabel="Chia sẻ ảnh"
            onPress={onShare}
          >
            <Ionicons name={SHARE_ICON} size={20} color={colors.accentText} />
          </Pressable>
        )}
        <Pressable
          style={({ pressed }) => [styles.deleteBtn, pressed && styles.dim]}
          accessibilityRole="button"
          accessibilityLabel="Xoá ảnh này"
          onPress={onDelete}
        >
          <Ionicons name="trash-outline" size={20} color={colors.danger} />
        </Pressable>
      </View>
    );
  }

  const submit = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    const ok = await onReply(text);
    setSending(false);
    if (ok) {
      setText('');
      Keyboard.dismiss();
    }
  };

  const showEmojis = !keyboardOpen && !text;
  return (
    <View style={styles.replyPill}>
      <TextInput
        style={styles.replyInput}
        value={text}
        onChangeText={setText}
        placeholder={`Trả lời ${post.author?.display_name ?? ''}…`}
        placeholderTextColor={colors.textMuted}
        maxLength={1000}
        returnKeyType="send"
        onSubmitEditing={submit}
        submitBehavior="submit"
      />
      {showEmojis ? (
        QUICK_EMOJIS.map((emoji) => {
          const mine = post.reactions.some((r) => r.user_id === meId && r.emoji === emoji);
          return (
            <Pressable
              key={emoji}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={`Thả ${emoji}`}
              accessibilityState={{ selected: mine }}
              style={[styles.emojiBtn, mine && styles.emojiBtnActive]}
              onPress={() => onReact(emoji)}
            >
              <Text style={styles.emoji}>{emoji}</Text>
            </Pressable>
          );
        })
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Gửi tin nhắn"
          accessibilityState={{ disabled: !text.trim() || sending }}
          hitSlop={8}
          style={[styles.sendBtn, (!text.trim() || sending) && styles.dim]}
          onPress={submit}
          disabled={!text.trim() || sending}
        >
          {sending ? (
            <ActivityIndicator size="small" color={colors.onAccent} />
          ) : (
            <Ionicons name="arrow-up" size={18} color={colors.onAccent} />
          )}
        </Pressable>
      )}
    </View>
  );
}

/** Vài emoji bay lên rồi mờ dần */
function EmojiBurst({ emoji, onDone }: { emoji: string; onDone: () => void }) {
  const [particles] = useState(() =>
    Array.from({ length: 6 }, () => ({
      progress: new Animated.Value(0),
      x: (Math.random() - 0.5) * 220,
      rise: 180 + Math.random() * 160,
      delay: Math.random() * 180,
      size: 30 + Math.random() * 18,
    }))
  );

  useEffect(() => {
    Animated.parallel(
      particles.map((p) =>
        Animated.timing(p.progress, {
          toValue: 1,
          duration: 1100,
          delay: p.delay,
          useNativeDriver: true,
        })
      )
    ).start(() => onDone());
    // Chỉ chạy 1 lần khi xuất hiện
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {particles.map((p, i) => (
        <Animated.Text
          key={i}
          style={[
            styles.burst,
            {
              fontSize: p.size,
              opacity: p.progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] }),
              transform: [
                { translateX: p.x },
                { translateY: p.progress.interpolate({ inputRange: [0, 1], outputRange: [0, -p.rise] }) },
                { scale: p.progress.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.4, 1.2, 1] }) },
              ],
            },
          ]}
        >
          {emoji}
        </Animated.Text>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  ratingOnPhoto: { position: 'absolute', top: 16, right: 16 },
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  page: { alignItems: 'center', justifyContent: 'center', gap: 14 },
  photo: {
    borderRadius: radius.viewfinder,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  photoImg: { ...StyleSheet.absoluteFill, pointerEvents: 'none' },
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
  photoChips: { position: 'absolute', right: 16, flexDirection: 'row', gap: 8 },
  photoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 30,
    backgroundColor: colors.overlay,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  photoChipText: { color: colors.onPhoto, fontWeight: '800', fontSize: 14 },
  heartWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  heart: { fontSize: 96, lineHeight: 116, textShadowColor: 'rgba(0,0,0,0.25)', textShadowRadius: 12 },
  filterBar: { position: 'absolute', top: 6, left: 16, right: 16, alignItems: 'center' },
  filterChip: { maxWidth: '75%', ...shadowSm },
  newPill: {
    position: 'absolute',
    top: FILTER_SPACE,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.accent,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  newPillText: { color: colors.onAccent, fontWeight: '800', fontSize: 13 },
  moreSpinner: { position: 'absolute', bottom: 8, alignSelf: 'center' },
  burst: { position: 'absolute', alignSelf: 'center', bottom: '30%' },
  toast: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    backgroundColor: colors.surfaceHigh,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  toastText: { color: colors.text, fontWeight: '700' },
  footerWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  footer: { alignItems: 'center', paddingTop: 8, paddingBottom: 12, backgroundColor: colors.bg },
  replyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginHorizontal: 16,
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingLeft: 16,
    paddingRight: 6,
    height: ACTION_BAR_HEIGHT,
  },
  replyInput: { flex: 1, minWidth: 0, color: colors.text, fontSize: 15, height: '100%' },
  emojiBtn: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  emojiBtnActive: { backgroundColor: colors.surfaceHigh },
  emoji: { fontSize: 22 },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dim: { opacity: 0.5 },
  mineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'stretch',
    marginHorizontal: 16,
  },
  activityPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    height: ACTION_BAR_HEIGHT,
  },
  deleteBtn: {
    width: ACTION_BAR_HEIGHT,
    height: ACTION_BAR_HEIGHT,
    borderRadius: ACTION_BAR_HEIGHT / 2,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoMore: {
    position: 'absolute',
    top: 16,
    left: 16,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionPlaceholder: { height: ACTION_BAR_HEIGHT },
  activityText: { flexShrink: 1, color: colors.text, fontWeight: '700', fontSize: 14 },
});
