import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { MustTryButton } from '@/components/MustTryButton';
import { PlaceRatingChip } from '@/components/PlaceRatingChip';
import { colors, radius } from '@/constants/theme';
import { formatMoney } from '@/lib/money';
import { timeAgo } from '@/services/postService';

export type PostInfoData = {
  created_at: string;
  dish?: string | null;
  price?: number | null;
  place: { id: string; name: string } | null;
  author?: { id: string; username: string; display_name: string; avatar_url?: string | null } | null;
};

/**
 * Phần thông tin dưới 1 ảnh check-in (dùng ở Bảng tin và khi xem ảnh trong hồ sơ người khác):
 * người đăng · quán (bấm → bản đồ), thời gian, món + giá, nút lưu quán vào Yêu thích.
 * `onDark` = đặt trên nền tối (trình xem ảnh toàn màn hình) → chữ sáng + hiện số sao quán.
 */
export function PostInfo({
  post,
  isMine,
  onDark,
  onOpenPlace,
}: {
  post: PostInfoData;
  isMine: boolean;
  onDark?: boolean;
  /** Gọi trước khi chuyển sang bản đồ (VD: đóng trình xem ảnh) */
  onOpenPlace?: () => void;
}) {
  const authorName = isMine ? 'Bạn' : (post.author?.display_name ?? 'Ai đó');
  const text = onDark ? styles.onDarkText : null;
  return (
    <View style={[styles.wrap, onDark && styles.flush]}>
      <View style={styles.row}>
        <View style={styles.flex}>
          <View style={styles.top}>
            <Pressable
              style={styles.authorLink}
              disabled={!post.author || isMine}
              onPress={() => {
                if (!post.author) return;
                onOpenPlace?.();
                router.push({ pathname: '/user/[id]', params: { id: post.author.id } });
              }}
            >
              {post.author && (
                <Avatar name={post.author.display_name} seed={post.author.username} uri={post.author.avatar_url} size={24} />
              )}
              <Text style={[styles.author, text]} numberOfLines={1}>
                {authorName}
              </Text>
            </Pressable>
            {post.place ? (
              <>
                <Text style={styles.dot}>·</Text>
                <Pressable
                  style={styles.placeLink}
                  hitSlop={6}
                  accessibilityRole="link"
                  accessibilityLabel={`Xem ${post.place.name} trên bản đồ`}
                  onPress={() => {
                    const placeId = post.place?.id;
                    if (!placeId) return;
                    onOpenPlace?.();
                    router.navigate({ pathname: '/', params: { focusPlace: placeId } });
                  }}
                >
                  <Ionicons name="location" size={14} color={onDark ? colors.caramelSoft : colors.accent} />
                  <Text style={[styles.placeName, onDark && styles.placeNameOnDark]} numberOfLines={1}>
                    {post.place.name}
                  </Text>
                </Pressable>
              </>
            ) : null}
          </View>
          {/* Thời gian đăng nằm dòng dưới, thẳng hàng với tên */}
          <Text style={[styles.time, onDark && styles.timeOnDark]}>{timeAgo(post.created_at)}</Text>
        </View>
        {post.place && <MustTryButton placeId={post.place.id} compact />}
      </View>

      {(post.dish || (onDark && post.place)) && (
        <View style={styles.extras}>
          {post.dish ? (
            <View style={styles.dishChip}>
              <Text style={styles.dishText} numberOfLines={1}>
                🍽️ {post.dish}
                {post.price ? ` · ${formatMoney(post.price)}` : ''}
              </Text>
            </View>
          ) : null}
          {onDark && post.place && <PlaceRatingChip placeId={post.place.id} />}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', paddingHorizontal: 24, gap: 6 },
  flush: { paddingHorizontal: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1, gap: 2 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  authorLink: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  author: { color: colors.text, fontWeight: '800', fontSize: 15, flexShrink: 0, maxWidth: 140 },
  onDarkText: { color: '#FFFFFF' },
  placeLink: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  placeName: { color: colors.accent, fontWeight: '700', fontSize: 15, flexShrink: 1, textDecorationLine: 'underline' },
  placeNameOnDark: { color: colors.caramelSoft },
  dot: { color: colors.textMuted },
  time: { color: colors.textMuted, fontSize: 13, marginLeft: 30 },
  timeOnDark: { color: 'rgba(255,255,255,0.75)' },
  extras: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  dishChip: {
    flexShrink: 1,
    backgroundColor: colors.caramelSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  dishText: { color: colors.brown, fontWeight: '700', fontSize: 14 },
});
