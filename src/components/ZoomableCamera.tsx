import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, type CameraType } from 'expo-camera';
import { useRef, useState, type RefObject } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePinchGesture } from 'react-native-gesture-handler';

import { Text } from '@/components/AppText';
import { colors, radius } from '@/constants/theme';

type Props = {
  cameraRef: RefObject<CameraView | null>;
  facing: CameraType;
  flash: boolean;
  mode: 'picture' | 'video';
  mute: boolean;
  /** Đang quay video → khoá zoom */
  locked: boolean;
};

/** Bấm nút zoom khi chưa zoom → phóng tới mức này (0 = không zoom, 1 = tối đa) */
const QUICK_ZOOM = 0.3;

function clamp(v: number) {
  return Math.min(1, Math.max(0, v));
}

/**
 * Khung camera: chụm / giãn 2 ngón để zoom, nút zoom nhanh ở dưới.
 * Zoom nằm riêng trong component này để mỗi lần đổi mức zoom không vẽ lại cả màn camera.
 */
export function ZoomableCamera({ cameraRef, facing, flash, mode, mute, locked }: Props) {
  const [zoom, setZoomState] = useState(0);
  const zoomRef = useRef(0);
  const startRef = useRef(0);

  const setZoom = (v: number) => {
    zoomRef.current = v;
    setZoomState(v);
  };

  const pinch = usePinchGesture({
    runOnJS: true,
    enabled: !locked,
    onActivate: () => {
      startRef.current = zoomRef.current;
    },
    onUpdate: (e) => {
      const next = clamp(startRef.current + Math.log2(e.scale) * 0.3);
      if (Math.abs(next - zoomRef.current) >= 0.005) setZoom(next);
    },
  });

  const zoomed = zoom > 0.01;

  return (
    <>
      <GestureDetector gesture={pinch}>
        <View style={StyleSheet.absoluteFill} collapsable={false}>
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing={facing}
            flash={flash ? 'on' : 'off'}
            mirror={facing === 'front'}
            zoom={zoom}
            mode={mode}
            videoQuality="720p"
            videoBitrate={3_000_000}
            mute={mute}
          />
        </View>
      </GestureDetector>

      {!locked && (
        <View style={styles.wrap} pointerEvents="box-none">
          <Pressable
            style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
            onPress={() => setZoom(zoomed ? 0 : QUICK_ZOOM)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={zoomed ? 'Đặt lại zoom' : 'Phóng to'}
          >
            <Ionicons name="search" size={13} color={colors.onPhoto} />
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.round(zoom * 100)}%` }]} />
            </View>
            {zoomed && <Text style={styles.text}>Đặt lại</Text>}
          </Pressable>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 14, alignItems: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 36,
    backgroundColor: colors.overlay,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  pressed: { opacity: 0.8 },
  track: { width: 64, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.onPhoto },
  text: { color: colors.onPhoto, fontWeight: '700', fontSize: 12 },
});
