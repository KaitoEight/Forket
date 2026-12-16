import { StatusBar } from 'expo-status-bar';

import { Onboarding } from '@/components/Onboarding';
import { Button } from '@/components/ui/Button';
import { statusBarStyle } from '@/constants/theme';
import { goBack } from '@/lib/navigation';

/** Xem lại các slide giới thiệu (mở từ Cài đặt) */
export default function IntroScreen() {
  return (
    <>
      <StatusBar style={statusBarStyle} />
      <Onboarding footer={<Button label="Bắt đầu thôi" size="lg" full onPress={() => goBack()} />} />
    </>
  );
}
