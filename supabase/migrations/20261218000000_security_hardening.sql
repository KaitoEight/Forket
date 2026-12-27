-- Forket: siết bảo mật — hồ sơ riêng tư, kết bạn, quán, ảnh, giờ tạo do server đặt
-- Chạy SAU 20261215020000_review_post_link.sql (Supabase Dashboard → SQL Editor).
-- An toàn khi chạy lại, theo đúng thứ tự 20261218000000 → 000100 → 000200 (→ 000300 nếu đã chạy file đó).
-- Bản app cũ (v1.2.0) vẫn chạy bình thường sau file này.
--
-- Sau khi chạy:
--   • friend_code / discoverable / premium_until của chính mình: đọc qua rpc get_my_profile()
--     (app cũ còn đọc thẳng 3 cột này → chỉ khoá trong 20261218000300_after_app_update.sql)
--   • Kiểm tra chặn nhau: rpc is_blocked_with(other)
--   • places.created_by bị ẩn trong 20261218000100_data_perf_fixes.sql (sau khi các hàm bản đồ đã đổi)

-- =========================================================
-- 0. TIỆN ÍCH: yêu cầu có đến từ app không
--    PostgREST / Storage đặt role = authenticated (giữ nguyên cả khi đi qua hàm security definer).
--    SQL Editor (postgres) và service_role không bị các kiểm tra bên dưới chặn.
-- =========================================================
create or replace function public.is_client_request()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(nullif(current_setting('role', true), ''), 'none') in ('authenticated', 'anon');
$$;

-- =========================================================
-- 1. HÀM MỚI CHO APP
-- =========================================================
-- Hồ sơ của chính tôi, kèm các cột riêng tư (mã kết bạn, ai tìm thấy tôi, hạn Premium)
create or replace function public.get_my_profile()
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  bio text,
  share_activity boolean,
  discoverable text,
  friend_code text,
  premium_until timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.bio, p.share_activity,
         p.discoverable, p.friend_code, p.premium_until
  from public.profiles p
  where p.id = auth.uid();
$$;
revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated, service_role;

-- Tôi và người này có chặn nhau không (theo bất kỳ chiều nào) — chỉ hỏi được về chính mình
create or replace function public.is_blocked_with(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.blocks b
    where (b.blocker_id = auth.uid() and b.blocked_id = other)
       or (b.blocker_id = other and b.blocked_id = auth.uid())
  );
$$;
revoke all on function public.is_blocked_with(uuid) from public, anon;
grant execute on function public.is_blocked_with(uuid) to authenticated, service_role;

-- =========================================================
-- 2. HÀM NHẬN ID BẤT KỲ: app chỉ được hỏi về chính mình
--    Trước đây ai cũng gọi are_friends / is_blocked_between / friend_count / friend_limit / is_premium
--    với id người khác → dò được ai là bạn ai, ai chặn ai, ai có Premium.
--    Không thu hồi quyền gọi vì RLS (reviews, friendships, storage) vẫn dùng các hàm này với auth.uid().
--    Gọi từ hàm security definer / trigger của server (current_user = chủ hàm) vẫn trả lời đầy đủ như cũ.
-- =========================================================
create or replace function public.is_blocked_between(a uuid, b uuid)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if auth.uid() is null then return false; end if;
    if a = auth.uid() then return public.is_blocked_with(b); end if;
    if b = auth.uid() then return public.is_blocked_with(a); end if;
    return false;
  end if;
  return exists (
    select 1 from public.blocks bl
    where (bl.blocker_id = a and bl.blocked_id = b) or (bl.blocker_id = b and bl.blocked_id = a)
  );
end;
$$;
revoke all on function public.is_blocked_between(uuid, uuid) from public, anon;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated, service_role;

create or replace function public.are_friends(a uuid, b uuid)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if auth.uid() is null then return false; end if;
    if a = auth.uid() then return public.is_friend(b); end if;
    if b = auth.uid() then return public.is_friend(a); end if;
    return false;
  end if;
  -- Tra theo friendships_pair_idx (least / greatest)
  return exists (
    select 1 from public.friendships f
    where least(f.requester_id, f.addressee_id) = least(a, b)
      and greatest(f.requester_id, f.addressee_id) = greatest(a, b)
      and f.status = 'accepted'
  );
end;
$$;
-- App và RLS không dùng are_friends (chỉ add_group_members, chạy security definer) → thu hồi luôn quyền gọi
revoke all on function public.are_friends(uuid, uuid) from public, anon, authenticated;
grant execute on function public.are_friends(uuid, uuid) to service_role;

create or replace function public.is_premium(uid uuid)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if uid is null or uid is distinct from auth.uid() then return false; end if;
    return coalesce((select m.premium_until > now() from public.get_my_profile() m), false);
  end if;
  return coalesce((select p.premium_until > now() from public.profiles p where p.id = uid), false);
end;
$$;
revoke all on function public.is_premium(uuid) from public, anon;
grant execute on function public.is_premium(uuid) to authenticated, service_role;

create or replace function public.friend_limit(uid uuid)
returns int
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and uid is distinct from auth.uid() then
    return null;
  end if;
  -- Free: 50 bạn (trước đây 20), Premium: 100
  return case when public.is_premium(uid) then 100 else 50 end;
end;
$$;
revoke all on function public.friend_limit(uuid) from public, anon;
grant execute on function public.friend_limit(uuid) to authenticated, service_role;

create or replace function public.friend_count(uid uuid)
returns int
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') and uid is distinct from auth.uid() then
    return null;
  end if;
  -- Gọi từ app: RLS của friendships chỉ để lộ quan hệ của chính mình → đếm đúng
  return (
    select count(*)::int from public.friendships f
    where f.status = 'accepted' and uid in (f.requester_id, f.addressee_id)
  );
end;
$$;
revoke all on function public.friend_count(uuid) from public, anon;
grant execute on function public.friend_count(uuid) to authenticated, service_role;

-- =========================================================
-- 3. HỒ SƠ
--    Đọc: chỉ liệt kê cột (cột mới thêm sau này không tự lộ). Bản app cũ còn đọc thẳng
--    discoverable, friend_code, premium_until của chính mình → giữ 3 cột này tới
--    20261218000300_after_app_update.sql (khi đó người khác chỉ còn đọc được cột công khai).
--    Tự sửa hồ sơ: chỉ tên hiển thị, ảnh đại diện, bio, chia sẻ hoạt động, ai tìm thấy tôi
--    (không tự đổi username bỏ qua bộ lọc, không tự chọn mã kết bạn, không tự bật Premium)
-- =========================================================
revoke select on public.profiles from anon, authenticated;
grant select (id, username, display_name, avatar_url, bio, share_activity, created_at,
              discoverable, friend_code, premium_until)
  on public.profiles to authenticated;

revoke update on public.profiles from anon, authenticated;
grant update (display_name, avatar_url, bio, share_activity, discoverable)
  on public.profiles to authenticated;

-- =========================================================
-- 4. KẾT BẠN
-- =========================================================
-- 4a. Người nhận lời mời chỉ đổi được trạng thái (trước đây đổi được cả requester_id
--     → tự biến bất kỳ ai thành bạn mà họ không đồng ý, kể cả người đã chặn mình)
revoke update on public.friendships from anon, authenticated;
grant update (status) on public.friendships to authenticated;

create or replace function public.trg_guard_friendship_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.requester_id is distinct from old.requester_id or new.addressee_id is distinct from old.addressee_id then
    raise exception 'Không đổi được người trong lời mời kết bạn';
  end if;
  if new.status = 'accepted' and old.status is distinct from 'accepted'
     and public.is_blocked_between(new.requester_id, new.addressee_id) then
    raise exception 'Không thể kết bạn với người này';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_friendship_update on public.friendships;
create trigger guard_friendship_update
  before update on public.friendships
  for each row execute function public.trg_guard_friendship_update();

-- 4b. Người chọn "Chỉ qua QR" chỉ nhận lời mời từ người đã có mã của họ.
--     find_user_by_code ghi lại "tôi đã có mã của người này" → luồng quét QR / nhập mã / link mời
--     (tìm theo mã → mở hồ sơ → Kết bạn) vẫn chạy như cũ. Đổi mã → mã cũ hết tác dụng.
create table if not exists public.friend_code_lookups (
  viewer_id uuid not null references public.profiles (id) on delete cascade,
  target_id uuid not null references public.profiles (id) on delete cascade,
  code text not null,
  created_at timestamptz not null default now(),
  primary key (viewer_id, target_id)
);
-- Bật RLS và không tạo policy: chỉ truy cập qua các hàm bên dưới
alter table public.friend_code_lookups enable row level security;
revoke all on public.friend_code_lookups from anon, authenticated;

-- Giữ nguyên kiểu trả về; đổi sang volatile vì có ghi
create or replace function public.find_user_by_code(code text)
returns table (id uuid, username text, display_name text, avatar_url text, bio text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  c text := upper(trim(code));
  found_id uuid;
begin
  select p.id into found_id
  from public.profiles p
  where p.friend_code = c
    and not public.is_blocked_between(me, p.id)
  limit 1;
  if found_id is null then
    return;
  end if;

  if me is not null and found_id <> me then
    insert into public.friend_code_lookups (viewer_id, target_id, code, created_at)
    values (me, found_id, c, now())
    on conflict (viewer_id, target_id) do update set code = excluded.code, created_at = excluded.created_at;
    delete from public.friend_code_lookups l where l.viewer_id = me and l.created_at < now() - interval '7 days';
  end if;

  return query
  select p.id, p.username, p.display_name, p.avatar_url, p.bio
  from public.profiles p
  where p.id = found_id;
end;
$$;
grant execute on function public.find_user_by_code(text) to authenticated;

create or replace function public.trg_check_friend_request_privacy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  mode text;
begin
  if not public.is_client_request() then
    return new;
  end if;
  select p.discoverable into mode from public.profiles p where p.id = new.addressee_id;
  if coalesce(mode, 'everyone') = 'everyone' then
    return new;
  end if;
  if exists (
    select 1
    from public.friend_code_lookups l
    join public.profiles p on p.id = l.target_id
    where l.viewer_id = new.requester_id
      and l.target_id = new.addressee_id
      and l.code = p.friend_code
      and l.created_at > now() - interval '7 days'
  ) then
    return new;
  end if;
  raise exception 'Người này chỉ nhận kết bạn qua mã QR' using hint = 'qr_only';
end;
$$;

drop trigger if exists check_friend_request_privacy on public.friendships;
create trigger check_friend_request_privacy
  before insert on public.friendships
  for each row execute function public.trg_check_friend_request_privacy();

-- =========================================================
-- 5. QUÁN
--    Trước đây: bảng chưa bật RLS (ai cũng sửa / xoá được mọi quán), created_by đọc được và phát realtime
--    → biết người khác check-in ở đâu, lúc nào; tự ghi created_by là người khác.
--    Sửa / xoá quán vẫn đi qua các hàm update_place, delete_place, release_place, set_place_info.
--    Ẩn cột created_by: ở 20261218000100_data_perf_fixes.sql, ngay sau khi get_places_in_view /
--    get_places_by_ids / search_places chuyển sang security definer (bản hiện tại còn đọc cột này
--    bằng quyền người gọi → ẩn ở đây thì bản đồ hỏng cho tới khi chạy file sau).
-- =========================================================
alter table public.places enable row level security;

-- Đọc quán: tạm thời mọi người (như cũ); 20261218000100 thu lại chỉ quán trong vòng của mình.
-- Chạy lại file này sau file kia thì giữ nguyên policy hẹp, không mở lại cho mọi người.
drop policy if exists "signed-in users read places" on public.places;
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'places' and policyname = 'read places in my circle'
  ) then
    create policy "signed-in users read places"
      on public.places for select to authenticated using (true);
  end if;
end $$;

drop policy if exists "signed-in users add places" on public.places;
create policy "signed-in users add places"
  on public.places for insert to authenticated with check (created_by = auth.uid());

revoke all on public.places from anon;
revoke update, delete, truncate on public.places from authenticated;
grant insert on public.places to authenticated;

-- Tên gọn, toạ độ hợp lệ, location luôn khớp lat/lng, giờ tạo do server đặt, tối đa 50 quán mới / người / ngày
create or replace function public.trg_check_place_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.name := trim(new.name);
  if new.name is null or char_length(new.name) not between 1 and 120 then
    raise exception 'Tên quán 1–120 ký tự';
  end if;
  if new.lat is null or new.lng is null
     or new.lat not between -90 and 90 or new.lng not between -180 and 180 then
    raise exception 'Vị trí quán không hợp lệ';
  end if;
  new.location := format('POINT(%s %s)', new.lng, new.lat);

  if tg_op = 'INSERT' and public.is_client_request() then
    new.created_at := now();
    if (
      select count(*) from public.places pl
      where pl.created_by = new.created_by and pl.created_at > now() - interval '1 day'
    ) >= 50 then
      raise exception 'Hôm nay bạn đã thêm quá nhiều quán';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists check_place_write on public.places;
create trigger check_place_write
  before insert or update of name, lat, lng on public.places
  for each row execute function public.trg_check_place_write();

-- Bảng places vẫn phát realtime (bản đồ của app cũ nghe sự kiện UPDATE của quán).
-- Realtime chỉ gửi các cột người nhận được đọc → created_by không lộ sau 20261218000100.
-- Gỡ khỏi realtime: 20261218000300_after_app_update.sql.

-- =========================================================
-- 6. WIDGET: bỏ ảnh của bạn bè đã tắt "Chia sẻ hoạt động"
--    (hàm chạy security definer nên RLS của posts không lọc giúp)
-- =========================================================
create or replace function public.widget_feed(widget_token text, max_items int default 1)
returns table (
  post_id uuid,
  image_url text,
  caption text,
  dish text,
  place_name text,
  author_name text,
  is_mine boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid;
begin
  if widget_token is null or char_length(widget_token) < 32 then
    return;
  end if;
  select w.user_id into me from public.widget_tokens w where w.token = widget_token;
  if me is null then
    return;
  end if;

  return query
  with friends as (
    select case when f.requester_id = me then f.addressee_id else f.requester_id end as id
    from public.friendships f
    where f.status = 'accepted' and me in (f.requester_id, f.addressee_id)
  ),
  candidates as (
    select p.*, (p.created_by = me) as mine
    from public.posts p
    where p.image_url is not null
      and (
        (
          p.created_by in (select id from friends)
          and public.shares_activity(p.created_by)
          and not public.is_blocked_between(me, p.created_by)
        )
        or p.created_by = me
      )
  )
  select c.id, c.image_url, c.caption, c.dish, pl.name, pr.display_name, c.mine, c.created_at
  from candidates c
  left join public.places pl on pl.id = c.place_id
  left join public.profiles pr on pr.id = c.created_by
  order by c.mine asc, c.created_at desc  -- ảnh bạn bè trước, rồi mới tới ảnh của mình
  limit greatest(1, least(coalesce(max_items, 1), 5));
end;
$$;

revoke all on function public.widget_feed(text, int) from public;
grant execute on function public.widget_feed(text, int) to anon, authenticated;

-- =========================================================
-- 7. PUSH ẢNH MỚI: người tắt "Chia sẻ hoạt động" không báo cho bạn bè nữa
--    (trước đây push vẫn lộ tên quán vừa check-in dù bạn bè không xem được ảnh)
-- =========================================================
create or replace function public.trg_push_new_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  who text;
  place_name text;
  body text;
  targets uuid[];
begin
  if new.created_by is null then
    return new;
  end if;

  if not public.shares_activity(new.created_by) then
    return new;
  end if;

  if exists (
    select 1 from public.posts p
    where p.created_by = new.created_by
      and p.id <> new.id
      and p.created_at > now() - interval '30 minutes'
  ) then
    return new;
  end if;

  select array_agg(x.friend) into targets
  from (
    select case when f.requester_id = new.created_by then f.addressee_id else f.requester_id end as friend
    from public.friendships f
    where f.status = 'accepted'
      and new.created_by in (f.requester_id, f.addressee_id)
  ) x
  where not public.is_blocked_between(new.created_by, x.friend);

  if targets is null then
    return new;
  end if;

  select display_name into who from public.profiles where id = new.created_by;
  if new.place_id is not null then
    select name into place_name from public.places where id = new.place_id;
  end if;

  body := coalesce(who, 'Bạn bè') || case
    when place_name is not null then ' vừa check-in ở ' || place_name
    when new.dish is not null then ' vừa ăn ' || new.dish
    else ' vừa đăng ảnh mới'
  end;

  perform public.send_push(
    targets,
    'Forket',
    body,
    jsonb_build_object('type', 'new_post', 'post_id', new.id, 'actor_id', new.created_by)
  );
  return new;
exception when others then
  -- Push hỏng không bao giờ được làm hỏng việc đăng ảnh
  raise warning 'trg_push_new_post failed: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists push_new_post on public.posts;
create trigger push_new_post
  after insert on public.posts
  for each row execute function public.trg_push_new_post();

-- =========================================================
-- 8. GIỜ TẠO DO SERVER ĐẶT
--    App gửi created_at tuỳ ý → né giới hạn chống spam (lời mời, bình luận, báo cáo),
--    tin nhắn "chưa đọc" mãi mãi, bài đăng nằm đầu bảng tin mãi mãi.
-- =========================================================
create or replace function public.trg_server_created_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.is_client_request() then
    new.created_at := now();
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['messages', 'posts', 'friendships', 'post_comments', 'reports', 'reactions'] loop
    execute format('drop trigger if exists server_created_at on public.%I', t);
    execute format(
      'create trigger server_created_at before insert on public.%I for each row execute function public.trg_server_created_at()',
      t
    );
  end loop;
end $$;

-- Đánh giá: created_at cố định, updated_at = lúc ghi
create or replace function public.trg_reviews_timestamps()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.is_client_request() then
    if tg_op = 'INSERT' then
      new.created_at := now();
    else
      new.created_at := old.created_at;
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists reviews_timestamps on public.reviews;
create trigger reviews_timestamps
  before insert or update on public.reviews
  for each row execute function public.trg_reviews_timestamps();

-- =========================================================
-- 9. LINK ẢNH: chỉ nhận ảnh trong Storage của project, đúng thư mục của người gửi
--    (trước đây gửi được link ảnh ở server lạ → ghi IP người xem, né giới hạn 5 MB / loại file)
--    Chỉ kiểm tra khi ghi mới / đổi link; dữ liệu cũ giữ nguyên.
-- =========================================================
-- Gốc (origin) Storage của project, VD 'https://<ref>.supabase.co':
--   1. vault secret 'storage_origin' nếu có (dùng khi project có tên miền riêng):
--        select vault.create_secret('https://<ref>.supabase.co', 'storage_origin');
--   2. không có → gốc của vault secret 'web_push_url' (https://<ref>.supabase.co/functions/v1/web-push-send;
--      dạng https://<ref>.functions.supabase.co/… cũng quy về https://<ref>.supabase.co)
--   3. không đọc được gì → null (is_own_storage_url khi đó chỉ nhận https://<ref>.supabase.co)
-- App dùng tên miền riêng cho Supabase (EXPO_PUBLIC_SUPABASE_URL không phải *.supabase.co) → PHẢI tạo
-- secret storage_origin trước khi chạy file này, nếu không mọi ảnh mới bị từ chối.
-- Chỉ trả về phần gốc (https://host), không bao giờ trả nội dung khác của secret.
create or replace function public.storage_origin()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v text;
begin
  begin
    select rtrim(btrim(s.decrypted_secret), '/') into v
    from vault.decrypted_secrets s where s.name = 'storage_origin' limit 1;
    if v is null or v !~ '^https://[^/?#@[:space:]]+$' then
      select regexp_replace(
               lower(substring(btrim(s.decrypted_secret) from '^(https://[^/?#@[:space:]]+)')),
               '^https://([a-z0-9]+)\.functions\.supabase\.co$', 'https://\1.supabase.co')
      into v
      from vault.decrypted_secrets s where s.name = 'web_push_url' limit 1;
    end if;
  exception when others then
    v := null; -- chưa có Vault / không có quyền
  end;
  if v is null or v !~ '^https://[^/?#@[:space:]]+$' then
    return null;
  end if;
  return lower(v);
end;
$$;
revoke all on function public.storage_origin() from public, anon;
grant execute on function public.storage_origin() to authenticated, service_role;

-- '<gốc project>/storage/v1/object/public/<bucket>/<thư mục>/<file>'
-- Gốc phải đúng storage_origin(); chưa biết gốc thì chỉ nhận https://<ref>.supabase.co.
-- Đổi immutable → stable vì đọc storage_origin().
create or replace function public.is_own_storage_url(url text, bucket text, folder text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    char_length(url) <= 1000
    and url !~* '(\.\.|%2e|%2f|%5c|\\)'
    and starts_with(url, p.prefix)
    and substr(url, char_length(p.prefix) + 1) ~ '^[^?#]+([?#].*)?$',
    false)
  from (
    select coalesce(public.storage_origin(), substring(url from '^(https://[a-z0-9]+\.supabase\.co)/'))
             || '/storage/v1/object/public/' || bucket || '/' || folder || '/' as prefix
  ) p;
$$;

-- Ảnh trong chat: photos/chat/<người gửi>/...
create or replace function public.trg_check_message_image()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_client_request() or new.image_url is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.image_url is not distinct from old.image_url then
      return new;
    end if;
  end if;
  if not coalesce(public.is_own_storage_url(new.image_url, 'photos', 'chat/' || new.sender_id::text), false) then
    raise exception 'Ảnh không hợp lệ';
  end if;
  return new;
end;
$$;

drop trigger if exists check_message_image on public.messages;
create trigger check_message_image
  before insert or update of image_url on public.messages
  for each row execute function public.trg_check_message_image();

-- Bài đăng: ảnh photos/<người đăng>/..., thumbnail photos/thumbs/<người đăng>/..., video videos/<người đăng>/...
create or replace function public.trg_check_post_urls()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  owner text := new.created_by::text;
begin
  if not public.is_client_request() then
    return new;
  end if;
  if new.image_url is not null
     and (tg_op = 'INSERT' or new.image_url is distinct from old.image_url)
     and not coalesce(public.is_own_storage_url(new.image_url, 'photos', owner), false) then
    raise exception 'Ảnh không hợp lệ';
  end if;
  if new.thumb_url is not null
     and (tg_op = 'INSERT' or new.thumb_url is distinct from old.thumb_url)
     and not coalesce(public.is_own_storage_url(new.thumb_url, 'photos', 'thumbs/' || owner), false) then
    raise exception 'Ảnh không hợp lệ';
  end if;
  if new.video_url is not null
     and (tg_op = 'INSERT' or new.video_url is distinct from old.video_url)
     and not coalesce(public.is_own_storage_url(new.video_url, 'videos', owner), false) then
    raise exception 'Video không hợp lệ';
  end if;
  return new;
end;
$$;

drop trigger if exists check_post_urls on public.posts;
create trigger check_post_urls
  before insert or update of image_url, thumb_url, video_url on public.posts
  for each row execute function public.trg_check_post_urls();

-- Ảnh đại diện: photos/avatars/<chính mình>/...
create or replace function public.trg_check_avatar_url()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_client_request()
     or new.avatar_url is null
     or new.avatar_url is not distinct from old.avatar_url then
    return new;
  end if;
  if not coalesce(public.is_own_storage_url(new.avatar_url, 'photos', 'avatars/' || new.id::text), false) then
    raise exception 'Ảnh không hợp lệ';
  end if;
  return new;
end;
$$;

drop trigger if exists check_avatar_url on public.profiles;
create trigger check_avatar_url
  before update of avatar_url on public.profiles
  for each row execute function public.trg_check_avatar_url();

-- Ảnh nhóm (đổi qua set_group_avatar): photos/groups/<id nhóm>/...
create or replace function public.trg_check_group_avatar_url()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_client_request() or new.avatar_url is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if new.avatar_url is not distinct from old.avatar_url then
      return new;
    end if;
  end if;
  if not coalesce(public.is_own_storage_url(new.avatar_url, 'photos', 'groups/' || new.id::text), false) then
    raise exception 'Ảnh không hợp lệ';
  end if;
  return new;
end;
$$;

drop trigger if exists check_group_avatar_url on public.conversations;
create trigger check_group_avatar_url
  before insert or update of avatar_url on public.conversations
  for each row execute function public.trg_check_group_avatar_url();

notify pgrst, 'reload schema';
