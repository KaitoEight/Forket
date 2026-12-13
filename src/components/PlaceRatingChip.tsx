import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';
import { usePlaceStats } from '@/services/placeStats';

/** Số sao của quán (trung bình đánh giá của mình + bạn bè). Chưa có → "Chưa có đánh giá". Đang tải → không hiện. */
export function PlaceRatingChip({ placeId }: { placeId: string }) {
  const stats = usePlaceStats(placeId);
  if (stats === undefined) return null;
  const rated = stats?.avg_rating != null && (stats.review_count ?? 0) > 0;
  return (
    <View style={styles.chip} accessibilityLabel={rated ? `Đánh giá ${stats!.avg_rating!.toFixed(1)} sao` : 'Chưa có đánh giá'}>
      <Ionicons name={rated ? 'star' : 'star-outline'} size={13} color={colors.caramel} />
      <Text style={[styles.text, !rated && styles.muted]}>
        {rated ? `${stats!.avg_rating!.toFixed(1)} (${stats!.review_count})` : 'Chưa có đánh giá'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  text: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  muted: { fontWeight: '600', color: 'rgba(255,255,255,0.85)' },
});
