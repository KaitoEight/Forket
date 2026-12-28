\set ON_ERROR_STOP 1
select public.t_assert(
  (select user_id from public.conversation_members where conversation_id = 'dddddddd-0000-0000-0000-000000000002' and role = 'admin') = 'aaaaaaaa-0000-0000-0000-000000000002',
  'backfill: earliest member of admin-less group promoted');
select public.t_assert((select count(*) from public.conversation_members where conversation_id = 'dddddddd-0000-0000-0000-000000000002' and role = 'admin') = 1, 'backfill: exactly one admin');
select public.t_assert(not exists (select 1 from public.conversations where id = 'dddddddd-0000-0000-0000-000000000003'), 'backfill: empty group removed');
select public.t_assert((select count(*) from public.conversation_members where conversation_id = 'dddddddd-0000-0000-0000-000000000001' and role = 'admin') = 1, 'group with admin untouched');

-- sql-5: 0100 was just re-applied AFTER 0200 — the final send_push and "change own vote" must survive
select public.t_assert(
  position('notify_paused_until' in (select prosrc from pg_proc where oid = 'public.send_push(uuid[],text,text,jsonb)'::regprocedure)) > 0
  and position('push_batches' in (select prosrc from pg_proc where oid = 'public.send_push(uuid[],text,text,jsonb)'::regprocedure)) > 0,
  'sql-5: send_push is still the 0200 version (batches + notify prefs) after re-running 0100');
select public.t_assert(
  (select pg_get_expr(polwithcheck, polrelid) from pg_policy where polname = 'change own vote' and polrelid = 'public.invite_votes'::regclass) ~ 'deleted_at IS NULL',
  'sql-5: "change own vote" still blocks unsent invites after re-running 0100');
delete from net.calls;
update public.profiles set notify_paused_until = now() + interval '1 hour' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.send_push(array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[], 'T', 'B', '{"type":"x"}');
select public.t_assert((select count(*) from net.calls) = 0, 'sql-5: paused user still gets no push after re-running 0100');
update public.profiles set notify_paused_until = null where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.send_push(array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[], 'T', 'B', '{"type":"x"}');
select public.t_assert((select count(*) from net.calls) = 1, 'sql-5: un-paused user gets the push (1 batch)');
