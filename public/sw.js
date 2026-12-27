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
      // Cùng cuộc trò chuyện + cùng loại → thay thông báo cũ thay vì xếp chồng
      // (tin nhắn mới không được che mất lời xin vào nhóm, nhắc tên, tính tiền…)
      tag: data.conversation_id
        ? (!data.type || data.type === 'message' ? 'chat' : data.type) + '-' + data.conversation_id
        : undefined,
      data,
    })
  );
});

// Bản sao của openActivity (src/lib/push.ts): xét `type` trước `conversation_id`, sửa một bên thì sửa cả bên kia
function pathFor(data) {
  if (!data) return '/';
  const post = data.post_id ? encodeURIComponent(data.post_id) : '';
  switch (data.type) {
    case 'friend_request':
      return '/friends';
    case 'friend_accepted':
      return data.actor_id ? '/user/' + encodeURIComponent(data.actor_id) : '/friends';
    case 'comment':
      return post ? '/feed?post=' + post + '&comments=1' : '/feed';
    case 'reaction':
    case 'new_post':
      return post ? '/feed?post=' + post : '/feed';
    case 'nudge':
    case 'reminder':
      return '/camera';
    case 'group_join_request':
      if (data.conversation_id) return '/chat/info/' + encodeURIComponent(data.conversation_id);
      break;
  }
  if (data.conversation_id) return '/chat/' + encodeURIComponent(data.conversation_id);
  return '/notifications';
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
