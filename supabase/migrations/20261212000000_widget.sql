-- Widget màn hình chính (iOS): hiện ảnh mới nhất của bạn bè, tự cập nhật kể cả khi app đang tắt.
-- Chạy SAU 20261210000000_new_post_push.sql.
--
-- Widget không giữ phiên đăng nhập của app (token Supabase hết hạn sau 1 giờ),
-- nên mỗi người có 1 "khoá widget" riêng:
--   • chỉ dùng được cho widget_feed (đọc ảnh mới nhất của bạn bè), không làm được gì khác
--   • app lưu khoá vào App Group để widget đọc; đăng xuất → app gọi revoke_widget_token()

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.widget_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now()
);

-- Không ai đọc / sửa trực tiếp, chỉ qua các hàm bên dưới
alter table public.widget_tokens enable row level security;

-- Lấy (hoặc tạo) khoá widget của tôi
create or replace function public.get_widget_token()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  t text;
begin
  if me is null then
    raise exception 'Chưa đăng nhập';
  end if;
  select token into t from public.widget_tokens where user_id = me;
  if t is null then
    t := encode(extensions.gen_random_bytes(24), 'hex');
    insert into public.widget_tokens (user_id, token) values (me, t)
    on conflict (user_id) do update set token = excluded.token, created_at = now()
    returning token into t;
  end if;
  return t;
end;
$$;

revoke all on function public.get_widget_token() from public, anon;
grant execute on function public.get_widget_token() to authenticated;

-- Đăng xuất: khoá cũ hết dùng được (widget hiện "Mở Forket để đăng nhập")
create or replace function public.revoke_widget_token()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.widget_tokens where user_id = auth.uid();
$$;

revoke all on function public.revoke_widget_token() from public, anon;
grant execute on function public.revoke_widget_token() to authenticated;

-- Widget gọi hàm này bằng anon key + khoá widget. Trả về tối đa `max_items` ảnh mới nhất của bạn bè
-- (không có ảnh bạn bè thì lấy ảnh của chính mình), bỏ qua người đã chặn.
create or replace function public.widget_feed(widget_token text, max_items int default 1)
returns table (
  post_id uuid,
  image_url text,
  caption text,
  dish text,
  place_name text,
  author_name text,
  is_mine boolean,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid;
begin
  if widget_token is null or char_length(widget_token) < 32 then
    return;
  end if;
  select w.user_id into me from public.widget_tokens w where w.token = widget_token;
  if me is null then
    return;
  end if;

  return query
  with friends as (
    select case when f.requester_id = me then f.addressee_id else f.requester_id end as id
    from public.friendships f
    where f.status = 'accepted' and me in (f.requester_id, f.addressee_id)
  ),
  candidates as (
    select p.*, (p.created_by = me) as mine
    from public.posts p
    where p.image_url is not null
      and (
        (p.created_by in (select id from friends) and not public.is_blocked_between(me, p.created_by))
        or p.created_by = me
      )
  )
  select c.id, c.image_url, c.caption, c.dish, pl.name, pr.display_name, c.mine, c.created_at
  from candidates c
  left join public.places pl on pl.id = c.place_id
  left join public.profiles pr on pr.id = c.created_by
  order by c.mine asc, c.created_at desc  -- ảnh bạn bè trước, rồi mới tới ảnh của mình
  limit greatest(1, least(coalesce(max_items, 1), 5));
end;
$$;

revoke all on function public.widget_feed(text, int) from public;
grant execute on function public.widget_feed(text, int) to anon, authenticated;
