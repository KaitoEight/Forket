import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { IconButton } from '@/components/IconButton';
import { PhotoViewer } from '@/components/PhotoViewer';
import { ScreenHeader } from '@/components/SettingsUI';
import { SHARE_ICON, ShareCardSheet, canShareCard, type ShareCardPost } from '@/components/ShareCardSheet';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, radius, shadowSm, statusBarStyle, type } from '@/constants/theme';
import { formatMoney } from '@/lib/money';
import {
  computeStreak,
  dayKey,
  fetchCheckInDays,
  fetchMonthPosts,
  fetchOnThisDay,
  monthGrid,
  type DiaryPost,
  type Streak,
} from '@/services/diaryService';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WEEKDAY_NAMES = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const GAP = 6;

const two = (n: number) => (n < 10 ? `0${n}` : `${n}`);

function clock(iso: string) {
  const d = new Date(iso);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

function fullDate(iso: string) {
  const d = new Date(iso);
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** Ảnh đang mở toàn màn hình: ảnh của 1 ngày trong lịch, hoặc dải "Ngày này năm trước" (hiện cả ngày tháng năm) */
type Viewer = { posts: DiaryPost[]; index: number; title: string; withDate?: boolean };

/** Nhật ký ăn uống: lịch tháng có ảnh từng ngày + chuỗi ngày check-in liên tiếp */
export default function DiaryScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const now = new Date();
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [posts, setPosts] = useState<DiaryPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [streak, setStreak] = useState<Streak | null>(null);
  const [memories, setMemories] = useState<DiaryPost[]>([]);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [sharePost, setSharePost] = useState<ShareCardPost | null>(null);

  const isCurrentMonth = cursor.year === now.getFullYear() && cursor.month === now.getMonth();
  const todayKey = dayKey(now);

  useEffect(() => {
    let active = true;
    fetchCheckInDays()
      .then((days) => active && setStreak(computeStreak(days)))
      .catch(() => {});
    // Không có ảnh ngày này ở năm trước / lỗi → không hiện dải
    fetchOnThisDay()
      .then((list) => active && setMemories(list))
      .catch((e) => console.warn('Không tải được "Ngày này năm trước":', e?.message ?? e));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetchMonthPosts(cursor.year, cursor.month)
      .then((data) => {
        if (!active) return;
        setPosts(data);
        setFailed(false);
      })
      .catch((e) => {
        if (!active) return;
        console.warn('Không tải được nhật ký:', e?.message ?? e);
        setFailed(true);
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [cursor, reload]);

  // Ảnh theo từng ngày, mới → cũ (ảnh đầu tiên làm ảnh bìa của ô lịch)
  const byDay = useMemo(() => {
    const map = new Map<string, DiaryPost[]>();
    for (let i = posts.length - 1; i >= 0; i--) {
      const p = posts[i];
      const key = dayKey(new Date(p.created_at));
      const list = map.get(key);
      if (list) list.push(p);
      else map.set(key, [p]);
    }
    return map;
  }, [posts]);

  const spent = posts.reduce((sum, p) => sum + (p.price ?? 0), 0);
  const cells = monthGrid(cursor.year, cursor.month);
  const cell = Math.floor((Math.min(width, 560) - 32 - GAP * 6) / 7);
  const viewerPosts = viewer?.posts ?? [];

  const shiftMonth = (delta: number) => {
    setViewer(null);
    setLoading(true);
    setFailed(false);
    setCursor((c) => {
      const d = new Date(c.year, c.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const retry = () => {
    setLoading(true);
    setFailed(false);
    setReload((n) => n + 1);
  };

  const dayTitle = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return `${WEEKDAY_NAMES[date.getDay()]}, ${d}/${m}`;
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title="Nhật ký" />

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
        {memories.length > 0 && (
          <View style={styles.memories}>
            <Text style={styles.memoriesTitle} accessibilityRole="header">
              Ngày này năm trước
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.memoryRow}>
              {memories.map((p, i) => {
                const year = new Date(p.created_at).getFullYear();
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => setViewer({ posts: memories, index: i, title: 'Ngày này năm trước', withDate: true })}
                    accessibilityRole="button"
                    accessibilityLabel={[`Năm ${year}`, p.place?.name, p.dish].filter(Boolean).join(', ')}
                    style={({ pressed }) => [styles.memory, pressed && styles.pressed]}
                  >
                    <Image
                      source={{ uri: p.thumb_url ?? p.image_url }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      transition={120}
                    />
                    <View style={styles.memoryShade} />
                    <Text style={styles.memoryYear}>{year}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        <View style={styles.streakCard}>
          <View style={styles.streakMain}>
            <View style={[styles.flame, streak?.today ? styles.flameOn : styles.flameOff]}>
              <Ionicons
                name={streak?.today ? 'flame' : 'flame-outline'}
                size={24}
                color={streak?.today ? colors.onCaramel : colors.caramelText}
              />
            </View>
            <View>
              <Text style={styles.streakValue}>{streak ? `${streak.current} ngày` : '–'}</Text>
              <Text style={styles.streakLabel}>Chuỗi hiện tại</Text>
            </View>
          </View>
          <View style={styles.divider} />
          <View style={styles.streakBest}>
            <Text style={styles.streakValue}>{streak ? `${streak.best} ngày` : '–'}</Text>
            <Text style={styles.streakLabel}>Kỷ lục</Text>
          </View>
        </View>

        <View style={styles.monthNav}>
          <IconButton icon="chevron-back" label="Tháng trước" subtle onPress={() => shiftMonth(-1)} />
          <Text style={styles.monthTitle} accessibilityRole="header">
            Tháng {cursor.month + 1}/{cursor.year}
          </Text>
          <IconButton
            icon="chevron-forward"
            label="Tháng sau"
            subtle
            disabled={isCurrentMonth}
            onPress={() => shiftMonth(1)}
          />
        </View>

        <View style={styles.summary}>
          <Mini value={String(posts.length)} label="Check-in" />
          <View style={styles.divider} />
          <Mini value={String(byDay.size)} label="Ngày" />
          <View style={styles.divider} />
          <Mini value={spent > 0 ? formatMoney(spent) : '–'} label="Chi tiêu" />
        </View>

        {failed ? (
          <EmptyState
            compact
            icon="cloud-offline-outline"
            title="Không tải được"
            action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
          />
        ) : (
          <View>
            <View style={styles.weekRow}>
              {WEEKDAYS.map((w) => (
                <Text key={w} style={[styles.weekday, { width: cell }]}>
                  {w}
                </Text>
              ))}
            </View>
            <View style={[styles.grid, loading && styles.loadingGrid]}>
              {cells.map((date, i) => {
                if (!date) return <View key={`blank-${i}`} style={{ width: cell, height: cell }} />;
                const key = dayKey(date);
                const list = byDay.get(key);
                const isToday = key === todayKey;
                const future = date.getTime() > now.getTime() && !isToday;
                const cover = list?.[0];
                return (
                  <Pressable
                    key={key}
                    disabled={future || (!list && !isToday)}
                    onPress={() =>
                      list ? setViewer({ posts: list, index: 0, title: dayTitle(key) }) : router.push('/camera')
                    }
                    accessibilityRole={list || isToday ? 'button' : undefined}
                    accessibilityLabel={
                      list
                        ? `${date.getDate()} tháng ${date.getMonth() + 1}, ${list.length} ảnh`
                        : isToday
                          ? 'Check-in hôm nay'
                          : `${date.getDate()} tháng ${date.getMonth() + 1}`
                    }
                    style={({ pressed }) => [
                      styles.cell,
                      { width: cell, height: cell },
                      !cover && styles.cellEmpty,
                      isToday && styles.cellToday,
                      future && styles.cellFuture,
                      pressed && styles.pressed,
                    ]}
                  >
                    {cover ? (
                      <>
                        <Image
                          source={{ uri: cover.thumb_url ?? cover.image_url }}
                          style={StyleSheet.absoluteFill}
                          contentFit="cover"
                          transition={120}
                        />
                        <View style={styles.cellShade} />
                        <Text style={styles.cellNumberOnPhoto}>{date.getDate()}</Text>
                        {list && list.length > 1 && (
                          <View style={styles.countBadge}>
                            <Text style={styles.countText}>{list.length}</Text>
                          </View>
                        )}
                      </>
                    ) : isToday ? (
                      <Ionicons name="camera-outline" size={18} color={colors.accentText} />
                    ) : (
                      <Text style={styles.cellNumber}>{date.getDate()}</Text>
                    )}
                  </Pressable>
                );
              })}
            </View>
            {loading && <ActivityIndicator color={colors.accent} style={styles.loader} />}
          </View>
        )}
      </ScrollView>

      <PhotoViewer
        photos={viewerPosts}
        index={viewer ? viewer.index : null}
        title={viewer?.title}
        onClose={() => setViewer(null)}
        footer={(photo) => {
          const post = viewerPosts.find((p) => p.id === photo.id);
          if (!post) return null;
          const dish = post.dish ? `${post.dish}${post.price ? ` · ${formatMoney(post.price)}` : ''}` : null;
          const when = viewer?.withDate ? fullDate(post.created_at) : clock(post.created_at);
          return (
            <View style={styles.viewerFooter}>
              <Text style={styles.viewerMeta} numberOfLines={2}>
                {[when, post.place?.name, dish].filter(Boolean).join(' · ')}
              </Text>
              {canShareCard && (
                <Pressable
                  style={({ pressed }) => [styles.viewerShare, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel="Chia sẻ"
                  onPress={() => {
                    // Đóng bảng xem ảnh trước, để thẻ chia sẻ không bị nằm dưới Modal
                    setViewer(null);
                    setTimeout(() => setSharePost(post), 300);
                  }}
                >
                  <Ionicons name={SHARE_ICON} size={18} color={colors.onAccent} />
                  <Text style={styles.viewerShareText}>Chia sẻ</Text>
                </Pressable>
              )}
            </View>
          );
        }}
      />

      <ShareCardSheet post={sharePost} onClose={() => setSharePost(null)} />
    </View>
  );
}

function Mini({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.mini}>
      <Text style={styles.miniValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
        {value}
      </Text>
      <Text style={styles.miniLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 16, alignSelf: 'center', width: '100%', maxWidth: 560 },
  memories: { gap: 8 },
  memoriesTitle: { ...type.overline, color: colors.textMuted, marginLeft: 4 },
  memoryRow: { gap: 8 },
  memory: {
    width: 92,
    height: 92,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: colors.surfaceHigh,
  },
  memoryShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 32, backgroundColor: 'rgba(0,0,0,0.28)' },
  memoryYear: {
    position: 'absolute',
    left: 8,
    bottom: 6,
    color: colors.onPhoto,
    fontSize: 13,
    fontWeight: '800',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 3,
  },
  streakCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingVertical: 14,
    paddingHorizontal: 16,
    ...shadowSm,
  },
  streakMain: { flex: 1.4, flexDirection: 'row', alignItems: 'center', gap: 12 },
  flame: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  flameOn: { backgroundColor: colors.caramel },
  flameOff: { backgroundColor: colors.caramelSoft },
  streakBest: { flex: 1, alignItems: 'center' },
  streakValue: { color: colors.text, fontSize: 20, lineHeight: 26, fontWeight: '800' },
  streakLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '500' },
  divider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: colors.border, marginHorizontal: 4 },
  monthNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthTitle: { color: colors.text, fontSize: 17, lineHeight: 23, fontWeight: '700' },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    paddingVertical: 12,
    ...shadowSm,
  },
  mini: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 6 },
  miniValue: { color: colors.text, fontSize: 17, lineHeight: 23, fontWeight: '800' },
  miniLabel: { color: colors.textMuted, fontSize: 12, fontWeight: '500' },
  weekRow: { flexDirection: 'row', gap: GAP, marginBottom: 8 },
  weekday: { color: colors.textMuted, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  loadingGrid: { opacity: 0.4 },
  loader: { position: 'absolute', alignSelf: 'center', top: '45%' },
  cell: {
    borderRadius: radius.sm,
    borderCurve: 'continuous',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellEmpty: { backgroundColor: colors.surface },
  cellToday: { borderWidth: 2, borderColor: colors.accent },
  cellFuture: { opacity: 0.4 },
  cellShade: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.16)' },
  cellNumber: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  cellNumberOnPhoto: {
    position: 'absolute',
    top: 3,
    left: 5,
    color: colors.onPhoto,
    fontSize: 11,
    fontWeight: '800',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 3,
  },
  countBadge: {
    position: 'absolute',
    right: 3,
    bottom: 3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: colors.caramel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { color: colors.onCaramel, fontSize: 10, fontWeight: '800' },
  pressed: { opacity: 0.85 },
  viewerFooter: { gap: 10, alignItems: 'flex-start' },
  viewerMeta: { color: colors.onPhoto, fontSize: 15, fontWeight: '700' },
  viewerShare: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  viewerShareText: { color: colors.onAccent, fontWeight: '800', fontSize: 14 },
});
