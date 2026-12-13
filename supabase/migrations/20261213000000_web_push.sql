-- Web Push cho bản web / PWA (iOS 16.4+ khi đã "Thêm vào MH chính", Chrome, Edge, Firefox).
-- Chạy SAU 20261212000000_widget.sql. An toàn khi chạy lại.
--
-- send_push() vẫn gửi qua Expo cho app native như cũ, và thêm: nếu người nhận có đăng ký Web Push
-- thì gọi Edge Function "web-push-send" (Expo không gửi được tới trình duyệt).
-- Địa chỉ + mật khẩu của function nằm trong Supabase Vault (không ghi vào git), tạo 1 lần:
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/web-push-send', 'web_push_url');
--   select vault.create_secret('<WEB_PUSH_SECRET trong .env>', 'web_push_secret');

create table if not exists public.web_push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  updated_at timestamptz not null default now()
);
create index if not exists web_push_subscriptions_user_idx on public.web_push_subscriptions (user_id);

-- Bật RLS, không có policy: app chỉ đăng ký / gỡ qua 2 hàm bên dưới
alter table public.web_push_subscriptions enable row level security;

-- Trình duyệt đổi tài khoản → subscription chuyển sang tài khoản mới
create or replace function public.register_web_push(endpoint_url text, p256dh_key text, auth_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
    or endpoint_url is null or char_length(endpoint_url) not between 20 and 1000
    or endpoint_url not like 'https://%'
    or p256dh_key is null or char_length(p256dh_key) not between 40 and 200
    or auth_key is null or char_length(auth_key) not between 10 and 100 then
    return;
  end if;
  insert into public.web_push_subscriptions (endpoint, user_id, p256dh, auth, updated_at)
  values (endpoint_url, auth.uid(), p256dh_key, auth_key, now())
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, updated_at = now();
  -- Mỗi người giữ tối đa 10 trình duyệt gần nhất
  delete from public.web_push_subscriptions w
  where w.user_id = auth.uid()
    and w.endpoint not in (
      select x.endpoint from public.web_push_subscriptions x
      where x.user_id = auth.uid() order by x.updated_at desc limit 10
    );
end;
$$;
grant execute on function public.register_web_push(text, text, text) to authenticated;

create or replace function public.remove_web_push(endpoint_url text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.web_push_subscriptions where endpoint = endpoint_url and user_id = auth.uid();
$$;
grant execute on function public.remove_web_push(text) to authenticated;

-- send_push: Expo (app native) + Web Push (trình duyệt)
create or replace function public.send_push(targets uuid[], title text, body text, payload jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  msgs jsonb;
  fn_url text;
  fn_secret text;
begin
  if targets is null or cardinality(targets) = 0 then return; end if;

  -- 1. App native qua Expo Push API
  select jsonb_agg(jsonb_build_object(
    'to', t.token, 'title', title, 'body', body, 'data', coalesce(payload, '{}'::jsonb),
    'sound', 'default', 'channelId', 'default'
  ))
  into msgs
  from (select token from public.push_tokens where user_id = any(targets) limit 100) t;
  if msgs is not null then
    perform net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
      body := msgs
    );
  end if;

  -- 2. Trình duyệt qua Edge Function web-push-send (chưa cấu hình Vault thì bỏ qua)
  if exists (select 1 from public.web_push_subscriptions where user_id = any(targets)) then
    select decrypted_secret into fn_url from vault.decrypted_secrets where name = 'web_push_url';
    select decrypted_secret into fn_secret from vault.decrypted_secrets where name = 'web_push_secret';
    if fn_url is not null and fn_secret is not null then
      perform net.http_post(
        url := fn_url,
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || fn_secret),
        body := jsonb_build_object(
          'targets', to_jsonb(targets), 'title', title, 'body', body, 'data', coalesce(payload, '{}'::jsonb)
        )
      );
    end if;
  end if;
exception when others then
  -- Push hỏng không bao giờ được làm hỏng việc gửi tin / thông báo
  raise warning 'send_push failed: %', sqlerrm;
end;
$$;
revoke all on function public.send_push(uuid[], text, text, jsonb) from public, anon, authenticated;
