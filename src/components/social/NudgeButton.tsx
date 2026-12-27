import { useEffect, useState } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { Button, type ButtonSize } from '@/components/ui/Button';
import { useAuth } from '@/lib/auth';
import { nudgeAvailable, probeNudge } from '@/services/friendService';

import { nudgedRecently, sendNudge } from './nudge';

type State = 'idle' | 'busy' | 'done' | 'hidden';

/** Nút "Nhắc đăng món" trên hồ sơ bạn bè: gửi xong thành "Đã nhắc" (mờ). Chỉ hiện khi server đã có tính năng này. */
export function NudgeButton({
  userId,
  name,
  size = 'md',
  style,
}: {
  userId: string;
  name: string;
  size?: ButtonSize;
  style?: StyleProp<ViewStyle>;
}) {
  const { session } = useAuth();
  const meId = session?.user.id;
  const [state, setState] = useState<State>('idle');
  // Server có nudge_friend chưa (hỏi 1 lần, nhớ kết quả) → chưa chắc thì chưa hiện nút
  const [available, setAvailable] = useState(() => nudgeAvailable() === true);

  useEffect(() => {
    if (available) return;
    let active = true;
    probeNudge().then((ok) => {
      if (active && ok) setAvailable(true);
    });
    return () => {
      active = false;
    };
  }, [available]);

  // Đã nhắc người này trong 24 giờ qua (nhớ trên máy) → hiện sẵn "Đã nhắc"
  useEffect(() => {
    if (!meId) return;
    let active = true;
    nudgedRecently(meId, userId).then((done) => {
      if (active && done) setState((s) => (s === 'idle' ? 'done' : s));
    });
    return () => {
      active = false;
    };
  }, [meId, userId]);

  if (!available || state === 'hidden' || !meId) return null;

  const press = async () => {
    setState('busy');
    const outcome = await sendNudge(meId, userId);
    setState(outcome === 'sent' || outcome === 'limit' ? 'done' : outcome === 'unavailable' ? 'hidden' : 'idle');
  };

  const done = state === 'done';
  return (
    <Button
      label={done ? 'Đã nhắc' : 'Nhắc đăng món'}
      icon={done ? 'checkmark' : 'hand-left-outline'}
      variant="secondary"
      size={size}
      loading={state === 'busy'}
      disabled={done}
      onPress={press}
      accessibilityLabel={done ? `Đã nhắc ${name}` : `Nhắc ${name} đăng món`}
      style={style}
    />
  );
}
