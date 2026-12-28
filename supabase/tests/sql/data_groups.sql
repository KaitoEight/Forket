-- Part 2: join approval, notifications retention, push batching / pruning, admin backfill
\set ON_ERROR_STOP 1
create or replace function public.t_assert(cond boolean, msg text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', msg; end if;
  raise notice 'ok: %', msg;
end $$;
grant execute on function public.t_assert(boolean, text) to authenticated;

-- pg_net stand-in that records requests and returns unique ids, plus a response table
create sequence if not exists net.req_seq;
create table if not exists net.calls (id bigint, url text, body jsonb);
create table if not exists net._http_response (id bigint, status_code int, content_type text, headers jsonb, content text, timed_out bool, error_msg text, created timestamptz default now());
create or replace function net.http_post(
  url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{"Content-Type": "application/json"}'::jsonb, timeout_milliseconds integer default 5000
) returns bigint language plpgsql security definer as $$
declare i bigint := nextval('net.req_seq');
begin
  insert into net.calls values (i, url, body);
  return i;
end $$;

-- users: A admin, B member, X blocked by B, Y normal, plus 96 fillers
insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@x', '{"username":"usera","display_name":"A"}'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'b@x', '{"username":"userb","display_name":"B"}'),
  ('aaaaaaaa-0000-0000-0000-000000000005', 'x@x', '{"username":"userx","display_name":"X"}'),
  ('aaaaaaaa-0000-0000-0000-000000000006', 'y@x', '{"username":"usery","display_name":"Y"}'),
  ('aaaaaaaa-0000-0000-0000-000000000007', 'z@x', '{"username":"userz","display_name":"Z"}');
insert into auth.users (id, email, raw_user_meta_data)
select gen_random_uuid(), 'f' || g || '@x', jsonb_build_object('username', 'filler' || g, 'display_name', 'F' || g)
from generate_series(1, 96) g;
insert into public.blocks (blocker_id, blocked_id) values ('aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000005');

-- Open group with approval: A admin, B member
insert into public.conversations (id, is_group, name, join_mode, invite_code, join_requires_approval)
values ('dddddddd-0000-0000-0000-000000000001', true, 'Mở', 'open', 'CODE000001', true);
insert into public.conversation_members (conversation_id, user_id, role) values
  ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'admin'),
  ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'member');

-- X and Y request via link (real RPC)
-- X xin vào trước khi bị B chặn (link đã chặn sẵn người đang chặn nhau với thành viên)
insert into public.group_join_requests (conversation_id, user_id) values ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000005');
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000006';
select * from public.join_group_by_code('CODE000001');
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.t_assert((select count(*) from public.get_join_requests('dddddddd-0000-0000-0000-000000000001')) = 2, 'two pending requests');

-- Approving X (blocked by member B, not by admin) must fail
do $$ begin
  begin
    perform public.resolve_join_request('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000005', true);
    raise exception 'FAIL: approved user blocked by a member';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok: approve blocked user refused (%)', sqlerrm;
  end;
end $$;
select public.t_assert((select count(*) from public.get_join_requests('dddddddd-0000-0000-0000-000000000001')) = 2, 'request kept after refused approval');

-- Turning approval off: Y joins, X does not, queue cleared
select public.set_group_approval('dddddddd-0000-0000-0000-000000000001', false);
reset role;
select public.t_assert(exists (select 1 from public.conversation_members where conversation_id = 'dddddddd-0000-0000-0000-000000000001' and user_id = 'aaaaaaaa-0000-0000-0000-000000000006'), 'Y admitted when approval turned off');
select public.t_assert(not exists (select 1 from public.conversation_members where conversation_id = 'dddddddd-0000-0000-0000-000000000001' and user_id = 'aaaaaaaa-0000-0000-0000-000000000005'), 'X (blocked with member) not admitted');
select public.t_assert(not exists (select 1 from public.group_join_requests where conversation_id = 'dddddddd-0000-0000-0000-000000000001'), 'queue cleared');

-- Cap: fill group to 99 members, re-enable approval, two requests, turn off → only 1 admitted
insert into public.conversation_members (conversation_id, user_id)
select 'dddddddd-0000-0000-0000-000000000001', p.id from public.profiles p where p.username like 'filler%';
select public.t_assert((select count(*) from public.conversation_members where conversation_id = 'dddddddd-0000-0000-0000-000000000001') = 99, '99 members');
update public.conversations set join_requires_approval = true where id = 'dddddddd-0000-0000-0000-000000000001';
insert into public.group_join_requests (conversation_id, user_id, created_at) values
  ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000007', now() - interval '1 min');
insert into auth.users (id, email, raw_user_meta_data) values ('aaaaaaaa-0000-0000-0000-000000000008', 'w@x', '{"username":"userw","display_name":"W"}');
insert into public.group_join_requests (conversation_id, user_id) values ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000008');
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
-- approving W when group would exceed? First approve Z (99 → 100)
select public.resolve_join_request('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000007', true);
do $$ begin
  begin
    perform public.resolve_join_request('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000008', true);
    raise exception 'FAIL: approved past 100';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok: cap enforced on approve (%)', sqlerrm;
  end;
end $$;
-- reject still works
select public.resolve_join_request('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000008', false);
reset role;
select public.t_assert((select count(*) from public.conversation_members where conversation_id = 'dddddddd-0000-0000-0000-000000000001') = 100, 'exactly 100 members');
insert into public.group_join_requests (conversation_id, user_id) values ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000008');
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.set_group_approval('dddddddd-0000-0000-0000-000000000001', false);
reset role;
select public.t_assert((select count(*) from public.conversation_members where conversation_id = 'dddddddd-0000-0000-0000-000000000001') = 100, 'set_group_approval respects cap');

-- Not open anymore → approve refused
update public.conversations set join_mode = 'friends', join_requires_approval = true where id = 'dddddddd-0000-0000-0000-000000000001';
delete from public.conversation_members where conversation_id = 'dddddddd-0000-0000-0000-000000000001' and user_id = 'aaaaaaaa-0000-0000-0000-000000000007';
insert into public.group_join_requests (conversation_id, user_id) values ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000008');
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin
  begin
    perform public.resolve_join_request('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000008', true);
    raise exception 'FAIL: approved into non-open group';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
    raise notice 'ok: not-open approve refused (%)', sqlerrm;
  end;
end $$;
reset role;

-- ---------- Notifications retention ----------
insert into public.notifications (user_id, actor_id, type, created_at, read_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'friend_accepted', now() - interval '100 days', now() - interval '99 days'),
  ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'friend_accepted', now() - interval '10 days', null),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'friend_accepted', now() - interval '100 days', null);
-- the insert itself trims rows older than 90 days for those users
select public.t_assert((select count(*) from public.notifications where created_at < now() - interval '90 days') = 0, 'old notifications trimmed on insert');
select public.t_assert((select count(*) from public.notifications where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' and type = 'friend_accepted') = 1, 'recent notification kept');
-- normal flow through push_notification (as trigger would)
select public.push_notification('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000006', 'friend_request');
select public.t_assert((select count(*) from public.notifications where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' and type = 'friend_request') = 1, 'push_notification still inserts');
-- client: list + mark read + delete own
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.mark_notifications_read(null);
select public.t_assert((select count(*) from public.notifications where read_at is null) = 0, 'mark read works');
delete from public.notifications where type = 'friend_request';
select public.t_assert((select count(*) from public.notifications where type = 'friend_request') = 0, 'delete own notification works');
reset role;

-- ---------- Push batching ----------
delete from net.calls;
-- 3 users × many tokens = 250 tokens, plus one stale token
insert into public.push_tokens (token, user_id, platform, updated_at)
select 'ExponentPushToken[' || u.n || '-' || g || ']', u.id, 'ios', now() - (g || ' seconds')::interval
from (values ('aaaaaaaa-0000-0000-0000-000000000001'::uuid, 'a'), ('aaaaaaaa-0000-0000-0000-000000000002'::uuid, 'b'), ('aaaaaaaa-0000-0000-0000-000000000006'::uuid, 'y')) u(id, n),
     generate_series(1, case when u.n = 'y' then 50 else 100 end) g;
insert into public.push_tokens (token, user_id, platform, updated_at) values ('ExponentPushToken[stale]', 'aaaaaaaa-0000-0000-0000-000000000001', 'ios', now() - interval '120 days');
select public.send_push(array['aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000006']::uuid[], 'T', 'B', '{"type":"x"}');
select public.t_assert((select count(*) from net.calls where url like 'https://exp.host%') = 3, '3 Expo requests for 250 tokens');
select public.t_assert((select array_agg(jsonb_array_length(body) order by id) from net.calls) = array[100, 100, 50], 'batches of 100/100/50');
select public.t_assert((select count(distinct m ->> 'to') from net.calls, jsonb_array_elements(body) m) = 250, 'every live token sent once');
select public.t_assert(not exists (select 1 from public.push_tokens where token = 'ExponentPushToken[stale]'), 'stale token removed');
select public.t_assert((select count(*) from public.push_batches) = 3, 'batches recorded');
select public.t_assert(
  (select (body -> 0 ->> 'to') from net.calls order by id limit 1) = (select token from public.push_tokens order by updated_at desc, token limit 1),
  'most recently used token first');

-- Expo answers: batch 1 says tokens #2 and #5 are DeviceNotRegistered; batch 2 not answered yet
insert into net._http_response (id, status_code, content_type, content)
select c.id, 200, 'application/json',
  jsonb_build_object('data', (
    select jsonb_agg(case when e.ord in (2, 5)
      then jsonb_build_object('status', 'error', 'message', 'not registered', 'details', jsonb_build_object('error', 'DeviceNotRegistered'))
      else jsonb_build_object('status', 'ok', 'id', 'x') end order by e.ord)
    from jsonb_array_elements(c.body) with ordinality e(m, ord)
  ))::text
from net.calls c order by c.id limit 1;
-- batch 3 answered with garbage
insert into net._http_response (id, status_code, content_type, content)
select id, 500, 'text/html', '<html>oops' from net.calls order by id desc limit 1;
create temp table dead as
select e.m ->> 'to' as token from net.calls c, jsonb_array_elements(c.body) with ordinality e(m, ord)
where c.id = (select min(id) from net.calls) and e.ord in (2, 5);
-- one dead token re-registered after the send → must be kept
update public.push_tokens set updated_at = now() + interval '1 second' where token = (select min(token) from dead);
select public.send_push(array['aaaaaaaa-0000-0000-0000-000000000007']::uuid[], 'T', 'B');
select public.t_assert((select count(*) from public.push_tokens where token in (select token from dead)) = 1, 'DeviceNotRegistered token pruned, re-registered one kept');
select public.t_assert((select count(*) from public.push_batches) = 1, 'answered batches consumed, pending one kept');
select public.t_assert((select count(*) from public.push_tokens) = 249, 'other tokens untouched');

-- send_push never throws even if pruning fails
alter table net._http_response rename to _http_response_x;
create view net._http_response as select 1/0 as id, null::text as content;
select public.send_push(array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[], 'T', 'B');
select public.t_assert((select count(*) from net.calls) = 4, 'push still sent when pruning errors');
drop view net._http_response;
alter table net._http_response_x rename to _http_response;

-- ---------- Backfill: group with no admin (re-run migration later) ----------
insert into public.conversations (id, is_group, name) values ('dddddddd-0000-0000-0000-000000000002', true, 'Không trưởng nhóm');
insert into public.conversation_members (conversation_id, user_id, role, joined_at) values
  ('dddddddd-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000002', 'member', now() - interval '2 days'),
  ('dddddddd-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000006', 'member', now() - interval '1 day');
insert into public.conversations (id, is_group, name) values ('dddddddd-0000-0000-0000-000000000003', true, 'Trống');
