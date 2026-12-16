import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { TextInput } from '@/components/AppText';
import { colors } from '@/constants/theme';

/** Ô nhập mật khẩu có nút hiện / ẩn ở cuối. Nhận mọi prop của TextInput; `style` áp cho ô nhập. */
export function SecureInput({ style, ...rest }: ComponentProps<typeof TextInput>) {
  const [hidden, setHidden] = useState(true);
  return (
    <View style={styles.wrap}>
      <TextInput
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        {...rest}
        style={[style, styles.input]}
        secureTextEntry={hidden}
      />
      <Pressable
        style={styles.eye}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={hidden ? 'Hiện mật khẩu' : 'Ẩn mật khẩu'}
        onPress={() => setHidden((h) => !h)}
      >
        <Ionicons name={hidden ? 'eye-outline' : 'eye-off-outline'} size={20} color={colors.textMuted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', justifyContent: 'center' },
  input: { paddingRight: 48 },
  eye: {
    position: 'absolute',
    right: 2,
    top: 0,
    bottom: 0,
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
