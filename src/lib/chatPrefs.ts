import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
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
  // File có thể đã bị hệ điều hành dọn → coi như chưa đặt
  if (Platform.OS !== 'web') {
    try {
      if (!new File(uri).exists) return null;
    } catch {
      return null;
    }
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

/** Chép ảnh vào thư mục lưu lâu dài của app (ảnh chọn từ thư viện / camera nằm trong cache, sẽ bị dọn) rồi đặt làm nền */
export async function setChatBackground(conversationId: string, sourceUri: string) {
  let stored = sourceUri;
  if (Platform.OS !== 'web') {
    const dir = new Directory(Paths.document, 'chat-backgrounds');
    if (!dir.exists) dir.create();
    const previous = await AsyncStorage.getItem(bgKey(conversationId)).catch(() => null);
    const target = new File(dir, `${conversationId}-${Date.now()}.jpg`);
    new File(sourceUri).copy(target);
    stored = target.uri;
    if (previous) {
      try {
        const old = new File(previous);
        if (old.exists) old.delete();
      } catch {
        // file cũ không xoá được → bỏ qua
      }
    }
  }
  await AsyncStorage.setItem(bgKey(conversationId), stored);
  bgListeners.forEach((l) => l(conversationId, stored));
}

export async function clearChatBackground(conversationId: string) {
  const previous = await AsyncStorage.getItem(bgKey(conversationId)).catch(() => null);
  await AsyncStorage.removeItem(bgKey(conversationId)).catch(() => {});
  if (previous && Platform.OS !== 'web') {
    try {
      const old = new File(previous);
      if (old.exists) old.delete();
    } catch {
      // bỏ qua
    }
  }
  bgListeners.forEach((l) => l(conversationId, null));
}
