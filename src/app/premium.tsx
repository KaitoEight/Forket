import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { ScreenHeader } from '@/components/SettingsUI';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, radius, statusBarStyle } from '@/constants/theme';
import { appAlert } from '@/lib/appAlert';
import { fetchMyProfile, useAuth } from '@/lib/auth';
import { DEFAULT_PLANS, type Plan, type PlanId } from '@/lib/payments';
import { isPremiumUntil, PREMIUM_FRIEND_LIMIT, usePremium } from '@/lib/premium';
import {
  buyPlan,
  CAN_MANAGE,
  CAN_RESTORE,
  loadPlans,
  manageSubscription,
  PAYMENTS_ENABLED,
  restorePlan,
} from '@/lib/purchases';

type IconName = ComponentProps<typeof Ionicons>['name'];

const PERKS: { icon: IconName; title: string }[] = [
  { icon: 'people', title: `${PREMIUM_FRIEND_LIMIT} bạn bè` },
  { icon: 'videocam', title: 'Video' },
  { icon: 'color-filter', title: 'Bộ lọc' },
  { icon: 'image', title: 'Ảnh HD' },
];

const IS_WEB = Platform.OS === 'web';

/** Gói năm rẻ hơn 12 tháng lẻ bao nhiêu % (tính từ giá thật của store; không rõ giá → 0, không hiện) */
function yearSaving(plans: Plan[]) {
  const month = plans.find((p) => p.id === 'month')?.amount;
  const year = plans.find((p) => p.id === 'year')?.amount;
  if (!month || !year) return 0;
  return Math.round((1 - year / (month * 12)) * 100);
}

/** Thanh toán xong, webhook cần vài giây để cập nhật hồ sơ → hỏi lại tối đa ~30 giây (rời màn thì dừng) */
async function waitForPremium(userId: string, isActive: () => boolean) {
  for (let i = 0; i < 15 && isActive(); i++) {
    try {
      const p = await fetchMyProfile(userId);
      if (isPremiumUntil(p?.premium_until)) return true;
    } catch {
      // mạng chập chờn → hỏi lại lượt sau
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return false;
}

export default function PremiumScreen() {
  const insets = useSafeAreaInsets();
  const { session, refreshProfile } = useAuth();
  const userId = session?.user.id;
  const { premium, until } = usePremium();
  const params = useLocalSearchParams<{ status?: string; cancel?: string }>();

  // App: chỉ hiện giá lấy từ store (chưa tải xong = null). Web: bảng giá VietQR.
  const [plans, setPlans] = useState<Plan[] | null>(IS_WEB ? DEFAULT_PLANS : null);
  const [plansError, setPlansError] = useState(false);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<PlanId>('year');
  const [busy, setBusy] = useState<'buy' | 'restore' | 'confirm' | null>(null);
  const confirming = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Web cho gia hạn thêm khi còn Premium; app thì store tự gia hạn
  const showPlans = PAYMENTS_ENABLED && (!premium || IS_WEB);

  useEffect(() => {
    if (!userId || !showPlans) return;
    let cancelled = false;
    loadPlans(userId)
      .then((list) => {
        if (cancelled) return;
        if (!list.length) {
          setPlansError(true);
          return;
        }
        setPlans(list);
        // Store chỉ có 1 trong 2 gói → chọn gói đang có
        setSelected((s) => (list.some((p) => p.id === s) ? s : list[0].id));
      })
      .catch(() => {
        if (!cancelled) setPlansError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [userId, showPlans, reload]);

  const retryPlans = () => {
    setPlansError(false);
    setReload((n) => n + 1);
  };

  const confirm = useCallback(async () => {
    if (!userId || confirming.current) return;
    confirming.current = true;
    setBusy('confirm');
    const ok = await waitForPremium(userId, () => mounted.current);
    await refreshProfile();
    confirming.current = false;
    if (!mounted.current) return;
    setBusy(null);
    if (!ok) appAlert('Premium sẽ bật sau vài phút');
  }, [userId, refreshProfile]);

  // Web: PayOS chuyển về /premium?status=PAID&… sau khi chuyển khoản
  useEffect(() => {
    if (params.status === 'PAID' && params.cancel !== 'true') {
      router.setParams({ status: undefined, cancel: undefined });
      confirm();
    }
  }, [params.status, params.cancel, confirm]);

  const selectedPlan = plans?.find((p) => p.id === selected) ?? plans?.[0];

  const buy = async () => {
    if (!userId || busy || !selectedPlan) return;
    setBusy('buy');
    try {
      const result = await buyPlan(userId, selectedPlan.id);
      setBusy(null);
      if (result === 'done') await confirm();
    } catch (e) {
      setBusy(null);
      appAlert('Không thanh toán được', e instanceof Error ? e.message : undefined);
    }
  };

  const restore = async () => {
    if (!userId || busy) return;
    setBusy('restore');
    try {
      const found = await restorePlan(userId);
      setBusy(null);
      if (found) await confirm();
      else appAlert('Không có gói nào');
    } catch (e) {
      setBusy(null);
      appAlert('Không khôi phục được', e instanceof Error ? e.message : undefined);
    }
  };

  const manage = () => {
    if (userId) manageSubscription(userId).catch(() => appAlert('Không mở được trang quản lý gói'));
  };

  const saving = plans ? yearSaving(plans) : 0;
  const trial = !premium ? selectedPlan?.trial : undefined;

  const renderPlans = () => {
    if (plansError) {
      return (
        <EmptyState
          compact
          icon="cloud-offline-outline"
          title="Không tải được gói"
          action={{ label: 'Thử lại', icon: 'refresh', onPress: retryPlans }}
        />
      );
    }
    if (!plans || !selectedPlan) return <ActivityIndicator color={colors.accent} style={styles.plansLoader} />;
    return (
      <>
        <View style={styles.plans} accessibilityRole="radiogroup">
          {plans.map((p) => {
            const on = p.id === selectedPlan.id;
            return (
              <Pressable
                key={p.id}
                onPress={() => setSelected(p.id)}
                style={[styles.plan, on && styles.planOn]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${p.title}, ${p.price}`}
              >
                {p.id === 'year' && saving > 0 && (
                  <View style={styles.saving}>
                    <Text style={styles.savingText}>-{saving}%</Text>
                  </View>
                )}
                <Text style={styles.planTitle}>{p.title}</Text>
                <Text style={styles.planPrice}>{p.price}</Text>
                {p.perMonth && <Text style={styles.planSub}>≈ {p.perMonth}/tháng</Text>}
              </Pressable>
            );
          })}
        </View>

        <Button
          label={trial ? `Dùng thử ${trial} miễn phí` : `${premium ? 'Gia hạn' : 'Mua'} · ${selectedPlan.price}`}
          size="lg"
          full
          loading={busy === 'buy'}
          disabled={!!busy}
          onPress={buy}
        />

        {!IS_WEB && (
          <Text style={styles.fine}>
            {trial
              ? `Sau ${trial} dùng thử: ${selectedPlan.price}, tự gia hạn, huỷ bất cứ lúc nào trong cài đặt của store.`
              : 'Tự gia hạn, huỷ bất cứ lúc nào trong cài đặt của store.'}
          </Text>
        )}
      </>
    );
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title="Forket Premium" />

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.hero}>
          <View style={styles.badge}>
            <Ionicons name="diamond" size={34} color={colors.onAccent} />
          </View>
          <Text style={styles.title}>Forket Premium</Text>
        </View>

        <View style={styles.card}>
          {PERKS.map((p, i) => (
            <View key={p.title} style={[styles.perk, i < PERKS.length - 1 && styles.perkBorder]}>
              <View style={styles.perkIcon}>
                <Ionicons name={p.icon} size={20} color={colors.accent} />
              </View>
              <Text style={styles.perkTitle}>{p.title}</Text>
            </View>
          ))}
        </View>

        {premium && (
          <View style={styles.active}>
            <Ionicons name="checkmark-circle" size={20} color={colors.accent} />
            <Text style={styles.activeText}>
              {until ? `Đến ${new Date(until).toLocaleDateString('vi-VN')}` : 'Premium'}
            </Text>
          </View>
        )}

        {busy === 'confirm' ? (
          <View style={styles.active}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.activeText}>Đang xác nhận</Text>
          </View>
        ) : showPlans ? (
          renderPlans()
        ) : !premium ? (
          <Button label="Sắp mở bán" size="lg" full disabled onPress={() => {}} />
        ) : (
          CAN_MANAGE && <Button label="Quản lý gói" variant="secondary" size="lg" full onPress={manage} />
        )}

        <View style={styles.links}>
          {CAN_RESTORE && PAYMENTS_ENABLED && (
            <Pressable
              onPress={restore}
              disabled={!!busy}
              style={styles.linkBox}
              accessibilityRole="button"
              accessibilityState={{ disabled: !!busy, busy: busy === 'restore' }}
            >
              {busy === 'restore' ? (
                <ActivityIndicator size="small" color={colors.textMuted} />
              ) : (
                <Text style={styles.link}>Khôi phục</Text>
              )}
            </Pressable>
          )}
          <Pressable onPress={() => router.push('/legal/terms')} style={styles.linkBox} accessibilityRole="link">
            <Text style={styles.link}>Điều khoản</Text>
          </Pressable>
          <Pressable onPress={() => router.push('/legal/privacy')} style={styles.linkBox} accessibilityRole="link">
            <Text style={styles.link}>Quyền riêng tư</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 20 },
  hero: { alignItems: 'center', gap: 12, marginTop: 8 },
  badge: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: colors.text, fontSize: 26, fontWeight: '900' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 14 },
  perkBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  perkIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceHigh,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perkTitle: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 16 },
  active: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
  },
  activeText: { color: colors.text, fontWeight: '700', fontSize: 15 },
  plansLoader: { paddingVertical: 40 },
  plans: { flexDirection: 'row', gap: 12 },
  plan: {
    flex: 1,
    minHeight: 96,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 14,
    justifyContent: 'flex-end',
    gap: 4,
  },
  planOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  planTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  planPrice: { color: colors.text, fontWeight: '900', fontSize: 20 },
  planSub: { color: colors.textMuted, fontWeight: '600', fontSize: 12 },
  saving: {
    position: 'absolute',
    top: 10,
    right: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  savingText: { color: colors.onAccent, fontWeight: '800', fontSize: 12 },
  fine: { color: colors.textMuted, fontSize: 12, textAlign: 'center', marginTop: -8 },
  links: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 4 },
  linkBox: { minHeight: 44, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  link: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
});
