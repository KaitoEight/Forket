import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { colors, radius, shadowSm } from '@/constants/theme';
import { formatMoney } from '@/lib/money';
import { toggleMustTry, useMustTryIds } from '@/services/mustTryService';
import { timeAgo } from '@/services/postService';

type IconName = ComponentProps<typeof Ionicons>['name'];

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
 * Cả 3 chip cùng kích thước, kiểu chữ; chỉ khác nhau ở khả năng bấm:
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
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <View style={styles.chips}>
          <Chip
            label={isMine ? 'Bạn' : (author?.display_name ?? 'Ai đó')}
            avatar={author && !isMine ? author : null}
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
            <Chip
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
          <Chip icon="time-outline" label={timeAgo(post.created_at)} />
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

function Chip({
  label,
  icon,
  avatar,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  icon?: IconName;
  avatar?: { display_name: string; username: string; avatar_url?: string | null } | null;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const tappable = !!onPress;
  const tint = tappable ? colors.accentText : colors.textMuted;
  const content = (
    <>
      {avatar ? (
        <Avatar name={avatar.display_name} seed={avatar.username} uri={avatar.avatar_url} size={18} />
      ) : icon ? (
        <Ionicons name={icon} size={13} color={tint} />
      ) : null}
      <Text style={[styles.chipText, { color: tint }]} numberOfLines={1}>
        {label}
      </Text>
      {tappable && <Ionicons name="chevron-forward" size={12} color={tint} />}
    </>
  );
  if (!tappable) return <View style={[styles.chip, styles.chipStatic]}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, styles.chipTap, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

/** Nút icon hơi bầu dục, nhỏ gọn — dùng chung cho nút tim và nút "…" cạnh nhau */
export function PostActionButton({
  icon,
  color,
  active,
  label,
  onPress,
  disabled,
}: {
  icon: IconName;
  color: string;
  active?: boolean;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      hitSlop={6}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.action, active && styles.actionOn, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={19} color={color} />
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
        } catch {}
        setBusy(false);
      }}
    />
  );
}

const CHIP_HEIGHT = 30;

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', paddingHorizontal: 24, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  chips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: {
    height: CHIP_HEIGHT,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: CHIP_HEIGHT / 2,
  },
  chipTap: { backgroundColor: colors.accentSoft },
  chipStatic: { backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  chipText: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '600',
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  pressed: { opacity: 0.7 },
  action: {
    width: 42,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadowSm,
  },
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
