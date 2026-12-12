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
export default function Root({ children }: PropsWithChildren) {
  const { bodyAttributes, bodyNodes, htmlAttributes, headNodes } = useServerDocumentContext();
  return (
    <html lang="vi" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />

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
        <style dangerouslySetInnerHTML={{ __html: 'body { background-color: #F6F0E1; }' }} />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
