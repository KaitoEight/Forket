-- Forket: tuỳ chọn thông báo, nhắc bạn đăng món, gợi ý kết bạn / bạn chung / độ hợp khẩu vị,
-- cảm xúc + thu hồi tin nhắn, tắt thông báo / ghim cuộc trò chuyện, tài khoản nhận tiền,
-- đếm bình luận, báo cáo tin nhắn
-- Chạy SAU 20261218000100_data_perf_fixes.sql (Supabase Dashboard → SQL Editor).
-- An toàn khi chạy lại, theo đúng thứ tự 20261218000000 → 000100 → 000200 (→ 000300 nếu đã chạy file đó).
-- Bản app cũ (v1.2.0) vẫn chạy bình thường sau file này.
--
-- Hàm mới cho app:
--   get_notify_prefs() · set_notify_prefs(prefs, paused_until)
--   nudge_friend(target) (chỉ gửi push, không tạo thông báo trong app)
--   suggest_friends(lim) · mutual_friends(other) · taste_match(other) · friends_activity()
--   set_message_reaction(msg, emoji) · unsend_message(msg) → link ảnh cần xoá khỏi Storage hoặc null
--   set_conversation_mute(conv, until) · set_conversation_pin(conv, pinned) · get_conversations() (thêm 3 cột)
--   get_payout_account(target) · comment_counts(post_ids)
-- Bảng mới: message_reactions (chỉ đọc; emoji null = đã gỡ), payout_accounts (của chính mình), nudge_log (nội bộ)

-- =========================================================
-- 1. TUỲ CHỌN THÔNG BÁO ĐẨY (S1)
--    notify_prefs: {"new_post","social","chat","plans"} → false = tắt (thiếu = bật)
--    notify_paused_until: tạm dừng mọi thông báo đẩy tới mốc này
--    Thông báo trong app (chuông) vẫn tạo như cũ; chỉ push bị lọc trong send_push.
-- =========================================================
alter table public.profiles add column if not exists notify_prefs jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists notify_paused_until timestamptz;
alter table public.profiles drop constraint if exists profiles_notify_prefs_check;
alter table public.profiles add constraint profiles_notify_prefs_check check (jsonb_typeof(notify_prefs) = 'object');

-- Cột riêng tư: không ai đọc / sửa trực tiếp (kể cả chính mình) — chỉ qua 2 hàm bên dưới
revoke select (notify_prefs, notify_paused_until), update (notify_prefs, notify_paused_until)
  on public.profiles from anon, authenticated;

create or replace function public.get_notify_prefs()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'new_post', coalesce(p.notify_prefs -> 'new_post', 'true'::jsonb) <> 'false'::jsonb,
    'social', coalesce(p.notify_prefs -> 'social', 'true'::jsonb) <> 'false'::jsonb,
    'chat', coalesce(p.notify_prefs -> 'chat', 'true'::jsonb) <> 'false'::jsonb,
    'plans', coalesce(p.notify_prefs -> 'plans', 'true'::jsonb) <> 'false'::jsonb,
    'paused_until', case when p.notify_paused_until > now() then to_jsonb(p.notify_paused_until) else 'null'::jsonb end
  )
  from (select auth.uid() as id) me
  left join public.profiles p on p.id = me.id
  where me.id is not null;
$$;
revoke all on function public.get_notify_prefs() from public, anon;
grant execute on function public.get_notify_prefs() to authenticated, service_role;

-- Chỉ giữ 4 khoá boolean (gộp vào giá trị đang có). paused_until null / đã qua = không tạm dừng;
-- 'infinity' hay mốc quá xa được giữ ở tối đa 10 năm để app luôn nhận về chuỗi ISO.
create or replace function public.set_notify_prefs(prefs jsonb, paused_until timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  clean jsonb := '{}'::jsonb;
  k text;
begin
  if me is null then
    raise exception 'Chưa đăng nhập';
  end if;
  if jsonb_typeof(prefs) = 'object' then
    foreach k in array array['new_post', 'social', 'chat', 'plans'] loop
      if jsonb_typeof(prefs -> k) = 'boolean' then
        clean := clean || jsonb_build_object(k, prefs -> k);
      end if;
    end loop;
  end if;

  update public.profiles p
  set notify_prefs = coalesce((
        select jsonb_object_agg(e.key, e.value)
        from jsonb_each(p.notify_prefs) e
        where e.key in ('new_post', 'social', 'chat', 'plans') and jsonb_typeof(e.value) = 'boolean'
      ), '{}'::jsonb) || clean,
      notify_paused_until = case
        when set_notify_prefs.paused_until > now()
          then least(set_notify_prefs.paused_until, now() + interval '10 years')
      end
  where p.id = me;
end;
$$;
revoke all on function public.set_notify_prefs(jsonb, timestamptz) from public, anon;
grant execute on function public.set_notify_prefs(jsonb, timestamptz) to authenticated, service_role;

-- Loại push → nhóm tuỳ chọn (null = luôn gửi, VD: báo cáo cho quản trị viên)
create or replace function public.push_category(payload jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when payload ->> 'type' = 'new_post' then 'new_post'
    when payload ->> 'type' in ('friend_request', 'friend_accepted', 'reaction', 'comment', 'nudge') then 'social'
    when payload ->> 'type' = 'message' then
      case when payload ->> 'kind' in ('invite', 'bill') then 'plans' else 'chat' end
    when payload ->> 'type' in ('mention', 'mention_all', 'group_added', 'group_join_request') then 'chat'
    when payload ->> 'type' in ('bill_item', 'invite', 'plan', 'invite_reminder') then 'plans'
  end;
$$;
revoke all on function public.push_category(jsonb) from public, anon, authenticated;

-- send_push (bản duy nhất trong các file 20261218…): Expo gửi theo lô 100, ghi push_batches để
-- prune_push_tokens (20261218000100) gỡ token chết, Web Push qua Vault như cũ, thêm bước lọc người nhận
create or replace function public.send_push(targets uuid[], title text, body text, payload jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  chunk record;
  msgs jsonb;
  req_id bigint;
  fn_url text;
  fn_secret text;
  cat text;
begin
  if targets is null or cardinality(targets) = 0 then return; end if;

  -- 0a. Tuỳ chọn của người nhận: đang tạm dừng → không gửi gì; tắt nhóm này → bỏ
  cat := public.push_category(payload);
  select array_agg(p.id) into targets
  from public.profiles p
  where p.id = any(targets)
    and (p.notify_paused_until is null or p.notify_paused_until <= now())
    and (cat is null or coalesce(p.notify_prefs -> cat, 'true'::jsonb) <> 'false'::jsonb);
  if targets is null then return; end if;

  -- 0b. Dọn token chết (lỗi ở đây không được chặn việc gửi push)
  begin
    perform public.prune_push_tokens();
    -- Máy không mở app 90 ngày (app làm mới token mỗi lần mở) → coi như không còn dùng
    delete from public.push_tokens
    where user_id = any(targets) and updated_at < now() - interval '90 days';
  exception when others then
    raise warning 'prune push tokens failed: %', sqlerrm;
  end;

  -- 1. App native qua Expo Push API: mỗi request tối đa 100 tin, máy dùng gần đây trước
  for chunk in
    select array_agg(t.token order by t.rn) as toks
    from (
      select pt.token, row_number() over (order by pt.updated_at desc, pt.token) - 1 as rn
      from public.push_tokens pt
      where pt.user_id = any(targets)
      order by pt.updated_at desc, pt.token
      limit 1000
    ) t
    group by t.rn / 100
    order by t.rn / 100
  loop
    select jsonb_agg(jsonb_build_object(
      'to', u.tok, 'title', title, 'body', body, 'data', coalesce(payload, '{}'::jsonb),
      'sound', 'default', 'channelId', 'default'
    ) order by u.ord)
    into msgs
    from unnest(chunk.toks) with ordinality as u(tok, ord);

    req_id := net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
      body := msgs
    );
    if req_id is not null then
      insert into public.push_batches (request_id, tokens) values (req_id, chunk.toks)
      on conflict (request_id) do update set tokens = excluded.tokens, created_at = now();
    end if;
  end loop;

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

-- =========================================================
-- 2. NHẮC BẠN ĐĂNG MÓN (S2)
--    Chỉ gửi push (loại 'nudge', nhóm "social"), KHÔNG tạo dòng notifications:
--    app cũ không biết loại thông báo 'nudge' và hỏng màn Thông báo khi gặp nó.
--    (notifications_type_check giữ nguyên, không có 'nudge')
-- =========================================================
create or replace function public.notification_push_text(ntype text, who text, payload jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case ntype
    when 'friend_request' then who || ' muốn kết bạn với bạn'
    when 'friend_accepted' then who || ' đã chấp nhận lời mời kết bạn'
    when 'reaction' then who || ' đã thả ' || coalesce(payload ->> 'emoji', '❤️') || ' vào ảnh của bạn'
    when 'group_added' then who || ' đã thêm bạn vào nhóm' || coalesce(' “' || (payload ->> 'name') || '”', '')
    when 'mention' then who || ' đã nhắc đến bạn' || coalesce(': ' || (payload ->> 'preview'), '')
    when 'mention_all' then who || ' đã nhắc mọi người' || coalesce(': ' || (payload ->> 'preview'), '')
    when 'bill_item' then who || ' ghi bạn vào bảng tính tiền'
    when 'comment' then who || ' đã bình luận ảnh của bạn' || coalesce(': ' || (payload ->> 'preview'), '')
    when 'group_join_request' then who || ' xin vào nhóm' || coalesce(' “' || (payload ->> 'name') || '”', '')
    when 'nudge' then who || ' nhắc bạn đăng món hôm nay 👀'
    else who || ' có hoạt động mới'
  end;
$$;

-- Lần nhắc gần nhất của từng cặp (người nhắc → người được nhắc). Người nhận xoá thông báo
-- không mở lại được giới hạn. Bật RLS, không policy, không cấp quyền: chỉ nudge_friend dùng.
create table if not exists public.nudge_log (
  sender uuid not null references public.profiles (id) on delete cascade,
  target uuid not null references public.profiles (id) on delete cascade,
  last_at timestamptz not null default now(),
  constraint nudge_log_pkey primary key (sender, target)
);
create index if not exists nudge_log_target_idx on public.nudge_log (target);
alter table public.nudge_log enable row level security;
revoke all on public.nudge_log from anon, authenticated;

-- Tối đa 1 lần / người / 24 giờ.
-- Lỗi: 'not_friends' (chưa kết bạn / chặn nhau / chính mình / target null — báo trước khi ghi gì,
-- app gọi với target null để biết server đã có hàm này chưa), 'nudge_limit'.
create or replace function public.nudge_friend(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  ok boolean;
  who text;
begin
  if me is null or nudge_friend.target is null or nudge_friend.target = me
     or not public.is_friend(nudge_friend.target) or public.is_blocked_between(me, nudge_friend.target) then
    raise exception 'not_friends';
  end if;
  -- Ghi mốc mới chỉ khi lần trước đã quá 24 giờ. 2 lần bấm cùng lúc: lần sau chờ khoá dòng,
  -- thấy mốc vừa ghi → không trả về dòng nào → nudge_limit.
  insert into public.nudge_log as l (sender, target, last_at)
  values (me, nudge_friend.target, now())
  on conflict on constraint nudge_log_pkey do update
    set last_at = excluded.last_at
    where l.last_at <= now() - interval '24 hours'
  returning true into ok;
  if ok is null then
    raise exception 'nudge_limit';
  end if;

  select p.display_name into who from public.profiles p where p.id = me;
  perform public.send_push(
    array[nudge_friend.target],
    'Forket',
    public.notification_push_text('nudge', coalesce(who, 'Ai đó'), '{}'::jsonb),
    jsonb_build_object('type', 'nudge', 'actor_id', me)
  );
end;
$$;
revoke all on function public.nudge_friend(uuid) from public, anon;
grant execute on function public.nudge_friend(uuid) to authenticated;

-- =========================================================
-- 3. GỢI Ý KẾT BẠN, BẠN CHUNG, HỢP KHẨU VỊ, HOẠT ĐỘNG CỦA BẠN BÈ (S3)
-- =========================================================
-- taste_match đọc quán theo người; friends_activity / bạn của bạn dùng các index đã có
-- (posts_created_by_idx, friendships_requester_idx, friendships_addressee_idx, friendships_pair_idx)
create index if not exists reviews_user_place_idx on public.reviews (user_id, place_id);

-- Bạn của bạn bè: bỏ chính mình, người đã có quan hệ (bạn / lời mời) với mình, người chặn nhau,
-- người chỉ cho tìm qua QR. Xếp theo số bạn chung.
create or replace function public.suggest_friends(lim int default 20)
returns table (id uuid, username text, display_name text, avatar_url text, mutual_count int)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select auth.uid() as uid
  ),
  mine as (
    select f.addressee_id as fid from public.friendships f, me
    where f.requester_id = me.uid and f.status = 'accepted'
    union
    select f.requester_id from public.friendships f, me
    where f.addressee_id = me.uid and f.status = 'accepted'
  ),
  fof as (
    select f.addressee_id as cand, m.fid from mine m
    join public.friendships f on f.requester_id = m.fid and f.status = 'accepted'
    union all
    select f.requester_id, m.fid from mine m
    join public.friendships f on f.addressee_id = m.fid and f.status = 'accepted'
  ),
  agg as (
    select x.cand, count(distinct x.fid)::int as n from fof x group by x.cand
  )
  select p.id, p.username, p.display_name, p.avatar_url, a.n
  from agg a
  cross join me
  join public.profiles p on p.id = a.cand
  where a.cand <> me.uid
    and p.discoverable = 'everyone'
    and not exists (
      select 1 from public.friendships x
      where least(x.requester_id, x.addressee_id) = least(me.uid, a.cand)
        and greatest(x.requester_id, x.addressee_id) = greatest(me.uid, a.cand)
    )
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = me.uid and b.blocked_id = a.cand)
         or (b.blocker_id = a.cand and b.blocked_id = me.uid)
    )
  order by a.n desc, p.display_name, p.id
  limit least(greatest(coalesce(lim, 20), 1), 50);
$$;
revoke all on function public.suggest_friends(int) from public, anon;
grant execute on function public.suggest_friends(int) to authenticated;

-- Bạn chung giữa tôi và một người (chỉ lộ bạn bè của chính tôi). Chặn nhau → rỗng.
-- Chỉ trả lời khi người đó đã có quan hệ với tôi (bạn bè / lời mời, chiều nào cũng được) hoặc cho
-- mọi người tìm thấy (discoverable = 'everyone'): không dò được danh sách bạn của người "Chỉ qua QR".
create or replace function public.mutual_friends(other uuid)
returns table (id uuid, username text, display_name text, avatar_url text)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select auth.uid() as uid
  ),
  mine as (
    select f.addressee_id as fid from public.friendships f, me
    where f.requester_id = me.uid and f.status = 'accepted'
    union
    select f.requester_id from public.friendships f, me
    where f.addressee_id = me.uid and f.status = 'accepted'
  ),
  theirs as (
    select f.addressee_id as fid from public.friendships f
    where f.requester_id = other and f.status = 'accepted'
    union
    select f.requester_id from public.friendships f
    where f.addressee_id = other and f.status = 'accepted'
  )
  select p.id, p.username, p.display_name, p.avatar_url
  from mine m
  join theirs t on t.fid = m.fid
  join public.profiles p on p.id = m.fid
  cross join me
  where other is not null
    and other <> me.uid
    and (
      exists (
        select 1 from public.friendships x
        where least(x.requester_id, x.addressee_id) = least(me.uid, other)
          and greatest(x.requester_id, x.addressee_id) = greatest(me.uid, other)
      )
      or exists (select 1 from public.profiles o where o.id = other and o.discoverable = 'everyone')
    )
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = me.uid and b.blocked_id = other)
         or (b.blocker_id = other and b.blocked_id = me.uid)
    )
  order by p.display_name, p.id
  limit 100;
$$;
revoke all on function public.mutual_friends(uuid) from public, anon;
grant execute on function public.mutual_friends(uuid) to authenticated;

-- Độ hợp khẩu vị với 1 người bạn → {"score": 0–100 | null, "shared_places": số quán cả hai đã đến}
--   Quán của 1 người = quán trong ảnh check-in (posts.place_id) + quán đã đánh giá.
--   overlap   = shared / least(số quán của tôi, số quán của bạn)
--   agreement = 1 − trung bình |điểm tôi − điểm bạn| / 4  (trên các quán CẢ HAI đã đánh giá;
--               điểm mỗi người = trung bình các đánh giá của người đó cho quán)
--   score     = round(100 × overlap × (0.7 + 0.3 × agreement)) nếu có quán cùng đánh giá,
--               ngược lại round(100 × overlap)
--   score = null khi: không phải bạn bè / chặn nhau, bạn tắt "chia sẻ hoạt động",
--   hoặc một trong hai có dưới 3 quán. Không phải bạn bè / riêng tư → shared_places = 0.
create or replace function public.taste_match(other uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  n_me int;
  n_other int;
  n_shared int;
  n_rated int;
  avg_diff numeric;
  overlap numeric;
  score int;
begin
  if me is null or other is null or other = me
     or not public.is_friend(other)
     or public.is_blocked_between(me, other)
     or not public.shares_activity(other) then
    return jsonb_build_object('score', null, 'shared_places', 0);
  end if;

  with pl as (
    select po.created_by as uid, po.place_id
    from public.posts po
    where po.created_by in (me, other) and po.place_id is not null
    union
    select r.user_id, r.place_id
    from public.reviews r
    where r.user_id in (me, other)
  )
  select
    count(*) filter (where pl.uid = me),
    count(*) filter (where pl.uid = other),
    (select count(*) from pl a join pl b on b.place_id = a.place_id where a.uid = me and b.uid = other)
  into n_me, n_other, n_shared
  from pl;

  if least(n_me, n_other) < 3 then
    return jsonb_build_object('score', null, 'shared_places', n_shared);
  end if;

  select count(*), avg(abs(ra.v - rb.v))
  into n_rated, avg_diff
  from (
    select r.place_id, avg(r.rating) as v from public.reviews r where r.user_id = me group by r.place_id
  ) ra
  join (
    select r.place_id, avg(r.rating) as v from public.reviews r where r.user_id = other group by r.place_id
  ) rb on rb.place_id = ra.place_id;

  overlap := n_shared::numeric / least(n_me, n_other);
  if n_rated > 0 then
    score := round(100 * overlap * (0.7 + 0.3 * (1 - avg_diff / 4)));
  else
    score := round(100 * overlap);
  end if;
  return jsonb_build_object('score', least(greatest(score, 0), 100), 'shared_places', n_shared);
end;
$$;
revoke all on function public.taste_match(uuid) from public, anon;
grant execute on function public.taste_match(uuid) to authenticated;

-- Mọi người bạn + ảnh mới nhất mình xem được của họ (null khi bạn tắt chia sẻ hoạt động / chặn nhau / chưa đăng).
-- 1 câu truy vấn: mỗi người bạn tra 1 dòng qua posts_created_by_idx.
create or replace function public.friends_activity()
returns table (friend_id uuid, last_post_at timestamptz, last_thumb_url text)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select auth.uid() as uid
  ),
  fr as (
    select f.addressee_id as fid from public.friendships f, me
    where f.requester_id = me.uid and f.status = 'accepted'
    union
    select f.requester_id from public.friendships f, me
    where f.addressee_id = me.uid and f.status = 'accepted'
  ),
  vis as (
    select fr.fid,
      p.share_activity and not exists (
        select 1 from public.blocks b, me
        where (b.blocker_id = me.uid and b.blocked_id = fr.fid)
           or (b.blocker_id = fr.fid and b.blocked_id = me.uid)
      ) as ok
    from fr
    join public.profiles p on p.id = fr.fid
  )
  select v.fid, lp.created_at, lp.thumb
  from vis v
  left join lateral (
    select po.created_at, coalesce(po.thumb_url, po.image_url) as thumb
    from public.posts po
    where v.ok and po.created_by = v.fid
    order by po.created_at desc
    limit 1
  ) lp on true;
$$;
revoke all on function public.friends_activity() from public, anon;
grant execute on function public.friends_activity() to authenticated;

-- =========================================================
-- 4. THU HỒI TIN NHẮN (S5) — cột trước, vì cảm xúc tin nhắn kiểm tra cột này
-- =========================================================
alter table public.messages add column if not exists deleted_at timestamptz;

-- Tin đã thu hồi không còn nội dung → vẫn hợp lệ
alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages add constraint messages_content_check check (
  (body is null or char_length(body) <= 1000)
  and (
    deleted_at is not null
    or image_url is not null
    or kind in ('place', 'invite', 'bill', 'wheel')
    or char_length(trim(coalesce(body, ''))) >= 1
  )
);

-- App không tự gửi được tin "đã thu hồi"
drop policy if exists "members send messages" on public.messages;
create policy "members send messages"
  on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and read_at is null
    and deleted_at is null
    and public.can_send_to(conversation_id)
  );

-- Bảng tính tiền / lời rủ đã thu hồi: không thêm dòng, không vote, không đổi tên được nữa
create or replace function public.can_access_bill(msg uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.messages m
    where m.id = msg and m.kind = 'bill' and m.deleted_at is null and public.is_member(m.conversation_id)
  );
$$;
grant execute on function public.can_access_bill(uuid) to authenticated;

create or replace function public.rename_bill(msg uuid, new_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t text := nullif(trim(coalesce(new_title, '')), '');
begin
  if t is not null and char_length(t) > 60 then
    raise exception 'Tên bảng tối đa 60 ký tự';
  end if;
  update public.messages
  set body = coalesce(t, 'Tính tiền')
  where id = msg and kind = 'bill' and sender_id = auth.uid() and deleted_at is null;
  if not found then
    raise exception 'Chỉ người tạo bảng mới đổi tên được';
  end if;
end;
$$;
grant execute on function public.rename_bill(uuid, text) to authenticated;

drop policy if exists "members vote" on public.invite_votes;
create policy "members vote"
  on public.invite_votes for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.messages m where m.id = message_id and m.kind = 'invite' and m.deleted_at is null)
  );

drop policy if exists "change own vote" on public.invite_votes;
create policy "change own vote"
  on public.invite_votes for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.messages m where m.id = message_id and m.kind = 'invite' and m.deleted_at is null)
  );

-- (count_unread_messages: ở mục 6, sau khi có cột muted_until)

-- =========================================================
-- 5. CẢM XÚC TRÊN TIN NHẮN (S4)
--    Mỗi người 1 cảm xúc / tin. Chỉ đọc trực tiếp; ghi qua set_message_reaction.
--    Gỡ cảm xúc = emoji null (UPDATE), không xoá dòng: sự kiện DELETE của realtime không lọc được
--    theo cuộc trò chuyện và không qua RLS → mọi người đang mở chat đều nhận. App đọc
--    .not('emoji', 'is', null) và chỉ nghe INSERT + UPDATE lọc theo conversation_id.
-- =========================================================
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  emoji text,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table public.message_reactions alter column emoji drop not null;
alter table public.message_reactions drop constraint if exists message_reactions_emoji_check;
alter table public.message_reactions add constraint message_reactions_emoji_check
  check (emoji is null or char_length(emoji) between 1 and 16);
create index if not exists message_reactions_conversation_idx on public.message_reactions (conversation_id);
create index if not exists message_reactions_user_idx on public.message_reactions (user_id);

alter table public.message_reactions enable row level security;
revoke all on public.message_reactions from anon, authenticated;
grant select on public.message_reactions to authenticated;

-- Không lọc emoji null ở đây: realtime kiểm tra policy này với dòng mới, lọc thì app không nhận được
-- sự kiện UPDATE "đã gỡ".
drop policy if exists "members see message reactions" on public.message_reactions;
create policy "members see message reactions"
  on public.message_reactions for select to authenticated
  using (public.is_member(conversation_id));

-- conversation_id luôn lấy từ tin nhắn (bộ lọc realtime 'conversation_id=eq.…' đúng);
-- tin đã thu hồi → chỉ cho gỡ (emoji null), không cho thả
create or replace function public.trg_message_reaction_fill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  conv uuid;
  gone timestamptz;
begin
  select m.conversation_id, m.deleted_at into conv, gone from public.messages m where m.id = new.message_id;
  if conv is null then
    raise exception 'Không tìm thấy tin nhắn';
  end if;
  if gone is not null and new.emoji is not null then
    raise exception 'message_deleted';
  end if;
  new.conversation_id := conv;
  return new;
end;
$$;

drop trigger if exists message_reactions_fill on public.message_reactions;
create trigger message_reactions_fill
  before insert or update on public.message_reactions
  for each row execute function public.trg_message_reaction_fill();

-- emoji null / rỗng → gỡ (emoji = null trên dòng của mình); khác cảm xúc đang có → thay.
-- Thả mới cần gửi được tin vào cuộc trò chuyện.
create or replace function public.set_message_reaction(msg uuid, emoji text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  conv uuid;
  gone timestamptz;
  e text := nullif(btrim(coalesce(set_message_reaction.emoji, '')), '');
begin
  select m.conversation_id, m.deleted_at into conv, gone from public.messages m where m.id = msg;
  if me is null or conv is null or not public.is_member(conv) then
    raise exception 'Không tìm thấy tin nhắn';
  end if;

  if e is null then
    update public.message_reactions r
    set emoji = null, created_at = now()
    where r.message_id = msg and r.user_id = me and r.emoji is not null;
    return;
  end if;

  if gone is not null then
    raise exception 'message_deleted';
  end if;
  if char_length(e) > 16 then
    raise exception 'Cảm xúc không hợp lệ';
  end if;
  if not public.can_send_to(conv) then
    raise exception 'Bạn không gửi được tin vào cuộc trò chuyện này';
  end if;

  insert into public.message_reactions as r (message_id, user_id, conversation_id, emoji, created_at)
  values (msg, me, conv, e, now())
  on conflict (message_id, user_id) do update
    set emoji = excluded.emoji, created_at = excluded.created_at
    where r.emoji is distinct from excluded.emoji;
end;
$$;
revoke all on function public.set_message_reaction(uuid, text) from public, anon;
grant execute on function public.set_message_reaction(uuid, text) to authenticated;

-- Realtime: app nghe INSERT + UPDATE (lọc conversation_id, qua RLS). Không cần replica identity full.
alter table public.message_reactions replica identity default;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reactions'
  ) then
    alter publication supabase_realtime add table public.message_reactions;
  end if;
end $$;

-- Người gửi thu hồi trong 24 giờ. Xoá nội dung + vote, bảng tính tiền, vòng quay, thông báo của tin;
-- cảm xúc của tin → emoji null. Giữ dòng tin (tin trả lời vẫn trỏ tới). Thành viên nhận sự kiện UPDATE
-- (deleted_at có giá trị). Tin thành kind 'text', body 'Tin nhắn đã thu hồi' → app cũ (không biết
-- deleted_at) hiện đúng chữ đó; app mới xét deleted_at trước kind / body.
-- Trả về link ảnh cũ để app xoá file khỏi Storage (bucket photos) — chỉ khi ảnh nằm trong
-- photos/chat/<người gọi>/, không còn tin nào khác (chưa thu hồi) dùng lại link đó (chuyển tiếp ảnh của
-- mình dùng chung file) và tin chưa bị báo cáo (giữ ảnh cho quản trị viên xem). Còn lại → null.
-- Lỗi: 'not_sender' (không phải tin của mình / không có), 'unsend_window' (quá 24 giờ).
-- Đổi kiểu trả về (void → text) → xoá rồi tạo lại.
drop function if exists public.unsend_message(uuid);
create function public.unsend_message(msg uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  sender uuid;
  sent_at timestamptz;
  gone timestamptz;
  old_url text;
begin
  select m.sender_id, m.created_at, m.deleted_at, m.image_url into sender, sent_at, gone, old_url
  from public.messages m where m.id = msg
  for update;
  if sender is null or me is null or sender <> me then
    raise exception 'not_sender';
  end if;
  if gone is not null then
    return null;
  end if;
  if sent_at < now() - interval '24 hours' then
    raise exception 'unsend_window';
  end if;

  update public.message_reactions set emoji = null, created_at = now()
  where message_id = msg and emoji is not null;
  delete from public.invite_votes where message_id = msg;
  delete from public.bill_items where message_id = msg;
  delete from public.wheel_games where message_id = msg; -- wheel_entries xoá theo
  delete from public.notifications where message_id = msg; -- nhắc tên, ghi vào bảng tính tiền

  update public.messages
  set deleted_at = now(),
      kind = 'text',
      body = 'Tin nhắn đã thu hồi',
      image_url = null,
      post_id = null,
      place_id = null,
      place_rating = null,
      invite_at = null,
      mentions = '{}',
      mention_all = false
  where id = msg;

  if old_url is null
     or not public.is_own_storage_url(old_url, 'photos', 'chat/' || me::text)
     or exists (
       select 1 from public.messages m2
       where m2.image_url = old_url and m2.id <> msg and m2.deleted_at is null
     )
     or exists (select 1 from public.reports r where r.message_id = msg) then
    return null;
  end if;
  return old_url;
end;
$$;
revoke all on function public.unsend_message(uuid) from public, anon;
grant execute on function public.unsend_message(uuid) to authenticated;
-- unsend_message tra "còn tin nào dùng link ảnh này không" (chỉ so bằng).
-- Hash, không phải btree: link cũ không giới hạn độ dài, btree từ chối giá trị > ~2,7 KB → cả file hỏng.
create index if not exists messages_image_url_hash_idx on public.messages using hash (image_url)
  where image_url is not null;

-- =========================================================
-- 6. TẮT THÔNG BÁO / GHIM CUỘC TRÒ CHUYỆN (S6)
-- =========================================================
alter table public.conversation_members add column if not exists muted_until timestamptz;
alter table public.conversation_members add column if not exists pinned_at timestamptz;
create index if not exists conversation_members_pinned_idx on public.conversation_members (user_id)
  where pinned_at is not null;

-- Thành viên khác không thấy mình tắt thông báo / ghim nhóm: 2 cột này chỉ đọc qua get_conversations()
revoke select on public.conversation_members from anon, authenticated;
do $$
declare
  cols text;
begin
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position) into cols
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'conversation_members'
    and c.column_name not in ('muted_until', 'pinned_at');
  execute format('grant select (%s) on public.conversation_members to authenticated', cols);
end $$;

-- Số tin chưa đọc (badge tab Tin nhắn + icon app): bỏ tin đã thu hồi và cuộc trò chuyện đang tắt thông báo
create or replace function public.count_unread_messages()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)
  from public.conversation_members cm
  join public.messages m on m.conversation_id = cm.conversation_id
  where cm.user_id = auth.uid()
    and (cm.muted_until is null or cm.muted_until <= now())
    and m.sender_id <> auth.uid()
    and m.created_at > cm.last_read_at
    and m.deleted_at is null;
$$;
grant execute on function public.count_unread_messages() to authenticated;

-- until: null = bật lại thông báo, 'infinity' = tắt mãi mãi, mốc đã qua = bật lại
create or replace function public.set_conversation_mute(conv uuid, until timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversation_members cm
  set muted_until = case when until is null or until <= now() then null else until end
  where cm.conversation_id = conv and cm.user_id = auth.uid();
  if not found then
    raise exception 'Bạn không ở trong cuộc trò chuyện này';
  end if;
end;
$$;
revoke all on function public.set_conversation_mute(uuid, timestamptz) from public, anon;
grant execute on function public.set_conversation_mute(uuid, timestamptz) to authenticated;

-- Tối đa 5 cuộc trò chuyện ghim (lỗi 'pin_limit'). Ghim lại cái đang ghim → giữ nguyên thứ tự.
create or replace function public.set_conversation_pin(conv uuid, pinned boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  is_in boolean;
  cur timestamptz;
begin
  select true, cm.pinned_at into is_in, cur
  from public.conversation_members cm
  where cm.conversation_id = conv and cm.user_id = me;
  if not coalesce(is_in, false) then
    raise exception 'Bạn không ở trong cuộc trò chuyện này';
  end if;

  if not coalesce(pinned, false) then
    update public.conversation_members cm set pinned_at = null
    where cm.conversation_id = conv and cm.user_id = me and cm.pinned_at is not null;
    return;
  end if;

  if cur is not null then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pin:' || me::text, 0));
  if (
    select count(*) from public.conversation_members x where x.user_id = me and x.pinned_at is not null
  ) >= 5 then
    raise exception 'pin_limit';
  end if;
  update public.conversation_members cm set pinned_at = now()
  where cm.conversation_id = conv and cm.user_id = me;
end;
$$;
revoke all on function public.set_conversation_pin(uuid, boolean) from public, anon;
grant execute on function public.set_conversation_pin(uuid, boolean) to authenticated;

-- Danh sách trò chuyện: giữ nguyên 15 cột cũ (tên, kiểu, thứ tự), thêm muted_until, pinned_at, last_deleted.
-- Ghim lên đầu, rồi theo hoạt động mới nhất (nhóm mới chưa có tin: theo lúc tạo nhóm). Tin thu hồi không tính chưa đọc.
-- Đổi kiểu trả về → xoá rồi tạo lại.
drop function if exists public.get_conversations();
create function public.get_conversations()
returns table (
  conversation_id uuid,
  is_group boolean,
  title text,
  other_id uuid,
  other_username text,
  other_avatar_url text,
  member_count bigint,
  last_body text,
  last_kind text,
  last_image_url text,
  last_sender_id uuid,
  last_sender_name text,
  last_post_id uuid,
  last_at timestamptz,
  unread bigint,
  muted_until timestamptz,
  pinned_at timestamptz,
  last_deleted boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select c.id, c.is_group, c.name, c.avatar_url, c.created_at, cm.last_read_at, cm.muted_until, cm.pinned_at
    from public.conversation_members cm
    join public.conversations c on c.id = cm.conversation_id
    where cm.user_id = auth.uid()
  ),
  rows as (
    select
      mi.id as conversation_id,
      mi.is_group,
      case when mi.is_group then mi.name else op.display_name end as title,
      op.id as other_id,
      op.username as other_username,
      case when mi.is_group then mi.avatar_url else op.avatar_url end as other_avatar_url,
      (select count(*) from public.conversation_members x where x.conversation_id = mi.id) as member_count,
      last.body as last_body,
      last.kind as last_kind,
      last.image_url as last_image_url,
      last.sender_id as last_sender_id,
      sp.display_name as last_sender_name,
      last.post_id as last_post_id,
      last.created_at as last_at,
      (select count(*) from public.messages u
        where u.conversation_id = mi.id and u.sender_id <> auth.uid() and u.created_at > mi.last_read_at
          and u.deleted_at is null) as unread,
      mi.muted_until,
      mi.pinned_at,
      coalesce(last.deleted_at is not null, false) as last_deleted,
      coalesce(last.created_at, mi.created_at) as sort_at
    from mine mi
    left join lateral (
      select p.id, p.username, p.display_name, p.avatar_url
      from public.conversation_members o join public.profiles p on p.id = o.user_id
      where not mi.is_group and o.conversation_id = mi.id and o.user_id <> auth.uid()
      limit 1
    ) op on true
    left join lateral (
      select m.body, m.kind, m.image_url, m.sender_id, m.post_id, m.created_at, m.deleted_at
      from public.messages m where m.conversation_id = mi.id
      order by m.created_at desc limit 1
    ) last on true
    left join public.profiles sp on sp.id = last.sender_id
    -- Chat 1-1 với người đã huỷ kết bạn/xoá tài khoản mà chưa từng nhắn → bỏ
    where mi.is_group or op.id is not null
  ),
  friends_without_chat as (
    select
      null::uuid, false, p.display_name, p.id, p.username, p.avatar_url, 2::bigint,
      null::text, null::text, null::text, null::uuid, null::text, null::uuid, null::timestamptz, 0::bigint,
      null::timestamptz, null::timestamptz, false, null::timestamptz
    from public.friendships f
    join public.profiles p on p.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
    where f.status = 'accepted' and auth.uid() in (f.requester_id, f.addressee_id)
      and not exists (select 1 from rows r where r.other_id = p.id)
  ),
  everything as (
    select * from rows
    union all
    select * from friends_without_chat
  )
  select
    e.conversation_id, e.is_group, e.title, e.other_id, e.other_username, e.other_avatar_url, e.member_count,
    e.last_body, e.last_kind, e.last_image_url, e.last_sender_id, e.last_sender_name, e.last_post_id, e.last_at,
    e.unread, e.muted_until, e.pinned_at, e.last_deleted
  from everything e
  order by e.pinned_at desc nulls last, e.sort_at desc nulls last, e.title;
$$;
revoke all on function public.get_conversations() from public, anon;
grant execute on function public.get_conversations() to authenticated;

-- Push tin nhắn: bỏ người đã tắt thông báo cuộc trò chuyện (người được @nhắc vẫn nhận push nhắc tên).
-- Nội dung xem trước giống hệt app (messagePreview).
create or replace function public.trg_push_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  targets uuid[];
  grp record;
  sender_name text;
  preview text;
  title text;
  txt text := btrim(coalesce(new.body, ''));
begin
  if new.deleted_at is not null then
    return new;
  end if;

  select array_agg(cm.user_id)
  into targets
  from public.conversation_members cm
  where cm.conversation_id = new.conversation_id
    and cm.user_id <> new.sender_id
    and (cm.muted_until is null or cm.muted_until <= now())
    and not public.is_blocked_between(new.sender_id, cm.user_id)
    and not new.mention_all
    and not (cm.user_id = any(new.mentions));
  if targets is null then return new; end if;

  select is_group, name into grp from public.conversations where id = new.conversation_id;
  select display_name into sender_name from public.profiles where id = new.sender_id;

  preview := case
    when new.kind = 'bill' then '🧾 ' || coalesce(nullif(txt, ''), 'Bảng tính tiền')
    when new.kind = 'wheel' then '🎡 ' || coalesce(nullif(txt, ''), 'Vòng quay')
    when new.kind = 'invite' then '🍽️ Rủ đi ăn'
    when new.kind = 'place' then '📍 Quán ăn'
    when new.image_url is not null then coalesce('📷 ' || nullif(txt, ''), '📷 Ảnh')
    else txt
  end;
  preview := left(preview, 120);

  if coalesce(grp.is_group, false) then
    title := coalesce(grp.name, 'Nhóm');
    preview := coalesce(sender_name, 'Ai đó') || ': ' || preview;
  else
    title := coalesce(sender_name, 'Forket');
  end if;

  perform public.send_push(
    targets, title, preview,
    jsonb_build_object(
      'type', 'message', 'kind', new.kind,
      'conversation_id', new.conversation_id, 'message_id', new.id
    )
  );
  return new;
exception when others then
  -- Push hỏng không bao giờ được làm hỏng việc gửi tin
  raise warning 'trg_push_message failed: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists push_message on public.messages;
create trigger push_message
  after insert on public.messages
  for each row execute function public.trg_push_message();

-- =========================================================
-- 7. TÀI KHOẢN NHẬN TIỀN (S7) — để bạn chung nhóm chuyển khoản trả tiền bill
-- =========================================================
create table if not exists public.payout_accounts (
  user_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  bank_bin text not null check (bank_bin ~ '^[0-9]{6}$'),
  account_no text not null check (account_no ~ '^[0-9A-Za-z]{4,19}$'),
  account_name text not null check (char_length(account_name) between 2 and 50 and account_name !~ '[[:cntrl:]]'),
  updated_at timestamptz not null default now()
);

alter table public.payout_accounts enable row level security;
revoke all on public.payout_accounts from anon, authenticated;
grant select, insert, update, delete on public.payout_accounts to authenticated;

drop policy if exists "see own payout account" on public.payout_accounts;
create policy "see own payout account"
  on public.payout_accounts for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "add own payout account" on public.payout_accounts;
create policy "add own payout account"
  on public.payout_accounts for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "update own payout account" on public.payout_accounts;
create policy "update own payout account"
  on public.payout_accounts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "delete own payout account" on public.payout_accounts;
create policy "delete own payout account"
  on public.payout_accounts for delete to authenticated using (user_id = (select auth.uid()));

create or replace function public.trg_payout_account_clean()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.bank_bin := btrim(new.bank_bin);
  new.account_no := btrim(new.account_no);
  new.account_name := regexp_replace(btrim(new.account_name), '\s+', ' ', 'g');
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists payout_account_clean on public.payout_accounts;
create trigger payout_account_clean
  before insert or update on public.payout_accounts
  for each row execute function public.trg_payout_account_clean();

-- Của chính mình; hoặc của người tạo 1 bảng tính tiền (chưa thu hồi) mà mình có ít nhất 1 dòng trong đó,
-- trong cuộc trò chuyện cả hai đều còn là thành viên, và không chặn nhau. Còn lại rỗng
-- (cùng nhóm mở bằng link / chat 1-1 cũ với người đã huỷ kết bạn không đủ để xem số tài khoản).
create or replace function public.get_payout_account(target uuid)
returns table (bank_bin text, account_no text, account_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select pa.bank_bin, pa.account_no, pa.account_name
  from public.payout_accounts pa
  where pa.user_id = target
    and auth.uid() is not null
    and (
      target = auth.uid()
      or (
        exists (
          select 1
          from public.messages m
          join public.conversation_members mine
            on mine.conversation_id = m.conversation_id and mine.user_id = auth.uid()
          join public.conversation_members owner
            on owner.conversation_id = m.conversation_id and owner.user_id = target
          where m.sender_id = target
            and m.kind = 'bill'
            and m.deleted_at is null
            and exists (select 1 from public.bill_items bi where bi.message_id = m.id and bi.user_id = auth.uid())
        )
        and not exists (
          select 1 from public.blocks bl
          where (bl.blocker_id = auth.uid() and bl.blocked_id = target)
             or (bl.blocker_id = target and bl.blocked_id = auth.uid())
        )
      )
    );
$$;
revoke all on function public.get_payout_account(uuid) from public, anon;
grant execute on function public.get_payout_account(uuid) to authenticated;

-- =========================================================
-- 8. BÌNH LUẬN ẢNH (S8)
--    Thêm: không thấy bình luận của người đang chặn nhau với mình.
--    Viết (ảnh mình xem được, tên mình) và xoá (của mình / dưới ảnh của mình) giữ nguyên.
--    Push bình luận: push_notification bỏ qua tự bình luận ảnh mình; loại 'comment' thuộc nhóm "social".
-- =========================================================
drop policy if exists "read comments of visible posts" on public.post_comments;
create policy "read comments of visible posts"
  on public.post_comments for select to authenticated
  using (
    exists (select 1 from public.posts p where p.id = post_id)
    and not public.is_blocked_with(user_id)
  );

drop policy if exists "comment on visible posts" on public.post_comments;
create policy "comment on visible posts"
  on public.post_comments for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.posts p where p.id = post_id)
  );

drop policy if exists "delete own or on own post" on public.post_comments;
create policy "delete own or on own post"
  on public.post_comments for delete to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.posts p where p.id = post_id and p.created_by = auth.uid())
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'post_comments'
  ) then
    alter publication supabase_realtime add table public.post_comments;
  end if;
end $$;

-- Số bình luận mình xem được của tối đa 200 ảnh (security invoker → RLS ở trên tự lọc).
-- Ảnh không có bình luận nào thì không có dòng.
create or replace function public.comment_counts(post_ids uuid[])
returns table (post_id uuid, n int)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.post_id, count(*)::int
  from public.post_comments c
  where c.post_id = any ((post_ids)[1:200])
  group by c.post_id;
$$;
revoke all on function public.comment_counts(uuid[]) from public, anon;
grant execute on function public.comment_counts(uuid[]) to authenticated;

-- =========================================================
-- 9. BÁO CÁO TIN NHẮN / NHÓM (S9) + XOÁ THÔNG BÁO CỦA MÌNH
-- =========================================================
alter table public.reports add column if not exists message_id uuid references public.messages (id) on delete set null;
alter table public.reports add column if not exists conversation_id uuid references public.conversations (id) on delete set null;
-- Bản chụp nội dung tin lúc báo cáo (server ghi) — tin bị thu hồi sau đó quản trị viên vẫn xem được
alter table public.reports add column if not exists message_snapshot jsonb;
create index if not exists reports_message_idx on public.reports (message_id) where message_id is not null;
create index if not exists reports_conversation_idx on public.reports (conversation_id) where conversation_id is not null;

-- Ràng buộc "phải có đối tượng" chuyển sang lúc tạo báo cáo: để dạng CHECK thì xoá ảnh / tin / nhóm
-- (khoá ngoại set null) làm hỏng luôn việc xoá đó.
do $$
declare
  c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.reports'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%target_user is not null%'
  loop
    execute format('alter table public.reports drop constraint %I', c);
  end loop;
end $$;

create or replace function public.trg_check_report_target()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  conv uuid;
  sender uuid;
  snap jsonb;
begin
  new.message_snapshot := null;
  if new.message_id is not null then
    select m.conversation_id, m.sender_id,
           jsonb_build_object(
             'sender_id', m.sender_id, 'kind', m.kind, 'body', m.body, 'image_url', m.image_url,
             'created_at', m.created_at, 'deleted_at', m.deleted_at
           )
    into conv, sender, snap
    from public.messages m where m.id = new.message_id;
    new.conversation_id := coalesce(new.conversation_id, conv);
    new.target_user := coalesce(new.target_user, sender);
    new.message_snapshot := snap;
  end if;
  if new.target_user is null and new.post_id is null and new.comment_id is null
     and new.message_id is null and new.conversation_id is null then
    raise exception 'Báo cáo cần có đối tượng';
  end if;
  return new;
end;
$$;

drop trigger if exists check_report_target on public.reports;
create trigger check_report_target
  before insert on public.reports
  for each row execute function public.trg_check_report_target();

-- Báo cáo tin / nhóm: phải đang ở trong cuộc trò chuyện đó, và tin phải thuộc cuộc trò chuyện đó
drop policy if exists "create own report" on public.reports;
create policy "create own report"
  on public.reports for insert to authenticated
  with check (
    reporter_id = auth.uid()
    and (reports.conversation_id is null or public.is_member(reports.conversation_id))
    and (
      reports.message_id is null
      or exists (
        select 1 from public.messages m
        where m.id = reports.message_id and m.conversation_id = reports.conversation_id
      )
    )
  );

create or replace function public.trg_notify_admins_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  admins uuid[];
begin
  select array_agg(user_id) into admins from public.app_admins;
  if admins is null then return new; end if;
  perform public.send_push(
    admins,
    'Có báo cáo mới',
    (case new.reason
       when 'spam' then 'Spam, quảng cáo'
       when 'harassment' then 'Quấy rối, xúc phạm'
       when 'inappropriate' then 'Nội dung không phù hợp'
       else 'Lý do khác'
     end)
    || (case
          when new.message_id is not null then ' · tin nhắn'
          when new.conversation_id is not null then ' · nhóm'
          when new.comment_id is not null then ' · bình luận'
          when new.post_id is not null then ' · ảnh'
          when new.details is not null then ' · tin nhắn'
          else ' · người dùng'
        end),
    jsonb_build_object('type', 'report')
  );
  return new;
exception when others then
  -- Chưa chạy migration push / push lỗi → vẫn lưu báo cáo bình thường
  raise warning 'notify admins failed: %', sqlerrm;
  return new;
end;
$$;

-- Xoá thông báo của chính mình (from('notifications').delete().in('id', ids))
grant select, delete on public.notifications to authenticated;
drop policy if exists "delete own notifications" on public.notifications;
create policy "delete own notifications"
  on public.notifications for delete to authenticated using (user_id = (select auth.uid()));

-- =========================================================
-- 10. ẢNH CHECK-IN KHÔNG LƯU TOẠ ĐỘ MÁY
--     App không gửi posts.lat / lng nữa (vị trí nằm ở quán). Ghi mới (kể cả từ app cũ) luôn thành null.
--     Xoá toạ độ của ảnh cũ: 20261218000300_after_app_update.sql (theo lô, lúc vắng người).
-- =========================================================
create or replace function public.trg_posts_no_coords()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.lat := null;
  new.lng := null;
  return new;
end;
$$;

drop trigger if exists posts_no_coords on public.posts;
create trigger posts_no_coords
  before insert or update of lat, lng on public.posts
  for each row execute function public.trg_posts_no_coords();

notify pgrst, 'reload schema';
