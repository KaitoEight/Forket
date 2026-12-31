import { useSyncExternalStore } from 'react';

// Phân loại quán. Nguồn chính là bảng place_groups / place_tags trong Supabase (xem
// supabase/migrations/20261113010000_place_categories.sql) và được nạp lúc mở app.
// Danh sách dưới đây chỉ là DỰ PHÒNG khi chưa nạp được (mất mạng / chưa chạy SQL).

export type PlaceGroup = string;

export type PlaceGroupInfo = { key: string; label: string; icon: string };

export type PlaceTag = { key: string; label: string; group: PlaceGroup };

export type Categories = { groups: PlaceGroupInfo[]; tags: PlaceTag[] };

export const MAX_PLACE_TAGS = 3;

const DEFAULTS: Categories = {
  groups: [
    { key: 'food', label: 'Đồ ăn', icon: 'restaurant' },
    { key: 'drink', label: 'Đồ uống', icon: 'cafe' },
    { key: 'fun', label: 'Giải trí', icon: 'game-controller' },
    { key: 'other', label: 'Khác', icon: 'storefront' },
  ],
  tags: [
    { key: 'mon_thai', label: 'Món Thái', group: 'food' },
    { key: 'mon_an', label: 'Món Ấn', group: 'food' },
    { key: 'mon_han', label: 'Món Hàn', group: 'food' },
    { key: 'mon_nhat', label: 'Món Nhật', group: 'food' },
    { key: 'mon_trung', label: 'Món Trung', group: 'food' },
    { key: 'mon_nuoc', label: 'Món nước', group: 'food' },
    { key: 'mon_kho', label: 'Món khô', group: 'food' },
    { key: 'pho', label: 'Phở', group: 'food' },
    { key: 'bun', label: 'Bún', group: 'food' },
    { key: 'banh_canh', label: 'Bánh canh', group: 'food' },
    { key: 'hu_tieu', label: 'Hủ tiếu', group: 'food' },
    { key: 'mi', label: 'Mì', group: 'food' },
    { key: 'mi_quang', label: 'Mì Quảng', group: 'food' },
    { key: 'banh_tam', label: 'Bánh tằm', group: 'food' },
    { key: 'banh_hoi', label: 'Bánh hỏi', group: 'food' },
    { key: 'hu_tieu_kho', label: 'Hủ tiếu khô', group: 'food' },
    { key: 'mi_kho', label: 'Mì khô', group: 'food' },
    { key: 'com_tam', label: 'Cơm tấm', group: 'food' },
    { key: 'com_phan', label: 'Cơm phần', group: 'food' },
    { key: 'banh_trang', label: 'Bánh tráng', group: 'food' },
    { key: 'ca_vien_chien', label: 'Cá viên chiên', group: 'food' },
    { key: 'banh_mi', label: 'Bánh mì', group: 'food' },
    { key: 'lau_nuong', label: 'Lẩu / Nướng', group: 'food' },
    { key: 'nhau', label: 'Quán nhậu', group: 'food' },
    { key: 'an_vat', label: 'Ăn vặt', group: 'food' },
    { key: 'hai_san', label: 'Hải sản', group: 'food' },
    { key: 'chay', label: 'Chay', group: 'food' },
    { key: 'mon_au', label: 'Món Âu', group: 'food' },
    { key: 'mon_y', label: 'Món Ý', group: 'food' },
    { key: 'mon_phap', label: 'Món Pháp', group: 'food' },
    { key: 'mon_mexico', label: 'Món Mexico', group: 'food' },
    { key: 'thuc_an_nhanh', label: 'Thức ăn nhanh', group: 'food' },
    { key: 'banh_ngot', label: 'Bánh ngọt', group: 'food' },
    { key: 'banh_man', label: 'Bánh mặn', group: 'food' },
    { key: 'banh_cuon', label: 'Bánh cuốn', group: 'food' },
    { key: 'banh_bo', label: 'Bánh bò', group: 'food' },
    { key: 'banh_gio', label: 'Bánh giò', group: 'food' },
    { key: 'banh_beo', label: 'Bánh bèo', group: 'food' },
    { key: 'banh_bot_loc', label: 'Bánh bột lọc', group: 'food' },
    { key: 'banh_xeo', label: 'Bánh xèo', group: 'food' },
    { key: 'banh_khot', label: 'Bánh khọt', group: 'food' },
    { key: 'banh_troi', label: 'Bánh trôi', group: 'food' },
    { key: 'che', label: 'Chè', group: 'food' },
    { key: 'banh_tieu', label: 'Bánh tiêu', group: 'food' },
    { key: 'bun_dau_mam_tom', label: 'Bún đậu mắm tôm', group: 'food' },
    { key: 'chuoi_chien', label: 'Chuối chiên', group: 'food' },
    { key: 'khoai_chien', label: 'Khoai chiên', group: 'food' },
    { key: 'ca_phe', label: 'Cà phê', group: 'drink' },
    { key: 'tra_sua', label: 'Trà sữa', group: 'drink' },
    { key: 'tra_nuoc_ep', label: 'Trà / Nước ép', group: 'drink' },
    { key: 'sinh_to', label: 'Sinh tố / Nước mía', group: 'drink' },
    { key: 'giai_khat', label: 'Nước giải khát', group: 'drink' },
    { key: 'nuoc_ngot', label: 'Nước ngọt', group: 'drink' },
    { key: 'bia_bar', label: 'Bia / Bar', group: 'drink' },
    { key: 'karaoke', label: 'Karaoke', group: 'fun' },
    { key: 'quan_net', label: 'Quán net / Game', group: 'fun' },
    { key: 'bida', label: 'Bida', group: 'fun' },
    { key: 'board_game', label: 'Board game', group: 'fun' },
    { key: 'tap_hoa', label: 'Quán tạp hóa', group: 'other' },
  ],
};

/** Loại quán xếp theo bảng chữ cái tiếng Việt (nhóm vẫn theo thứ tự trên server) */
function sorted(c: Categories): Categories {
  return { groups: c.groups, tags: [...c.tags].sort((a, b) => a.label.localeCompare(b.label, 'vi')) };
}

const INITIAL = sorted(DEFAULTS);
let snapshot: Categories = INITIAL;
const listeners = new Set<() => void>();

/** Cập nhật phân loại (sau khi nạp từ server) và báo cho các màn đang hiển thị */
export function setCategories(next: Categories) {
  snapshot = sorted(next);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Dùng trong component để tự vẽ lại khi phân loại thay đổi */
export function useCategories(): Categories {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => INITIAL
  );
}

export function tagLabel(key: string) {
  return snapshot.tags.find((t) => t.key === key)?.label ?? key;
}

export function tagsInGroup(group: PlaceGroup) {
  return snapshot.tags.filter((t) => t.group === group);
}

/** Quán có thuộc nhóm (đồ ăn / đồ uống / giải trí…) không */
export function placeInGroup(tags: string[] | null | undefined, group: PlaceGroup) {
  const inGroup = new Set(tagsInGroup(group).map((t) => t.key));
  return (tags ?? []).some((k) => inGroup.has(k));
}
