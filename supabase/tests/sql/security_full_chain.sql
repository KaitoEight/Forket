-- Chuỗi đủ 4 file (0000 → 0100 → 0200 → 0300)
\set ON_ERROR_STOP 1
\set QUIET 1
begin;
create schema tc;
grant usage on schema tc to authenticated, anon;
create function tc.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if c is not true then raise exception 'ASSERT FAILED: % (got %)', msg, c; end if;
  raise notice 'ok: %', msg;
end $$;
create function tc.fail(q text, pat text default null) returns text language plpgsql as $$
begin
  begin execute q; exception when others then
    if pat is not null and sqlerrm !~* pat then raise exception 'WRONG ERROR for [%]: %', q, sqlerrm; end if;
    return sqlerrm;
  end;
  raise exception 'EXPECTED FAILURE but succeeded: %', q;
end $$;
grant execute on all functions in schema tc to authenticated, anon;

\set a '00000000-0000-4000-8000-0000000000a1'
\set b '00000000-0000-4000-8000-0000000000b1'
\set c '00000000-0000-4000-8000-0000000000c1'
\set base 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public'
insert into auth.users (id, email, raw_user_meta_data) values
  (:'a', 'a@t.l', '{"username":"user_a","display_name":"A"}'),
  (:'b', 'b@t.l', '{"username":"user_b","display_name":"B"}'),
  (:'c', 'c@t.l', '{"username":"user_c","display_name":"C"}');
insert into public.friendships (requester_id, addressee_id, status) values (:'a', :'b', 'accepted');
insert into public.blocks (blocker_id, blocked_id) values (:'b', :'c');

set role authenticated; set request.jwt.claim.sub = :'a';
with ins as (
  insert into public.places (name, lat, lng, location, created_by) values ('Quán A', 10.77, 106.7, 'POINT(106.7 10.77)', :'a')
  returning id
) select id as pa from ins \gset
insert into public.posts (created_by, image_url, thumb_url, place_id)
values (:'a', :'base' || '/photos/' || :'a' || '/1.jpg', :'base' || '/photos/thumbs/' || :'a' || '/1.jpg', :'pa');
reset role;
set role authenticated; set request.jwt.claim.sub = :'b';
with ins as (
  insert into public.places (name, lat, lng, location, created_by) values ('Quán B', 10.78, 106.71, 'POINT(106.71 10.78)', :'b')
  returning id
) select id as pb from ins \gset
insert into public.posts (created_by, image_url, place_id) values (:'b', :'base' || '/photos/' || :'b' || '/1.jpg', :'pb');
reset role;

set role authenticated; set request.jwt.claim.sub = :'a';
select tc.ok((select count(*) from public.get_places_in_view(10, 106, 11, 107, 200)) = 2, 'get_places_in_view chạy sau khi ẩn created_by');
select tc.ok((select created_by from public.get_places_in_view(10, 106, 11, 107, 200) where id = :'pa') = :'a', 'created_by của quán mình ghim');
select tc.ok((select created_by from public.get_places_in_view(10, 106, 11, 107, 200) where id = :'pb') is null, 'created_by quán người khác = null');
select tc.ok((select count(*) from public.get_places_by_ids(array[:'pa', :'pb']::uuid[])) = 2, 'get_places_by_ids chạy');
select tc.ok((select count(*) from public.search_places('quan', 10.77, 106.7, 20)) >= 1, 'search_places chạy');
select tc.fail(format('select public.are_friends(%L, %L)', :'b', :'c'), 'permission denied');
select tc.ok(public.is_blocked_between(:'b', :'c') = false, 'is_blocked_between không lộ quan hệ người khác');
select tc.ok((select count(*) = 1 and bool_and(friend_code is not null and discoverable = 'everyone' and premium_until is null) from public.get_my_profile()), 'get_my_profile trả 3 cột riêng của mình');
-- chuỗi đủ 4 file (đã chạy 0300): cột riêng tư khoá hẳn
select tc.fail('select friend_code from public.profiles', 'permission denied');
select tc.fail(format('select friend_code from public.profiles where id = %L', :'a'), 'permission denied');
select tc.fail('select id from public.profiles where discoverable = ''qr_only''', 'permission denied');
select tc.fail(format('select premium_until from public.profiles where id = %L', :'a'), 'permission denied');
select tc.fail('select * from public.profiles', 'permission denied');
select tc.ok((select count(*) = 3 from (select id, username, display_name, avatar_url, bio, share_activity, created_at from public.profiles) x), 'cột công khai vẫn đọc được');
select tc.fail('select created_by from public.places', 'permission denied');
select tc.ok((select count(*) from public.posts) = 2, 'bảng tin: thấy ảnh của mình + bạn');
reset role;
set role authenticated; set request.jwt.claim.sub = :'c';
select tc.ok((select count(*) from public.posts) = 0, 'người lạ không thấy ảnh');
select tc.ok(public.is_blocked_with(:'b'), 'is_blocked_with');
reset role;
select tc.ok((select array_agg(column_name::text order by column_name) from information_schema.column_privileges
  where table_schema = 'public' and table_name = 'profiles' and grantee = 'authenticated' and privilege_type = 'SELECT')
  = array['avatar_url', 'bio', 'created_at', 'display_name', 'id', 'share_activity', 'username'], 'authenticated chỉ đọc đúng 7 cột hồ sơ');
select tc.ok(not exists (select 1 from information_schema.column_privileges
  where table_schema = 'public' and table_name = 'profiles' and grantee = 'anon' and privilege_type = 'SELECT'), 'anon không đọc cột hồ sơ nào');
select tc.ok(not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'places'), 'places không còn phát realtime');
select tc.ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'posts'), 'posts vẫn phát realtime');
select tc.ok(not exists (select 1 from public.posts where lat is not null or lng is not null), 'không còn ảnh nào lưu toạ độ máy');
\echo 'CHAIN TESTS PASSED'
rollback;
