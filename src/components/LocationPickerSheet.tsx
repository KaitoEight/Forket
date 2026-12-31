import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { MapPointPicker } from '@/components/MapPointPicker';
import { colors, radius } from '@/constants/theme';
import {
  friendlyError,
  normalizeName,
  searchAddress,
  searchPlaces,
  type AddressSuggestion,
  type CurrentLocation,
  type MapPlace,
} from '@/services/placeService';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Vị trí đang dùng (để hiện địa chỉ và ưu tiên kết quả gần đó) */
  current: CurrentLocation | null;
  /** Quay về vị trí GPS hiện tại */
  onUseGps: () => Promise<void>;
  /** Chọn 1 điểm (địa chỉ / ghim trên bản đồ). newPlaceName: tên quán mới muốn thêm ở đó */
  onPickAddress: (loc: CurrentLocation, newPlaceName?: string) => Promise<void>;
  /** Chọn 1 quán đã lưu trên Forket */
  onPickPlace: (place: MapPlace) => Promise<void>;
};

/** Màn đặt ghim đang mở: từ đâu, địa chỉ kèm theo, và tên quán mới (nếu đang thêm quán) */
type PinStep = {
  start: { latitude: number; longitude: number } | null;
  address?: string;
  typed?: boolean;
  newPlaceName?: string;
};

/** Chọn vị trí check-in: GPS hiện tại, quán đã lưu, địa chỉ (có gợi ý), hoặc đặt ghim trên bản đồ */
export function LocationPickerSheet({ visible, onClose, current, onUseGps, onPickAddress, onPickPlace }: Props) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState<MapPlace[]>([]);
  // Kết quả địa chỉ kèm từ khoá đã tìm (gõ tiếp thì ẩn kết quả cũ)
  const [addresses, setAddresses] = useState<{ q: string; list: AddressSuggestion[] } | null>(null);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [applying, setApplying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pin, setPin] = useState<PinStep | null>(null);

  const q = query.trim();

  // Quán đã lưu trên Forket: tìm ngay khi ngừng gõ 300ms
  useEffect(() => {
    if (!visible || !q) return;
    let cancelled = false;
    const t = setTimeout(() => {
      setSearchingPlaces(true);
      searchPlaces(q, current)
        .then((list) => !cancelled && setPlaces(list.slice(0, 5)))
        .catch(() => !cancelled && setPlaces([]))
        .finally(() => !cancelled && setSearchingPlaces(false));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, visible, current]);

  // Địa chỉ (OpenStreetMap): chỉ tìm khi bấm Tìm trên bàn phím / dòng "Tìm địa chỉ", không tìm theo từng chữ gõ
  const findAddress = () => {
    const text = q;
    // Bàn phím che mất kết quả bên dưới → đóng lại
    Keyboard.dismiss();
    if (text.length < 3 || searchingAddress || addresses?.q === text) return;
    setSearchingAddress(true);
    searchAddress(text, current)
      .then((list) => setAddresses({ q: text, list }))
      .catch(() => setAddresses({ q: text, list: [] }))
      .finally(() => setSearchingAddress(false));
  };

  const reset = () => {
    setQuery('');
    setPlaces([]);
    setAddresses(null);
    setError(null);
    setPin(null);
  };

  const run = async (key: string, action: () => Promise<void>) => {
    setApplying(key);
    setError(null);
    try {
      await action();
      reset();
      onClose();
    } catch (e) {
      setError(friendlyError(e) ?? 'Không dùng được vị trí này');
    } finally {
      setApplying(null);
    }
  };

  const close = () => {
    reset();
    onClose();
  };

  const openPin = (step: PinStep) => {
    Keyboard.dismiss();
    setPin(step);
  };

  const showPlaces = q.length > 0 ? places : [];
  const addressDone = q.length >= 3 && addresses?.q === q;
  const showAddresses = addressDone && addresses ? addresses.list : [];
  const searching = searchingPlaces || searchingAddress;
  // Đã tìm mà bản đồ không biết địa chỉ này → vẫn dùng được: đặt ghim, giữ địa chỉ vừa gõ
  const unknownAddress = addressDone && showAddresses.length === 0;
  const here = current ? { latitude: current.latitude, longitude: current.longitude } : null;
  // Gõ tên quán (không phải số nhà) mà chưa có quán nào trùng tên → cho thêm quán mới
  const canAddPlace =
    q.length >= 2 && !/^\d/.test(q) && !places.some((p) => normalizeName(p.name) === normalizeName(q));

  if (pin) {
    return (
      <Modal visible={visible} transparent animationType="slide" onRequestClose={() => setPin(null)}>
        <MapPointPicker
          start={pin.start}
          address={pin.address}
          typed={pin.typed}
          onBack={() => setPin(null)}
          onPickPoint={async (loc) => {
            await onPickAddress(loc, pin.newPlaceName);
            close();
          }}
          onPickPlace={async (p) => {
            await onPickPlace(p);
            close();
          }}
        />
      </Modal>
    );
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <Pressable style={styles.flex} onPress={close} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />
          <Text style={styles.title}>Chọn vị trí</Text>

          <View style={styles.search}>
            <Ionicons name="search" size={18} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={findAddress}
              placeholder="Tìm quán hoặc địa chỉ"
              placeholderTextColor={colors.textMuted}
              autoCorrect={false}
              returnKeyType="search"
            />
            {searching ? (
              <ActivityIndicator size="small" color={colors.textMuted} />
            ) : (
              !!query && (
                <Pressable hitSlop={12} onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Xoá nội dung tìm kiếm">
                  <Ionicons name="close-circle" size={18} color={colors.textMuted} />
                </Pressable>
              )
            )}
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
            {error && <Text style={styles.error}>{error}</Text>}

            {/* GPS luôn ở đầu */}
            <Row
              icon="locate"
              iconTint={colors.accent}
              title="Vị trí hiện tại (GPS)"
              sub={current && !current.custom ? current.address || 'Đang dùng' : 'Dùng vị trí thật của bạn'}
              active={!!current && !current.custom}
              busy={applying === 'gps'}
              onPress={() => run('gps', onUseGps)}
            />

            <Row
              icon="map"
              iconTint={colors.brown}
              title="Chọn trên bản đồ"
              sub={unknownAddress ? q : undefined}
              onPress={() => openPin(unknownAddress ? { start: here, address: q, typed: true } : { start: here })}
            />

            {canAddPlace && (
              <Row
                icon="add"
                iconTint={colors.accent}
                title={`Thêm quán mới “${q}”`}
                onPress={() => openPin({ start: here, address: current?.address, newPlaceName: q })}
              />
            )}

            {current?.custom && (
              <Row
                icon="pin"
                iconTint={colors.caramel}
                title="Đang dùng địa chỉ bạn chọn"
                sub={current.address}
                active
              />
            )}

            {showPlaces.length > 0 && <Text style={styles.section}>Quán đã lưu trên Forket</Text>}
            {showPlaces.map((p) => (
              <Row
                key={`p-${p.id}`}
                icon="restaurant"
                iconTint={colors.caramel}
                title={p.name}
                sub={p.address ?? ''}
                busy={applying === `p-${p.id}`}
                onPress={() => run(`p-${p.id}`, () => onPickPlace(p))}
              />
            ))}

            {q.length >= 3 && !addressDone && (
              <Row
                icon="search"
                iconTint={colors.brown}
                title={`Tìm địa chỉ “${q}”`}
                busy={searchingAddress}
                onPress={findAddress}
              />
            )}

            {showAddresses.length > 0 && <Text style={styles.section}>Địa chỉ</Text>}
            {showAddresses.map((a) => (
              <Row
                key={`a-${a.id}`}
                icon="location"
                iconTint={colors.brown}
                title={a.title}
                sub={a.subtitle}
                // Mở bản đồ tại đó: thấy ngay các quán xung quanh, chỉnh ghim cho đúng cửa
                onPress={() => openPin({ start: { latitude: a.lat, longitude: a.lng }, address: a.address })}
              />
            ))}

            {unknownAddress && !searching && <Text style={styles.empty}>Không tìm thấy địa chỉ “{q}”</Text>}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Row({
  icon,
  iconTint,
  title,
  sub,
  active,
  busy,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconTint: string;
  title: string;
  sub?: string;
  active?: boolean;
  busy?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      style={({ pressed }) => [styles.row, active && styles.rowActive, pressed && onPress && styles.rowPressed]}
      onPress={onPress}
      disabled={!onPress || busy}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={sub ? `${title}, ${sub}` : title}
      accessibilityState={{ selected: !!active, busy: !!busy, disabled: !onPress || !!busy }}
    >
      <View style={[styles.rowIcon, { backgroundColor: `${iconTint}22` }]}>
        <Ionicons name={icon} size={18} color={iconTint} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        {!!sub && (
          <Text style={styles.rowSub} numberOfLines={2}>
            {sub}
          </Text>
        )}
      </View>
      {busy ? (
        <ActivityIndicator size="small" color={colors.accent} />
      ) : (
        active && <Ionicons name="checkmark-circle" size={20} color={colors.accent} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 10,
    paddingHorizontal: 16,
    maxHeight: '85%',
    gap: 10,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    height: 48,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 15 },
  list: { paddingBottom: 8, gap: 2 },
  section: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginTop: 10,
    marginBottom: 2,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 14 },
  rowActive: { backgroundColor: colors.accentSoft },
  rowPressed: { backgroundColor: colors.surface },
  rowIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  rowSub: { color: colors.textMuted, fontSize: 12, lineHeight: 16, marginTop: 1 },
  error: { color: colors.danger, fontSize: 14, marginBottom: 6 },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', paddingVertical: 20, lineHeight: 20 },
});
