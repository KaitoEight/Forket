/**
 * Lọc từ thô tục ở những chỗ nhiều người thấy (lời nhắn trên ảnh, tên quán, đánh giá, tên hiển thị, tên nhóm).
 * Chỉ khớp nguyên từ, và bỏ các từ không dấu dễ trùng chữ thường (lon = lon bia, cac = các, buoi = buổi…).
 */
const WORDS = [
  // tiếng Việt
  'địt', 'đụ', 'đụ má', 'đù má', 'lồn', 'cặc', 'buồi', 'đĩ', 'đéo', 'óc chó',
  'đm', 'đmm', 'đcm', 'đkm', 'dmm', 'dcm', 'dkm', 'dit', 'vcl', 'vkl', 'vcc', 'clgt',
  // tiếng Anh
  'fuck', 'fucking', 'fucker', 'motherfucker', 'shit', 'bitch', 'cunt', 'pussy', 'asshole',
  'whore', 'slut', 'faggot', 'nigger', 'nigga',
];

// Chữ cái tiếng Việt / Latin + số: ký tự khác là ranh giới từ
const LETTER = '0-9A-Za-z\\u00C0-\\u1EF9';
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Từ dài trước để "đụ má" được khớp trọn trước "đụ"
const ALTERNATIVES = [...WORDS]
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join('|');
const PATTERN = new RegExp(`(^|[^${LETTER}])(${ALTERNATIVES})(?=$|[^${LETTER}])`, 'gi');

const nfc = (text: string) => (typeof text.normalize === 'function' ? text.normalize('NFC') : text);

/** Thay từ thô tục bằng dấu * (giữ nguyên độ dài) */
export function cleanText(text: string): string {
  return nfc(text).replace(PATTERN, (_match, before: string, word: string) => before + '*'.repeat(word.length));
}

export function hasProfanity(text: string): boolean {
  return cleanText(text) !== nfc(text);
}
