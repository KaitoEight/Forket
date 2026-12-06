-- Forket Premium: giới hạn bạn bè, đăng video
-- Chạy SAU 20261203000000_store_readiness.sql (Supabase Dashboard → SQL Editor).
--
-- Bật Premium thủ công (khi chưa nối thanh toán), chạy trong SQL Editor:
--   update public.profiles set premium_until = now() + interval '30 days' where username = '<username>';
-- Tắt: set premium_until = null.

-- =========================================================
-- 1. CỜ PREMIUM TRÊN HỒ SƠ
-- =========================================================
alter table public.profiles add column if not exists premium_until timestamptz;

-- Người dùng tự sửa hồ sơ được (tên, bio…) nhưng KHÔNG được tự bật Premium.
-- Chỉ SQL Editor (postgres) hoặc server thanh toán (service_role) được đổi cột này.
create or replace function public.trg_protect_premium()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.premium_until is distinct from old.premium_until
     and current_user not in ('postgres', 'supabase_admin', 'service_role')
     and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Không được tự đổi trạng thái Premium.';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_premium on public.profiles;
create trigger protect_premium
  before update on public.profiles
  for each row execute function public.trg_protect_premium();

create or replace function public.is_premium(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.premium_until > now() from public.profiles p where p.id = uid), false);
$$;

revoke all on function public.is_premium(uuid) from public, anon;
grant execute on function public.is_premium(uuid) to authenticated;

-- =========================================================
-- 2. GIỚI HẠN BẠN BÈ: Free 20, Premium 100
-- Người đã có nhiều bạn hơn mức giới hạn vẫn giữ nguyên, chỉ không thêm được bạn mới.
-- =========================================================
create or replace function public.friend_limit(uid uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.is_premium(uid) then 100 else 20 end;
$$;

create or replace function public.friend_count(uid uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from public.friendships f
  where f.status = 'accepted' and uid in (f.requester_id, f.addressee_id);
$$;

revoke all on function public.friend_limit(uuid) from public, anon;
revoke all on function public.friend_count(uuid) from public, anon;
grant execute on function public.friend_limit(uuid) to authenticated;
grant execute on function public.friend_count(uuid) to authenticated;

-- HINT 'friend_limit' = tôi đã đủ bạn; 'friend_limit_other' = người kia đã đủ bạn (app đọc hint để hiện đúng lời nhắn)
create or replace function public.trg_check_friend_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  other uuid;
begin
  if me is null then
    return new; -- chạy từ SQL Editor: không giới hạn
  end if;

  if tg_op = 'INSERT' and new.status = 'pending' then
    if public.friend_count(new.requester_id) >= public.friend_limit(new.requester_id) then
      raise exception 'Bạn đã có % bạn bè, đạt giới hạn.', public.friend_count(new.requester_id)
        using hint = 'friend_limit';
    end if;
  elsif tg_op = 'UPDATE' and new.status = 'accepted' and old.status is distinct from 'accepted' then
    other := case when new.addressee_id = me then new.requester_id else new.addressee_id end;
    if public.friend_count(me) >= public.friend_limit(me) then
      raise exception 'Bạn đã có % bạn bè, đạt giới hạn.', public.friend_count(me)
        using hint = 'friend_limit';
    end if;
    if public.friend_count(other) >= public.friend_limit(other) then
      raise exception 'Người này đã đủ số bạn bè, chưa kết bạn thêm được.'
        using hint = 'friend_limit_other';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists check_friend_limit on public.friendships;
create trigger check_friend_limit
  before insert or update on public.friendships
  for each row execute function public.trg_check_friend_limit();

-- =========================================================
-- 3. BÀI ĐĂNG VIDEO (chỉ Premium)
-- image_url vẫn là ảnh (khung hình đầu của video) → bản đồ, hồ sơ, nhật ký… không phải sửa
-- =========================================================
alter table public.posts add column if not exists video_url text;

create or replace function public.trg_video_needs_premium()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.video_url is not null and not public.is_premium(new.created_by) then
    raise exception 'Đăng video cần Forket Premium.' using hint = 'premium_required';
  end if;
  return new;
end;
$$;

drop trigger if exists video_needs_premium on public.posts;
create trigger video_needs_premium
  before insert or update of video_url on public.posts
  for each row execute function public.trg_video_needs_premium();

-- Bucket video riêng: tối đa 20 MB / file (app quay 10 giây ~3–6 MB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', true, 20 * 1024 * 1024, array['video/mp4', 'video/quicktime'])
on conflict (id) do update
set public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "premium users upload videos" on storage.objects;
create policy "premium users upload videos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'videos'
    and name like (select auth.uid())::text || '/%'
    and public.is_premium((select auth.uid()))
  );

drop policy if exists "users read own videos" on storage.objects;
create policy "users read own videos"
  on storage.objects for select to authenticated
  using (bucket_id = 'videos' and owner_id = (select auth.uid())::text);

drop policy if exists "users delete own videos" on storage.objects;
create policy "users delete own videos"
  on storage.objects for delete to authenticated
  using (bucket_id = 'videos' and owner_id = (select auth.uid())::text);
