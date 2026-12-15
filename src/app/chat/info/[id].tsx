import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Clipboard from 'expo-clipboard';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Share, StyleSheet, Switch, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { FriendSelectList } from '@/components/chat/FriendSelectList';
import { GroupAvatar } from '@/components/GroupAvatar';
import { ScreenHeader, SettingsRow, SettingsSection } from '@/components/SettingsUI';
import { colors, radius, statusBarStyle } from '@/constants/theme';
import { useAuth, type Profile } from '@/lib/auth';
import { confirmAction, showError } from '@/lib/confirm';
import {
  addGroupMembers,
  fetchConversationInfo,
  fetchGroupPrivacy,
  fetchJoinRequests,
  fetchMutualCandidates,
  groupInviteLink,
  removeGroupMember,
  renameGroup,
  resetGroupInvite,
  resolveJoinRequest,
  setGroupApproval,
  setGroupAvatar,
  setGroupPrivacy,
  type ConversationInfo,
  type GroupJoinMode,
  type GroupPrivacy,
  type JoinRequest,
} from '@/services/chatService';
import { fetchFriends } from '@/services/friendService';

type Member = ConversationInfo['members'][number];

const MODES: { mode: GroupJoinMode; icon: React.ComponentProps<typeof Ionicons>['name']; label: string; hint: string }[] = [
  { mode: 'friends', icon: 'people-outline', label: 'Chỉ bạn bè', hint: 'Mỗi người chỉ thêm được bạn bè của chính mình.' },
  {
    mode: 'mutual',
    icon: 'git-network-outline',
    label: 'Bạn bè và bạn chung',
    hint: 'Thêm được cả bạn của các thành viên khác trong nhóm.',
  },
  { mode: 'open', icon: 'link-outline', label: 'Mở cho người lạ', hint: 'Ai có link hoặc mã QR đều vào được nhóm.' },
];

export default function GroupInfoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const meId = session?.user.id;

  const [info, setInfo] = useState<ConversationInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  const [friends, setFriends] = useState<Profile[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [privacy, setPrivacy] = useState<GroupPrivacy>({ join_mode: 'friends', invite_code: null, requires_approval: false });
  const [inviteOpen, setInviteOpen] = useState(false);
  const [extra, setExtra] = useState<(Profile & { mutual_count: number })[]>([]);
  const [requests, setRequests] = useState<JoinRequest[]>([]);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [i, p, r] = await Promise.all([
        fetchConversationInfo(id),
        fetchGroupPrivacy(id).catch(() => null),
        fetchJoinRequests(id).catch(() => []),
      ]);
      setInfo(i);
      if (p) setPrivacy(p);
      setRequests(r);
    } catch (e: any) {
      showError('Không tải được nhóm', e?.message ?? String(e));
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      load().finally(() => active && setLoading(false));
      return () => {
        active = false;
      };
    }, [load])
  );

  if (loading) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  if (!info) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
        <ScreenHeader title="Nhóm" />
        <Text style={styles.centerText}>Bạn không còn ở trong nhóm này.</Text>
      </View>
    );
  }

  const isAdmin = info.members.some((m) => m.user_id === meId && m.role === 'admin');
  const memberSet = new Set(info.members.map((m) => m.user_id));
  const candidates = [...friends, ...extra.filter((x) => !friends.some((f) => f.id === x.id))].filter(
    (f) => !memberSet.has(f.id)
  );

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      await load();
    } catch (e: any) {
      showError('Không thực hiện được', e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const changeAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.9,
    });
    if (result.canceled || !result.assets?.[0]) return;
    setAvatarBusy(true);
    try {
      await setGroupAvatar(info.id, result.assets[0]);
      await load();
    } catch (e: any) {
      showError('Không đổi được ảnh nhóm', e?.message ?? String(e));
    } finally {
      setAvatarBusy(false);
    }
  };

  const removeAvatar = async () => {
    if (!(await confirmAction('Gỡ ảnh nhóm?', 'Nhóm sẽ quay về icon mặc định.', 'Gỡ ảnh'))) return;
    setAvatarBusy(true);
    try {
      await setGroupAvatar(info.id, null);
      await load();
    } catch (e: any) {
      showError('Không gỡ được ảnh', e?.message ?? String(e));
    } finally {
      setAvatarBusy(false);
    }
  };

  const openAdd = async () => {
    setPicked([]);
    setAdding(true);
    try {
      setFriends(await fetchFriends());
    } catch {}
    // Nhóm "bạn chung" / "mở": gợi ý thêm bạn của các thành viên khác
    if (privacy.join_mode !== 'friends') {
      try {
        setExtra(await fetchMutualCandidates(info.id));
      } catch {}
    } else {
      setExtra([]);
    }
  };

  const pickMode = (mode: GroupJoinMode) => {
    if (mode === privacy.join_mode) return;
    const go = () => run(() => setGroupPrivacy(info.id, mode));
    if (mode === 'open') {
      confirmAction(
        'Mở nhóm cho người lạ?',
        'Ai có link hoặc mã QR của nhóm đều vào được và xem tin nhắn trong nhóm. Chỉ nên bật khi bạn thật sự cần.',
        'Mở nhóm'
      ).then((ok) => {
        if (ok) go();
      });
    } else if (privacy.join_mode === 'open') {
      confirmAction('Tắt link và mã QR?', 'Link và mã QR hiện tại sẽ hết hiệu lực. Thành viên đã vào vẫn ở lại.', 'Tắt').then(
        (ok) => {
          if (ok) go();
        }
      );
    } else {
      go();
    }
  };

  const hints: Record<string, string> = {};
  for (const x of extra) if (x.mutual_count > 0) hints[x.id] = `${x.mutual_count} bạn chung`;

  const inviteLink = privacy.invite_code ? groupInviteLink(privacy.invite_code) : null;

  const kick = async (m: Member) => {
    const ok = await confirmAction(
      `Xoá ${m.profile.display_name} khỏi nhóm?`,
      'Người này sẽ không xem và nhắn tin trong nhóm được nữa.',
      'Xoá khỏi nhóm'
    );
    if (ok) run(() => removeGroupMember(info.id, m.user_id));
  };

  const leave = async () => {
    if (!(await confirmAction('Rời nhóm?', 'Bạn sẽ không nhận tin nhắn của nhóm này nữa.', 'Rời nhóm'))) return;
    try {
      await removeGroupMember(info.id, meId!);
      router.dismissTo('/messages');
    } catch (e: any) {
      showError('Không rời được', e?.message ?? String(e));
    }
  };

  // Trưởng nhóm lên đầu, còn lại theo tên
  const members = [...info.members].sort(
    (a, b) =>
      Number(b.role === 'admin') - Number(a.role === 'admin') ||
      a.profile.display_name.localeCompare(b.profile.display_name)
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title="Thông tin nhóm" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.top}>
          <Pressable
            onPress={isAdmin ? changeAvatar : undefined}
            disabled={!isAdmin || avatarBusy}
            accessibilityLabel={isAdmin ? 'Đổi ảnh nhóm' : undefined}
          >
            <GroupAvatar uri={info.avatar_url} size={96} />
            {avatarBusy ? (
              <View style={styles.avatarBusy}>
                <ActivityIndicator color={colors.onPhoto} />
              </View>
            ) : (
              isAdmin && (
                <View style={styles.cameraBadge}>
                  <Ionicons name="camera" size={16} color={colors.onAccent} />
                </View>
              )
            )}
          </Pressable>
          <Text style={styles.name}>{info.name}</Text>
          <Text style={styles.centerText}>{info.members.length} thành viên</Text>
          {isAdmin && info.avatar_url && !avatarBusy && (
            <Pressable onPress={removeAvatar} hitSlop={8}>
              <Text style={styles.removeLink}>Gỡ ảnh nhóm</Text>
            </Pressable>
          )}
        </View>

        <SettingsSection>
          {isAdmin && (
            <>
              <SettingsRow icon="image-outline" label="Đổi ảnh nhóm" onPress={changeAvatar} />
              <SettingsRow
                icon="create-outline"
                label="Đổi tên nhóm"
                onPress={() => {
                  setNewName(info.name ?? '');
                  setRenaming(true);
                }}
              />
            </>
          )}
          <SettingsRow icon="person-add-outline" label="Thêm bạn bè vào nhóm" onPress={openAdd} last />
        </SettingsSection>

        {isAdmin && (
          <SettingsSection title="Ai vào được nhóm">
            {MODES.map((m, i) => {
              const on = privacy.join_mode === m.mode;
              return (
                <Pressable
                  key={m.mode}
                  disabled={!isAdmin || busy}
                  onPress={() => pickMode(m.mode)}
                  style={({ pressed }) => [styles.modeRow, i < MODES.length - 1 && styles.border, pressed && styles.pressed]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on, disabled: !isAdmin }}
                >
                  <Ionicons name={m.icon} size={22} color={on ? colors.accent : colors.textMuted} />
                  <View style={styles.flex}>
                    <Text style={[styles.modeLabel, on && styles.modeLabelOn]}>{m.label}</Text>
                    <Text style={styles.modeHint}>{m.hint}</Text>
                  </View>
                  <Ionicons
                    name={on ? 'radio-button-on' : 'radio-button-off'}
                    size={22}
                    color={on ? colors.accent : colors.textMuted}
                  />
                </Pressable>
              );
            })}
            {privacy.join_mode === 'open' && (
              <SettingsRow
                icon="shield-checkmark-outline"
                label="Trưởng nhóm duyệt trước"
                right={
                  <Switch
                    value={privacy.requires_approval}
                    disabled={!isAdmin || busy}
                    onValueChange={(v) => run(() => setGroupApproval(info.id, v))}
                    trackColor={{ true: colors.accent }}
                  />
                }
              />
            )}
            {privacy.join_mode === 'open' && inviteLink && (
              <SettingsRow icon="qr-code-outline" label="Link và mã QR mời vào nhóm" onPress={() => setInviteOpen(true)} last />
            )}
          </SettingsSection>
        )}

        {isAdmin && requests.length > 0 && (
          <SettingsSection title={`Đang chờ duyệt (${requests.length})`}>
            {requests.map((r, i) => (
              <View key={r.id} style={[styles.member, i < requests.length - 1 && styles.border]}>
                <View style={styles.memberMain}>
                  <Avatar name={r.display_name} seed={r.username} uri={r.avatar_url} size={40} />
                  <View style={styles.flex}>
                    <Text style={styles.memberName} numberOfLines={1}>
                      {r.display_name}
                    </Text>
                    <Text style={styles.memberUser} numberOfLines={1}>
                      @{r.username}
                    </Text>
                  </View>
                </View>
                <Pressable
                  style={[styles.kickBtn, styles.rejectBtn]}
                  disabled={busy}
                  hitSlop={6}
                  onPress={() => run(() => resolveJoinRequest(info.id, r.id, false))}
                  accessibilityLabel={`Từ chối ${r.display_name}`}
                >
                  <Ionicons name="close" size={20} color={colors.danger} />
                </Pressable>
                <Pressable
                  style={[styles.kickBtn, styles.approveBtn]}
                  disabled={busy}
                  hitSlop={6}
                  onPress={() => run(() => resolveJoinRequest(info.id, r.id, true))}
                  accessibilityLabel={`Duyệt ${r.display_name}`}
                >
                  <Ionicons name="checkmark" size={20} color={colors.onAccent} />
                </Pressable>
              </View>
            ))}
          </SettingsSection>
        )}

        <SettingsSection title="Thành viên">
          {members.map((m, i) => {
            const isMe = m.user_id === meId;
            return (
              <View key={m.user_id} style={[styles.member, i < members.length - 1 && styles.border]}>
                <Pressable
                  style={({ pressed }) => [styles.memberMain, pressed && !isMe && styles.pressed]}
                  disabled={isMe}
                  onPress={() => router.push({ pathname: '/user/[id]', params: { id: m.user_id } })}
                >
                  <Avatar name={m.profile.display_name} seed={m.profile.username} uri={m.profile.avatar_url} size={40} />
                  <View style={styles.flex}>
                    <Text style={styles.memberName} numberOfLines={1}>
                      {isMe ? `${m.profile.display_name} (bạn)` : m.profile.display_name}
                    </Text>
                    <Text style={styles.memberUser} numberOfLines={1}>
                      @{m.profile.username}
                    </Text>
                  </View>
                  {m.role === 'admin' && (
                    <View style={styles.adminChip}>
                      <Text style={styles.adminText}>Trưởng nhóm</Text>
                    </View>
                  )}
                </Pressable>
                {isAdmin && !isMe && (
                  <Pressable
                    style={styles.kickBtn}
                    hitSlop={6}
                    onPress={() => kick(m)}
                    accessibilityLabel={`Xoá ${m.profile.display_name} khỏi nhóm`}
                  >
                    <Ionicons name="person-remove-outline" size={18} color={colors.danger} />
                  </Pressable>
                )}
              </View>
            );
          })}
        </SettingsSection>

        <SettingsSection>
          <SettingsRow icon="exit-outline" label="Rời nhóm" danger onPress={leave} last />
        </SettingsSection>
      </ScrollView>

      {/* Đổi tên */}
      <Modal visible={renaming} transparent animationType="fade" onRequestClose={() => setRenaming(false)}>
        <View style={styles.dialogBackdrop}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>Đổi tên nhóm</Text>
            <TextInput
              style={styles.input}
              value={newName}
              onChangeText={setNewName}
              maxLength={60}
              autoFocus
              placeholderTextColor={colors.textMuted}
            />
            <View style={styles.dialogActions}>
              <Pressable style={styles.ghost} onPress={() => setRenaming(false)}>
                <Text style={styles.ghostText}>Huỷ</Text>
              </Pressable>
              <Pressable
                style={[styles.primary, (!newName.trim() || busy) && styles.dim]}
                disabled={!newName.trim() || busy}
                onPress={() =>
                  run(async () => {
                    await renameGroup(info.id, newName);
                    setRenaming(false);
                  })
                }
              >
                <Text style={styles.primaryText}>Lưu</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Link + QR mời vào nhóm */}
      <Modal visible={inviteOpen} transparent animationType="slide" onRequestClose={() => setInviteOpen(false)}>
        <View style={styles.sheetBackdrop}>
          <Pressable style={styles.flex} onPress={() => setInviteOpen(false)} />
          <View style={[styles.sheet, styles.inviteSheet, { paddingBottom: insets.bottom + 16 }]}>
            <Text style={styles.dialogTitle}>Mời vào “{info.name}”</Text>
            {inviteLink && (
              <View style={styles.qrBox}>
                <QRCode value={inviteLink} size={200} color={colors.text} backgroundColor={colors.surface} />
              </View>
            )}
            <Text style={styles.centerText} selectable>
              {inviteLink}
            </Text>
            <View style={styles.dialogActions}>
              <Pressable
                style={styles.ghost}
                onPress={async () => {
                  if (inviteLink) await Clipboard.setStringAsync(inviteLink);
                  showError('Đã sao chép', 'Dán link vào Zalo, Messenger… để mời người khác.');
                }}
              >
                <Text style={styles.ghostText}>Sao chép</Text>
              </Pressable>
              {isAdmin && (
                <Pressable
                  style={styles.ghost}
                  onPress={async () => {
                    if (!(await confirmAction('Tạo mã mới?', 'Link và QR cũ sẽ không dùng được nữa.', 'Tạo mã mới'))) return;
                    run(async () => {
                      await resetGroupInvite(info.id);
                    });
                  }}
                >
                  <Text style={styles.ghostText}>Tạo mã mới</Text>
                </Pressable>
              )}
              <Pressable
                style={styles.primary}
                onPress={() => inviteLink && Share.share({ message: `Vào nhóm “${info.name}” trên Forket: ${inviteLink}` })}
              >
                <Text style={styles.primaryText}>Chia sẻ</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Thêm thành viên */}
      <Modal visible={adding} transparent animationType="slide" onRequestClose={() => setAdding(false)}>
        <View style={styles.sheetBackdrop}>
          <Pressable style={styles.flex} onPress={() => setAdding(false)} />
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
            <Text style={styles.dialogTitle}>Thêm vào nhóm</Text>
            <ScrollView style={styles.sheetList}>
              <FriendSelectList
                friends={candidates}
                selected={picked}
                onToggle={(fid) => setPicked((l) => (l.includes(fid) ? l.filter((x) => x !== fid) : [...l, fid]))}
                emptyText="Tất cả bạn bè của bạn đã ở trong nhóm."
                hints={hints}
              />
            </ScrollView>
            <Pressable
              style={[styles.primary, styles.sheetBtn, (picked.length === 0 || busy) && styles.dim]}
              disabled={picked.length === 0 || busy}
              onPress={async () => {
                setBusy(true);
                try {
                  await addGroupMembers(info.id, picked);
                  setAdding(false);
                  await load();
                } catch (e: any) {
                  // Đóng hộp chọn trước để popup lỗi không bị hộp chọn che mất
                  setAdding(false);
                  showError('Không thêm được', e?.message ?? String(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={styles.primaryText}>Thêm {picked.length > 0 ? `${picked.length} người` : ''}</Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  centered: { alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  content: { padding: 16, gap: 22 },
  top: { alignItems: 'center', gap: 6 },
  avatarBusy: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.accent,
    borderWidth: 3,
    borderColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { color: colors.text, fontSize: 22, fontWeight: '900', marginTop: 6 },
  centerText: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
  removeLink: { color: colors.danger, fontSize: 13, fontWeight: '700', marginTop: 2 },
  member: { flexDirection: 'row', alignItems: 'center', paddingRight: 10 },
  memberMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  border: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  pressed: { backgroundColor: colors.surfaceHigh },
  memberName: { color: colors.text, fontWeight: '700', fontSize: 15 },
  memberUser: { color: colors.textMuted, fontSize: 13, marginTop: 1 },
  adminChip: { backgroundColor: colors.caramelSoft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  adminText: { color: colors.brown, fontSize: 12, fontWeight: '800' },
  rejectBtn: { marginRight: 8 },
  approveBtn: { backgroundColor: colors.accent },
  kickBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: 24 },
  dialog: { backgroundColor: colors.bg, borderRadius: 24, padding: 20, gap: 14, maxWidth: 480, width: '100%', alignSelf: 'center' },
  dialogTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 16,
  },
  dialogActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  ghost: { paddingHorizontal: 16, height: 44, justifyContent: 'center' },
  ghostText: { color: colors.textMuted, fontWeight: '700' },
  primary: {
    backgroundColor: colors.accent,
    paddingHorizontal: 22,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: colors.onAccent, fontWeight: '800', fontSize: 15 },
  dim: { opacity: 0.5 },
  sheetBackdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 16,
    gap: 8,
    maxHeight: '75%',
  },
  sheetList: { flexGrow: 0 },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  modeLabel: { color: colors.text, fontWeight: '700', fontSize: 15 },
  modeLabelOn: { color: colors.accentText },
  modeHint: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  adminNote: { color: colors.textMuted, fontSize: 12, textAlign: 'center', marginTop: -14 },
  inviteSheet: { alignItems: 'center', gap: 14 },
  qrBox: { backgroundColor: colors.surface, padding: 16, borderRadius: radius.card },
  sheetBtn: { height: 50, marginTop: 6 },
});
