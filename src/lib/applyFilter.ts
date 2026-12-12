import type { FoodOutline, PhotoEdit } from './photoFilters';

/** Bản web: không có chỉnh ảnh (xem FilterPreview.tsx) */
export async function applyEdit(
  uri: string,
  _edit: PhotoEdit,
  _quality?: number,
  _outline?: FoodOutline | null
): Promise<string> {
  return uri;
}
