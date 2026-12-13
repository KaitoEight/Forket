// Gửi Web Push (bản web / PWA). Database gọi vào đây từ send_push() qua pg_net.
// Deploy: npx supabase functions deploy web-push-send --no-verify-jwt
// Secrets: VAPID_PUBLIC_KEY (= EXPO_PUBLIC_WEB_PUSH_KEY), VAPID_PRIVATE_KEY, WEB_PUSH_SECRET, VAPID_SUBJECT (tuỳ chọn)
import webpush from 'npm:web-push@3.6.7';

import { adminClient, json, safeEqual } from '../_shared/admin.ts';

const SECRET = Deno.env.get('WEB_PUSH_SECRET') ?? '';

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') ?? 'mailto:khanhbatha@gmail.com',
  Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
  Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
);

type Body = { targets?: string[]; title?: string; body?: string; data?: Record<string, unknown> };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const auth = req.headers.get('Authorization') ?? '';
  if (!SECRET || !safeEqual(auth, `Bearer ${SECRET}`)) return json({ error: 'unauthorized' }, 401);

  const { targets, title, body, data }: Body = await req.json().catch(() => ({}));
  if (!Array.isArray(targets) || targets.length === 0) return json({ sent: 0 });

  const db = adminClient();
  const { data: subs, error } = await db
    .from('web_push_subscriptions')
    .select('endpoint, p256dh, auth')
    .in('user_id', targets.slice(0, 200))
    .limit(200);
  if (error) return json({ error: error.message }, 500);

  const payload = JSON.stringify({ title: title ?? 'Forket', body: body ?? '', data: data ?? {} });
  const gone: string[] = [];
  let sent = 0;
  await Promise.all(
    (subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          TTL: 60 * 60 * 24,
          urgency: 'high',
        });
        sent++;
      } catch (e: any) {
        // 404/410: người dùng đã gỡ app / tắt thông báo → xoá subscription
        if (e?.statusCode === 404 || e?.statusCode === 410) gone.push(s.endpoint);
        else console.warn('web push failed', e?.statusCode, e?.body ?? e?.message);
      }
    })
  );
  if (gone.length) await db.from('web_push_subscriptions').delete().in('endpoint', gone);
  return json({ sent, removed: gone.length });
});
