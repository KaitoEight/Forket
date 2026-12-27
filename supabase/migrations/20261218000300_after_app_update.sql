-- Forket: bước 2 của bản cập nhật bảo mật — CHỈ CHẠY KHI BẢN APP MỚI ĐÃ TỚI MỌI NGƯỜI
-- (web đã lên bản mới và bản cập nhật OTA đã tới hết các máy Android v1.2.0, khoảng 2 tuần sau khi chạy
--  20261218000000 / 000100 / 000200). Chạy sớm thì bản app cũ hỏng:
--   • app cũ đọc thẳng discoverable / friend_code / premium_until của chính mình → mất hồ sơ, mã QR,
--     cài đặt riêng tư và Premium
--   • bản đồ / bảng tin của app cũ nghe realtime bảng places → không còn cập nhật trực tiếp
-- Chạy SAU 20261218000200_social_features.sql (Supabase Dashboard → SQL Editor), lúc ít người dùng
-- (mục 3 sửa toạ độ của nhiều ảnh cũ một lúc). An toàn khi chạy lại.
-- Lỡ chạy lại 20261218000000_security_hardening.sql sau file này → chạy lại các file sau nó, rồi file này.

-- =========================================================
-- 1. HỒ SƠ: người khác chỉ đọc được các cột công khai
--    (trước đây ai cũng đọc friend_code, discoverable, premium_until của mọi người
--     → lọc ra người "Chỉ qua QR" và lấy luôn mã kết bạn của họ)
--    App mới đọc 3 cột này của chính mình qua rpc get_my_profile().
--    Thu hồi quyền cả bảng cũng thu hồi quyền từng cột → chỉ còn đúng các cột cấp lại dưới đây.
-- =========================================================
revoke select on public.profiles from anon, authenticated;
grant select (id, username, display_name, avatar_url, bio, share_activity, created_at)
  on public.profiles to authenticated;

-- =========================================================
-- 2. QUÁN: không phát realtime bảng places nữa (payload có toạ độ + giờ sửa; app mới không nghe bảng này)
-- =========================================================
do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'places'
  ) then
    alter publication supabase_realtime drop table public.places;
  end if;
end $$;

-- =========================================================
-- 3. ẢNH CHECK-IN CŨ: xoá toạ độ máy (posts.lat / lng)
--    Ghi mới đã luôn thành null từ 20261218000200 (trigger posts_no_coords). Đi theo id, mỗi lô 500 ảnh.
-- =========================================================
do $$
declare
  last_id uuid := '00000000-0000-0000-0000-000000000000';
  ids uuid[];
  n bigint;
  total bigint := 0;
begin
  loop
    select array_agg(x.id order by x.id) into ids
    from (
      select p.id from public.posts p
      where p.id > last_id
      order by p.id
      limit 500
    ) x;
    exit when ids is null;

    update public.posts p
    set lat = null, lng = null
    where p.id = any (ids) and (p.lat is not null or p.lng is not null);
    get diagnostics n = row_count;
    total := total + n;

    last_id := ids[cardinality(ids)];
  end loop;
  raise notice 'posts: đã xoá toạ độ của % ảnh', total;
end $$;

notify pgrst, 'reload schema';
