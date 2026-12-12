// Widget màn hình chính iOS: ảnh check-in mới nhất của bạn bè (kiểu Locket).
// Sửa file này hoặc app.json thì chạy lại `npx expo prebuild -p ios --clean` (EAS tự làm khi build).
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'widget',
  name: 'ForketWidget',
  displayName: 'Forket',
  bundleIdentifier: '.widget',
  // containerBackground / contentMarginsDisabled cần iOS 17
  deploymentTarget: '17.0',
  frameworks: ['SwiftUI', 'WidgetKit'],
  // Cùng bảng màu với app (src/constants/theme.ts), có bản tối
  colors: {
    $accent: { light: '#1E5631', dark: '#3A9158' },
    $widgetBackground: { light: '#F6F0E1', dark: '#17130E' },
    brand: { light: '#1E5631', dark: '#6BC283' },
    paper: { light: '#F6F0E1', dark: '#17130E' },
    ink: { light: '#241A12', dark: '#F3EBDD' },
  },
  entitlements: {
    // Cùng App Group với app: app ghi khoá widget, widget đọc
    'com.apple.security.application-groups': config.ios.entitlements['com.apple.security.application-groups'],
  },
});
