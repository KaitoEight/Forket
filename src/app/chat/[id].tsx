import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  View,
  type ListRenderItemInfo,
  type TextInputInstance,
} from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { GroupAvatar } from '@/components/GroupAvatar';
import { BillItemSheet } from '@/components/chat/BillItemSheet';
import { BillMessageCard } from '@/components/chat/BillMessageCard';
import { ChatPhotoEditor } from '@/components/chat/ChatPhotoEditor';
import { ChatWallpaper } from '@/components/chat/ChatWallpaper';
import { ForwardSheet } from '@/components/chat/ForwardSheet';
import { MessageActions, type MessageAction, type MessageMenu } from '@/components/chat/MessageActions';
import { PlaceMessageCard } from '@/components/chat/PlaceMessageCard';
import { PlacePickerSheet } from '@/components/chat/PlacePickerSheet';
import { MESSAGE_REACTIONS, MessageReactionsSheet, ReactionPill } from '@/components/chat/ReactionBar';
import { SaveImageButton } from '@/components/chat/SaveImageButton';
import { SwipeToReply } from '@/components/chat/SwipeToReply';
import { TypingIndicator, useTypingIndicator } from '@/components/chat/TypingIndicator';
import { WheelCreateDialog } from '@/components/chat/WheelCreateDialog';
import { WheelMessageCard } from '@/components/chat/WheelMessageCard';
import { WheelSheet } from '@/components/chat/WheelSheet';
import { IconButton } from '@/components/IconButton';
import { FILTERS_SUPPORTED } from '@/components/FilterPreview';
import { PhotoViewer } from '@/components/PhotoViewer';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, statusBarStyle } from '@/constants/theme';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { useAuth } from '@/lib/auth';
import { clearChatBackground, DEFAULT_QUICK_EMOJI, firstEmoji, setChatBackground, setQuickEmoji, useChatBackground, useQuickEmoji } from '@/lib/chatPrefs';
import { saveImageToDevice } from '@/lib/saveImage';
import { friendlyError, normalizeName } from '@/services/placeService';
import {
  FeatureMissingError,
  MESSAGE_PAGE,
  UNSENT_TEXT,
  addBillItem,
  canForward,
  canSendTo,
  castVote,
  chatErrorTitle,
  chatImageAspect,
  deleteBillItem,
  fetchBillItems,
  fetchConversationInfo,
  fetchMessageById,
  fetchMessageReactions,
  fetchMessageStates,
  fetchMessages,
  fetchVotes,
  hasChatFeature,
  markConversationRead,
  messagePreview,
  sendImageMessage,
  renameBill,
  sendBillMessage,
  setBillItemPaid,
  setMessageReaction,
  sendMessage,
  sendPlaceMessage,
  subscribeToBillItems,
  subscribeToMessageReactions,
  subscribeToMessageUpdates,
  subscribeToMessages,
  subscribeToReadReceipts,
  subscribeToVotes,
  unsendMessage,
  updateBillItem,
  type BillItem,
  type BillItemInput,
  type ConversationInfo,
  type Message,
  type MessageReaction,
  type ReplyPreview,
  type Vote,
} from '@/services/chatService';
import { appAlert } from '@/lib/appAlert';
import { goBack } from '@/lib/navigation';
import { askOpenSettings } from '@/lib/permissions';
import { cancelInviteReminder, scheduleInviteReminder } from '@/lib/push';
import { askReport } from '@/lib/report';
import {
  WHEEL_MODES,
  createWheel,
  fetchWheels,
  subscribeToWheels,
  type WheelEntry,
  type WheelGame,
  type WheelMode,
} from '@/services/wheelService';
import { markMustTryAdded } from '@/services/mustTryService';
import { loadPlaceStats } from '@/services/placeStats';

// Tin nhắn chỉ có vài emoji → hiện cỡ to, không có bong bóng
let EMOJI_ONLY: RegExp | null = null;
try {
  EMOJI_ONLY = new RegExp('^(?:\\p{Extended_Pictographic}|\\p{Emoji_Modifier}|\\u200d|\\ufe0f|\\s)+$', 'u');
} catch {
  EMOJI_ONLY = null; // engine không hỗ trợ \p{…} → hiện như tin thường
}
function isBigEmoji(text: string | null | undefined) {
  if (!text || !EMOJI_ONLY) return false;
  const t = text.trim();
  return t.length > 0 && t.length <= 12 && EMOJI_ONLY.test(t);
}

/** Giờ:phút tự định dạng (Intl trên Android hay trả về dạng lạ như "2 giờ 44") */
function clock(iso: string) {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Nội dung gọn của 1 tin để hiện trong khung trả lời (cùng cách gọi với danh sách chat) */
function previewText(m: Pick<Message, 'kind' | 'body' | 'image_url' | 'deleted_at'> | ReplyPreview) {
  return messagePreview(m);
}

const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/** Nhãn ngày cho dòng phân cách: Hôm nay / Hôm qua / Thứ Hai, 23/11 */
function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86400000);
  if (d.toDateString() === today.toDateString()) return 'Hôm nay';
  if (d.toDateString() === yesterday.toDateString()) return 'Hôm qua';
  const date = d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
  return `${WEEKDAYS[d.getDay()]}, ${date}`;
}

/** 2 tin cùng người gửi, cách nhau dưới 5 phút → gộp thành 1 cụm (bớt giờ, sát nhau hơn) */
const GROUP_GAP_MS = 5 * 60 * 1000;
function sameGroup(a: Message | undefined, b: Message | undefined) {
  if (!a || !b || a.sender_id !== b.sender_id) return false;
  return Math.abs(new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) < GROUP_GAP_MS;
}

/** Tin chữ / ảnh có bong bóng: nối góc với tin liền kề trong cụm (thẻ quán, bảng tiền, emoji to thì không) */
function hasBubble(m: Message | undefined) {
  if (!m) return false;
  // Tin đã thu hồi luôn là 1 bong bóng chữ
  if (m.deleted_at) return true;
  if (m.kind !== 'text' && m.kind !== 'image') return false;
  return !!m.image_url || !isBigEmoji(m.body);
}

/** Chỉ thu hồi được tin của mình trong vòng 24 giờ (server kiểm tra lại) */
const UNSEND_WINDOW_MS = 24 * 60 * 60 * 1000;

const sameDay = (a: Message, b: Message) =>
  new Date(a.created_at).toDateString() === new Date(b.created_at).toDateString();

/** Tin mới (vừa gửi / vừa nhận) hiện dần lên; tin tải sẵn lúc mở thì không */
const FRESH_MS = 1500;
function markFresh(setFresh: Dispatch<SetStateAction<ReadonlySet<string>>>, id: string) {
  setFresh((prev) => new Set(prev).add(id));
  setTimeout(() => {
    setFresh((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, FRESH_MS);
}

/** Tin của chính mình đến qua realtime: chờ chừng này rồi mới coi là gửi từ máy khác (máy này tự thêm khi gửi xong) */
const OWN_ECHO_MS = 1500;
/** Máy này còn tin đang gửi dở (có thể chính là tin đó) → chờ thêm tối đa chừng này lượt rồi vẫn hiện */
const OWN_ECHO_TRIES = 5;

// Tin đã thu hồi: huỷ lời nhắc giờ hẹn (nếu là lời rủ) 1 lần mỗi tin. Thu hồi xong server đổi tin thành chữ
// nên không còn biết tin đó có phải lời rủ không → huỷ cho mọi tin đã thu hồi (không đặt thì không có gì để huỷ)
const remindersCleared = new Set<string>();
function clearUnsentReminder(id: string) {
  if (remindersCleared.has(id)) return;
  remindersCleared.add(id);
  void cancelInviteReminder(id);
}
function clearUnsentReminders(list: Message[]) {
  for (const m of list) if (m.deleted_at) clearUnsentReminder(m.id);
}

type LoadState = 'loading' | 'ok' | 'error';
type WheelData = { games: WheelGame[]; entries: WheelEntry[] };

// Mảng rỗng dùng chung: dòng không có vote / bảng tiền / ô vòng quay nhận đúng 1 giá trị → memo không vẽ lại
const NO_VOTES: Vote[] = [];
const NO_BILLS: BillItem[] = [];
const NO_ENTRIES: WheelEntry[] = [];
const NO_REACTIONS: MessageReaction[] = [];

/** Cảm xúc theo tin. Đổi 1 tin chỉ thay mảng của tin đó → các dòng khác (memo) không vẽ lại */
type ReactionMap = ReadonlyMap<string, MessageReaction[]>;
const EMPTY_REACTIONS: ReactionMap = new Map();

/** Đặt (emoji) / gỡ (null) cảm xúc của 1 người trên 1 tin */
function withReaction(map: ReactionMap, messageId: string, userId: string, emoji: string | null): ReactionMap {
  const cur = map.get(messageId) ?? NO_REACTIONS;
  const existing = cur.find((r) => r.user_id === userId);
  if ((existing?.emoji ?? null) === emoji) return map;
  const list = existing
    ? emoji
      ? cur.map((r) => (r.user_id === userId ? { ...r, emoji } : r))
      : cur.filter((r) => r.user_id !== userId)
    : [...cur, { message_id: messageId, user_id: userId, emoji: emoji! }];
  const next = new Map(map);
  if (list.length > 0) next.set(messageId, list);
  else next.delete(messageId);
  return next;
}

function sameReactions(a: MessageReaction[], b: MessageReaction[]) {
  return a.length === b.length && a.every((r) => b.some((x) => x.user_id === r.user_id && x.emoji === r.emoji));
}

/** Điểm sao của các thẻ quán trong `list`: 1 truy vấn cho cả trang, thẻ quán dùng lại cache / lượt đang tải */
function warmPlaceStats(list: Message[]) {
  const ids = list
    .filter((m) => (m.kind === 'place' || m.kind === 'invite') && !m.deleted_at && m.place_id)
    .map((m) => m.place_id as string);
  if (ids.length > 0) loadPlaceStats(ids).catch(() => {});
}

function groupBy<T>(list: T[], key: (x: T) => string) {
  const map = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    const arr = map.get(k);
    if (arr) arr.push(x);
    else map.set(k, [x]);
  }
  return map;
}

/** Gộp tin vừa tải với danh sách đang có: bỏ trùng, mới nhất trước, tin đang gửi dở luôn ở đầu */
function mergeMessages(prev: Message[], incoming: Message[]) {
  const byId = new Map<string, Message>();
  for (const m of prev) if (!m.pending) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  const sorted = [...byId.values()].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return [...prev.filter((m) => m.pending), ...sorted];
}

const keyOf = (m: Message) => m.id;
const dismissKeyboard = () => Keyboard.dismiss();

async function saveImage(url: string) {
  try {
    const result = await saveImageToDevice(url);
    if (result === 'saved') appAlert('Đã lưu ảnh');
    else if (result === 'denied') askOpenSettings('Cần quyền lưu ảnh');
  } catch (e: any) {
    appAlert('Không lưu được ảnh', friendlyError(e));
  }
}

/** Khung ảnh trong bong bóng: rộng 220, cao theo tỉ lệ ảnh (giới hạn 140–300); ảnh cũ không rõ tỉ lệ → vuông */
const PHOTO_W = 220;
function photoBox(url: string | null) {
  const aspect = chatImageAspect(url);
  if (!aspect) return { width: PHOTO_W, height: PHOTO_W };
  return { width: PHOTO_W, height: Math.round(Math.min(300, Math.max(140, PHOTO_W / aspect))) };
}

/** Bo góc kiểu cụm: góc phía người gửi nhỏ lại ở chỗ 2 bong bóng nối nhau */
const R = 20;
const R_JOIN = 6;
function corners(mine: boolean, joinAbove: boolean, joinBelow: boolean) {
  return mine
    ? { borderTopRightRadius: joinAbove ? R_JOIN : R, borderBottomRightRadius: joinBelow ? R_JOIN : R }
    : { borderTopLeftRadius: joinAbove ? R_JOIN : R, borderBottomLeftRadius: joinBelow ? R_JOIN : R };
}

type Person = ConversationInfo['members'][number]['profile'];
/** Dòng không cần tên người (chỉ lời rủ hiện ai bấm Đi / Thôi) → 1 giá trị cố định, memo không vẽ lại */
const NO_PEOPLE: Map<string, Person> = new Map();

/** Trạng thái tin mới nhất của mình: đã gửi / đã xem (1-1) hoặc những ai đã xem (nhóm) */
type SeenState = { seen: false; sending?: boolean } | { seen: true; readers: Person[] };

export default function ChatScreen() {
  const { id: conversationId } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  // Bàn phím đang mở thì đã che vùng thanh home → bỏ khoảng đệm dưới để ô nhập nằm sát bàn phím
  const keyboard = useKeyboardVisible();
  const { session } = useAuth();
  const meId = session?.user.id;

  const [info, setInfo] = useState<ConversationInfo | null>(null);
  // Thông tin cuộc trò chuyện: đang tải / đã tải (info null = không còn là thành viên) / lỗi mạng
  const [infoState, setInfoState] = useState<LoadState>('loading');
  const [messages, setMessages] = useState<Message[]>([]);
  const [msgState, setMsgState] = useState<LoadState>('loading');
  // Còn tin cũ hơn trên server → kéo lên đầu danh sách để tải thêm
  const [hasMore, setHasMore] = useState(false);
  const [olderState, setOlderState] = useState<'idle' | 'loading' | 'error'>('idle');
  // Chat 1-1: còn nhắn được không (hai người còn là bạn bè); null = chưa biết
  const [canSend, setCanSend] = useState<boolean | null>(null);
  const [votes, setVotes] = useState<Vote[]>([]);
  const [text, setText] = useState('');
  const [uploading, setUploading] = useState(false);
  // Đang trả lời 1 tin (kéo tin sang phải / chọn "Trả lời")
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  // Hộp chọn emoji cho nút gửi nhanh (giữ lâu nút để mở)
  const [quickOpen, setQuickOpen] = useState(false);
  // Ảnh vừa chọn đang ở khung chỉnh sửa, chưa gửi
  const [editing, setEditing] = useState<{ uri: string; width: number; height: number } | null>(null);
  const quickEmoji = useQuickEmoji();
  const background = useChatBackground(conversationId);
  const inputRef = useRef<TextInputInstance>(null);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [billItems, setBillItems] = useState<BillItem[]>([]);
  // Hộp đặt tên bảng tính tiền mới
  const [billTitleOpen, setBillTitleOpen] = useState(false);
  const [billTitle, setBillTitle] = useState('');
  const [billCreating, setBillCreating] = useState(false);
  // null = đặt tên cho bảng mới; có id = đổi tên bảng đã gửi
  const [billRenameId, setBillRenameId] = useState<string | null>(null);
  // Đang thêm / sửa 1 dòng của bảng nào
  const [billSheet, setBillSheet] = useState<{ messageId: string; item?: BillItem } | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  // Minigame vòng quay: dữ liệu, vòng đang mở, hộp tạo mới
  const [wheels, setWheels] = useState<WheelData>({ games: [], entries: [] });
  const [wheelsFailed, setWheelsFailed] = useState(false);
  const [wheelOpenMsg, setWheelOpenMsg] = useState<string | null>(null);
  const [wheelCreate, setWheelCreate] = useState<WheelMode | null>(null);
  // "Đã xem": lần cuối mỗi thành viên mở cuộc trò chuyện (cập nhật realtime)
  const [readAt, setReadAt] = useState<Record<string, string>>({});
  // Đang gõ → thu gọn nút ảnh / camera / thêm cho ô nhập rộng hơn; bấm mũi tên để hiện lại
  const [toolsOpen, setToolsOpen] = useState(false);
  // Tin vừa gửi / vừa nhận → hiện dần lên
  const [freshIds, setFreshIds] = useState<ReadonlySet<string>>(() => new Set());
  // Cảm xúc trên tin nhắn (theo tin); false = server chưa có → ẩn hàng cảm xúc
  const [reactions, setReactionsState] = useState<ReactionMap>(EMPTY_REACTIONS);
  const reactionsRef = useRef<ReactionMap>(EMPTY_REACTIONS);
  const [reactionsOn, setReactionsOn] = useState(() => hasChatFeature('reactions'));
  // Lần đổi cảm xúc gần nhất theo tin → theo người (realtime / tự thả; '*' = cả tin, khi thu hồi):
  // bản tải về bắt đầu trước lần đổi đó thì phần đó đã cũ → giữ bản đang có trên màn hình
  const reactionSeq = useRef(0);
  const reactionTouched = useRef(new Map<string, Map<string, number>>());
  // Bảng giữ lâu 1 tin / bảng "ai đã thả cảm xúc" (id tin) / tin đang chuyển tiếp
  const [menu, setMenu] = useState<MessageMenu | null>(null);
  // Tin đang mở bảng giữ lâu (bị thu hồi trong lúc đó → đóng bảng)
  const menuFor = useRef<string | null>(null);
  const [reactionSheetFor, setReactionSheetFor] = useState<string | null>(null);
  const [forwarding, setForwarding] = useState<Message | null>(null);
  // "Đang nhập…" của người khác
  const { typingIds, notifyTyping, clearTyping } = useTypingIndicator(conversationId, meId);
  // Lúc vừa gửi xong: chặn chạm đúp vào nút 😋 (nút gửi đổi thành 😋 ngay sau khi gửi)
  const lastSendAt = useRef(0);
  // Bản mới nhất của dữ liệu (dùng trong callback realtime / sự kiện)
  const messagesRef = useRef<Message[]>([]);
  const votesRef = useRef<Vote[]>([]);
  const wheelsRef = useRef<WheelData>({ games: [], entries: [] });
  const memberIds = useRef(new Set<string>());
  // Lượt tải hiện tại: đổi cuộc trò chuyện / rời màn → kết quả của lượt cũ về muộn thì bỏ
  const genRef = useRef(0);
  const olderBusy = useRef(false);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    votesRef.current = votes;
  }, [votes]);

  useEffect(() => {
    wheelsRef.current = wheels;
  }, [wheels]);

  useEffect(() => {
    memberIds.current = new Set((info?.members ?? []).map((m) => m.user_id));
  }, [info]);

  // Nhắc tên (chat nhóm): người được chọn từ gợi ý khi gõ "@"
  const [mentionPicks, setMentionPicks] = useState<{ id: string; name: string }[]>([]);

  const people = useMemo(() => {
    const map = new Map<string, Person>();
    for (const m of info?.members ?? []) if (m.profile) map.set(m.user_id, m.profile);
    // Người đã rời nhóm vẫn hiện tên trên tin nhắn cũ
    for (const msg of messages) if (msg.sender && !map.has(msg.sender_id)) map.set(msg.sender_id, msg.sender);
    return map;
  }, [info, messages]);

  // Người còn trong cuộc trò chuyện: chọn người cho vòng quay / bảng tính tiền (không gồm người đã rời nhóm)
  const activePeople = useMemo(
    () => (info?.members ?? []).map((m) => ({ id: m.user_id, display_name: m.profile.display_name })),
    [info]
  );

  // Gõ "@…" ở cuối ô nhập → gợi ý @all + thành viên nhóm (trừ mình)
  const mentionOptions = useMemo(() => {
    if (!info?.is_group) return [];
    const m = text.match(/(^|\s)@([^\s@]*)$/);
    if (!m) return [];
    const q = normalizeName(m[2]);
    const list: { key: string; label: string; sub?: string; userId?: string; all?: boolean }[] = [];
    if (!q || 'all'.startsWith(q) || normalizeName('mọi người').includes(q)) {
      list.push({ key: 'all', label: '@all', all: true });
    }
    for (const mem of info.members) {
      if (mem.user_id === meId) continue;
      const p = mem.profile;
      if (!q || normalizeName(p.display_name).includes(q) || p.username.toLowerCase().includes(q)) {
        list.push({ key: p.id, label: p.display_name, sub: `@${p.username}`, userId: p.id });
      }
    }
    return list.slice(0, 6);
  }, [text, info, meId]);

  const pickMention = (opt: { label: string; userId?: string; all?: boolean }) => {
    const token = opt.all ? '@all ' : `@${opt.label} `;
    setText((t) => t.replace(/(^|\s)@([^\s@]*)$/, (_all, lead) => `${lead}${token}`));
    if (opt.userId) {
      setMentionPicks((list) => (list.some((x) => x.id === opt.userId) ? list : [...list, { id: opt.userId!, name: opt.label }]));
    }
  };

  // Tô đậm @tên trong tin nhắn (chỉ ở chat nhóm); dựng biểu thức 1 lần cho cả danh sách
  const mentionRe = useMemo(
    () => (info?.is_group ? mentionRegex([...people.values()].map((p) => p.display_name)) : null),
    [info, people]
  );

  const other = info && !info.is_group ? info.members.find((m) => m.user_id !== meId)?.profile : undefined;
  const title = info?.is_group ? (info.name ?? 'Nhóm') : (other?.display_name ?? '');
  // Chat 1-1 với người không còn là bạn bè → không có ô nhập, không trả lời / thả cảm xúc (server chặn hết)
  const locked = !!info && !info.is_group && canSend === false;
  const lockedRef = useRef(locked);
  useEffect(() => {
    lockedRef.current = locked;
  }, [locked]);

  // ---------- Tải dữ liệu ----------

  // Đổi cuộc trò chuyện / rời màn → bỏ kết quả của các lần tải đang chạy dở
  const invalidate = useCallback(() => {
    genRef.current += 1;
    olderBusy.current = false;
  }, []);

  /** Tải vote của các lời rủ trong `list` rồi gộp vào (chỉ thay phần của các tin này) */
  const loadVotes = useCallback((list: Message[]) => {
    const ids = list.filter((m) => !m.deleted_at && m.kind === 'invite' && !m.pending).map((m) => m.id);
    if (ids.length === 0) return;
    const gen = genRef.current;
    fetchVotes(ids)
      .then((fresh) => {
        if (gen !== genRef.current) return;
        const set = new Set(ids);
        setVotes((prev) => [...prev.filter((v) => !set.has(v.message_id)), ...fresh]);
      })
      .catch(() => {});
  }, []);

  /** Đổi cảm xúc (ref đổi ngay để 2 lần bấm liền nhau vẫn thấy đúng, state để vẽ lại) */
  const updateReactions = useCallback((fn: (prev: ReactionMap) => ReactionMap) => {
    const prev = reactionsRef.current;
    const next = fn(prev);
    if (next === prev) return;
    reactionsRef.current = next;
    setReactionsState(next);
  }, []);

  /**
   * Cảm xúc của 1 người (realtime / tự thả) hoặc cả tin (thu hồi, userId '*') vừa đổi → bản tải về đang chạy dở
   * không được ghi đè phần đó
   */
  const touchReaction = useCallback((messageId: string, userId: string) => {
    reactionSeq.current += 1;
    let users = reactionTouched.current.get(messageId);
    if (!users) {
      users = new Map();
      reactionTouched.current.set(messageId, users);
    }
    users.set(userId, reactionSeq.current);
  }, []);

  /** Tải cảm xúc của các tin trong `list` (1 truy vấn) rồi gộp vào; tin không đổi giữ nguyên mảng cũ */
  const loadReactions = useCallback(
    (list: Message[]) => {
      const ids = list.filter((m) => !m.pending && !m.deleted_at).map((m) => m.id);
      if (ids.length === 0) return;
      const gen = genRef.current;
      const startSeq = reactionSeq.current;
      fetchMessageReactions(ids)
        .then((fresh) => {
          if (gen !== genRef.current) return;
          const byMsg = groupBy(fresh, (r) => r.message_id);
          updateReactions((prev) => {
            let next: Map<string, MessageReaction[]> | null = null;
            for (const id of ids) {
              const touched = reactionTouched.current.get(id);
              // Thu hồi sau lúc bắt đầu tải → bỏ bản tải về
              if ((touched?.get('*') ?? 0) > startSeq) continue;
              const old = prev.get(id);
              let now = byMsg.get(id);
              // Người đổi cảm xúc sau lúc bắt đầu tải: phần của họ trên màn hình mới hơn bản tải về
              const newer = touched ? [...touched].filter(([uid, seq]) => uid !== '*' && seq > startSeq).map(([uid]) => uid) : [];
              if (newer.length > 0) {
                const kept = (r: MessageReaction) => newer.includes(r.user_id);
                const merged = [...(now ?? NO_REACTIONS).filter((r) => !kept(r)), ...(old ?? NO_REACTIONS).filter(kept)];
                now = merged.length > 0 ? merged : undefined;
              }
              if (!now) {
                if (old) (next ??= new Map(prev)).delete(id);
              } else if (!old || !sameReactions(old, now)) {
                (next ??= new Map(prev)).set(id, now);
              }
            }
            return next ?? prev;
          });
        })
        .catch((e) => {
          if (e instanceof FeatureMissingError) setReactionsOn(false);
          else console.warn('Không tải được cảm xúc:', e?.message ?? e);
        });
    },
    [updateReactions]
  );

  /** Tải các dòng của những bảng tính tiền trong `list` rồi gộp vào */
  const loadBills = useCallback(async (list: Message[]) => {
    const ids = list.filter((m) => !m.deleted_at && m.kind === 'bill' && !m.pending).map((m) => m.id);
    if (ids.length === 0) return;
    const gen = genRef.current;
    try {
      const fresh = await fetchBillItems(ids);
      if (gen !== genRef.current) return;
      const set = new Set(ids);
      setBillItems((prev) => [...prev.filter((b) => !set.has(b.message_id)), ...fresh]);
    } catch (e: any) {
      console.warn('Không tải được bảng tính tiền:', e?.message ?? e);
    }
  }, []);

  /** Tải vòng quay của các tin trong `list` rồi gộp vào (thay vòng cũ + các ô của nó) */
  const loadWheels = useCallback(async (list: Message[]) => {
    const ids = list.filter((m) => !m.deleted_at && m.kind === 'wheel' && !m.pending).map((m) => m.id);
    if (ids.length === 0) return;
    const gen = genRef.current;
    try {
      const fresh = await fetchWheels(ids);
      if (gen !== genRef.current) return;
      setWheelsFailed(false);
      const set = new Set(ids);
      setWheels((prev) => {
        const replaced = new Set(prev.games.filter((g) => set.has(g.message_id)).map((g) => g.id));
        for (const g of fresh.games) replaced.add(g.id);
        return {
          games: [...prev.games.filter((g) => !set.has(g.message_id)), ...fresh.games],
          entries: [...prev.entries.filter((e) => !replaced.has(e.game_id)), ...fresh.entries],
        };
      });
    } catch (e: any) {
      console.warn('Không tải được vòng quay:', e?.message ?? e);
      if (gen === genRef.current) setWheelsFailed(true);
    }
  }, []);

  // Giữ mốc đọc mới nhất của từng người (bản tải về và bản realtime có thể đến lệch thứ tự)
  const mergeReads = useCallback(
    (entries: [string, string | undefined][]) =>
      setReadAt((prev) => {
        let next = prev;
        for (const [uid, at] of entries) {
          if (!at || (prev[uid] && Date.parse(prev[uid]) >= Date.parse(at))) continue;
          if (next === prev) next = { ...prev };
          next[uid] = at;
        }
        return next;
      }),
    []
  );

  const loadInfo = useCallback(() => {
    if (!conversationId) return;
    const gen = genRef.current;
    fetchConversationInfo(conversationId)
      .then((data) => {
        if (gen !== genRef.current) return;
        setInfo(data);
        setInfoState('ok');
        if (data) mergeReads(data.members.map((m) => [m.user_id, m.last_read_at]));
      })
      .catch((e) => {
        console.warn('Không tải được cuộc trò chuyện:', e?.message ?? e);
        // Đã có thông tin thì giữ nguyên; chưa có → báo lỗi + nút thử lại (KHÔNG coi là đã rời nhóm)
        if (gen === genRef.current) setInfoState((s) => (s === 'ok' ? s : 'error'));
      });
  }, [conversationId, mergeReads]);

  const refreshCanSend = useCallback(() => {
    if (!conversationId) return;
    const gen = genRef.current;
    canSendTo(conversationId)
      .then((v) => {
        if (gen === genRef.current) setCanSend(v);
      })
      .catch(() => {});
  }, [conversationId]);

  /** Tin bị thu hồi (máy này hoặc realtime): xoá nội dung, cảm xúc; các tin trả lời nó cũng hiện "đã thu hồi" */
  const markDeleted = useCallback(
    (id: string, at: string) => {
      const strip = <T extends { body: string | null; image_url: string | null }>(m: T) => ({
        ...m,
        deleted_at: at,
        body: null,
        image_url: null,
      });
      setMessages((prev) => {
        let changed = false;
        const next = prev.map((m) => {
          if (m.id === id && !m.deleted_at) {
            changed = true;
            return { ...strip(m), place: null, post: null, reply: null };
          }
          if (m.reply?.id === id && !m.reply.deleted_at) {
            changed = true;
            return { ...m, reply: strip(m.reply) };
          }
          return m;
        });
        return changed ? next : prev;
      });
      setReplyTo((cur) => (cur?.id === id ? strip(cur) : cur));
      setWheelOpenMsg((cur) => (cur === id ? null : cur));
      setBillSheet((cur) => (cur?.messageId === id ? null : cur));
      setReactionSheetFor((cur) => (cur === id ? null : cur));
      setForwarding((cur) => (cur?.id === id ? null : cur));
      if (menuFor.current === id) {
        menuFor.current = null;
        setMenu(null);
      }
      clearUnsentReminder(id);
      touchReaction(id, '*');
      updateReactions((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
    },
    [updateReactions, touchReaction]
  );

  /**
   * Tin đang hiện bị thu hồi / đổi nội dung (đổi tên bảng tính tiền) lúc mất kết nối: realtime không gửi bù
   * → đọc lại body + deleted_at của các tin đó (kèm tin được trả lời, để khung trích dẫn cũng hiện "đã thu hồi").
   */
  const refreshLoaded = useCallback(() => {
    const idSet = new Set<string>();
    for (const m of messagesRef.current) {
      if (m.pending) continue;
      if (!m.deleted_at) idSet.add(m.id);
      if (m.reply && !m.reply.deleted_at) idSet.add(m.reply.id);
    }
    const ids = [...idSet];
    if (ids.length === 0) return;
    const gen = genRef.current;
    fetchMessageStates(ids)
      .then((rows) => {
        if (gen !== genRef.current) return;
        const bodies = new Map<string, string | null>();
        for (const r of rows) {
          if (r.deleted_at) markDeleted(r.id, r.deleted_at);
          else bodies.set(r.id, r.body);
        }
        setMessages((prev) => {
          let changed = false;
          const next = prev.map((m) => {
            const body = bodies.get(m.id);
            if (body === undefined || m.deleted_at || body === m.body) return m;
            changed = true;
            return { ...m, body };
          });
          return changed ? next : prev;
        });
      })
      .catch((e) => console.warn('Không đồng bộ lại được tin nhắn:', e?.message ?? e));
  }, [markDeleted]);

  /** Trang tin mới nhất (lúc mở chat / bấm thử lại) */
  const loadLatest = useCallback(() => {
    if (!conversationId) return;
    const gen = genRef.current;
    fetchMessages(conversationId)
      .then((list) => {
        if (gen !== genRef.current) return;
        // Tin đang gửi dở vẫn giữ ở đầu
        setMessages((prev) => [...prev.filter((m) => m.pending), ...list]);
        setHasMore(list.length >= MESSAGE_PAGE);
        setMsgState('ok');
        clearUnsentReminders(list);
        warmPlaceStats(list);
        loadVotes(list);
        loadReactions(list);
        void loadBills(list);
        void loadWheels(list);
      })
      .catch((e) => {
        console.warn('Không tải được tin nhắn:', e?.message ?? e);
        if (gen === genRef.current) setMsgState((s) => (s === 'ok' ? s : 'error'));
      });
  }, [conversationId, loadVotes, loadReactions, loadBills, loadWheels]);

  /**
   * Đồng bộ lại khi app quay lại / realtime nối lại: realtime không gửi bù tin nhắn, vote, "đã xem"…
   * xảy ra lúc mất kết nối.
   */
  const resync = useCallback(() => {
    if (!conversationId) return;
    const gen = genRef.current;
    loadInfo();
    refreshCanSend();
    void markConversationRead(conversationId);
    const newest = messagesRef.current.find((m) => !m.pending);
    if (!newest) {
      loadLatest();
      return;
    }
    // Tin đang hiện có thể đã bị thu hồi / đổi tên trong lúc mất kết nối
    refreshLoaded();
    fetchMessages(conversationId, { after: newest.created_at })
      .then((fresh) => {
        if (gen !== genRef.current) return;
        // Vắng lâu (cả 1 trang tin mới): giữa tin cũ và trang mới có thể còn hở → bắt đầu lại từ trang mới nhất
        const gap = fresh.length >= MESSAGE_PAGE;
        if (gap) {
          setMessages((prev) => [...prev.filter((m) => m.pending), ...fresh]);
          setHasMore(true);
        } else if (fresh.length > 0) {
          setMessages((prev) => mergeMessages(prev, fresh));
        }
        setMsgState('ok');
        clearUnsentReminders(fresh);
        // Vote, bảng tiền, vòng quay của các tin đang hiện cũng có thể đã đổi
        const all = gap ? fresh : [...fresh, ...messagesRef.current];
        loadVotes(all);
        loadReactions(all);
        void loadBills(all);
        void loadWheels(all);
      })
      .catch(() => {});
  }, [
    conversationId,
    loadInfo,
    refreshCanSend,
    loadLatest,
    refreshLoaded,
    loadVotes,
    loadReactions,
    loadBills,
    loadWheels,
  ]);

  /** Kéo lên đầu danh sách → tải thêm tin cũ hơn (kèm vote / bảng tiền / vòng quay của chúng) */
  const loadOlder = useCallback(() => {
    const list = messagesRef.current;
    const oldest = list[list.length - 1];
    if (!conversationId || !hasMore || olderBusy.current || !oldest || oldest.pending) return;
    olderBusy.current = true;
    setOlderState('loading');
    const gen = genRef.current;
    fetchMessages(conversationId, { before: oldest.created_at })
      .then((older) => {
        if (gen !== genRef.current) return;
        setMessages((prev) => mergeMessages(prev, older));
        setHasMore(older.length >= MESSAGE_PAGE);
        setOlderState('idle');
        clearUnsentReminders(older);
        warmPlaceStats(older);
        loadVotes(older);
        loadReactions(older);
        void loadBills(older);
        void loadWheels(older);
      })
      .catch((e) => {
        console.warn('Không tải được tin cũ:', e?.message ?? e);
        if (gen === genRef.current) setOlderState('error');
      })
      .finally(() => {
        if (gen === genRef.current) olderBusy.current = false;
      });
  }, [conversationId, hasMore, loadVotes, loadReactions, loadBills, loadWheels]);

  useEffect(() => {
    if (!conversationId || !meId) return;
    invalidate();
    const gen = genRef.current;
    loadInfo();
    loadLatest();
    void markConversationRead(conversationId);

    // Tin mới trong cuộc trò chuyện này → hiện ngay + đánh dấu đã đọc
    const showMessage = (messageId: string, mine: boolean) =>
      fetchMessageById(messageId)
        .then((m) => {
          if (!m || gen !== genRef.current) return;
          markFresh(setFreshIds, m.id);
          // Tin của người đó đã tới → thôi hiện "đang nhập"
          if (!mine) clearTyping(m.sender_id);
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [m, ...prev]));
          if (m.kind === 'invite') loadVotes([m]);
          if (m.kind === 'bill') void loadBills([m]);
          if (m.kind === 'wheel') void loadWheels([m]);
          if (!memberIds.current.has(m.sender_id)) loadInfo(); // có thành viên mới
          if (!mine) void markConversationRead(conversationId);
        })
        .catch(() => {});

    // Tin của chính mình: gửi từ máy này thì đã tự hiện khi gửi xong; còn lại là gửi từ máy khác → thêm vào.
    // Máy này còn tin "Đang gửi…" (có thể chính là tin này) → chờ thêm vài lượt cho khỏi hiện 2 lần, rồi vẫn hiện
    const checkOwnEcho = (messageId: string, tries: number) =>
      setTimeout(() => {
        if (gen !== genRef.current) return;
        const list = messagesRef.current;
        if (list.some((x) => x.id === messageId)) return;
        if (tries < OWN_ECHO_TRIES && list.some((x) => x.pending)) {
          checkOwnEcho(messageId, tries + 1);
          return;
        }
        void showMessage(messageId, true);
      }, OWN_ECHO_MS);

    const unsubMessages = subscribeToMessages((messageId, convId, senderId) => {
      if (convId !== conversationId) return;
      if (senderId !== meId) {
        void showMessage(messageId, false);
        return;
      }
      checkOwnEcho(messageId, 1);
    }, resync);

    // Có người vote → tải lại vote của đúng lời rủ đó (nếu nó đang hiện ở đây)
    const unsubVotes = subscribeToVotes((messageId) => {
      const list = messagesRef.current;
      const target = messageId ? list.filter((m) => m.id === messageId) : list;
      if (target.length > 0) loadVotes(target);
    });

    // Tin bị thu hồi → "Tin nhắn đã thu hồi"; tên bảng tính tiền bị đổi → cập nhật tin đó
    const unsubUpdates = subscribeToMessageUpdates((messageId, convId, deletedAt) => {
      if (convId !== conversationId) return;
      if (deletedAt) {
        markDeleted(messageId, deletedAt);
        return;
      }
      fetchMessageById(messageId)
        .then((m) => {
          if (!m || gen !== genRef.current) return;
          setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, body: m.body } : x)));
        })
        .catch(() => {});
    });

    // Có người thêm / sửa / xoá dòng trong bảng tính tiền → tải lại đúng bảng đó
    const unsubBills = subscribeToBillItems((messageId) => {
      const list = messagesRef.current;
      const target = messageId ? list.filter((m) => m.id === messageId) : list;
      if (target.length > 0) void loadBills(target);
    });

    // Có người thêm món / bắt đầu / quay → tải lại đúng vòng quay đó
    const unsubWheels = subscribeToWheels((gameId) => {
      const list = messagesRef.current;
      const { games } = wheelsRef.current;
      const game = gameId ? games.find((g) => g.id === gameId) : undefined;
      if (game) {
        void loadWheels(list.filter((m) => m.id === game.message_id));
        return;
      }
      // Vòng chưa tải xong (vừa tạo) → tải các vòng còn thiếu; vòng của cuộc trò chuyện khác thì không có gì để tải
      const loaded = new Set(games.map((g) => g.message_id));
      void loadWheels(gameId ? list.filter((m) => m.kind === 'wheel' && !loaded.has(m.id)) : list);
    });

    // Người khác mở cuộc trò chuyện → "Đã xem" ngay
    const unsubReads = subscribeToReadReceipts(conversationId, (uid, at) => mergeReads([[uid, at]]));

    return () => {
      invalidate();
      unsubReads();
      unsubMessages();
      unsubVotes();
      unsubBills();
      unsubWheels();
      unsubUpdates();
      void markConversationRead(conversationId);
    };
  }, [
    conversationId,
    meId,
    invalidate,
    loadInfo,
    loadLatest,
    resync,
    loadVotes,
    loadBills,
    loadWheels,
    mergeReads,
    markDeleted,
    clearTyping,
  ]);

  // Cảm xúc realtime (đã lọc theo cuộc trò chuyện này). Giữ cả cảm xúc của tin chưa tải xong (VD: tin vừa đến):
  // lúc tải trang chứa tin đó, bản tải về chỉ thay nếu bắt đầu sau sự kiện này
  useEffect(() => {
    if (!conversationId || !reactionsOn) return;
    return subscribeToMessageReactions(conversationId, (e) => {
      const messageId = e.type === 'set' ? e.reaction.message_id : e.message_id;
      if (messagesRef.current.some((m) => m.id === messageId && m.deleted_at)) return;
      touchReaction(messageId, e.type === 'set' ? e.reaction.user_id : e.user_id);
      if (e.type === 'set') {
        updateReactions((prev) => withReaction(prev, messageId, e.reaction.user_id, e.reaction.emoji));
      } else {
        updateReactions((prev) => withReaction(prev, messageId, e.user_id, null));
      }
    });
  }, [conversationId, reactionsOn, updateReactions, touchReaction]);

  // App quay lại từ nền → đồng bộ lại (tin đến lúc app ở nền không được realtime gửi bù).
  // Chỉ tính lần thật sự xuống nền (mở hộp chọn ảnh / kéo trung tâm điều khiển trên iOS chỉ là 'inactive')
  useEffect(() => {
    let last = AppState.currentState;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && last === 'background') resync();
      last = state;
    });
    return () => sub.remove();
  }, [resync]);

  // Chat 1-1: kiểm tra lại còn nhắn được không mỗi khi quay về màn này (VD: vừa kết bạn lại)
  useFocusEffect(
    useCallback(() => {
      refreshCanSend();
    }, [refreshCanSend])
  );

  /** Bấm "Thử lại" khi tải lần đầu bị lỗi */
  const retryLoad = () => {
    if (msgState === 'error') {
      setMsgState('loading');
      loadLatest();
    }
    if (infoState === 'error') {
      setInfoState('loading');
      loadInfo();
    }
    refreshCanSend();
  };

  // ---------- Gửi ----------

  const append = (m: Message | null) => {
    if (!m) return;
    markFresh(setFreshIds, m.id);
    setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [m, ...prev]));
  };

  const changeText = (value: string) => {
    setText(value);
    if (!value) setToolsOpen(false);
    else notifyTyping();
  };

  /**
   * Gửi tin chữ. Ô nhập được xoá NGAY (tin hiện luôn với "Đang gửi…"), nên có thể gõ / gửi tiếp
   * khi tin trước chưa lên server. Gửi lỗi → tin biến mất và chữ được trả lại ô nhập (nếu ô đang trống).
   */
  const dispatchText = async (body: string, opts?: { userIds: string[]; all: boolean }, reply?: Message | null) => {
    if (!conversationId || !meId) return;
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const temp: Message = {
      id: tempId,
      conversation_id: conversationId,
      sender_id: meId,
      kind: 'text',
      body,
      image_url: null,
      post_id: null,
      place_id: null,
      created_at: new Date().toISOString(),
      sender: null,
      post: null,
      place: null,
      reply_to: reply?.id ?? null,
      reply: reply
        ? {
            id: reply.id,
            kind: reply.kind,
            body: reply.body,
            image_url: reply.image_url,
            deleted_at: reply.deleted_at ?? null,
            sender: reply.sender ? { id: reply.sender.id, display_name: reply.sender.display_name } : null,
          }
        : null,
      pending: true,
    };
    setMessages((prev) => [temp, ...prev]);
    lastSendAt.current = Date.now();
    try {
      const sent = await sendMessage(conversationId, body, null, opts, reply?.id ?? null);
      setMessages((prev) => {
        if (!sent || prev.some((x) => x.id === sent.id)) return prev.filter((x) => x.id !== tempId);
        return prev.map((x) => (x.id === tempId ? sent : x));
      });
    } catch (e: any) {
      setMessages((prev) => prev.filter((x) => x.id !== tempId));
      // Trả chữ về ô nhập nếu người dùng chưa gõ gì mới
      setText((cur) => (cur ? cur : body));
      appAlert('Không gửi được', friendlyError(e));
    }
  };

  const send = () => {
    const body = text.trim();
    if (!body || !conversationId) return;
    // Chỉ tính người còn xuất hiện trong nội dung (người dùng có thể đã xoá chữ @tên)
    const userIds = info?.is_group
      ? mentionPicks.filter((pk) => body.includes(`@${pk.name}`)).map((pk) => pk.id)
      : [];
    const all = !!info?.is_group && /(^|\s)@all(\s|$)/.test(body);
    const reply = replyTo;
    changeText('');
    setMentionPicks([]);
    setReplyTo(null);
    void dispatchText(body, { userIds, all }, reply);
  };

  /** Gửi nhanh 1 emoji (nút gửi nhanh khi ô nhập trống, nút "Vẫy tay") */
  const sendQuick = (emoji: string) => {
    if (!conversationId || Date.now() - lastSendAt.current < 800) return;
    void dispatchText(emoji);
  };

  /** Kéo tin sang phải / chọn "Trả lời" */
  const startReply = useCallback((m: Message) => {
    if (m.pending || m.deleted_at || lockedRef.current) return;
    setReplyTo(m);
    inputRef.current?.focus();
  }, []);

  /**
   * Gửi ảnh, chữ đang gõ thành chú thích. Ô nhập được xoá ngay (gõ tiếp trong lúc ảnh đang lên không bị mất);
   * gửi lỗi → trả lại chú thích / tin đang trả lời. Trả về true nếu gửi được (lỗi đã báo cho người dùng).
   */
  const uploadPhoto = async (asset: { uri: string; width: number; height: number }) => {
    if (!conversationId) return false;
    const caption = text;
    const reply = replyTo;
    changeText('');
    setReplyTo(null);
    setUploading(true);
    let ok = false;
    try {
      append(await sendImageMessage(conversationId, asset, caption, reply?.id ?? null));
      ok = true;
    } catch (e: any) {
      setText((cur) => cur || caption);
      setReplyTo((cur) => cur ?? reply);
      appAlert('Không gửi được ảnh', friendlyError(e));
    }
    setUploading(false);
    return ok;
  };

  /** Chọn / chụp ảnh → (cắt vuông + chỉnh: bộ lọc, vẽ) → gửi */
  const sendPhoto = async (source: 'library' | 'camera') => {
    if (!conversationId || uploading) return;
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          if (!perm.canAskAgain) askOpenSettings('Cần quyền camera');
          return;
        }
      }
      // Khung chỉnh ảnh (bộ lọc, nét vẽ) làm việc trên ảnh vuông → chỉ cắt vuông khi có khung chỉnh;
      // không có thì gửi nguyên ảnh (menu, hoá đơn…), bong bóng hiện đúng tỉ lệ
      const options: ImagePicker.ImagePickerOptions = FILTERS_SUPPORTED
        ? { mediaTypes: ['images'], quality: 0.9, allowsEditing: true, aspect: [1, 1] }
        : { mediaTypes: ['images'], quality: 0.9 };
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      if (FILTERS_SUPPORTED) setEditing(asset);
      else await uploadPhoto(asset);
    } catch (e: any) {
      appAlert('Không gửi được ảnh', friendlyError(e));
    }
  };

  /** Đặt hình nền riêng cho cuộc trò chuyện này (chỉ hiện trên máy của bạn) */
  const pickBackground = async (source: 'library' | 'camera') => {
    if (!conversationId) return;
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          if (!perm.canAskAgain) askOpenSettings('Cần quyền camera');
          return;
        }
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        quality: 0.8,
        allowsEditing: true,
        aspect: [9, 16],
      };
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets?.[0]) return;
      await setChatBackground(conversationId, result.assets[0].uri, result.assets[0].width);
    } catch (e: any) {
      appAlert('Không đổi được hình nền', friendlyError(e));
    }
  };

  const openBackgroundMenu = () => {
    if (!conversationId) return;
    Keyboard.dismiss();
    appAlert('Hình nền chat', undefined, [
      { text: 'Chọn ảnh từ thư viện', icon: 'images-outline', onPress: () => void pickBackground('library') },
      { text: 'Chụp ảnh mới', icon: 'camera-outline', onPress: () => void pickBackground('camera') },
      ...(background
        ? [
            {
              text: 'Dùng nền mặc định',
              icon: 'refresh-outline' as const,
              onPress: () => void clearChatBackground(conversationId),
            },
          ]
        : []),
      { text: 'Đóng', style: 'cancel' as const },
    ]);
  };

  /** Bấm Đi / Thôi. Đọc + ghi lựa chọn qua ref để 2 lần bấm liên tiếp (trước khi màn vẽ lại) vẫn thấy đúng */
  const vote = useCallback(
    async (messageId: string, choice: 'go' | 'no') => {
      if (!meId) return;
      const isMine = (v: Vote) => v.message_id === messageId && v.user_id === meId;
      const before = votesRef.current;
      const current = before.find(isMine)?.choice ?? null;
      const rest = before.filter((v) => !isMine(v));
      const next = current === choice ? rest : [...rest, { message_id: messageId, user_id: meId, choice }];
      // Cập nhật ngay trên màn hình, gửi lên server sau
      votesRef.current = next;
      setVotes(next);
      try {
        await castVote(messageId, choice, current);
        // Bấm "Đi" → quán vào "Muốn đi" (server tự thêm) + nhắc trước giờ hẹn; bỏ vote / "Thôi" → huỷ nhắc
        const invite = messagesRef.current.find((m) => m.id === messageId);
        if (choice === 'go' && current !== 'go') {
          if (invite?.place_id) markMustTryAdded(invite.place_id);
          if (invite?.invite_at && invite.place && conversationId) {
            scheduleInviteReminder({
              messageId,
              conversationId,
              placeName: invite.place.name,
              at: new Date(invite.invite_at),
            });
          }
        } else {
          cancelInviteReminder(messageId);
        }
      } catch (e: any) {
        // Trả lại lựa chọn cũ của riêng lời rủ này
        const restored = [...votesRef.current.filter((v) => !isMine(v)), ...before.filter(isMine)];
        votesRef.current = restored;
        setVotes(restored);
        appAlert('Không vote được', friendlyError(e));
      }
    },
    [meId, conversationId]
  );

  const toggleBillPaid = useCallback(async (item: BillItem) => {
    const next = !item.paid;
    setBillItems((list) => list.map((i) => (i.id === item.id ? { ...i, paid: next } : i)));
    try {
      await setBillItemPaid(item.id, next);
    } catch (e: any) {
      setBillItems((list) => list.map((i) => (i.id === item.id ? { ...i, paid: item.paid } : i)));
      appAlert('Không đổi được trạng thái', friendlyError(e));
    }
  }, []);

  const startRenameBill = useCallback((message: Message) => {
    setBillRenameId(message.id);
    setBillTitle(message.body ?? '');
    setBillTitleOpen(true);
  }, []);

  const openBillSheet = useCallback((messageId: string, item?: BillItem) => setBillSheet({ messageId, item }), []);

  const submitBillTitle = async () => {
    if (!conversationId || billCreating) return;
    setBillCreating(true);
    try {
      if (billRenameId) {
        const id = billRenameId;
        await renameBill(id, billTitle);
        const name = billTitle.trim() || 'Tính tiền';
        setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, body: name } : m)));
        setBillTitleOpen(false);
        setBillRenameId(null);
        setBillTitle('');
      } else {
        const msg = await sendBillMessage(conversationId, billTitle);
        append(msg);
        setBillTitleOpen(false);
        setBillTitle('');
        // Mở luôn bảng nhập dòng đầu tiên
        if (msg) setBillSheet({ messageId: msg.id });
      }
    } catch (e: any) {
      appAlert(billRenameId ? 'Không đổi được tên bảng' : 'Không tạo được bảng', friendlyError(e));
    }
    setBillCreating(false);
  };

  const createWheelGame = async (mode: WheelMode, wheelTitle: string, picked: string[]) => {
    if (!conversationId) return;
    const messageId = await createWheel(conversationId, mode, wheelTitle, picked);
    const msg = await fetchMessageById(messageId);
    if (msg) {
      append(msg);
      await loadWheels([msg]);
    }
    setWheelOpenMsg(messageId);
  };

  const openWheelMenu = () => {
    appAlert(
      'Minigame vòng quay',
      undefined,
      [
        ...(['pay', 'food_elim', 'food_spin'] as const).map((mode) => ({
          text: WHEEL_MODES[mode].label,
          icon: WHEEL_MODES[mode].icon,
          onPress: () => setWheelCreate(mode),
        })),
        { text: 'Đóng', style: 'cancel' as const },
      ]
    );
  };

  /** Đặt (emoji) / gỡ (null) cảm xúc của tôi: đổi ngay trên màn hình, lỗi thì trả lại như cũ */
  const setMyReaction = useCallback(
    async (messageId: string, emoji: string | null) => {
      if (!meId) return;
      const before = reactionsRef.current.get(messageId)?.find((r) => r.user_id === meId)?.emoji ?? null;
      if (before === emoji) return;
      touchReaction(messageId, meId);
      updateReactions((prev) => withReaction(prev, messageId, meId, emoji));
      try {
        await setMessageReaction(messageId, emoji);
        // Bản tải về bắt đầu trước khi server lưu xong chưa có thay đổi này → không cho ghi đè
        touchReaction(messageId, meId);
      } catch (e) {
        touchReaction(messageId, meId);
        updateReactions((prev) => withReaction(prev, messageId, meId, before));
        if (e instanceof FeatureMissingError) setReactionsOn(false);
        else appAlert('Không thả được cảm xúc');
      }
    },
    [meId, updateReactions, touchReaction]
  );

  /** Bấm 1 emoji trong menu: chưa thả / khác emoji → thả; bấm lại đúng emoji đang thả → gỡ */
  const react = useCallback(
    (messageId: string, emoji: string) => {
      if (!meId) return;
      const current = reactionsRef.current.get(messageId)?.find((r) => r.user_id === meId)?.emoji ?? null;
      void setMyReaction(messageId, current === emoji ? null : emoji);
    },
    [meId, setMyReaction]
  );

  const unsend = useCallback(
    async (m: Message) => {
      try {
        await unsendMessage(m.id);
        markDeleted(m.id, new Date().toISOString());
      } catch (e) {
        const title = chatErrorTitle(e, 'Không thu hồi được');
        if (title) appAlert(title);
      }
    },
    [markDeleted]
  );

  const confirmUnsend = useCallback(
    (m: Message) => {
      appAlert('Thu hồi tin nhắn?', undefined, [
        { text: 'Huỷ', style: 'cancel' },
        { text: 'Thu hồi', style: 'destructive', onPress: () => void unsend(m) },
      ]);
    },
    [unsend]
  );

  /**
   * Giữ lâu 1 tin nhắn (mọi loại tin): hàng cảm xúc nhanh + trả lời, sao chép, lưu ảnh, chuyển tiếp,
   * thu hồi (tin của mình, trong 24 giờ), báo cáo (tin của người khác)
   */
  const openMessageMenu = useCallback(
    (m: Message, mine: boolean) => {
      if (m.pending || m.deleted_at) return;
      // Chat 1-1 đã khoá (không còn là bạn bè): không trả lời / thả cảm xúc được
      const canReact = !lockedRef.current;
      const actions: MessageAction[] = canReact
        ? [{ key: 'reply', label: 'Trả lời', icon: 'arrow-undo-outline', onPress: () => startReply(m) }]
        : [];
      const body = m.body?.trim();
      if (body && (m.kind === 'text' || m.kind === 'image')) {
        actions.push({ key: 'copy', label: 'Sao chép', icon: 'copy-outline', onPress: () => void Clipboard.setStringAsync(body) });
      }
      if (m.image_url) {
        const url = m.image_url;
        actions.push({ key: 'save', label: 'Lưu ảnh', icon: 'download-outline', onPress: () => void saveImage(url) });
      }
      if (canForward(m)) {
        actions.push({ key: 'forward', label: 'Chuyển tiếp', icon: 'arrow-redo-outline', onPress: () => setForwarding(m) });
      }
      if (mine && hasChatFeature('unsend') && Date.now() - Date.parse(m.created_at) < UNSEND_WINDOW_MS) {
        actions.push({ key: 'unsend', label: 'Thu hồi', icon: 'trash-outline', danger: true, onPress: () => confirmUnsend(m) });
      }
      if (!mine) {
        // Mã tin + cuộc trò chuyện ở dòng đầu để quản trị viên mở đúng tin gốc (kể cả khi server chưa có cột
        // message_id / conversation_id của báo cáo); phần sau chỉ để tham khảo
        const details = [
          `msg:${m.id} conv:${m.conversation_id} kind:${m.kind}`,
          m.place ? `place:${m.place.name}` : null,
          body,
          m.image_url,
        ]
          .filter(Boolean)
          .join('\n');
        actions.push({
          key: 'report',
          label: 'Báo cáo',
          icon: 'flag-outline',
          danger: true,
          onPress: () =>
            askReport(
              { userId: m.sender_id, details, messageId: m.id, conversationId: m.conversation_id },
              'tin nhắn này'
            ),
        });
      }
      const emojis = canReact && hasChatFeature('reactions') ? MESSAGE_REACTIONS : null;
      // Không còn gì để làm (VD: bảng tính tiền của mình trong chat đã khoá) → không mở bảng trống
      if (!emojis && actions.length === 0) return;
      Keyboard.dismiss();
      menuFor.current = m.id;
      setMenu({
        preview: m.place ? `📍 ${m.place.name}` : previewText(m),
        emojis,
        myEmoji: reactionsRef.current.get(m.id)?.find((r) => r.user_id === meId)?.emoji ?? null,
        onReact: (emoji) => react(m.id, emoji),
        actions,
      });
    },
    [startReply, confirmUnsend, react, meId]
  );

  const closeMenu = useCallback(() => setMenu(null), []);
  const closeReactionSheet = useCallback(() => setReactionSheetFor(null), []);

  const openAddMenu = () => {
    Keyboard.dismiss();
    appAlert('Gửi thêm', undefined, [
      { text: 'Gửi một quán', icon: 'restaurant-outline', onPress: () => setPlaceOpen(true) },
      { text: 'Minigame vòng quay', icon: 'dice-outline', onPress: openWheelMenu },
      {
        text: 'Tạo bảng tính tiền',
        icon: 'receipt-outline',
        onPress: () => {
          setBillRenameId(null);
          setBillTitle('');
          setBillTitleOpen(true);
        },
      },
      { text: 'Đóng', style: 'cancel' },
    ]);
  };

  const openHeader = () => {
    if (!info) return;
    if (info.is_group) router.push({ pathname: '/chat/info/[id]', params: { id: info.id } });
    else if (other) router.push({ pathname: '/user/[id]', params: { id: other.id } });
  };

  // ---------- Danh sách tin ----------

  // Gom vote / dòng tiền / vòng quay theo tin 1 lần (không lọc lại cho từng dòng mỗi lần vẽ)
  const votesByMsg = useMemo(() => groupBy(votes, (v) => v.message_id), [votes]);
  const billsByMsg = useMemo(() => groupBy(billItems, (b) => b.message_id), [billItems]);
  const wheelByMsg = useMemo(() => {
    const entries = groupBy(wheels.entries, (e) => e.game_id);
    return new Map(wheels.games.map((g) => [g.message_id, { game: g, entries: entries.get(g.id) ?? NO_ENTRIES }]));
  }, [wheels]);

  // Tin mới nhất là của mình → "Đã gửi" / "Đã xem" ngay dưới tin đó
  const seenState = useMemo<SeenState | null>(() => {
    const newest = messages[0];
    if (!newest || newest.sender_id !== meId || !info) return null;
    if (newest.pending) return { seen: false, sending: true };
    const sentAt = Date.parse(newest.created_at);
    const readers = info.members
      .filter((m) => m.user_id !== meId && readAt[m.user_id] && Date.parse(readAt[m.user_id]) >= sentAt)
      .map((m) => m.profile);
    return readers.length > 0 ? { seen: true, readers } : { seen: false };
  }, [messages, meId, info, readAt]);

  // Hành động của 1 dòng tin: cùng 1 object qua các lần vẽ → dòng (memo) không vẽ lại khi gõ chữ
  const rowActions = useMemo<RowActions>(
    () => ({
      reply: startReply,
      menu: openMessageMenu,
      vote,
      openImage: setViewer,
      openBill: openBillSheet,
      togglePaid: toggleBillPaid,
      renameBill: startRenameBill,
      openWheel: setWheelOpenMsg,
      retryWheels: () => void loadWheels(messagesRef.current),
      showReactions: setReactionSheetFor,
    }),
    [startReply, openMessageMenu, vote, openBillSheet, toggleBillPaid, startRenameBill, loadWheels]
  );

  const isGroup = !!info?.is_group;
  const renderItem = useCallback(
    ({ item, index }: ListRenderItemInfo<Message>) => {
      const mine = item.sender_id === meId;
      return (
        <MessageRow
          item={item}
          // Danh sách đảo ngược: tin gửi trước đó nằm ở index + 1, tin gửi sau ở index - 1
          older={messages[index + 1]}
          newer={messages[index - 1]}
          mine={mine}
          meId={meId}
          isGroup={isGroup}
          fresh={freshIds.has(item.id)}
          seen={index === 0 ? seenState : null}
          sender={mine ? null : (people.get(item.sender_id) ?? item.sender)}
          // Chỉ lời rủ cần tên người (ai bấm Đi / Thôi); dòng khác không vẽ lại khi danh sách người đổi
          people={!item.deleted_at && item.kind === 'invite' ? people : NO_PEOPLE}
          votes={votesByMsg.get(item.id) ?? NO_VOTES}
          reactions={item.deleted_at ? NO_REACTIONS : (reactions.get(item.id) ?? NO_REACTIONS)}
          billItems={billsByMsg.get(item.id) ?? NO_BILLS}
          wheel={!item.deleted_at && item.kind === 'wheel' ? wheelByMsg.get(item.id) : undefined}
          wheelFailed={wheelsFailed}
          mentionRe={mentionRe}
          actions={rowActions}
        />
      );
    },
    [
      messages,
      meId,
      isGroup,
      freshIds,
      seenState,
      people,
      votesByMsg,
      reactions,
      billsByMsg,
      wheelByMsg,
      wheelsFailed,
      mentionRe,
      rowActions,
    ]
  );

  // Người đang nhập (bỏ người không còn trong cuộc trò chuyện)
  const typingPeople = useMemo(
    () => typingIds.map((id) => people.get(id)).filter((p): p is Person => !!p),
    [typingIds, people]
  );

  // Đầu danh sách (dưới cùng màn hình): ai đang nhập + ảnh đang gửi; cuối danh sách (trên cùng): đang tải tin cũ hơn
  const listHeader = useMemo(
    () =>
      uploading || typingPeople.length > 0 ? (
        <>
          <TypingIndicator people={typingPeople} isGroup={isGroup} />
          {uploading && (
            <View style={[styles.msgRow, styles.rowMine, styles.item]}>
              <View style={[styles.photoMsg, styles.uploading]}>
                <ActivityIndicator color={colors.accent} />
                <Text style={styles.uploadingText}>Đang gửi ảnh…</Text>
              </View>
            </View>
          )}
        </>
      ) : undefined,
    [uploading, typingPeople, isGroup]
  );
  const listFooter = useMemo(
    () =>
      olderState === 'loading' ? (
        <ActivityIndicator color={colors.accent} style={styles.olderLoader} />
      ) : olderState === 'error' ? (
        <Button label="Thử lại" icon="refresh" variant="ghost" size="sm" onPress={loadOlder} style={styles.olderRetry} />
      ) : undefined,
    [olderState, loadOlder]
  );

  // Vòng quay đang mở (toàn màn hình) + tải lại đúng vòng đó sau khi mình thay đổi
  const openWheel = wheelOpenMsg ? wheelByMsg.get(wheelOpenMsg) : undefined;
  const reloadWheelOf = (messageId: string) => loadWheels(messagesRef.current.filter((m) => m.id === messageId));

  const hasText = !!text.trim();
  const removed = infoState === 'ok' && !info;
  const showComposer = !removed && !locked;
  // Đang gõ thì thu gọn 3 nút công cụ thành 1 mũi tên
  const toolsCollapsed = !!text && !toolsOpen;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <StatusBar style={statusBarStyle} />
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <IconButton icon="chevron-back" label="Quay lại" onPress={() => goBack()} />
        {info ? (
          <Pressable
            style={styles.headerUser}
            onPress={openHeader}
            accessibilityRole="button"
            accessibilityLabel={`${title}, ${info.is_group ? 'thông tin nhóm' : 'trang cá nhân'}`}
          >
            {info.is_group ? (
              <GroupAvatar uri={info.avatar_url} size={38} />
            ) : (
              other && <Avatar name={other.display_name} seed={other.username} uri={other.avatar_url} size={38} />
            )}
            <View style={styles.flexShrink}>
              <Text style={styles.headerName} numberOfLines={1}>
                {title}
              </Text>
              <Text style={styles.headerSub} numberOfLines={1}>
                {info.is_group ? `${info.members.length} thành viên` : `@${other?.username ?? ''}`}
              </Text>
            </View>
          </Pressable>
        ) : (
          <View style={styles.flex} />
        )}
        {infoState === 'error' && !info && <IconButton icon="refresh" label="Thử lại" onPress={retryLoad} />}
        <IconButton icon="image-outline" label="Hình nền chat" onPress={openBackgroundMenu} />
        {info && (info.is_group || other) && (
          <IconButton
            icon="information-circle-outline"
            label={info.is_group ? 'Thông tin nhóm' : 'Trang cá nhân'}
            onPress={openHeader}
          />
        )}
      </View>

      <View style={styles.body}>
        <ChatWallpaper uri={background} />
        {msgState === 'loading' ? (
          <ActivityIndicator color={colors.accent} style={styles.flex} />
        ) : removed ? (
          <EmptyState icon="chatbubble-ellipses-outline" title="Bạn không còn ở trong cuộc trò chuyện này" />
        ) : msgState === 'error' ? (
          <EmptyState
            icon="cloud-offline-outline"
            tone="danger"
            title="Không tải được tin nhắn"
            action={{ label: 'Thử lại', icon: 'refresh', onPress: retryLoad }}
          />
        ) : messages.length === 0 && !uploading ? (
          <Pressable style={styles.emptyWrap} onPress={dismissKeyboard} accessible={false}>
            <EmptyState
              icon="restaurant-outline"
              tone="caramel"
              title={info?.is_group ? 'Chưa có tin nhắn' : `Rủ ${title || 'bạn ấy'} đi ăn nhé`}
              compact
            />
            {/* Gợi ý mở lời */}
            {showComposer && (
              <View style={styles.starters}>
                <Chip leading={<Text style={styles.starterEmoji}>👋</Text>} label="Vẫy tay" onPress={() => sendQuick('👋')} />
                <Chip icon="restaurant" label="Rủ đi ăn" onPress={() => setPlaceOpen(true)} />
              </View>
            )}
          </Pressable>
        ) : (
          <FlatList
            data={messages}
            inverted
            keyExtractor={keyOf}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            onScrollBeginDrag={dismissKeyboard}
            ListHeaderComponent={listHeader}
            ListFooterComponent={listFooter}
            // Danh sách đảo ngược: "cuối" là phía trên cùng (tin cũ nhất) → tải thêm tin cũ hơn
            onEndReached={loadOlder}
            onEndReachedThreshold={0.3}
            renderItem={renderItem}
          />
        )}
      </View>

      {showComposer && mentionOptions.length > 0 && (
        <View style={styles.mentionPanel}>
          {mentionOptions.map((opt) => (
            <Pressable
              key={opt.key}
              style={({ pressed }) => [styles.mentionRow, pressed && styles.mentionRowPressed]}
              onPress={() => pickMention(opt)}
              accessibilityRole="button"
              accessibilityLabel={opt.all ? 'Nhắc cả nhóm' : `Nhắc ${opt.label}`}
            >
              <View style={[styles.mentionIcon, opt.all && styles.mentionIconAll]}>
                <Ionicons name={opt.all ? 'megaphone' : 'at'} size={16} color={opt.all ? colors.onAccent : colors.accent} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.mentionLabel} numberOfLines={1}>
                  {opt.label}
                </Text>
                {!!opt.sub && (
                  <Text style={styles.mentionSub} numberOfLines={1}>
                    {opt.sub}
                  </Text>
                )}
              </View>
            </Pressable>
          ))}
        </View>
      )}

      {/* Đang trả lời 1 tin */}
      {showComposer && replyTo && (
        <View style={styles.replyBar}>
          <Ionicons name="arrow-undo" size={18} color={colors.accent} />
          <View style={styles.flex}>
            <Text style={styles.replyBarName} numberOfLines={1}>
              Trả lời {replyTo.sender_id === meId ? 'chính mình' : (people.get(replyTo.sender_id)?.display_name ?? 'tin nhắn')}
            </Text>
            <Text style={styles.replyBarText} numberOfLines={1}>
              {previewText(replyTo)}
            </Text>
          </View>
          {!replyTo.deleted_at && replyTo.image_url && (
            <Image source={{ uri: replyTo.image_url }} style={styles.replyBarThumb} contentFit="cover" />
          )}
          <Pressable
            style={styles.replyClose}
            accessibilityRole="button"
            accessibilityLabel="Huỷ trả lời"
            onPress={() => setReplyTo(null)}
          >
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>
        </View>
      )}

      {/* Chat 1-1 với người không còn là bạn bè: thay ô nhập bằng 1 dòng + nút kết bạn */}
      {locked && (
        <View style={[styles.lockedBar, { paddingBottom: insets.bottom + 10 }]}>
          <Text style={styles.lockedText}>Không còn là bạn bè</Text>
          {other && (
            <Button
              label="Kết bạn"
              icon="person-add-outline"
              variant="soft"
              size="sm"
              onPress={() => router.push({ pathname: '/user/[id]', params: { id: other.id } })}
            />
          )}
        </View>
      )}

      {showComposer && (
        <View style={[styles.inputBar, { paddingBottom: keyboard.visible ? 8 : insets.bottom + 8 }]}>
          {toolsCollapsed ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Hiện nút gửi thêm, ảnh, camera"
              hitSlop={6}
              style={styles.toolBtn}
              onPress={() => setToolsOpen(true)}
            >
              <Ionicons name="chevron-forward-circle" size={28} color={colors.accent} />
            </Pressable>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Gửi thêm: quán, bảng tính tiền"
                hitSlop={6}
                style={styles.toolBtn}
                onPress={openAddMenu}
              >
                <Ionicons name="add-circle" size={27} color={colors.caramel} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Gửi ảnh từ thư viện"
                accessibilityState={{ disabled: uploading }}
                hitSlop={6}
                style={styles.toolBtn}
                onPress={() => sendPhoto('library')}
                disabled={uploading}
              >
                <Ionicons name="image" size={24} color={uploading ? colors.textMuted : colors.accent} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Chụp ảnh gửi"
                accessibilityState={{ disabled: uploading }}
                hitSlop={6}
                style={styles.toolBtn}
                onPress={() => sendPhoto('camera')}
                disabled={uploading}
              >
                <Ionicons name="camera" size={24} color={uploading ? colors.textMuted : colors.accent} />
              </Pressable>
            </>
          )}

          <View style={styles.inputWrap}>
            <TextInput
              ref={inputRef}
              style={styles.input}
              value={text}
              onChangeText={changeText}
              placeholder="Nhắn tin…"
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={1000}
            />
          </View>

          {hasText ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Gửi" style={styles.sendBtn} onPress={send}>
              <Ionicons name="send" size={18} color={colors.onAccent} />
            </Pressable>
          ) : (
            // Ô nhập trống → gửi nhanh emoji đã chọn (giữ lâu để đổi emoji)
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Gửi ${quickEmoji} (giữ để đổi emoji)`}
              style={({ pressed }) => [styles.quickBtn, pressed && styles.quickBtnPressed]}
              onPress={() => sendQuick(quickEmoji)}
              onLongPress={() => {
                Keyboard.dismiss();
                setQuickOpen(true);
              }}
              delayLongPress={350}
            >
              <Text style={styles.quickEmoji}>{quickEmoji}</Text>
            </Pressable>
          )}
        </View>
      )}

      {/* Chọn emoji cho nút gửi nhanh */}
      <Modal visible={quickOpen} transparent animationType="fade" onRequestClose={() => setQuickOpen(false)}>
        <Pressable style={styles.billBackdrop} onPress={() => setQuickOpen(false)}>
          <Pressable style={styles.billDialog} onPress={() => {}}>
            <Text style={styles.billDialogTitle}>Emoji gửi nhanh</Text>
            <View style={styles.quickRow}>
              {['😋', '👍', '❤️', '😂', '🔥', '😍', '🤤', '👏'].map((e) => (
                <Pressable
                  key={e}
                  accessibilityRole="button"
                  accessibilityLabel={e}
                  accessibilityState={{ selected: e === quickEmoji }}
                  style={[styles.quickChoice, e === quickEmoji && styles.quickChoiceOn]}
                  onPress={() => {
                    void setQuickEmoji(e);
                    setQuickOpen(false);
                  }}
                >
                  <Text style={styles.quickChoiceText}>{e}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              style={styles.billInput}
              placeholder="Emoji khác…"
              placeholderTextColor={colors.textMuted}
              onChangeText={(v) => {
                const e = firstEmoji(v);
                if (!e) return;
                void setQuickEmoji(e);
                setQuickOpen(false);
              }}
            />
            {quickEmoji !== DEFAULT_QUICK_EMOJI && (
              <Button
                label={`Đặt lại ${DEFAULT_QUICK_EMOJI}`}
                variant="ghost"
                size="sm"
                onPress={() => {
                  void setQuickEmoji(DEFAULT_QUICK_EMOJI);
                  setQuickOpen(false);
                }}
              />
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Chỉnh ảnh (bộ lọc, vẽ) trước khi gửi */}
      {editing && (
        <ChatPhotoEditor
          photo={editing}
          onCancel={() => setEditing(null)}
          onSend={async (edited) => {
            // Gửi lỗi → giữ khung chỉnh (bộ lọc, nét vẽ) để thử lại; lỗi đã được báo trong uploadPhoto
            if (!(await uploadPhoto(edited))) throw new Error('upload failed');
            setEditing(null);
          }}
        />
      )}

      <PlacePickerSheet
        visible={placeOpen}
        onClose={() => setPlaceOpen(false)}
        onSend={async (place, mode, note, inviteAt) => {
          if (!conversationId) return;
          try {
            const sent = await sendPlaceMessage(conversationId, place.id, mode, note, inviteAt);
            append(sent);
            if (sent && mode === 'invite' && meId) {
              // Người rủ cũng đi: tính vào "N người đi", quán vào Yêu thích như khi bấm "Đi"
              const mineGo: Vote = { message_id: sent.id, user_id: meId, choice: 'go' };
              votesRef.current = [...votesRef.current, mineGo];
              setVotes(votesRef.current);
              castVote(sent.id, 'go', null)
                .then(() => markMustTryAdded(place.id))
                .catch(() => {
                  const without = votesRef.current.filter((v) => v !== mineGo);
                  votesRef.current = without;
                  setVotes(without);
                });
            }
            if (inviteAt && sent) {
              scheduleInviteReminder({ messageId: sent.id, conversationId, placeName: place.name, at: inviteAt });
            }
          } catch (e: any) {
            appAlert('Không gửi được', friendlyError(e));
            throw e;
          }
        }}
      />

      {/* Đặt tên bảng tính tiền */}
      <Modal
        visible={billTitleOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setBillTitleOpen(false);
          setBillRenameId(null);
        }}
      >
        <View style={styles.billBackdrop}>
          <View style={styles.billDialog}>
            <Text style={styles.billDialogTitle}>{billRenameId ? 'Đổi tên bảng' : 'Bảng tính tiền mới'}</Text>
            <TextInput
              style={styles.billInput}
              value={billTitle}
              onChangeText={setBillTitle}
              placeholder="Tên bảng"
              placeholderTextColor={colors.textMuted}
              maxLength={60}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={submitBillTitle}
            />
            <View style={styles.billActions}>
              <Button
                label="Huỷ"
                variant="ghost"
                disabled={billCreating}
                onPress={() => {
                  setBillTitleOpen(false);
                  setBillRenameId(null);
                }}
              />
              <Button label={billRenameId ? 'Lưu' : 'Tạo bảng'} loading={billCreating} onPress={submitBillTitle} />
            </View>
          </View>
        </View>
      </Modal>

      {billSheet && (
        <BillItemSheet
          key={billSheet.item?.id ?? `new-${billSheet.messageId}`}
          people={activePeople}
          item={billSheet.item}
          onClose={() => setBillSheet(null)}
          onSave={async (input: BillItemInput) => {
            if (billSheet.item) await updateBillItem(billSheet.item.id, input);
            else await addBillItem(billSheet.messageId, input);
            await loadBills(messagesRef.current.filter((m) => m.id === billSheet.messageId));
          }}
          onDelete={
            billSheet.item
              ? async () => {
                  await deleteBillItem(billSheet.item!.id);
                  await loadBills(messagesRef.current.filter((m) => m.id === billSheet.messageId));
                }
              : undefined
          }
        />
      )}

      {/* Minigame vòng quay */}
      {wheelCreate && (
        <WheelCreateDialog
          mode={wheelCreate}
          meId={meId}
          people={activePeople}
          onClose={() => setWheelCreate(null)}
          onCreate={(wheelTitle, picked) => createWheelGame(wheelCreate, wheelTitle, picked)}
        />
      )}
      {openWheel && (
        <WheelSheet
          key={openWheel.game.id}
          game={openWheel.game}
          entries={openWheel.entries}
          title={messages.find((m) => m.id === wheelOpenMsg)?.body ?? WHEEL_MODES[openWheel.game.mode].defaultTitle}
          meId={meId}
          canManage={info?.members.find((m) => m.user_id === meId)?.role === 'admin'}
          people={people}
          onClose={() => setWheelOpenMsg(null)}
          onChanged={() => reloadWheelOf(openWheel.game.message_id)}
        />
      )}

      {/* Xem ảnh toàn màn hình (chụm 2 ngón để zoom) */}
      <PhotoViewer
        photos={viewer ? [{ id: viewer, image_url: viewer }] : []}
        index={viewer ? 0 : null}
        onClose={() => setViewer(null)}
        footer={(p) => <SaveImageButton key={p.id} url={p.image_url} />}
      />

      {/* Giữ lâu 1 tin: thả cảm xúc + các hành động */}
      <MessageActions menu={menu} onClose={closeMenu} />

      {/* Ai đã thả cảm xúc lên 1 tin */}
      <MessageReactionsSheet
        reactions={reactionSheetFor ? (reactions.get(reactionSheetFor) ?? NO_REACTIONS) : null}
        people={people}
        meId={meId}
        onRemoveMine={() => {
          if (reactionSheetFor) void setMyReaction(reactionSheetFor, null);
        }}
        onClose={closeReactionSheet}
      />

      {forwarding && <ForwardSheet message={forwarding} onClose={() => setForwarding(null)} />}
    </KeyboardAvoidingView>
  );
}

type RowActions = {
  reply: (m: Message) => void;
  menu: (m: Message, mine: boolean) => void;
  vote: (messageId: string, choice: 'go' | 'no') => void;
  openImage: (url: string) => void;
  openBill: (messageId: string, item?: BillItem) => void;
  togglePaid: (item: BillItem) => void;
  renameBill: (m: Message) => void;
  openWheel: (messageId: string) => void;
  retryWheels: () => void;
  /** Bấm viên cảm xúc dưới tin → xem ai đã thả */
  showReactions: (messageId: string) => void;
};

type RowProps = {
  item: Message;
  older: Message | undefined;
  newer: Message | undefined;
  mine: boolean;
  meId: string | undefined;
  isGroup: boolean;
  /** Tin vừa gửi / vừa nhận → hiện dần lên */
  fresh: boolean;
  seen: SeenState | null;
  sender: Person | null;
  people: Map<string, Person>;
  votes: Vote[];
  reactions: MessageReaction[];
  billItems: BillItem[];
  wheel: { game: WheelGame; entries: WheelEntry[] } | undefined;
  wheelFailed: boolean;
  mentionRe: RegExp | null;
  actions: RowActions;
};

/** 1 dòng tin nhắn. memo: gõ chữ ở ô nhập (màn chat vẽ lại) không vẽ lại các tin đang hiện */
const MessageRow = memo(function MessageRow({
  item,
  older,
  newer,
  mine,
  meId,
  isGroup,
  fresh,
  seen,
  sender,
  people,
  votes,
  reactions,
  billItems,
  wheel,
  wheelFailed,
  mentionRe,
  actions,
}: RowProps) {
  const newDay = !older || !sameDay(older, item);
  const withOlder = !newDay && sameGroup(older, item);
  const withNewer = !!newer && sameDay(item, newer) && sameGroup(item, newer);
  return (
    <Animated.View entering={fresh ? FadeIn.duration(220) : undefined} style={withOlder ? styles.itemTight : styles.item}>
      {newDay && (
        <View style={styles.daySep}>
          <Text style={styles.daySepText}>{dayLabel(item.created_at)}</Text>
        </View>
      )}
      <SwipeToReply onReply={() => actions.reply(item)} enabled={!item.pending && !item.deleted_at}>
        <Bubble
          message={item}
          mine={mine}
          meId={meId}
          sender={sender}
          showName={isGroup && !mine && !withOlder}
          showAvatar={!mine && !withNewer}
          showTime={!withNewer}
          joinAbove={withOlder && hasBubble(older) && hasBubble(item)}
          joinBelow={withNewer && hasBubble(item) && hasBubble(newer)}
          seen={seen}
          isGroup={isGroup}
          votes={votes}
          people={people}
          reactions={reactions}
          billItems={billItems}
          wheelGame={wheel?.game}
          wheelEntries={wheel?.entries ?? NO_ENTRIES}
          wheelFailed={wheelFailed}
          onWheelRetry={actions.retryWheels}
          onWheelOpen={() => actions.openWheel(item.id)}
          mentionRe={mentionRe}
          onOpenImage={actions.openImage}
          onVote={(choice) => actions.vote(item.id, choice)}
          onBillAdd={() => actions.openBill(item.id)}
          onBillEdit={(bi) => actions.openBill(item.id, bi)}
          onBillTogglePaid={actions.togglePaid}
          onBillRename={() => actions.renameBill(item)}
          onLongPress={() => actions.menu(item, mine)}
          onShowReactions={() => actions.showReactions(item.id)}
        />
      </SwipeToReply>
    </Animated.View>
  );
});

const escapeRegExp = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Biểu thức tìm "@all" và "@Tên thành viên" (tên dài trước để "@An Nhiên" không bị cắt thành "@An") */
function mentionRegex(names: string[]) {
  const alternatives = ['all', ...[...names].sort((a, b) => b.length - a.length).map(escapeRegExp)];
  return new RegExp(`(@(?:${alternatives.join('|')}))(?=$|[\\s.,!?;:])`, 'g');
}

/** Tô đậm "@all" và "@Tên thành viên" trong nội dung tin nhắn (re = null: chat 1-1, không tô) */
function renderWithMentions(body: string, re: RegExp | null, mine: boolean) {
  if (!re || !body.includes('@')) return body;
  const parts = body.split(re);
  if (parts.length === 1) return body;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <Text key={i} style={mine ? styles.mentionMine : styles.mention}>
        {part}
      </Text>
    ) : (
      part
    )
  );
}

/** Dưới tin mới nhất của mình: "Đã gửi" → "Đã xem" (1-1) / avatar những người đã xem (nhóm) */
function SeenRow({ state, isGroup }: { state: SeenState; isGroup: boolean }) {
  if (!state.seen) {
    return (
      <View style={styles.seenRow}>
        <Ionicons name={state.sending ? 'time-outline' : 'checkmark'} size={14} color={colors.textMuted} />
        <Text style={styles.seenText}>{state.sending ? 'Đang gửi…' : 'Đã gửi'}</Text>
      </View>
    );
  }
  if (!isGroup) {
    return (
      <View style={styles.seenRow}>
        <Ionicons name="checkmark-done" size={14} color={colors.accentText} />
        <Text style={[styles.seenText, styles.seenTextOn]}>Đã xem</Text>
      </View>
    );
  }
  const shown = state.readers.slice(0, 5);
  const more = state.readers.length - shown.length;
  return (
    <View
      style={styles.seenRow}
      accessible
      accessibilityLabel={`Đã xem: ${state.readers.map((p) => p.display_name).join(', ')}`}
    >
      {shown.map((p) => (
        <Avatar key={p.id} name={p.display_name} seed={p.username} uri={p.avatar_url} size={16} />
      ))}
      {more > 0 && <Text style={styles.seenText}>+{more}</Text>}
    </View>
  );
}

function Bubble({
  message,
  mine,
  meId,
  sender,
  showName,
  showAvatar,
  showTime,
  joinAbove,
  joinBelow,
  seen,
  isGroup,
  votes,
  people,
  reactions,
  billItems,
  wheelGame,
  wheelEntries,
  wheelFailed,
  onWheelRetry,
  onWheelOpen,
  mentionRe,
  onOpenImage,
  onVote,
  onBillAdd,
  onBillEdit,
  onBillTogglePaid,
  onBillRename,
  onLongPress,
  onShowReactions,
}: {
  message: Message;
  mine: boolean;
  meId: string | undefined;
  /** Người gửi (tin của người khác) */
  sender: Person | null;
  /** Tên người gửi phía trên tin đầu của 1 cụm (chat nhóm) */
  showName: boolean;
  /** Avatar cạnh tin cuối của 1 cụm */
  showAvatar: boolean;
  /** Giờ ở tin cuối của mỗi cụm */
  showTime: boolean;
  /** Nối liền với bong bóng phía trên / phía dưới (cùng cụm) → bo góc nhỏ lại */
  joinAbove: boolean;
  joinBelow: boolean;
  /** Chỉ có ở tin mới nhất nếu là tin của mình */
  seen: SeenState | null;
  isGroup: boolean;
  votes: Vote[];
  people: Map<string, Person>;
  /** Cảm xúc trên tin này */
  reactions: MessageReaction[];
  billItems: BillItem[];
  wheelGame: WheelGame | undefined;
  /** Ô của vòng quay này */
  wheelEntries: WheelEntry[];
  /** Tải vòng quay bị lỗi → thẻ hiện nút thử lại */
  wheelFailed: boolean;
  onWheelRetry: () => void;
  onWheelOpen: () => void;
  mentionRe: RegExp | null;
  onOpenImage: (uri: string) => void;
  onVote: (choice: 'go' | 'no') => void;
  onBillAdd: () => void;
  onBillEdit: (item: BillItem) => void;
  onBillTogglePaid: (item: BillItem) => void;
  onBillRename: () => void;
  /** Giữ lâu 1 tin (mọi loại) → menu cảm xúc, trả lời, sao chép, chuyển tiếp, thu hồi, báo cáo */
  onLongPress: () => void;
  /** Bấm viên cảm xúc dưới tin */
  onShowReactions: () => void;
}) {
  const time = clock(message.created_at);

  // Đã thu hồi: chỉ còn 1 bong bóng chữ nghiêng nhạt (không thẻ, không cảm xúc, không menu).
  // Xét trước kind / body: server đổi tin đã thu hồi thành tin chữ "Tin nhắn đã thu hồi" (cho bản app cũ đọc được)
  if (message.deleted_at) {
    return (
      <View style={[styles.msgRow, mine ? styles.rowMine : styles.rowTheirs, mine ? styles.rowBubbleMine : styles.rowBubbleTheirs]}>
        {!mine && (
          <View style={styles.avatarSlot}>
            {showAvatar && sender && (
              <Avatar name={sender.display_name} seed={sender.username} uri={sender.avatar_url} size={28} />
            )}
          </View>
        )}
        <View style={[styles.msgCol, mine ? styles.colMine : styles.colTheirs]}>
          {showName && sender && (
            <Text style={styles.senderName} numberOfLines={1}>
              {sender.display_name}
            </Text>
          )}
          <View
            style={[styles.bubble, styles.bubbleDeleted, corners(mine, joinAbove, joinBelow)]}
            accessible
            accessibilityLabel={showTime ? `${UNSENT_TEXT}, ${time}` : UNSENT_TEXT}
          >
            <Text style={styles.deletedText}>{UNSENT_TEXT}</Text>
          </View>
          {showTime && <Text style={styles.time}>{time}</Text>}
          {seen && <SeenRow state={seen} isGroup={isGroup} />}
        </View>
      </View>
    );
  }

  const replyPhoto = message.post?.thumb_url ?? message.post?.image_url;
  const isBill = message.kind === 'bill';
  const isWheel = message.kind === 'wheel';
  const isCard = isBill || isWheel || message.kind === 'place' || message.kind === 'invite';
  const bigEmoji = !message.image_url && !isCard && isBigEmoji(message.body);
  const textBubble = !isCard && !bigEmoji && !!message.body;
  // Giờ nằm gọn trong bong bóng chữ; thẻ / ảnh không chú thích / emoji to thì giờ nằm bên dưới
  const timeInside = showTime && textBubble;
  const timeBelow = showTime && !textBubble;
  const replyGone = !!message.reply?.deleted_at;

  return (
    <View
      style={[
        styles.msgRow,
        mine ? styles.rowMine : styles.rowTheirs,
        isCard ? styles.rowCard : mine ? styles.rowBubbleMine : styles.rowBubbleTheirs,
      ]}
    >
      {!mine && (
        <View style={styles.avatarSlot}>
          {showAvatar && sender && (
            <Avatar name={sender.display_name} seed={sender.username} uri={sender.avatar_url} size={28} />
          )}
        </View>
      )}

      <View style={[styles.msgCol, mine ? styles.colMine : styles.colTheirs]}>
        {showName && sender && (
          <Text style={styles.senderName} numberOfLines={1}>
            {sender.display_name}
          </Text>
        )}

        {message.reply && (
          <View style={[styles.quote, mine ? styles.right : styles.left]}>
            <View style={styles.quoteBar} />
            <View style={styles.quoteBody}>
              <Text style={styles.quoteName} numberOfLines={1}>
                {message.reply.sender?.id === meId ? 'Bạn' : (message.reply.sender?.display_name ?? 'Tin nhắn')}
              </Text>
              <Text style={[styles.quoteText, replyGone && styles.quoteTextGone]} numberOfLines={2}>
                {previewText(message.reply)}
              </Text>
            </View>
            {message.reply.image_url && !replyGone && (
              <Image source={{ uri: message.reply.image_url }} style={styles.quoteThumb} contentFit="cover" />
            )}
          </View>
        )}

        {message.post_id && (
          <View style={[styles.replyTo, mine ? styles.right : styles.left]}>
            <Text style={styles.replyLabel}>{mine ? 'Bạn đã trả lời ảnh' : 'Đã trả lời ảnh'}</Text>
            {replyPhoto && message.post ? (
              <Pressable onPress={() => onOpenImage(message.post!.image_url)}>
                <Image source={{ uri: replyPhoto }} style={styles.replyPhoto} contentFit="cover" />
              </Pressable>
            ) : (
              <View style={[styles.replyPhoto, styles.replyGone]}>
                <Ionicons name="image-outline" size={20} color={colors.textMuted} />
              </View>
            )}
          </View>
        )}

        {isWheel ? (
          <WheelMessageCard
            title={message.body}
            game={wheelGame}
            entries={wheelEntries}
            mine={mine}
            meId={meId}
            onOpen={onWheelOpen}
            failed={wheelFailed}
            onRetry={onWheelRetry}
            onLongPress={onLongPress}
          />
        ) : isBill ? (
          // Giữ lâu phần không bấm được của thẻ → menu tin nhắn (trả lời, báo cáo)
          <Pressable onLongPress={onLongPress} delayLongPress={350} accessible={false}>
            <BillMessageCard
              title={message.body}
              items={billItems}
              mine={mine}
              meId={meId}
              isBillOwner={mine}
              ownerId={message.sender_id}
              ownerName={message.sender?.display_name ?? null}
              messageId={message.id}
              onAdd={onBillAdd}
              onEdit={onBillEdit}
              onTogglePaid={onBillTogglePaid}
              onRename={onBillRename}
            />
          </Pressable>
        ) : isCard ? (
          <Pressable onLongPress={onLongPress} delayLongPress={350} accessible={false}>
            <PlaceMessageCard
              kind={message.kind as 'place' | 'invite'}
              place={message.place}
              note={message.body}
              mine={mine}
              meId={meId}
              votes={votes}
              people={people}
              inviteAt={message.invite_at ?? null}
              senderRating={message.place_rating ?? null}
              onVote={onVote}
            />
          </Pressable>
        ) : (
          <>
            {message.image_url && (
              <Pressable
                accessibilityRole="imagebutton"
                accessibilityLabel="Xem ảnh"
                onPress={() => onOpenImage(message.image_url!)}
                onLongPress={onLongPress}
              >
                <Image
                  source={{ uri: message.image_url }}
                  // Ảnh có chú thích → nối liền với bong bóng chữ bên dưới; khung theo tỉ lệ ảnh (nếu biết)
                  style={[styles.photoMsg, photoBox(message.image_url), corners(mine, joinAbove, joinBelow || textBubble)]}
                  contentFit="cover"
                  transition={150}
                />
              </Pressable>
            )}

            {bigEmoji ? (
              <Text style={styles.bigEmoji} onLongPress={onLongPress}>
                {message.body}
              </Text>
            ) : message.body ? (
              <Pressable
                style={[
                  styles.bubble,
                  mine ? styles.bubbleMine : styles.bubbleTheirs,
                  corners(mine, joinAbove || !!message.image_url, joinBelow),
                ]}
                onLongPress={onLongPress}
                accessibilityLabel={showTime ? `${message.body}, ${time}` : message.body}
              >
                <Text style={[styles.bubbleText, mine && styles.bubbleTextMine]}>
                  {renderWithMentions(message.body, mentionRe, mine)}
                </Text>
                {/* Giờ gửi: chữ nhỏ, nằm hàng dưới, góc phải bong bóng */}
                {timeInside && (
                  <Text style={[styles.timeInline, mine && styles.timeInlineMine]}>{time}</Text>
                )}
              </Pressable>
            ) : null}
          </>
        )}

        {!message.pending && (
          <ReactionPill reactions={reactions} meId={meId} mine={mine} onPress={onShowReactions} />
        )}
        {timeBelow && <Text style={styles.time}>{time}</Text>}
        {seen && <SeenRow state={seen} isGroup={isGroup} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.bg,
  },
  headerUser: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  // Vùng tin nhắn: nền hoạ tiết nằm dưới danh sách
  body: { flex: 1 },
  mention: { color: colors.accent, fontWeight: '800' },
  mentionMine: { color: colors.caramelSoft, fontWeight: '800' },
  mentionPanel: {
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingVertical: 4,
  },
  mentionRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  mentionRowPressed: { backgroundColor: colors.surfaceHigh },
  mentionIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mentionIconAll: { backgroundColor: colors.caramel },
  mentionLabel: { color: colors.text, fontWeight: '800', fontSize: 15 },
  mentionSub: { color: colors.textMuted, fontSize: 12 },
  billBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: 24 },
  billDialog: {
    backgroundColor: colors.bg,
    borderRadius: 24,
    padding: 20,
    gap: 14,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  billDialogTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  billInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 15,
  },
  billActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  senderName: { color: colors.textMuted, fontSize: 12, fontWeight: '700', marginLeft: 12, marginBottom: 2 },
  headerName: { color: colors.text, fontWeight: '800', fontSize: 16 },
  headerSub: { color: colors.textMuted, fontSize: 12 },
  list: { paddingHorizontal: 16, paddingVertical: 12, flexGrow: 1 },
  item: { marginTop: 12 },
  itemTight: { marginTop: 2 },
  daySep: { alignSelf: 'center', marginTop: 6, marginBottom: 12 },
  daySepText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
    backgroundColor: colors.surfaceHigh,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: 'hidden',
  },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  // 1 tin = [avatar] + cột nội dung; avatar chỉ hiện ở tin cuối của cụm nhưng luôn chừa chỗ để các tin thẳng hàng
  msgRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  rowMine: { alignSelf: 'flex-end' },
  rowTheirs: { alignSelf: 'flex-start' },
  rowBubbleMine: { maxWidth: '80%' },
  rowBubbleTheirs: { maxWidth: '86%' },
  rowCard: { maxWidth: '94%' },
  avatarSlot: { width: 28 },
  msgCol: { flexShrink: 1, gap: 2 },
  colMine: { alignItems: 'flex-end' },
  colTheirs: { alignItems: 'flex-start' },
  left: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  right: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  replyTo: { gap: 4 },
  replyLabel: { color: colors.textMuted, fontSize: 12 },
  replyPhoto: { width: 120, height: 120, borderRadius: 18, backgroundColor: colors.surfaceHigh },
  replyGone: { alignItems: 'center', justifyContent: 'center' },
  photoMsg: { width: PHOTO_W, height: PHOTO_W, borderRadius: R, backgroundColor: colors.surfaceHigh },
  uploading: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  uploadingText: { color: colors.textMuted, fontSize: 13 },
  bubble: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: R },
  bubbleMine: { backgroundColor: colors.accent },
  bubbleTheirs: { backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  bubbleText: { color: colors.text, fontSize: 15, lineHeight: 21 },
  bubbleTextMine: { color: colors.onAccent },
  // Tin đã thu hồi: viền mảnh, chữ nghiêng nhạt (giống nhau cho tin của mình và của người khác)
  bubbleDeleted: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border },
  deletedText: { color: colors.textMuted, fontSize: 14, lineHeight: 20, fontStyle: 'italic' },
  bigEmoji: { fontSize: 44, lineHeight: 54 },
  time: { color: colors.textMuted, fontSize: 12, marginHorizontal: 6, marginTop: 2 },
  // Giờ trong bong bóng: chữ trong suốt giữ chỗ + giờ thật đặt ở góc dưới bên phải
  timeInline: { alignSelf: 'flex-end', fontSize: 10, lineHeight: 12, marginTop: 2, color: colors.textMuted },
  timeInlineMine: { color: colors.onAccent, opacity: 0.75 },
  seenRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3, marginRight: 4 },
  seenText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  seenTextOn: { color: colors.accentText },
  // Màn chat trống: gợi ý mở lời
  starters: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10, marginTop: -12 },
  starterEmoji: { fontSize: 14, lineHeight: 18 },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    paddingHorizontal: 10,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  toolBtn: { width: 36, height: 46, alignItems: 'center', justifyContent: 'center' },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 23,
    paddingLeft: 14,
    paddingRight: 10,
    paddingVertical: 10,
    marginHorizontal: 4,
  },
  input: { flex: 1, color: colors.text, fontSize: 15, maxHeight: 110, padding: 0 },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickBtn: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  quickBtnPressed: { backgroundColor: colors.caramelSoft },
  quickEmoji: { fontSize: 28, lineHeight: 34 },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  replyBarName: { color: colors.accentText, fontWeight: '800', fontSize: 13 },
  replyBarText: { color: colors.textMuted, fontSize: 13 },
  replyBarThumb: { width: 36, height: 36, borderRadius: 8, backgroundColor: colors.surfaceHigh },
  replyClose: { width: 44, height: 44, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
  // Chat 1-1 không còn là bạn bè: thay cho ô nhập
  lockedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  lockedText: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  olderLoader: { marginVertical: 16 },
  olderRetry: { alignSelf: 'center', marginVertical: 8 },
  quote: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
    maxWidth: 260,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: colors.surfaceHigh,
  },
  quoteBar: { width: 3, borderRadius: 2, backgroundColor: colors.accent },
  quoteBody: { flexShrink: 1, gap: 1 },
  quoteName: { color: colors.accentText, fontWeight: '800', fontSize: 12 },
  quoteText: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  quoteTextGone: { fontStyle: 'italic' },
  quoteThumb: { width: 36, height: 36, borderRadius: 8, alignSelf: 'center', backgroundColor: colors.surface },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickChoice: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  quickChoiceOn: { borderColor: colors.accent },
  quickChoiceText: { fontSize: 26, lineHeight: 32 },
});
