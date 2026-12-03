import { createContext, use, type ComponentPropsWithRef } from 'react';
import {
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  type TextStyle,
} from 'react-native';

import { fontFamilyFor } from '@/constants/fonts';

// Text / TextInput dùng font Be Vietnam Pro cho toàn app.
// Style cũ giữ nguyên `fontWeight` → tự đổi sang đúng file font của độ đậm đó
// (font tuỳ chỉnh + fontWeight trên Android sẽ bị "tô đậm giả", nên đặt lại fontWeight thường).

const InsideText = createContext(false);

function fontStyleOf(style: TextStyle | undefined, nested: boolean): TextStyle | null {
  if (style?.fontFamily) return null;
  const hasWeight = style?.fontWeight != null || style?.fontStyle != null;
  // Chữ lồng trong <Text> khác mà không tự đặt độ đậm → kế thừa font của chữ cha
  if (nested && !hasWeight) return null;
  const fontFamily = fontFamilyFor(style?.fontWeight, style?.fontStyle === 'italic');
  // File italic riêng → bỏ fontStyle để khỏi nghiêng 2 lần; chữ đậm + nghiêng thì để hệ thống nghiêng giúp
  return fontFamily.endsWith('Italic') ? { fontFamily, fontWeight: 'normal', fontStyle: 'normal' } : { fontFamily, fontWeight: 'normal' };
}

export function Text({ style, ...rest }: ComponentPropsWithRef<typeof RNText>) {
  const nested = use(InsideText);
  const extra = fontStyleOf(StyleSheet.flatten(style) as TextStyle | undefined, nested);
  const text = <RNText {...rest} style={extra ? [style, extra] : style} />;
  return nested ? text : <InsideText value>{text}</InsideText>;
}

export function TextInput({ style, ...rest }: ComponentPropsWithRef<typeof RNTextInput>) {
  const extra = fontStyleOf(StyleSheet.flatten(style) as TextStyle | undefined, false);
  return <RNTextInput {...rest} style={extra ? [style, extra] : style} />;
}
