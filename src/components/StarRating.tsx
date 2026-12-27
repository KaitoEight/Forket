import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';

import { colors } from '@/constants/theme';

type Props = {
  value: number;
  /** Có onChange → bấm được để chấm sao; không có → chỉ hiển thị */
  onChange?: (value: number) => void;
  size?: number;
};

// Mỗi ngôi sao bấm được rộng / cao tối thiểu chừng này (vùng chạm chuẩn)
const TOUCH = 44;

export function StarRating({ value, onChange, size = 18 }: Props) {
  const editable = !!onChange;
  const cell = Math.max(TOUCH, size + 8);
  // Trình đọc màn hình: vuốt lên / xuống để tăng / giảm 1 sao
  const onAction = (e: AccessibilityActionEvent) => {
    if (!onChange) return;
    const now = Math.round(value);
    if (e.nativeEvent.actionName === 'increment') onChange(Math.min(5, now + 1));
    if (e.nativeEvent.actionName === 'decrement') onChange(Math.max(0, now - 1));
  };

  return (
    <View
      // Bấm được: ô chạm rộng hơn ngôi sao → kéo hàng sang trái cho sao đầu thẳng hàng với chữ phía trên
      style={[styles.row, editable && [styles.rowEditable, { marginHorizontal: -(cell - size) / 2 }]]}
      accessible
      accessibilityRole={editable ? 'adjustable' : 'image'}
      accessibilityLabel={editable ? 'Chấm sao' : `${value} trên 5 sao`}
      accessibilityValue={editable ? { min: 0, max: 5, now: Math.round(value), text: `${Math.round(value)} sao` } : undefined}
      accessibilityActions={editable ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
      onAccessibilityAction={editable ? onAction : undefined}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        // Hiển thị nửa sao cho điểm trung bình (VD 4.5)
        const name = value >= n ? 'star' : value >= n - 0.5 ? 'star-half' : 'star-outline';
        const icon = (
          <Ionicons
            name={name}
            size={size}
            color={value >= n - 0.5 ? colors.star : onChange ? colors.textMuted : colors.border}
          />
        );
        if (!onChange) return <View key={n}>{icon}</View>;
        return (
          <Pressable
            key={n}
            style={[styles.star, { width: cell }]}
            // Cả hàng sao đã là 1 phần tử cho trình đọc màn hình → ẩn từng sao
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            // Bấm lại đúng số sao đang chọn → bỏ chấm
            onPress={() => onChange(value === n ? 0 : n)}
          >
            {icon}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // Bấm được: các ô sao 44px nằm sát nhau (khoảng cách nằm sẵn trong ô)
  rowEditable: { gap: 0, alignSelf: 'flex-start' },
  star: { height: TOUCH, alignItems: 'center', justifyContent: 'center' },
});
