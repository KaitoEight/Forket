-- Thanh toán Forket Premium
-- Chạy SAU 20261205000000_premium.sql.
--   • iOS / Android: mua trong app (RevenueCat) → Edge Function revenuecat-webhook
--   • Web: chuyển khoản VietQR (PayOS) → Edge Functions payos-create + payos-webhook
-- Cả 3 Edge Function dùng service_role nên được đổi premium_until (xem trg_protect_premium).

-- =========================================================
-- 1. ĐƠN CHUYỂN KHOẢN (PayOS)
-- =========================================================
create table if not exists public.premium_orders (
  order_code bigint primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  plan text not null check (plan in ('month', 'year')),
  amount int not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'cancelled')),
  payment_link_id text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists premium_orders_user_idx on public.premium_orders (user_id, created_at desc);

alter table public.premium_orders enable row level security;

-- Người dùng chỉ xem đơn của mình; tạo / cập nhật đơn chỉ qua Edge Function (service_role)
drop policy if exists "users read own premium orders" on public.premium_orders;
create policy "users read own premium orders"
  on public.premium_orders for select to authenticated
  using (user_id = (select auth.uid()));

-- =========================================================
-- 2. CỘNG THÊM NGÀY PREMIUM
-- Còn hạn thì cộng nối tiếp, hết hạn thì tính từ bây giờ.
-- =========================================================
create or replace function public.extend_premium(uid uuid, days int)
returns timestamptz
language sql
security definer
set search_path = ''
as $$
  update public.profiles
  set premium_until = greatest(coalesce(premium_until, now()), now()) + make_interval(days => days)
  where id = uid
  returning premium_until;
$$;

revoke all on function public.extend_premium(uuid, int) from public, anon, authenticated;
grant execute on function public.extend_premium(uuid, int) to service_role;

-- Đánh dấu đơn đã trả + cộng ngày, chỉ một lần cho mỗi đơn (webhook có thể gửi lại)
create or replace function public.mark_premium_order_paid(code bigint, paid_amount int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.premium_orders;
begin
  update public.premium_orders
  set status = 'paid', paid_at = now()
  where order_code = code and status = 'pending' and amount <= paid_amount
  returning * into o;

  if o.order_code is null then
    return false;
  end if;

  perform public.extend_premium(o.user_id, case o.plan when 'year' then 365 else 30 end);
  return true;
end;
$$;

revoke all on function public.mark_premium_order_paid(bigint, int) from public, anon, authenticated;
grant execute on function public.mark_premium_order_paid(bigint, int) to service_role;

-- =========================================================
-- 3. MUA TRONG APP (RevenueCat): đặt hạn theo store
-- Không rút ngắn hạn đã có (ví dụ đã chuyển khoản gói năm trên web).
-- =========================================================
create or replace function public.set_store_premium(uid uuid, until timestamptz)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles
  set premium_until = greatest(coalesce(premium_until, until), until)
  where id = uid;
$$;

-- Hoàn tiền: cắt hạn về bây giờ
create or replace function public.revoke_store_premium(uid uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.profiles
  set premium_until = least(premium_until, now())
  where id = uid;
$$;

revoke all on function public.set_store_premium(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.revoke_store_premium(uuid) from public, anon, authenticated;
grant execute on function public.set_store_premium(uuid, timestamptz) to service_role;
grant execute on function public.revoke_store_premium(uuid) to service_role;
