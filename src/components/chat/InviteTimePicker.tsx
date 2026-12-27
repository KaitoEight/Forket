import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';

const DAY_LABELS = ['Hôm nay', 'Ngày mai', 'Ngày kia'];
const FIRST_HOUR = 6;
const LAST_HOUR = 23;

/** Các mốc mỗi 30 phút từ 06:00 đến 23:30 */
const SLOTS = Array.from({ length: (LAST_HOUR - FIRST_HOUR + 1) * 2 }, (_, i) => ({
  h: FIRST_HOUR + Math.floor(i / 2),
  m: (i % 2) * 30,
}));

const pad = (n: number) => String(n).padStart(2, '0');

function atSlot(dayOffset: number, h: number, m: number) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(h, m, 0, 0);
  return d;
}

/** Đổi sang ngày `dayOffset` mà vẫn giữ giờ đã chọn; giờ đó đã qua → mốc gần nhất còn tới, hết mốc → null */
function keepTimeOnDay(dayOffset: number, value: Date) {
  const now = Date.now();
  const same = atSlot(dayOffset, value.getHours(), value.getMinutes());
  if (same.getTime() > now) return same;
  return SLOTS.map(({ h, m }) => atSlot(dayOffset, h, m)).find((s) => s.getTime() > now) ?? null;
}

type Props = {
  value: Date | null;
  onChange: (value: Date | null) => void;
};

/** Chọn giờ hẹn cho lời rủ: ngày (hôm nay / mai / kia) + mốc giờ cách nhau 30 phút. Mặc định: không hẹn giờ. */
export function InviteTimePicker({ value, onChange }: Props) {
  const [day, setDay] = useState(0);
  // Đã bấm chọn ngày (chưa chọn giờ) → vẫn tô ngày đó
  const [dayPicked, setDayPicked] = useState(false);
  const [now] = useState(() => Date.now());

  const pickDay = (d: number) => {
    setDay(d);
    setDayPicked(true);
    // Đổi ngày thì giữ nguyên giờ đã chọn (VD: về "Hôm nay" mà giờ đó đã qua → mốc gần nhất còn tới)
    if (value) onChange(keepTimeOnDay(d, value));
  };

  const noTime = () => {
    setDayPicked(false);
    onChange(null);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.dayRow}>
        <Chip label="Không hẹn giờ" selected={!value && !dayPicked} onPress={noTime} />
        {DAY_LABELS.map((label, i) => (
          <Chip key={label} label={label} selected={(!!value || dayPicked) && day === i} onPress={() => pickDay(i)} />
        ))}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.slots}>
        {SLOTS.map(({ h, m }) => {
          const slot = atSlot(day, h, m);
          const past = slot.getTime() <= now;
          return (
            <Chip
              key={`${h}:${m}`}
              small
              label={`${pad(h)}:${pad(m)}`}
              selected={!!value && value.getTime() === slot.getTime()}
              disabled={past}
              onPress={() => onChange(slot)}
            />
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  dayRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  slots: { gap: 6, paddingRight: 8, paddingVertical: 2 },
});
