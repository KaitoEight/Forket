// PayOS gọi khi có tiền vào → kiểm tra chữ ký → cộng ngày Premium.
// Deploy với --no-verify-jwt (PayOS không gửi JWT Supabase). Secret: PAYOS_CHECKSUM_KEY
import { adminClient, hmacSha256Hex, json, safeEqual } from '../_shared/admin.ts';

function sortedValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortedValue);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v as Record<string, unknown>)
        .sort()
        .map((k) => [k, sortedValue((v as Record<string, unknown>)[k])])
    );
  }
  return v;
}

/** Chuỗi ký của PayOS: các khoá của data xếp a→z, key=value nối bằng & (null/undefined → rỗng) */
function signString(data: Record<string, unknown>) {
  return Object.keys(data)
    .sort()
    .map((k) => {
      const v = data[k];
      let s: string;
      if (v === null || v === undefined || v === 'null' || v === 'undefined') s = '';
      else if (typeof v === 'object') s = JSON.stringify(sortedValue(v));
      else s = String(v);
      return `${k}=${s}`;
    })
    .join('&');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true });

  const checksumKey = Deno.env.get('PAYOS_CHECKSUM_KEY');
  if (!checksumKey) return json({ error: 'Chưa cấu hình PayOS' }, 500);

  const body = await req.json().catch(() => null);
  const data = body?.data as Record<string, unknown> | undefined;
  if (!data || typeof body?.signature !== 'string') return json({ error: 'Bad request' }, 400);

  const expected = await hmacSha256Hex(checksumKey, signString(data));
  if (!safeEqual(expected, body.signature)) return json({ error: 'Sai chữ ký' }, 401);

  // Giao dịch thành công: code "00". Đơn thử của PayOS (không có trong bảng) → bỏ qua, vẫn trả 200.
  if (body.success !== false && data.code === '00') {
    const { error } = await adminClient().rpc('mark_premium_order_paid', {
      code: Number(data.orderCode),
      paid_amount: Number(data.amount),
    });
    if (error) return json({ error: error.message }, 500);
  }

  return json({ ok: true });
});
