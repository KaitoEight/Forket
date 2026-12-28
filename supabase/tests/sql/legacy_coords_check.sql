-- After re-running 0300: every legacy post lost its coordinates, nothing else changed; then clean up.
\set ON_ERROR_STOP 1
do $$ begin
  if (select count(*) from public.posts where created_by = '00000000-0000-4000-8000-0000000000bf') <> 1234 then
    raise exception 'FAIL: posts lost';
  end if;
  if exists (select 1 from public.posts where lat is not null or lng is not null) then
    raise exception 'FAIL: posts with coords remain';
  end if;
  if (select count(*) from public.posts where created_by = '00000000-0000-4000-8000-0000000000bf' and image_url like 'https://x/%') <> 1234 then
    raise exception 'FAIL: other columns changed';
  end if;
  raise notice 'ok: 0300 backfill nulled all legacy coordinates (1234 posts kept)';
end $$;
delete from auth.users where id = '00000000-0000-4000-8000-0000000000bf';
select count(*) as leftover_bf_profiles from public.profiles where id = '00000000-0000-4000-8000-0000000000bf';
