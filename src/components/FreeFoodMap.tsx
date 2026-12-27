import { useCallback, useRef, useState, type ComponentProps, type ComponentType, type Ref } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';

import { EmptyState } from '@/components/ui/EmptyState';
import { colors } from '@/constants/theme';

import { buildMapHtml } from './map/mapHtml';
import { DEFAULT_CENTER, DEFAULT_ZOOM, type FoodMapProps, type MapCommand } from './map/types';
import { useMapBridge } from './map/useMapBridge';

export * from './map/types';

// Type của react-native-webview 14 khai báo WebView là function component không có `ref`,
// nhưng lúc chạy nó là forwardRef và có injectJavaScript → tự khai báo kiểu cho ref.
type WebViewHandle = { injectJavaScript: (script: string) => void };
type WebViewProps = ComponentProps<typeof RNWebView>;
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

// Bản đồ MapLibre + OpenFreeMap (OpenStreetMap) trong WebView — không cần API key
export default function FreeFoodMap(props: FoodMapProps) {
  const { initialCenter = DEFAULT_CENTER, initialZoom = DEFAULT_ZOOM } = props;
  const webRef = useRef<WebViewHandle>(null);
  const [html] = useState(() => buildMapHtml(initialCenter, initialZoom));

  const deliver = useCallback((cmd: MapCommand) => {
    webRef.current?.injectJavaScript(
      `window.__forket && window.__forket.handle(${JSON.stringify(cmd)}); true;`
    );
  }, []);

  const { handleRaw, failed, reload, key } = useMapBridge(props, deliver);

  return (
    <View style={styles.map}>
      <WebView
        key={key}
        ref={webRef}
        style={styles.map}
        source={{ html }}
        originWhitelist={['*']}
        onMessage={(e) => handleRaw(e.nativeEvent.data)}
        // Link ghi công (OpenStreetMap…) mở bằng trình duyệt, không cho WebView rời trang bản đồ
        onShouldStartLoadWithRequest={(req) => {
          if (/^https?:/i.test(req.url)) {
            Linking.openURL(req.url);
            return false;
          }
          return true;
        }}
        // Hệ điều hành tắt tiến trình WebView (thiếu RAM, app ở nền lâu) → bản đồ trắng → tạo lại trang
        onContentProcessDidTerminate={reload}
        onRenderProcessGone={reload}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        // iOS: không bật xem trước link / chọn chữ khi giữ lâu trên bản đồ
        allowsLinkPreview={false}
        textInteractionEnabled={false}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
      />
      {failed && (
        <View style={styles.error}>
          <EmptyState icon="map-outline" title="Không tải được bản đồ" action={{ label: 'Thử lại', icon: 'refresh', onPress: reload }} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1, backgroundColor: colors.bg },
  error: { ...StyleSheet.absoluteFill, backgroundColor: colors.bg },
});
