// ML Kit tải sẵn model khi cài app theo khoá com.google.mlkit.vision.DEPENDENCIES.
// expo-camera khai báo "barcode_ui", module food-mask cần "subject_segment" → gộp lại ở manifest của app
// (ưu tiên cao nhất) và ghi đè giá trị của các thư viện bằng tools:replace.
const { withAndroidManifest } = require('expo/config-plugins');

const NAME = 'com.google.mlkit.vision.DEPENDENCIES';

module.exports = function withMlKitDependencies(config, { models = ['barcode_ui', 'subject_segment'] } = {}) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    manifest.$ = { ...manifest.$, 'xmlns:tools': 'http://schemas.android.com/tools' };
    const app = manifest.application?.[0];
    if (!app) return cfg;
    const items = (app['meta-data'] ??= []);
    const entry = {
      $: { 'android:name': NAME, 'android:value': models.join(','), 'tools:replace': 'android:value' },
    };
    const i = items.findIndex((m) => m.$?.['android:name'] === NAME);
    if (i >= 0) items[i] = entry;
    else items.push(entry);
    return cfg;
  });
};
