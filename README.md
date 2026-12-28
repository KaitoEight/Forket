# 🍃 Forket

Forket là app chia sẻ món ăn với bạn bè. Bạn chụp món đang ăn, gắn quán theo GPS rồi gửi cho bạn bè. Ảnh của mọi người hiện trên bảng tin và trên bản đồ quán ăn.

Dự án làm cho vui, viết bằng **Expo (React Native)** và dùng **Supabase** làm backend.

## Tính năng

- **Check-in món ăn**: chụp ảnh vuông, viết lời nhắn, chọn quán gần đây (bán kính tự giãn theo sai số GPS) hoặc ghim quán mới kèm loại quán, rồi chấm sao nhanh.
- **Bản đồ quán ăn**: dùng MapLibre và OpenFreeMap (dữ liệu OpenStreetMap), **không cần API key**.
  - Tìm quán theo tên trên toàn bộ dữ liệu (không cần gõ dấu). Bấm vào ô tìm kiếm sẽ thấy quán *đã đi gần đây* và *đi nhiều nhất*.
  - Lọc theo Đồ ăn / Đồ uống và từng loại (cà phê, bún/phở…), theo ảnh, theo điểm, và theo **quán bạn bè đã đi**.
  - Bấm ảnh trên thẻ quán để xem toàn màn hình. Người ghim quán sửa được tên/địa chỉ/loại, xoá quán khi chưa ai khác dùng, hoặc bỏ quyền quản lý.
- **Bảng tin**: ảnh của bạn và bạn bè, cập nhật theo realtime. Bạn có thể thả cảm xúc, trả lời ảnh (gửi thẳng vào chat) và xoá ảnh của mình.
- **Bạn bè**: kết bạn bằng `@username`, **mã QR** hoặc **link mời** (`https://forket.expo.app/add/<mã>`), chặn người dùng.
  - Link mời bấm được trong Zalo / Messenger và mở được cả khi người nhận chưa cài app (mở bản web).
  - Người nhận chưa đăng nhập: đăng ký / đăng nhập xong sẽ tự mở trang người mời.
- **Hồ sơ**: ảnh đại diện, bio, 3 tab **Món đã check-in** / **Quán đã lưu** (quán yêu thích) / **Đánh giá**. Thanh trên chỉ có thông báo, thêm bạn và cài đặt. Xem hồ sơ bạn bè và lịch sử quán của họ.
- **Chat**: chat 1-1 và **chat nhóm** (thành viên nào cũng thêm được bạn bè của mình), gửi ảnh, emoji, gửi **card quán** hoặc **lời rủ đi ăn** kèm vote Đi / Thôi.
- **Cài đặt & quyền riêng tư**: sửa hồ sơ, đổi mật khẩu, chế độ riêng tư (bạn bè không thấy ảnh, quán đã đi và đánh giá), chỉ cho tìm qua QR, danh sách chặn, xoá tài khoản.
- **Thông báo**: chuông thông báo trong app (kết bạn, cảm xúc, nhắc tên `@bạn` / `@all` trong nhóm, bảng tính tiền) và **thông báo đẩy** khi app đóng (cần development build + `eas init`, xem bên dưới).
- Lời rủ đi ăn có thể kèm **giờ hẹn** và nhắc trước 30 phút. Ghi **món + giá** lúc check-in (thẻ quán hiện "Món nên thử"); quán có **giờ mở cửa** và **mức giá**.
- **Tổng kết năm** (Forket Wrapped) trong Hồ sơ, chia sẻ quán ra ngoài app (Zalo, Messenger…), báo cáo người dùng / ảnh, giới hạn spam lời mời kết bạn.
- **Nhật ký** (Hồ sơ → Nhật ký):
  - Lịch tháng hiện ảnh check-in của từng ngày.
  - **Chuỗi ngày** check-in liên tiếp và kỷ lục. Hôm nay chưa check-in thì chuỗi vẫn giữ tới hết ngày.
  - Mỗi tháng có số lần check-in, số ngày và tổng chi tiêu (từ giá món ghi lúc check-in).
  - Chạm một ngày để xem ảnh hôm đó. Ô hôm nay chưa có ảnh sẽ mở camera.
- **Thẻ chia sẻ check-in**:
  - Ảnh của mình (ở Bảng tin, Hồ sơ, Nhật ký) xuất thành thẻ ảnh gồm ảnh món, tên quán, món + giá, ngày và logo Forket.
  - Chia sẻ thẻ sang Zalo, Messenger, Instagram… qua bảng chia sẻ của máy.
  - Dùng `react-native-view-shot` + `expo-sharing`, cả hai có sẵn trong Expo Go. Bản web không có tính năng này.
- **Kèo sắp tới**: đầu tab Tin nhắn gom các lời rủ có giờ hẹn trong mọi cuộc trò chuyện, gần nhất trước.
  - Mỗi kèo hiện quán, giờ, nhóm và số người đi.
  - Ẩn kèo đã qua hơn 1 tiếng và kèo bạn đã bấm "Thôi".
  - Chạm để mở chat.
- **Yêu thích ❤️** (một danh sách duy nhất, riêng tư — chỉ mình xem): nút tim trên thẻ quán và card quán trong chat, chip lọc "Yêu thích" trên bản đồ, xem ở tab "Quán đã lưu" trong Hồ sơ. Bấm "Đi" ở lời rủ cũng tự thêm quán vào đây. Cần đã chạy `20261115000000_must_try.sql`, rồi `20261116000000_merge_wishlist_into_favorites.sql` (chép "Muốn đi" cũ sang).
- **Hôm nay ăn gì?**: **lắc máy** ở tab Bản đồ (hoặc bấm chip "Hôm nay ăn gì?") để random một quán trong bán kính 1 / 3 / 5km quanh bạn, trong Yêu thích của bạn, và / hoặc trong Yêu thích của một hay nhiều nhóm chat (chọn nhiều nguồn cùng lúc). Cần đã chạy `20261115000000_must_try.sql`.
- **Minigame vòng quay trong chat** (menu "+" → "Minigame vòng quay"): **Chọn người** (vd: ai trả tiền), **Chọn món — loại dần** (mỗi lần quay loại 1 món, món cuối được chọn), **Chọn món — quay 1 lần**. Mỗi người thêm tối đa 5 món (chặn trùng), trưởng nhóm hoặc người tạo xoá được món của mọi người (cần `20261116010000_wheel_multi_entries.sql`). Server chọn kết quả (không ai quay lại được), mọi máy cùng chạy animation theo realtime. Cần đã chạy `20261115010000_wheel_games.sql`.
- **An toàn**:
  - Báo cáo ảnh (⋯ trên ảnh), tin nhắn (giữ lâu) và người dùng (menu trang cá nhân). Ảnh vừa báo cáo biến mất khỏi Bảng tin.
  - Chặn người dùng ngay từ ảnh của họ.
  - Lọc từ thô tục ở lời nhắn trên ảnh, tên quán, đánh giá, tên hiển thị và tên nhóm.
  - Có Điều khoản sử dụng và Chính sách quyền riêng tư (màn đăng ký, Cài đặt).
- **Quên mật khẩu**: mã 6 số gửi qua email (cần SMTP riêng, xem phần phát hành).
- **Forket Premium** (Cài đặt → Forket Premium):
  - 100 bạn bè (Free: 50). Người đã có hơn 50 bạn vẫn giữ nguyên, chỉ không thêm được bạn mới.
  - Quay video tối đa 10 giây ở camera check-in. Bảng tin tự phát video đang hiện, bấm để bật tiếng.
  - Chỉnh ảnh sau khi chụp (Skia), kiểu Instagram:
    - Tab **Bộ lọc**: 8 bộ lọc màu, kéo thanh để chỉnh độ mạnh.
    - Tab **Chỉnh sửa**: Độ sáng, Tương phản, Bão hoà, Độ ấm, Phai màu, Tối viền. Bấm số trên thanh kéo để về 0.
    - Tab **Vẽ**: nét trang trí bám quanh viền món ăn (Viền, Nét bút, Chấm bi, Tim, Lấp lánh).
      - App tự tách món khỏi nền bằng module native [`modules/food-mask`](modules/food-mask): Vision trên iOS 17+, ML Kit trên Android.
      - Chỉ có ở bản build (EAS). Expo Go, Simulator iOS và web không có tab này.
    - Miễn phí: bộ lọc Ngon, Tươi, Đen trắng; Độ sáng, Tương phản; nét Viền. Mục khác có ổ khoá.
    - Người dùng Free thử được mọi mục trên ảnh của mình. Bấm Gửi mà đang dùng mục có khoá thì app hỏi: mua Premium hoặc gửi bản bỏ các mục đó.
    - Bản web không có chỉnh ảnh.
  - Ảnh HD 2048px (Free: 1080px).
  - Giới hạn bạn bè và quyền đăng video được kiểm tra trên server. Người dùng không tự bật Premium được.
  - Giá: 29.000đ / tháng, 249.000đ / năm.
    - iOS / Android: mua trong app (App Store / Google Play) qua RevenueCat, tự gia hạn, có nút Khôi phục.
    - Web: chuyển khoản VietQR qua PayOS, mỗi lần trả cộng thêm 30 hoặc 365 ngày.
    - Cách cài đặt: xem mục **Thanh toán Premium** bên dưới. Chưa cài thì màn Premium hiện "Sắp mở bán" và vẫn bật Premium bằng tay được.
- **Chế độ tối** theo giao diện của máy (đọc lúc mở app; web luôn dùng nền sáng).
- **Màn chào**: người mới xem 3 slide giới thiệu; người vừa đăng xuất thấy màn "Chào lại" chỉ cần nhập mật khẩu.

Quyền riêng tư được chặn ngay trên database bằng Row Level Security: chỉ bạn bè (đang chia sẻ hoạt động) mới xem ảnh của nhau, chỉ thành viên mới đọc được tin nhắn.

## Chạy thử

### 1. Cài đặt

```bash
npm install
```

### 2. Tạo project Supabase

1. Tạo project mới tại [supabase.com](https://supabase.com).
2. Vào **SQL Editor** và chạy lần lượt các file trong [`supabase/migrations`](supabase/migrations) **theo thứ tự tên file** (từ cũ đến mới).
3. Vào **Authentication → Sign In / Providers → Email**, tắt **Confirm email**. Nếu bật, người dùng phải bấm link xác nhận trong email trước khi đăng nhập được.

### 3. Khai báo biến môi trường

Sao chép [`.env.example`](.env.example) thành `.env`, rồi điền URL và anon key lấy ở **Project Settings → API**:

```bash
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

### 4. Chạy app

```bash
npm start               # cùng mạng Wi-Fi
npm run start:tunnel    # khác mạng (4G, Wi-Fi khác…)
```

Quét mã QR bằng **Expo Go** trên điện thoại. Mọi thư viện native mà app dùng đều có sẵn trong Expo Go, nên không cần development build.

## Cấu trúc thư mục

```
src/
  app/            # màn hình (Expo Router)
    (tabs)/       # Bản đồ · Bảng tin · Tin nhắn · Hồ sơ
    camera.tsx    # check-in món mới
    chat/         # khung chat, tạo nhóm, thông tin nhóm
    settings/     # cài đặt, hồ sơ, quyền riêng tư
    user/[id].tsx # hồ sơ người khác
    welcome.tsx   # màn chào (người mới / chào lại)
  components/     # thanh tab, bản đồ, sao đánh giá…
  services/       # gọi Supabase: bài đăng, quán, bạn bè, chat, đánh giá
  lib/            # Supabase client, đăng nhập
supabase/
  migrations/     # schema + RLS, chạy theo thứ tự
  scripts/        # số liệu sản phẩm, xử lý báo cáo, dọn dữ liệu
```

## Kiểm tra code

```bash
npx tsc --noEmit   # typecheck
npx expo lint      # lint
```

## Widget màn hình chính (iOS)

Ảnh check-in mới nhất của bạn bè hiện ngay trên màn hình chính, kiểu Locket. Có 3 cỡ: nhỏ, vừa, lớn. Bấm vào widget thì mở Bảng tin.

- Widget viết bằng SwiftUI trong [`targets/widget`](targets/widget), được gắn vào app bằng [`@bacons/apple-targets`](https://github.com/EvanBacon/expo-apple-targets). Cần iOS 17+.
- Widget tự tải ảnh mới khoảng mỗi 15 phút, kể cả khi app đang tắt. App cũng bảo widget tải lại ngay khi bạn đăng ảnh hoặc bảng tin có ảnh mới.
- Widget không dùng phiên đăng nhập của app. Mỗi người có một **khoá widget** riêng, chỉ dùng được để đọc ảnh mới nhất của bạn bè, và bị thu hồi khi đăng xuất. App lưu khoá vào App Group `group.com.flycody.forket`.
- Mất mạng thì widget hiện lại ảnh tải được gần nhất.
- Không chạy trong Expo Go và Simulator chưa có dữ liệu thật. Phải build bằng EAS rồi cài lên iPhone.

Cài đặt:

1. Chạy `20261212000000_widget.sql`.
2. Thêm Apple Team ID vào `app.json` → `expo.ios.appleTeamId` (xem ở [developer.apple.com/account](https://developer.apple.com/account) → Membership details).
3. Build iOS: `npx eas-cli@latest build -p ios --profile production` (hoặc `npx testflight`). EAS tự tạo App Group và chứng chỉ cho widget.
4. Trên iPhone: giữ màn hình chính → **+** → tìm **Forket** → chọn cỡ widget.

## Thông báo đẩy

1. Chạy `20261114000000_push_notifications.sql` (bật extension `pg_net`, server tự gọi Expo Push API, không cần Edge Function).
2. Chạy `npx eas-cli@latest init` một lần để có `projectId`, rồi build bằng `eas build --profile development` (Expo Go trên Android không nhận push từ xa).
3. Đăng nhập trên máy thật. Token được lưu ở bảng `push_tokens` và gỡ khi đăng xuất.
   - App **không** hỏi quyền thông báo lúc vừa mở. Nó hỏi ngay sau khi người dùng gửi / đồng ý lời mời kết bạn hoặc đăng ảnh đầu tiên. iOS chỉ cho hỏi một lần, hỏi lúc có lý do thì ít bị từ chối hơn.
4. Chạy `20261210000000_new_post_push.sql`: bạn bè đăng ảnh thì những người bạn còn lại nhận push ("An vừa check-in ở Phở Thìn"). Mỗi người đăng chỉ tạo 1 push trong 30 phút.

### Thông báo trên bản web / PWA (Web Push)

Expo Push không gửi được tới trình duyệt, nên bản web dùng Web Push (VAPID) qua Edge Function `web-push-send`. iPhone chỉ nhận được khi đã "Thêm vào MH chính" (iOS 16.4+). Người dùng bật bằng nút **Bật thông báo** ở màn Thông báo, vì trình duyệt chỉ cho hỏi quyền khi người dùng bấm.

1. Chạy `20261213000000_web_push.sql`.
2. Đặt secret cho function, lấy giá trị từ `.env`. Cặp khoá VAPID đã có sẵn; muốn tạo lại thì chạy `npx web-push generate-vapid-keys`:
   ```bash
   npx supabase secrets set VAPID_PUBLIC_KEY=<EXPO_PUBLIC_WEB_PUSH_KEY> VAPID_PRIVATE_KEY=<VAPID_PRIVATE_KEY> WEB_PUSH_SECRET=<WEB_PUSH_SECRET>
   npx supabase functions deploy web-push-send --no-verify-jwt
   ```
3. Cho database biết địa chỉ function (SQL Editor, chạy 1 lần):
   ```sql
   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/web-push-send', 'web_push_url');
   select vault.create_secret('<WEB_PUSH_SECRET>', 'web_push_secret');
   ```
4. `npm run deploy:web` (khoá public `EXPO_PUBLIC_WEB_PUSH_KEY` được đóng vào bản web lúc build).

## Bản web

Bản web chạy tại **https://forket.expo.app** (Expo Hosting, gói miễn phí). Đăng lại sau khi sửa code:

```bash
npm run deploy:web
```

- Supabase URL và anon key lấy từ file `.env` lúc chạy lệnh trên.
- Mỗi lần deploy là một bản mới, bản cũ vẫn giữ trong [dashboard](https://expo.dev/projects/898ed7c5-d677-4df8-bada-cab2fcedca3b/hosting/deployments).
- Các trang công khai dùng cho App Store / Google Play:
  - Chính sách quyền riêng tư: `https://forket.expo.app/legal/privacy`
  - Điều khoản sử dụng: `https://forket.expo.app/legal/terms`
  - Hỗ trợ (liên hệ, xoá tài khoản): `https://forket.expo.app/support`

## Trước khi phát hành

### Supabase

1. Chạy `20261203000000_store_readiness.sql`. File này làm 4 việc:
   - Khoá việc liệt kê file trong kho ảnh và giới hạn mỗi ảnh tối đa 5 MB.
   - Thêm nhật ký lỗi app.
   - Thêm bảng đếm ngày hoạt động.
   - Thêm thông báo đẩy cho quản trị viên khi có báo cáo.
2. Thêm mình làm quản trị viên để nhận push khi có báo cáo. Id lấy ở Authentication → Users:
   ```sql
   insert into public.app_admins (user_id) values ('<user-id>') on conflict do nothing;
   ```
   Xử lý báo cáo bằng [`supabase/scripts/moderation.sql`](supabase/scripts/moderation.sql). Apple yêu cầu xử lý trong 24 giờ.

   Yêu cầu xoá tài khoản gửi qua email (người dùng không đăng nhập được):
   - Storage → `photos`: xoá các thư mục `<user-id>`, `thumbs/<user-id>`, `avatars/<user-id>`, `chat/<user-id>`.
   - Storage → `videos`: xoá thư mục `<user-id>`.
   - Authentication → Users → *Delete user*. Hồ sơ, ảnh, tin nhắn, bạn bè trong database tự xoá theo.
3. Để chức năng **Quên mật khẩu** gửi được mã:
   - Authentication → Emails → SMTP Settings: dùng SMTP riêng (Resend, Brevo… đều có gói miễn phí). SMTP mặc định của Supabase chỉ gửi tới email của thành viên trong team.
   - Authentication → Emails → Templates → *Reset Password*: thêm `{{ .Token }}` vào nội dung email. App dùng mã 6 số, không dùng link.
4. Chạy `20261205000000_premium.sql` (giới hạn bạn bè, video, cờ Premium). Bật Premium cho một người (vd: người dùng thử):
   ```sql
   update public.profiles set premium_until = now() + interval '30 days' where username = '<username>';
   ```
   Tắt: `set premium_until = null`. Người đó mở lại app (hoặc đăng nhập lại) để nhận Premium.
5. Authentication → URL Configuration → **Site URL**: đổi thành `https://forket.expo.app`. Mặc định là `localhost`, link trong email (nếu có) sẽ hỏng.
6. Lưu ý gói miễn phí:
   - Chỉ có 1 GB lưu ảnh và video (video 10 giây khoảng 3–6 MB). Xem dung lượng ở mục 6 của `metrics.sql`.
   - Project tự tạm dừng nếu 7 ngày không có ai dùng.
   - Khi có người dùng thật nên nâng gói Pro (25 USD/tháng).

### App

1. Môi trường `production` trên EAS phải có `EXPO_PUBLIC_SUPABASE_URL` và `EXPO_PUBLIC_SUPABASE_ANON_KEY`, giống `preview`. Thiếu 2 biến này thì app thoát ngay khi mở.
2. Email hỗ trợ (`SUPPORT_EMAIL`) và địa chỉ bản web (`WEB_URL`) nằm trong [`src/constants/app.ts`](src/constants/app.ts). Đổi email thì chạy lại `npm run deploy:web` để trang web cập nhật theo.
3. `PREMIUM_UPSELL` trong cùng file: khi `true`, người dùng Free thấy ổ khoá trên bộ lọc / video và màn Premium. Chưa có key RevenueCat thì nút mua là "Sắp mở bán": **nộp store lúc đó thì đặt `false`** (Apple từ chối app có nút mua không bấm được). Người đã được bật Premium vẫn dùng bình thường.

### Thanh toán Premium

Chạy `20261206000000_payments.sql` (bảng đơn chuyển khoản, hàm cộng ngày Premium). Edge Functions nằm trong [`supabase/functions`](supabase/functions), deploy bằng [Supabase CLI](https://supabase.com/docs/guides/cli):

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase functions deploy payos-create
npx supabase functions deploy payos-webhook --no-verify-jwt
npx supabase functions deploy revenuecat-webhook --no-verify-jwt
```

**Web: PayOS (VietQR)**

1. Đăng ký [my.payos.vn](https://my.payos.vn), tạo kênh thanh toán gắn tài khoản ngân hàng, lấy Client ID, API Key, Checksum Key.
2. Đặt secrets:
   ```bash
   npx supabase secrets set PAYOS_CLIENT_ID=... PAYOS_API_KEY=... PAYOS_CHECKSUM_KEY=...
   ```
3. Trong kênh thanh toán, đặt Webhook URL: `https://<project-ref>.supabase.co/functions/v1/payos-webhook`. PayOS gửi một giao dịch thử, function trả 200 là được.

**iOS / Android: RevenueCat**

1. App Store Connect và Google Play Console: tạo 2 gói thuê bao tự gia hạn (1 tháng 29.000đ, 1 năm 249.000đ) trong cùng một nhóm.
2. [RevenueCat](https://app.revenuecat.com): tạo project, thêm app iOS và Android, nhập 2 sản phẩm.
   - Entitlement id `premium`, gắn cả 2 sản phẩm.
   - Offering mặc định (current): package **Monthly** và **Annual**.
3. Integrations → Webhooks: URL `https://<project-ref>.supabase.co/functions/v1/revenuecat-webhook`, Authorization header là một chuỗi bí mật tự đặt, rồi:
   ```bash
   npx supabase secrets set REVENUECAT_WEBHOOK_AUTH=<chuỗi đó>
   ```
4. Thêm 2 public API key của RevenueCat vào `.env` và môi trường EAS (`preview`, `production`):
   `EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY`.
5. Build bản mới (`eas build`). Expo Go chỉ chạy chế độ giả lập, không mua thật được. Mua thử bằng tài khoản Sandbox (iOS) hoặc License tester (Google Play).

App gọi `Purchases.logIn(<id người dùng>)` trước khi mua, webhook dựa vào id này để cập nhật `premium_until`. Mua trên store không rút ngắn hạn đã trả bằng chuyển khoản. Hoàn tiền thì Premium tắt ngay.

### App Store Connect

- **Privacy Policy URL**: `https://forket.expo.app/legal/privacy`
- **Support URL**: `https://forket.expo.app/support`
- **App Privacy**: khai báo các dữ liệu sau, tất cả đều gắn với tài khoản và không dùng để theo dõi:
  - Email.
  - Ảnh và nội dung người dùng tạo (tin nhắn, đánh giá).
  - Vị trí chính xác.
  - User ID.
  - Dữ liệu lỗi.
  - Tương tác sản phẩm (ngày mở app).
  - Lịch sử mua hàng (gói Premium).
- **Age Rating**: trả lời *có* nội dung do người dùng tạo và *có* nhắn tin.
- **App Review → Sign-in information**:
  - Chuẩn bị 2 tài khoản demo đã kết bạn với nhau, mỗi tài khoản có vài ảnh check-in. Nếu không, người duyệt sẽ chỉ thấy bảng tin trống.
  - Ghi chú cho người duyệt: ảnh chỉ bạn bè thấy; báo cáo ở ⋯ trên ảnh, giữ lâu tin nhắn hoặc menu trang cá nhân; có chặn người dùng; có lọc từ thô tục; báo cáo được xử lý trong 24 giờ.

### Google Play Console

- **Privacy policy**: `https://forket.expo.app/legal/privacy`
- **Data safety → Account deletion URL**: `https://forket.expo.app/support` (mục Xoá tài khoản).

### Cập nhật nhanh (OTA)

Lỗi chỉ nằm trong code JS thì sửa xong đẩy thẳng tới máy người dùng, không cần Apple duyệt lại:

```bash
npx eas-cli@latest update --channel production --environment production --message "Sửa lỗi ..."
```

Khi thêm hoặc bỏ thư viện có code native, hoặc nâng SDK, phải **tăng `version` trong app.json** rồi build bản mới. Runtime version lấy theo `version`. Nếu không tăng, bản OTA có thể chạy trên bản build cũ thiếu thư viện và làm app lỗi.

### Số liệu

[`supabase/scripts/metrics.sql`](supabase/scripts/metrics.sql) gồm:

- Người dùng hoạt động (DAU/WAU/MAU).
- Tỉ lệ quay lại theo tuần đăng ký.
- Tỉ lệ người có từ 3 bạn trở lên.
- Check-in mỗi tuần.
- Dung lượng ảnh.
- Lỗi app trong 7 ngày gần nhất.

## Đưa lên iPhone (TestFlight)

Cần tài khoản [Apple Developer Program](https://developer.apple.com/programs/) (99 USD/năm). Không cần máy Mac vì Expo build trên cloud. Bundle ID iOS là `com.flycody.forket`, trùng package Android.

1. Làm xong mục **Trước khi phát hành** ở trên.
2. Chạy `npx testflight` rồi đăng nhập Apple khi được hỏi. Lệnh này build bằng profile `production`, tự tạo chứng chỉ và đẩy bản build lên TestFlight. Nếu được hỏi bật Push Notifications thì chọn Yes.
3. Mời người dùng thử trong App Store Connect → TestFlight:
   - Nhóm *External* có link công khai. Bản đầu tiên phải chờ Apple duyệt, và cần một tài khoản demo để Apple đăng nhập.
   - Mỗi bản build dùng được 90 ngày.

## Test

```bash
npx tsc --noEmit
npx expo lint
bash supabase/tests/run.sh
```

`run.sh` dựng một Postgres tạm trên máy (cần cài PostgreSQL 15 trở lên), chạy mọi file trong `supabase/migrations` rồi kiểm tra quyền truy cập, app bản cũ, tính năng mới và việc chạy lại migration. Script không đụng tới Supabase thật. Trên Windows chạy bằng Git Bash.

GitHub Actions ([`ci.yml`](.github/workflows/ci.yml)) chạy cả ba lệnh trên mỗi lần push và mỗi pull request.

## Kiểm tra quyền truy cập (RLS)

Dán [`supabase/tests/rls_checks.sql`](supabase/tests/rls_checks.sql) vào SQL Editor. Script tạo 3 tài khoản giả, kiểm tra các tình huống bạn bè / người lạ / tắt chia sẻ / chặn / tin nhắn riêng / Must try của nhóm / vòng quay minigame, rồi tự hoàn tác. Kết quả cuối là `ALL RLS CHECKS PASSED (rolled back)` hoặc `FAILED: <quy tắc bị hở>`.

## Ghi chú

- Ảnh nằm trong bucket Storage công khai. Danh sách bài đăng đã được bảo vệ, nhưng ai có đúng đường link ảnh vẫn mở được.
- Tile bản đồ lấy từ [OpenFreeMap](https://openfreemap.org), dữ liệu © [OpenStreetMap](https://www.openstreetmap.org/copyright).
