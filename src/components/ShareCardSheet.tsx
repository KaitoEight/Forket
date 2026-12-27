import Ionicons from '@expo/vector-icons/Ionicons';
import * as Sharing from 'expo-sharing';
import { useRef, useState, type ComponentRef } from 'react';
import {
  // Ảnh của react-native (Fresco) chụp lại được trên Android; ảnh bitmap phần cứng thì không
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';

import { Text } from '@/components/AppText';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { lightColors as L, radius } from '@/constants/theme';
import { appAlert } from '@/lib/appAlert';
import { formatMoney } from '@/lib/money';

export type ShareCardPost = {
  image_url: string;
  caption?: string | null;
  created_at: string;
  dish?: string | null;
  price?: number | null;
  place?: { name: string } | null;
};

/** Web không chia sẻ được file ảnh → ẩn nút chia sẻ thẻ */
export const canShareCard = Platform.OS !== 'web';

/** Icon chia sẻ quen thuộc của từng hệ điều hành */
export const SHARE_ICON = Platform.OS === 'ios' ? 'share-outline' : 'share-social-outline';

const CARD_MAX_WIDTH = 360;
const PAD = 16;

function formatDate(iso: string) {
  const d = new Date(iso);
  const two = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Xem trước thẻ check-in (ảnh + quán + món + logo) rồi chia sẻ dạng ảnh sang app khác */
export function ShareCardSheet({ post, onClose }: { post: ShareCardPost | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(width - 48, CARD_MAX_WIDTH);
  const photoSize = cardWidth - PAD * 2;
  const cardRef = useRef<ComponentRef<typeof View>>(null);
  const [loadedUri, setLoadedUri] = useState<string | null>(null);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [shownFor, setShownFor] = useState(post);
  // Mở thẻ khác (hoặc đóng) → chờ ảnh tải lại rồi mới cho chụp
  if (post !== shownFor) {
    setShownFor(post);
    setLoadedUri(null);
    setFailedUri(null);
  }
  const ready = !!post && loadedUri === post.image_url;
  // Ảnh tải hỏng → không cho chia sẻ thẻ trống, cho tải lại
  const failed = !!post && !ready && failedUri === post.image_url;
  const reload = () => {
    setFailedUri(null);
    setAttempt((n) => n + 1);
  };

  const share = async () => {
    if (!cardRef.current || busy) return;
    setBusy(true);
    try {
      if (!(await Sharing.isAvailableAsync())) {
        appAlert('Máy này không chia sẻ được ảnh');
        return;
      }
      const uri = await captureRef(cardRef, { format: 'jpg', quality: 0.92, result: 'tmpfile' });
      await Sharing.shareAsync(uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg', dialogTitle: 'Chia sẻ check-in' });
    } catch (e: any) {
      console.warn('Không chia sẻ được thẻ:', e?.message ?? e);
      appAlert('Không chia sẻ được');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={!!post} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.backdrop, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" />
        {post && (
          <>
            {/* Khung ngoài bo góc cho đẹp lúc xem trước; ảnh xuất ra là phần bên trong (góc vuông, không bị viền đen) */}
            <View style={[styles.cardClip, { width: cardWidth }]}>
              <View ref={cardRef} collapsable={false} style={styles.card}>
                <View style={[styles.photo, { width: photoSize, height: photoSize }]}>
                  <Image
                    key={`${post.image_url}#${attempt}`}
                    source={{ uri: post.image_url }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                    onLoad={() => setLoadedUri(post.image_url)}
                    onError={() => setFailedUri(post.image_url)}
                  />
                  {post.caption ? (
                    <View style={styles.captionPill}>
                      <Text style={styles.captionText} numberOfLines={2}>
                        {post.caption}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {post.place ? (
                  <View style={styles.placeRow}>
                    <Ionicons name="location" size={18} color={L.accent} />
                    <Text style={styles.placeName} numberOfLines={2}>
                      {post.place.name}
                    </Text>
                  </View>
                ) : null}

                {post.dish ? (
                  <View style={styles.dishChip}>
                    <Ionicons name="restaurant" size={13} color={L.brown} />
                    <Text style={styles.dishText} numberOfLines={1}>
                      {post.dish}
                      {post.price ? ` · ${formatMoney(post.price)}` : ''}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.footer}>
                  <Text style={styles.date}>{formatDate(post.created_at)}</Text>
                  <View style={styles.brand}>
                    <BrandMark size={20} pin={L.accent} fork={L.onAccent} />
                    <Text style={styles.brandText}>Forket</Text>
                  </View>
                </View>
              </View>
            </View>

            <View style={[styles.actions, { width: cardWidth }]}>
              <Button label="Đóng" variant="secondary" full onPress={onClose} style={styles.btn} />
              {failed ? (
                <Button label="Thử lại" icon="refresh" full onPress={reload} style={styles.btn} />
              ) : (
                <Button
                  label="Chia sẻ"
                  icon={SHARE_ICON}
                  full
                  // Chờ ảnh tải xong mới chụp được thẻ
                  loading={!ready || busy}
                  onPress={share}
                  accessibilityLabel="Chia sẻ ảnh"
                  style={styles.btn}
                />
              )}
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    backgroundColor: 'rgba(23,19,14,0.82)',
  },
  cardClip: { borderRadius: radius.sheet, borderCurve: 'continuous', overflow: 'hidden' },
  card: { backgroundColor: L.bg, padding: PAD, gap: 10 },
  photo: { borderRadius: radius.card, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: L.surfaceHigh },
  captionPill: {
    position: 'absolute',
    bottom: 14,
    alignSelf: 'center',
    maxWidth: '86%',
    backgroundColor: L.overlay,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  captionText: { color: L.onPhoto, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  placeName: { flex: 1, color: L.text, fontSize: 18, lineHeight: 24, fontWeight: '800' },
  dishChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    backgroundColor: L.caramelSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  dishText: { flexShrink: 1, color: L.brown, fontSize: 13, fontWeight: '700' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  date: { color: L.textMuted, fontSize: 13, fontWeight: '600' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  brandText: { color: L.accent, fontSize: 16, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 10 },
  // 2 nút chia đều hàng
  btn: { flex: 1 },
});
