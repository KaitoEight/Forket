import { router } from 'expo-router';

import { IconButton } from '@/components/IconButton';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';

/** Nút chuông thông báo có chấm số chưa đọc */
export function NotificationBell() {
  const unread = useUnreadNotifications();
  return (
    <IconButton
      icon={unread > 0 ? 'notifications' : 'notifications-outline'}
      label="Thông báo"
      badge={unread}
      badgeTone="danger"
      onPress={() => router.push('/notifications')}
    />
  );
}
