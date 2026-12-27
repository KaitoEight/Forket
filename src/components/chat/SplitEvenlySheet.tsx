import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import type { BillPerson } from '@/components/chat/BillItemSheet';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, radius, type } from '@/constants/theme';
import { MAX_AMOUNT, formatMoney, parseAmount, splitEvenly } from '@/lib/money';
import { addBillItem, fetchConversationInfo, fetchMessageById } from '@/services/chatService';
import { friendlyError } from '@/services/placeService';

type Props = {
  /** Tin nhắn bảng tính tiền */
  messageId: string;
  /** Thành viên hiện tại của cuộc trò chuyện; không truyền (hoặc rỗng) → tự tải */
  people?: BillPerson[];
  /** Người tạo bảng: nhận phần lẻ khi làm tròn */
  ownerId?: string;
  meId?: string;
  onClose: () => void;
  /** Đã thêm xong các dòng */
  onDone?: () => void;
};

const ITEM_NAME = 'Chia đều';

/** Thành viên của cuộc trò chuyện chứa tin `messageId` */
async function loadMembers(messageId: string): Promise<BillPerson[]> {
  const msg = await fetchMessageById(messageId);
  if (!msg) return [];
  const info = await fetchConversationInfo(msg.conversation_id);
  return (info?.members ?? [])
    .filter((m) => m.profile)
    .map((m) => ({ id: m.user_id, display_name: m.profile.display_name }));
}

/**
 * Chia đều: nhập tổng tiền, chọn người (mặc định cả nhóm) → mỗi người 1 dòng,
 * làm tròn xuống tới 1.000đ, phần lẻ dồn cho người tạo bảng.
 */
export function SplitEvenlySheet({ messageId, people, ownerId, meId, onClose, onDone }: Props) {
  const insets = useSafeAreaInsets();
  const given = people && people.length > 0 ? people : null;
  const [loaded, setLoaded] = useState<BillPerson[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [totalText, setTotalText] = useState('');
  // Lưu người bị bỏ chọn (mặc định chọn hết, kể cả khi danh sách tải sau)
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Đã thêm dòng cho những ai (lỗi giữa chừng → bấm lại chỉ thêm phần còn thiếu)
  const [added, setAdded] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (given) return;
    let active = true;
    loadMembers(messageId)
      .then((list) => {
        if (active) setLoaded(list);
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [given, messageId, attempt]);

  const members = given ?? loaded;
  const chosen = useMemo(() => (members ?? []).filter((p) => !excluded.has(p.id)), [members, excluded]);

  const total = parseAmount(totalText);
  const totalInvalid = totalText.trim().length > 0 && (total === null || total > MAX_AMOUNT);
  const split = total !== null && total <= MAX_AMOUNT ? splitEvenly(total, chosen.length) : null;
  // Phần lẻ: người tạo bảng nếu có trong danh sách, không thì mình, không nữa thì người đầu tiên
  const restId =
    chosen.find((p) => p.id === ownerId)?.id ?? chosen.find((p) => p.id === meId)?.id ?? chosen[0]?.id ?? null;
  const amountOf = (id: string) => (split ? (id === restId ? split.rest : split.share) : null);
  const locked = added.size > 0;

  const toggle = (id: string) => {
    if (locked) return;
    setError(null);
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const retryLoad = () => {
    setLoadFailed(false);
    setAttempt((n) => n + 1);
  };

  const submit = async () => {
    if (busy) return;
    setError(null);
    if (total === null || total > MAX_AMOUNT) return setError('Số tiền chưa hợp lệ');
    if (chosen.length === 0) return setError('Chọn người');
    if (!split) return setError('Số tiền quá nhỏ');
    setBusy(true);
    const done = new Set(added);
    try {
      for (const p of chosen) {
        if (done.has(p.id)) continue;
        await addBillItem(messageId, {
          person_name: p.display_name.trim().slice(0, 40) || 'Bạn',
          user_id: p.id,
          amount: amountOf(p.id)!,
          item_name: ITEM_NAME,
        });
        done.add(p.id);
      }
      onDone?.();
      onClose();
    } catch (e) {
      setAdded(new Set(done));
      setError(friendlyError(e) ?? 'Không thêm được');
      setBusy(false);
    }
  };

  let content;
  if (!members) {
    content = loadFailed ? (
      <EmptyState
        compact
        icon="cloud-offline-outline"
        tone="danger"
        title="Không tải được"
        action={{ label: 'Thử lại', onPress: retryLoad, icon: 'refresh' }}
      />
    ) : (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  } else {
    content = (
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>Tổng tiền</Text>
        <TextInput
          style={[styles.input, totalInvalid && styles.inputError]}
          value={totalText}
          onChangeText={(t) => {
            setTotalText(t);
            setError(null);
          }}
          editable={!locked}
          placeholder="vd: 600k, 1.2tr"
          placeholderTextColor={colors.textMuted}
          keyboardType="numbers-and-punctuation"
          maxLength={14}
          autoFocus
          accessibilityLabel="Tổng tiền"
        />
        {total !== null && total <= MAX_AMOUNT && <Text style={styles.hint}>= {formatMoney(total)}</Text>}

        <Text style={styles.label}>Chia cho</Text>
        <View style={styles.list}>
          {members.length === 0 ? (
            <Text style={styles.empty}>Không có ai</Text>
          ) : (
            members.map((p, i) => {
              const checked = !excluded.has(p.id);
              const value = checked ? amountOf(p.id) : null;
              return (
                <Pressable
                  key={p.id}
                  style={({ pressed }) => [
                    styles.row,
                    i === members.length - 1 && styles.rowLast,
                    pressed && !locked && styles.rowPressed,
                  ]}
                  onPress={() => toggle(p.id)}
                  disabled={locked}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked, disabled: locked }}
                  accessibilityLabel={value !== null ? `${p.display_name} ${formatMoney(value)}` : p.display_name}
                >
                  <Ionicons
                    name={added.has(p.id) ? 'checkmark-done-circle' : checked ? 'checkmark-circle' : 'ellipse-outline'}
                    size={22}
                    color={checked ? colors.accent : colors.textMuted}
                  />
                  <Text style={[styles.name, !checked && styles.muted]} numberOfLines={1}>
                    {p.display_name}
                    {p.id === meId ? ' (bạn)' : ''}
                  </Text>
                  <Text style={[styles.amount, value === null && styles.muted]}>
                    {value !== null ? formatMoney(value) : '—'}
                  </Text>
                </Pressable>
              );
            })
          )}
        </View>

        {error && (
          <Text style={styles.error} accessibilityLiveRegion="polite">
            {error}
          </Text>
        )}
      </ScrollView>
    );
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <Pressable style={styles.flex} onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" />
        {/* Giữ chạm trong bảng (thẻ tính tiền nằm trong 1 Pressable giữ lâu của chat) */}
        <View
          style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}
          onStartShouldSetResponder={() => true}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
        >
          <View style={styles.handle} />
          <Text style={styles.title} accessibilityRole="header">
            Chia đều
          </Text>
          {content}
          <View style={styles.actions}>
            <View style={styles.flex} />
            <Button label="Huỷ" variant="ghost" disabled={busy} onPress={onClose} />
            <Button label="Thêm vào bảng" loading={busy} disabled={!members || !split} onPress={submit} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { paddingVertical: 40, alignItems: 'center' },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: 10,
    paddingHorizontal: 16,
    maxHeight: '88%',
    gap: 10,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  body: { gap: 8, paddingBottom: 8 },
  label: { ...type.overline, color: colors.textMuted, marginTop: 4 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 16,
  },
  inputError: { borderColor: colors.danger },
  hint: { color: colors.accent, fontWeight: '700', fontSize: 13 },
  list: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowLast: { borderBottomWidth: 0 },
  rowPressed: { backgroundColor: colors.surfaceHigh },
  name: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  amount: { color: colors.text, fontSize: 15, fontWeight: '800' },
  muted: { color: colors.textMuted },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', paddingVertical: 16 },
  error: { color: colors.danger, fontSize: 14 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
