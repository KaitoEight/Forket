-- Sửa lỗi: new row for relation "places" violates check constraint "places_tags_check"
-- Ràng buộc cũ (20261112010000) chỉ cho 14 loại cố định → Karaoke, Quán net, Bida, Board game,
-- Quán nhậu, Sinh tố, Nước giải khát bị chặn. Bỏ ràng buộc đó, kiểm tra theo bảng place_tags.
-- Chạy lại nhiều lần không sao.

alter table public.places drop constraint if exists places_tags_check;

create or replace function public.places_validate_tags()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if cardinality(new.tags) > 3 then
    raise exception 'Mỗi quán chọn tối đa 3 loại';
  end if;
  if exists (
    select 1 from unnest(new.tags) t where not exists (select 1 from public.place_tags pt where pt.key = t)
  ) then
    raise exception 'Loại quán không hợp lệ';
  end if;
  return new;
end;
$$;

drop trigger if exists places_validate_tags on public.places;
create trigger places_validate_tags
  before insert or update of tags on public.places
  for each row execute function public.places_validate_tags();
