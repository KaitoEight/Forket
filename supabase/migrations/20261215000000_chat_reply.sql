-- Forket: trả lời (reply) 1 tin nhắn cụ thể trong chat
-- Chạy SAU 20261214030000_place_tags_update.sql (Supabase Dashboard → SQL Editor). An toàn khi chạy lại.

alter table public.messages
  add column if not exists reply_to uuid references public.messages (id) on delete set null;

create index if not exists messages_reply_to_idx on public.messages (reply_to) where reply_to is not null;

-- Chỉ được trả lời tin trong CÙNG cuộc trò chuyện
create or replace function public.messages_check_reply()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.reply_to is not null and not exists (
    select 1 from public.messages m where m.id = new.reply_to and m.conversation_id = new.conversation_id
  ) then
    raise exception 'Tin được trả lời không nằm trong cuộc trò chuyện này';
  end if;
  return new;
end;
$$;

drop trigger if exists messages_check_reply on public.messages;
create trigger messages_check_reply
  before insert on public.messages
  for each row execute function public.messages_check_reply();

notify pgrst, 'reload schema';
