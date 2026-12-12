import type { FoodOutline } from './photoFilters';

/** Bản web: không tách nền được */
export const OUTLINE_SUPPORTED = false;

export async function foodOutline(_photoUri: string): Promise<FoodOutline | null> {
  return null;
}
