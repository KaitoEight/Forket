-- Forket: tăng tốc bạn bè / bảng tin / bản đồ / tìm kiếm, sửa lỗi nhóm chat, thông báo và push
-- Chạy SAU 20261218000000_security_hardening.sql (Supabase Dashboard → SQL Editor).
-- An toàn khi chạy lại, theo đúng thứ tự 20261218000000 → 000100 → 000200 (→ 000300 nếu đã chạy file đó).
-- Bản app cũ (v1.2.0) vẫn chạy bình thường sau file này.

-- =========================================================
-- 1. BẠN BÈ: is_friend dùng được index, RLS bảng tin / đánh giá không còn quét cả bảng mỗi dòng
-- =========================================================
-- Trước đây is_friend lọc (requester = tôi and addressee = x) or (...) → không dùng được index nào,
-- mỗi lần gọi quét cả bảng friendships, và nó chạy cho từng dòng posts / reviews.
-- Viết lại theo đúng biểu thức của friendships_pair_idx (least / greatest) để tra index.
create or replace function public.is_friend(other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.friendships f
    where least(f.requester_id, f.addressee_id) = least(auth.uid(), other)
      and greatest(f.requester_id, f.addressee_id) = greatest(auth.uid(), other)
      and f.status = 'accepted'
      and auth.uid() is not null
      and other is not null
  );
$$;

-- (are_friends đã được viết lại theo index cặp trong 20261218000000_security_hardening.sql)

-- Danh sách bạn bè, lời mời đến / đi, friend_count: tra theo từng phía của quan hệ
create index if not exists friendships_requester_idx on public.friendships (requester_id, status);
create index if not exists friendships_addressee_idx on public.friendships (addressee_id, status);

-- Bạn bè mà tôi được xem hoạt động (đã kết bạn, đang chia sẻ hoạt động, không chặn nhau).
-- Tính 1 lần cho cả câu truy vấn (bọc trong select ở policy) thay vì gọi is_friend cho từng dòng.
create or replace function public.visible_friend_ids()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(x.id), '{}')
  from (
    select case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end as id
    from public.friendships f
    where f.status = 'accepted'
      and (f.requester_id = auth.uid() or f.addressee_id = auth.uid())
  ) x
  join public.profiles p on p.id = x.id
  where p.share_activity
    and not public.is_blocked_between(auth.uid(), x.id);
$$;
-- Policy chạy bằng quyền người gọi → authenticated phải gọi được hàm này
revoke all on function public.visible_friend_ids() from public, anon;
grant execute on function public.visible_friend_ids() to authenticated;

-- Cùng điều kiện như trước (của mình, hoặc của bạn bè đang chia sẻ hoạt động),
-- nhưng danh sách bạn bè chỉ tính 1 lần cho cả câu → mỗi dòng chỉ còn so trong 1 mảng nhỏ.
drop policy if exists "see own and friends posts" on public.posts;
create policy "see own and friends posts"
  on public.posts for select to authenticated
  using (
    created_by = (select auth.uid())
    or created_by = any ((select public.visible_friend_ids())::uuid[])
  );

drop policy if exists "reviews readable by signed-in users" on public.reviews;
create policy "reviews readable by signed-in users"
  on public.reviews for select to authenticated
  using (
    user_id = (select auth.uid())
    or user_id = any ((select public.visible_friend_ids())::uuid[])
  );

-- =========================================================
-- 2. BẢN ĐỒ: chỉ tính quán mình xem được, ảnh mới nhất của 1 quán tra bằng index
-- =========================================================
-- Ảnh mới nhất / đếm ảnh theo quán. Index cũ (place_id) bị index mới bao trọn nên bỏ.
create index if not exists posts_place_created_idx on public.posts (place_id, created_at desc);
drop index if exists public.posts_place_id_idx;

-- Trước đây: tính 3 tổng hợp cho MỌI quán trong khung (kể cả quán của người lạ) rồi mới lọc.
-- Giờ: lấy danh sách người mình xem được 1 lần, chỉ giữ quán có ảnh / đánh giá của họ rồi mới tổng hợp.
-- SECURITY DEFINER (tự lọc như RLS) để vẫn đọc được places.created_by sau khi cột này bị ẩn với app;
-- created_by chỉ trả về khi là quán do chính mình ghim, còn lại null.
create or replace function public.get_places_in_view(
  min_lat double precision,
  min_lng double precision,
  max_lat double precision,
  max_lng double precision,
  max_results integer default 200
)
returns table (
  id uuid,
  name text,
  address text,
  lat double precision,
  lng double precision,
  post_count bigint,
  cover_url text,
  avg_rating numeric,
  review_count bigint,
  tags text[],
  created_by uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  with v as (
    select auth.uid() as me, public.visible_friend_ids() || auth.uid() as vis
  ),
  pl as (
    select p.id, p.name, p.address, p.lat, p.lng, p.tags, p.created_by
    from public.places p
    where p.lat between min_lat and max_lat
      and p.lng between min_lng and max_lng
      and (
        p.id in (select po.place_id from public.posts po where po.created_by = any ((select vis from v)::uuid[]))
        or p.id in (select r.place_id from public.reviews r where r.user_id = any ((select vis from v)::uuid[]))
      )
  )
  select
    p.id, p.name, p.address, p.lat::double precision, p.lng::double precision,
    coalesce(stats.post_count, 0), latest.cover_url, rv.avg_rating, coalesce(rv.review_count, 0),
    p.tags, case when p.created_by = (select me from v) then p.created_by end
  from pl p
  left join lateral (
    select count(*) as post_count from public.posts po
    where po.place_id = p.id and po.created_by = any ((select vis from v)::uuid[])
  ) stats on true
  left join lateral (
    select coalesce(po.thumb_url, po.image_url) as cover_url
    from public.posts po
    where po.place_id = p.id and po.created_by = any ((select vis from v)::uuid[])
    order by po.created_at desc limit 1
  ) latest on true
  left join lateral (
    select round(avg(u.user_avg), 1) as avg_rating, sum(u.cnt)::bigint as review_count
    from (
      select avg(r.rating) as user_avg, count(*) as cnt
      from public.reviews r
      where r.place_id = p.id and r.user_id = any ((select vis from v)::uuid[])
      group by r.user_id
    ) u
  ) rv on true
  where (coalesce(stats.post_count, 0) > 0 or coalesce(rv.review_count, 0) > 0)
  order by stats.post_count desc nulls last
  limit least(max_results, 500);
$$;

grant execute on function public.get_places_in_view(
  double precision, double precision, double precision, double precision, integer
) to authenticated;

-- Danh sách quán theo id: cùng cách tính, cùng quy tắc created_by như trên
create or replace function public.get_places_by_ids(ids uuid[])
returns table (
  id uuid, name text, address text, lat double precision, lng double precision,
  post_count bigint, cover_url text, avg_rating numeric, review_count bigint,
  tags text[], created_by uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  with v as (
    select auth.uid() as me, public.visible_friend_ids() || auth.uid() as vis
  )
  select
    p.id, p.name, p.address, p.lat::double precision, p.lng::double precision,
    coalesce(stats.post_count, 0), latest.cover_url, rv.avg_rating, coalesce(rv.review_count, 0),
    p.tags, case when p.created_by = (select me from v) then p.created_by end
  from public.places p
  left join lateral (
    select count(*) as post_count from public.posts po
    where po.place_id = p.id and po.created_by = any ((select vis from v)::uuid[])
  ) stats on true
  left join lateral (
    select coalesce(po.thumb_url, po.image_url) as cover_url
    from public.posts po
    where po.place_id = p.id and po.created_by = any ((select vis from v)::uuid[])
    order by po.created_at desc limit 1
  ) latest on true
  left join lateral (
    select round(avg(u.user_avg), 1) as avg_rating, sum(u.cnt)::bigint as review_count
    from (
      select avg(r.rating) as user_avg, count(*) as cnt
      from public.reviews r
      where r.place_id = p.id and r.user_id = any ((select vis from v)::uuid[])
      group by r.user_id
    ) u
  ) rv on true
  where p.id = any (ids)
    -- Cùng quy tắc với policy "read places in my circle" (hàm security definer nên tự lọc):
    -- biết id quán của người lạ cũng không đọc được tên / địa chỉ
    and (
      p.created_by = any ((select vis from v)::uuid[])
      or stats.post_count > 0
      or rv.review_count > 0
      or exists (select 1 from public.messages m where m.place_id = p.id and public.is_member(m.conversation_id))
      or exists (select 1 from public.wishlist w where w.place_id = p.id and w.user_id = (select me from v))
      or exists (select 1 from public.must_try t where t.place_id = p.id and t.user_id = (select me from v))
    )
  limit 500;
$$;

grant execute on function public.get_places_by_ids(uuid[]) to authenticated;

-- Tìm quán: trước đây giữ 300 quán trùng tên BẤT KỲ rồi mới lọc + xếp theo khoảng cách
-- → tên phổ biến ("pho", "ca phe") có thể mất quán ngay cạnh mình.
-- Giờ chỉ xét quán mình xem được (có ảnh / đánh giá của mình + bạn bè), xếp gần trước rồi mới cắt.
create or replace function public.search_places(
  q text,
  near_lat double precision default null,
  near_lng double precision default null,
  max_results integer default 20
)
returns table (
  id uuid, name text, address text, lat double precision, lng double precision,
  post_count bigint, cover_url text, avg_rating numeric, review_count bigint,
  tags text[], created_by uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  with v as (
    select public.visible_friend_ids() || auth.uid() as vis, public.place_search_key(q) as k
  ),
  matches as (
    select pl.id from public.places pl
    where length((select k from v)) >= 1
      and pl.search_key like '%' || (select k from v) || '%'
      and (
        pl.id in (select po.place_id from public.posts po where po.created_by = any ((select vis from v)::uuid[]))
        or pl.id in (select r.place_id from public.reviews r where r.user_id = any ((select vis from v)::uuid[]))
      )
    order by
      case when near_lat is null then 0
        else power(pl.lat - near_lat, 2) + power((pl.lng - near_lng) * cos(radians(near_lat)), 2) end
    limit 500
  )
  select g.* from public.get_places_by_ids(array(select m.id from matches m)) g
  where g.post_count > 0 or g.review_count > 0
  order by
    case when near_lat is null then 0
      else power(g.lat - near_lat, 2) + power((g.lng - near_lng) * cos(radians(near_lat)), 2) end,
    g.post_count desc
  limit least(max_results, 50);
$$;

grant execute on function public.search_places(text, double precision, double precision, integer) to authenticated;

-- Ẩn places.created_by với app (biết ai ghim quán = biết người đó check-in ở đâu, lúc nào).
-- Đặt ngay sau 3 hàm trên: bản cũ của chúng đọc cột này bằng quyền người gọi.
-- App vẫn đọc mọi cột khác; thêm quán vẫn insert(...).select('id, name, address') như cũ.
revoke select on public.places from authenticated;
do $$
declare
  cols text;
begin
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into cols
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'places' and c.column_name <> 'created_by';
  execute format('grant select (%s) on public.places to authenticated', cols);
end $$;

-- Quán chỉ hiện với người trong vòng của mình (trước đây ai cũng đọc được mọi quán: người lạ ở gần
-- thấy quán người khác vừa ghim — tên, địa chỉ — trong gợi ý "quán gần đây" lúc check-in).
-- Thấy được khi: mình / bạn bè ghim, mình / bạn bè có ảnh / đánh giá ở đó, quán được gửi trong
-- cuộc trò chuyện mình đang ở, hoặc mình đã lưu (Muốn đi / Must try).
-- Các bảng con tự lọc theo RLS của chúng (posts, reviews: của mình + bạn bè; messages: thành viên).
-- get_nearby_places chạy bằng quyền người gọi nên tự lọc theo policy này; hai người lạ ghim
-- cùng 1 quán thì mỗi người một ghim riêng.
create index if not exists messages_place_id_idx on public.messages (place_id) where place_id is not null;

drop policy if exists "signed-in users read places" on public.places;
drop policy if exists "read places in my circle" on public.places;
create policy "read places in my circle"
  on public.places for select to authenticated
  using (
    created_by = (select auth.uid())
    or created_by = any ((select public.visible_friend_ids())::uuid[])
    or exists (select 1 from public.posts po where po.place_id = places.id)
    or exists (select 1 from public.reviews r where r.place_id = places.id)
    or exists (select 1 from public.messages m where m.place_id = places.id)
    or exists (select 1 from public.wishlist w where w.place_id = places.id)
    or exists (select 1 from public.must_try t where t.place_id = places.id)
  );

-- Tìm theo chữ ở giữa tên ('%pho%') không dùng được index thường → index trigram.
-- Index nằm cùng schema với extension (Supabase thường đặt ở "extensions").
create extension if not exists pg_trgm with schema extensions;

do $$
declare
  s text;
begin
  select n.nspname into s
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
  where e.extname = 'pg_trgm';
  execute format(
    'create index if not exists places_search_key_trgm_idx on public.places using gin (search_key %I.gin_trgm_ops)', s);
  -- search_users: username ilike 'q%' và display_name ilike '%q%'
  execute format(
    'create index if not exists profiles_username_trgm_idx on public.profiles using gin (username %I.gin_trgm_ops)', s);
  execute format(
    'create index if not exists profiles_display_name_trgm_idx on public.profiles using gin (display_name %I.gin_trgm_ops)', s);
end $$;

-- Quán gần đây: trước đây chỉ lọc theo vĩ độ (cả 1 dải ngang trái đất) rồi tính khoảng cách từng quán.
-- Thêm khung kinh độ để dùng được places_lat_lng_idx; bán kính tối đa 5 km.
-- Bản trên server có thể đã được tạo trước migration đầu tiên (kiểu trả về khác) → xoá rồi tạo lại.
drop function if exists public.get_nearby_places(double precision, double precision, double precision);
create function public.get_nearby_places(
  user_lat double precision,
  user_lng double precision,
  radius_meters double precision default 100
)
returns table (id uuid, name text, address text, lat double precision, lng double precision, distance_meters double precision)
language sql
stable
set search_path = ''
as $$
  with r as (
    select least(greatest(coalesce(radius_meters, 100), 1), 5000) as m
  )
  select near.id, near.name, near.address, near.lat, near.lng, near.distance_meters
  from (
    select
      p.id, p.name, p.address, p.lat::double precision as lat, p.lng::double precision as lng,
      2 * 6371000 * asin(sqrt(
        power(sin(radians(p.lat - user_lat) / 2), 2)
        + cos(radians(user_lat)) * cos(radians(p.lat)) * power(sin(radians(p.lng - user_lng) / 2), 2)
      )) as distance_meters
    from public.places p, r
    -- lọc thô theo khung (1 độ vĩ ≈ 111 km; 1 độ kinh ≈ 111 km × cos(vĩ độ))
    where p.lat between user_lat - r.m / 111000.0 and user_lat + r.m / 111000.0
      and p.lng between user_lng - r.m / (111000.0 * greatest(cos(radians(user_lat)), 0.01))
                    and user_lng + r.m / (111000.0 * greatest(cos(radians(user_lat)), 0.01))
  ) near, r
  where near.distance_meters <= r.m
  order by near.distance_meters
  limit 30;
$$;

revoke all on function public.get_nearby_places(double precision, double precision, double precision) from public, anon;
grant execute on function public.get_nearby_places(double precision, double precision, double precision) to authenticated;

-- =========================================================
-- 3. CHAT
-- =========================================================
-- "Kèo sắp tới" (lời rủ có giờ hẹn): trước đây quét toàn bộ bảng messages
create index if not exists messages_invite_at_idx on public.messages (invite_at) where kind = 'invite';

-- (Vote chỉ được nằm trên lời rủ — policy "change own vote" — ở 20261218000200_social_features.sql)

-- Không cho "rời" chat 1-1 (trước đây gọi được, làm hỏng hẳn cuộc trò chuyện của người gọi)
create or replace function public.remove_group_member(conv uuid, member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  my_role text;
begin
  select role into my_role from public.conversation_members where conversation_id = conv and user_id = auth.uid();
  if my_role is null then raise exception 'Bạn không ở trong nhóm này'; end if;
  if not coalesce((select is_group from public.conversations where id = conv), false) then
    raise exception 'Không phải nhóm chat';
  end if;
  if member <> auth.uid() and my_role <> 'admin' then raise exception 'Chỉ trưởng nhóm mới xoá được thành viên'; end if;

  delete from public.conversation_members where conversation_id = conv and user_id = member;

  if not exists (select 1 from public.conversation_members where conversation_id = conv) then
    delete from public.conversations where id = conv;
  elsif not exists (select 1 from public.conversation_members where conversation_id = conv and role = 'admin') then
    update public.conversation_members set role = 'admin'
    where conversation_id = conv
      and user_id = (select user_id from public.conversation_members where conversation_id = conv order by joined_at limit 1);
  end if;
end;
$$;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;

-- Trưởng nhóm xoá tài khoản → thành viên bị xoá theo (cascade) nên nhóm mất trưởng nhóm.
-- Trigger: ai rời đi theo cách nào cũng vậy, hết trưởng nhóm → người vào sớm nhất lên thay;
-- không còn ai → xoá cuộc trò chuyện.
create or replace function public.trg_conversation_member_left()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Cả cuộc trò chuyện đang bị xoá (cascade) → không cần làm gì
  if not exists (select 1 from public.conversations where id = old.conversation_id) then
    return null;
  end if;
  if not exists (select 1 from public.conversation_members where conversation_id = old.conversation_id) then
    delete from public.conversations where id = old.conversation_id;
  elsif old.role = 'admin' and not exists (
    select 1 from public.conversation_members where conversation_id = old.conversation_id and role = 'admin'
  ) then
    update public.conversation_members set role = 'admin'
    where conversation_id = old.conversation_id
      and user_id = (
        select user_id from public.conversation_members
        where conversation_id = old.conversation_id
        order by joined_at, user_id
        limit 1
      );
  end if;
  return null;
end;
$$;

drop trigger if exists conversation_member_left on public.conversation_members;
create trigger conversation_member_left
  after delete on public.conversation_members
  for each row execute function public.trg_conversation_member_left();

-- Sửa 1 lần: nhóm đang không có trưởng nhóm → người vào sớm nhất làm trưởng nhóm; nhóm không còn ai → xoá
update public.conversation_members cm
set role = 'admin'
from (
  select distinct on (m.conversation_id) m.conversation_id, m.user_id
  from public.conversation_members m
  join public.conversations c on c.id = m.conversation_id and c.is_group
  where not exists (
    select 1 from public.conversation_members a where a.conversation_id = m.conversation_id and a.role = 'admin'
  )
  order by m.conversation_id, m.joined_at, m.user_id
) pick
where cm.conversation_id = pick.conversation_id and cm.user_id = pick.user_id;

delete from public.conversations c
where c.is_group
  and not exists (select 1 from public.conversation_members m where m.conversation_id = c.id);

-- Tắt "duyệt trước": người đang chờ vào luôn nhưng theo đúng luật của link mời
-- (nhóm còn mở, tối đa 100 người, không chặn nhau với ai trong nhóm). Trước đây thêm hết, không kiểm tra.
create or replace function public.set_group_approval(conv uuid, required boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  req record;
begin
  if not exists (
    select 1 from public.conversation_members where conversation_id = conv and user_id = auth.uid() and role = 'admin'
  ) then
    raise exception 'Chỉ trưởng nhóm mới đổi được mục này';
  end if;
  update public.conversations set join_requires_approval = required where id = conv and is_group;
  if not required then
    if exists (select 1 from public.conversations c where c.id = conv and c.is_group and c.join_mode = 'open') then
      for req in
        select r.user_id from public.group_join_requests r where r.conversation_id = conv order by r.created_at
      loop
        exit when (select count(*) from public.conversation_members cm where cm.conversation_id = conv) >= 100;
        if not exists (
          select 1 from public.conversation_members cm
          where cm.conversation_id = conv and public.is_blocked_between(req.user_id, cm.user_id)
        ) then
          insert into public.conversation_members (conversation_id, user_id) values (conv, req.user_id)
          on conflict do nothing;
        end if;
      end loop;
    end if;
    delete from public.group_join_requests where conversation_id = conv;
  end if;
end;
$$;
grant execute on function public.set_group_approval(uuid, boolean) to authenticated;

-- Duyệt người vào: kiểm tra như join_group_by_code (nhóm còn mở, chưa đủ 100 người, không chặn nhau
-- với BẤT KỲ thành viên nào). Trước đây chỉ kiểm tra chặn giữa trưởng nhóm và người xin vào.
create or replace function public.resolve_join_request(conv uuid, requester uuid, approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.conversation_members where conversation_id = conv and user_id = auth.uid() and role = 'admin'
  ) then
    raise exception 'Chỉ trưởng nhóm mới duyệt được';
  end if;
  if not exists (select 1 from public.group_join_requests where conversation_id = conv and user_id = requester) then
    return;
  end if;
  delete from public.group_join_requests where conversation_id = conv and user_id = requester;
  if approve then
    if not exists (select 1 from public.conversations c where c.id = conv and c.is_group and c.join_mode = 'open') then
      raise exception 'Nhóm đã tắt link mời';
    end if;
    if (select count(*) from public.conversation_members cm where cm.conversation_id = conv) >= 100 then
      raise exception 'Nhóm đã đủ 100 người';
    end if;
    if exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = conv and public.is_blocked_between(requester, cm.user_id)
    ) then
      raise exception 'Không thể thêm người này';
    end if;
    insert into public.conversation_members (conversation_id, user_id) values (conv, requester) on conflict do nothing;
  end if;
end;
$$;
grant execute on function public.resolve_join_request(uuid, uuid, boolean) to authenticated;

-- =========================================================
-- 4. THÔNG BÁO: index cho các khoá ngoại xoá dây chuyền, giữ tối đa 90 ngày
-- =========================================================
-- Xoá 1 ảnh / tin nhắn / nhóm, bỏ cảm xúc… trước đây phải quét cả bảng notifications (và messages)
create index if not exists notifications_post_idx on public.notifications (post_id) where post_id is not null;
create index if not exists notifications_message_idx on public.notifications (message_id) where message_id is not null;
create index if not exists notifications_conversation_idx on public.notifications (conversation_id)
  where conversation_id is not null;
create index if not exists notifications_actor_idx on public.notifications (actor_id) where actor_id is not null;
create index if not exists messages_post_idx on public.messages (post_id) where post_id is not null;

-- Bảng thông báo không bao giờ được dọn → mỗi khi có thông báo mới, xoá thông báo quá 90 ngày của người đó
-- (tra theo notifications_user_idx nên gần như không tốn gì)
create or replace function public.trg_trim_old_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.notifications
  where user_id = new.user_id and created_at < now() - interval '90 days';
  return null;
end;
$$;

drop trigger if exists trim_old_notifications on public.notifications;
create trigger trim_old_notifications
  after insert on public.notifications
  for each row execute function public.trg_trim_old_notifications();

-- Dọn 1 lần phần đã tồn đọng
delete from public.notifications where created_at < now() - interval '90 days';

-- =========================================================
-- 5. PUSH: gửi hết token (lô 100), tự gỡ token chết
-- =========================================================
-- Trước đây: 1 request duy nhất "limit 100" không thứ tự → nhiều bạn bè + nhiều máy thì có người không nhận push,
-- và token của máy đã gỡ app không bao giờ bị xoá.
-- Mỗi lô gửi đi được ghi lại (request id + thứ tự token) để lần gửi sau đọc kết quả của Expo
-- trong net._http_response và xoá token báo DeviceNotRegistered.
create table if not exists public.push_batches (
  request_id bigint primary key,
  tokens text[] not null,
  created_at timestamptz not null default now()
);
create index if not exists push_batches_created_idx on public.push_batches (created_at);
-- Bật RLS, không policy: chỉ các hàm nội bộ dùng
alter table public.push_batches enable row level security;
revoke all on public.push_batches from anon, authenticated;

create or replace function public.prune_push_tokens()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  b record;
  got boolean;
  resp text;
  tickets jsonb;
begin
  -- pg_net chỉ giữ phản hồi vài giờ: lô quá 1 ngày chưa đọc được thì bỏ
  delete from public.push_batches where created_at < now() - interval '1 day';
  if to_regclass('net._http_response') is null then
    return;
  end if;
  for b in
    select pb.request_id, pb.tokens, pb.created_at
    from public.push_batches pb
    order by pb.created_at
    limit 20
    for update skip locked
  loop
    got := null;
    resp := null;
    execute 'select true, content from net._http_response where id = $1' into got, resp using b.request_id;
    continue when got is null; -- Expo chưa trả lời
    tickets := null;
    begin
      tickets := resp::jsonb -> 'data';
    exception when others then
      tickets := null;
    end;
    -- Expo trả vé theo đúng thứ tự tin đã gửi
    if jsonb_typeof(tickets) = 'array' then
      delete from public.push_tokens pt
      using jsonb_array_elements(tickets) with ordinality as t(ticket, ord)
      where t.ticket -> 'details' ->> 'error' = 'DeviceNotRegistered'
        and pt.token = b.tokens[t.ord]
        and pt.updated_at <= b.created_at; -- máy đăng ký lại sau lần gửi đó thì giữ
    end if;
    delete from public.push_batches where request_id = b.request_id;
  end loop;
end;
$$;
revoke all on function public.prune_push_tokens() from public, anon, authenticated;

-- send_push (gửi theo lô 100 + ghi push_batches + gọi prune_push_tokens) ở 20261218000200_social_features.sql:
-- bản đó có thêm bước lọc theo tuỳ chọn thông báo, nên chỉ định nghĩa 1 lần ở đó
-- (chạy lại file này sau file 000200 không đưa send_push về bản cũ).

-- =========================================================
-- 6. KHO ẢNH: ảnh nhóm chỉ trưởng nhóm của đúng nhóm đó upload được
-- =========================================================
-- Trước đây ai cũng upload được bất cứ thứ gì vào groups/% (bucket công khai → thành chỗ chứa file miễn phí).
-- App upload ảnh nhóm vào groups/<id nhóm>/<tên file>.
create or replace function public.can_upload_group_file(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select split_part(object_name, '/', 1) = 'groups'
    and split_part(object_name, '/', 3) <> ''
    and split_part(object_name, '/', 4) = ''
    and exists (
      select 1
      from public.conversation_members cm
      join public.conversations c on c.id = cm.conversation_id
      where cm.user_id = auth.uid()
        and cm.role = 'admin'
        and c.is_group
        and cm.conversation_id::text = split_part(object_name, '/', 2)
    );
$$;
revoke all on function public.can_upload_group_file(text) from public, anon;
grant execute on function public.can_upload_group_file(text) to authenticated;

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
      or (name like 'groups/%' and public.can_upload_group_file(name)) -- ảnh nhóm chat (trưởng nhóm)
    )
  );

notify pgrst, 'reload schema';
