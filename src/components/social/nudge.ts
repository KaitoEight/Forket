import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, Vibration } from 'react-native';

import { appAlert } from '@/lib/appAlert';
import { nudgeFriend } from '@/services/friendService';

// Nhớ trên máy ai đã được nhắc trong 24 giờ qua (server cũng chặn), để nút hiện sẵn "Đã nhắc"
const DAY_MS = 24 * 60 * 60 * 1000;
const keyFor = (meId: string) => `forket.nudged.${meId}`;
const caches = new Map<string, Record<string, number>>();

async function read(meId: string) {
  const cached = caches.get(meId);
  if (cached) return cached;
  let map: Record<string, number> = {};
  try {
    const raw = await AsyncStorage.getItem(keyFor(meId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (parsed && typeof parsed === 'object') map = parsed as Record<string, number>;
  } catch {}
  caches.set(meId, map);
  return map;
}

export async function nudgedRecently(meId: string, userId: string) {
  const at = (await read(meId))[userId];
  return typeof at === 'number' && Date.now() - at < DAY_MS;
}

/** Những người đã được nhắc trong 24 giờ qua */
export async function nudgedIds(meId: string): Promise<string[]> {
  const map = await read(meId);
  const now = Date.now();
  return Object.entries(map)
    .filter(([, at]) => typeof at === 'number' && now - at < DAY_MS)
    .map(([id]) => id);
}

async function remember(meId: string, userId: string) {
  const map = await read(meId);
  const now = Date.now();
  const next: Record<string, number> = {};
  for (const [id, at] of Object.entries(map)) if (now - at < DAY_MS) next[id] = at;
  next[userId] = now;
  caches.set(meId, next);
  await AsyncStorage.setItem(keyFor(meId), JSON.stringify(next)).catch(() => {});
}

export type NudgeOutcome = 'sent' | 'limit' | 'unavailable' | 'failed';

/** Gửi lời nhắc đăng món: rung nhẹ khi xong; đã nhắc hôm nay / lỗi thì báo (chỉ tiêu đề). */
export async function sendNudge(meId: string, userId: string): Promise<NudgeOutcome> {
  try {
    const result = await nudgeFriend(userId);
    if (result === 'sent') {
      if (Platform.OS !== 'web') Vibration.vibrate(30);
      await remember(meId, userId);
      return 'sent';
    }
    if (result === 'limit') {
      await remember(meId, userId);
      appAlert('Hôm nay đã nhắc rồi');
      return 'limit';
    }
    if (result === 'unavailable') return 'unavailable';
    appAlert('Không nhắc được');
    return 'failed';
  } catch {
    appAlert('Không nhắc được');
    return 'failed';
  }
}
