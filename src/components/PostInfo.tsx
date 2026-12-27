import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { Chip } from '@/components/ui/Chip';
import { colors, radius, shadowSm } from '@/constants/theme';
import { appAlert } from '@/lib/appAlert';
import { formatMoney } from '@/lib/money';
import { toggleMustTry, useMustTryIds } from '@/services/mustTryService';
import { timeAgo, useMinuteNow } from '@/services/postService';

type IconName = ComponentProps<typeof Ionicons>['name'];

/**
 * Chữ "vừa xong", "5 phút", "2 giờ"… tự làm mới mỗi phút. Chỉ chữ này vẽ lại, không cả màn hình chứa nó.
 * Đặt trong <Text> khác thì kế thừa kiểu chữ của chữ cha.
 */
export function TimeAgo({ iso, style }: { iso: string; style?: StyleProp<TextStyle> }) {
  const now = useMinuteNow();
  return <Text style={style}>{timeAgo(iso, now)}</Text>;
}

export type PostInfoData = {
  created_at: string;
  dish?: string | null;
  price?: number | null;
  place: { id: string; name: string } | null;
  author?: { id: string; username: string; display_name: string; avatar_url?: string | null } | null;
};

/**
 * Phần thông tin dưới 1 ảnh check-in (Bảng tin và trình xem ảnh trong hồ sơ):
 * người đăng · quán · thời gian · món + giá, và nút lưu quán vào Yêu thích (bên phải).
 * Cả 3 chip (ui/Chip cỡ nhỏ) cùng kích thước, kiểu chữ; chỉ khác nhau ở khả năng bấm:
 * bấm được → nền xanh nhạt, chữ xanh, có mũi tên ›; chỉ là chữ → nền trung tính, viền mảnh, chữ xám.
 */
export function PostInfo({
  post,
  isMine,
  onOpenPlace,
  trailing,
}: {
  post: PostInfoData;
  isMine: boolean;
  /** Gọi trước khi chuyển sang bản đồ / hồ sơ (VD: đóng trình xem ảnh) */
  onOpenPlace?: () => void;
  /** Nút thêm cạnh nút tim (VD: "…") */
  trailing?: ReactNode;
}) {
  const author = post.author;
  const authorTappable = !!author && !isMine;
  // Thời gian đăng ("vừa xong", "5 phút"…), tự làm mới mỗi phút
  const now = useMinuteNow();
  const ago = timeAgo(post.created_at, now);
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={styles.chips}>
          <InfoChip
            label={isMine ? 'Bạn' : (author?.display_name ?? 'Ai đó')}
            leading={
              author && !isMine ? (
                <Avatar name={author.display_name} seed={author.username} uri={author.avatar_url} size={18} />
              ) : undefined
            }
            accessibilityLabel={authorTappable ? `Hồ sơ ${author!.display_name}` : undefined}
            onPress={
              authorTappable
                ? () => {
                    onOpenPlace?.();
                    router.push({ pathname: '/user/[id]', params: { id: author!.id } });
                  }
                : undefined
            }
          />
          {post.place ? (
            <InfoChip
              icon="location"
              label={post.place.name}
              accessibilityLabel={`Xem ${post.place.name} trên bản đồ`}
              onPress={() => {
                const placeId = post.place?.id;
                if (!placeId) return;
                onOpenPlace?.();
                router.navigate({ pathname: '/', params: { focusPlace: placeId } });
              }}
            />
          ) : null}
          <InfoChip icon="time-outline" label={ago} />
        </View>
        <View style={styles.actions}>
          {post.place && <SaveHeart placeId={post.place.id} />}
          {trailing}
        </View>
      </View>

      {post.dish ? (
        <View style={styles.dishChip}>
          <Text style={styles.dishText} numberOfLines={1}>
            🍽️ {post.dish}
            {post.price ? ` · ${formatMoney(post.price)}` : ''}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Chip thông tin: bấm được → nền xanh nhạt, chữ xanh, mũi tên ›; chỉ là chữ → nền sáng viền mảnh, chữ xám */
function InfoChip({
  label,
  icon,
  leading,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  icon?: IconName;
  leading?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const tappable = !!onPress;
  return (
    <Chip
      small
      shrink
      label={label}
      icon={icon}
      leading={leading}
      tone={tappable ? 'soft' : 'muted'}
      chevron={tappable}
      onPress={onPress}
      // Chip cao 30 + 7 trên/dưới = vùng chạm 44 (ngang chỉ nới 3 để không đè chip bên cạnh)
      hitSlop={CHIP_HIT_SLOP}
      accessibilityLabel={accessibilityLabel}
    />
  );
}

/** Nút icon hơi bầu dục, nhỏ gọn — dùng chung cho nút tim, nút bình luận và nút "…" cạnh nhau */
export function PostActionButton({
  icon,
  color,
  active,
  label,
  onPress,
  disabled,
  count,
}: {
  icon: IconName;
  color: string;
  active?: boolean;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Số nhỏ cạnh icon (VD: số bình luận); 0 / không có = ẩn */
  count?: number;
}) {
  const shown = !!count && count > 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={shown ? `${label} (${count})` : label}
      accessibilityState={{ selected: active, disabled: !!disabled }}
      hitSlop={6}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.action, shown && styles.actionWide, active && styles.actionOn, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={19} color={color} />
      {shown && <Text style={[styles.actionCount, { color }]}>{count > 99 ? '99+' : count}</Text>}
    </Pressable>
  );
}

/** Lưu quán vào Yêu thích: tim rỗng xám → tim đặc đỏ trên nền đỏ nhạt khi đã lưu */
function SaveHeart({ placeId }: { placeId: string }) {
  const on = useMustTryIds().has(placeId);
  const [busy, setBusy] = useState(false);
  return (
    <PostActionButton
      icon={on ? 'heart' : 'heart-outline'}
      color={on ? colors.danger : colors.textMuted}
      active={on}
      label={on ? 'Bỏ khỏi Yêu thích' : 'Lưu vào Yêu thích'}
      disabled={busy}
      onPress={async () => {
        setBusy(true);
        try {
          await toggleMustTry(placeId);
        } catch (e: any) {
          console.warn('Không lưu được quán:', e?.message ?? e);
          appAlert(on ? 'Không bỏ lưu được' : 'Không lưu được');
        }
        setBusy(false);
      }}
    />
  );
}

const CHIP_HEIGHT = 30;
const CHIP_HIT_SLOP = { top: 7, bottom: 7, left: 3, right: 3 };

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', paddingHorizontal: 24, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  chips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pressed: { opacity: 0.7 },
  action: {
    minWidth: 42,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    ...shadowSm,
  },
  actionWide: { paddingHorizontal: 10 },
  actionCount: { fontSize: 13, fontWeight: '700', includeFontPadding: false },
  actionOn: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerSoft },
  dishChip: {
    alignSelf: 'flex-start',
    backgroundColor: colors.caramelSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    height: CHIP_HEIGHT,
    justifyContent: 'center',
  },
  dishText: { color: colors.brown, fontWeight: '600', fontSize: 13, lineHeight: 16, includeFontPadding: false },
});
