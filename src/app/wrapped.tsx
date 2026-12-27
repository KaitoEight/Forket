import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { ScreenHeader } from '@/components/SettingsUI';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { tagLabel } from '@/constants/placeTags';
import { colors, statusBarStyle } from '@/constants/theme';
import { appAlert } from '@/lib/appAlert';
import { formatMoney } from '@/lib/money';
import { buildWrapped, fetchFirstPostYear, fetchYearPosts, type Wrapped } from '@/services/wrappedService';

/** Năm mặc định: ?year=… nếu hợp lệ; tháng 1–2 thì xem lại năm vừa qua (lúc mọi người hay chia sẻ tổng kết) */
function initialYear(param: string | undefined) {
  const now = new Date();
  const y = Number(param);
  if (Number.isInteger(y) && y >= 2000 && y <= now.getFullYear()) return y;
  return now.getMonth() < 2 ? now.getFullYear() - 1 : now.getFullYear();
}

/** "Forket Wrapped": tổng kết năm ăn uống của tôi */
export default function WrappedScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ year?: string }>();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(() => initialYear(params.year));
  const [firstYear, setFirstYear] = useState<number | null>(null);
  const [data, setData] = useState<Wrapped | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);

  // Các năm có check-in → chọn năm để xem lại
  useEffect(() => {
    let active = true;
    const explicit = !!params.year;
    fetchFirstPostYear()
      .then((y) => {
        if (!active) return;
        setFirstYear(y);
        // Mặc định là năm ngoái nhưng tài khoản mới bắt đầu từ năm nay → xem năm nay
        if (y && !explicit) setYear((cur) => (cur < y ? y : cur));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [params.year]);

  useEffect(() => {
    let active = true;
    fetchYearPosts(year)
      .then((posts) => {
        if (!active) return;
        setData(buildWrapped(year, posts));
        setFailed(false);
      })
      .catch((e) => {
        if (!active) return;
        console.warn('Không tải được tổng kết:', e?.message ?? e);
        setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [year, reload]);

  const years = useMemo(() => {
    const list: number[] = [];
    for (let y = thisYear; y >= Math.min(firstYear ?? thisYear, year); y--) list.push(y);
    return list;
  }, [thisYear, firstYear, year]);

  // Dữ liệu của năm đang chọn (đổi năm → chờ tải lại)
  const shown = data?.year === year ? data : null;
  const summary = useMemo(() => (shown ? summaryText(shown) : ''), [shown]);

  const chooseYear = (y: number) => {
    setFailed(false);
    setYear(y);
  };

  const retry = () => {
    setFailed(false);
    setReload((n) => n + 1);
  };

  const share = async () => {
    // Trình duyệt không có bảng chia sẻ → sao chép nội dung
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !navigator.share) {
      await Clipboard.setStringAsync(summary);
      appAlert('Đã sao chép');
      return;
    }
    try {
      await Share.share({ message: summary });
    } catch (e: any) {
      if (e?.name === 'AbortError') return; // đóng bảng chia sẻ của trình duyệt
      appAlert('Không chia sẻ được');
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title={`Tổng kết ${year}`} />
      {years.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.yearsBar}
          contentContainerStyle={styles.years}
        >
          {years.map((y) => (
            <Chip key={y} label={String(y)} selected={y === year} onPress={() => chooseYear(y)} />
          ))}
        </ScrollView>
      )}
      {failed ? (
        <EmptyState
          icon="cloud-offline-outline"
          title="Không tải được"
          action={{ label: 'Thử lại', icon: 'refresh', onPress: retry }}
        />
      ) : !shown ? (
        <ActivityIndicator color={colors.accent} style={styles.loader} />
      ) : shown.checkIns === 0 ? (
        <EmptyState icon="restaurant-outline" title="Chưa có món nào" />
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
          <View style={styles.hero}>
            <Text style={styles.heroLabel}>Năm {year} của bạn</Text>
            <Text style={styles.heroNumber}>{shown.checkIns}</Text>
            <Text style={styles.heroSub}>
              lần check-in tại {shown.places} quán khác nhau
            </Text>
          </View>

          {shown.topPlaces.length > 0 && (
            <Card title="Quán bạn ghé nhiều nhất">
              {shown.topPlaces.map((p, i) => (
                <View key={p.id} style={styles.rankRow}>
                  <Text style={styles.rank}>{i + 1}</Text>
                  <Text style={styles.rankName} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={styles.rankCount}>{p.visits} lần</Text>
                </View>
              ))}
            </Card>
          )}

          <View style={styles.pair}>
            {shown.busiestMonth && (
              <Mini icon="calendar" label="Tháng ăn nhiều nhất" value={`Tháng ${shown.busiestMonth.month}`} sub={`${shown.busiestMonth.count} lần`} />
            )}
            {shown.tagCounts[0] && (
              <Mini icon="restaurant" label="Gu của bạn" value={tagLabel(shown.tagCounts[0].tag)} sub={`${shown.tagCounts[0].count} lần`} />
            )}
          </View>

          {shown.topDish && (
            <Card title="Món bạn ăn nhiều nhất">
              <Text style={styles.big}>{shown.topDish.name}</Text>
              <Text style={styles.muted}>{shown.topDish.count} lần</Text>
            </Card>
          )}

          {shown.totalSpent > 0 && (
            <Card title="Đã chi cho các bữa có ghi giá">
              <Text style={styles.big}>{formatMoney(shown.totalSpent)}</Text>
              <Text style={styles.muted}>
                qua {shown.spentCount} bữa · trung bình {formatMoney(Math.round(shown.totalSpent / shown.spentCount))}/bữa
              </Text>
            </Card>
          )}

          <Button label="Chia sẻ tổng kết" icon="share-outline" size="lg" full onPress={share} style={styles.share} />
        </ScrollView>
      )}
    </View>
  );
}

function summaryText(w: Wrapped) {
  const lines = [`🍽️ Forket ${w.year} của mình: ${w.checkIns} lần check-in tại ${w.places} quán.`];
  if (w.topPlaces[0]) lines.push(`📍 Quán ghé nhiều nhất: ${w.topPlaces[0].name} (${w.topPlaces[0].visits} lần).`);
  if (w.topDish) lines.push(`🍜 Món ăn nhiều nhất: ${w.topDish.name} (${w.topDish.count} lần).`);
  if (w.busiestMonth) lines.push(`📅 Tháng ăn nhiều nhất: tháng ${w.busiestMonth.month}.`);
  return lines.join('\n');
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Mini({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <View style={[styles.card, styles.mini]}>
      <Ionicons name={icon} size={18} color={colors.caramel} />
      <Text style={styles.cardTitle}>{label}</Text>
      <Text style={styles.miniValue} numberOfLines={2}>
        {value}
      </Text>
      <Text style={styles.muted}>{sub}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  loader: { marginTop: 40 },
  yearsBar: { flexGrow: 0 },
  years: { paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
  content: { padding: 16, gap: 12 },
  hero: {
    backgroundColor: colors.accent,
    borderRadius: 28,
    padding: 24,
    alignItems: 'center',
    gap: 2,
  },
  heroLabel: { color: colors.accentSoft, fontWeight: '700', fontSize: 14 },
  heroNumber: { color: colors.onAccent, fontWeight: '900', fontSize: 72, lineHeight: 80 },
  heroSub: { color: colors.accentSoft, fontSize: 15, textAlign: 'center' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 6,
  },
  cardTitle: { color: colors.textMuted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase' },
  rankRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  rank: { color: colors.caramelText, fontWeight: '900', fontSize: 20, width: 22 },
  rankName: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 16 },
  rankCount: { color: colors.textMuted, fontWeight: '700', fontSize: 14 },
  pair: { flexDirection: 'row', gap: 12 },
  mini: { flex: 1 },
  miniValue: { color: colors.text, fontWeight: '900', fontSize: 20 },
  big: { color: colors.text, fontWeight: '900', fontSize: 24 },
  muted: { color: colors.textMuted, fontSize: 14 },
  share: { marginTop: 4 },
});
