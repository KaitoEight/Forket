// Tạo link chuyển khoản VietQR (PayOS) cho gói Premium. Gọi từ bản web khi đã đăng nhập.
// Secrets: PAYOS_CLIENT_ID, PAYOS_API_KEY, PAYOS_CHECKSUM_KEY, (tuỳ chọn) APP_WEB_URL
import { adminClient, corsHeaders, hmacSha256Hex, json } from '../_shared/admin.ts';

const PLANS = {
  month: { amount: 29000, name: 'Forket Premium 1 tháng' },
  year: { amount: 249000, name: 'Forket Premium 1 năm' },
} as const;

const WEB_URL = Deno.env.get('APP_WEB_URL') ?? 'https://forket.expo.app';

const PAY_ERROR = 'Không tạo được mã thanh toán';

/** Chỉ cho quay về web của Forket hoặc localhost (chạy thử) */
function returnBase(origin: string | null) {
  if (origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return WEB_URL;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const admin = adminClient();
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: userData } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (!user) return json({ error: 'Chưa đăng nhập' }, 401);

  const body = await req.json().catch(() => ({}));
  const planId = body?.plan as keyof typeof PLANS;
  const plan = PLANS[planId];
  if (!plan) return json({ error: 'Gói không hợp lệ' }, 400);

  const clientId = Deno.env.get('PAYOS_CLIENT_ID');
  const apiKey = Deno.env.get('PAYOS_API_KEY');
  const checksumKey = Deno.env.get('PAYOS_CHECKSUM_KEY');
  if (!clientId || !apiKey || !checksumKey) return json({ error: 'Chưa cấu hình PayOS' }, 500);

  // Chống spam tạo đơn: tối đa 5 đơn / người / 10 phút (lỗi đếm thì vẫn cho tạo, không chặn người mua)
  const { count: recent } = await admin
    .from('premium_orders')
    .select('order_code', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .gte('created_at', new Date(Date.now() - 10 * 60 * 1000).toISOString());
  if ((recent ?? 0) >= 5) return json({ error: 'Thử lại sau ít phút' }, 429);

  // Mã đơn: số nguyên, duy nhất (ms × 1000 + ngẫu nhiên), vẫn < 2^53
  const orderCode = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  const description = 'Forket'; // PayOS: tối đa 9 ký tự với tài khoản chưa liên kết
  const base = returnBase(req.headers.get('Origin'));
  const returnUrl = `${base}/premium`;
  const cancelUrl = `${base}/premium`;

  const { error: insertError } = await admin.from('premium_orders').insert({
    order_code: orderCode,
    user_id: user.id,
    plan: planId,
    amount: plan.amount,
  });
  // Lỗi database chỉ ghi log (không trả nguyên văn cho app)
  if (insertError) {
    console.error('premium_orders insert failed', insertError);
    return json({ error: PAY_ERROR }, 500);
  }

  const signature = await hmacSha256Hex(
    checksumKey,
    `amount=${plan.amount}&cancelUrl=${cancelUrl}&description=${description}&orderCode=${orderCode}&returnUrl=${returnUrl}`
  );

  const res = await fetch('https://api-merchant.payos.vn/v2/payment-requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-client-id': clientId, 'x-api-key': apiKey },
    body: JSON.stringify({
      orderCode,
      amount: plan.amount,
      description,
      items: [{ name: plan.name, quantity: 1, price: plan.amount }],
      returnUrl,
      cancelUrl,
      expiredAt: Math.floor(Date.now() / 1000) + 30 * 60,
      signature,
    }),
  });
  const payos = await res.json().catch(() => null);
  if (!res.ok || payos?.code !== '00' || !payos?.data?.checkoutUrl) {
    await admin.from('premium_orders').update({ status: 'cancelled' }).eq('order_code', orderCode);
    console.error('PayOS payment-request failed', res.status, payos?.code, payos?.desc);
    return json({ error: PAY_ERROR }, 502);
  }

  await admin
    .from('premium_orders')
    .update({ payment_link_id: payos.data.paymentLinkId ?? null })
    .eq('order_code', orderCode);

  return json({ checkoutUrl: payos.data.checkoutUrl, orderCode });
});
