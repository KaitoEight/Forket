/** "19:00 hôm nay" · "19:00 ngày mai" · "19:00 thứ sáu, 14/11" · "đã qua" */
export function formatInviteTime(iso: string) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const time = at.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const days = daysFromToday(at);
  if (at.getTime() < Date.now() && days <= 0) return days === 0 ? `${time} hôm nay · đã qua` : `${time} · đã qua`;
  if (days === 0) return `${time} hôm nay`;
  if (days === 1) return `${time} ngày mai`;
  return `${time} ${at.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' })}`;
}

/** 0 = hôm nay, 1 = ngày mai, -1 = hôm qua (theo giờ máy) */
export function daysFromToday(at: Date) {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((startOfDay(at) - startOfDay(new Date())) / 86_400_000);
}
