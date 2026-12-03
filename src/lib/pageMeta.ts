import type { GenerateMetadataFunction } from 'expo-router/server';

import { WEB_URL } from '@/constants/app';

const DESCRIPTION = 'Chia sẻ món ngon và quán quen với bạn bè.';

/**
 * Tiêu đề tab trình duyệt + bản xem trước khi gửi link vào Zalo, Messenger… (chỉ bản web dùng).
 * Chạy trên server lúc render trang, không vào bundle của app.
 */
export function pageMeta(title: string, description = DESCRIPTION): GenerateMetadataFunction {
  return () => ({
    title,
    description,
    openGraph: {
      title,
      description,
      siteName: 'Forket',
      type: 'website',
      locale: 'vi_VN',
      images: { url: `${WEB_URL}/og.png`, width: 1024, height: 1024, alt: 'Forket' },
    },
    twitter: { card: 'summary', title, description },
  });
}
