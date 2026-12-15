-- Forket: gắn đánh giá với đúng lần check-in (món) + điểm quán tính theo trung bình mỗi người
-- Chạy SAU 20261214020000_multi_reviews.sql (Supabase Dashboard → SQL Editor). An toàn khi chạy lại.

-- 1) Đánh giá có thể gắn với 1 lần check-in của chính mình ở quán đó
alter table public.reviews
  add column if not exists post_id uuid references public.posts(id) on delete set null;

-- Mỗi lần check-in chỉ có tối đa 1 đánh giá gắn vào
create unique index if not exists reviews_post_uidx on public.reviews (post_id) where post_id is not null;

create or replace function public.trg_check_review_post()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.post_id is null then
    return new;
  end if;
  if not exists (
    select 1 from public.posts p
    where p.id = new.post_id and p.created_by = new.user_id and p.place_id = new.place_id
  ) then
    raise exception 'Món này không phải lần check-in của bạn ở quán này';
  end if;
  return new;
end;
$$;

drop trigger if exists check_review_post on public.reviews;
create trigger check_review_post
  before insert or update of post_id, place_id on public.reviews
  for each row execute function public.trg_check_review_post();

-- 2) Điểm quán = trung bình của "điểm trung bình mỗi người". Một người đi nhiều lần không kéo lệch điểm.
--    review_count vẫn là tổng số đánh giá.
create or replace function public.get_places_in_view(
  min_lat double precision,
  min_lng double precision,
  max_lat double precision,
  max_lng double precision,
  max_results integer default 200
)
returns table (
  id uuid,
  name text,
  address text,
  lat double precision,
  lng double precision,
  post_count bigint,
  cover_url text,
  avg_rating numeric,
  review_count bigint,
  tags text[],
  created_by uuid
)
language sql
stable
as $$
  select
    p.id, p.name, p.address, p.lat::double precision, p.lng::double precision,
    coalesce(stats.post_count, 0), latest.cover_url, rv.avg_rating, coalesce(rv.review_count, 0),
    p.tags, p.created_by
  from public.places p
  left join lateral (
    select count(*) as post_count from public.posts po where po.place_id = p.id
  ) stats on true
  left join lateral (
    select coalesce(po.thumb_url, po.image_url) as cover_url
    from public.posts po where po.place_id = p.id
    order by po.created_at desc limit 1
  ) latest on true
  left join lateral (
    select round(avg(u.user_avg), 1) as avg_rating, sum(u.cnt)::bigint as review_count
    from (
      select avg(r.rating) as user_avg, count(*) as cnt
      from public.reviews r where r.place_id = p.id
      group by r.user_id
    ) u
  ) rv on true
  where p.lat between min_lat and max_lat
    and p.lng between min_lng and max_lng
    and (coalesce(stats.post_count, 0) > 0 or coalesce(rv.review_count, 0) > 0)
  order by stats.post_count desc nulls last
  limit least(max_results, 500);
$$;

grant execute on function public.get_places_in_view(
  double precision, double precision, double precision, double precision, integer
) to authenticated;

create or replace function public.get_places_by_ids(ids uuid[])
returns table (
  id uuid, name text, address text, lat double precision, lng double precision,
  post_count bigint, cover_url text, avg_rating numeric, review_count bigint,
  tags text[], created_by uuid
)
language sql
stable
as $$
  select
    p.id, p.name, p.address, p.lat::double precision, p.lng::double precision,
    coalesce(stats.post_count, 0), latest.cover_url, rv.avg_rating, coalesce(rv.review_count, 0),
    p.tags, p.created_by
  from public.places p
  left join lateral (
    select count(*) as post_count from public.posts po where po.place_id = p.id
  ) stats on true
  left join lateral (
    select coalesce(po.thumb_url, po.image_url) as cover_url
    from public.posts po where po.place_id = p.id
    order by po.created_at desc limit 1
  ) latest on true
  left join lateral (
    select round(avg(u.user_avg), 1) as avg_rating, sum(u.cnt)::bigint as review_count
    from (
      select avg(r.rating) as user_avg, count(*) as cnt
      from public.reviews r where r.place_id = p.id
      group by r.user_id
    ) u
  ) rv on true
  where p.id = any(ids)
  limit 500;
$$;

grant execute on function public.get_places_by_ids(uuid[]) to authenticated;

notify pgrst, 'reload schema';
