// RevenueCat gọi khi mua / gia hạn / hoàn tiền trên App Store, Google Play → cập nhật premium_until.
// Deploy với --no-verify-jwt. Secret: REVENUECAT_WEBHOOK_AUTH (trùng ô Authorization header trong dashboard RevenueCat)
import { adminClient, json, safeEqual } from '../_shared/admin.ts';

const ENTITLEMENT = 'premium';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GRANT_EVENTS = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'PRODUCT_CHANGE',
  'SUBSCRIPTION_EXTENDED',
  'NON_RENEWING_PURCHASE',
  'REFUND_REVERSED',
  'TEMPORARY_ENTITLEMENT_GRANT',
]);

type RcEvent = {
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  expiration_at_ms?: number | null;
  entitlement_ids?: string[] | null;
  cancel_reason?: string | null;
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true });

  const secret = Deno.env.get('REVENUECAT_WEBHOOK_AUTH');
  const auth = req.headers.get('Authorization') ?? '';
  if (!secret || !(safeEqual(auth, secret) || safeEqual(auth, `Bearer ${secret}`))) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const body = await req.json().catch(() => null);
  const event = body?.event as RcEvent | undefined;
  if (!event?.type || event.type === 'TEST') return json({ ok: true });

  // App gọi Purchases.logIn(<id Supabase>) nên app_user_id là uuid của người dùng
  const uid = [event.app_user_id, event.original_app_user_id, ...(event.aliases ?? [])].find(
    (id): id is string => !!id && UUID.test(id)
  );
  if (!uid) return json({ ok: true, skipped: 'no user' });
  if (event.entitlement_ids && !event.entitlement_ids.includes(ENTITLEMENT)) {
    return json({ ok: true, skipped: 'other entitlement' });
  }

  const admin = adminClient();
  let error = null;
  if (GRANT_EVENTS.has(event.type) && event.expiration_at_ms) {
    ({ error } = await admin.rpc('set_store_premium', {
      uid,
      until: new Date(event.expiration_at_ms).toISOString(),
    }));
  } else if (event.type === 'CANCELLATION' && event.cancel_reason === 'CUSTOMER_SUPPORT') {
    // Hoàn tiền
    ({ error } = await admin.rpc('revoke_store_premium', { uid }));
  }
  // Huỷ gia hạn / hết hạn: không cần làm gì, premium_until tự qua.

  if (error) return json({ error: error.message }, 500);
  return json({ ok: true });
});
