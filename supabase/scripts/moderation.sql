-- Forket: xử lý báo cáo vi phạm. Apple yêu cầu xử lý báo cáo trong vòng 24 giờ.
-- Bật thông báo đẩy cho mình khi có báo cáo mới (chạy 1 lần, id lấy ở Authentication → Users):
--   insert into public.app_admins (user_id) values ('<user-id-của-bạn>') on conflict do nothing;

-- 1. Báo cáo chưa xử lý, mới nhất trước
select
  r.id as report_id,
  r.created_at,
  r.reason,
  r.details,                    -- nội dung tin nhắn bị báo cáo (nếu có)
  reporter.username as nguoi_bao_cao,
  target.id as target_user_id,
  target.username as nguoi_bi_bao_cao,
  r.post_id,
  p.image_url,
  p.caption
from public.reports r
left join public.profiles reporter on reporter.id = r.reporter_id
left join public.profiles target on target.id = r.target_user
left join public.posts p on p.id = r.post_id
where r.status = 'open'
order by r.created_at desc;

-- 2. Gỡ 1 ảnh vi phạm
-- delete from public.posts where id = '<post_id>';

-- 3. Khoá tài khoản vi phạm: không đăng nhập lại được, gỡ toàn bộ ảnh của họ
-- update auth.users set banned_until = now() + interval '100 years' where id = '<user_id>';
-- delete from auth.sessions where user_id = '<user_id>';   -- đăng xuất khỏi mọi máy (tối đa 1 giờ sau là hết hạn)
-- delete from public.posts where created_by = '<user_id>';

-- 4. Mở khoá
-- update auth.users set banned_until = null where id = '<user_id>';

-- 5. Đánh dấu đã xử lý ('reviewed' = đã gỡ / khoá, 'dismissed' = không vi phạm)
-- update public.reports set status = 'reviewed' where id = '<report_id>';
