import Svg, { Path, Rect } from 'react-native-svg';

import { colors } from '@/constants/theme';

/** Logo Forket: ghim bản đồ + nĩa (cùng hình với icon app, xem scripts/brand/brand.mjs) */
export function BrandMark({
  size = 64,
  pin = colors.accent,
  fork = colors.onAccent,
}: {
  size?: number;
  pin?: string;
  fork?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="256 190 512 690" accessibilityLabel="Forket">
      <Path
        d="M512 868 C 446 774 266 626 266 446 A 246 246 0 1 1 758 446 C 758 626 578 774 512 868 Z"
        fill={pin}
      />
      <Rect x={433} y={290} width={30} height={150} rx={15} fill={fork} />
      <Rect x={497} y={276} width={30} height={164} rx={15} fill={fork} />
      <Rect x={561} y={290} width={30} height={150} rx={15} fill={fork} />
      <Path
        d="M433 420 H591 V452 C591 500 556 522 530 528 V642 C530 654 522 662 512 662 C502 662 494 654 494 642 V528 C468 522 433 500 433 452 Z"
        fill={fork}
      />
    </Svg>
  );
}
