import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * Khung HTML của bản web (chỉ chạy lúc render trên server, không vào app iOS / Android).
 * Thêm manifest + icon để "Thêm vào Màn hình chính" trên Safari / Chrome
 * mở Forket toàn màn hình như một app (không có thanh địa chỉ).
 *
 * headNodes / bodyNodes: tiêu đề + thẻ xem trước link (generateMetadata), CSS, script của app.
 * Bỏ sót là trang mất tiêu đề và không chạy được → giữ nguyên như khung mặc định của Expo Router.
 */
const GLOBAL_CSS = `
body { background-color: #F6F0E1; }
@supports (-webkit-touch-callout: none) {
  input, textarea, select { font-size: 16px !important; }
}
`;

// iOS: thêm maximum-scale=1 → Safari không tự zoom khi chạm ô nhập (người dùng vẫn phóng to bằng 2 ngón được).
// Android giữ nguyên để không chặn phóng to.
const IOS_VIEWPORT = `(function () {
  var ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!ios) return;
  var m = document.querySelector('meta[name=viewport]');
  if (m && m.content.indexOf('maximum-scale') < 0) m.content += ', maximum-scale=1';
})();`;

export default function Root({ children }: PropsWithChildren) {
  const { bodyAttributes, bodyNodes, htmlAttributes, headNodes } = useServerDocumentContext();
  return (
    <html lang="vi" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <script dangerouslySetInnerHTML={{ __html: IOS_VIEWPORT }} />

        {/* Cài lên màn hình chính */}
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Forket" />
        {/* Nền kem + chữ tối: thanh trạng thái để mặc định (chữ đen), không đè lên nội dung */}
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="theme-color" content="#F6F0E1" />

        <ScrollViewStyleReset />
        {/* iOS Safari tự phóng to khi chạm vào ô nhập chữ < 16px và không thu lại → ép 16px (chỉ iOS) */}
        <style dangerouslySetInnerHTML={{ __html: GLOBAL_CSS }} />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
