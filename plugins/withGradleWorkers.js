// Giới hạn số tác vụ Gradle chạy song song khi build Android.
// Máy build EAS (4 vCPU, ~16 GB RAM) hết RAM khi biên dịch C++ của Skia + Reanimated + Worklets cùng lúc
// (clang bị "Killed"). Mỗi tác vụ C++ đã tự dùng hết các nhân, nên 2 tác vụ một lúc là đủ nhanh.
const { withGradleProperties } = require('expo/config-plugins');

function setProp(props, key, value) {
  const existing = props.find((p) => p.type === 'property' && p.key === key);
  if (existing) existing.value = value;
  else props.push({ type: 'property', key, value });
}

module.exports = function withGradleWorkers(config, { maxWorkers = 2 } = {}) {
  return withGradleProperties(config, (cfg) => {
    setProp(cfg.modResults, 'org.gradle.workers.max', String(maxWorkers));
    return cfg;
  });
};
