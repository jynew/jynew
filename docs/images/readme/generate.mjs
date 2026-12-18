// Regenerates the README link cards: node docs/images/readme/generate.mjs docs/images/readme
// Needs jyx3 dependencies installed (uses jyx3's sharp to crop the screenshot backgrounds).
import { writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
const sharp = createRequire(new URL('../../../jyx3/package.json', import.meta.url))('sharp');
const out = process.argv[2];
mkdirSync(out, { recursive: true });

// Screenshot backgrounds: a crop of a homepage screenshot (docs/images/jyx3), scaled to 720×240
// (2× the card), embedded as a base64 JPEG because GitHub's <img> SVGs cannot load external files.
const shots = {
  play:   { file: 'tactical-battle-liupai-vfx.webp', crop: { left: 200, top: 180, width: 880, height: 293 } },
  studio: { file: 'studio-3d-scene.webp',            crop: { left: 0,   top: 60,  width: 1050, height: 350 } },
  steam:  { file: 'explore-world-map.webp',          crop: { left: 200, top: 90,  width: 880, height: 293 } },
};
const shotData = {};
for (const [kind, s] of Object.entries(shots)) {
  const buf = await sharp(`${here}../jyx3/${s.file}`).extract(s.crop).resize(720, 240)
    .jpeg({ quality: 72, mozjpeg: true }).toBuffer();
  shotData[kind] = `data:image/jpeg;base64,${buf.toString('base64')}`;
}

const SERIF = "'Noto Serif SC','Source Han Serif SC','Songti SC','STSong','SimSun',Georgia,serif";
const SANS = "-apple-system,'Segoe UI','Noto Sans SC','PingFang SC','Microsoft YaHei',Helvetica,Arial,sans-serif";

const icons = {
  play: `<circle cx="0" cy="0" r="27" fill="none" stroke="currentColor" stroke-width="2.5"/>
         <path d="M-8,-13 L14,0 L-8,13 Z" fill="currentColor"/>`,
  studio: `<rect x="-25" y="-20" width="50" height="40" rx="6" fill="none" stroke="currentColor" stroke-width="2.5"/>
           <line x1="-25" y1="-10" x2="25" y2="-10" stroke="currentColor" stroke-width="2.5"/>
           <circle cx="-18" cy="-15" r="1.8" fill="currentColor"/><circle cx="-12" cy="-15" r="1.8" fill="currentColor"/>
           <path d="M-8,-2 L-15,5 L-8,12 M8,-2 L15,5 L8,12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
           <line x1="3" y1="-3" x2="-3" y2="13" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>`,
  steam: `<path d="M0,-24 L0,6 M-11,-5 L0,6 L11,-5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M-24,4 L-24,18 Q-24,22 -20,22 L20,22 Q24,22 24,18 L24,4" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
};

const themes = {
  play:   { a: '#5c0d0d', b: '#9a2f0a', accent: '#fbbf24', ink: '#fff7e6' },
  studio: { a: '#062a27', b: '#0c5a54', accent: '#5eead4', ink: '#ecfeff' },
  steam:  { a: '#081220', b: '#16304f', accent: '#66c0f4', ink: '#eef6ff' },
};

const text = {
  en: {
    play:   { title: 'Play Online', sub: 'DEMO · no install' },
    studio: { title: 'XiaStart STUDIO', sub: 'Online editor DEMO' },
    steam:  { title: 'Get on Steam', sub: 'Full desktop version' },
  },
  'zh-CN': {
    play:   { title: '在线游玩', sub: 'DEMO · 免安装' },
    studio: { title: '侠启STUDIO', sub: '在线编辑 DEMO' },
    steam:  { title: 'Steam 下载', sub: '桌面完整版' },
  },
  'zh-TW': {
    play:   { title: '線上遊玩', sub: 'DEMO · 免安裝' },
    studio: { title: '俠啟STUDIO', sub: '線上編輯 DEMO' },
    steam:  { title: 'Steam 下載', sub: '桌面完整版' },
  },
  ja: {
    play:   { title: 'オンラインプレイ', sub: 'DEMO · インストール不要' },
    studio: { title: 'XiaStart STUDIO', sub: 'オンライン編集 DEMO' },
    steam:  { title: 'Steamで入手', sub: 'デスクトップ完全版' },
  },
  ko: {
    play:   { title: '온라인 플레이', sub: 'DEMO · 설치 불필요' },
    studio: { title: 'XiaStart STUDIO', sub: '온라인 편집 DEMO' },
    steam:  { title: 'Steam에서 받기', sub: '데스크톱 정식판' },
  },
};

// Approximate text width in em: CJK/kana/hangul ≈ 1em, others ≈ 0.6em.
const emWidth = (str) => [...str].reduce((w, c) => w + (/[\u2E80-\uFFEF]/.test(c) ? 1 : 0.6), 0);

// Card: screenshot on the right 5/6, dissolving leftward into the theme colour behind icon + text.
function card(kind, lang) {
  const t = themes[kind], s = text[lang][kind];
  const id = `${kind}-${lang}`;
  const titleSize = Math.min(28, Math.floor(232 / emWidth(s.title)));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="120" viewBox="0 0 360 120" role="img" aria-label="${s.title} — ${s.sub}">
<defs>
  <linearGradient id="fade-${id}" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="${t.a}"/><stop offset=".28" stop-color="${t.a}" stop-opacity=".92"/>
    <stop offset=".62" stop-color="${t.b}" stop-opacity=".45"/><stop offset="1" stop-color="${t.b}" stop-opacity=".12"/>
  </linearGradient>
  <linearGradient id="vig-${id}" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#000" stop-opacity=".25"/><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/>
  </linearGradient>
  <linearGradient id="shine-${id}" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".18"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
  </linearGradient>
  <filter id="sh-${id}" x="-10%" y="-30%" width="120%" height="160%"><feDropShadow dx="0" dy="1.5" stdDeviation="1.8" flood-color="#000" flood-opacity=".85"/></filter>
  <clipPath id="clip-${id}"><rect x="1" y="1" width="358" height="118" rx="16"/></clipPath>
</defs>
<g clip-path="url(#clip-${id})">
  <rect width="360" height="120" fill="${t.a}"/>
  <image x="60" y="0" width="300" height="120" preserveAspectRatio="xMidYMid slice" href="${shotData[kind]}"/>
  <rect width="360" height="120" fill="url(#fade-${id})"/>
  <rect width="360" height="120" fill="url(#vig-${id})"/>
  <rect x="-120" y="-20" width="80" height="160" fill="url(#shine-${id})" transform="skewX(-20)">
    <animate attributeName="x" values="-160;-160;480" keyTimes="0;0.55;1" dur="4.5s" repeatCount="indefinite"/>
  </rect>
</g>
<rect x="1" y="1" width="358" height="118" rx="16" fill="none" stroke="${t.accent}" stroke-opacity=".8" stroke-width="2"/>
<g transform="translate(58,60)" color="${t.accent}">
  <circle r="38" fill="#000" fill-opacity=".35" stroke="${t.accent}" stroke-opacity=".35"/>
  ${icons[kind]}
</g>
<g font-family="${SANS}" filter="url(#sh-${id})">
  <text x="112" y="58" font-family="${SERIF}" font-size="${titleSize}" font-weight="900" fill="${t.ink}">${s.title}</text>
  <text x="113" y="84" font-size="14" font-weight="700" letter-spacing="1" fill="${t.accent}">${s.sub}</text>
</g>
</svg>
`;
}

for (const lang of Object.keys(text)) for (const kind of Object.keys(themes)) {
  writeFileSync(`${out}/${kind}-${lang}.svg`, card(kind, lang));
}
