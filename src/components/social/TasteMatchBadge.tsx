import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { Text } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';
import { tasteMatch, type TasteMatch } from '@/services/friendService';

/** Chip "Hợp gu 82%": bấm để xem số quán cùng đi. Chưa đủ dữ liệu / server chưa hỗ trợ → không hiện. */
export function TasteMatchBadge({ userId, refreshKey = 0 }: { userId: string; refreshKey?: number }) {
  const [match, setMatch] = useState<TasteMatch | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let active = true;
    tasteMatch(userId)
      .then((m) => active && setMatch(m))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId, refreshKey]);

  if (!match || match.score === null) return null;

  const shared = match.sharedPlaces > 0 ? `${match.sharedPlaces} quán chung` : null;
  return (
    <Pressable
      style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
      onPress={() => shared && setOpen((o) => !o)}
      disabled={!shared}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`Hợp gu ${match.score}%${shared ? `, ${shared}` : ''}`}
      accessibilityState={{ expanded: open }}
    >
      <Ionicons name="sparkles" size={13} color={colors.caramelText} />
      <Text style={styles.text}>
        Hợp gu {match.score}%{open && shared ? ` · ${shared}` : ''}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.caramelSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  pressed: { opacity: 0.75 },
  text: { color: colors.caramelText, fontWeight: '800', fontSize: 12 },
});
