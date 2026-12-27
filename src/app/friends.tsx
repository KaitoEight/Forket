import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { IconButton } from '@/components/IconButton';
import { FriendSuggestions } from '@/components/social/FriendSuggestions';
import { nudgedIds, sendNudge } from '@/components/social/nudge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { colors, radius, statusBarStyle, type } from '@/constants/theme';
import { refreshUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { useAuth, type Profile } from '@/lib/auth';
import {
  acceptFriendRequest,
  blockUser,
  fetchFriendsActivity,
  fetchFriendships,
  findUserByCode,
  friendRequestErrorTitle,
  nudgeAvailable,
  probeNudge,
  removeFriendship,
  searchUsers,
  sendFriendRequest,
  subscribeToFriendships,
  type FriendActivity,
  type FriendEntry,
  type Relation,
} from '@/services/friendService';
import { friendlyError } from '@/services/placeService';
import { timeAgo } from '@/services/postService';
import { appAlert } from '@/lib/appAlert';
import { handlePremiumError, openPremium, usePremium } from '@/lib/premium';
import { PREMIUM_UPSELL } from '@/constants/app';
import { parseFriendCode } from '@/services/profileService';
import { goBack } from '@/lib/navigation';

/** Bạn bè xếp theo lần đăng gần nhất (mới nhất trước); chưa có dữ liệu thì giữ thứ tự cũ */
function sortByActivity(list: FriendEntry[], activity: Map<string, FriendActivity> | null) {
  if (!activity) return list;
  const at = (e: FriendEntry) => {
    const t = activity.get(e.user.id)?.lastPostAt;
    return t ? Date.parse(t) || 0 : 0;
  };
  // sort ổn định: cùng mốc (VD chưa đăng gì) thì giữ thứ tự cũ
  return [...list].sort((a, b) => at(b) - at(a));
}

export default function FriendsScreen() {
  const insets = useSafeAreaInsets();
  const { profile, session } = useAuth();
  const { premium, friendLimit } = usePremium();
  const userId = session?.user.id;

  const [entries, setEntries] = useState<FriendEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Lần đăng gần nhất của từng bạn (null = server chưa hỗ trợ → giữ thứ tự cũ)
  const [activity, setActivity] = useState<Map<string, FriendActivity> | null>(null);
  const [nudged, setNudged] = useState<string[]>([]);
  // Server có "Nhắc đăng món" chưa (hỏi 1 lần, nhớ kết quả) → chưa chắc thì ẩn mục này trong menu
  const [nudgeOn, setNudgeOn] = useState(() => nudgeAvailable() === true);
  const [suggestKey, setSuggestKey] = useState(0);

  const loadActivity = useCallback(async () => {
    const list = await fetchFriendsActivity().catch(() => null);
    setActivity(list ? new Map(list.map((a) => [a.friendId, a])) : null);
  }, []);

  const reload = async () => {
    try {
      setEntries(await fetchFriendships());
    } catch (e: any) {
      console.warn('Không tải được danh sách bạn bè:', e?.message ?? e);
    }
  };

  // Mỗi lần mở / quay lại màn → tải lại (huỷ kết bạn / chặn ở trang hồ sơ, người kia từ chối… không có realtime)
  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let cancelled = false;
      fetchFriendships()
        .then((data) => !cancelled && setEntries(data))
        .catch((e) => console.warn('Không tải được danh sách bạn bè:', e?.message ?? e))
        .finally(() => !cancelled && setLoading(false));
      loadActivity();
      nudgedIds(userId).then((ids) => !cancelled && setNudged(ids));
      probeNudge().then((ok) => !cancelled && setNudgeOn(ok));

      // Có lời mời mới / được chấp nhận → cập nhật ngay
      const unsubscribe = subscribeToFriendships(userId, () => {
        fetchFriendships()
          .then((data) => !cancelled && setEntries(data))
          .catch(() => {});
        loadActivity();
      });
      return () => {
        cancelled = true;
        unsubscribe();
      };
    }, [userId, loadActivity])
  );

  // Tìm kiếm (đợi người dùng ngừng gõ 300ms)
  useEffect(() => {
    const q = query.trim();
    // Kết quả của lần gõ cũ về sau lần gõ mới → bỏ qua
    let stale = false;
    const t = setTimeout(() => {
      if (q.length < 2) {
        setResults([]);
        setSearching(false);
        return;
      }
      setSearching(true);
      // Gõ / dán mã kết bạn (8 ký tự hoặc link mời …/add/…) → tìm thêm theo mã
      const code = parseFriendCode(q);
      const byCode = code && code.length === 8 ? findUserByCode(code).catch(() => null) : Promise.resolve(null);
      Promise.all([searchUsers(q).catch(() => [] as Profile[]), byCode])
        .then(([found, coded]) => {
          if (stale) return;
          const list = coded && coded.id !== userId ? [coded, ...found.filter((u) => u.id !== coded.id)] : found;
          setResults(list);
        })
        .catch((e) => console.warn('Tìm kiếm lỗi:', e?.message ?? e))
        .finally(() => !stale && setSearching(false));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query, userId]);

  const byUser = useMemo(() => new Map(entries.map((e) => [e.user.id, e])), [entries]);
  const incoming = entries.filter((e) => e.relation === 'incoming');
  const friends = useMemo(
    () => sortByActivity(entries.filter((e) => e.relation === 'friends'), activity),
    [entries, activity]
  );
  const outgoing = entries.filter((e) => e.relation === 'outgoing');

  const run = async (id: string, action: () => Promise<void>) => {
    setBusyId(id);
    try {
      await action();
      await reload();
      // Vừa có bạn mới → lấy luôn lần đăng gần nhất của họ để xếp đúng chỗ
      loadActivity();
    } catch (e: any) {
      if (!handlePremiumError(e)) {
        const known = friendRequestErrorTitle(e);
        if (known) appAlert(known);
        else appAlert('Không thực hiện được', friendlyError(e));
      }
      await reload();
    } finally {
      setBusyId(null);
      // Từ chối / huỷ lời mời xoá luôn thông báo → đếm lại chấm đỏ
      refreshUnreadNotifications();
    }
  };

  const confirmUnfriend = (entry: FriendEntry) =>
    appAlert('Huỷ kết bạn?', `Bạn và ${entry.user.display_name} sẽ không thấy ảnh của nhau nữa.`, [
      { text: 'Thôi', style: 'cancel' },
      {
        text: 'Huỷ kết bạn',
        style: 'destructive',
        onPress: () => run(entry.user.id, () => removeFriendship(entry.friendshipId)),
      },
    ]);

  const nudge = async (entry: FriendEntry) => {
    if (!userId) return;
    const outcome = await sendNudge(userId, entry.user.id);
    if (outcome === 'sent' || outcome === 'limit') {
      setNudged((list) => (list.includes(entry.user.id) ? list : [...list, entry.user.id]));
    } else if (outcome === 'unavailable') {
      setNudgeOn(false);
    }
  };

  const friendMenu = (entry: FriendEntry) =>
    appAlert(entry.user.display_name, `@${entry.user.username}`, [
      {
        text: 'Xem hồ sơ',
        icon: 'person-circle-outline',
        onPress: () => router.push({ pathname: '/user/[id]', params: { id: entry.user.id } }),
      },
      ...(!nudgeOn || nudged.includes(entry.user.id)
        ? []
        : [{ text: 'Nhắc đăng món', icon: 'hand-left-outline' as const, onPress: () => nudge(entry) }]),
      { text: 'Huỷ kết bạn', icon: 'person-remove-outline', style: 'destructive', onPress: () => confirmUnfriend(entry) },
      {
        text: 'Chặn',
        icon: 'ban-outline',
        style: 'destructive',
        onPress: () =>
          appAlert(
            `Chặn ${entry.user.display_name}?`,
            'Hai bạn sẽ huỷ kết bạn, không tìm thấy nhau và không nhắn tin được.',
            [
              { text: 'Thôi', style: 'cancel' },
              { text: 'Chặn', style: 'destructive', onPress: () => run(entry.user.id, () => blockUser(entry.user.id)) },
            ]
          ),
      },
      { text: 'Đóng', style: 'cancel' },
    ]);

  const actionFor = (user: Profile) => {
    const entry = byUser.get(user.id);
    const relation: Relation = entry?.relation ?? 'none';
    const busy = busyId === user.id;
    switch (relation) {
      case 'none':
        return (
          <ActionButton
            label="Kết bạn"
            icon="person-add"
            primary
            busy={busy}
            onPress={() => run(user.id, () => sendFriendRequest(user.id))}
          />
        );
      case 'incoming':
        return (
          <ActionButton
            label="Chấp nhận"
            icon="checkmark"
            primary
            busy={busy}
            onPress={() => run(user.id, () => acceptFriendRequest(entry!.friendshipId))}
          />
        );
      case 'outgoing':
        return (
          <ActionButton
            label="Huỷ lời mời"
            icon="close"
            busy={busy}
            onPress={() => run(user.id, () => removeFriendship(entry!.friendshipId))}
          />
        );
      case 'friends':
        return <ActionButton label="Bạn bè" icon="people" onPress={() => confirmUnfriend(entry!)} />;
    }
  };

  const searchingMode = query.trim().length >= 2;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <View style={styles.header}>
        <IconButton icon="chevron-back" label="Quay lại" onPress={() => goBack()} />
        <Text style={styles.title}>Bạn bè</Text>
        <IconButton icon="qr-code-outline" label="Kết bạn bằng QR" onPress={() => router.push('/qr')} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.text}
            onRefresh={async () => {
              setRefreshing(true);
              setSuggestKey((k) => k + 1);
              await Promise.all([reload(), loadActivity()]);
              setRefreshing(false);
            }}
          />
        }
      >
        {profile && (
          <View style={styles.meCard}>
            <Avatar name={profile.display_name} seed={profile.username} uri={profile.avatar_url} size={56} />
            <View style={styles.flex}>
              <Text style={styles.meName}>{profile.display_name}</Text>
              <Text style={styles.meUser}>@{profile.username}</Text>
            </View>
            <Pressable
              style={styles.countPill}
              onPress={premium || !PREMIUM_UPSELL ? undefined : openPremium}
              disabled={premium || !PREMIUM_UPSELL}
              accessibilityLabel={`${friends.length} trên ${friendLimit} bạn`}
            >
              <Text style={styles.countText}>
                {friends.length}/{friendLimit} bạn
              </Text>
            </Pressable>
          </View>
        )}

        <Pressable
          style={({ pressed }) => [styles.qrBanner, pressed && styles.pressed]}
          onPress={() => router.push('/qr')}
          accessibilityRole="button"
        >
          <Ionicons name="qr-code" size={22} color={colors.accent} />
          <View style={styles.flex}>
            <Text style={styles.qrTitle}>Kết bạn bằng mã QR</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </Pressable>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Tìm @username, tên hoặc mã kết bạn"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
          />
          {searching && <ActivityIndicator size="small" color={colors.textMuted} />}
          {!!query && !searching && (
            <Pressable hitSlop={12} onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Xoá nội dung tìm kiếm">
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          )}
        </View>

        {searchingMode ? (
          <Section title="Kết quả">
            {results.length === 0 && !searching ? (
              <Text style={styles.empty}>Không tìm thấy ai.</Text>
            ) : (
              results.map((u) => <UserRow key={u.id} user={u} action={actionFor(u)} />)
            )}
          </Section>
        ) : loading ? (
          <ActivityIndicator color={colors.text} style={styles.loader} />
        ) : (
          <>
            {incoming.length > 0 && (
              <Section title={`Lời mời kết bạn (${incoming.length})`}>
                {incoming.map((e) => (
                  <UserRow
                    key={e.friendshipId}
                    user={e.user}
                    action={
                      <View style={styles.actions}>
                        <ActionButton
                          label="Chấp nhận"
                          icon="checkmark"
                          primary
                          busy={busyId === e.user.id}
                          onPress={() => run(e.user.id, () => acceptFriendRequest(e.friendshipId))}
                        />
                        <IconButton
                          subtle
                          icon="close"
                          label="Từ chối"
                          color={colors.textMuted}
                          disabled={busyId === e.user.id}
                          onPress={() => run(e.user.id, () => removeFriendship(e.friendshipId))}
                        />
                      </View>
                    }
                  />
                ))}
              </Section>
            )}

            {userId && <FriendSuggestions meId={userId} refreshKey={suggestKey} onSent={reload} />}

            <Section title={`Bạn bè (${friends.length})`}>
              {friends.length === 0 ? (
                <EmptyState compact icon="people-outline" title="Chưa có bạn bè" />
              ) : (
                friends.map((e) => (
                  <UserRow
                    key={e.friendshipId}
                    user={e.user}
                    activity={activity?.get(e.user.id)}
                    nudged={nudged.includes(e.user.id)}
                    action={
                      <IconButton
                        subtle
                        icon="ellipsis-horizontal"
                        label={`Tuỳ chọn cho ${e.user.display_name}`}
                        color={colors.textMuted}
                        onPress={() => friendMenu(e)}
                      />
                    }
                  />
                ))
              )}
            </Section>

            {outgoing.length > 0 && (
              <Section title="Đã gửi lời mời">
                {outgoing.map((e) => (
                  <UserRow
                    key={e.friendshipId}
                    user={e.user}
                    action={
                      <ActionButton
                        label="Huỷ"
                        icon="close"
                        busy={busyId === e.user.id}
                        onPress={() => run(e.user.id, () => removeFriendship(e.friendshipId))}
                      />
                    }
                  />
                ))}
              </Section>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function UserRow({
  user,
  action,
  activity,
  nudged,
}: {
  user: Profile;
  action: React.ReactNode;
  /** Lần đăng gần nhất (chỉ bạn bè) */
  activity?: FriendActivity;
  /** Vừa nhắc đăng món trong 24 giờ qua */
  nudged?: boolean;
}) {
  const posted = activity?.lastPostAt ? timeAgo(activity.lastPostAt) : null;
  const label = [`${user.display_name}, @${user.username}`, posted && `đăng ${posted}`, nudged && 'đã nhắc']
    .filter(Boolean)
    .join(', ');
  return (
    <View style={styles.row}>
      <Pressable
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
        onPress={() => router.push({ pathname: '/user/[id]', params: { id: user.id } })}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Avatar name={user.display_name} seed={user.username} uri={user.avatar_url} />
        <View style={styles.flex}>
          <Text style={styles.rowName} numberOfLines={1}>
            {user.display_name}
          </Text>
          <Text style={styles.rowUser} numberOfLines={1}>
            @{user.username}
            {posted ? ` · ${posted}` : ''}
            {nudged ? <Text style={styles.nudged}> · Đã nhắc</Text> : null}
          </Text>
        </View>
        {activity?.lastThumbUrl ? (
          <Image
            source={{ uri: activity.lastThumbUrl }}
            style={styles.lastThumb}
            contentFit="cover"
            transition={120}
            recyclingKey={user.id}
          />
        ) : null}
      </Pressable>
      {action}
    </View>
  );
}

function ActionButton({
  label,
  icon,
  primary,
  busy,
  onPress,
}: {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  primary?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  return (
    <Button
      label={label}
      icon={icon}
      size="sm"
      variant={primary ? 'primary' : 'secondary'}
      loading={busy}
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  content: { padding: 16, gap: 20 },
  meCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    borderRadius: 24,
  },
  meName: { color: colors.text, fontSize: 18, fontWeight: '800' },
  meUser: { color: colors.textMuted, fontSize: 14, marginTop: 2 },
  countPill: {
    backgroundColor: colors.surfaceHigh,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  countText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    height: 48,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 16 },
  loader: { marginTop: 24 },
  section: { gap: 10 },
  sectionTitle: { ...type.overline, color: colors.textMuted },
  sectionBody: { gap: 4 },
  empty: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  qrBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.accentSoft,
    borderRadius: 18,
    padding: 14,
  },
  qrTitle: { color: colors.accent, fontWeight: '800', fontSize: 15 },
  rowName: { color: colors.text, fontWeight: '700', fontSize: 15 },
  rowUser: { color: colors.textMuted, fontSize: 13, marginTop: 1 },
  nudged: { color: colors.accentText, fontWeight: '700' },
  lastThumb: { width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.caramelSoft },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pressed: { opacity: 0.7 },
});
