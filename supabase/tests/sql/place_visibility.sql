\set ON_ERROR_STOP 1
\set QUIET 1
-- Quán chỉ hiện với người trong vòng của mình. Chạy trên DB đã có 0000–0200 (hoặc cả 0300).
begin;
create schema t;
grant usage on schema t to authenticated;
create function t.ok(c boolean, msg text) returns void language plpgsql as $$
begin
  if c is not true then raise exception 'ASSERT FAILED: % (got %)', msg, c; end if;
  raise notice 'ok: %', msg;
end $$;
grant execute on all functions in schema t to authenticated;

\set a '00000000-0000-4000-8000-00000000aa01'
\set b '00000000-0000-4000-8000-00000000bb01'
\set s '00000000-0000-4000-8000-00000000cc01'
\set g '00000000-0000-4000-8000-00000000dd01'
\set conv '30000000-0000-4000-8000-000000000001'

insert into auth.users (id, email, raw_user_meta_data) values
  (:'a', 'pa@t.l', '{"username":"pv_a","display_name":"A"}'),
  (:'b', 'pb@t.l', '{"username":"pv_b","display_name":"B"}'),
  (:'s', 'ps@t.l', '{"username":"pv_s","display_name":"S"}'),
  (:'g', 'pg@t.l', '{"username":"pv_g","display_name":"G"}');
-- a-b bạn bè; s người lạ; g chung nhóm chat với a nhưng không kết bạn
insert into public.friendships (requester_id, addressee_id, status) values (:'a', :'b', 'accepted');
insert into public.conversations (id, is_group, name, created_by) values (:'conv', true, 'Nhóm', :'a');
insert into public.conversation_members (conversation_id, user_id) values (:'conv', :'a'), (:'conv', :'g');

-- Mỗi người ghim 1 quán ở cùng khu
set role authenticated; set request.jwt.claim.sub = :'s';
insert into public.places (name, lat, lng, location, created_by)
  values ('Nhà riêng của S', 10.5, 106.5, 'POINT(106.5 10.5)', :'s') returning id as ps \gset
select t.ok((select count(*) = 1 from public.get_nearby_places(10.5, 106.5, 300) where id = :'ps'), 'người ghim thấy quán mình');
set request.jwt.claim.sub = :'b';
insert into public.places (name, lat, lng, location, created_by)
  values ('Quán của B', 10.5005, 106.5, 'POINT(106.5 10.5005)', :'b') returning id as pb \gset
set request.jwt.claim.sub = :'g';
insert into public.places (name, lat, lng, location, created_by)
  values ('Quán của G', 10.501, 106.5, 'POINT(106.5 10.501)', :'g') returning id as pg \gset
set request.jwt.claim.sub = :'a';
insert into public.places (name, lat, lng, location, created_by)
  values ('Quán của A', 10.5002, 106.5002, 'POINT(106.5002 10.5002)', :'a') returning id as pa \gset

-- a: thấy quán mình + bạn bè, không thấy người lạ / người chỉ chung nhóm
select t.ok((select count(*) = 0 from public.get_nearby_places(10.5, 106.5, 300) where id = :'ps'), 'quán người lạ không hiện trong gợi ý quán gần đây');
select t.ok((select count(*) = 0 from public.places where id = :'ps'), 'đọc thẳng bảng places: không thấy quán người lạ');
select t.ok((select count(*) = 1 from public.get_nearby_places(10.5, 106.5, 300) where id = :'pb'), 'quán bạn bè ghim vẫn hiện');
select t.ok((select count(*) = 1 from public.get_nearby_places(10.5, 106.5, 300) where id = :'pa'), 'quán mình ghim vẫn hiện');
select t.ok((select count(*) = 0 from public.places where id = :'pg'), 'người chung nhóm (không phải bạn) ghim: chưa thấy');
-- s: không thấy quán của a / b
set request.jwt.claim.sub = :'s';
select t.ok((select count(*) = 0 from public.get_nearby_places(10.5, 106.5, 300) where id in (:'pa', :'pb')), 'người lạ không thấy quán của a, b');

-- s đăng ảnh ở quán của mình → a vẫn không thấy (s không phải bạn)
reset role;
insert into public.posts (image_url, place_id, created_by) values ('https://x/s.jpg', :'ps', :'s');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select count(*) = 0 from public.places where id = :'ps'), 'ảnh của người lạ không làm lộ quán');
select t.ok((select count(*) = 0 from public.get_places_in_view(10, 106, 11, 107) where id = :'ps'), 'bản đồ: không có quán người lạ');
select t.ok((select count(*) = 0 from public.search_places('nha rieng') where id = :'ps'), 'tìm quán: không có quán người lạ');
select t.ok((select count(*) = 0 from public.get_places_by_ids(array[:'ps']::uuid[])), 'biết id quán người lạ: get_places_by_ids không trả về');

-- g gửi quán của g vào nhóm → a thấy được quán đó (thẻ quán trong chat)
reset role;
insert into public.messages (sender_id, conversation_id, kind, place_id) values (:'g', :'conv', 'place', :'pg');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select count(*) = 1 from public.places where id = :'pg'), 'quán được gửi trong nhóm mình ở: thấy');
select t.ok((select count(*) = 1 from public.get_places_by_ids(array[:'pg']::uuid[])), 'get_places_by_ids: quán gửi trong nhóm mình ở');
select t.ok((select count(*) = 1 and bool_and(m.place_id = :'pg') from public.messages m
  left join public.places p on p.id = m.place_id
  where m.conversation_id = :'conv' and p.name = 'Quán của G'), 'nhúng place:places trong tin nhắn vẫn có tên quán');
-- s không ở nhóm → vẫn không thấy quán của g
set request.jwt.claim.sub = :'s';
select t.ok((select count(*) = 0 from public.places where id = :'pg'), 'ngoài nhóm: không thấy');

-- bạn bè đăng ảnh ở quán của người lạ → a thấy quán đó (ảnh của bạn bè trên bảng tin cần tên quán)
reset role;
insert into public.posts (image_url, place_id, created_by) values ('https://x/b.jpg', :'ps', :'b');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select count(*) = 1 from public.places where id = :'ps'), 'bạn bè có ảnh ở quán → thấy quán');
select t.ok((select count(*) = 1 from public.posts po join public.places p on p.id = po.place_id
  where po.created_by = :'b' and p.name = 'Nhà riêng của S'), 'ảnh của bạn trên bảng tin có tên quán');

-- quán đã lưu vào "Muốn đi" vẫn thấy dù không còn ai trong vòng
reset role;
delete from public.posts where place_id = :'ps' and created_by = :'b';
insert into public.wishlist (user_id, place_id) values (:'a', :'ps');
set role authenticated; set request.jwt.claim.sub = :'a';
select t.ok((select count(*) = 1 from public.places where id = :'ps'), 'quán trong Muốn đi của mình: thấy');
select t.ok((select count(*) = 1 from public.get_places_by_ids(array[:'ps']::uuid[])), 'get_places_by_ids: quán trong Muốn đi');
set request.jwt.claim.sub = :'b';
select t.ok((select count(*) = 0 from public.places where id = :'ps'), 'Muốn đi của người khác không làm lộ quán');

-- thêm quán mới vẫn trả về id, tên (insert ... select)
set request.jwt.claim.sub = :'b';
select t.ok((select count(*) = 1 from public.places where id = :'pb'), 'người ghim đọc lại quán mình');
reset role;
\echo 'PLACES VISIBILITY PASSED'
rollback;
