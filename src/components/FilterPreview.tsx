import { Image } from 'expo-image';

import type { PhotoEdit } from '@/lib/photoFilters';

// Bản web: Skia cần tải CanvasKit (~7 MB) → web không có bộ lọc / chỉnh ảnh, chỉ hiện ảnh gốc
export const FILTERS_SUPPORTED = false;

export function FilteredPhoto({ uri, size }: { uri: string; edit: PhotoEdit; size: number }) {
  return <Image source={{ uri }} style={{ width: size, height: size }} contentFit="cover" />;
}

export function PhotoEditPanel(_props: {
  uri: string;
  edit: PhotoEdit;
  onChange: (edit: PhotoEdit) => void;
  locked: boolean;
  onLocked: () => void;
}) {
  return null;
}
