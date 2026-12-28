-- Only 20261218000000 applied (0100/0200/0300 skipped): file 0000 must be self-contained.
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;
begin;
create schema m1;
grant usage on schema m1 to authenticated;
create function m1.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if c is not true then raise exception 'ASSERT FAILED: % (got %)', msg, c; end if;
  raise notice 'ok: %', msg;
end $$;
grant execute on all functions in schema m1 to authenticated;
\set a '00000000-0000-4000-8000-0000000000a1'
\set base 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public'
insert into auth.users (id, email, raw_user_meta_data) values (:'a', 'a@t.l', '{"username":"user_a","display_name":"A"}');
set role authenticated; set request.jwt.claim.sub = :'a';
with ins as (
  insert into public.places (name, lat, lng, location, created_by) values ('Quan Mot', 10.77, 106.7, 'POINT(106.7 10.77)', :'a')
  returning id, name, address
) select id as pa from ins \gset
insert into public.posts (created_by, image_url, place_id) values (:'a', :'base' || '/photos/' || :'a' || '/p.jpg', :'pa');
select m1.ok((select count(*) = 1 from public.get_places_in_view(10, 106, 11, 107, 200)), 'get_places_in_view (bản cũ, security invoker) chạy');
select m1.ok((select count(*) = 1 from public.get_places_by_ids(array[:'pa']::uuid[])), 'get_places_by_ids chạy');
select m1.ok((select count(*) = 1 from public.search_places('quan mot', 10.77, 106.7, 20)), 'search_places chạy');
select m1.ok((select count(*) = 1 from (select id, name, created_by from public.places) x), 'chưa ẩn created_by ở file 0000');
select m1.ok((select count(*) = 1 from (select friend_code, discoverable, premium_until from public.profiles where id = :'a') x), 'app cũ đọc được cột riêng của mình');
reset role;
select m1.ok(not (select prosecdef from pg_proc where oid = 'public.get_places_in_view(double precision,double precision,double precision,double precision,integer)'::regprocedure), 'get_places_in_view vẫn là bản cũ (invoker)');
\echo 'FILE 0000 ALONE: PLACE RPCs OK'
rollback;
