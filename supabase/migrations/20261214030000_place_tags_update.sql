-- Forket: đổi danh sách loại quán (bỏ Món Á / Bún-Phở / Cơm / Tráng miệng, thêm món theo nước, theo kiểu nấu…)
-- Chạy SAU 20261113010000_place_categories.sql (Supabase Dashboard → SQL Editor). An toàn khi chạy lại.

-- 1. Gỡ các loại cũ khỏi những quán đã gắn, rồi xoá khỏi danh sách
update public.places
set tags = array(select t from unnest(tags) t where t not in ('mon_a', 'bun_pho', 'com', 'trang_mieng'))
where tags && array['mon_a', 'bun_pho', 'com', 'trang_mieng'];

delete from public.place_tags where key in ('mon_a', 'bun_pho', 'com', 'trang_mieng');

-- 2. Thêm / cập nhật loại mới
insert into public.place_tags (key, label, group_key, sort) values
  ('mon_thai', 'Món Thái', 'food', 10),
  ('mon_an', 'Món Ấn', 'food', 20),
  ('mon_han', 'Món Hàn', 'food', 30),
  ('mon_nhat', 'Món Nhật', 'food', 40),
  ('mon_trung', 'Món Trung', 'food', 50),
  ('mon_nuoc', 'Món nước', 'food', 60),
  ('mon_kho', 'Món khô', 'food', 70),
  ('pho', 'Phở', 'food', 80),
  ('bun', 'Bún', 'food', 90),
  ('banh_canh', 'Bánh canh', 'food', 100),
  ('hu_tieu', 'Hủ tiếu', 'food', 110),
  ('mi', 'Mì', 'food', 120),
  ('mi_quang', 'Mì Quảng', 'food', 130),
  ('banh_tam', 'Bánh tằm', 'food', 140),
  ('banh_hoi', 'Bánh hỏi', 'food', 150),
  ('hu_tieu_kho', 'Hủ tiếu khô', 'food', 160),
  ('mi_kho', 'Mì khô', 'food', 170),
  ('com_tam', 'Cơm tấm', 'food', 180),
  ('com_phan', 'Cơm phần', 'food', 190),
  ('banh_trang', 'Bánh tráng', 'food', 200),
  ('ca_vien_chien', 'Cá viên chiên', 'food', 210),
  ('banh_mi', 'Bánh mì', 'food', 220),
  ('lau_nuong', 'Lẩu / Nướng', 'food', 230),
  ('nhau', 'Quán nhậu', 'food', 240),
  ('an_vat', 'Ăn vặt', 'food', 250),
  ('hai_san', 'Hải sản', 'food', 260),
  ('chay', 'Chay', 'food', 270),
  ('mon_au', 'Món Âu', 'food', 280),
  ('mon_y', 'Món Ý', 'food', 300),
  ('mon_phap', 'Món Pháp', 'food', 310),
  ('mon_mexico', 'Món Mexico', 'food', 320),
  ('thuc_an_nhanh', 'Thức ăn nhanh', 'food', 330),
  ('banh_ngot', 'Bánh ngọt', 'food', 340),
  ('banh_man', 'Bánh mặn', 'food', 350),
  ('banh_cuon', 'Bánh cuốn', 'food', 360),
  ('banh_bo', 'Bánh bò', 'food', 370),
  ('banh_gio', 'Bánh giò', 'food', 380),
  ('banh_beo', 'Bánh bèo', 'food', 390),
  ('banh_bot_loc', 'Bánh bột lọc', 'food', 400),
  ('banh_xeo', 'Bánh xèo', 'food', 410),
  ('banh_khot', 'Bánh khọt', 'food', 420),
  ('banh_troi', 'Bánh trôi', 'food', 430),
  ('che', 'Chè', 'food', 440),
  ('banh_tieu', 'Bánh tiêu', 'food', 450),
  ('bun_dau_mam_tom', 'Bún đậu mắm tôm', 'food', 460),
  ('chuoi_chien', 'Chuối chiên', 'food', 470),
  ('khoai_chien', 'Khoai chiên', 'food', 480),
  ('ca_phe', 'Cà phê', 'drink', 10),
  ('tra_sua', 'Trà sữa', 'drink', 20),
  ('tra_nuoc_ep', 'Trà / Nước ép', 'drink', 30),
  ('sinh_to', 'Sinh tố / Nước mía', 'drink', 40),
  ('giai_khat', 'Nước giải khát', 'drink', 50),
  ('nuoc_ngot', 'Nước ngọt', 'drink', 60),
  ('bia_bar', 'Bia / Bar', 'drink', 70)
on conflict (key) do update
  set label = excluded.label, group_key = excluded.group_key, sort = excluded.sort;

-- 3. Nhóm "Khác" (không phải đồ ăn / đồ uống / giải trí) + Quán tạp hóa nằm trong nhóm này
insert into public.place_groups (key, label, icon, sort) values
  ('other', 'Khác', 'storefront', 40)
on conflict (key) do update set label = excluded.label, icon = excluded.icon, sort = excluded.sort;

insert into public.place_tags (key, label, group_key, sort) values
  ('tap_hoa', 'Quán tạp hóa', 'other', 10)
on conflict (key) do update
  set label = excluded.label, group_key = excluded.group_key, sort = excluded.sort;
