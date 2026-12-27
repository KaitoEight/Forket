import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState, type ComponentProps } from 'react';
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

export type MessageAction = { key: string; label: string; icon: IconName; danger?: boolean; onPress: () => void };

export type MessageMenu = {
  /** Nội dung gọn của tin (đầu bảng) */
  preview: string;
  /** Hàng cảm xúc nhanh; null = không có (tin đang gửi, server chưa bật) */
  emojis: readonly string[] | null;
  /** Cảm xúc tôi đã thả lên tin này */
  myEmoji: string | null;
  onReact: (emoji: string) => void;
  actions: MessageAction[];
};

// iOS chỉ mở được Modal mới khi Modal cũ đã đóng hẳn → hành động mở bảng khác chạy sau khi bảng này đóng xong
const IOS_DISMISS_FALLBACK_MS = 450;

/** Giữ lâu 1 tin nhắn: hàng cảm xúc nhanh + các hành động (trả lời, sao chép, chuyển tiếp, thu hồi, báo cáo) */
export function MessageActions({ menu, onClose }: { menu: MessageMenu | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  // Giữ nội dung trong lúc bảng đang mờ dần
  const [shown, setShown] = useState(menu);
  if (menu && menu !== shown) setShown(menu);
  const pending = useRef<(() => void) | null>(null);

  const runPending = () => {
    const action = pending.current;
    pending.current = null;
    action?.();
  };

  if (!shown) return null;

  const choose = (action: () => void) => {
    pending.current = action;
    onClose();
    setTimeout(runPending, Platform.OS === 'ios' ? IOS_DISMISS_FALLBACK_MS : 0);
  };

  const react = (emoji: string) => {
    onClose();
    shown.onReact(emoji);
  };

  return (
    <Modal
      visible={!!menu}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
      onDismiss={runPending}
    >
      <Pressable style={styles.backdrop} onPress={onClose} accessible={false}>
        <Pressable
          style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}
          onPress={() => {}}
          accessible={false}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
        >
          <View style={styles.handle} />
          {!!shown.preview && (
            <Text style={styles.preview} numberOfLines={2}>
              {shown.preview}
            </Text>
          )}

          {shown.emojis && (
            <View style={styles.emojiRow}>
              {shown.emojis.map((e) => {
                const on = e === shown.myEmoji;
                return (
                  <Pressable
                    key={e}
                    style={({ pressed }) => [styles.emojiBtn, on && styles.emojiBtnOn, pressed && styles.pressed]}
                    onPress={() => react(e)}
                    accessibilityRole="button"
                    accessibilityLabel={on ? `Gỡ ${e}` : `Thả ${e}`}
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={styles.emoji}>{e}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <View style={styles.actions}>
            {shown.actions.map((a) => (
              <Pressable
                key={a.key}
                style={({ pressed }) => [styles.action, a.danger ? styles.actionDanger : styles.actionDefault, pressed && styles.pressed]}
                onPress={() => choose(a.onPress)}
                accessibilityRole="button"
                accessibilityLabel={a.label}
              >
                <View style={[styles.iconWrap, a.danger ? styles.iconDanger : styles.iconDefault]}>
                  <Ionicons name={a.icon} size={18} color={a.danger ? colors.danger : colors.accent} />
                </View>
                <Text style={[styles.actionText, a.danger ? styles.textDanger : styles.textDefault]}>{a.label}</Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Đóng"
          >
            <Text style={styles.cancelText}>Đóng</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 6,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: 6 },
  preview: { color: colors.textMuted, fontSize: 14, lineHeight: 20, textAlign: 'center', paddingHorizontal: 8 },
  emojiRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    padding: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emojiBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  emojiBtnOn: { backgroundColor: colors.accentSoft },
  emoji: { fontSize: 28, lineHeight: 34 },
  actions: { gap: 8, marginTop: 10 },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 54,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  actionDefault: { backgroundColor: colors.surface, borderColor: colors.border },
  actionDanger: { backgroundColor: colors.dangerFaint, borderColor: colors.dangerBorder },
  iconWrap: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  iconDefault: { backgroundColor: colors.accentSoft },
  iconDanger: { backgroundColor: colors.dangerSoft },
  actionText: { flex: 1, fontSize: 16, fontWeight: '700' },
  textDefault: { color: colors.text },
  textDanger: { color: colors.danger },
  cancel: {
    marginTop: 6,
    height: 52,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.8 },
});
