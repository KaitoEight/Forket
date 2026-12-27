import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { tagLabel } from '@/constants/placeTags';
import { colors, radius } from '@/constants/theme';
import { fetchConversations } from '@/services/chatService';
import { fetchGroupMustTry, useMustTryIds } from '@/services/mustTryService';
import {
  distanceMeters,
  fetchPlacesByIds,
  fetchPlacesInView,
  formatDistance,
  friendlyError,
  getQuickPosition,
  LocationPermissionError,
  type MapPlace,
} from '@/services/placeService';
import { askOpenSettings } from '@/lib/permissions';

type Pos = { latitude: number; longitude: number };
type Candidate = { place: MapPlace; badges: string[] };
type Group = { id: string; title: string };

const RADIUS_OPTIONS = [
  { key: '1', label: '1 km' },
  { key: '3', label: '3 km' },
  { key: '5', label: '5 km' },
] as const;
const ROLL_MS = 1500;
// Tên nhóm dài → cắt bớt cho chip không tràn khung
const GROUP_LABEL_MAX = 24;

type Sources = {
  pos: Pos | null;
  near: boolean;
  radiusKm: number;
  mine: boolean;
  mineIds: string[];
  groups: Group[];
};

/** Gom các quán từ những nguồn đã chọn (hợp, bỏ trùng); mỗi quán kèm lý do được chọn */
async function buildPool(src: Sources): Promise<Candidate[]> {
  const byId = new Map<string, Candidate>();
  const add = (p: MapPlace, badge: string) => {
    const cur = byId.get(p.id);
    if (cur) cur.badges.push(badge);
    else byId.set(p.id, { place: p, badges: [badge] });
  };

  if (src.near && src.pos) {
    const { latitude: lat, longitude: lng } = src.pos;
    const dLat = src.radiusKm / 111.32;
    const dLng = src.radiusKm / (111.32 * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
    const found = await fetchPlacesInView(
      { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng },
      300
    );
    for (const p of found) {
      if (distanceMeters(lat, lng, p.lat, p.lng) <= src.radiusKm * 1000) add(p, `Trong ${src.radiusKm}km quanh bạn`);
    }
  }

  // Yêu thích của tôi + của từng nhóm → tải thông tin quán một lần
  const groupHits: { group: Group; placeId: string; count: number }[] = [];
  if (src.groups.length > 0) {
    const results = await Promise.all(src.groups.map((g) => fetchGroupMustTry(g.id)));
    results.forEach((rows, i) => {
      for (const r of rows) groupHits.push({ group: src.groups[i], placeId: r.place_id, count: r.user_ids.length });
    });
  }
  const wanted = new Set<string>([...(src.mine ? src.mineIds : []), ...groupHits.map((h) => h.placeId)]);
  const loaded = new Map<string, MapPlace>();
  for (const id of wanted) {
    const known = byId.get(id);
    if (known) loaded.set(id, known.place);
  }
  const missing = [...wanted].filter((id) => !loaded.has(id));
  for (const p of await fetchPlacesByIds(missing)) loaded.set(p.id, p);

  if (src.mine) {
    for (const id of src.mineIds) {
      const p = loaded.get(id);
      if (p) add(p, '❤️ Yêu thích của bạn');
    }
  }
  for (const h of groupHits) {
    const p = loaded.get(h.placeId);
    if (p) add(p, `❤️ ${h.count} người trong “${h.group.title}” muốn thử`);
  }
  return [...byId.values()];
}

type Props = {
  userPos: Pos | null;
  onClose: () => void;
  /** Xem quán trên bản đồ */
  onOpenPlace: (place: MapPlace) => void;
  onDirections: (place: MapPlace) => void;
  /** Rủ bạn đi quán này (mở màn gửi quán vào chat) */
  onInvite: (place: MapPlace) => void;
};

/** "Hôm nay ăn gì?": chọn ngẫu nhiên 1 quán trong bán kính quanh tôi, Yêu thích của tôi và / hoặc Yêu thích của các nhóm chat */
export function WhatToEatSheet({ userPos, onClose, onOpenPlace, onDirections, onInvite }: Props) {
  const insets = useSafeAreaInsets();
  const mustTry = useMustTryIds();
  const mineIds = [...mustTry];

  const [pos, setPos] = useState<Pos | null>(userPos);
  const [near, setNear] = useState(true);
  const [radiusKm, setRadiusKm] = useState(3);
  const [mine, setMine] = useState(false);
  const [groupList, setGroupList] = useState<Group[]>([]);
  const [groupIds, setGroupIds] = useState<Set<string>>(new Set());
  const [locating, setLocating] = useState(false);

  // Nguồn đã chọn → khoá để biết kết quả tải về còn đúng không (loading = kết quả chưa khớp khoá hiện tại)
  const groups = groupList.filter((g) => groupIds.has(g.id));
  const key = JSON.stringify([
    near && pos ? [pos.latitude.toFixed(3), pos.longitude.toFixed(3), radiusKm] : null,
    mine ? mineIds.sort() : null,
    groups.map((g) => g.id).sort(),
  ]);
  const [loaded, setLoaded] = useState<{ key: string; pool: Candidate[]; error: string | null } | null>(null);
  const loading = loaded?.key !== key;
  const pool = loaded?.key === key ? loaded.pool : [];
  const poolRef = useRef<Candidate[]>([]);

  // ---------- Quay ----------
  const [shown, setShown] = useState<Candidate | null>(null);
  const [rolling, setRolling] = useState(false);
  const timers = useRef<{ iv?: ReturnType<typeof setInterval>; to?: ReturnType<typeof setTimeout> }>({});
  const lastId = useRef<string | null>(null);
  const autoRoll = useRef(true); // lắc máy xong là ra quán luôn, không cần bấm thêm
  // Bản mới nhất của quán đang hiện + đang quay hay không (đọc trong lúc tải xong danh sách mới)
  const shownRef = useRef<Candidate | null>(null);
  const rollingRef = useRef(false);
  useEffect(() => {
    shownRef.current = shown;
    rollingRef.current = rolling;
  }, [shown, rolling]);

  const stopRoll = useCallback(() => {
    clearInterval(timers.current.iv);
    clearTimeout(timers.current.to);
    rollingRef.current = false;
    setRolling(false);
  }, []);

  const startRoll = useCallback((list: Candidate[]) => {
    if (list.length === 0) return;
    clearInterval(timers.current.iv);
    clearTimeout(timers.current.to);
    rollingRef.current = true;
    setRolling(true);
    const pick = () => setShown(list[Math.floor(Math.random() * list.length)]);
    pick(); // hiện ngay 1 quán, không để trống khung trong lúc chờ nhịp quay đầu tiên
    timers.current.iv = setInterval(pick, 90);
    timers.current.to = setTimeout(() => {
      clearInterval(timers.current.iv);
      // Quay lại thì không trúng đúng quán vừa ra (nếu còn lựa chọn khác)
      const choices = list.length > 1 ? list.filter((c) => c.place.id !== lastId.current) : list;
      const final = choices[Math.floor(Math.random() * choices.length)];
      lastId.current = final.place.id;
      setShown(final);
      rollingRef.current = false;
      setRolling(false);
      try {
        Vibration.vibrate(40);
      } catch {
        // thiết bị không rung được → bỏ qua
      }
    }, ROLL_MS);
  }, []);

  useEffect(
    () => () => {
      clearInterval(timers.current.iv);
      clearTimeout(timers.current.to);
    },
    []
  );

  // Nhóm chat của tôi (để chọn Yêu thích của nhóm)
  useEffect(() => {
    let active = true;
    fetchConversations()
      .then((list) => {
        if (!active) return;
        setGroupList(
          list.filter((c) => c.is_group && c.conversation_id).map((c) => ({ id: c.conversation_id!, title: c.title }))
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Tải danh sách quán mỗi khi đổi nguồn
  useEffect(() => {
    let active = true;
    const src: Sources = { pos, near, radiusKm, mine, mineIds: [...mustTry], groups: groupList.filter((g) => groupIds.has(g.id)) };
    buildPool(src)
      .then((list) => {
        if (!active) return;
        poolRef.current = list;
        setLoaded({ key, pool: list, error: null });
        if (autoRoll.current && list.length > 0) {
          autoRoll.current = false;
          startRoll(list);
          return;
        }
        // Đổi nguồn mà quán đang hiện không còn trong danh sách (hoặc đang quay dở với danh sách cũ) → quay lại
        const cur = shownRef.current;
        const stale = rollingRef.current || (cur && !list.some((c) => c.place.id === cur.place.id));
        if (!stale) return;
        if (list.length > 0) startRoll(list);
        else {
          stopRoll();
          setShown(null);
        }
      })
      .catch((e) => {
        if (!active) return;
        setLoaded({ key, pool: [], error: friendlyError(e) ?? 'Không tải được quán' });
        stopRoll();
        setShown(null);
      });
    return () => {
      active = false;
    };
    // `key` đã gồm mọi nguồn; các giá trị còn lại chỉ để đọc
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const locate = async () => {
    setLocating(true);
    try {
      const c = await getQuickPosition();
      setPos({ latitude: c.latitude, longitude: c.longitude });
    } catch (e) {
      if (e instanceof LocationPermissionError && e.blocked) askOpenSettings('Cần quyền vị trí');
      else console.warn('Không lấy được vị trí:', e);
    } finally {
      setLocating(false);
    }
  };

  const toggleGroup = (id: string) =>
    setGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const noSource = !near && !mine && groupIds.size === 0;
  const result = shown && !rolling ? shown : null;
  const distance = shown && pos ? formatDistance(distanceMeters(pos.latitude, pos.longitude, shown.place.lat, shown.place.lng)) : null;
  const error = loaded?.key === key ? loaded.error : null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.flex} onPress={onClose} accessibilityLabel="Đóng" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.handle} />
          <View style={styles.head}>
            <Text style={styles.title}>🎲 Hôm nay ăn gì?</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {/* Nguồn */}
            <Text style={styles.label}>Chọn trong…</Text>
            <View style={styles.chips}>
              <Chip icon="navigate" label="Gần tôi" selected={near} onPress={() => setNear((v) => !v)} />
              <Chip icon="heart" label="Yêu thích" selected={mine} onPress={() => setMine((v) => !v)} />
              {groupList.map((g) => (
                <Chip
                  key={g.id}
                  icon="people"
                  label={g.title.length > GROUP_LABEL_MAX ? `${g.title.slice(0, GROUP_LABEL_MAX - 1)}…` : g.title}
                  accessibilityLabel={g.title}
                  selected={groupIds.has(g.id)}
                  onPress={() => toggleGroup(g.id)}
                />
              ))}
            </View>
            {near && (
              <SegmentedControl
                options={RADIUS_OPTIONS}
                value={String(radiusKm) as (typeof RADIUS_OPTIONS)[number]['key']}
                onChange={(k) => setRadiusKm(Number(k))}
              />
            )}
            {near && !pos && (
              <Button variant="ghost" size="sm" icon="locate" label="Bật vị trí" onPress={locate} loading={locating} />
            )}

            {/* Kết quả */}
            <View style={styles.resultBox}>
              {noSource ? (
                <Text style={styles.empty}>Chưa chọn nguồn</Text>
              ) : error ? (
                <Text style={styles.errorText}>{error}</Text>
              ) : loading && !shown ? (
                <ActivityIndicator color={colors.accent} />
              ) : !shown ? (
                <Text style={styles.empty}>Chưa có quán</Text>
              ) : (
                <>
                  <View style={[styles.cover, rolling && styles.coverRolling]}>
                    {shown.place.cover_url ? (
                      <Image source={{ uri: shown.place.cover_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
                    ) : (
                      <Ionicons name="restaurant" size={34} color={colors.caramel} />
                    )}
                  </View>
                  <Text style={[styles.placeName, rolling && styles.rolling]} numberOfLines={2}>
                    {shown.place.name}
                  </Text>
                  {!rolling && (
                    <>
                      <Text style={styles.meta} numberOfLines={2}>
                        {[
                          shown.place.avg_rating != null ? `★ ${shown.place.avg_rating.toFixed(1)}` : null,
                          shown.place.tags.slice(0, 2).map(tagLabel).join(' · ') || null,
                          distance,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                      {!!shown.place.address && (
                        <Text style={styles.address} numberOfLines={2}>
                          {shown.place.address}
                        </Text>
                      )}
                      <View style={styles.badges}>
                        {shown.badges.slice(0, 3).map((b) => (
                          <View key={b} style={styles.badge}>
                            <Text style={styles.badgeText} numberOfLines={1}>
                              {b}
                            </Text>
                          </View>
                        ))}
                      </View>
                    </>
                  )}
                </>
              )}
            </View>
          </ScrollView>

          {/* Hành động */}
          <View style={styles.actions}>
            {result ? (
              <>
                <Button icon="paper-plane" label="Rủ bạn đi" onPress={() => onInvite(result.place)} style={styles.grow} />
                <Button variant="secondary" icon="navigate" label="Chỉ đường" onPress={() => onDirections(result.place)} />
                <Button variant="secondary" icon="map" label="Bản đồ" onPress={() => onOpenPlace(result.place)} />
              </>
            ) : null}
            <Button
              variant={result ? 'soft' : 'primary'}
              icon="shuffle"
              label={rolling ? 'Đang quay…' : shown ? 'Quay lần nữa' : 'Quay'}
              onPress={() => startRoll(poolRef.current)}
              disabled={rolling || pool.length === 0}
              full
              style={styles.rollBtn}
            />
          </View>
        </View>
      </View>
    </Modal>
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
    maxHeight: '92%',
    gap: 8,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.text, fontSize: 20, fontWeight: '900' },
  body: { gap: 10, paddingVertical: 8 },
  label: { color: colors.text, fontWeight: '700', fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  resultBox: {
    minHeight: 190,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 24,
    padding: 16,
    marginTop: 4,
  },
  cover: {
    width: 120,
    height: 90,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: colors.caramelSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverRolling: { opacity: 0.6 },
  placeName: { color: colors.text, fontSize: 22, fontWeight: '900', textAlign: 'center' },
  rolling: { color: colors.textMuted },
  meta: { color: colors.brown, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  address: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center', marginTop: 2 },
  badge: { maxWidth: '100%', backgroundColor: colors.accentSoft, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  empty: { color: colors.textMuted, fontSize: 14, textAlign: 'center', lineHeight: 21 },
  errorText: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  grow: { flexGrow: 1 },
  rollBtn: { flexBasis: '100%' },
});
