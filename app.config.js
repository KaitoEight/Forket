// Mở rộng app.json: tự bật Firebase Cloud Messaging (thông báo đẩy Android) khi có file google-services.json.
// Cách có file: Firebase Console → Project settings → app Android "com.flycody.forket" → tải google-services.json
// đặt ở thư mục gốc dự án, HOẶC tạo EAS file secret tên GOOGLE_SERVICES_JSON (eas env:create --type file).
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const local = path.join(__dirname, 'google-services.json');
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || (fs.existsSync(local) ? './google-services.json' : undefined);
  if (!googleServicesFile) return config;
  return { ...config, android: { ...config.android, googleServicesFile } };
};
