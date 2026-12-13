-- Forket: siết riêng tư (đánh giá chỉ của bạn bè), 3 mức bảo mật nhóm chat (link / QR), đánh giá đính kèm khi chia sẻ quán
-- Chạy SAU 20261213000000_web_push.sql (Supabase Dashboard → SQL Editor). An toàn khi chạy lại.

-- =========================================================
-- 1. ĐÁNH GIÁ: chỉ của mình + bạn bè đang chia sẻ hoạt động
--    (trước đây ai đang chia sẻ cũng đọc được → người lạ cùng nhóm chat thấy đánh giá và quán của nhau)
--    Điểm sao + quán trên bản đồ tự lọc theo chính sách này nên cũng chỉ tính mình + bạn bè.
-- =========================================================
drop policy if exists "reviews readable by signed-in users" on public.reviews;
create policy "reviews readable by signed-in users"
  on public.reviews for select to authenticated
  using (
    user_id = auth.uid()
    or (
      public.is_friend(user_id)
      and public.shares_activity(user_id)
      and not public.is_blocked_between(auth.uid(), user_id)
    )
  );

-- =========================================================
-- 2. CARD QUÁN TRONG CHAT: đính kèm đánh giá của người gửi (chủ động chia sẻ → người nhận xem được dù không là bạn bè)
-- =========================================================
alter table public.messages add column if not exists place_rating smallint
  check (place_rating is null or place_rating between 1 and 5);

-- =========================================================
-- 3. BẢO MẬT NHÓM: 3 mức + link / QR cho người lạ
--    friends = chỉ thêm bạn bè của người thêm (mặc định, giống trước đây)
--    mutual  = thêm cả bạn của các thành viên khác (bạn chung)
--    open    = như "mutual" + người lạ vào được bằng link / QR
-- =========================================================
alter table public.conversations add column if not exists join_mode text not null default 'friends'
  check (join_mode in ('friends', 'mutual', 'open'));
alter table public.conversations add column if not exists invite_code text;
create unique index if not exists conversations_invite_code_key on public.conversations (invite_code)
  where invite_code is not null;

-- a và b có là bạn bè không (không phụ thuộc người đang đăng nhập)
create or replace function public.are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = a and f.addressee_id = b) or (f.requester_id = b and f.addressee_id = a))
  );
$$;

-- Thêm thành viên theo mức bảo mật của nhóm
create or replace function public.add_group_members(conv uuid, member_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  m uuid;
  mode text;
  added integer := 0;
  ok boolean;
begin
  if not public.is_member(conv) or not (select is_group from public.conversations where id = conv) then
    raise exception 'Bạn không ở trong nhóm này';
  end if;
  select join_mode into mode from public.conversations where id = conv;
  foreach m in array coalesce(member_ids, '{}') loop
    if public.is_blocked_between(auth.uid(), m) then continue; end if;
    ok := public.is_friend(m);
    if not ok and mode in ('mutual', 'open') then
      -- bạn chung: m là bạn của một thành viên đang ở trong nhóm
      ok := exists (
        select 1 from public.conversation_members cm
        where cm.conversation_id = conv and public.are_friends(cm.user_id, m)
      );
    end if;
    if ok then
      insert into public.conversation_members (conversation_id, user_id) values (conv, m) on conflict do nothing;
      if found then added := added + 1; end if;
    end if;
  end loop;
  return added;
end;
$$;
grant execute on function public.add_group_members(uuid, uuid[]) to authenticated;

-- Trưởng nhóm đổi mức bảo mật. Tắt "open" thì link / QR cũ hết hiệu lực.
create or replace function public.set_group_privacy(conv uuid, new_mode text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new_mode not in ('friends', 'mutual', 'open') then raise exception 'Mức bảo mật không hợp lệ'; end if;
  if not exists (
    select 1 from public.conversation_members where conversation_id = conv and user_id = auth.uid() and role = 'admin'
  ) then
    raise exception 'Chỉ trưởng nhóm mới đổi được bảo mật nhóm';
  end if;
  update public.conversations
  set join_mode = new_mode,
      invite_code = case when new_mode = 'open' then coalesce(invite_code, upper(substr(md5(gen_random_uuid()::text), 1, 10))) else null end
  where id = conv and is_group;
end;
$$;
grant execute on function public.set_group_privacy(uuid, text) to authenticated;

-- Mức bảo mật + mã mời của nhóm (mã chỉ có khi nhóm ở mức "open")
create or replace function public.get_group_privacy(conv uuid)
returns table (join_mode text, invite_code text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.join_mode, c.invite_code from public.conversations c
  where c.id = conv and public.is_member(conv);
$$;
grant execute on function public.get_group_privacy(uuid) to authenticated;

-- Trưởng nhóm tạo mã mới (link / QR cũ không dùng được nữa)
create or replace function public.reset_group_invite(conv uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  code text := upper(substr(md5(gen_random_uuid()::text), 1, 10));
begin
  if not exists (
    select 1 from public.conversation_members where conversation_id = conv and user_id = auth.uid() and role = 'admin'
  ) then
    raise exception 'Chỉ trưởng nhóm mới đổi được mã mời';
  end if;
  update public.conversations set invite_code = code where id = conv and is_group and join_mode = 'open';
  if not found then raise exception 'Hãy bật chế độ "Mở" trước'; end if;
  return code;
end;
$$;
grant execute on function public.reset_group_invite(uuid) to authenticated;

-- Xem trước nhóm trước khi vào (cho người chưa là thành viên)
create or replace function public.group_invite_preview(code text)
returns table (conversation_id uuid, name text, avatar_url text, member_count bigint, already_member boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.name, c.avatar_url,
         (select count(*) from public.conversation_members cm where cm.conversation_id = c.id),
         public.is_member(c.id)
  from public.conversations c
  where c.invite_code = upper(trim(code)) and c.join_mode = 'open' and c.is_group;
$$;
grant execute on function public.group_invite_preview(text) to authenticated;

-- Vào nhóm bằng link / QR (chỉ nhóm đang ở mức "open", tối đa 100 người, không vào được nếu bị chặn với ai trong nhóm)
create or replace function public.join_group_by_code(code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  conv uuid;
begin
  select id into conv from public.conversations
  where invite_code = upper(trim(code)) and join_mode = 'open' and is_group;
  if conv is null then raise exception 'Link nhóm không còn hiệu lực'; end if;
  if public.is_member(conv) then return conv; end if;
  if (select count(*) from public.conversation_members where conversation_id = conv) >= 100 then
    raise exception 'Nhóm đã đủ 100 người';
  end if;
  if exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = conv and public.is_blocked_between(auth.uid(), cm.user_id)
  ) then
    raise exception 'Bạn không vào được nhóm này';
  end if;
  insert into public.conversation_members (conversation_id, user_id) values (conv, auth.uid()) on conflict do nothing;
  return conv;
end;
$$;
grant execute on function public.join_group_by_code(text) to authenticated;

-- Gợi ý người có thể thêm ở mức "mutual" / "open": bạn của các thành viên khác (chưa vào nhóm, không chặn nhau)
create or replace function public.group_mutual_candidates(conv uuid)
returns table (id uuid, username text, display_name text, avatar_url text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct p.id, p.username, p.display_name, p.avatar_url
  from public.conversation_members cm
  join public.friendships f
    on f.status = 'accepted' and (f.requester_id = cm.user_id or f.addressee_id = cm.user_id)
  join public.profiles p
    on p.id = case when f.requester_id = cm.user_id then f.addressee_id else f.requester_id end
  where public.is_member(conv)
    and cm.conversation_id = conv
    and (select join_mode from public.conversations where id = conv) in ('mutual', 'open')
    and p.id <> auth.uid()
    and not exists (select 1 from public.conversation_members x where x.conversation_id = conv and x.user_id = p.id)
    and not public.is_blocked_between(auth.uid(), p.id)
  limit 100;
$$;
grant execute on function public.group_mutual_candidates(uuid) to authenticated;
