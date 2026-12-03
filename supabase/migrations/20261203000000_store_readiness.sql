-- Forket: chuẩn bị phát hành (App Store / Google Play)
-- Chạy SAU 20261127000000_fix_places_tags_check.sql (Supabase Dashboard → SQL Editor). An toàn khi chạy lại.
--
--  1. Kho ảnh: không cho liệt kê ảnh của người khác, chỉ upload vào thư mục của mình, giới hạn 5 MB / ảnh
--  2. Nhật ký lỗi app (app_errors): biết app hỏng ở đâu trên máy người dùng, tự xoá sau 90 ngày
--  3. Ngày hoạt động (user_days): đo số người dùng thật sự quay lại (xem supabase/scripts/metrics.sql)
--  4. Quản trị viên (app_admins): nhận thông báo đẩy ngay khi có báo cáo mới (Apple yêu cầu xử lý trong 24 giờ)

-- =========================================================
-- 1. KHO ẢNH
-- =========================================================
-- Trước đây ai cũng LIỆT KÊ được mọi file trong bucket (kể cả ảnh gửi trong chat riêng, kể cả khi chưa đăng nhập).
-- Bucket vẫn công khai: ảnh vẫn mở được bằng đường link như cũ (tải bằng link không đi qua RLS).
-- Chỉ chủ file mới liệt kê / xoá được file của mình.
drop policy if exists "photos are readable by everyone" on storage.objects;
drop policy if exists "users read own photos" on storage.objects;
create policy "users read own photos"
  on storage.objects for select to authenticated
  using (bucket_id = 'photos' and owner_id = (select auth.uid())::text);

-- Chỉ upload vào đúng các thư mục app dùng, và thư mục cá nhân phải là của mình
drop policy if exists "signed-in users upload photos" on storage.objects;
create policy "signed-in users upload photos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'photos'
    and (
      name like (select auth.uid())::text || '/%'              -- ảnh check-in
      or name like 'thumbs/' || (select auth.uid())::text || '/%' -- thumbnail trên bản đồ
      or name like 'avatars/' || (select auth.uid())::text || '/%'
      or name like 'chat/' || (select auth.uid())::text || '/%'
      or name like 'groups/%'                                    -- ảnh nhóm chat
    )
  );

-- Mỗi file tối đa 5 MB, chỉ nhận ảnh (app luôn nén về JPEG khoảng 100–300 KB)
update storage.buckets
set file_size_limit = 5 * 1024 * 1024,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'photos';

-- =========================================================
-- 2. NHẬT KÝ LỖI APP
-- =========================================================
create table if not exists public.app_errors (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid() references public.profiles (id) on delete set null,
  message text not null,
  stack text,
  context text,
  platform text,
  app_version text,
  created_at timestamptz not null default now()
);
create index if not exists app_errors_created_idx on public.app_errors (created_at desc);
create index if not exists app_errors_user_idx on public.app_errors (user_id, created_at desc);

-- Bật RLS và không tạo policy: app chỉ ghi qua hàm bên dưới, xem trong Dashboard → Table Editor
alter table public.app_errors enable row level security;

create or replace function public.log_app_error(
  msg text,
  stack text default null,
  ctx text default null,
  plat text default null,
  ver text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or msg is null then return; end if;
  -- Chống spam: tối đa 50 lỗi / người / ngày
  if (select count(*) from public.app_errors
      where user_id = auth.uid() and created_at > now() - interval '1 day') >= 50 then
    return;
  end if;
  insert into public.app_errors (user_id, message, stack, context, platform, app_version)
  values (auth.uid(), left(msg, 500), left(stack, 4000), left(ctx, 200), left(plat, 20), left(ver, 20));
  -- Giữ tối đa 90 ngày (đúng như Chính sách quyền riêng tư)
  delete from public.app_errors where created_at < now() - interval '90 days';
end;
$$;
revoke all on function public.log_app_error(text, text, text, text, text) from public, anon;
grant execute on function public.log_app_error(text, text, text, text, text) to authenticated;

-- =========================================================
-- 3. NGÀY HOẠT ĐỘNG (mỗi người tối đa 1 dòng / ngày, theo giờ Việt Nam)
-- =========================================================
create table if not exists public.user_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);
create index if not exists user_days_day_idx on public.user_days (day);

-- Không ai đọc được qua app (chỉ xem thống kê trong SQL Editor)
alter table public.user_days enable row level security;

create or replace function public.mark_active()
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.user_days (user_id, day)
  select auth.uid(), (now() at time zone 'Asia/Ho_Chi_Minh')::date
  where auth.uid() is not null
  on conflict do nothing;
$$;
revoke all on function public.mark_active() from public, anon;
grant execute on function public.mark_active() to authenticated;

-- =========================================================
-- 4. QUẢN TRỊ VIÊN: push ngay khi có báo cáo mới
-- =========================================================
-- Thêm mình làm quản trị viên (lấy id ở Authentication → Users):
--   insert into public.app_admins (user_id) values ('<user-id-của-bạn>') on conflict do nothing;
create table if not exists public.app_admins (
  user_id uuid primary key references public.profiles (id) on delete cascade
);
alter table public.app_admins enable row level security;

create or replace function public.trg_notify_admins_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  admins uuid[];
begin
  select array_agg(user_id) into admins from public.app_admins;
  if admins is null then return new; end if;
  perform public.send_push(
    admins,
    'Có báo cáo mới',
    (case new.reason
       when 'spam' then 'Spam, quảng cáo'
       when 'harassment' then 'Quấy rối, xúc phạm'
       when 'inappropriate' then 'Nội dung không phù hợp'
       else 'Lý do khác'
     end)
    || (case
          when new.post_id is not null then ' · ảnh'
          when new.details is not null then ' · tin nhắn'
          else ' · người dùng'
        end),
    jsonb_build_object('type', 'report')
  );
  return new;
exception when others then
  -- Chưa chạy migration push / push lỗi → vẫn lưu báo cáo bình thường
  raise warning 'notify admins failed: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists notify_admins_report on public.reports;
create trigger notify_admins_report
  after insert on public.reports
  for each row execute function public.trg_notify_admins_report();
