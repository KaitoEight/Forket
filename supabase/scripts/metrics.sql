-- Forket: số liệu sản phẩm. Dán từng khối vào Supabase → SQL Editor rồi chạy.
-- Ngày tính theo giờ Việt Nam. Cần đã chạy 20261203000000_store_readiness.sql (bảng user_days).

-- 1. Người dùng hoạt động: hôm nay (DAU) / 7 ngày (WAU) / 30 ngày (MAU)
--    DAU/MAU > 20% là app được dùng thường xuyên.
with t as (select (now() at time zone 'Asia/Ho_Chi_Minh')::date as today)
select
  count(distinct user_id) filter (where day = t.today) as dau,
  count(distinct user_id) filter (where day > t.today - 7) as wau,
  count(distinct user_id) filter (where day > t.today - 30) as mau,
  round(100.0 * count(distinct user_id) filter (where day = t.today)
        / nullif(count(distinct user_id) filter (where day > t.today - 30), 0), 1) as dau_mau_pct
from public.user_days, t
group by t.today;

-- 2. Giữ chân theo tuần đăng ký: bao nhiêu % người mới còn quay lại
--    d1 = ngày hôm sau · d7 = trong tuần thứ 2 · d30 = trong tuần thứ 5
--    App mạng xã hội bạn bè khoẻ: d1 > 40%, d7 > 20%, d30 > 10%.
with cohort as (
  select u.id, (u.created_at at time zone 'Asia/Ho_Chi_Minh')::date as signup
  from auth.users u
)
select
  date_trunc('week', c.signup)::date as tuan_dang_ky,
  count(*) as nguoi_moi,
  round(100.0 * count(*) filter (where exists (
    select 1 from public.user_days d where d.user_id = c.id and d.day = c.signup + 1)) / count(*), 1) as d1_pct,
  round(100.0 * count(*) filter (where exists (
    select 1 from public.user_days d where d.user_id = c.id and d.day between c.signup + 7 and c.signup + 13)) / count(*), 1) as d7_pct,
  round(100.0 * count(*) filter (where exists (
    select 1 from public.user_days d where d.user_id = c.id and d.day between c.signup + 28 and c.signup + 34)) / count(*), 1) as d30_pct
from cohort c
group by 1
order by 1 desc;

-- 3. Kích hoạt: người dùng có từ 3 bạn trở lên mới thấy app có giá trị (bảng tin có ảnh để xem)
with f as (
  select u.id, count(fr.id) as friends
  from auth.users u
  left join public.friendships fr
    on fr.status = 'accepted' and u.id in (fr.requester_id, fr.addressee_id)
  group by u.id
)
select
  count(*) as tong_nguoi_dung,
  count(*) filter (where friends = 0) as khong_ban,
  count(*) filter (where friends between 1 and 2) as mot_hai_ban,
  count(*) filter (where friends >= 3) as tu_ba_ban,
  round(100.0 * count(*) filter (where friends >= 3) / nullif(count(*), 0), 1) as kich_hoat_pct
from f;

-- 4. Check-in mỗi tuần (hành động chính của app)
select
  date_trunc('week', created_at at time zone 'Asia/Ho_Chi_Minh')::date as tuan,
  count(*) as check_in,
  count(distinct created_by) as nguoi_dang,
  round(count(*)::numeric / nullif(count(distinct created_by), 0), 1) as check_in_moi_nguoi
from public.posts
group by 1
order by 1 desc
limit 12;

-- 5. Chat và lời rủ đi ăn mỗi tuần
select
  date_trunc('week', created_at at time zone 'Asia/Ho_Chi_Minh')::date as tuan,
  count(*) as tin_nhan,
  count(*) filter (where kind = 'invite') as loi_ru,
  count(distinct conversation_id) as cuoc_tro_chuyen
from public.messages
group by 1
order by 1 desc
limit 12;

-- 6. Dung lượng ảnh (gói Supabase miễn phí có 1 GB; gần đầy thì nâng gói Pro)
select
  count(*) as so_file,
  pg_size_pretty(coalesce(sum((metadata ->> 'size')::bigint), 0)) as dung_luong
from storage.objects
where bucket_id = 'photos';

-- 7. Lỗi app trong 7 ngày (gom theo nội dung lỗi, nhiều nhất trước)
select
  message,
  count(*) as so_lan,
  count(distinct user_id) as so_nguoi,
  string_agg(distinct platform, ', ') as nen_tang,
  max(app_version) as phien_ban,
  max(created_at) as gan_nhat
from public.app_errors
where created_at > now() - interval '7 days'
group by message
order by so_lan desc
limit 20;
