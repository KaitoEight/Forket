-- Functional tests for 20261218000100_data_perf_fixes.sql (chạy trên DB đủ mọi migration)
-- The vote-repoint check relies on the "change own vote" policy, which now lives only in 20261218000200.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

create or replace function public.t_assert(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', msg; end if;
  raise notice 'ok: %', msg;
end $$;
grant execute on function public.t_assert(boolean, text) to authenticated;

-- ---------- users ----------
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@x', '{"username":"usera","display_name":"A"}'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'b@x', '{"username":"userb","display_name":"B"}'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'c@x', '{"username":"userc","display_name":"C"}'),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'd@x', '{"username":"userd","display_name":"D"}'),
  ('aaaaaaaa-0000-0000-0000-000000000005', 'x@x', '{"username":"userx","display_name":"X"}'),
  ('aaaaaaaa-0000-0000-0000-000000000006', 'y@x', '{"username":"usery","display_name":"Y"}');
update public.profiles set share_activity = false where id = 'aaaaaaaa-0000-0000-0000-000000000003';
insert into public.friendships (requester_id, addressee_id, status) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'accepted'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'accepted'),
  ('aaaaaaaa-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000001', 'pending');
-- X blocked B
insert into public.blocks (blocker_id, blocked_id) values ('aaaaaaaa-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000002');

-- ---------- places / posts / reviews ----------
insert into public.places (id, name, lat, lng, created_by) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'Phở Gà Của A', 10.7700, 106.7000, 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'Phở Người Lạ', 10.7701, 106.7001, 'aaaaaaaa-0000-0000-0000-000000000004'),
  ('bbbbbbbb-0000-0000-0000-000000000003', 'Phở Bò Của B', 10.7800, 106.7100, 'aaaaaaaa-0000-0000-0000-000000000002'),
  ('bbbbbbbb-0000-0000-0000-000000000004', 'Bún Của C', 10.7702, 106.7002, 'aaaaaaaa-0000-0000-0000-000000000003'),
  ('bbbbbbbb-0000-0000-0000-000000000005', 'Cơm B Đánh Giá', 10.7703, 106.7003, null),
  -- cùng vĩ độ nhưng xa 1 độ kinh (~110 km)
  ('bbbbbbbb-0000-0000-0000-000000000006', 'Quán Xa', 10.7700, 107.7000, null);
insert into public.posts (id, image_url, place_id, created_by, created_at) values
  ('cccccccc-0000-0000-0000-000000000001', 'https://x/a1.jpg', 'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', now() - interval '5 min'),
  ('cccccccc-0000-0000-0000-000000000002', 'https://x/d1.jpg', 'bbbbbbbb-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000004', now() - interval '4 min'),
  ('cccccccc-0000-0000-0000-000000000003', 'https://x/b1.jpg', 'bbbbbbbb-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000002', now() - interval '3 min'),
  ('cccccccc-0000-0000-0000-000000000004', 'https://x/b2.jpg', 'bbbbbbbb-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000002', now() - interval '2 min'),
  ('cccccccc-0000-0000-0000-000000000005', 'https://x/c1.jpg', 'bbbbbbbb-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000003', now() - interval '1 min');
insert into public.reviews (place_id, user_id, rating) values
  ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 5),
  ('bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000004', 1),
  ('bbbbbbbb-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000002', 4),
  ('bbbbbbbb-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000003', 2);

-- places.created_by bị ẩn bởi chính 20261218000100 (ngay sau 3 hàm security definer), không còn mô phỏng ở đây
select public.t_assert(not has_column_privilege('authenticated', 'public.places', 'created_by', 'select'), '0100 hides places.created_by');
select public.t_assert(has_column_privilege('authenticated', 'public.places', 'search_key', 'select'), '0100 keeps other place columns readable');
select public.t_assert(not has_table_privilege('authenticated', 'public.places', 'select'), 'no table-level select on places');
select public.t_assert((select bool_and(prosecdef) from pg_proc where proname in ('get_places_in_view', 'get_places_by_ids', 'search_places') and pronamespace = 'public'::regnamespace), 'place RPCs are security definer');

-- ================= As A =================
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin
  begin
    perform created_by from public.places limit 1;
    raise exception 'FAIL: created_by readable';
  exception when insufficient_privilege then raise notice 'ok: created_by not readable by app';
  end;
end $$;

select public.t_assert(public.is_friend('aaaaaaaa-0000-0000-0000-000000000002'), 'is_friend(B) true');
select public.t_assert(public.is_friend('aaaaaaaa-0000-0000-0000-000000000003'), 'is_friend(C) true (accepted, other direction)');
select public.t_assert(not public.is_friend('aaaaaaaa-0000-0000-0000-000000000004'), 'is_friend(D) false (pending)');
select public.t_assert(not public.is_friend('aaaaaaaa-0000-0000-0000-000000000001'), 'is_friend(self) false');
select public.t_assert(not public.is_friend(null), 'is_friend(null) false');
select public.t_assert(
  (select public.visible_friend_ids()) = array['aaaaaaaa-0000-0000-0000-000000000002']::uuid[],
  'visible_friend_ids = [B] (C not sharing)');

-- Feed: exactly what fetchPosts does
select public.t_assert(
  (select array_agg(id order by created_at desc) from (select id, created_at from public.posts order by created_at desc limit 50) s)
  = array['cccccccc-0000-0000-0000-000000000004', 'cccccccc-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000001']::uuid[],
  'feed shows own + sharing friend posts only');
select public.t_assert(
  (select count(*) from public.reviews) = 2, 'reviews visible: own + B (not D, not C)');
-- fetchPostById for a hidden post
select public.t_assert(
  not exists (select 1 from public.posts where id = 'cccccccc-0000-0000-0000-000000000002'), 'stranger post hidden by id');

-- Create post with returning (client createPost)
insert into public.posts (image_url, place_id, created_by) values ('https://proj.supabase.co/storage/v1/object/public/photos/aaaaaaaa-0000-0000-0000-000000000001/a2.jpg', 'bbbbbbbb-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001') returning id;

-- Map
select public.t_assert(
  (select array_agg(id order by id) from public.get_places_in_view(10.7, 106.6, 10.9, 106.8, 200))
  = array['bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000005']::uuid[],
  'get_places_in_view: only places with visible posts/reviews');
select public.t_assert(
  (select created_by from public.get_places_in_view(10.7, 106.6, 10.9, 106.8, 200) where id = 'bbbbbbbb-0000-0000-0000-000000000001') = 'aaaaaaaa-0000-0000-0000-000000000001',
  'created_by returned for my place');
select public.t_assert(
  (select created_by is null from public.get_places_in_view(10.7, 106.6, 10.9, 106.8, 200) where id = 'bbbbbbbb-0000-0000-0000-000000000003'),
  'created_by hidden for friend place');
select public.t_assert(
  (select post_count = 2 and review_count = 1 and avg_rating = 5 and cover_url = 'https://proj.supabase.co/storage/v1/object/public/photos/aaaaaaaa-0000-0000-0000-000000000001/a2.jpg'
   from public.get_places_in_view(10.7, 106.6, 10.9, 106.8, 200) where id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  'P1 aggregates: 2 own posts, own review only, newest cover');
select public.t_assert(
  (select post_count = 2 and cover_url = 'https://x/b2.jpg' from public.get_places_in_view(10.7, 106.6, 10.9, 106.8, 200)
   where id = 'bbbbbbbb-0000-0000-0000-000000000003'), 'P3 aggregates (friend posts)');
select public.t_assert(
  (select id from public.get_places_in_view(10.7, 106.6, 10.9, 106.8, 200) limit 1) = 'bbbbbbbb-0000-0000-0000-000000000001'
  or (select id from public.get_places_in_view(10.7, 106.6, 10.9, 106.8, 200) limit 1) = 'bbbbbbbb-0000-0000-0000-000000000003',
  'ordered by post_count desc');
select public.t_assert(
  (select count(*) from public.get_places_in_view(10.7, 106.6, 10.9, 106.8, 1)) = 1, 'max_results respected');

select public.t_assert(
  (select array_agg(id) from public.get_places_by_ids(array['bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002']::uuid[]))
  = array['bbbbbbbb-0000-0000-0000-000000000001']::uuid[],
  'get_places_by_ids returns only places in my circle');
select public.t_assert(
  not exists (select 1 from public.get_places_by_ids(array['bbbbbbbb-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000004']::uuid[])),
  'get_places_by_ids: stranger place / hidden friend place not returned even by id');
select public.t_assert(
  (select created_by = 'aaaaaaaa-0000-0000-0000-000000000001' from public.get_places_by_ids(array['bbbbbbbb-0000-0000-0000-000000000001']::uuid[])),
  'get_places_by_ids: created_by for mine');

-- Search
select public.t_assert(
  (select array_agg(id) from public.search_places('pho', 10.7700, 106.7000, 20))
  = array['bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000003']::uuid[],
  'search_places: visible only, nearest first');
select public.t_assert(
  (select count(*) from public.search_places('pho', null, null, 20)) = 2, 'search_places without location');
select public.t_assert(
  (select count(*) from public.search_places('', null, null, 20)) = 0, 'search_places empty query');

-- Nearby
select public.t_assert(
  (select array_agg(id order by distance_meters) from public.get_nearby_places(10.7700, 106.7000, 100))
  = array['bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000005']::uuid[],
  'get_nearby_places within 100 m: own place + place a friend reviewed (no stranger / hidden friend places)');
select public.t_assert(
  not exists (select 1 from public.get_nearby_places(10.7700, 107.7, 100) where id <> 'bbbbbbbb-0000-0000-0000-000000000006'),
  'get_nearby_places: far longitude excluded');
select public.t_assert(
  (select count(*) from public.get_nearby_places(10.7700, 106.7000, 1e9)) <= 30, 'radius capped');
reset role;

-- ---------- search_places with > 300 stranger matches ----------
insert into public.places (name, lat, lng, created_by)
select 'Phở Lạ ' || g, 10.70 + g * 0.0001, 106.60, 'aaaaaaaa-0000-0000-0000-000000000004' from generate_series(1, 400) g;
insert into public.posts (image_url, place_id, created_by)
select 'https://x/d.jpg', p.id, 'aaaaaaaa-0000-0000-0000-000000000004' from public.places p where p.name like 'Phở Lạ %';
-- B check-in ở quán phở gần A, tạo sau cùng
insert into public.places (id, name, lat, lng) values ('bbbbbbbb-0000-0000-0000-000000000007', 'Phở Gần Nhà', 10.7700, 106.7004);
insert into public.posts (image_url, place_id, created_by) values ('https://x/b3.jpg', 'bbbbbbbb-0000-0000-0000-000000000007', 'aaaaaaaa-0000-0000-0000-000000000002');
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.t_assert(
  exists (select 1 from public.search_places('pho', 10.7700, 106.7000, 20) where id = 'bbbbbbbb-0000-0000-0000-000000000007'),
  'search_places finds nearby friend place among 400 stranger matches');
reset role;

-- ---------- Chat: votes, 1-1, groups ----------
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.get_or_create_direct('aaaaaaaa-0000-0000-0000-000000000002') as dm \gset
select set_config('t.dm', :'dm', false);
do $$ begin
  begin
    perform public.remove_group_member(current_setting('t.dm')::uuid, 'aaaaaaaa-0000-0000-0000-000000000001');
    raise exception 'FAIL: left a 1-1 chat';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok: remove_group_member refused on 1-1 (%)', sqlerrm;
  end;
end $$;
select public.t_assert(
  (select count(*) from public.conversation_members where conversation_id = current_setting('t.dm')::uuid) = 2,
  'DM still has both members');

-- Group G: A admin, B, then C
select public.create_group('Nhóm G', array['aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000003']::uuid[]) as g \gset
reset role;
select set_config('t.g', :'g', false);
update public.conversation_members set joined_at = now() + interval '1 min' where conversation_id = :'g' and user_id = 'aaaaaaaa-0000-0000-0000-000000000003';
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

-- Invite vote cannot be moved to another message
insert into public.messages (conversation_id, sender_id, kind, body, invite_at) values
  (current_setting('t.g')::uuid, 'aaaaaaaa-0000-0000-0000-000000000001', 'invite', 'Đi ăn', now() + interval '1 day');
insert into public.messages (conversation_id, sender_id, kind, body) values
  (current_setting('t.g')::uuid, 'aaaaaaaa-0000-0000-0000-000000000001', 'text', 'hello');
-- client castVote = upsert
insert into public.invite_votes (message_id, user_id, choice, updated_at)
select id, 'aaaaaaaa-0000-0000-0000-000000000001', 'go', now() from public.messages where kind = 'invite' and conversation_id = current_setting('t.g')::uuid
on conflict (message_id, user_id) do update set choice = excluded.choice, updated_at = excluded.updated_at;
insert into public.invite_votes (message_id, user_id, choice, updated_at)
select id, 'aaaaaaaa-0000-0000-0000-000000000001', 'no', now() from public.messages where kind = 'invite' and conversation_id = current_setting('t.g')::uuid
on conflict (message_id, user_id) do update set choice = excluded.choice, updated_at = excluded.updated_at;
select public.t_assert((select choice from public.invite_votes) = 'no', 'vote upsert still works');
do $$ begin
  begin
    update public.invite_votes set message_id = (select id from public.messages where kind = 'text' and conversation_id = current_setting('t.g')::uuid);
    raise exception 'FAIL: vote moved to a text message';
  exception when insufficient_privilege then raise notice 'ok: vote repoint blocked (%)', sqlerrm;
  end;
end $$;
-- fetchUpcomingInvites query
select public.t_assert(
  (select count(*) from public.messages where kind = 'invite' and invite_at >= now() - interval '1 hour') = 1,
  'upcoming invites query works');

-- Storage: group avatar upload
insert into storage.objects (bucket_id, name, owner_id) values ('photos', 'groups/' || current_setting('t.g') || '/1.jpg', 'aaaaaaaa-0000-0000-0000-000000000001');
select public.t_assert(true, 'admin uploads group avatar');
insert into storage.objects (bucket_id, name, owner_id) values ('photos', 'aaaaaaaa-0000-0000-0000-000000000001/p.jpg', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into storage.objects (bucket_id, name, owner_id) values ('photos', 'chat/aaaaaaaa-0000-0000-0000-000000000001/p.jpg', 'aaaaaaaa-0000-0000-0000-000000000001');
select public.t_assert(true, 'own folders still upload');
do $$
declare n text;
begin
  foreach n in array array[
    'groups/' || gen_random_uuid() || '/x.jpg',
    'groups/not-a-uuid/x.jpg',
    'groups/' || current_setting('t.g') || '/a/b.jpg',
    'groups/' || current_setting('t.g') || '/',
    'groups/free-hosting.mp4'
  ] loop
    begin
      insert into storage.objects (bucket_id, name) values ('photos', n);
      raise exception 'FAIL: upload allowed for %', n;
    exception when insufficient_privilege then raise notice 'ok: upload blocked for %', n;
    end;
  end loop;
end $$;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000002';
do $$ begin
  begin
    insert into storage.objects (bucket_id, name) values ('photos', 'groups/' || current_setting('t.g') || '/2.jpg');
    raise exception 'FAIL: non-admin uploaded group avatar';
  exception when insufficient_privilege then raise notice 'ok: non-admin group upload blocked';
  end;
end $$;
reset role;

-- Admin deletes account → earliest joined member becomes admin
delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.t_assert(
  (select user_id from public.conversation_members where conversation_id = :'g' and role = 'admin') = 'aaaaaaaa-0000-0000-0000-000000000002',
  'B promoted after admin account deleted');
-- DM with deleted A still exists with B
select public.t_assert(exists (select 1 from public.conversations where id = :'dm'), 'DM kept while one member remains');
delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000002';
select public.t_assert(not exists (select 1 from public.conversations where id = :'dm'), 'empty DM deleted');
select public.t_assert(
  (select user_id from public.conversation_members where conversation_id = :'g' and role = 'admin') = 'aaaaaaaa-0000-0000-0000-000000000003',
  'C promoted');
delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000003';
select public.t_assert(not exists (select 1 from public.conversations where id = :'g'), 'empty group deleted');
