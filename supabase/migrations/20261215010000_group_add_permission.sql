-- Forket: ai được thêm vào nhóm do mức bảo mật của nhóm quyết định (chỉ trưởng nhóm đổi mức này):
--   friends: mỗi người chỉ thêm được bạn bè của chính mình; mutual / open: thêm được cả bạn của thành viên khác.
-- Thêm người KHÔNG được phép → báo lỗi rõ ràng (app hiện popup "Bạn không có quyền thêm người lạ…")
-- thay vì lặng lẽ bỏ qua.
-- Chạy SAU 20261215000000_chat_reply.sql (Supabase Dashboard → SQL Editor). An toàn khi chạy lại.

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
  is_admin boolean;
begin
  if not public.is_member(conv) or not (select is_group from public.conversations where id = conv) then
    raise exception 'Bạn không ở trong nhóm này';
  end if;
  select join_mode into mode from public.conversations where id = conv;
  is_admin := exists (
    select 1 from public.conversation_members
    where conversation_id = conv and user_id = auth.uid() and role = 'admin'
  );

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
    if not ok then
      if is_admin then
        raise exception 'Nhóm đang ở mức bảo mật không cho thêm người này. Đổi mức "Ai vào được nhóm" nếu bạn muốn.';
      end if;
      raise exception 'Bạn không có quyền thêm người lạ vào nhóm. Chỉ bạn bè của bạn mới thêm được (hoặc nhờ trưởng nhóm đổi mức bảo mật).';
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

notify pgrst, 'reload schema';
