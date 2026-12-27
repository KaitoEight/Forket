import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

// Tuỳ chọn chat lưu trên máy (không cần server): emoji gửi nhanh + hình nền từng cuộc trò chuyện.

export const DEFAULT_QUICK_EMOJI = '😋';
const QUICK_KEY = 'chat:quick-emoji';
const bgKey = (conversationId: string) => `chat:bg:${conversationId}`;

const quickListeners = new Set<(emoji: string) => void>();
let quickCache: string | null = null;

async function readQuick() {
  if (quickCache) return quickCache;
  quickCache = (await AsyncStorage.getItem(QUICK_KEY).catch(() => null)) || DEFAULT_QUICK_EMOJI;
  return quickCache;
}

/** Emoji của nút gửi nhanh trong chat (mặc định 😋); đổi được bằng cách giữ lâu nút */
export function useQuickEmoji() {
  const [emoji, setEmoji] = useState(quickCache ?? DEFAULT_QUICK_EMOJI);
  useEffect(() => {
    let active = true;
    readQuick().then((e) => active && setEmoji(e));
    quickListeners.add(setEmoji);
    return () => {
      active = false;
      quickListeners.delete(setEmoji);
    };
  }, []);
  return emoji;
}

export async function setQuickEmoji(emoji: string) {
  quickCache = emoji;
  quickListeners.forEach((l) => l(emoji));
  await AsyncStorage.setItem(QUICK_KEY, emoji).catch(() => {});
}

// Emoji đầu tiên trong chuỗi người dùng gõ (kể cả emoji ghép như 👨‍🍳, 👍🏽, ❤️)
const FIRST_EMOJI = (() => {
  try {
    return new RegExp('\\p{Extended_Pictographic}(?:\\ufe0f|\\p{Emoji_Modifier}|\\u200d\\p{Extended_Pictographic})*', 'u');
  } catch {
    return null;
  }
})();

export function firstEmoji(text: string): string | null {
  if (!FIRST_EMOJI) return text.trim().slice(0, 2) || null;
  return text.match(FIRST_EMOJI)?.[0] ?? null;
}

// ---------- Hình nền chat ----------

const bgListeners = new Set<(conversationId: string, uri: string | null) => void>();

export async function loadChatBackground(conversationId: string): Promise<string | null> {
  const uri = await AsyncStorage.getItem(bgKey(conversationId)).catch(() => null);
  if (!uri) return null;
  // Bản cũ trên web lưu link blob: (đã chết sau khi tải lại trang) → coi như chưa đặt
  if (Platform.OS === 'web') return uri.startsWith('blob:') ? null : uri;
  // File có thể đã bị hệ điều hành dọn → coi như chưa đặt
  try {
    if (!new File(uri).exists) return null;
  } catch {
    return null;
  }
  return uri;
}

/** Hình nền của 1 cuộc trò chuyện (null = nền hoạ tiết mặc định); tự cập nhật khi đổi */
export function useChatBackground(conversationId: string | undefined) {
  const [bg, setBg] = useState<string | null>(null);
  useEffect(() => {
    if (!conversationId) return;
    let active = true;
    loadChatBackground(conversationId).then((u) => active && setBg(u));
    const listener = (id: string, uri: string | null) => id === conversationId && setBg(uri);
    bgListeners.add(listener);
    return () => {
      active = false;
      bgListeners.delete(listener);
    };
  }, [conversationId]);
  return bg;
}

/** Chiều ngang tối đa của hình nền lưu trên web (localStorage chỉ khoảng 5 MB, dùng chung với phiên đăng nhập) */
const WEB_BG_WIDTH = 720;
/** Web: giữ tối đa chừng này hình nền (mỗi ảnh ~100–300 KB); đặt thêm thì bỏ ảnh đặt lâu nhất */
const WEB_BG_MAX = 3;
/** Web: id các cuộc trò chuyện có hình nền, đặt lâu nhất trước (khác tiền tố chat:bg: để không lẫn với ảnh) */
const WEB_BG_ORDER = 'chat:bg-order';
const BG_PREFIX = 'chat:bg:';

/**
 * Web: ảnh chọn từ máy là link blob: — tải lại trang là mất. Thu nhỏ rồi lưu thẳng nội dung ảnh (data: URI).
 */
async function webBackgroundUri(sourceUri: string, width?: number) {
  let context = ImageManipulator.manipulate(sourceUri);
  if (!width || width > WEB_BG_WIDTH) context = context.resize({ width: WEB_BG_WIDTH });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.6, base64: true });
  if (!saved.base64) throw new Error('Không đọc được ảnh.');
  return `data:image/jpeg;base64,${saved.base64}`;
}

/** Web: id các cuộc trò chuyện đang có hình nền, đặt lâu nhất trước (ảnh lưu từ bản app cũ, chưa có thứ tự → coi là lâu nhất) */
async function webBackgroundIds(): Promise<string[]> {
  const [raw, keys] = await Promise.all([
    AsyncStorage.getItem(WEB_BG_ORDER).catch(() => null),
    AsyncStorage.getAllKeys().catch((): readonly string[] => []),
  ]);
  let order: string[] = [];
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) order = parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    // thứ tự hỏng → coi như chưa có
  }
  const stored = new Set(keys.filter((k) => k.startsWith(BG_PREFIX)).map((k) => k.slice(BG_PREFIX.length)));
  return [...[...stored].filter((id) => !order.includes(id)), ...order.filter((id) => stored.has(id))];
}

async function dropWebBackground(conversationId: string) {
  await AsyncStorage.removeItem(bgKey(conversationId)).catch(() => {});
  bgListeners.forEach((l) => l(conversationId, null));
}

/** Web: lưu ảnh, bỏ bớt ảnh đặt lâu nhất cho đủ chỗ (tối đa WEB_BG_MAX; localStorage đầy → bỏ tiếp rồi thử lại) */
async function saveWebBackground(conversationId: string, dataUri: string) {
  const others = (await webBackgroundIds()).filter((id) => id !== conversationId);
  while (others.length >= WEB_BG_MAX) await dropWebBackground(others.shift()!);
  for (;;) {
    try {
      await AsyncStorage.setItem(bgKey(conversationId), dataUri);
      break;
    } catch (e) {
      const oldest = others.shift();
      if (!oldest) throw e;
      await dropWebBackground(oldest);
    }
  }
  await AsyncStorage.setItem(WEB_BG_ORDER, JSON.stringify([...others, conversationId])).catch(() => {});
}

/** Chép ảnh vào thư mục lưu lâu dài của app (ảnh chọn từ thư viện / camera nằm trong cache, sẽ bị dọn) rồi đặt làm nền */
export async function setChatBackground(conversationId: string, sourceUri: string, width?: number) {
  if (Platform.OS === 'web') {
    const dataUri = await webBackgroundUri(sourceUri, width);
    await saveWebBackground(conversationId, dataUri);
    bgListeners.forEach((l) => l(conversationId, dataUri));
    return;
  }
  const dir = new Directory(Paths.document, 'chat-backgrounds');
  if (!dir.exists) dir.create();
  const previous = await AsyncStorage.getItem(bgKey(conversationId)).catch(() => null);
  const target = new File(dir, `${conversationId}-${Date.now()}.jpg`);
  new File(sourceUri).copy(target);
  const stored = target.uri;
  if (previous) {
    try {
      const old = new File(previous);
      if (old.exists) old.delete();
    } catch {
      // file cũ không xoá được → bỏ qua
    }
  }
  await AsyncStorage.setItem(bgKey(conversationId), stored);
  bgListeners.forEach((l) => l(conversationId, stored));
}

export async function clearChatBackground(conversationId: string) {
  const previous = await AsyncStorage.getItem(bgKey(conversationId)).catch(() => null);
  await AsyncStorage.removeItem(bgKey(conversationId)).catch(() => {});
  if (Platform.OS === 'web') {
    const ids = await webBackgroundIds();
    await AsyncStorage.setItem(WEB_BG_ORDER, JSON.stringify(ids)).catch(() => {});
  } else if (previous) {
    try {
      const old = new File(previous);
      if (old.exists) old.delete();
    } catch {
      // bỏ qua
    }
  }
  bgListeners.forEach((l) => l(conversationId, null));
}
