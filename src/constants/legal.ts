import { SUPPORT_EMAIL, WEB_URL } from './app';

/** Chuỗi = 1 đoạn văn · mảng = danh sách gạch đầu dòng · { email } = dòng email bấm được */
export type LegalBlock = string | string[] | { email: string };
export type LegalSection = { heading: string; blocks: LegalBlock[] };
export type LegalDocument = { title: string; updated: string; intro: string; sections: LegalSection[] };

const UPDATED = '03/12/2026';

const contact: LegalSection = {
  heading: 'Liên hệ',
  blocks: [
    'Báo cáo nội dung vi phạm ngay trong app: bấm ⋯ trên ảnh, giữ lâu tin nhắn hoặc vào trang cá nhân của người đó.',
    ...(SUPPORT_EMAIL ? [{ email: SUPPORT_EMAIL }] : []),
  ],
};

export const TERMS: LegalDocument = {
  title: 'Điều khoản sử dụng',
  updated: UPDATED,
  intro:
    'Forket là ứng dụng chia sẻ món ăn và quán ăn với bạn bè. Khi tạo tài khoản hoặc dùng Forket, bạn đồng ý với các điều khoản dưới đây.',
  sections: [
    {
      heading: 'Tài khoản',
      blocks: [
        [
          'Bạn cần đủ 16 tuổi, hoặc có sự đồng ý của cha mẹ hoặc người giám hộ.',
          'Thông tin đăng ký phải đúng. Bạn tự giữ mật khẩu và chịu trách nhiệm về hoạt động trên tài khoản của mình.',
        ],
      ],
    },
    {
      heading: 'Nội dung của bạn',
      blocks: [
        [
          'Ảnh, lời nhắn, đánh giá, tin nhắn và quán bạn đăng vẫn thuộc về bạn.',
          'Bạn cho phép Forket lưu trữ và hiển thị nội dung đó cho những người bạn chia sẻ (bạn bè, thành viên cuộc trò chuyện), và hiển thị quán bạn ghim trên bản đồ chung.',
          'Bạn chỉ đăng nội dung mà bạn có quyền đăng.',
        ],
      ],
    },
    {
      heading: 'Không chấp nhận nội dung phản cảm và hành vi lạm dụng',
      blocks: [
        'Forket không chấp nhận bất kỳ trường hợp nào sau đây:',
        [
          'Nội dung khiêu dâm, bạo lực, gây sốc, hoặc nội dung không phù hợp liên quan tới trẻ em.',
          'Quấy rối, đe doạ, bắt nạt, phân biệt đối xử, kích động thù ghét.',
          'Lừa đảo, spam, quảng cáo trái phép, mạo danh người khác.',
          'Đánh giá giả, hoặc đánh giá được trả tiền mà không ghi rõ.',
          'Nội dung vi phạm pháp luật Việt Nam hoặc quyền của người khác (bản quyền, quyền riêng tư).',
        ],
        'Nội dung vi phạm sẽ bị gỡ và tài khoản vi phạm sẽ bị khoá, có thể vĩnh viễn.',
      ],
    },
    {
      heading: 'Báo cáo và chặn',
      blocks: [
        [
          'Bấm ⋯ trên ảnh, giữ lâu tin nhắn, hoặc vào trang cá nhân của một người để báo cáo hoặc chặn.',
          'Mọi báo cáo được xem xét trong vòng 24 giờ. Nội dung vi phạm bị gỡ và người đăng bị khoá tài khoản.',
          'Người bị chặn không thấy hoạt động của bạn, không nhắn tin và không thêm bạn vào nhóm được.',
        ],
      ],
    },
    {
      heading: 'Thông tin quán',
      blocks: [
        'Tên, địa chỉ, giờ mở cửa, giá và đánh giá quán do người dùng đóng góp nên có thể chưa chính xác. Hãy kiểm tra lại trước khi đi.',
      ],
    },
    {
      heading: 'Dịch vụ',
      blocks: [
        'Forket được cung cấp theo hiện trạng. Chúng tôi cố gắng giữ app ổn định nhưng không cam kết app luôn chạy liên tục và không có lỗi. Tính năng có thể được thêm, thay đổi hoặc ngừng.',
      ],
    },
    {
      heading: 'Chấm dứt',
      blocks: [
        [
          'Bạn có thể xoá tài khoản bất cứ lúc nào trong Cài đặt → Xoá tài khoản.',
          'Forket có thể khoá tài khoản vi phạm các điều khoản này.',
        ],
      ],
    },
    {
      heading: 'Thay đổi điều khoản',
      blocks: [
        'Khi điều khoản thay đổi, bản mới được cập nhật tại đây. Tiếp tục dùng Forket nghĩa là bạn đồng ý với bản mới.',
      ],
    },
    contact,
  ],
};

export const PRIVACY: LegalDocument = {
  title: 'Chính sách quyền riêng tư',
  updated: UPDATED,
  intro: 'Chính sách này cho biết Forket thu thập dữ liệu gì, dùng để làm gì và bạn kiểm soát dữ liệu của mình ra sao.',
  sections: [
    {
      heading: 'Dữ liệu Forket thu thập',
      blocks: [
        [
          'Tài khoản: email, mật khẩu (được mã hoá, không ai đọc được), username, tên hiển thị, ảnh đại diện, giới thiệu.',
          'Nội dung bạn tạo: ảnh check-in, lời nhắn, món và giá, đánh giá, quán bạn ghim, tin nhắn và ảnh trong chat, lời rủ, bảng tính tiền, minigame.',
          'Vị trí: chỉ khi bạn dùng camera check-in, bản đồ hoặc "Hôm nay ăn gì?", để gợi ý và ghim quán gần bạn. Toạ độ được lưu kèm ảnh check-in và quán bạn ghim. Forket không theo dõi vị trí khi app đóng.',
          'Quan hệ: bạn bè, lời mời kết bạn, người bạn chặn, báo cáo bạn gửi.',
          'Kỹ thuật: mã nhận thông báo đẩy, hệ điều hành, phiên bản app, những ngày bạn mở app, và nhật ký lỗi khi app gặp sự cố.',
        ],
        'Forket không đọc danh bạ, không chạy quảng cáo, không theo dõi bạn trên app hay website khác và không bán dữ liệu của bạn.',
      ],
    },
    {
      heading: 'Forket dùng dữ liệu để',
      blocks: [
        [
          'Vận hành các tính năng: hiện ảnh cho bạn bè, chat, bản đồ quán, thông báo.',
          'Gợi ý quán gần bạn, tổng hợp Nhật ký và Tổng kết năm của riêng bạn.',
          'Giữ an toàn: xử lý báo cáo, chặn spam và lạm dụng.',
          'Sửa lỗi và hiểu app được dùng thế nào qua số liệu tổng hợp.',
        ],
      ],
    },
    {
      heading: 'Ai thấy dữ liệu của bạn',
      blocks: [
        [
          'Bạn bè thấy ảnh, quán đã đi và đánh giá của bạn, trừ khi bạn tắt Chia sẻ hoạt động.',
          'Thành viên của một cuộc trò chuyện thấy tin nhắn trong cuộc trò chuyện đó.',
          'Người dùng khác thấy username, tên hiển thị và ảnh đại diện khi tìm bạn, trừ khi bạn chọn Chỉ qua QR.',
          'Quán bạn ghim (tên, địa chỉ, vị trí) hiện trên bản đồ chung.',
          'Ảnh được lưu với đường link khó đoán. Ai có đúng đường link vẫn mở được ảnh, vì vậy đừng gửi link ảnh riêng tư cho người lạ.',
        ],
      ],
    },
    {
      heading: 'Dịch vụ bên thứ ba',
      blocks: [
        [
          'Supabase: lưu dữ liệu, ảnh và xử lý đăng nhập. Máy chủ có thể đặt ngoài Việt Nam.',
          'Expo: gửi thông báo đẩy.',
          'OpenFreeMap và OpenStreetMap: hiển thị bản đồ và tra địa chỉ từ toạ độ khi máy không tự tra được.',
        ],
        'Mỗi dịch vụ chỉ nhận phần dữ liệu cần cho việc của mình.',
      ],
    },
    {
      heading: 'Lưu trữ và xoá',
      blocks: [
        [
          'Dữ liệu được giữ tới khi bạn xoá. Bạn xoá được từng ảnh của mình bất cứ lúc nào.',
          'Xoá tài khoản (Cài đặt → Xoá tài khoản) sẽ xoá vĩnh viễn hồ sơ, ảnh, đánh giá, tin nhắn, bạn bè và mã thông báo của bạn. Quán bạn đã ghim vẫn ở lại trên bản đồ chung nhưng không còn gắn với bạn.',
          'Nhật ký lỗi được tự xoá sau 90 ngày.',
        ],
      ],
    },
    {
      heading: 'Quyền của bạn',
      blocks: [
        [
          'Xem và sửa hồ sơ trong Cài đặt → Sửa hồ sơ.',
          'Tắt chia sẻ hoạt động, giới hạn người tìm thấy bạn, chặn người khác.',
          'Thu hồi quyền camera, vị trí, ảnh và thông báo bất cứ lúc nào trong Cài đặt của máy.',
          'Xoá tài khoản cùng toàn bộ dữ liệu.',
        ],
      ],
    },
    {
      heading: 'Trẻ em',
      blocks: [
        'Forket dành cho người từ 16 tuổi, hoặc trẻ hơn nếu có sự đồng ý của cha mẹ hoặc người giám hộ. Nếu biết trẻ em đang dùng Forket mà chưa có sự đồng ý này, hãy báo cho chúng tôi để xoá tài khoản.',
      ],
    },
    {
      heading: 'Bảo mật',
      blocks: [
        'Kết nối được mã hoá (HTTPS). Quyền truy cập được kiểm soát ngay trên cơ sở dữ liệu: chỉ bạn bè mới xem được ảnh của nhau, chỉ thành viên mới đọc được tin nhắn.',
      ],
    },
    {
      heading: 'Thay đổi chính sách',
      blocks: ['Khi chính sách thay đổi, bản mới được cập nhật tại đây kèm ngày cập nhật.'],
    },
    contact,
  ],
};

const WEB_HOST = WEB_URL.replace('https://', '');

/** Trang Hỗ trợ: link "Support URL" trên App Store và link "Xoá tài khoản" trên Google Play */
export const SUPPORT: LegalDocument = {
  title: 'Hỗ trợ',
  updated: UPDATED,
  intro: 'Cần giúp đỡ, muốn góp ý hoặc báo lỗi Forket? Gửi email cho chúng tôi.',
  sections: [
    { heading: 'Liên hệ', blocks: SUPPORT_EMAIL ? [{ email: SUPPORT_EMAIL }] : [] },
    {
      heading: 'Báo cáo nội dung vi phạm',
      blocks: [
        'Bấm ⋯ trên ảnh, giữ lâu tin nhắn hoặc vào trang cá nhân của người đó để báo cáo hoặc chặn. Mọi báo cáo được xem xét trong vòng 24 giờ.',
      ],
    },
    {
      heading: 'Quên mật khẩu',
      blocks: ['Ở màn Đăng nhập, bấm "Quên mật khẩu?" để nhận mã đặt lại qua email.'],
    },
    {
      heading: 'Xoá tài khoản',
      blocks: [
        [
          'Trong app: Hồ sơ → Cài đặt → Xoá tài khoản.',
          `Không có app: đăng nhập tại ${WEB_HOST} → Hồ sơ → Cài đặt → Xoá tài khoản.`,
          ...(SUPPORT_EMAIL
            ? ['Không đăng nhập được: gửi email từ địa chỉ đã đăng ký tới email ở trên, tiêu đề "Xoá tài khoản".']
            : []),
        ],
        'Hồ sơ, ảnh, đánh giá, tin nhắn và bạn bè bị xoá vĩnh viễn. Quán bạn đã ghim vẫn ở lại trên bản đồ chung nhưng không còn gắn với bạn. Nhật ký lỗi được tự xoá sau 90 ngày.',
      ],
    },
  ],
};
