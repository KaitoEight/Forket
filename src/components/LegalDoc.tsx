import { StatusBar } from 'expo-status-bar';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/AppText';
import { ScreenHeader } from '@/components/SettingsUI';
import type { LegalBlock, LegalDocument } from '@/constants/legal';
import { colors, statusBarStyle } from '@/constants/theme';

/** Trang văn bản pháp lý (Điều khoản, Chính sách quyền riêng tư). Xem được cả khi chưa đăng nhập. */
export function LegalDoc({ doc }: { doc: LegalDocument }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <StatusBar style={statusBarStyle} />
      <ScreenHeader title={doc.title} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
        <Text style={styles.updated}>Cập nhật lần cuối: {doc.updated}</Text>
        <Text style={styles.paragraph}>{doc.intro}</Text>
        {doc.sections.map((section, i) => (
          <View key={section.heading} style={styles.section}>
            <Text style={styles.heading} accessibilityRole="header">
              {i + 1}. {section.heading}
            </Text>
            {section.blocks.map((block, j) => (
              <Block key={j} block={block} />
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function Block({ block }: { block: LegalBlock }) {
  if (typeof block === 'string') return <Text style={styles.paragraph}>{block}</Text>;
  if (Array.isArray(block)) {
    return (
      <View style={styles.list}>
        {block.map((item) => (
          <View key={item} style={styles.item}>
            <Text style={styles.bullet}>•</Text>
            <Text style={[styles.paragraph, styles.itemText]}>{item}</Text>
          </View>
        ))}
      </View>
    );
  }
  return (
    <Text style={styles.paragraph}>
      Email:{' '}
      <Text style={styles.link} onPress={() => Linking.openURL(`mailto:${block.email}`).catch(() => {})}>
        {block.email}
      </Text>
    </Text>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 20, paddingTop: 8, gap: 12, maxWidth: 720, width: '100%', alignSelf: 'center' },
  updated: { color: colors.textMuted, fontSize: 13 },
  section: { gap: 8, marginTop: 8 },
  heading: { color: colors.text, fontSize: 17, fontWeight: '800' },
  paragraph: { color: colors.text, fontSize: 15, lineHeight: 23 },
  list: { gap: 6 },
  item: { flexDirection: 'row', gap: 8 },
  bullet: { color: colors.textMuted, fontSize: 15, lineHeight: 23 },
  itemText: { flex: 1 },
  link: { color: colors.accent, fontWeight: '700' },
});
