interface PortraitPalette {
  bg1: string;
  bg2: string;
  robe: string;
  trim: string;
  hair: string;
  skin: string;
  accent: string;
  hat?: 'crown' | 'hood' | 'band' | 'bun' | 'bamboo_hat';
  beard?: boolean;
}

const PALETTES: Record<string, PortraitPalette> = {
  hero_azure: {
    bg1: '#172a3a',
    bg2: '#0f1722',
    robe: '#26547c',
    trim: '#d9a043',
    hair: '#1a1a24',
    skin: '#f0cbb0',
    accent: '#4ea8de',
    hat: 'band',
  },
  swordswoman: {
    bg1: '#23192d',
    bg2: '#130e1c',
    robe: '#5e2b5c',
    trim: '#f3d58d',
    hair: '#17151c',
    skin: '#f6d8c4',
    accent: '#c77dff',
    hat: 'bun',
  },
  iron_hero: {
    bg1: '#2c1e16',
    bg2: '#160f0a',
    robe: '#7c3f1d',
    trim: '#c9a66b',
    hair: '#221c18',
    skin: '#dfa882',
    accent: '#e07a5f',
    hat: 'band',
    beard: true,
  },
  elder_sage: {
    bg1: '#1a2a24',
    bg2: '#0d1612',
    robe: '#3d5a52',
    trim: '#e2d4b7',
    hair: '#dcdcdc',
    skin: '#ecd0b9',
    accent: '#81b29a',
    hat: 'crown',
    beard: true,
  },
  sect_master: {
    bg1: '#1b263b',
    bg2: '#0d1b2a',
    robe: '#2d4b73',
    trim: '#e0b354',
    hair: '#a9b4c2',
    skin: '#ebd0b8',
    accent: '#98c1d9',
    hat: 'crown',
    beard: true,
  },
  bandit_chief: {
    bg1: '#2b1414',
    bg2: '#140909',
    robe: '#4a2525',
    trim: '#b07d4f',
    hair: '#2a2220',
    skin: '#d9a37e',
    accent: '#e63946',
    hat: 'bamboo_hat',
    beard: true,
  },
  shadow_lord: {
    bg1: '#1f0d24',
    bg2: '#0b050f',
    robe: '#2b123f',
    trim: '#9d4edd',
    hair: '#e5e5e5',
    skin: '#d8c8cf',
    accent: '#ff4d6d',
    hat: 'hood',
  },
  merchant: {
    bg1: '#2a2417',
    bg2: '#16130b',
    robe: '#7f6233',
    trim: '#f4d35e',
    hair: '#2b241d',
    skin: '#edc7a6',
    accent: '#ee964b',
    hat: 'crown',
  },
};

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const portraitCache = new Map<string, string>();
const iconCache = new Map<string, string>();

export function getPortraitDataUri(portraitId: string, name = '侠'): string {
  const key = `${portraitId}:${name}`;
  const cached = portraitCache.get(key);
  if (cached) return cached;

  const fallbackKeys = Object.keys(PALETTES);
  const pal =
    PALETTES[portraitId] ??
    PALETTES[fallbackKeys[hashSeed(portraitId) % fallbackKeys.length]];
  const initial = (name || '侠').slice(0, 1);

  const hatSvg =
    pal.hat === 'bamboo_hat'
      ? `<polygon points="10,42 50,18 90,42" fill="#8b6f47" stroke="#533e22" stroke-width="2"/>`
      : pal.hat === 'crown'
        ? `<rect x="42" y="16" width="16" height="12" rx="3" fill="${pal.trim}"/><circle cx="50" cy="22" r="3" fill="${pal.accent}"/>`
        : pal.hat === 'hood'
          ? `<path d="M26,65 Q24,20 50,16 Q76,20 74,65 Z" fill="${pal.robe}" stroke="${pal.trim}" stroke-width="1.5"/>`
          : pal.hat === 'bun'
            ? `<circle cx="50" cy="20" r="8" fill="${pal.hair}"/><rect x="38" y="21" width="24" height="2.5" rx="1" fill="${pal.trim}"/>`
            : `<rect x="31" y="29" width="38" height="4.5" rx="2" fill="${pal.accent}"/>`;

  const beardSvg = pal.beard
    ? `<path d="M40,58 Q50,74 60,58 Q55,66 50,67 Q45,66 40,58 Z" fill="${pal.hair}" opacity="0.88"/>`
    : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${pal.bg1}"/>
        <stop offset="100%" stop-color="${pal.bg2}"/>
      </linearGradient>
    </defs>
    <rect width="100" height="100" rx="10" fill="url(#bg)"/>
    <circle cx="76" cy="22" r="14" fill="${pal.accent}" opacity="0.14"/>
    <path d="M18,100 Q25,70 50,68 Q75,70 82,100 Z" fill="${pal.robe}"/>
    <path d="M41,68 L50,86 L59,68" fill="none" stroke="${pal.trim}" stroke-width="3"/>
    <rect x="44" y="56" width="12" height="14" rx="4" fill="${pal.skin}"/>
    <circle cx="50" cy="43" r="17" fill="${pal.hair}"/>
    <ellipse cx="50" cy="46" rx="13.5" ry="15" fill="${pal.skin}"/>
    <path d="M36,42 Q50,27 64,42 Q58,34 50,35 Q42,34 36,42 Z" fill="${pal.hair}"/>
    <circle cx="44" cy="46" r="1.8" fill="#1b1b1b"/>
    <circle cx="56" cy="46" r="1.8" fill="#1b1b1b"/>
    <path d="M46,54 Q50,56.5 54,54" fill="none" stroke="#8d5542" stroke-width="1.5" stroke-linecap="round"/>
    ${hatSvg}
    ${beardSvg}
    <rect x="6" y="74" width="16" height="18" rx="3" fill="#8f2424" opacity="0.88"/>
    <text x="14" y="87" font-size="11" text-anchor="middle" fill="#f7ead4" font-family="'Microsoft YaHei', 'SimHei', sans-serif">${initial}</text>
  </svg>`;

  const uri = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  portraitCache.set(key, uri);
  return uri;
}

export function getItemIconDataUri(iconId: string): string {
  const cached = iconCache.get(iconId);
  if (cached) return cached;

  let glyph = '';
  let bg = '#1e242d';
  let stroke = '#d9a043';

  switch (iconId) {
    case 'sword':
      bg = '#1b2638';
      stroke = '#7cc6fe';
      glyph = `<line x1="16" y1="48" x2="48" y2="16" stroke="${stroke}" stroke-width="4" stroke-linecap="round"/>
               <line x1="20" y1="36" x2="28" y2="44" stroke="#d9a043" stroke-width="4" stroke-linecap="round"/>
               <polygon points="46,14 52,12 50,18" fill="#e0fbfc"/>`;
      break;
    case 'blade':
      bg = '#291c1b';
      stroke = '#f28482';
      glyph = `<path d="M18,46 Q30,28 48,14 Q42,30 24,46 Z" fill="${stroke}" opacity="0.9"/>
               <line x1="16" y1="48" x2="24" y2="40" stroke="#d9a043" stroke-width="4"/>`;
      break;
    case 'armor':
      bg = '#1e2a24';
      stroke = '#81b29a';
      glyph = `<path d="M18,18 L26,14 L32,19 L38,14 L46,18 L48,30 L42,32 L42,48 L22,48 L22,32 L16,30 Z" fill="${stroke}" opacity="0.85" stroke="#e2d4b7" stroke-width="2"/>`;
      break;
    case 'pill':
    case 'potion':
      bg = '#2a1926';
      stroke = '#ff6b6b';
      glyph = `<path d="M26,16 L38,16 L36,24 Q46,30 44,42 Q42,50 32,50 Q22,50 20,42 Q18,30 28,24 Z" fill="${stroke}" opacity="0.85" stroke="#f7ede2" stroke-width="2"/>`;
      break;
    case 'herb':
      bg = '#162921';
      stroke = '#52b788';
      glyph = `<path d="M32,48 L32,20 M32,36 Q20,30 18,20 Q28,22 32,36 M32,30 Q44,24 46,14 Q36,16 32,30" stroke="${stroke}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
      break;
    case 'dart':
      bg = '#232028';
      stroke = '#c77dff';
      glyph = `<polygon points="32,12 37,27 52,32 37,37 32,52 27,37 12,32 27,27" fill="${stroke}" opacity="0.9"/>`;
      break;
    case 'token':
      bg = '#282214';
      stroke = '#f4d35e';
      glyph = `<circle cx="32" cy="32" r="15" fill="none" stroke="${stroke}" stroke-width="3.5"/>
               <rect x="27" y="27" width="10" height="10" fill="none" stroke="${stroke}" stroke-width="2.5"/>`;
      break;
    case 'scroll':
    default:
      bg = '#241f18';
      stroke = '#e9c46a';
      glyph = `<rect x="18" y="16" width="28" height="32" rx="4" fill="#f3e5c8" stroke="${stroke}" stroke-width="2.5"/>
               <line x1="23" y1="24" x2="41" y2="24" stroke="#5e4628" stroke-width="2"/>
               <line x1="23" y1="31" x2="41" y2="31" stroke="#5e4628" stroke-width="2"/>
               <line x1="23" y1="38" x2="36" y2="38" stroke="#5e4628" stroke-width="2"/>`;
      break;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect width="64" height="64" rx="10" fill="${bg}" stroke="${stroke}" stroke-opacity="0.4" stroke-width="2"/>
    ${glyph}
  </svg>`;

  const uri = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  iconCache.set(iconId, uri);
  return uri;
}
