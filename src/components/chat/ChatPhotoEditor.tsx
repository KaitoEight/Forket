import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { DRAW_COLORS, DRAW_WIDTHS, DrawLayer } from '@/components/DrawLayer';
import { FilteredPhoto, FILTERS_SUPPORTED, PhotoEditPanel } from '@/components/FilterPreview';
import { colors, radius } from '@/constants/theme';
import { applyEdit } from '@/lib/applyFilter';
import { isEdited, NO_EDIT, withoutPremium, type PhotoEdit } from '@/lib/photoFilters';

export type EditedPhoto = { uri: string; width: number; height: number };

const noop = () => {};

/**
 * Chỉnh ảnh trước khi gửi trong chat: bộ lọc + chỉnh màu + vẽ tay (cùng bộ công cụ với màn check-in).
 * Ảnh nên đã được cắt vuông (ImagePicker allowsEditing) để xem trước khớp đúng ảnh gửi đi.
 */
export function ChatPhotoEditor({
  photo,
  onCancel,
  onSend,
}: {
  photo: { uri: string; width: number; height: number };
  onCancel: () => void;
  /** Nhận ảnh đã áp chỉnh sửa; ném lỗi thì giữ nguyên khung chỉnh để thử lại */
  onSend: (edited: EditedPhoto) => Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const size = Math.min(width - 32, 440);

  const [edit, setEdit] = useState<PhotoEdit>(NO_EDIT);
  const [panel, setPanel] = useState<'none' | 'adjust' | 'draw'>('none');
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[0]);
  const [drawWidth, setDrawWidth] = useState(DRAW_WIDTHS[1]);
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (sending) return;
    setSending(true);
    try {
      const uri = await applyEdit(photo.uri, withoutPremium(edit), 88, null);
      await onSend({ uri, width: photo.width, height: photo.height });
    } catch {
      // nơi gọi đã báo lỗi; giữ khung chỉnh để người dùng thử lại
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onCancel} statusBarTranslucent>
      <KeyboardAvoidingView style={[styles.screen, { paddingTop: insets.top }]} behavior="padding">
        <View style={styles.header}>
          <Pressable style={styles.headerBtn} onPress={onCancel} disabled={sending} accessibilityLabel="Huỷ" hitSlop={8}>
            <Ionicons name="close" size={26} color={colors.text} />
          </Pressable>
          <Text style={styles.title}>Chỉnh ảnh</Text>
          <Pressable
            style={[styles.sendBtn, sending && styles.dim]}
            onPress={send}
            disabled={sending}
            accessibilityLabel="Gửi ảnh"
          >
            {sending ? (
              <ActivityIndicator color={colors.onAccent} />
            ) : (
              <>
                <Text style={styles.sendText}>Gửi</Text>
                <Ionicons name="send" size={16} color={colors.onAccent} />
              </>
            )}
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 24 }]}
          scrollEnabled={panel !== 'draw'}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.frame, { width: size, height: size }]}>
            {isEdited(edit) ? (
              <FilteredPhoto uri={photo.uri} edit={edit} size={size} />
            ) : (
              <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
            )}
            <DrawLayer
              size={size}
              strokes={edit.strokes}
              active={panel === 'draw'}
              color={drawColor}
              width={drawWidth}
              onChange={(strokes) => setEdit((prev) => ({ ...prev, strokes }))}
            />
            {FILTERS_SUPPORTED && !sending && (
              <View style={styles.toolBtns} pointerEvents="box-none">
                <Pressable
                  style={[styles.toolBtn, panel === 'adjust' && styles.toolBtnOn]}
                  onPress={() => setPanel(panel === 'adjust' ? 'none' : 'adjust')}
                  accessibilityLabel="Bộ lọc và chỉnh ảnh"
                  hitSlop={6}
                >
                  <Ionicons name="color-filter" size={22} color={panel === 'adjust' ? colors.onAccent : colors.onPhoto} />
                </Pressable>
                <Pressable
                  style={[styles.toolBtn, panel === 'draw' && styles.toolBtnOn]}
                  onPress={() => setPanel(panel === 'draw' ? 'none' : 'draw')}
                  accessibilityLabel="Vẽ lên ảnh"
                  hitSlop={6}
                >
                  <Ionicons name="brush" size={20} color={panel === 'draw' ? colors.onAccent : colors.onPhoto} />
                </Pressable>
              </View>
            )}
          </View>

          {panel === 'adjust' && (
            <PhotoEditPanel
              uri={photo.uri}
              edit={edit}
              onChange={setEdit}
              premium={false}
              showPremium={false}
              outlineStatus="idle"
              onNeedOutline={noop}
            />
          )}

          {panel === 'draw' && (
            <View style={styles.drawCard}>
              <View style={styles.swatchRow}>
                {DRAW_COLORS.map((c) => (
                  <Pressable
                    key={c}
                    onPress={() => setDrawColor(c)}
                    hitSlop={4}
                    accessibilityLabel={`Màu ${c}`}
                    accessibilityState={{ selected: drawColor === c }}
                    style={[styles.swatchRing, drawColor === c && styles.swatchRingOn]}
                  >
                    <View style={[styles.swatch, { backgroundColor: c }]} />
                  </Pressable>
                ))}
              </View>
              <View style={styles.drawFooter}>
                <View style={styles.sizeGroup}>
                  {DRAW_WIDTHS.map((w) => (
                    <Pressable
                      key={w}
                      onPress={() => setDrawWidth(w)}
                      hitSlop={4}
                      accessibilityLabel="Cỡ nét"
                      accessibilityState={{ selected: drawWidth === w }}
                      style={[styles.widthBtn, drawWidth === w && styles.widthBtnOn]}
                    >
                      <View style={{ width: 6 + w * 500, height: 6 + w * 500, borderRadius: 20, backgroundColor: colors.text }} />
                    </Pressable>
                  ))}
                </View>
                <View style={styles.drawActions}>
                  <Pressable
                    style={[styles.drawAction, edit.strokes.length === 0 && styles.dim]}
                    disabled={edit.strokes.length === 0}
                    onPress={() => setEdit((prev) => ({ ...prev, strokes: prev.strokes.slice(0, -1) }))}
                    accessibilityLabel="Hoàn tác nét vẽ"
                  >
                    <Ionicons name="return-up-back" size={24} color={colors.text} />
                  </Pressable>
                  <Pressable style={styles.drawDone} onPress={() => setPanel('none')}>
                    <Text style={styles.drawDoneText}>Xong</Text>
                  </Pressable>
                </View>
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  headerBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 17, fontWeight: '800' },
  sendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 76,
    height: 40,
    paddingHorizontal: 18,
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  sendText: { color: colors.onAccent, fontWeight: '800', fontSize: 15 },
  body: { alignItems: 'center', gap: 16, paddingTop: 8 },
  frame: { borderRadius: 24, overflow: 'hidden', backgroundColor: colors.surfaceHigh },
  toolBtns: { position: 'absolute', top: 12, right: 12, gap: 10 },
  toolBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolBtnOn: { backgroundColor: colors.accent },
  dim: { opacity: 0.4 },
  drawCard: {
    alignSelf: 'stretch',
    marginHorizontal: 16,
    padding: 14,
    gap: 12,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  swatchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  swatchRing: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchRingOn: { borderColor: colors.accent },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  drawFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sizeGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  widthBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceHigh,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  widthBtnOn: { borderColor: colors.accent },
  drawActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  drawAction: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawDone: {
    backgroundColor: colors.accent,
    paddingHorizontal: 22,
    height: 44,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  drawDoneText: { color: colors.onAccent, fontWeight: '800', fontSize: 15 },
});
