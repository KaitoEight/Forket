-- Forket: nhóm mở có thể bật "trưởng nhóm duyệt trước", gợi ý bạn chung kèm số bạn chung
-- Chạy SAU 20261214000000_privacy_group_modes.sql (Supabase Dashboard → SQL Editor). An toàn khi chạy lại.

-- =========================================================
-- 1. DUYỆT NGƯỜI VÀO NHÓM MỞ
-- =========================================================
alter table public.conversations add column if not exists join_requires_approval boolean not null default false;

create table if not exists public.group_join_requests (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
-- Bật RLS và không tạo policy nào: chỉ truy cập qua các hàm bên dưới
alter table public.group_join_requests enable row level security;

-- Thông báo mới: có người xin vào nhóm
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'friend_request', 'friend_accepted', 'reaction', 'group_added', 'mention', 'mention_all', 'bill_item', 'comment',
  'group_join_request'
));

create or replace function public.notification_push_text(ntype text, who text, payload jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case ntype
    when 'friend_request' then who || ' muốn kết bạn với bạn'
    when 'friend_accepted' then who || ' đã chấp nhận lời mời kết bạn'
    when 'reaction' then who || ' đã thả ' || coalesce(payload ->> 'emoji', '❤️') || ' vào ảnh của bạn'
    when 'group_added' then who || ' đã thêm bạn vào nhóm' || coalesce(' “' || (payload ->> 'name') || '”', '')
    when 'mention' then who || ' đã nhắc đến bạn' || coalesce(': ' || (payload ->> 'preview'), '')
    when 'mention_all' then who || ' đã nhắc mọi người' || coalesce(': ' || (payload ->> 'preview'), '')
    when 'bill_item' then who || ' ghi bạn vào bảng tính tiền'
    when 'comment' then who || ' đã bình luận ảnh của bạn' || coalesce(': ' || (payload ->> 'preview'), '')
    when 'group_join_request' then who || ' xin vào nhóm' || coalesce(' “' || (payload ->> 'name') || '”', '')
    else who || ' có hoạt động mới'
  end;
$$;

-- Trưởng nhóm bật / tắt duyệt trước
create or replace function public.set_group_approval(conv uuid, required boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.conversation_members where conversation_id = conv and user_id = auth.uid() and role = 'admin'
  ) then
    raise exception 'Chỉ trưởng nhóm mới đổi được mục này';
  end if;
  update public.conversations set join_requires_approval = required where id = conv and is_group;
  -- Tắt duyệt → những người đang chờ được vào luôn
  if not required then
    insert into public.conversation_members (conversation_id, user_id)
    select r.conversation_id, r.user_id from public.group_join_requests r where r.conversation_id = conv
    on conflict do nothing;
    delete from public.group_join_requests where conversation_id = conv;
  end if;
end;
$$;
grant execute on function public.set_group_approval(uuid, boolean) to authenticated;

-- Tắt chế độ "open" → huỷ các yêu cầu đang chờ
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
  if new_mode <> 'open' then
    delete from public.group_join_requests where conversation_id = conv;
  end if;
end;
$$;
grant execute on function public.set_group_privacy(uuid, text) to authenticated;

-- Mức bảo mật + mã mời + có duyệt trước không
drop function if exists public.get_group_privacy(uuid);
create function public.get_group_privacy(conv uuid)
returns table (join_mode text, invite_code text, requires_approval boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select c.join_mode, c.invite_code, c.join_requires_approval from public.conversations c
  where c.id = conv and public.is_member(conv);
$$;
grant execute on function public.get_group_privacy(uuid) to authenticated;

-- Xem trước nhóm (kèm: nhóm có duyệt không, tôi đã xin chưa)
drop function if exists public.group_invite_preview(text);
create function public.group_invite_preview(code text)
returns table (
  conversation_id uuid, name text, avatar_url text, member_count bigint,
  already_member boolean, requires_approval boolean, request_pending boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.name, c.avatar_url,
         (select count(*) from public.conversation_members cm where cm.conversation_id = c.id),
         public.is_member(c.id),
         c.join_requires_approval,
         exists (select 1 from public.group_join_requests r where r.conversation_id = c.id and r.user_id = auth.uid())
  from public.conversations c
  where c.invite_code = upper(trim(code)) and c.join_mode = 'open' and c.is_group;
$$;
grant execute on function public.group_invite_preview(text) to authenticated;

-- Vào nhóm bằng link / QR. Trả về 'joined' (vào luôn) hoặc 'pending' (chờ trưởng nhóm duyệt)
drop function if exists public.join_group_by_code(text);
create function public.join_group_by_code(code text)
returns table (status text, conversation_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  conv uuid;
  need boolean;
  gname text;
  admin_id uuid;
begin
  select c.id, c.join_requires_approval, c.name into conv, need, gname from public.conversations c
  where c.invite_code = upper(trim(code)) and c.join_mode = 'open' and c.is_group;
  if conv is null then raise exception 'Link nhóm không còn hiệu lực'; end if;
  if public.is_member(conv) then return query select 'joined'::text, conv; return; end if;
  if (select count(*) from public.conversation_members cm where cm.conversation_id = conv) >= 100 then
    raise exception 'Nhóm đã đủ 100 người';
  end if;
  if exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = conv and public.is_blocked_between(auth.uid(), cm.user_id)
  ) then
    raise exception 'Bạn không vào được nhóm này';
  end if;

  if need then
    insert into public.group_join_requests (conversation_id, user_id) values (conv, auth.uid()) on conflict do nothing;
    if found then
      for admin_id in
        select cm.user_id from public.conversation_members cm where cm.conversation_id = conv and cm.role = 'admin'
      loop
        perform public.push_notification(
          admin_id, auth.uid(), 'group_join_request', null, conv, null, jsonb_build_object('name', gname)
        );
      end loop;
    end if;
    return query select 'pending'::text, conv;
    return;
  end if;

  insert into public.conversation_members (conversation_id, user_id) values (conv, auth.uid()) on conflict do nothing;
  return query select 'joined'::text, conv;
end;
$$;
grant execute on function public.join_group_by_code(text) to authenticated;

-- Người đang chờ duyệt (chỉ trưởng nhóm xem được)
create or replace function public.get_join_requests(conv uuid)
returns table (id uuid, username text, display_name text, avatar_url text, requested_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name, p.avatar_url, r.created_at
  from public.group_join_requests r
  join public.profiles p on p.id = r.user_id
  where r.conversation_id = conv
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = conv and cm.user_id = auth.uid() and cm.role = 'admin'
    )
  order by r.created_at;
$$;
grant execute on function public.get_join_requests(uuid) to authenticated;

-- Trưởng nhóm duyệt / từ chối
create or replace function public.resolve_join_request(conv uuid, requester uuid, approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.conversation_members where conversation_id = conv and user_id = auth.uid() and role = 'admin'
  ) then
    raise exception 'Chỉ trưởng nhóm mới duyệt được';
  end if;
  if not exists (select 1 from public.group_join_requests where conversation_id = conv and user_id = requester) then
    return;
  end if;
  delete from public.group_join_requests where conversation_id = conv and user_id = requester;
  if approve then
    if public.is_blocked_between(auth.uid(), requester) then raise exception 'Không thể thêm người này'; end if;
    insert into public.conversation_members (conversation_id, user_id) values (conv, requester) on conflict do nothing;
  end if;
end;
$$;
grant execute on function public.resolve_join_request(uuid, uuid, boolean) to authenticated;

-- =========================================================
-- 2. GỢI Ý BẠN CHUNG KÈM SỐ BẠN CHUNG
-- =========================================================
drop function if exists public.group_mutual_candidates(uuid);
create function public.group_mutual_candidates(conv uuid)
returns table (id uuid, username text, display_name text, avatar_url text, mutual_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name, p.avatar_url, count(distinct cm.user_id) as mutual_count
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
  group by p.id, p.username, p.display_name, p.avatar_url
  order by mutual_count desc, p.display_name
  limit 100;
$$;
grant execute on function public.group_mutual_candidates(uuid) to authenticated;
