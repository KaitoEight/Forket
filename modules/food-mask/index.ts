import { requireOptionalNativeModule } from 'expo';

export type SubjectMask = { uri: string; width: number; height: number };

type FoodMaskNative = {
  isSupported(): boolean;
  subjectMask(uri: string, maxSize: number): Promise<SubjectMask | null>;
};

// Expo Go / web không có module này → null (tính năng vẽ quanh món tự ẩn)
const native = requireOptionalNativeModule<FoodMaskNative>('FoodMask');

export const FOOD_MASK_SUPPORTED = !!native && native.isSupported();

/** Mặt nạ thang xám của món ăn (trắng = món), cạnh dài tối đa maxSize px. null nếu không tách được. */
export async function subjectMask(uri: string, maxSize = 512): Promise<SubjectMask | null> {
  if (!native || !FOOD_MASK_SUPPORTED) return null;
  try {
    return await native.subjectMask(uri, maxSize);
  } catch {
    return null;
  }
}
