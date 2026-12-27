import * as ImagePicker from 'expo-image-picker';
import { usePreventRemove } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/AppText';
import { Avatar } from '@/components/Avatar';
import { ScreenHeader } from '@/components/SettingsUI';
import { Button } from '@/components/ui/Button';
import { colors, statusBarStyle } from '@/constants/theme';
import { useAuth, type MyProfile } from '@/lib/auth';
import { friendlyError } from '@/services/placeService';
import { removeAvatar, updateMyProfile, uploadAvatar } from '@/services/profileService';
import { appAlert } from '@/lib/appAlert';
import { goBack } from '@/lib/navigation';

const BIO_MAX = 150;

export default function EditProfileScreen() {
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  // Chờ có hồ sơ rồi mới hiện ô nhập (tránh ô trống rồi lưu đè tên rỗng)
  if (!profile) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
        <StatusBar style={statusBarStyle} />
        <ScreenHeader title="Sửa hồ sơ" />
        <ActivityIndicator color={colors.accent} style={styles.loader} />
      </View>
    );
  }
  return <EditProfileForm profile={profile} />;
}

function EditProfileForm({ profile }: { profile: MyProfile }) {
  const insets = useSafeAreaInsets();
  const { refreshProfile } = useAuth();
  const [name, setName] = useState(profile.display_name);
  const [bio, setBio] = useState(profile.bio ?? '');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const dirty = name.trim() !== profile.display_name || bio.trim() !== (profile.bio ?? '');

  // Quay lại / vuốt về khi còn thay đổi chưa lưu → hỏi trước
  usePreventRemove(dirty && !saving && !leaving, ({ repeat }) =>
    appAlert('Bỏ thay đổi?', undefined, [
      { text: 'Ở lại', style: 'cancel' },
      {
        text: 'Bỏ',
        style: 'destructive',
        onPress: () => {
          setLeaving(true);
          repeat();
        },
      },
    ])
  );

  const pickAvatar = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.9,
    });
    if (result.canceled || !result.assets?.[0]) return;
    setUploading(true);
    try {
      await uploadAvatar(result.assets[0]);
      await refreshProfile();
    } catch (e: any) {
      appAlert('Không đổi được ảnh', friendlyError(e));
    } finally {
      setUploading(false);
    }
  };

  const avatarOptions = () => {
    if (!profile.avatar_url) return pickAvatar();
    appAlert('Ảnh đại diện', undefined, [
      { text: 'Chọn ảnh mới', icon: 'image-outline', onPress: pickAvatar },
      {
        text: 'Gỡ ảnh',
        icon: 'trash-outline',
        style: 'destructive',
        onPress: async () => {
          try {
            await removeAvatar();
            await refreshProfile();
          } catch (e: any) {
            appAlert('Không gỡ được ảnh', friendlyError(e));
          }
        },
      },
      { text: 'Đóng', style: 'cancel' },
    ]);
  };

  const save = async () => {
    setSaving(true);
    try {
      await updateMyProfile({ display_name: name, bio });
      await refreshProfile();
      setLeaving(true);
      goBack();
    } catch (e: any) {
      appAlert('Không lưu được', friendlyError(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { paddingTop: insets.top + 8 }]}
      behavior="padding"
    >
      <StatusBar style={statusBarStyle} />
      <ScreenHeader
        title="Sửa hồ sơ"
        right={<Button label="Lưu" size="sm" loading={saving} disabled={!dirty} onPress={save} style={styles.saveBtn} />}
      />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          style={styles.avatarBox}
          onPress={avatarOptions}
          disabled={uploading}
          accessibilityRole="button"
          accessibilityLabel={profile.avatar_url ? 'Đổi ảnh đại diện' : 'Thêm ảnh đại diện'}
          accessibilityState={{ disabled: uploading, busy: uploading }}
        >
          <Avatar name={profile.display_name} seed={profile.username} uri={profile.avatar_url} size={104} />
          {uploading && (
            <View style={styles.avatarBusy}>
              <ActivityIndicator color={colors.onPhoto} />
            </View>
          )}
          <Text style={styles.avatarLink}>{profile.avatar_url ? 'Đổi ảnh đại diện' : 'Thêm ảnh đại diện'}</Text>
        </Pressable>

        <View style={styles.field}>
          <Text style={styles.label}>Tên hiển thị</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            maxLength={40}
            placeholder="vd: An Nguyễn"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="words"
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Username</Text>
          <View style={[styles.input, styles.inputLocked]}>
            <Text style={styles.locked}>@{profile.username}</Text>
          </View>
          <Text style={styles.hint}>Username không đổi được.</Text>
        </View>

        <View style={styles.field}>
          <View style={styles.labelRow}>
            <Text style={styles.label}>Bio</Text>
            <Text style={styles.counter}>
              {bio.length}/{BIO_MAX}
            </Text>
          </View>
          <TextInput
            style={[styles.input, styles.bioInput]}
            value={bio}
            onChangeText={setBio}
            maxLength={BIO_MAX}
            multiline
            placeholder="Món tủ, quán ruột…"
            placeholderTextColor={colors.textMuted}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  loader: { marginTop: 32 },
  content: { padding: 16, gap: 18 },
  saveBtn: { minWidth: 64 },
  avatarBox: { alignItems: 'center', gap: 10, paddingVertical: 8 },
  avatarBusy: {
    position: 'absolute',
    top: 8,
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLink: { color: colors.accent, fontWeight: '800', fontSize: 14 },
  field: { gap: 6 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { color: colors.text, fontWeight: '700', fontSize: 14 },
  counter: { color: colors.textMuted, fontSize: 12 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 48,
    fontSize: 16,
    justifyContent: 'center',
  },
  inputLocked: { backgroundColor: colors.surfaceHigh },
  locked: { color: colors.textMuted, fontSize: 16 },
  bioInput: { minHeight: 96, paddingTop: 12, paddingBottom: 12, textAlignVertical: 'top' },
  hint: { color: colors.textMuted, fontSize: 12 },
});
