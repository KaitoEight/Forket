// Forket service worker: chỉ để nhận Web Push (iOS 16.4+ khi đã "Thêm vào MH chính", Chrome/Edge/Firefox).
// Không cache gì: app web vẫn tải như bình thường.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = { body: event.data ? event.data.text() : '' };
  }
  const data = msg.data || {};
  event.waitUntil(
    self.registration.showNotification(msg.title || 'Forket', {
      body: msg.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      // Cùng cuộc trò chuyện → thay thông báo cũ thay vì xếp chồng
      tag: data.conversation_id ? 'chat-' + data.conversation_id : undefined,
      data,
    })
  );
});

function pathFor(data) {
  if (!data) return '/';
  if (data.conversation_id) return '/chat/' + data.conversation_id;
  switch (data.type) {
    case 'friend_request':
      return '/friends';
    case 'friend_accepted':
      return data.actor_id ? '/user/' + data.actor_id : '/friends';
    case 'reaction':
    case 'comment':
    case 'new_post':
      return '/feed';
    default:
      return '/notifications';
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(pathFor(event.notification.data), self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of wins) {
        if (new URL(w.url).origin !== self.location.origin) continue;
        await w.focus();
        // App đang mở → nhờ app tự chuyển màn (giữ nguyên trạng thái), không tải lại trang
        w.postMessage({ type: 'forket-open', path: pathFor(event.notification.data) });
        return;
      }
      await self.clients.openWindow(url);
    })()
  );
});
