import { appAlert } from '@/lib/appAlert';

const HOUR = 60 * 60 * 1000;

/** Hỏi tắt thông báo bao lâu → `onPick(đến lúc nào)` ('infinity' = luôn tắt) */
export function askMuteDuration(title: string, onPick: (until: Date | 'infinity') => void) {
  const after = (ms: number) => () => onPick(new Date(Date.now() + ms));
  appAlert(title, undefined, [
    { text: '1 giờ', icon: 'time-outline', onPress: after(HOUR) },
    { text: '8 giờ', icon: 'moon-outline', onPress: after(8 * HOUR) },
    { text: '1 ngày', icon: 'today-outline', onPress: after(24 * HOUR) },
    { text: 'Luôn tắt', icon: 'notifications-off-outline', onPress: () => onPick('infinity') },
    { text: 'Huỷ', style: 'cancel' },
  ]);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "Luôn tắt" / "Đến 14:30 19/12" */
export function muteLabel(until: string | null) {
  if (!until) return '';
  if (until === 'infinity') return 'Luôn tắt';
  const d = new Date(until);
  if (Number.isNaN(d.getTime())) return '';
  return `Đến ${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}
