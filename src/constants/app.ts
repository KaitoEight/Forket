/**
 * Email hỗ trợ: hiện ở trang Hỗ trợ, Điều khoản và Chính sách quyền riêng tư.
 * Apple yêu cầu app có nội dung người dùng đăng phải có thông tin liên hệ.
 */
export const SUPPORT_EMAIL: string | null = 'khanhbatha@gmail.com';

/**
 * Bản web trên Expo Hosting. Dùng cho link mời kết bạn (mở được cả khi chưa cài app)
 * và các trang công khai: /support, /legal/terms, /legal/privacy.
 */
export const WEB_URL = 'https://forket.expo.app';

/**
 * Hiện lời mời mua Premium (ổ khoá trên bộ lọc / video, nút "Xem Premium").
 * Chưa nối thanh toán mà nộp store thì đặt false: Apple từ chối app có nút mua không bấm được.
 */
export const PREMIUM_UPSELL = true;
