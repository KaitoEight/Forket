-- Báo cho bạn bè khi có ảnh check-in mới: vòng lặp chính của app
-- (bạn bè đăng → nhận push → mở app → thả tim / tự đăng).
-- Chạy SAU 20261206000000_payments.sql. Cần 20261114000000_push_notifications.sql (send_push).
--
-- Chống làm phiền: mỗi người đăng chỉ tạo 1 push / 30 phút (đăng 3 ảnh liền = 1 push).
-- Không lưu vào bảng notifications (bảng tin đã là nơi xem ảnh mới).

create or replace function public.trg_push_new_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  who text;
  place_name text;
  body text;
  targets uuid[];
begin
  if new.created_by is null then
    return new;
  end if;

  if exists (
    select 1 from public.posts p
    where p.created_by = new.created_by
      and p.id <> new.id
      and p.created_at > now() - interval '30 minutes'
  ) then
    return new;
  end if;

  select array_agg(x.friend) into targets
  from (
    select case when f.requester_id = new.created_by then f.addressee_id else f.requester_id end as friend
    from public.friendships f
    where f.status = 'accepted'
      and new.created_by in (f.requester_id, f.addressee_id)
  ) x
  where not public.is_blocked_between(new.created_by, x.friend);

  if targets is null then
    return new;
  end if;

  select display_name into who from public.profiles where id = new.created_by;
  if new.place_id is not null then
    select name into place_name from public.places where id = new.place_id;
  end if;

  body := coalesce(who, 'Bạn bè') || case
    when place_name is not null then ' vừa check-in ở ' || place_name
    when new.dish is not null then ' vừa ăn ' || new.dish
    else ' vừa đăng ảnh mới'
  end;

  perform public.send_push(
    targets,
    'Forket',
    body,
    jsonb_build_object('type', 'new_post', 'post_id', new.id, 'actor_id', new.created_by)
  );
  return new;
exception when others then
  -- Push hỏng không bao giờ được làm hỏng việc đăng ảnh
  raise warning 'trg_push_new_post failed: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists push_new_post on public.posts;
create trigger push_new_post
  after insert on public.posts
  for each row execute function public.trg_push_new_post();
