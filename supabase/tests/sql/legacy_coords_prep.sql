-- Legacy posts that still carry device coordinates (as written by the old client before 0200's trigger).
-- Committed on purpose: the 0300 re-run must null them in batches.
\set ON_ERROR_STOP 1
insert into auth.users (id, email, raw_user_meta_data)
values ('00000000-0000-4000-8000-0000000000bf', 'bf@t.l', '{"username":"user_bf","display_name":"BF"}');
alter table public.posts disable trigger posts_no_coords;
insert into public.posts (created_by, image_url, lat, lng)
select '00000000-0000-4000-8000-0000000000bf', 'https://x/' || g || '.jpg', 10 + g * 0.0001, case when g % 7 = 0 then null else 106 end
from generate_series(1, 1234) g;
alter table public.posts enable trigger posts_no_coords;
select count(*) as posts_with_coords from public.posts where lat is not null or lng is not null;
