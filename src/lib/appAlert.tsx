import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Alert, Modal, Platform, Pressable, StyleSheet, View, type AlertButton } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

export type AppAlertButton = AlertButton & {
  /** Icon hiện bên trái nút (chỉ trong bảng chọn tự vẽ) */
  icon?: IconName;
};

type Dialog = { id: number; title: string; message?: string; buttons: AppAlertButton[] };

let nextId = 0;
let queue: Dialog[] = [];
let notify: ((d: Dialog | null) => void) | null = null;

/** iOS: tối đa chừng này nút (kể cả nút Đóng) thì dùng Alert gốc */
const IOS_NATIVE_MAX_BUTTONS = 3;

/**
 * Thay cho Alert.alert, cùng cách gọi.
 * - Có ≥ 2 nút (menu, xác nhận) → bảng chọn tự vẽ: có màu, icon, luôn có nút Đóng, bấm ra ngoài để tắt.
 *   (Alert gốc của Android chỉ hiện tối đa 3 nút và không bấm ra ngoài để tắt được; trên web thì không hiện gì.)
 * - Thông báo đơn giản trên điện thoại → Alert gốc (không bị chồng lên các popup khác đang mở).
 * - iOS, tối đa 3 nút (kể cả Đóng) → Alert gốc: iOS không mở được Modal mới khi một Modal khác (bottom sheet)
 *   đang hiện, nên bảng tự vẽ gọi từ trong sheet sẽ không hiện ra. Alert gốc luôn nổi lên trên cùng.
 *   Menu dài hơn vẫn dùng bảng tự vẽ (nên gọi sau khi sheet đã đóng).
 */
export function appAlert(title: string, message?: string, buttons?: AppAlertButton[]) {
  const list = buttons?.length ? buttons : [{ text: 'OK' }];
  if (Platform.OS !== 'web' && list.length < 2) {
    Alert.alert(title, message, list.map(toNative));
    return;
  }
  // Chỉ 1 nút "OK" không làm gì → chính nó là nút đóng (tránh 2 nút OK + Đóng)
  const single = list.length === 1 && !list[0].onPress ? [{ ...list[0], style: 'cancel' as const }] : list;
  // Luôn có cách đóng
  const withCancel = single.some((b) => b.style === 'cancel') ? single : [...single, { text: 'Đóng', style: 'cancel' as const }];
  if (Platform.OS === 'ios' && withCancel.length <= IOS_NATIVE_MAX_BUTTONS) {
    Alert.alert(title, message, withCancel.map(toNative));
    return;
  }
  queue.push({ id: ++nextId, title, message, buttons: withCancel });
  if (queue.length === 1) notify?.(queue[0]);
}

/** Bỏ các trường chỉ bảng tự vẽ dùng (icon) */
function toNative({ icon: _icon, ...button }: AppAlertButton): AlertButton {
  return button;
}

function closeCurrent() {
  queue = queue.slice(1);
  notify?.(queue[0] ?? null);
}

// iOS chỉ mở được Modal mới khi Modal cũ đã đóng hẳn (đang mờ dần mà mở tiếp thì bảng sau không hiện).
// Thường onDismiss báo đóng xong; nếu nó không báo thì sau chừng này ms vẫn chạy hành động.
const IOS_DISMISS_FALLBACK_MS = 450;

/** Nơi hiện bảng chọn — đặt 1 lần ở layout gốc */
export function AlertHost() {
  const insets = useSafeAreaInsets();
  const [dialog, setDialog] = useState<Dialog | null>(() => queue[0] ?? null);
  // Nội dung giữ lại trong lúc bảng đang mờ dần (Modal vẫn mount, chỉ visible = false)
  const [shown, setShown] = useState<Dialog | null>(dialog);
  if (dialog && dialog !== shown) setShown(dialog);
  // Hành động của nút vừa bấm, chờ bảng đóng hẳn rồi mới chạy
  const pending = useRef<(() => void) | null>(null);

  useEffect(() => {
    notify = setDialog;
    return () => {
      notify = null;
    };
  }, []);

  const runPending = () => {
    const action = pending.current;
    pending.current = null;
    action?.();
  };

  if (!shown) return null;

  const press = (b?: AppAlertButton) => {
    const hasNext = queue.length > 1;
    closeCurrent();
    if (!b?.onPress) return;
    pending.current = () => b.onPress?.();
    // Còn bảng khác trong hàng đợi → Modal vẫn mở, chỉ đổi nội dung → chạy luôn.
    // Android / web mở Modal chồng nhau được → chạy luôn.
    if (Platform.OS !== 'ios' || hasNext) setTimeout(runPending, 0);
    else setTimeout(runPending, IOS_DISMISS_FALLBACK_MS);
  };

  const cancel = shown.buttons.find((b) => b.style === 'cancel');
  const actions = shown.buttons.filter((b) => b.style !== 'cancel');

  return (
    <Modal
      visible={!!dialog}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => press(cancel)}
      onDismiss={runPending}
    >
      {/* 2 lớp bấm này không là phần tử trợ năng (nếu là thì VoiceOver / TalkBack không vào được các nút bên trong) */}
      <Pressable style={styles.backdrop} onPress={() => press(cancel)} accessible={false}>
        <Pressable
          style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}
          onPress={() => {}}
          accessible={false}
          accessibilityViewIsModal
          onAccessibilityEscape={() => press(cancel)}
        >
          <View style={styles.handle} />
          <Text style={styles.title} numberOfLines={2} accessibilityRole="header">
            {shown.title}
          </Text>
          {!!shown.message && <Text style={styles.message}>{shown.message}</Text>}

          <View style={styles.actions}>
            {actions.map((b, i) => {
              const danger = b.style === 'destructive';
              return (
                <Pressable
                  key={`${shown.id}-${i}`}
                  style={({ pressed }) => [styles.action, danger ? styles.actionDanger : styles.actionDefault, pressed && styles.pressed]}
                  onPress={() => press(b)}
                  accessibilityRole="button"
                  accessibilityLabel={b.text ?? 'OK'}
                >
                  {b.icon && (
                    <View style={[styles.iconWrap, danger ? styles.iconDanger : styles.iconDefault]}>
                      <Ionicons name={b.icon} size={18} color={danger ? colors.danger : colors.accent} />
                    </View>
                  )}
                  <Text style={[styles.actionText, danger ? styles.textDanger : styles.textDefault]}>
                    {b.text ?? 'OK'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Thông báo đơn thuần → nút đóng là nút chính; có lựa chọn khác → nút đóng nhạt cho khỏi bấm nhầm */}
          <Pressable
            style={({ pressed }) => [styles.cancel, actions.length === 0 && styles.cancelPrimary, pressed && styles.pressed]}
            onPress={() => press(cancel)}
            accessibilityRole="button"
          >
            <Text style={[styles.cancelText, actions.length === 0 && styles.cancelTextPrimary]}>
              {cancel?.text ?? 'Đóng'}
            </Text>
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
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 6,
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, marginBottom: 6 },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  message: { color: colors.textMuted, fontSize: 14, lineHeight: 20, textAlign: 'center' },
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
  cancelPrimary: { backgroundColor: colors.accent },
  cancelText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  cancelTextPrimary: { color: colors.onAccent },
  pressed: { opacity: 0.8 },
});
