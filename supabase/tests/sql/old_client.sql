-- Old client (git HEAD, v1.2.0) queries against a DB with phase 1 only (0000, 0100, 0200 applied; 0300 NOT applied).
-- Each statement mirrors the SQL PostgREST runs for the HEAD code path, as role authenticated.
-- Chạy bằng supabase/tests/run.sh
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;
begin;
create schema oc;
grant usage on schema oc to authenticated, anon;
create function oc.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if c is not true then raise exception 'ASSERT FAILED: % (got %)', msg, c; end if;
  raise notice 'ok: %', msg;
end $$;
grant execute on all functions in schema oc to authenticated, anon;

\set a '00000000-0000-4000-8000-0000000000a1'
\set b '00000000-0000-4000-8000-0000000000b1'
\set base 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public'
insert into auth.users (id, email, raw_user_meta_data) values
  (:'a', 'a@t.l', '{"username":"user_a","display_name":"A"}'),
  (:'b', 'b@t.l', '{"username":"user_b","display_name":"B"}');
insert into public.friendships (requester_id, addressee_id, status) values (:'a', :'b', 'accepted');
update public.profiles set premium_until = now() + interval '30 days', discoverable = 'qr_only' where id = :'a';

set role authenticated; set request.jwt.claim.sub = :'a';

-- HEAD src/lib/auth.tsx:50 fetchMyProfile MY_FIELDS
select oc.ok((select count(*) = 1 and bool_and(friend_code is not null and discoverable = 'qr_only')
  from (select id, username, display_name, avatar_url, bio, share_activity, discoverable, friend_code
        from public.profiles where id = :'a') x), 'HEAD auth.tsx:50 MY_FIELDS (discoverable, friend_code) của chính mình');
-- HEAD src/lib/auth.tsx:62 + src/app/premium.tsx:33
select oc.ok((select premium_until > now() from public.profiles where id = :'a'), 'HEAD auth.tsx:62 / premium.tsx:33 premium_until');
-- HEAD src/app/user/[id].tsx:46
select oc.ok((select count(*) = 1 from (select id, username, display_name, avatar_url, bio, share_activity from public.profiles where id = :'b') x), 'HEAD user/[id].tsx fetchUser');
-- HEAD src/services/friendService.ts PROFILE_FIELDS + embedded profiles!fk(...)
select oc.ok((select count(*) = 2 from (select id, username, display_name, avatar_url from public.profiles where id in (:'a', :'b')) x), 'HEAD friendService PROFILE_FIELDS');
select oc.ok((select count(*) = 1 from (
    select f.id, f.status, r.id, r.username, r.display_name, r.avatar_url, d.id, d.username, d.display_name, d.avatar_url
    from public.friendships f
    join public.profiles r on r.id = f.requester_id
    join public.profiles d on d.id = f.addressee_id) x), 'HEAD friendService friendships + requester/addressee:profiles(...)');
-- HEAD src/services/profileService.ts deleteMyFiles
select oc.ok((select count(*) = 1 from (select avatar_url from public.profiles where id = :'a') x), 'HEAD profileService select avatar_url');
-- HEAD src/services/profileService.ts:143 updateMyProfile (return=minimal → RETURNING 1)
with u as (
  update public.profiles set display_name = 'A mới', bio = 'xin chào', share_activity = false, discoverable = 'everyone'
  where id = :'a' returning 1
) select oc.ok((select count(*) = 1 from u), 'HEAD updateMyProfile (display_name, bio, share_activity, discoverable)');
with u as (
  update public.profiles set avatar_url = :'base' || '/photos/avatars/' || :'a' || '/1.jpg' where id = :'a' returning 1
) select oc.ok((select count(*) = 1 from u), 'HEAD uploadAvatar → updateMyProfile({avatar_url})');
with u as (update public.profiles set avatar_url = null where id = :'a' returning 1)
select oc.ok((select count(*) = 1 from u), 'HEAD removeAvatar');
select oc.ok((select display_name = 'A mới' and discoverable = 'everyone' and not share_activity from public.profiles where id = :'a'), 'HEAD settings đọc lại giá trị vừa lưu');

-- HEAD src/services/placeService.ts:171 contributeNewPlace: insert(row).select('id, name, address')
with ins as (
  insert into public.places (name, address, lat, lng, location, created_by, tags)
  values ('Quán Cũ', 'Q1', 10.77, 106.7, 'POINT(106.7 10.77)', :'a', array['pho'])
  returning id, name, address
) select id as pa from ins \gset
select oc.ok(:'pa' is not null, 'HEAD contributeNewPlace insert … returning id, name, address');
-- HEAD placeService.ts:198 fallback select
select oc.ok((select count(*) >= 1 from (select id, name, address, lat, lng from public.places
  where lat >= 10 and lat <= 11 and lng >= 106 and lng <= 107 limit 200) x), 'HEAD placeService places select (id, name, address, lat, lng)');
insert into public.posts (created_by, image_url, place_id, lat, lng)
values (:'a', :'base' || '/photos/' || :'a' || '/p.jpg', :'pa', 10.77, 106.7);
select oc.ok((select count(*) = 1 from public.get_places_in_view(10, 106, 11, 107, 200)), 'HEAD get_places_in_view');
select oc.ok((select count(*) = 1 from public.get_places_by_ids(array[:'pa']::uuid[])), 'HEAD get_places_by_ids');
select oc.ok((select count(*) = 1 from public.search_places('quan cu', 10.77, 106.7, 20)), 'HEAD search_places');
select oc.ok((select count(*) >= 1 from public.get_nearby_places(10.77, 106.7, 100)), 'HEAD get_nearby_places');
select oc.ok((select is_owner from public.get_place_permissions(:'pa')), 'HEAD get_place_permissions');
select oc.ok((select lat is null and lng is null from public.posts where place_id = :'pa'), 'HEAD createPost gửi lat/lng: vẫn lưu được (thành null)');
reset role;

-- HEAD placeService subscribeToPlaceChanges / subscribeToPlaceEdits: places còn trong supabase_realtime
select oc.ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'places'), 'places còn phát realtime (bản đồ app cũ)');
-- Realtime chỉ gửi cột role được đọc: created_by không có trong payload
select oc.ok(not has_column_privilege('authenticated', 'public.places', 'created_by', 'select')
  and has_column_privilege('authenticated', 'public.places', 'name', 'select'), 'places.created_by vẫn ẩn ở bước 1');
-- HEAD notifications.tsx describeNotification: không có dòng thông báo loại lạ
select oc.ok(pg_get_constraintdef((select oid from pg_constraint where conname = 'notifications_type_check')) !~ 'nudge', 'notifications_type_check không có nudge');

\echo 'OLD CLIENT (PHASE 1) CHECKS PASSED'
rollback;
