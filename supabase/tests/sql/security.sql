\set ON_ERROR_STOP 1
\set QUIET 1
-- Chạy trên DB đã có 0000–0200 (bước 1): -v p2=0 (mặc định); trên DB đã có cả 0300 (bước 2): -v p2=1
\if :{?p2}
\else
\set p2 0
\endif
\echo 'phase 2 applied:' :p2
begin;

-- ---------- helpers ----------
create schema t;
grant usage on schema t to authenticated, anon;
create function t.fail(q text, pat text default null) returns text language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    if pat is not null and sqlerrm !~* pat then
      raise exception 'WRONG ERROR for [%]: %', q, sqlerrm;
    end if;
    return sqlerrm;
  end;
  raise exception 'EXPECTED FAILURE but succeeded: %', q;
end $$;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if c is not true then raise exception 'ASSERT FAILED: % (got %)', msg, c; end if;
  raise notice 'ok: %', msg;
end $$;
grant execute on all functions in schema t to authenticated, anon;
create table t.push_log (targets uuid[], body text);
grant all on t.push_log to authenticated, anon;

\set a '00000000-0000-4000-8000-0000000000a1'
\set b '00000000-0000-4000-8000-0000000000b1'
\set c '00000000-0000-4000-8000-0000000000c1'
\set d '00000000-0000-4000-8000-0000000000d1'
\set e '00000000-0000-4000-8000-0000000000e1'
\set h '00000000-0000-4000-8000-0000000000f1'
\set g '00000000-0000-4000-8000-0000000000f2'
\set base 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'a', 'a@t.l', '{"username":"user_a","display_name":"A"}'),
  (:'b', 'b@t.l', '{"username":"user_b","display_name":"B"}'),
  (:'c', 'c@t.l', '{"username":"user_c","display_name":"C"}'),
  (:'d', 'd@t.l', '{"username":"user_d","display_name":"D"}'),
  (:'e', 'e@t.l', '{"username":"user_e","display_name":"E"}'),
  (:'h', 'h@t.l', '{"username":"user_h","display_name":"H"}'),
  (:'g', 'g@t.l', '{"username":"user_g","display_name":"G"}');

-- a-b bạn bè, a-e bạn bè, b-h bạn bè; b chặn c; d chỉ qua QR; e Premium
insert into public.friendships (requester_id, addressee_id, status) values
  (:'a', :'b', 'accepted'), (:'a', :'e', 'accepted'), (:'b', :'h', 'accepted');
insert into public.blocks (blocker_id, blocked_id) values (:'b', :'c');
update public.profiles set discoverable = 'qr_only' where id = :'d';
update public.profiles set premium_until = now() + interval '30 days' where id = :'e';
select friend_code as dcode from public.profiles where id = :'d' \gset

-- push giả: ghi lại thay vì gọi mạng
create or replace function public.send_push(targets uuid[], title text, body text, payload jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into t.push_log (targets, body) values (targets, body);
$$;

select t.ok(not public.is_client_request(), 'SQL Editor không phải yêu cầu từ app');

-- =========================================================
\echo '== C2 / #1: hồ sơ =='
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok(public.is_client_request(), 'authenticated là yêu cầu từ app');
select t.ok((select count(*) from (select id, username, display_name, avatar_url, bio, share_activity, created_at from public.profiles) x) = 7, 'đọc cột công khai của mọi hồ sơ');
\if :p2
select t.fail(format('select friend_code from public.profiles where id = %L', :'d'), 'permission denied');
select t.fail('select id from public.profiles where discoverable = ''qr_only''', 'permission denied');
select t.fail(format('select premium_until from public.profiles where id = %L', :'a'), 'permission denied');
select t.fail(format('select discoverable from public.profiles where id = %L', :'a'), 'permission denied');
-- bước 2 cố ý làm hỏng truy vấn hồ sơ của app cũ (chỉ chạy khi app mới đã tới mọi người)
select t.fail(format('select id, username, display_name, avatar_url, bio, share_activity, discoverable, friend_code from public.profiles where id = %L', :'a'), 'permission denied');
\else
-- bước 1: app cũ (HEAD auth.tsx / premium.tsx) vẫn đọc 3 cột riêng của chính mình
select t.ok((select count(*) = 1 and bool_and(friend_code is not null and discoverable = 'everyone') from (select id, username, display_name, avatar_url, bio, share_activity, discoverable, friend_code from public.profiles where id = :'a') x), 'bước 1: HEAD fetchMyProfile (MY_FIELDS) chạy');
select t.ok((select premium_until is null from public.profiles where id = :'a'), 'bước 1: HEAD đọc premium_until chạy');
\endif
select t.fail('select * from public.profiles', 'permission denied');
select t.fail(format('select notify_prefs from public.profiles where id = %L', :'a'), 'permission denied');
select t.ok((select count(*) = 1 and bool_and(id = :'a' and friend_code is not null and discoverable = 'everyone') from public.get_my_profile()), 'get_my_profile trả 1 dòng của chính mình');
-- updateMyProfile của app
update public.profiles set display_name = 'A mới', bio = 'xin chào', share_activity = true, discoverable = 'everyone' where id = :'a';
select t.ok((select display_name = 'A mới' and bio = 'xin chào' from public.get_my_profile()), 'tự sửa tên / bio / riêng tư được');
update public.profiles set display_name = 'hack' where id = :'b';
select t.fail(format('update public.profiles set username = %L where id = %L', 'hacker', :'a'), 'permission denied');
select t.fail(format('update public.profiles set friend_code = %L where id = %L', 'AAAAAAAA', :'a'), 'permission denied');
select t.fail(format('update public.profiles set premium_until = now() + interval ''1 year'' where id = %L', :'a'), 'permission denied');
-- truy vấn kiểu PostgREST: lọc ilike + nhúng author:profiles
select t.ok((select count(*) from public.profiles where username ilike 'user%' or display_name ilike '%B%') >= 1, 'tìm theo username / tên');
reset role;
select t.ok((select display_name from public.profiles where id = :'b') = 'B', 'không sửa được hồ sơ người khác');
set role anon; set request.jwt.claim.sub = '';
select t.fail('select id from public.profiles', 'permission denied');
reset role;

-- =========================================================
\echo '== #0: lời mời kết bạn =='
set role authenticated; set request.jwt.claim.sub = :'c';
insert into public.friendships (requester_id, addressee_id, status) values (:'c', :'a', 'pending');
reset role;
select id as req_ca from public.friendships where requester_id = :'c' and addressee_id = :'a' \gset
set role authenticated; set request.jwt.claim.sub = :'a';
select t.fail(format('update public.friendships set requester_id = %L, status = ''accepted'' where id = %L', :'g', :'req_ca'), 'permission denied');
select t.fail(format('update public.friendships set addressee_id = %L where id = %L', :'a', :'req_ca'), 'permission denied');
-- acceptFriendRequest của app
update public.friendships set status = 'accepted' where id = :'req_ca';
select t.ok((select status from public.friendships where id = :'req_ca') = 'accepted', 'chấp nhận lời mời bình thường');
reset role;
-- người đã chặn không chấp nhận được (dù lời mời có sẵn)
insert into public.friendships (requester_id, addressee_id, status) values (:'c', :'b', 'pending');
set role authenticated; set request.jwt.claim.sub = :'b';
select t.fail(format('update public.friendships set status = ''accepted'' where requester_id = %L and addressee_id = %L', :'c', :'b'), 'Không thể kết bạn');
reset role;
select t.fail(format('update public.friendships set requester_id = %L where requester_id = %L and addressee_id = %L', :'g', :'c', :'b'), 'Không đổi được');
delete from public.friendships where requester_id = :'c' and addressee_id = :'b';

-- =========================================================
\echo '== #1: người chỉ qua QR =='
set role authenticated; set request.jwt.claim.sub = :'c';
select t.fail(format('insert into public.friendships (requester_id, addressee_id, status) values (%L, %L, ''pending'')', :'c', :'d'), 'qua mã QR');
select t.ok((select count(*) from public.search_users('user_d')) = 0, 'search_users không thấy người chỉ qua QR');
select t.ok((select id from public.find_user_by_code(lower(:'dcode'))) = :'d', 'find_user_by_code tìm được');
insert into public.friendships (requester_id, addressee_id, status) values (:'c', :'d', 'pending');
select t.ok(exists (select 1 from public.friendships where requester_id = :'c' and addressee_id = :'d'), 'có mã → gửi lời mời được');
select t.fail('select * from public.friend_code_lookups', 'permission denied');
reset role;
delete from public.friendships where requester_id = :'c' and addressee_id = :'d';
set role authenticated; set request.jwt.claim.sub = :'d';
select public.reset_friend_code() is not null as reset;
reset role;
set role authenticated; set request.jwt.claim.sub = :'c';
select t.fail(format('insert into public.friendships (requester_id, addressee_id, status) values (%L, %L, ''pending'')', :'c', :'d'), 'qua mã QR');
select t.ok((select count(*) from public.find_user_by_code(:'dcode')) = 0, 'mã cũ hết hiệu lực');
-- người "Mọi người": gửi thẳng được
insert into public.friendships (requester_id, addressee_id, status) values (:'c', :'g', 'pending');
reset role;

-- =========================================================
\echo '== #11 / C3: hàm nhận id bất kỳ =='
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok(public.is_blocked_between(:'b', :'c') = false, 'người ngoài không dò được b chặn c');
select t.ok(public.is_blocked_with(:'b') = false, 'a - b không chặn nhau');
select t.fail(format('select public.are_friends(%L, %L)', :'a', :'b'), 'permission denied');
select t.ok(public.friend_count(:'a') >= 2, 'friend_count của chính mình');
select t.ok(public.friend_count(:'b') is null, 'friend_count người khác: không trả lời');
select t.ok(public.is_premium(:'e') = false, 'is_premium người khác: không lộ');
select t.ok(public.friend_limit(:'e') is null, 'friend_limit người khác: không lộ');
reset role;
set role authenticated; set request.jwt.claim.sub = :'c';
select t.ok(public.is_blocked_between(:'b', :'c') = true, 'c là một bên: biết bị chặn');
select t.ok(public.is_blocked_with(:'b') = true, 'is_blocked_with');
select t.fail(format('select public.are_friends(%L, %L)', :'a', :'b'), 'permission denied');
reset role;
set role authenticated; set request.jwt.claim.sub = :'e';
select t.ok(public.is_premium(:'e') = true, 'is_premium của chính mình');
select t.ok(public.friend_limit(:'e') = 100, 'friend_limit của chính mình');
-- policy upload video gọi is_premium(auth.uid())
insert into storage.objects (bucket_id, name, owner_id) values ('videos', :'e' || '/v.mp4', :'e');
reset role;
set role authenticated; set request.jwt.claim.sub = :'a';
select t.fail(format('insert into storage.objects (bucket_id, name, owner_id) values (''videos'', %L, %L)', :'a' || '/v.mp4', :'a'), 'row-level security');
reset role;
set role anon; set request.jwt.claim.sub = '';
select t.fail(format('select public.is_blocked_between(%L, %L)', :'b', :'c'), 'permission denied');
select t.fail(format('select public.are_friends(%L, %L)', :'a', :'b'), 'permission denied');
reset role;
select t.ok(public.is_blocked_between(:'b', :'c') and public.are_friends(:'a', :'b') and public.friend_count(:'a') >= 2 and public.is_premium(:'e'), 'SQL Editor vẫn trả lời đầy đủ');

-- RLS đánh giá vẫn lọc chặn nhau
insert into public.places (id, name, lat, lng, created_by) values ('11111111-1111-4111-8111-111111111111', 'Quán R', 10.7, 106.7, :'b');
insert into public.reviews (place_id, user_id, rating) values ('11111111-1111-4111-8111-111111111111', :'b', 5);
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select count(*) from public.reviews where user_id = :'b') = 1, 'bạn bè thấy đánh giá');
reset role;
insert into public.blocks (blocker_id, blocked_id) values (:'a', :'b');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select count(*) from public.reviews where user_id = :'b') = 0, 'chặn nhau → ẩn đánh giá');
reset role;
delete from public.blocks where blocker_id = :'a' and blocked_id = :'b';

-- Nhóm "bạn chung": add_group_members dùng are_friends(thành viên, người mới) trong hàm security definer
set role authenticated; set request.jwt.claim.sub = :'a';
select public.create_group('Nhóm', array[:'b']::uuid[]) as conv \gset
select public.set_group_privacy(:'conv', 'mutual');
select t.ok(public.add_group_members(:'conv', array[:'h']::uuid[]) = 1, 'thêm bạn của thành viên khác (mutual)');
reset role;

-- Giới hạn bạn bè: trigger security definer vẫn đếm đúng người khác
insert into auth.users (id, email, raw_user_meta_data)
select gen_random_uuid(), 'f' || i || '@t.l', jsonb_build_object('username', 'fill_' || i, 'display_name', 'F' || i)
from generate_series(1, 50) i;
insert into public.friendships (requester_id, addressee_id, status)
select :'g', p.id, 'accepted' from public.profiles p where p.username like 'fill\_%';
set role authenticated; set request.jwt.claim.sub = :'g';
select t.fail(format('update public.friendships set status = ''accepted'' where requester_id = %L and addressee_id = %L', :'c', :'g'), 'giới hạn');
reset role;

-- =========================================================
\echo '== #2 / C4 / map#10: quán =='
set role authenticated; set request.jwt.claim.sub = :'a';
-- contributeNewPlace của app: insert(...).select('id, name, address')
with ins as (
  insert into public.places (name, address, lat, lng, location, created_by, created_at)
  values ('  Quán A  ', 'Q1', 10.77, 106.7, 'POINT(0 0)', :'a', '2000-01-01')
  returning id, name, address
) select id as pa, name as pa_name from ins \gset
select t.ok(:'pa_name' = 'Quán A', 'tên quán được trim');
select t.ok((select location = 'POINT(106.7 10.77)' and created_at > now() - interval '1 minute' from public.places where id = :'pa'), 'location khớp lat/lng, created_at do server đặt');
select t.fail(format('insert into public.places (name, lat, lng, created_by) values (''X'', 10, 106, %L)', :'b'), 'row-level security');
select t.fail('insert into public.places (name, lat, lng) values (''X'', 10, 106)', 'row-level security');
select t.fail(format('insert into public.places (name, lat, lng, created_by) values (''X'', 100, 106, %L)', :'a'), 'Vị trí');
select t.fail(format('insert into public.places (name, lat, lng, created_by) values (''   '', 10, 106, %L)', :'a'), 'Tên quán');
select t.fail('select created_by from public.places', 'permission denied');
select t.fail(format('select id from public.places where created_by = %L', :'b'), 'permission denied');
select t.ok((select count(*) from (select id, name, address, lat, lng, location, created_at, tags, search_key, open_hours, price_level from public.places) x) = 2, 'đọc các cột khác của quán');
select t.fail(format('update public.places set name = ''X'' where id = %L', :'pa'), 'permission denied');
select t.fail(format('delete from public.places where id = %L', :'pa'), 'permission denied');
select t.ok((select is_owner and can_delete from public.get_place_permissions(:'pa')), 'người ghim vẫn quản lý được quán');
select public.update_place(:'pa', 'Quán A2', 'Q1', array[]::text[]);
select t.ok((select name from public.places where id = :'pa') = 'Quán A2', 'update_place chạy');
select t.ok((select count(*) from public.get_nearby_places(10.77, 106.7, 500)) >= 1, 'get_nearby_places chạy');
reset role;
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok((select not is_owner from public.get_place_permissions(:'pa')), 'người khác không phải chủ quán');
reset role;
set role anon; set request.jwt.claim.sub = '';
select t.fail('select id from public.places', 'permission denied');
select t.fail('delete from public.places', 'permission denied');
reset role;
\if :p2
select t.ok(not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'places'), 'bước 2: places không còn phát realtime');
\else
select t.ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'places'), 'bước 1: places vẫn phát realtime (app cũ)');
\endif
select t.ok(not has_column_privilege('authenticated', 'public.places', 'created_by', 'select'), 'created_by không có quyền đọc (realtime cũng không gửi cột này)');
select t.ok((select relrowsecurity from pg_class where oid = 'public.places'::regclass), 'places đã bật RLS');

-- =========================================================
\echo '== #22 / chat#5: link ảnh =='
set role authenticated; set request.jwt.claim.sub = :'a';
select public.get_or_create_direct(:'b') as dm \gset
select t.fail(format('insert into public.messages (conversation_id, kind, image_url) values (%L, ''image'', ''https://evil.tld/p.gif'')', :'dm'), 'Ảnh không hợp lệ');
select t.fail(format('insert into public.messages (conversation_id, kind, image_url) values (%L, ''image'', %L)', :'dm', :'base' || '/photos/chat/' || :'b' || '/x.jpg'), 'Ảnh không hợp lệ');
select t.fail(format('insert into public.messages (conversation_id, kind, image_url) values (%L, ''image'', %L)', :'dm', 'https://evil.tld/x?/storage/v1/object/public/photos/chat/' || :'a' || '/x.jpg'), 'Ảnh không hợp lệ');
select t.fail(format('insert into public.messages (conversation_id, kind, image_url) values (%L, ''image'', %L)', :'dm', :'base' || '/photos/chat/' || :'a' || '/../avatars/x.jpg'), 'Ảnh không hợp lệ');
-- sendImageMessage của app, kèm created_at giả
insert into public.messages (sender_id, conversation_id, kind, body, image_url, created_at)
values (:'a', :'dm', 'image', null, :'base' || '/photos/chat/' || :'a' || '/1734-abc.jpg', '2099-01-01');
insert into public.messages (sender_id, conversation_id, kind, body) values (:'a', :'dm', 'text', 'chào');
select t.ok((select max(created_at) <= now() from public.messages where conversation_id = :'dm'), '#10: created_at tin nhắn do server đặt');

-- createPost của app (ảnh + thumbnail)
insert into public.posts (created_by, image_url, thumb_url, caption, created_at)
values (:'a', :'base' || '/photos/' || :'a' || '/1734-abc.jpg', :'base' || '/photos/thumbs/' || :'a' || '/1734-abc.jpg', 'ngon', '2099-01-01');
select t.ok((select max(created_at) <= now() from public.posts where created_by = :'a'), '#10: created_at bài đăng do server đặt');
select t.fail(format('insert into public.posts (created_by, image_url) values (%L, %L)', :'a', :'base' || '/photos/' || :'b' || '/x.jpg'), 'Ảnh không hợp lệ');
select t.fail(format('insert into public.posts (created_by, image_url) values (%L, ''https://evil.tld/x.jpg'')', :'a'), 'Ảnh không hợp lệ');
select t.fail(format('insert into public.posts (created_by, image_url, thumb_url) values (%L, %L, %L)', :'a', :'base' || '/photos/' || :'a' || '/y.jpg', :'base' || '/photos/' || :'a' || '/y.jpg'), 'Ảnh không hợp lệ');

-- Ảnh đại diện: uploadAvatar / removeAvatar
update public.profiles set avatar_url = :'base' || '/photos/avatars/' || :'a' || '/1734.jpg' where id = :'a';
update public.profiles set avatar_url = :'base' || '/photos/avatars/' || :'a' || '/1735.jpg?t=1' where id = :'a';
select t.fail(format('update public.profiles set avatar_url = ''https://evil.tld/pixel.png'' where id = %L', :'a'), 'Ảnh không hợp lệ');
select t.fail(format('update public.profiles set avatar_url = %L where id = %L', :'base' || '/photos/avatars/' || :'b' || '/x.jpg', :'a'), 'Ảnh không hợp lệ');
update public.profiles set avatar_url = null where id = :'a';

-- Ảnh nhóm: setGroupAvatar
select public.set_group_avatar(:'conv', :'base' || '/photos/groups/' || :'conv' || '/1734.jpg');
select t.fail(format('select public.set_group_avatar(%L, ''https://evil.tld/g.png'')', :'conv'), 'Ảnh không hợp lệ');
select public.set_group_avatar(:'conv', null);
reset role;

-- Dữ liệu cũ không bị chặn: hồ sơ có avatar cũ ngoài Storage vẫn sửa tên được
update public.profiles set avatar_url = 'https://old.example.com/a.png' where id = :'b';
set role authenticated; set request.jwt.claim.sub = :'b';
update public.profiles set display_name = 'B mới' where id = :'b';
reset role;
select t.ok((select display_name from public.profiles where id = :'b') = 'B mới', 'avatar cũ không cản sửa hồ sơ');

-- Video (Premium): videos/<chính mình>/...
set role authenticated; set request.jwt.claim.sub = :'e';
insert into public.posts (created_by, image_url, video_url)
values (:'e', :'base' || '/photos/' || :'e' || '/v.jpg', :'base' || '/videos/' || :'e' || '/v.mp4');
select t.fail(format('insert into public.posts (created_by, image_url, video_url) values (%L, %L, %L)', :'e', :'base' || '/photos/' || :'e' || '/w.jpg', 'https://evil.tld/v.mp4'), 'Video không hợp lệ');
reset role;

-- Quản trị (SQL Editor) vẫn ghi tự do
insert into public.posts (created_by, image_url, created_at) values (:'b', 'https://example.com/a.jpg', '2020-01-01');
select t.ok((select count(*) from public.posts where created_at = '2020-01-01') = 1, 'SQL Editor giữ created_at / link tự do');

-- =========================================================
\echo '== F9: link ảnh phải đúng gốc Storage của project =='
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok(public.storage_origin() is null, 'chưa có secret → storage_origin() null');
select t.fail(format('insert into public.posts (created_by, image_url) values (%L, %L)', :'a', 'https://evil.example.com/storage/v1/object/public/photos/' || :'a' || '/x.jpg'), 'Ảnh không hợp lệ');
select t.fail(format('insert into public.posts (created_by, image_url) values (%L, %L)', :'a', 'https://evil.example.com/a/b/storage/v1/object/public/photos/' || :'a' || '/x.jpg'), 'Ảnh không hợp lệ');
select t.fail(format('insert into public.posts (created_by, image_url) values (%L, %L)', :'a', 'http://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/photos/' || :'a' || '/x.jpg'), 'Ảnh không hợp lệ');
select t.fail(format('insert into public.posts (created_by, image_url) values (%L, %L)', :'a', 'https://abcdefghijklmnopqrst.supabase.co.evil.com/storage/v1/object/public/photos/' || :'a' || '/x.jpg'), 'Ảnh không hợp lệ');
select t.fail(format('insert into public.posts (created_by, image_url) values (%L, %L)', :'a', 'https://abcdefghijklmnopqrst.supabase.co@evil.com/storage/v1/object/public/photos/' || :'a' || '/x.jpg'), 'Ảnh không hợp lệ');
select t.fail(format('insert into public.messages (conversation_id, kind, image_url) values (%L, ''image'', %L)', :'dm', 'https://evil.example.com/storage/v1/object/public/photos/chat/' || :'a' || '/x.jpg'), 'Ảnh không hợp lệ');
select t.fail(format('update public.profiles set avatar_url = %L where id = %L', 'https://evil.example.com/storage/v1/object/public/photos/avatars/' || :'a' || '/x.jpg', :'a'), 'Ảnh không hợp lệ');
select t.fail(format('select public.set_group_avatar(%L, %L)', :'conv', 'https://evil.example.com/storage/v1/object/public/photos/groups/' || :'conv' || '/g.jpg'), 'Ảnh không hợp lệ');
-- chưa biết gốc: nhận https://<ref>.supabase.co
insert into public.posts (created_by, image_url) values (:'a', :'base' || '/photos/' || :'a' || '/f9a.jpg');
reset role;
-- có secret web_push_url (đã cấu hình cho Web Push) → gốc lấy từ đó, project khác bị từ chối
insert into vault.secrets (name, secret) values ('web_push_url', 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/web-push-send?k=secret');
select t.ok(public.storage_origin() = 'https://abcdefghijklmnopqrst.supabase.co', 'storage_origin = gốc của web_push_url (bỏ đường dẫn / query)');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok(public.storage_origin() = 'https://abcdefghijklmnopqrst.supabase.co', 'app gọi được storage_origin (trigger chạy bằng quyền app)');
insert into public.posts (created_by, image_url) values (:'a', :'base' || '/photos/' || :'a' || '/f9b.jpg');
select t.fail(format('insert into public.posts (created_by, image_url) values (%L, %L)', :'a', 'https://zzzzzzzzzzzzzzzzzzzz.supabase.co/storage/v1/object/public/photos/' || :'a' || '/x.jpg'), 'Ảnh không hợp lệ');
reset role;
-- tên miền riêng: secret storage_origin được ưu tiên
insert into vault.secrets (name, secret) values ('storage_origin', ' https://CDN.forket.example/ ');
select t.ok(public.storage_origin() = 'https://cdn.forket.example', 'secret storage_origin được ưu tiên (trim, bỏ / cuối, chữ thường)');
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.posts (created_by, image_url) values (:'a', 'https://cdn.forket.example/storage/v1/object/public/photos/' || :'a' || '/f9c.jpg');
select t.fail(format('insert into public.posts (created_by, image_url) values (%L, %L)', :'a', :'base' || '/photos/' || :'a' || '/f9d.jpg'), 'Ảnh không hợp lệ');
reset role;
update vault.secrets set secret = 'https://cdn.forket.example/path' where name = 'storage_origin';
select t.ok(public.storage_origin() = 'https://abcdefghijklmnopqrst.supabase.co', 'storage_origin không phải gốc → dùng web_push_url');
delete from vault.secrets where name = 'storage_origin';
update vault.secrets set secret = 'https://abcdefghijklmnopqrst.functions.supabase.co/web-push-send' where name = 'web_push_url';
select t.ok(public.storage_origin() = 'https://abcdefghijklmnopqrst.supabase.co', 'web_push_url dạng <ref>.functions.supabase.co → https://<ref>.supabase.co');
update vault.secrets set secret = 'http://abcdefghijklmnopqrst.supabase.co/functions/v1/web-push-send' where name = 'web_push_url';
select t.ok(public.storage_origin() is null, 'web_push_url không phải https → bỏ qua (null)');
delete from vault.secrets where name in ('storage_origin', 'web_push_url');
select t.ok(public.storage_origin() is null, 'xoá secret → null');
select t.ok(public.is_own_storage_url(:'base' || '/photos/chat/' || :'a' || '/sub/x.jpg?t=1', 'photos', 'chat/' || :'a'), 'thư mục con + query vẫn hợp lệ');
select t.ok(not public.is_own_storage_url(:'base' || '/photos/chat/' || :'a' || '/', 'photos', 'chat/' || :'a'), 'thiếu tên file → không hợp lệ');
select t.ok(not public.is_own_storage_url(:'base' || '/photos/chat/' || :'a' || '/%2E%2E/x.jpg', 'photos', 'chat/' || :'a'), '.. mã hoá → không hợp lệ');
select t.ok(not public.is_own_storage_url(:'base' || '/photos/chat/' || :'b' || '/x.jpg', 'photos', 'chat/' || :'a'), 'thư mục người khác → không hợp lệ');
select t.ok(public.is_own_storage_url(null, 'photos', 'x') = false, 'null → false');
select t.ok((select provolatile = 's' from pg_proc where oid = 'public.is_own_storage_url(text,text,text)'::regprocedure), 'is_own_storage_url là stable');
set role anon; set request.jwt.claim.sub = '';
select t.fail('select public.storage_origin()', 'permission denied');
reset role;

-- =========================================================
\echo '== #10: created_at các bảng khác =='
set role authenticated; set request.jwt.claim.sub = :'h';
insert into public.friendships (requester_id, addressee_id, status, created_at) values (:'h', :'e', 'pending', '2000-01-01');
insert into public.reports (reporter_id, target_user, reason, created_at) values (:'h', :'c', 'spam', '2000-01-01');
reset role;
select t.ok((select created_at from public.friendships where requester_id = :'h' and addressee_id = :'e') > now() - interval '1 minute', 'created_at lời mời do server đặt');
select t.ok((select created_at from public.reports where reporter_id = :'h') > now() - interval '1 minute', 'created_at báo cáo do server đặt');
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.reviews (place_id, user_id, rating, created_at, updated_at) values (:'pa', :'a', 4, '2000-01-01', '2099-01-01');
update public.reviews set rating = 5, created_at = '2000-01-01', updated_at = '2099-01-01' where user_id = :'a' and place_id = :'pa';
select t.ok((select created_at > now() - interval '1 minute' and updated_at <= now() from public.reviews where user_id = :'a' and place_id = :'pa'), 'created_at / updated_at đánh giá do server đặt');
select id as apost from public.posts where created_by = :'a' order by created_at desc limit 1 \gset
insert into public.post_comments (post_id, user_id, body, created_at) values (:'apost', :'a', 'ngon', '2000-01-01');
select t.ok((select created_at from public.post_comments where user_id = :'a') > now() - interval '1 minute', 'created_at bình luận do server đặt');
reset role;

-- =========================================================
\echo '== #3 / #4: tắt chia sẻ hoạt động =='
truncate t.push_log;
-- b đang chia sẻ: đăng ảnh → push cho bạn bè (a, h)
set role authenticated; set request.jwt.claim.sub = :'b';
insert into public.posts (created_by, image_url) values (:'b', :'base' || '/photos/' || :'b' || '/p1.jpg');
reset role;
select t.ok((select count(*) from t.push_log) = 1, 'push ảnh mới khi đang chia sẻ');
truncate t.push_log;
-- h tắt chia sẻ: đăng ảnh → không push
update public.profiles set share_activity = false where id = :'h';
set role authenticated; set request.jwt.claim.sub = :'h';
insert into public.posts (created_by, image_url) values (:'h', :'base' || '/photos/' || :'h' || '/p1.jpg');
reset role;
select t.ok((select count(*) from t.push_log) = 0, 'không push khi tắt chia sẻ');

-- widget của b: bạn h tắt chia sẻ → không hiện ảnh của h
insert into public.widget_tokens (user_id, token) values (:'b', repeat('w', 48));
set role anon; set request.jwt.claim.sub = '';
select t.ok(not exists (select 1 from public.widget_feed(repeat('w', 48), 5) where author_name = 'H'), 'widget bỏ ảnh của bạn tắt chia sẻ');
reset role;
update public.profiles set share_activity = true where id = :'h';
set role anon; set request.jwt.claim.sub = '';
select t.ok(exists (select 1 from public.widget_feed(repeat('w', 48), 5) where author_name = 'H'), 'widget hiện lại khi bật chia sẻ');
reset role;

\echo 'ALL SECURITY TESTS PASSED'
rollback;
