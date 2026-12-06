import type { PhotoEdit } from './photoFilters';

/** Bản web: không có chỉnh ảnh (xem FilterPreview.tsx) */
export async function applyEdit(uri: string, _edit: PhotoEdit, _quality?: number): Promise<string> {
  return uri;
}
