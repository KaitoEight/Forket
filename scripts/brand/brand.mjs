// Bộ nhận diện Forket: ghim bản đồ (kem) + nĩa (xanh lá dong) trên nền lá dong có vân lá
export const C = { leaf: '#1E5631', leafDark: '#133A21', leafLight: '#2C7445', cream: '#FFF6E3', caramel: '#C8892E', bg: '#F6F0E1' };

// Ghim + nĩa, vẽ trong khung 1024, tâm ghim (512,440)
export const pin = (fill = C.cream, fork = C.leaf) => `
  <path d="M512 868 C 446 774 266 626 266 446 A 246 246 0 1 1 758 446 C 758 626 578 774 512 868 Z" fill="${fill}"/>
  <g fill="${fork}">
    <rect x="433" y="290" width="30" height="150" rx="15"/>
    <rect x="497" y="276" width="30" height="164" rx="15"/>
    <rect x="561" y="290" width="30" height="150" rx="15"/>
    <path d="M433 420 H591 V452 C591 500 556 522 530 528 V642 C530 654 522 662 512 662 C502 662 494 654 494 642 V528 C468 522 433 500 433 452 Z"/>
  </g>
`;

// Nền: gradient lá dong + 1 tàu lá chuối mờ với gân lá
export const leafBg = () => `
  <defs>
    <radialGradient id="g" cx="30%" cy="22%" r="95%">
      <stop offset="0" stop-color="${C.leafLight}"/>
      <stop offset="0.55" stop-color="${C.leaf}"/>
      <stop offset="1" stop-color="${C.leafDark}"/>
    </radialGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#g)"/>
  <clipPath id="leafClip"><path d="M512 -60 C 900 160 900 860 512 1090 C 124 860 124 160 512 -60 Z"/></clipPath>
  <g opacity="0.14" transform="rotate(-32 512 512)">
    <path d="M512 -60 C 900 160 900 860 512 1090 C 124 860 124 160 512 -60 Z" fill="#ffffff" opacity="0.4"/>
    <g clip-path="url(#leafClip)" stroke="#ffffff" fill="none">
      <path d="M512 -60 V1090" stroke-width="12"/>
      ${Array.from({ length: 14 }, (_, i) => { const y = 10 + i * 76; return `<path d="M512 ${y + 40} Q 690 ${y - 10} 860 ${y - 90}" stroke-width="5"/><path d="M512 ${y + 40} Q 334 ${y - 10} 164 ${y - 90}" stroke-width="5"/>`; }).join('')}
    </g>
  </g>`;

const svg = (body, size = 1024) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">${body}</svg>`;
const shadow = `<ellipse cx="512" cy="880" rx="110" ry="20" fill="#0B2614" opacity="0.45"/>`;
// scale quanh tâm (512,512)
const scaled = (s, body) => `<g transform="translate(512 512) scale(${s}) translate(-512 -540)">${body}</g>`;

export const assets = {
  // iOS + icon chung: full bleed, không trong suốt
  'icon.png': { size: 1024, svg: svg(leafBg() + scaled(0.9, shadow + pin())) },
  // Android adaptive: nền + tiền cảnh trong vùng an toàn 66%
  'android-icon-background.png': { size: 1024, svg: svg(leafBg()) },
  'android-icon-foreground.png': { size: 1024, svg: svg(scaled(0.56, shadow + pin())) },
  // Monochrome: chỉ dùng kênh alpha → nĩa là lỗ khoét trong ghim
  'android-icon-monochrome.png': { size: 1024, svg: svg(`<defs><mask id="m"><rect width="1024" height="1024" fill="#000"/>${scaled(0.56, pin('#fff', '#000'))}</mask></defs><rect width="1024" height="1024" fill="#fff" mask="url(#m)"/>`) },
  // Splash: logo trên nền kem (màu nền đặt trong app.json)
  'splash-icon.png': { size: 512, svg: svg(scaled(0.92, pin(C.leaf, C.cream)), 512) },
  'splash-icon-dark.png': { size: 512, svg: svg(scaled(0.92, pin(C.cream, C.leaf)), 512) },
  'favicon.png': { size: 48, svg: svg(`<rect width="1024" height="1024" rx="200" fill="${C.leaf}"/>` + scaled(1.05, pin()), 48) },
};
