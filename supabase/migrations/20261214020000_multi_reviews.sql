-- Forket: cho phép viết nhiều đánh giá cho cùng một quán (mỗi lần đi một đánh giá), tối đa 10 / người / quán
-- Chạy SAU 20261214010000_group_join_approval.sql (Supabase Dashboard → SQL Editor). An toàn khi chạy lại.

-- Bỏ ràng buộc "mỗi người 1 đánh giá / quán" (tìm theo kiểu ràng buộc để không phụ thuộc vào tên)
do $$
declare
  c text;
begin
  for c in
    select conname from pg_constraint where conrelid = 'public.reviews'::regclass and contype = 'u'
  loop
    execute format('alter table public.reviews drop constraint %I', c);
  end loop;
end $$;

create index if not exists reviews_place_user_idx on public.reviews (place_id, user_id, updated_at desc);

-- Chặn spam: tối đa 10 đánh giá / người / quán
create or replace function public.trg_limit_reviews()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.reviews where place_id = new.place_id and user_id = new.user_id) >= 10 then
    raise exception 'Bạn đã viết tối đa 10 đánh giá cho quán này';
  end if;
  return new;
end;
$$;

drop trigger if exists limit_reviews on public.reviews;
create trigger limit_reviews
  before insert on public.reviews
  for each row execute function public.trg_limit_reviews();
