-- Functional + denial tests for 20261218000200_social_features.sql
-- Chạy trên DB có 0000–0200 và trên DB đủ mọi migration (supabase/tests/run.sh).
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;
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

-- Ghi lại mọi request pg_net thay vì gọi mạng
create table t.http_log (id bigserial primary key, url text, body jsonb);
create or replace function net.http_post(
  url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds integer default 5000
) returns bigint language plpgsql as $$
declare i bigint;
begin
  insert into t.http_log (url, body) values (url, body) returning id into i;
  return i;
end $$;
-- token (theo thứ tự) đã được gửi push qua Expo
create function t.pushed_to() returns text[] language sql as $$
  select coalesce(array_agg(distinct m ->> 'to' order by m ->> 'to'), '{}')
  from t.http_log l
  cross join lateral jsonb_array_elements(case when jsonb_typeof(l.body) = 'array' then l.body else '[]'::jsonb end) m
  where l.url like 'https://exp.host/%';
$$;
create function t.pushed_bodies() returns text[] language sql as $$
  select coalesce(array_agg(m ->> 'body' order by l.id), '{}')
  from t.http_log l
  cross join lateral jsonb_array_elements(case when jsonb_typeof(l.body) = 'array' then l.body else '[]'::jsonb end) m
  where l.url like 'https://exp.host/%';
$$;
create function t.pushed_msgs() returns jsonb language sql as $$
  select coalesce(jsonb_agg(m order by l.id), '[]')
  from t.http_log l
  cross join lateral jsonb_array_elements(case when jsonb_typeof(l.body) = 'array' then l.body else '[]'::jsonb end) m
  where l.url like 'https://exp.host/%';
$$;

\set a '00000000-0000-4000-8000-00000000000a'
\set b '00000000-0000-4000-8000-00000000000b'
\set c '00000000-0000-4000-8000-00000000000c'
\set d '00000000-0000-4000-8000-00000000000d'
\set e '00000000-0000-4000-8000-00000000000e'
\set f '00000000-0000-4000-8000-00000000000f'
\set g '00000000-0000-4000-8000-000000000001'
\set h '00000000-0000-4000-8000-000000000002'
\set base 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'a', 'a@t.l', '{"username":"user_a","display_name":"A"}'),
  (:'b', 'b@t.l', '{"username":"user_b","display_name":"B"}'),
  (:'c', 'c@t.l', '{"username":"user_c","display_name":"C"}'),
  (:'d', 'd@t.l', '{"username":"user_d","display_name":"D"}'),
  (:'e', 'e@t.l', '{"username":"user_e","display_name":"E"}'),
  (:'f', 'f@t.l', '{"username":"user_f","display_name":"F"}'),
  (:'g', 'g@t.l', '{"username":"user_g","display_name":"G"}'),
  (:'h', 'h@t.l', '{"username":"user_h","display_name":"H"}');

-- a: b, c · b: a, d, e, f · c: a, d, g · a → f đang chờ · e chỉ qua QR · g chặn a
insert into public.friendships (requester_id, addressee_id, status) values
  (:'a', :'b', 'accepted'), (:'a', :'c', 'accepted'), (:'b', :'d', 'accepted'), (:'c', :'d', 'accepted'),
  (:'b', :'e', 'accepted'), (:'c', :'g', 'accepted'), (:'b', :'f', 'accepted'), (:'a', :'f', 'pending');
update public.profiles set discoverable = 'qr_only' where id = :'e';
insert into public.blocks (blocker_id, blocked_id) values (:'g', :'a');

insert into public.push_tokens (token, user_id, platform) values
  ('tok-a-000000', :'a', 'ios'), ('tok-b-000000', :'b', 'ios'), ('tok-c-000000', :'c', 'android'),
  ('tok-d-000000', :'d', 'ios'), ('tok-e-000000', :'e', 'ios');

-- =========================================================
\echo '== S1: tuỳ chọn thông báo =='
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok(public.get_notify_prefs() = '{"new_post":true,"social":true,"chat":true,"plans":true,"paused_until":null}'::jsonb, 'mặc định: bật hết, không tạm dừng');
select public.set_notify_prefs('{"chat": false, "social": "no", "evil": true, "paused_until": "2099-01-01"}'::jsonb);
select t.ok(public.get_notify_prefs() = '{"new_post":true,"social":true,"chat":false,"plans":true,"paused_until":null}'::jsonb, 'chỉ nhận 4 khoá boolean');
select public.set_notify_prefs('{"new_post": false}'::jsonb, now() + interval '1 hour');
select t.ok((public.get_notify_prefs() ->> 'chat')::boolean = false and (public.get_notify_prefs() ->> 'new_post')::boolean = false, 'gộp với giá trị cũ');
select t.ok((public.get_notify_prefs() ->> 'paused_until')::timestamptz = now() + interval '1 hour', 'paused_until trả về ISO');
select public.set_notify_prefs('{}'::jsonb, 'infinity');
select t.ok((public.get_notify_prefs() ->> 'paused_until')::timestamptz between now() + interval '9 years' and now() + interval '11 years', 'infinity → giữ tối đa 10 năm (chuỗi ISO)');
select public.set_notify_prefs('{}'::jsonb, now() - interval '1 minute');
select t.ok(public.get_notify_prefs() -> 'paused_until' = 'null'::jsonb, 'mốc đã qua = không tạm dừng');
select public.set_notify_prefs('{}'::jsonb);
select t.ok(public.get_notify_prefs() -> 'paused_until' = 'null'::jsonb, 'không truyền paused_until = bỏ tạm dừng');
-- cột riêng tư
select t.fail(format('select notify_prefs from public.profiles where id = %L', :'a'), 'permission denied');
select t.fail(format('select notify_paused_until from public.profiles where id = %L', :'b'), 'permission denied');
select t.fail(format('update public.profiles set notify_prefs = ''{}'' where id = %L', :'a'), 'permission denied');
select t.fail(format('update public.profiles set notify_paused_until = null where id = %L', :'a'), 'permission denied');
select t.fail('select * from public.profiles', 'permission denied');
select t.fail('select public.push_category(''{}''::jsonb)', 'permission denied');
select t.fail(format('select public.send_push(array[%L]::uuid[], ''x'', ''y'')', :'b'), 'permission denied');
reset role;
select t.ok((select notify_prefs from public.profiles where id = :'a') = '{"chat": false, "new_post": false}'::jsonb, 'lưu đúng 2 khoá đã tắt');

-- send_push lọc theo nhóm (a tắt chat + new_post)
truncate t.http_log;
select public.send_push(array[:'a', :'b']::uuid[], 'T', 'x', '{"type":"message","kind":"text"}');
select t.ok(t.pushed_to() = array['tok-b-000000'], 'chat tắt → a không nhận tin nhắn');
truncate t.http_log;
select public.send_push(array[:'a', :'b']::uuid[], 'T', 'x', '{"type":"new_post"}');
select t.ok(t.pushed_to() = array['tok-b-000000'], 'new_post tắt → a không nhận ảnh mới');
truncate t.http_log;
select public.send_push(array[:'a', :'b']::uuid[], 'T', 'x', '{"type":"friend_request"}');
select t.ok(t.pushed_to() = array['tok-a-000000', 'tok-b-000000'], 'social vẫn bật → a nhận');
truncate t.http_log;
select public.send_push(array[:'a', :'b']::uuid[], 'T', 'x', '{"type":"mention"}');
select t.ok(t.pushed_to() = array['tok-b-000000'], 'mention thuộc nhóm chat');
truncate t.http_log;
select public.send_push(array[:'a', :'b']::uuid[], 'T', 'x', '{"type":"message","kind":"invite"}');
select t.ok(t.pushed_to() = array['tok-a-000000', 'tok-b-000000'], 'lời rủ (invite) thuộc nhóm plans');
update public.profiles set notify_prefs = '{"plans": false}' where id = :'b';
truncate t.http_log;
select public.send_push(array[:'a', :'b']::uuid[], 'T', 'x', '{"type":"bill_item"}');
select t.ok(t.pushed_to() = array['tok-a-000000'], 'bill_item thuộc nhóm plans');
truncate t.http_log;
select public.send_push(array[:'a', :'b']::uuid[], 'T', 'x', '{"type":"report"}');
select t.ok(t.pushed_to() = array['tok-a-000000', 'tok-b-000000'], 'loại không thuộc nhóm nào: luôn gửi');
update public.profiles set notify_paused_until = now() + interval '1 hour' where id = :'b';
truncate t.http_log;
select public.send_push(array[:'a', :'b']::uuid[], 'T', 'x', '{"type":"report"}');
select t.ok(t.pushed_to() = array['tok-a-000000'], 'tạm dừng → không nhận gì');
update public.profiles set notify_prefs = '{}', notify_paused_until = null where id in (:'a', :'b');
set role anon; set request.jwt.claim.sub = '';
select t.fail('select public.get_notify_prefs()', 'permission denied');
select t.fail('select public.set_notify_prefs(''{}''::jsonb)', 'permission denied');
reset role;

-- =========================================================
\echo '== followup (c): nội dung push thông báo =='
select t.ok(public.notification_push_text('group_join_request', 'X', '{"name":"Nhóm Lẩu"}') = 'X xin vào nhóm “Nhóm Lẩu”', 'group_join_request');
select t.ok(public.notification_push_text('group_join_request', 'X', '{}') = 'X xin vào nhóm', 'group_join_request không tên');
select t.ok(public.notification_push_text('nudge', 'X', '{}') = 'X nhắc bạn đăng món hôm nay 👀', 'nudge');

-- =========================================================
\echo '== S2 / F3: nhắc bạn đăng món (chỉ push, không tạo thông báo) =='
select count(*) as notif0 from public.notifications \gset
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'a';
-- app dò "server đã có hàm chưa" bằng target null: lỗi not_friends, không ghi gì
select t.fail('select public.nudge_friend(null)', '^not_friends$');
reset role;
select t.ok(not exists (select 1 from public.nudge_log), 'target null → không ghi nudge_log');
set role authenticated; set request.jwt.claim.sub = :'a';
select public.nudge_friend(:'b');
select t.fail(format('select public.nudge_friend(%L)', :'b'), '^nudge_limit$');
select t.fail(format('select public.nudge_friend(%L)', :'h'), '^not_friends$');
select t.fail(format('select public.nudge_friend(%L)', :'a'), '^not_friends$');
select t.fail(format('select public.nudge_friend(%L)', :'f'), '^not_friends$'); -- lời mời đang chờ
-- bảng nội bộ: app không đọc / ghi được
select t.fail('select * from public.nudge_log', 'permission denied');
select t.fail(format('delete from public.nudge_log where sender = %L', :'a'), 'permission denied');
select t.fail(format('insert into public.nudge_log (sender, target, last_at) values (%L, %L, now())', :'a', :'c'), 'permission denied');
reset role;
select t.ok(t.pushed_bodies() = array['A nhắc bạn đăng món hôm nay 👀'], 'push nhắc tới b: "<tên> nhắc bạn đăng món hôm nay 👀"');
select t.ok(t.pushed_to() = array['tok-b-000000'], 'chỉ gửi b');
select t.ok((select m -> 'data' = jsonb_build_object('type', 'nudge', 'actor_id', :'a'::uuid) and m ->> 'title' = 'Forket' from jsonb_array_elements(t.pushed_msgs()) m limit 1), 'payload {type: nudge, actor_id}');
select t.ok(public.push_category('{"type":"nudge"}') = 'social', 'nudge thuộc nhóm social');
select t.ok((select count(*) from public.notifications) = :notif0, 'không tạo dòng notifications nào (app cũ không biết loại nudge)');
select t.ok((select count(*) = 1 and bool_and(sender = :'a' and target = :'b' and last_at = now()) from public.nudge_log), 'nudge_log ghi lần nhắc a → b');
select t.ok(pg_get_constraintdef((select oid from pg_constraint where conname = 'notifications_type_check')) !~ 'nudge', 'notifications_type_check không nhận loại nudge');
-- b xoá hết thông báo (clear-all của app) → giới hạn vẫn giữ
insert into public.notifications (user_id, actor_id, type) values (:'b', :'a', 'friend_accepted');
set role authenticated; set request.jwt.claim.sub = :'b';
delete from public.notifications where type <> 'friend_request' or read_at is not null;
select t.fail('select * from public.nudge_log', 'permission denied');
reset role;
set role authenticated; set request.jwt.claim.sub = :'a';
select t.fail(format('select public.nudge_friend(%L)', :'b'), '^nudge_limit$');
reset role;
-- chặn nhau nhưng còn dòng bạn bè (dữ liệu cũ) → vẫn từ chối, không ghi
insert into public.blocks (blocker_id, blocked_id) values (:'c', :'a');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.fail(format('select public.nudge_friend(%L)', :'c'), '^not_friends$');
reset role;
select t.ok(not exists (select 1 from public.nudge_log where target = :'c'), 'bị từ chối → không ghi nudge_log');
delete from public.blocks where blocker_id = :'c' and blocked_id = :'a';
-- c tắt "social": không push, vẫn tính lượt (giới hạn 24 giờ)
update public.profiles set notify_prefs = '{"social": false}' where id = :'c';
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'a';
select public.nudge_friend(:'c');
select t.fail(format('select public.nudge_friend(%L)', :'c'), '^nudge_limit$');
reset role;
select t.ok(t.pushed_to() = '{}', 'social tắt → không push nudge');
select t.ok(exists (select 1 from public.nudge_log where sender = :'a' and target = :'c'), 'vẫn ghi nudge_log');
update public.profiles set notify_prefs = '{}' where id = :'c';
-- giới hạn theo từng cặp: b nhắc a được dù a vừa nhắc b
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'b';
select public.nudge_friend(:'a');
reset role;
select t.ok(t.pushed_bodies() = array['B nhắc bạn đăng món hôm nay 👀'], 'b → a: cặp khác, không bị giới hạn của a → b');
-- hết 24 giờ → nhắc lại được (mốc mới ghi đè)
update public.nudge_log set last_at = now() - interval '25 hours' where sender = :'a' and target = :'b';
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'a';
select public.nudge_friend(:'b');
select t.fail(format('select public.nudge_friend(%L)', :'b'), '^nudge_limit$');
reset role;
select t.ok(t.pushed_to() = array['tok-b-000000'], 'sau 24 giờ nhắc lại được');
select t.ok((select last_at = now() from public.nudge_log where sender = :'a' and target = :'b'), 'nudge_log cập nhật mốc mới');
select t.ok((select count(*) from public.notifications where type = 'nudge') = 0, 'vẫn không có thông báo nudge nào');
select t.ok((select relrowsecurity from pg_class where oid = 'public.nudge_log'::regclass)
  and not has_table_privilege('authenticated', 'public.nudge_log', 'select')
  and not has_table_privilege('anon', 'public.nudge_log', 'select'), 'nudge_log: bật RLS, app không có quyền');
set role anon; set request.jwt.claim.sub = '';
select t.fail(format('select public.nudge_friend(%L)', :'b'), 'permission denied');
reset role;

-- =========================================================
\echo '== S3: gợi ý kết bạn / bạn chung =='
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select array_agg(id::text || ':' || mutual_count) from public.suggest_friends()) = array[:'d' || ':2'], 'a: chỉ gợi ý d (2 bạn chung); bỏ e QR, g chặn, f đang chờ');
select t.ok((select array_agg(id order by display_name) from public.mutual_friends(:'d')) = array[:'b', :'c']::uuid[], 'bạn chung a–d = b, c');
select t.ok(not exists (select 1 from public.mutual_friends(:'g')), 'chặn nhau → không có bạn chung');
select t.ok(not exists (select 1 from public.mutual_friends(:'a')), 'chính mình → rỗng');
select t.ok(not exists (select 1 from public.mutual_friends(null)), 'null → rỗng');
-- F8: e chỉ qua QR, là bạn của b (bạn của a); a chưa có quan hệ gì với e → không dò được b–e
select t.ok(not exists (select 1 from public.mutual_friends(:'e')), 'người "Chỉ qua QR" chưa quan hệ → rỗng (không lộ danh sách bạn)');
reset role;
-- a đã gửi lời mời cho e (có mã QR) → có quan hệ → trả lời
insert into public.friendships (requester_id, addressee_id, status) values (:'a', :'e', 'pending');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select array_agg(id) from public.mutual_friends(:'e')) = array[:'b']::uuid[], 'đã có lời mời (chiều a → e) → bạn chung = b');
reset role;
set role authenticated; set request.jwt.claim.sub = :'e';
select t.ok((select array_agg(id) from public.mutual_friends(:'a')) = array[:'b']::uuid[], 'chiều ngược lại (e hỏi a, a "Mọi người") → b');
reset role;
delete from public.friendships where requester_id = :'a' and addressee_id = :'e';
-- e đổi sang "Mọi người" → trả lời dù chưa quan hệ
update public.profiles set discoverable = 'everyone' where id = :'e';
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select array_agg(id) from public.mutual_friends(:'e')) = array[:'b']::uuid[], 'discoverable = everyone → trả lời');
reset role;
update public.profiles set discoverable = 'qr_only' where id = :'e';
-- f (đang chờ a chấp nhận, "Mọi người") và a: lời mời là quan hệ; b là bạn chung
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select array_agg(id) from public.mutual_friends(:'f')) = array[:'b']::uuid[], 'lời mời đang chờ → bạn chung = b');
reset role;
-- chặn nhau dù có quan hệ → rỗng
insert into public.blocks (blocker_id, blocked_id) values (:'f', :'a');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok(not exists (select 1 from public.mutual_friends(:'f')), 'chặn nhau dù có lời mời → rỗng');
reset role;
delete from public.blocks where blocker_id = :'f' and blocked_id = :'a';
set role authenticated; set request.jwt.claim.sub = :'d';
select t.ok((select array_agg(id::text || ':' || mutual_count order by mutual_count desc, display_name) from public.suggest_friends(10))
  = array[:'a' || ':2', :'f' || ':1', :'g' || ':1'], 'd: a (2), f (1), g (1); bỏ e QR');
select t.ok((select count(*) from public.suggest_friends(1)) = 1, 'lim');
select t.ok((select count(*) from public.suggest_friends(0)) = 1, 'lim tối thiểu 1');
reset role;
set role authenticated; set request.jwt.claim.sub = :'h';
select t.ok(not exists (select 1 from public.suggest_friends()), 'không có bạn → không gợi ý');
select t.ok(not exists (select 1 from public.mutual_friends(:'a')), 'người lạ không có bạn chung');
reset role;

\echo '== S3: hợp khẩu vị / hoạt động bạn bè =='
insert into public.places (id, name, lat, lng, created_by) values
  ('10000000-0000-4000-8000-000000000001', 'P1', 10.1, 106.1, :'a'),
  ('10000000-0000-4000-8000-000000000002', 'P2', 10.2, 106.2, :'a'),
  ('10000000-0000-4000-8000-000000000003', 'P3', 10.3, 106.3, :'a'),
  ('10000000-0000-4000-8000-000000000004', 'P4', 10.4, 106.4, :'a'),
  ('10000000-0000-4000-8000-000000000005', 'P5', 10.5, 106.5, :'b');
insert into public.posts (id, image_url, thumb_url, place_id, created_by, created_at, lat, lng) values
  ('20000000-0000-4000-8000-0000000000a1', 'https://x/a1.jpg', null, '10000000-0000-4000-8000-000000000001', :'a', now() - interval '3 hours', 10.1, 106.1),
  ('20000000-0000-4000-8000-0000000000a2', 'https://x/a2.jpg', null, '10000000-0000-4000-8000-000000000002', :'a', now() - interval '2 hours', null, null),
  ('20000000-0000-4000-8000-0000000000a3', 'https://x/a3.jpg', null, '10000000-0000-4000-8000-000000000003', :'a', now() - interval '1 hours', null, null),
  ('20000000-0000-4000-8000-0000000000b1', 'https://x/b1.jpg', null, '10000000-0000-4000-8000-000000000001', :'b', now() - interval '5 hours', null, null),
  ('20000000-0000-4000-8000-0000000000b2', 'https://x/b2.jpg', 'https://x/b2t.jpg', '10000000-0000-4000-8000-000000000002', :'b', now() - interval '4 hours', null, null),
  ('20000000-0000-4000-8000-0000000000c1', 'https://x/c1.jpg', null, '10000000-0000-4000-8000-000000000001', :'c', now() - interval '6 hours', null, null);
insert into public.reviews (place_id, user_id, rating) values
  ('10000000-0000-4000-8000-000000000003', :'a', 5), ('10000000-0000-4000-8000-000000000004', :'a', 5),
  ('10000000-0000-4000-8000-000000000003', :'b', 3), ('10000000-0000-4000-8000-000000000005', :'b', 4);
select t.ok((select count(*) from public.posts where lat is not null or lng is not null) = 0, 'followup (a): posts.lat/lng luôn null (cả khi server ghi)');
update public.posts set lat = 1, lng = 2 where id = '20000000-0000-4000-8000-0000000000a1';
select t.ok((select lat is null and lng is null from public.posts where id = '20000000-0000-4000-8000-0000000000a1'), 'update lat/lng → vẫn null');

set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.posts (image_url, created_by, lat, lng) values (:'base' || '/photos/' || :'a' || '/n.jpg', :'a', 10, 106) returning id as post_a_new \gset
select t.ok((select lat is null and lng is null from public.posts where id = :'post_a_new'), 'app gửi lat/lng → lưu null');
-- a: P1 P2 P3 P4 · b: P1 P2 P3 P5 → chung 3 / 4 = 0.75; cùng đánh giá P3: 5 vs 3 → agreement 0.5
-- score = round(100 × 0.75 × (0.7 + 0.3 × 0.5)) = 64
select t.ok(public.taste_match(:'b') = '{"score": 64, "shared_places": 3}'::jsonb, 'taste_match a–b = 64, 3 quán chung');
select t.ok(public.taste_match(:'c') = '{"score": null, "shared_places": 1}'::jsonb, 'c dưới 3 quán → score null');
select t.ok(public.taste_match(:'d') = '{"score": null, "shared_places": 0}'::jsonb, 'không phải bạn → null, 0');
select t.ok(public.taste_match(:'a') = '{"score": null, "shared_places": 0}'::jsonb, 'chính mình → null');
select t.ok((select count(*) from public.friends_activity()) = 2, 'friends_activity: 1 dòng / người bạn');
select t.ok((select last_post_at = now() - interval '4 hours' and last_thumb_url = 'https://x/b2t.jpg' from public.friends_activity() where friend_id = :'b'), 'ảnh mới nhất của b (thumb)');
select t.ok((select last_post_at = now() - interval '6 hours' and last_thumb_url = 'https://x/c1.jpg' from public.friends_activity() where friend_id = :'c'), 'không có thumb → image_url');
reset role;
update public.profiles set share_activity = false where id = :'c';
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select last_post_at is null and last_thumb_url is null from public.friends_activity() where friend_id = :'c'), 'c tắt chia sẻ → null');
select t.ok(public.taste_match(:'c') = '{"score": null, "shared_places": 0}'::jsonb, 'c tắt chia sẻ → taste null, 0');
reset role;
update public.profiles set share_activity = true where id = :'c';
-- chặn nhau (dòng bạn bè cũ còn lại) → không lộ ảnh
insert into public.blocks (blocker_id, blocked_id) values (:'c', :'a');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select last_post_at is null from public.friends_activity() where friend_id = :'c'), 'chặn nhau → null');
select t.ok(public.taste_match(:'c') ->> 'score' is null, 'chặn nhau → taste null');
reset role;
delete from public.blocks where blocker_id = :'c' and blocked_id = :'a';
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok((select last_thumb_url from public.friends_activity() where friend_id = :'a') = :'base' || '/photos/' || :'a' || '/n.jpg', 'b thấy ảnh mới nhất của a');
select t.ok((select count(*) from public.friends_activity()) = 4, 'b có 4 bạn');
reset role;
set role anon; set request.jwt.claim.sub = '';
select t.fail('select * from public.suggest_friends()', 'permission denied');
select t.fail(format('select * from public.mutual_friends(%L)', :'a'), 'permission denied');
select t.fail(format('select public.taste_match(%L)', :'a'), 'permission denied');
select t.fail('select * from public.friends_activity()', 'permission denied');
reset role;

-- =========================================================
\echo '== Chat: chuẩn bị =='
set role authenticated; set request.jwt.claim.sub = :'a';
select public.create_group('Nhóm', array[:'b', :'c']::uuid[]) as conv \gset
select public.get_or_create_direct(:'b') as dm \gset
insert into public.messages (sender_id, conversation_id, kind, body) values (:'a', :'conv', 'text', 'xin chào') returning id as m1 \gset
reset role;

-- =========================================================
\echo '== S4: cảm xúc tin nhắn =='
set role authenticated; set request.jwt.claim.sub = :'b';
select public.set_message_reaction(:'m1', '❤️');
select t.ok((select count(*) = 1 and bool_and(emoji = '❤️' and conversation_id = :'conv') from public.message_reactions where message_id = :'m1'), 'thả cảm xúc, conversation_id lấy từ tin');
select public.set_message_reaction(:'m1', '😂');
select t.ok((select array_agg(emoji) from public.message_reactions where message_id = :'m1') = array['😂'], 'đổi cảm xúc = thay');
select public.set_message_reaction(:'m1', '😂');
select t.ok((select count(*) from public.message_reactions where message_id = :'m1') = 1, 'thả lại cùng cảm xúc: vẫn 1');
select public.set_message_reaction(:'m1', null);
-- F2: gỡ = emoji null trên dòng của mình (sự kiện UPDATE lọc được theo conversation_id), không xoá dòng
select t.ok((select count(*) = 1 and bool_and(emoji is null and conversation_id = :'conv') from public.message_reactions where message_id = :'m1'), 'null → gỡ: dòng còn, emoji null');
select t.ok(not exists (select 1 from public.message_reactions where message_id = :'m1' and emoji is not null), 'đọc kiểu app (.not(emoji, is, null)) → không còn cảm xúc');
select public.set_message_reaction(:'m1', '');
select t.ok((select count(*) from public.message_reactions where message_id = :'m1') = 1, 'gỡ lần nữa ('''') → vẫn 1 dòng, không lỗi');
select public.set_message_reaction(:'m1', '🔥');
select t.ok((select count(*) = 1 and bool_and(emoji = '🔥') from public.message_reactions where message_id = :'m1'), 'thả lại sau khi gỡ → dùng lại dòng cũ');
select t.fail(format('select public.set_message_reaction(%L, %L)', :'m1', repeat('x', 17)), 'Cảm xúc không hợp lệ');
select t.fail(format('insert into public.message_reactions (message_id, user_id, conversation_id, emoji) values (%L, %L, %L, ''x'')', :'m1', :'b', :'conv'), 'permission denied');
select t.fail(format('update public.message_reactions set emoji = ''x'' where message_id = %L', :'m1'), 'permission denied');
select t.fail(format('delete from public.message_reactions where message_id = %L', :'m1'), 'permission denied');
reset role;
set role authenticated; set request.jwt.claim.sub = :'c';
select public.set_message_reaction(:'m1', null);
select t.ok((select count(*) from public.message_reactions where message_id = :'m1' and user_id = :'c') = 0, 'gỡ khi chưa thả → không tạo dòng');
select public.set_message_reaction(:'m1', '👍');
select t.ok((select count(*) from public.message_reactions where message_id in (:'m1') and emoji is not null) = 2, 'thành viên đọc được cảm xúc (select message_id, user_id, emoji, not emoji is null)');
reset role;
select t.fail(format('insert into public.message_reactions (message_id, user_id, conversation_id, emoji) values (%L, %L, %L, '''')', :'m1', :'d', :'conv'), 'check constraint');
set role authenticated; set request.jwt.claim.sub = :'d';
select t.fail(format('select public.set_message_reaction(%L, ''❤️'')', :'m1'), 'Không tìm thấy tin nhắn');
select t.ok((select count(*) from public.message_reactions) = 0, 'người ngoài không đọc được cảm xúc');
reset role;
select t.ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'message_reactions'), 'message_reactions có realtime');
select t.ok((select relreplident = 'd' from pg_class where oid = 'public.message_reactions'::regclass), 'replica identity default (app không nghe DELETE)');
select t.ok((select not attnotnull from pg_attribute where attrelid = 'public.message_reactions'::regclass and attname = 'emoji'), 'emoji cho phép null');
select t.ok((select pg_get_expr(polqual, polrelid) !~ 'emoji' from pg_policy where polname = 'members see message reactions'), 'policy đọc không lọc emoji null (realtime UPDATE "đã gỡ" vẫn tới)');
set role anon; set request.jwt.claim.sub = '';
select t.fail(format('select public.set_message_reaction(%L, ''x'')', :'m1'), 'permission denied');
select t.fail('select * from public.message_reactions', 'permission denied');
reset role;

-- =========================================================
\echo '== followup (b): nội dung push tin nhắn =='
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.messages (sender_id, conversation_id, kind, body, image_url) values (:'a', :'dm', 'image', ' Bún bò ', :'base' || '/photos/chat/' || :'a' || '/1.jpg');
insert into public.messages (sender_id, conversation_id, kind, image_url) values (:'a', :'dm', 'image', :'base' || '/photos/chat/' || :'a' || '/2.jpg');
insert into public.messages (sender_id, conversation_id, kind, place_id) values (:'a', :'dm', 'place', '10000000-0000-4000-8000-000000000001');
insert into public.messages (sender_id, conversation_id, kind, body, place_id, invite_at) values (:'a', :'dm', 'invite', 'tối nay', '10000000-0000-4000-8000-000000000001', now() + interval '1 day');
insert into public.messages (sender_id, conversation_id, kind, body) values (:'a', :'dm', 'bill', 'Lẩu');
select public.create_wheel(:'dm', 'food_spin', 'Ăn gì', '{}') is not null as wheel;
insert into public.messages (sender_id, conversation_id, kind, body) values (:'a', :'dm', 'text', 'chào');
reset role;
select t.ok(t.pushed_bodies() = array['📷 Bún bò', '📷 Ảnh', '📍 Quán ăn', '🍽️ Rủ đi ăn', '🧾 Lẩu', '🎡 Ăn gì', 'chào'], 'xem trước giống app');
select t.ok((select bool_and(m ->> 'title' = 'A' and m ->> 'to' = 'tok-b-000000') from jsonb_array_elements(t.pushed_msgs()) m), 'chat 1-1: tiêu đề = tên người gửi, chỉ gửi b');
select t.ok((select array_agg(m -> 'data' ->> 'kind') from jsonb_array_elements(t.pushed_msgs()) m) = array['image', 'image', 'place', 'invite', 'bill', 'wheel', 'text'], 'payload có kind');
-- b tắt "plans" → không nhận lời rủ / bảng tính tiền, vẫn nhận tin thường
update public.profiles set notify_prefs = '{"plans": false}' where id = :'b';
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.messages (sender_id, conversation_id, kind, body, place_id) values (:'a', :'dm', 'invite', 'mai', '10000000-0000-4000-8000-000000000001');
insert into public.messages (sender_id, conversation_id, kind, body) values (:'a', :'dm', 'text', 'ê');
reset role;
select t.ok(t.pushed_bodies() = array['ê'], 'plans tắt → bỏ lời rủ');
update public.profiles set notify_prefs = '{}' where id = :'b';

-- =========================================================
\echo '== S6: tắt thông báo cuộc trò chuyện =='
set role authenticated; set request.jwt.claim.sub = :'b';
select public.set_conversation_mute(:'conv', now() + interval '1 hour');
select t.ok((select muted_until = now() + interval '1 hour' from public.get_conversations() where conversation_id = :'conv'), 'get_conversations trả muted_until');
reset role;
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.messages (sender_id, conversation_id, kind, body) values (:'a', :'conv', 'text', 'ăn gì');
reset role;
select t.ok(t.pushed_to() = array['tok-c-000000'], 'b đã tắt nhóm → không nhận push tin');
select t.ok(t.pushed_bodies() = array['A: ăn gì'], 'push nhóm: "<tên>: <nội dung>"');
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.messages (sender_id, conversation_id, kind, body, mentions) values (:'a', :'conv', 'text', '@B đi không', array[:'b']::uuid[]) returning id as mm \gset
reset role;
select t.ok(t.pushed_to() = array['tok-b-000000', 'tok-c-000000'], 'được @nhắc → vẫn nhận dù đã tắt nhóm');
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.messages (sender_id, conversation_id, kind, body, mention_all) values (:'a', :'conv', 'text', '@all đi', true);
reset role;
select t.ok(t.pushed_to() = array['tok-b-000000', 'tok-c-000000'], '@all → mọi người nhận (kể cả đã tắt nhóm)');
set role authenticated; set request.jwt.claim.sub = :'b';
select public.set_conversation_mute(:'conv', 'infinity');
select t.ok((select muted_until = 'infinity' from public.get_conversations() where conversation_id = :'conv'), 'infinity = tắt mãi');
select public.set_conversation_mute(:'conv', now() - interval '1 second');
select t.ok((select muted_until is null from public.get_conversations() where conversation_id = :'conv'), 'mốc đã qua = bật lại');
select public.set_conversation_mute(:'conv', 'infinity');
select public.set_conversation_mute(:'conv', null);
select t.ok((select muted_until is null from public.get_conversations() where conversation_id = :'conv'), 'null = bật lại');
reset role;
set role authenticated; set request.jwt.claim.sub = :'d';
select t.fail(format('select public.set_conversation_mute(%L, now() + interval ''1 hour'')', :'conv'), 'không ở trong');
select t.fail(format('select public.set_conversation_pin(%L, true)', :'conv'), 'không ở trong');
reset role;
-- 2 cột riêng tư
set role authenticated; set request.jwt.claim.sub = :'a';
select t.fail('select muted_until from public.conversation_members', 'permission denied');
select t.fail('select pinned_at from public.conversation_members', 'permission denied');
select t.fail('select * from public.conversation_members', 'permission denied');
select t.ok((select count(*) from (select conversation_id, user_id, role, joined_at, last_read_at from public.conversation_members where conversation_id = :'conv') x) = 3, 'cột cũ vẫn đọc được (thông tin nhóm, đã xem)');
select t.ok((select count(*) from public.conversation_members where conversation_id = :'conv') = 3, 'count(*) vẫn chạy');
update public.conversation_members set muted_until = 'infinity', pinned_at = now() where conversation_id = :'conv';
reset role;
select t.ok(not exists (select 1 from public.conversation_members where muted_until is not null or pinned_at is not null), 'không tự sửa trực tiếp được (RLS: 0 dòng)');

\echo '== S6: ghim =='
set role authenticated; set request.jwt.claim.sub = :'b';
select public.get_or_create_direct(:'d') as bd \gset
select public.get_or_create_direct(:'e') as be \gset
select public.get_or_create_direct(:'f') as bf \gset
select public.create_group('G2', array[:'a']::uuid[]) as g2 \gset
select public.set_conversation_pin(:'conv', true);
select public.set_conversation_pin(:'dm', true);
select public.set_conversation_pin(:'bd', true);
select public.set_conversation_pin(:'be', true);
select public.set_conversation_pin(:'bf', true);
select public.set_conversation_pin(:'conv', true);
select t.fail(format('select public.set_conversation_pin(%L, true)', :'g2'), '^pin_limit$');
select t.ok((select count(*) from public.get_conversations() where pinned_at is not null) = 5, '5 cuộc trò chuyện ghim');
select t.ok((select bool_and(pinned_at is not null) from (select pinned_at from public.get_conversations() limit 5) x), 'ghim lên đầu');
select public.set_conversation_pin(:'bf', false);
select public.set_conversation_pin(:'g2', true);
select t.ok((select array_agg(conversation_id order by conversation_id) from public.get_conversations() where pinned_at is not null)
  = (select array_agg(x order by x) from unnest(array[:'conv', :'dm', :'bd', :'be', :'g2']::uuid[]) x), 'bỏ ghim rồi ghim cái khác');
select public.set_conversation_pin(:'conv', false);
select public.set_conversation_pin(:'dm', false);
select public.set_conversation_pin(:'bd', false);
select public.set_conversation_pin(:'be', false);
select public.set_conversation_pin(:'g2', false);
select t.ok(not exists (select 1 from public.get_conversations() where pinned_at is not null), 'bỏ ghim hết');
reset role;
-- thứ tự theo hoạt động: nhóm trống theo lúc tạo
update public.conversations set created_at = now() - interval '10 days' where id = :'g2';
insert into public.messages (sender_id, conversation_id, kind, body, created_at) values (:'d', :'bd', 'text', 'cũ', now() - interval '20 days');
update public.conversations set created_at = now() - interval '30 days' where id in (:'bd', :'be', :'bf');
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok((select array_agg(conversation_id order by rn) from (
    select conversation_id, row_number() over () as rn from public.get_conversations()
  ) x where conversation_id in (:'g2', :'bd', :'be')) = array[:'g2', :'bd', :'be']::uuid[], 'nhóm trống theo lúc tạo, giữa các chat có tin');
select public.set_conversation_pin(:'be', true);
select t.ok((select conversation_id from public.get_conversations() limit 1) = :'be', 'ghim → lên đầu dù cũ');
select public.set_conversation_pin(:'be', false);
reset role;
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select conversation_id is null and other_id = :'c' from (select *, row_number() over () as rn from public.get_conversations()) x order by rn desc limit 1), 'bạn chưa nhắn lần nào ở cuối');
reset role;
select t.ok(pg_get_function_result('public.get_conversations()'::regprocedure) =
  'TABLE(conversation_id uuid, is_group boolean, title text, other_id uuid, other_username text, other_avatar_url text, member_count bigint, last_body text, last_kind text, last_image_url text, last_sender_id uuid, last_sender_name text, last_post_id uuid, last_at timestamp with time zone, unread bigint, muted_until timestamp with time zone, pinned_at timestamp with time zone, last_deleted boolean)',
  'get_conversations: 15 cột cũ giữ nguyên + 3 cột mới');
set role anon; set request.jwt.claim.sub = '';
select t.fail('select * from public.get_conversations()', 'permission denied');
select t.fail(format('select public.set_conversation_mute(%L, null)', :'conv'), 'permission denied');
select t.fail(format('select public.set_conversation_pin(%L, true)', :'conv'), 'permission denied');
reset role;

-- =========================================================
\echo '== S5: thu hồi tin nhắn =='
set role authenticated; set request.jwt.claim.sub = :'b';
insert into public.messages (sender_id, conversation_id, kind, body, reply_to) values (:'b', :'conv', 'text', 'ok', :'mm') returning id as rm \gset
select public.set_message_reaction(:'mm', '❤️');
select t.ok((select count(*) from public.notifications where message_id = :'mm' and type = 'mention') = 1, 'b có thông báo nhắc tên');
select t.fail(format('select public.unsend_message(%L)', :'mm'), '^not_sender$');
reset role;
set role authenticated; set request.jwt.claim.sub = :'d';
select t.fail(format('select public.unsend_message(%L)', :'mm'), '^not_sender$');
select t.fail('select public.unsend_message(gen_random_uuid())', '^not_sender$');
reset role;
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok(public.unsend_message(:'mm') is null, 'tin chữ → trả null (không có file cần xoá)');
select t.ok(public.unsend_message(:'mm') is null, 'thu hồi lần 2 → null, không lỗi');
reset role;
set role authenticated; set request.jwt.claim.sub = :'b';
-- F1: app cũ không biết deleted_at → kind text + chữ "Tin nhắn đã thu hồi"
select t.ok((select deleted_at is not null and kind = 'text' and body = 'Tin nhắn đã thu hồi' and image_url is null and post_id is null
  and place_id is null and invite_at is null and mentions = '{}' and not mention_all from public.messages where id = :'mm'), 'nội dung đã xoá: deleted_at, kind text, body "Tin nhắn đã thu hồi"');
select t.ok((select reply_to from public.messages where id = :'rm') = :'mm', 'tin trả lời vẫn trỏ tới tin đã thu hồi');
select t.ok(not exists (select 1 from public.notifications where message_id = :'mm'), 'thông báo nhắc tên đã xoá');
-- F2: cảm xúc của tin thu hồi → emoji null (UPDATE), không xoá dòng
select t.ok(exists (select 1 from public.message_reactions where message_id = :'mm' and user_id = :'b' and emoji is null), 'cảm xúc → emoji null, dòng còn');
select t.ok(not exists (select 1 from public.message_reactions where message_id = :'mm' and emoji is not null), 'không còn cảm xúc hiển thị');
select t.fail(format('select public.set_message_reaction(%L, ''❤️'')', :'mm'), 'message_deleted');
select public.set_message_reaction(:'mm', null);
select t.fail(format('insert into public.messages (sender_id, conversation_id, kind, body, deleted_at) values (%L, %L, ''text'', ''x'', now())', :'b', :'conv'), 'row-level security');
reset role;
select t.fail(format('insert into public.message_reactions (message_id, user_id, conversation_id, emoji) values (%L, %L, %L, ''x'')', :'mm', :'c', :'conv'), 'message_deleted');
-- bảng tính tiền
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.messages (sender_id, conversation_id, kind, body) values (:'a', :'conv', 'bill', 'Lẩu') returning id as mb \gset
insert into public.bill_items (message_id, person_name, user_id, amount, created_by) values (:'mb', 'B', :'b', 100000, :'a');
select t.ok((select count(*) from public.bill_items where message_id = :'mb') = 1, 'có dòng tính tiền');
select public.unsend_message(:'mb');
select t.ok(not exists (select 1 from public.bill_items where message_id = :'mb'), 'dòng tính tiền đã xoá');
select t.fail(format('select public.rename_bill(%L, ''x'')', :'mb'), 'Chỉ người tạo bảng');
select t.fail(format('insert into public.bill_items (message_id, person_name, amount, created_by) values (%L, ''X'', 1000, %L)', :'mb', :'a'), 'row-level security');
-- lời rủ
insert into public.messages (sender_id, conversation_id, kind, body, place_id, invite_at) values (:'a', :'conv', 'invite', 'đi', '10000000-0000-4000-8000-000000000001', now() + interval '1 day') returning id as mi \gset
reset role;
set role authenticated; set request.jwt.claim.sub = :'b';
insert into public.invite_votes (message_id, user_id, choice) values (:'mi', :'b', 'go');
reset role;
set role authenticated; set request.jwt.claim.sub = :'a';
select public.unsend_message(:'mi');
select t.ok((select invite_at is null and place_id is null and kind = 'text' and body = 'Tin nhắn đã thu hồi' from public.messages where id = :'mi'), 'lời rủ: xoá giờ hẹn + quán, thành tin chữ "Tin nhắn đã thu hồi"');
select t.ok((select kind = 'text' and body = 'Tin nhắn đã thu hồi' from public.messages where id = :'mb'), 'bảng tính tiền thu hồi → tin chữ');
reset role;
select t.ok(not exists (select 1 from public.invite_votes where message_id = :'mi'), 'vote đã xoá');
select t.ok(not exists (select 1 from public.notifications where message_id = :'mb'), 'thông báo bill_item đã xoá');
set role authenticated; set request.jwt.claim.sub = :'b';
select t.fail(format('insert into public.invite_votes (message_id, user_id, choice) values (%L, %L, ''go'')', :'mi', :'b'), 'row-level security');
reset role;
-- vòng quay
set role authenticated; set request.jwt.claim.sub = :'a';
select public.create_wheel(:'conv', 'food_spin', 'Ăn gì', '{}') as mw \gset
select public.add_wheel_entry((select id from public.wheel_games where message_id = :'mw'), 'Phở') is not null as added;
select public.unsend_message(:'mw');
reset role;
select t.ok(not exists (select 1 from public.wheel_games where message_id = :'mw'), 'vòng quay đã xoá');
select t.ok((select count(*) from public.wheel_entries) = 0, 'ô vòng quay đã xoá');
select t.ok((select kind = 'text' and body = 'Tin nhắn đã thu hồi' from public.messages where id = :'mw'), 'vòng quay thu hồi → tin chữ');
-- F1: thu hồi ảnh → trả link để app xoá file khỏi Storage
select t.ok(pg_get_function_result('public.unsend_message(uuid)'::regprocedure) = 'text', 'unsend_message trả text');
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.messages (sender_id, conversation_id, kind, image_url) values (:'a', :'conv', 'image', :'base' || '/photos/chat/' || :'a' || '/u1.jpg') returning id as mimg \gset
reset role;
set role authenticated; set request.jwt.claim.sub = :'c';
select public.set_message_reaction(:'mimg', '😮');
reset role;
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok(public.unsend_message(:'mimg') = :'base' || '/photos/chat/' || :'a' || '/u1.jpg', 'ảnh của mình, không tin nào khác dùng → trả link');
select t.ok((select kind = 'text' and body = 'Tin nhắn đã thu hồi' and image_url is null and deleted_at is not null from public.messages where id = :'mimg'), 'ảnh thu hồi: kind text, bỏ link');
select t.ok((select emoji is null from public.message_reactions where message_id = :'mimg' and user_id = :'c'), 'cảm xúc trên ảnh → null');
select t.ok(public.unsend_message(:'mimg') is null, 'thu hồi lần 2 → null');
-- chuyển tiếp ảnh của mình dùng chung file: còn bản khác chưa thu hồi → null; bản cuối → trả link
insert into public.messages (sender_id, conversation_id, kind, image_url) values (:'a', :'conv', 'image', :'base' || '/photos/chat/' || :'a' || '/u2.jpg') returning id as mf1 \gset
insert into public.messages (sender_id, conversation_id, kind, body, image_url) values (:'a', :'dm', 'image', 'fw', :'base' || '/photos/chat/' || :'a' || '/u2.jpg') returning id as mf2 \gset
select t.ok(public.unsend_message(:'mf1') is null, 'còn tin chuyển tiếp dùng cùng file → null');
select t.ok(public.unsend_message(:'mf2') = :'base' || '/photos/chat/' || :'a' || '/u2.jpg', 'bản cuối cùng → trả link');
reset role;
-- link không nằm trong photos/chat/<người gọi>/ → null (dữ liệu cũ / server ghi)
insert into public.messages (sender_id, conversation_id, kind, image_url) values (:'a', :'conv', 'image', 'https://old.example.com/x.jpg') returning id as mold \gset
insert into public.messages (sender_id, conversation_id, kind, image_url) values (:'a', :'conv', 'image', :'base' || '/photos/chat/' || :'b' || '/x.jpg') returning id as mob \gset
insert into public.messages (sender_id, conversation_id, kind, image_url) values (:'a', :'conv', 'image', :'base' || '/photos/' || :'a' || '/post.jpg') returning id as mpost \gset
insert into public.messages (sender_id, conversation_id, kind, image_url) values (:'a', :'conv', 'image', 'https://evil.example.com/storage/v1/object/public/photos/chat/' || :'a' || '/x.jpg') returning id as mevil \gset
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok(public.unsend_message(:'mold') is null, 'link ngoài Storage → null');
select t.ok(public.unsend_message(:'mob') is null, 'ảnh trong thư mục chat của người khác → null');
select t.ok(public.unsend_message(:'mpost') is null, 'không phải thư mục chat → null');
select t.ok(public.unsend_message(:'mevil') is null, 'đúng đường dẫn nhưng sai gốc project → null');
-- tin đã bị báo cáo: giữ file cho quản trị viên xem
insert into public.messages (sender_id, conversation_id, kind, image_url) values (:'a', :'conv', 'image', :'base' || '/photos/chat/' || :'a' || '/u3.jpg') returning id as mrep \gset
reset role;
insert into public.reports (reporter_id, message_id, conversation_id, reason) values (:'c', :'mrep', :'conv', 'spam');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok(public.unsend_message(:'mrep') is null, 'tin đã bị báo cáo → null (giữ ảnh)');
reset role;
select t.ok((select message_snapshot ->> 'image_url' from public.reports where message_id = :'mrep') = :'base' || '/photos/chat/' || :'a' || '/u3.jpg', 'bản chụp báo cáo còn link ảnh');
-- quá 24 giờ
insert into public.messages (sender_id, conversation_id, kind, body, created_at) values (:'a', :'conv', 'text', 'cũ', now() - interval '25 hours') returning id as mo \gset
set role authenticated; set request.jwt.claim.sub = :'a';
select t.fail(format('select public.unsend_message(%L)', :'mo'), '^unsend_window$');
reset role;
-- danh sách trò chuyện + số chưa đọc
set role authenticated; set request.jwt.claim.sub = :'b';
select public.mark_conversation_read(:'be');
select public.count_unread_messages() as unread0 \gset
reset role;
-- cả bài test chạy trong 1 transaction (now() cố định): lùi mốc đã đọc để tin mới tính là chưa đọc
update public.conversation_members set last_read_at = now() - interval '1 minute' where conversation_id = :'be' and user_id = :'b';
set role authenticated; set request.jwt.claim.sub = :'e';
insert into public.messages (sender_id, conversation_id, kind, body, image_url) values (:'e', :'be', 'image', 'xem nè', :'base' || '/photos/chat/' || :'e' || '/1.jpg') returning id as me1 \gset
reset role;
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok(public.count_unread_messages() = :unread0 + 1, 'tin mới: +1 chưa đọc');
select t.ok((select unread = 1 and not last_deleted and last_body = 'xem nè' from public.get_conversations() where conversation_id = :'be'), 'get_conversations: 1 chưa đọc');
-- F6: cuộc trò chuyện đang tắt thông báo không tính vào badge
select public.set_conversation_mute(:'be', now() + interval '1 hour');
select t.ok(public.count_unread_messages() = :unread0, 'tắt thông báo 1 giờ → không tính vào badge');
select t.ok((select unread = 1 from public.get_conversations() where conversation_id = :'be'), 'get_conversations vẫn trả số chưa đọc của từng chat (app làm mờ)');
select public.set_conversation_mute(:'be', 'infinity');
select t.ok(public.count_unread_messages() = :unread0, 'tắt mãi → không tính');
select public.set_conversation_mute(:'be', null);
select t.ok(public.count_unread_messages() = :unread0 + 1, 'bật lại → tính lại');
reset role;
update public.conversation_members set muted_until = now() - interval '1 minute' where conversation_id = :'be' and user_id = :'b';
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok(public.count_unread_messages() = :unread0 + 1, 'mốc tắt đã qua → tính');
reset role;
update public.conversation_members set muted_until = null where conversation_id = :'be' and user_id = :'b';
-- người gửi tắt thông báo chat của chính mình không ảnh hưởng người khác
set role authenticated; set request.jwt.claim.sub = :'e';
select public.set_conversation_mute(:'be', 'infinity');
reset role;
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok(public.count_unread_messages() = :unread0 + 1, 'người kia tắt thông báo → badge của mình không đổi');
reset role;
set role authenticated; set request.jwt.claim.sub = :'e';
select public.set_conversation_mute(:'be', null);
reset role;
set role authenticated; set request.jwt.claim.sub = :'e';
select public.unsend_message(:'me1');
reset role;
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok(public.count_unread_messages() = :unread0, 'tin thu hồi không tính chưa đọc');
select t.ok((select unread = 0 and last_deleted and last_kind = 'text' and last_body = 'Tin nhắn đã thu hồi' and last_image_url is null and last_at is not null from public.get_conversations() where conversation_id = :'be'), 'get_conversations: last_deleted, preview "Tin nhắn đã thu hồi" (app cũ hiện đúng chữ này)');
reset role;
select t.ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages')
  and (select pubupdate from pg_publication where pubname = 'supabase_realtime'), 'messages phát realtime UPDATE');
set role anon; set request.jwt.claim.sub = '';
select t.fail(format('select public.unsend_message(%L)', :'m1'), 'permission denied');
reset role;

-- =========================================================
\echo '== S7: tài khoản nhận tiền =='
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.payout_accounts (user_id, bank_bin, account_no, account_name) values (:'a', '970436', '0123456789', '  NGUYEN   VAN A ')
  on conflict (user_id) do update set bank_bin = excluded.bank_bin, account_no = excluded.account_no, account_name = excluded.account_name;
insert into public.payout_accounts (user_id, bank_bin, account_no, account_name) values (:'a', '970436', '9999', 'NGUYEN VAN A')
  on conflict (user_id) do update set bank_bin = excluded.bank_bin, account_no = excluded.account_no, account_name = excluded.account_name;
select t.ok((select account_no = '9999' and account_name = 'NGUYEN VAN A' from public.payout_accounts where user_id = :'a'), 'upsert của chính mình');
select t.fail(format('insert into public.payout_accounts (user_id, bank_bin, account_no, account_name) values (%L, ''97043'', ''1234'', ''AB'')', :'a'), 'check constraint|duplicate');
reset role;
set role authenticated; set request.jwt.claim.sub = :'b';
select t.fail(format('insert into public.payout_accounts (user_id, bank_bin, account_no, account_name) values (%L, ''97043'', ''1234'', ''AB'')', :'b'), 'check constraint');
select t.fail(format('insert into public.payout_accounts (user_id, bank_bin, account_no, account_name) values (%L, ''970436'', ''12 34'', ''AB'')', :'b'), 'check constraint');
select t.fail(format('insert into public.payout_accounts (user_id, bank_bin, account_no, account_name) values (%L, ''970436'', ''123'', ''AB'')', :'b'), 'check constraint');
select t.fail(format('insert into public.payout_accounts (user_id, bank_bin, account_no, account_name) values (%L, ''970436'', ''1234'', '' A '')', :'b'), 'check constraint');
select t.fail(format('insert into public.payout_accounts (user_id, bank_bin, account_no, account_name) values (%L, ''970436'', ''1234'', %L)', :'b', repeat('A', 51)), 'check constraint');
select t.fail(format('insert into public.payout_accounts (user_id, bank_bin, account_no, account_name) values (%L, ''970436'', ''1234'', ''BB'')', :'a'), 'row-level security');
select t.ok(not exists (select 1 from public.payout_accounts), 'không đọc được tài khoản người khác trực tiếp');
update public.payout_accounts set account_no = '0000' where user_id = :'a';
-- F7: cùng nhóm thôi chưa đủ
select t.ok(not exists (select 1 from public.get_payout_account(:'a')), 'cùng nhóm nhưng chưa có bảng tính tiền nào ghi mình → rỗng');
reset role;
-- a tạo bảng tính tiền trong nhóm, ghi b 1 dòng
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.messages (sender_id, conversation_id, kind, body) values (:'a', :'conv', 'bill', 'Nướng') returning id as pbill \gset
insert into public.bill_items (message_id, person_name, user_id, amount, created_by) values (:'pbill', 'B', :'b', 50000, :'a');
select t.ok((select count(*) from public.get_payout_account(:'a')) = 1, 'của chính mình');
reset role;
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok((select count(*) from public.get_payout_account(:'a')) = 1, 'có dòng trong bảng tính tiền (chưa thu hồi) của a → xem được');
select t.ok((select account_no from public.get_payout_account(:'a')) = '9999', 'không sửa được của người khác');
reset role;
set role authenticated; set request.jwt.claim.sub = :'c';
select t.ok(not exists (select 1 from public.get_payout_account(:'a')), 'cùng nhóm, không có dòng nào trong bảng → rỗng');
-- bảng tính tiền của người khác (b tạo, ghi c) không mở tài khoản của a
reset role;
set role authenticated; set request.jwt.claim.sub = :'b';
insert into public.messages (sender_id, conversation_id, kind, body) values (:'b', :'conv', 'bill', 'Trà sữa') returning id as bbill \gset
insert into public.bill_items (message_id, person_name, user_id, amount, created_by) values (:'bbill', 'C', :'c', 30000, :'b');
reset role;
set role authenticated; set request.jwt.claim.sub = :'c';
select t.ok(not exists (select 1 from public.get_payout_account(:'a')), 'có dòng trong bảng của người khác → không xem được tài khoản a');
-- thành viên tự thêm dòng của mình vào bảng của a → có dòng → xem được (đúng điều kiện F7)
insert into public.bill_items (message_id, person_name, user_id, amount, created_by) values (:'pbill', 'C', :'c', 20000, :'c');
select t.ok((select count(*) from public.get_payout_account(:'a')) = 1, 'có ít nhất 1 dòng trong bảng của a → xem được');
reset role;
-- có dòng nhưng không ở trong cuộc trò chuyện (server ghi) → rỗng
insert into public.bill_items (message_id, person_name, user_id, amount, created_by) values (:'pbill', 'D', :'d', 1000, :'a');
set role authenticated; set request.jwt.claim.sub = :'d';
select t.ok(not exists (select 1 from public.get_payout_account(:'a')), 'có dòng nhưng không ở trong cuộc trò chuyện → rỗng');
reset role;
set role authenticated; set request.jwt.claim.sub = :'h';
select t.ok(not exists (select 1 from public.get_payout_account(:'a')), 'người lạ → rỗng');
reset role;
-- chủ bảng đã rời nhóm → rỗng (nhóm G3: a + c)
set role authenticated; set request.jwt.claim.sub = :'a';
select public.create_group('G3', array[:'c']::uuid[]) as g3 \gset
insert into public.messages (sender_id, conversation_id, kind, body) values (:'a', :'g3', 'bill', 'Cà phê') returning id as g3bill \gset
reset role;
delete from public.bill_items where message_id = :'pbill' and user_id = :'c';
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.bill_items (message_id, person_name, user_id, amount, created_by) values (:'g3bill', 'C', :'c', 25000, :'a');
reset role;
set role authenticated; set request.jwt.claim.sub = :'c';
select t.ok((select count(*) from public.get_payout_account(:'a')) = 1, 'G3: có dòng trong bảng của a → xem được');
reset role;
set role authenticated; set request.jwt.claim.sub = :'a';
select public.remove_group_member(:'g3', :'a');
reset role;
set role authenticated; set request.jwt.claim.sub = :'c';
select t.ok(not exists (select 1 from public.get_payout_account(:'a')), 'chủ bảng đã rời nhóm → rỗng');
reset role;
-- chặn nhau → rỗng
insert into public.blocks (blocker_id, blocked_id) values (:'b', :'a');
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok(not exists (select 1 from public.get_payout_account(:'a')), 'b chặn a → rỗng');
reset role;
delete from public.blocks where blocker_id = :'b' and blocked_id = :'a';
insert into public.blocks (blocker_id, blocked_id) values (:'a', :'b');
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok(not exists (select 1 from public.get_payout_account(:'a')), 'a chặn b → rỗng');
reset role;
delete from public.blocks where blocker_id = :'a' and blocked_id = :'b';
-- bảng đã thu hồi → rỗng
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok((select count(*) from public.get_payout_account(:'a')) = 1, 'bỏ chặn → xem lại được');
reset role;
update public.messages set deleted_at = now() where id = :'pbill';
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok(not exists (select 1 from public.get_payout_account(:'a')), 'bảng tính tiền đã thu hồi → rỗng');
reset role;
update public.messages set deleted_at = null where id = :'pbill';
set role authenticated; set request.jwt.claim.sub = :'a';
select public.unsend_message(:'pbill') is null as unsent_bill;
reset role;
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok(not exists (select 1 from public.get_payout_account(:'a')), 'a thu hồi bảng (xoá cả dòng) → rỗng');
reset role;
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select count(*) from public.get_payout_account(:'a')) = 1, 'của chính mình vẫn xem được');
delete from public.payout_accounts where user_id = :'a';
select t.ok(not exists (select 1 from public.get_payout_account(:'a')), 'xoá của chính mình');
reset role;
set role anon; set request.jwt.claim.sub = '';
select t.fail(format('select * from public.get_payout_account(%L)', :'a'), 'permission denied');
select t.fail('select * from public.payout_accounts', 'permission denied');
reset role;

-- =========================================================
\echo '== S8: bình luận =='
\set pa '20000000-0000-4000-8000-0000000000a1'
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'b';
insert into public.post_comments (post_id, user_id, body) values (:'pa', :'b', 'ngon');
reset role;
select t.ok(t.pushed_to() = array['tok-a-000000'] and t.pushed_bodies() = array['B đã bình luận ảnh của bạn: ngon'], 'push bình luận tới chủ ảnh');
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'a';
insert into public.post_comments (post_id, user_id, body) values (:'pa', :'a', 'cảm ơn');
reset role;
select t.ok(t.pushed_to() = '{}', 'tự bình luận ảnh mình → không push');
select t.ok((select count(*) from public.notifications where user_id = :'a' and type = 'comment') = 1, 'tự bình luận → không thông báo');
update public.profiles set notify_prefs = '{"social": false}' where id = :'a';
truncate t.http_log;
set role authenticated; set request.jwt.claim.sub = :'c';
insert into public.post_comments (post_id, user_id, body) values (:'pa', :'c', 'đi chưa') returning id as cc \gset
reset role;
select t.ok(t.pushed_to() = '{}', 'social tắt → không push bình luận');
update public.profiles set notify_prefs = '{}' where id = :'a';
insert into public.blocks (blocker_id, blocked_id) values (:'b', :'c');
set role authenticated; set request.jwt.claim.sub = :'b';
select t.ok((select count(*) from public.post_comments where post_id = :'pa') = 2, 'không thấy bình luận của người mình chặn');
select t.ok((select n from public.comment_counts(array[:'pa']::uuid[])) = 2, 'comment_counts đếm theo thứ mình thấy');
select t.ok((select count(*) from public.post_comments c join public.profiles p on p.id = c.user_id where c.post_id = :'pa') = 2, 'đọc kèm author:profiles');
select t.ok(not exists (select 1 from public.comment_counts(array['20000000-0000-4000-8000-0000000000a2']::uuid[])), 'ảnh không có bình luận → không có dòng');
delete from public.post_comments where post_id = :'pa' and user_id = :'a';
reset role;
select t.ok((select count(*) from public.post_comments where post_id = :'pa') = 3, 'không xoá được bình luận của người khác dưới ảnh người khác');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select n from public.comment_counts(array[:'pa']::uuid[])) = 3, 'chủ ảnh thấy cả 3');
select t.ok((select count(*) from public.comment_counts(array(select gen_random_uuid() from generate_series(1, 250)) || array[:'pa']::uuid[])) = 0, 'tối đa 200 id (phần dư bỏ qua)');
delete from public.post_comments where id = :'cc';
select t.ok((select n from public.comment_counts(array[:'pa']::uuid[])) = 2, 'chủ ảnh xoá bình luận dưới ảnh mình');
reset role;
set role authenticated; set request.jwt.claim.sub = :'d';
select t.ok(not exists (select 1 from public.comment_counts(array[:'pa']::uuid[])), 'không xem được ảnh → 0');
select t.fail(format('insert into public.post_comments (post_id, user_id, body) values (%L, %L, ''x'')', :'pa', :'d'), 'row-level security');
reset role;
delete from public.blocks where blocker_id = :'b' and blocked_id = :'c';
select t.ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'post_comments'), 'post_comments có realtime');
set role anon; set request.jwt.claim.sub = '';
select t.fail(format('select * from public.comment_counts(array[%L]::uuid[])', :'pa'), 'permission denied');
reset role;

-- =========================================================
\echo '== S9: báo cáo tin nhắn / nhóm =='
set role authenticated; set request.jwt.claim.sub = :'b';
insert into public.reports (reporter_id, message_id, conversation_id, reason) values (:'b', :'m1', :'conv', 'spam');
insert into public.reports (reporter_id, message_id, reason, details) values (:'b', :'m1', 'harassment', 'xin chào');
insert into public.reports (reporter_id, conversation_id, reason) values (:'b', :'conv', 'other');
select t.ok((select count(*) = 2 and bool_and(conversation_id = :'conv' and target_user = :'a' and message_snapshot ->> 'body' = 'xin chào')
  from public.reports where message_id = :'m1'), 'báo cáo tin: tự điền nhóm + người gửi + bản chụp nội dung');
select t.fail(format('insert into public.reports (reporter_id, message_id, conversation_id, reason) values (%L, %L, %L, ''spam'')', :'b', :'m1', :'bd'), 'row-level security');
select t.fail(format('insert into public.reports (reporter_id, reason) values (%L, ''spam'')', :'b'), 'cần có đối tượng');
select t.fail(format('insert into public.reports (reporter_id, message_id, conversation_id, reason) values (%L, %L, %L, ''spam'')', :'a', :'m1', :'conv'), 'row-level security');
reset role;
set role authenticated; set request.jwt.claim.sub = :'d';
select t.fail(format('insert into public.reports (reporter_id, message_id, conversation_id, reason) values (%L, %L, %L, ''spam'')', :'d', :'m1', :'conv'), 'row-level security');
select t.fail(format('insert into public.reports (reporter_id, message_id, reason) values (%L, %L, ''spam'')', :'d', :'m1'), 'row-level security');
select t.fail(format('insert into public.reports (reporter_id, conversation_id, reason) values (%L, %L, ''spam'')', :'d', :'conv'), 'row-level security');
insert into public.reports (reporter_id, target_user, reason) values (:'d', :'a', 'spam');
reset role;
-- tin bị thu hồi sau khi báo cáo: bản chụp còn nguyên
set role authenticated; set request.jwt.claim.sub = :'a';
select public.unsend_message(:'m1');
reset role;
select t.ok((select bool_and(message_snapshot ->> 'body' = 'xin chào') from public.reports where message_id = :'m1'), 'thu hồi sau báo cáo: bản chụp còn');
-- xoá ảnh / nhóm có báo cáo không còn bị chặn bởi ràng buộc cũ
insert into public.reports (reporter_id, post_id, reason) values (:'b', '20000000-0000-4000-8000-0000000000b1', 'spam');
delete from public.posts where id = '20000000-0000-4000-8000-0000000000b1';
select t.ok((select count(*) from public.reports where reporter_id = :'b' and post_id is null and target_user is null
  and comment_id is null and message_id is null and conversation_id is null) = 1, 'xoá ảnh bị báo cáo được (báo cáo còn lại, không còn đối tượng)');
delete from public.conversations where id = :'conv';
select t.ok((select count(*) from public.reports where reporter_id = :'b' and conversation_id is null) = 4, 'xoá nhóm bị báo cáo được');

\echo '== S9: xoá thông báo của mình =='
-- (nhắc đăng món không còn tạo thông báo → thêm vài thông báo cho b và c)
insert into public.notifications (user_id, actor_id, type) values
  (:'b', :'a', 'friend_accepted'), (:'b', :'c', 'friend_accepted'), (:'c', :'a', 'friend_accepted');
set role authenticated; set request.jwt.claim.sub = :'b';
select count(*) as nb0 from public.notifications \gset
select t.ok(:nb0 >= 2, 'b có thông báo');
delete from public.notifications where id in (select id from public.notifications order by created_at limit 2);
select t.ok((select count(*) from public.notifications) = :nb0 - 2, 'xoá nhiều thông báo của mình');
reset role;
select id as na from public.notifications where user_id = :'c' limit 1 \gset
set role authenticated; set request.jwt.claim.sub = :'b';
delete from public.notifications where id = :'na';
reset role;
select t.ok(exists (select 1 from public.notifications where id = :'na'), 'không xoá được thông báo người khác');
select t.ok(exists (select 1 from information_schema.role_table_grants where table_name = 'notifications' and grantee = 'authenticated' and privilege_type = 'DELETE'), 'authenticated có quyền DELETE');

-- =========================================================
\echo '== quyền gọi hàm =='
select t.ok(not has_function_privilege('anon', p.oid, 'execute'), 'anon không gọi được ' || p.proname)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in (
  'get_notify_prefs', 'set_notify_prefs', 'nudge_friend', 'suggest_friends', 'mutual_friends', 'taste_match',
  'friends_activity', 'set_message_reaction', 'unsend_message', 'set_conversation_mute', 'set_conversation_pin',
  'get_conversations', 'get_payout_account', 'comment_counts', 'push_category', 'send_push'
);
select t.ok(has_function_privilege('authenticated', p.oid, 'execute'), 'authenticated gọi được ' || p.proname)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in (
  'get_notify_prefs', 'set_notify_prefs', 'nudge_friend', 'suggest_friends', 'mutual_friends', 'taste_match',
  'friends_activity', 'set_message_reaction', 'unsend_message', 'set_conversation_mute', 'set_conversation_pin',
  'get_conversations', 'get_payout_account', 'comment_counts'
);
select t.ok(not has_function_privilege('authenticated', p.oid, 'execute'), 'authenticated không gọi được ' || p.proname)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('push_category', 'send_push');
select t.ok(not has_table_privilege(r, 'public.nudge_log', priv), r || ' không có quyền ' || priv || ' trên nudge_log')
from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'delete']) priv;
select t.ok(has_table_privilege('authenticated', 'public.message_reactions', 'select')
  and not has_table_privilege('authenticated', 'public.message_reactions', 'insert')
  and not has_table_privilege('authenticated', 'public.message_reactions', 'update')
  and not has_table_privilege('authenticated', 'public.message_reactions', 'delete'), 'message_reactions: app chỉ đọc');
select t.ok(bool_and(p.prosecdef = false or p.proconfig is not null), 'mọi hàm security definer mới đều đặt search_path')
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in (
  'get_notify_prefs', 'set_notify_prefs', 'nudge_friend', 'suggest_friends', 'mutual_friends', 'taste_match',
  'friends_activity', 'set_message_reaction', 'unsend_message', 'set_conversation_mute', 'set_conversation_pin',
  'get_conversations', 'get_payout_account', 'comment_counts', 'push_category', 'send_push', 'trg_push_message',
  'trg_message_reaction_fill', 'trg_check_report_target', 'trg_payout_account_clean', 'trg_posts_no_coords'
);

\echo 'ALL FEATURE TESTS PASSED'
rollback;
