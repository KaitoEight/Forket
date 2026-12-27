import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EmptyState } from '@/components/ui/EmptyState';
import { colors } from '@/constants/theme';

import { buildMapHtml } from './map/mapHtml';
import { DEFAULT_CENTER, DEFAULT_ZOOM, type FoodMapProps, type MapCommand } from './map/types';
import { useMapBridge } from './map/useMapBridge';

export * from './map/types';

// Web: cùng bản đồ MapLibre nhưng chạy trong iframe.
// sandbox không có allow-same-origin → iframe có origin riêng ("null"): script tải từ CDN trong đó
// không đọc được localStorage / phiên đăng nhập của app. Hai bên chỉ nói chuyện qua postMessage.
// allow-popups: link ghi công OpenStreetMap vẫn mở được ở tab mới.
const SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox';

export default function FreeFoodMap(props: FoodMapProps) {
  const { initialCenter = DEFAULT_CENTER, initialZoom = DEFAULT_ZOOM } = props;
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [html] = useState(() => buildMapHtml(initialCenter, initialZoom));

  const deliver = useCallback((cmd: MapCommand) => {
    // Origin của iframe là "null" (sandbox) nên không chỉ định được origin đích; chỉ gửi vào đúng iframe của mình
    frameRef.current?.contentWindow?.postMessage({ __forketCmd: cmd }, '*');
  }, []);

  const { handleRaw, failed, reload, key } = useMapBridge(props, deliver);

  useEffect(() => {
    const listener = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      if (e.data && typeof e.data.__forketMap === 'string') handleRaw(e.data.__forketMap);
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [handleRaw]);

  return (
    <View style={styles.map}>
      <iframe
        key={key}
        ref={frameRef}
        title="Bản đồ quán ăn"
        srcDoc={html}
        sandbox={SANDBOX}
        style={{ border: 0, width: '100%', height: '100%', flex: 1 }}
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
