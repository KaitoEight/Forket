// Tự định dạng giờ / ngày: Intl trên Android hay trả về dạng lạ (VD: "19 giờ 00", "Thứ Sáu, 14 thg 11")
const WEEKDAYS = ['chủ nhật', 'thứ hai', 'thứ ba', 'thứ tư', 'thứ năm', 'thứ sáu', 'thứ bảy'];
const pad = (n: number) => String(n).padStart(2, '0');

/** "19:00 hôm nay" · "19:00 ngày mai" · "19:00 thứ sáu, 14/11" · "đã qua" */
export function formatInviteTime(iso: string) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  const days = daysFromToday(at);
  if (at.getTime() < Date.now() && days <= 0) return days === 0 ? `${time} hôm nay · đã qua` : `${time} · đã qua`;
  if (days === 0) return `${time} hôm nay`;
  if (days === 1) return `${time} ngày mai`;
  return `${time} ${WEEKDAYS[at.getDay()]}, ${pad(at.getDate())}/${pad(at.getMonth() + 1)}`;
}

/** 0 = hôm nay, 1 = ngày mai, -1 = hôm qua (theo giờ máy) */
export function daysFromToday(at: Date) {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((startOfDay(at) - startOfDay(new Date())) / 86_400_000);
}
