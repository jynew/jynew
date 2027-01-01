import React, { useEffect, useState, type ReactNode } from 'react';
import { ArrowUpRight, Coins, Github } from 'lucide-react';
import { JYX3_GITHUB_REPO_URL } from '../../core/mod/modAgentsDocs';
import { JYX3_STEAM_STORE_URL } from '../../core/store/steamWorkshop';
import { isTauriRuntime } from '../../platform/storage';
import { EquipmentArt, hasEquipmentArt } from './EquipmentArt';
import {
  getPortraitUrl,
  getFallbackPortraitUrl,
  getItemIconUrl,
  getFallbackItemIconUrl,
} from '../../assets/jyx2Assets';
import { useResolvedAsset } from '../../assets/assetResolver';
import { useGameStore } from '../../store/gameStore';
import { Back } from './controls/Controls';
import { t, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import { getModRules } from '../../core/rules/modRules';
import { getRoleMaxTili } from '../../core/rpg/roleLogic';
import type { RoleInstance } from '../../core/schema/saveSchema';

export const sampleId = 'jyx2-sample-ducheng';

export function SteamIcon(props: React.SVGProps<SVGSVGElement>) {
  useLocale();
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      {...props}
    >
      <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658a3.387 3.387 0 0 1 1.912-.59c.064 0 .127.003.19.008l2.861-4.142V8.91a4.528 4.528 0 0 1 4.524-4.524 4.528 4.528 0 0 1 4.524 4.524 4.528 4.528 0 0 1-4.524 4.524h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303a3.015 3.015 0 0 0-3.015-3.015 3.015 3.015 0 0 0-3.015 3.015 3.015 3.015 0 0 0 3.015 3.015 3.015 3.015 0 0 0 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z" />
    </svg>
  );
}

function handleExternalAnchorClick(e: React.MouseEvent<HTMLAnchorElement>, url: string) {
  if (!isTauriRuntime()) return;
  e.preventDefault();
  void import('@tauri-apps/api/core')
    .then(({ invoke }) => invoke('steam_open_url', { url, preferOverlay: false }))
    .catch(() => {
      window.open(url, '_blank', 'noopener,noreferrer');
    });
}

export function SteamLink({
  ref,
  href = JYX3_STEAM_STORE_URL,
  label = 'Steam',
  title = t('Steam 商店页面（《群侠传，启动！》）'),
}: {
  ref?: React.Ref<HTMLAnchorElement>;
  href?: string;
  label?: string;
  title?: string;
}) {
  useLocale();
  return (
    <a
      ref={ref}
      className="ink-steam"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      aria-label={t('{title}（新窗口打开）', { title })}
      onClick={(e) => handleExternalAnchorClick(e, href)}
    >
      <SteamIcon />
      {label}
      <ArrowUpRight aria-hidden="true" />
    </a>
  );
}

export function GitHubLink({ ref }: { ref?: React.Ref<HTMLAnchorElement> }) {
  useLocale();
  return (
    <a
      ref={ref}
      className="ink-github"
      href={JYX3_GITHUB_REPO_URL}
      target="_blank"
      rel="noopener noreferrer"
      data-key="g"
      title={t('GitHub 开源仓库（G）')}
      aria-label={t('GitHub 开源仓库（新窗口打开）')}
      onClick={(e) => handleExternalAnchorClick(e, JYX3_GITHUB_REPO_URL)}
    >
      <Github aria-hidden="true" />
      GitHub
      <ArrowUpRight aria-hidden="true" />
    </a>
  );
}

export function Portrait({
  id,
  name,
  large = false,
  onMissing,
}: {
  id?: string | number;
  name: string;
  large?: boolean;
  onMissing?: () => void;
}) {
  useLocale();
  const prefix = useGameStore((s) => s.activeMod.jyx2Meta?.assetHeadPrefix ?? 'head');
  const { url: resolved, pending } = useResolvedAsset(typeof id === 'string' && id.includes('/') ? id : undefined);
  const baseSrc = resolved || getPortraitUrl(id, name, prefix);
  const [retryCount, setRetryCount] = useState(0);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    setRetryCount(0);
    setRetryNonce(0);
  }, [baseSrc]);

  if (pending) {
    return <span className={large ? 'ink-figure' : 'ink-avatar'} aria-hidden="true" />;
  }

  const canCacheBust =
    retryNonce > 0 &&
    baseSrc &&
    !baseSrc.startsWith('data:') &&
    !baseSrc.startsWith('blob:');
  const src = canCacheBust
    ? `${baseSrc}${baseSrc.includes('?') ? '&' : '?'}_pr=${retryNonce}`
    : baseSrc;

  return (
    <img
      className={large ? 'ink-figure' : 'ink-avatar'}
      src={src}
      alt={name}
      draggable={false}
      onError={(e) => {
        if (baseSrc.startsWith('data:')) return;
        // Transient mobile network / IDB hiccups: retry twice before hiding or substituting fallback.
        if (retryCount < 2) {
          const next = retryCount + 1;
          const delayMs = next === 1 ? 350 : 900;
          setRetryCount(next);
          window.setTimeout(() => setRetryNonce(next), delayMs);
          return;
        }
        if (onMissing) {
          onMissing();
          return;
        }
        e.currentTarget.src = getFallbackPortraitUrl(id, name);
      }}
    />
  );
}
const illustrated = [
  '金疮药',
  '青竹解毒丸',
  '玉石榴酒',
  '培元固本丸',
  '扫叶剑法',
  '桥风剑法',
  '罗汉拳',
  '紫罂毒术',
  '烛影剑',
  '胜马靴',
  '青铜盔甲',
  '碧玉头盔',
  '铜钥匙',
  '玉镯子',
  '雪梨',
  '比武招亲帖',
];
const atlases: Record<string, string[]> = {
  items: illustrated,
  manuals: [
    '醉灯剑法',
    '护花功',
    '不灭心法',
    '驱魔神掌',
    '伏虎拳',
    '卷山狂刀',
    '摩柯观音泪',
    '落红剑法',
    '紫粟秘籍',
    '蓝翔步',
    '牛角拳',
    '隔山打牛掌',
    '渡城药鉴',
    '震狼一击',
    '无名指法',
    '惊鹭刀法',
  ],
  medicine: [
    '渡劫续命丹',
    '青梅止血丹',
    '生生不息丸',
    '奇香解毒丸',
    '馒头',
    '青竹补血膏',
    '千彩花',
    '药材',
    '熊胆固气丸',
    '十年陈酿罗大饼',
    '罗大饼',
    '蛇胆解毒丸',
    '玉石榴酒',
    '紫粟花',
    '金角牛肉',
    '紫罂散酒杯',
  ],
  relics: [
    '铁钥匙',
    '万烛书苑小钥匙',
    '钟鸣阁小钥匙',
    '骨骸坛子',
    '寿眉袈裟',
    '月光护甲',
    '将军甲',
    '狼皮护甲',
    '熊皮护甲',
    '无际甲',
    '十字形针头',
    '银两',
    '铜钥匙',
    '烛影剑',
    '雪梨',
    '金疮药',
  ],
};
export function ItemArt({ item }: { item: { name: string; iconId?: string | number } }) {
  useLocale();
  const sample = useGameStore((s) => s.activeMod.meta.id === sampleId);
  const custom = typeof item.iconId === 'string' && item.iconId.includes('/');
  const resolvedIcon = useResolvedAsset(custom ? String(item.iconId) : undefined);
  const url = resolvedIcon.pending ? undefined : resolvedIcon.url;
  if (sample && !custom) {
    for (const [name, labels] of Object.entries(atlases)) {
      const i = labels.indexOf(item.name);
      if (i >= 0)
        return (
          <span
            className={'ink-object ink-illustrated print-' + name}
            aria-hidden="true"
            style={{
              backgroundPosition: ((i % 4) * 100) / 3 + '% ' + (Math.floor(i / 4) * 100) / 3 + '%',
            }}
          />
        );
    }
    if (hasEquipmentArt(item.name)) return <EquipmentArt name={item.name} />;
  }
  return (
    <img
      className="ink-object"
      alt=""
      draggable={false}
      src={custom && resolvedIcon.pending ? undefined : (url || getItemIconUrl(item.iconId))}
      onError={(e) => {
        if (!e.currentTarget.src.startsWith('data:'))
          e.currentTarget.src = getFallbackItemIconUrl(item.iconId);
      }}
    />
  );
}
// Four brush-painted attacks followed by the 4 × 4 medallion atlas.
const artByName: Record<string, number> = {
  普通攻击: 0,
  扫叶剑法: 1,
  桥风剑法: 2,
  罗汉拳: 3,
  护花功: 4,
  摩柯观音泪: 4,
  青竹医术: 5,
  医疗: 5,
  毒蛇: 6,
  紫罂毒术: 6,
  用毒: 6,
  解毒: 7,
  天星满月弓: 8,
  暗器: 8,
  惊鹭刀法: 9,
  翔云双飞剑: 9,
  卷山狂刀: 10,
  破军枪法: 11,
  伏虎拳: 12,
  黑熊: 12,
  震狼一击: 13,
  野狼: 13,
  疾风烈焰掌: 14,
  落红剑法: 15,
  驱魔神掌: 16,
  醉灯剑法: 17,
  无名指法: 18,
  隔山打牛掌: 19,
  牛角拳: 0,
};
const artBySchool: Record<string, number> = {
  quanzhang: 0,
  yujian: 2,
  shuadao: 10,
  heal: 5,
  poison: 6,
  anqi: 8,
  neigong: 16,
  qimen: 18,
};
export function SkillArt({ name, category, iconUrl }: { name: string; category?: string; iconUrl?: string }) {
  useLocale();
  const trimmed = iconUrl?.trim() || undefined;
  const { url: resolved, pending } = useResolvedAsset(trimmed);
  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => {
    setBroken(false);
  }, [trimmed, resolved]);
  if (trimmed && !pending && resolved && !broken) {
    return (
      <span className="ink-art ink-art--custom" aria-hidden="true">
        <img src={resolved} alt="" draggable={false} onError={() => setBroken(true)} />
      </span>
    );
  }
  const i = Object.hasOwn(artByName, name) ? artByName[name] : (artBySchool[category ?? ''] ?? 0);
  const n = i < 4 ? 2 : 4;
  const cell = i < 4 ? i : i - 4;
  return (
    <span
      className={'ink-art' + (i < 4 ? '' : ' medallion')}
      aria-hidden="true"
      style={{
        backgroundPosition:
          ((cell % n) * 100) / (n - 1) + '% ' + (Math.floor(cell / n) * 100) / (n - 1) + '%',
      }}
    />
  );
}
/** Meter class for an inner-force bar, tinted by 内力性质: 阴 purple, 阳 gold, 调和 white. */
export function mpMeterKind(mpType?: string): string {
  return mpType === 'yin' || mpType === 'yang' || mpType === 'harmony' ? 'mp ' + mpType : 'mp';
}
export function Meter({
  value,
  total,
  kind = 'hp',
  delta = 0,
}: {
  value: number;
  total: number;
  kind?: string;
  delta?: number;
}) {
  useLocale();
  const pct = (n: number) => Math.max(0, Math.min(100, (n * 100) / Math.max(1, total)));
  return (
    <span className={'ink-meter ' + kind} aria-hidden="true">
      <i className="ink-trail" style={{ width: pct(value) + '%' }} />
      <i style={{ width: pct(value) + '%' }} />
      {!!delta && (
        <em style={{ left: pct(value - delta) + '%', width: pct(value) - pct(value - delta) + '%' }} />
      )}
    </span>
  );
}
export function Vitals({
  role,
  styles,
}: {
  role: { hp: number; maxHp: number; mp: number; maxMp: number; tili: number; mpType?: string };
  styles?: Partial<Record<'hp' | 'mp' | 'tili', { label?: string; labelColor?: string; valueColor?: string; hint?: string }>>;
}) {
  useLocale();
  const hooks = useGameStore((s) => s.modExtensionRuntime);
  const maxTili = 'characterId' in role ? getRoleMaxTili(role as RoleInstance, hooks) : getModRules().attrCaps.tili;
  return (
    <div className="ink-vitals">
      {(
        [
          ['hp', t('生命'), role.hp, role.maxHp, 'hp'],
          ['mp', t('内力'), role.mp, role.maxMp, mpMeterKind(role.mpType)],
          ['tili', t('体力'), role.tili, maxTili, 'tl'],
        ] as const
      ).map(([key, name, value, total, kind]) => {
        const st = styles?.[key];
        return (
          <div key={kind} title={st?.hint ? tMod(st.hint) : undefined}>
            <span style={st?.labelColor ? { color: st.labelColor } : undefined}>{st?.label ? tMod(st.label) : name}</span>
            <Meter {...{ value, total, kind }} />
            <span style={st?.valueColor ? { color: st.valueColor } : undefined}>
              {value} / {total}
            </span>
          </div>
        );
      })}
    </div>
  );
}
export function Purse({ amount, label = t('两') }: { amount: number; label?: string }) {
  useLocale();
  return (
    <span className="ink-purse">
      <Coins size={19} />
      {amount.toLocaleString()} <small>{label}</small>
    </span>
  );
}

export function Sheet({
  id,
  title,
  children,
  onBack,
  tools,
  keys,
  className = '',
  layer = 20,
  seal = t('江湖'),
}: {
  id: string;
  title: string;
  children: ReactNode;
  onBack: () => void;
  tools?: ReactNode;
  keys?: string;
  className?: string;
  layer?: number;
  seal?: string;
}) {
  useLocale();
  return (
    <section
      data-game-scope={id}
      data-layer={layer}
      className={'ink-sheet ink-paper ' + className}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{ zIndex: layer }}
    >
      <header className="ink-head">
        <span className="ink-seal">{seal}</span>
        <h2>{title}</h2>
        <div className="ink-tools">
          {tools}
          <Back onClick={onBack} keys={keys} />
        </div>
      </header>
      {children}
    </section>
  );
}
export function Confirm({
  title,
  children,
  cancel,
  confirm,
  yes = t('确定'),
  no = t('取消'),
  risk = false,
}: {
  title: string;
  children: ReactNode;
  cancel: () => void;
  confirm: () => void;
  yes?: string;
  no?: string;
  risk?: boolean;
}) {
  useLocale();
  return (
    <div
      className="ink-shade"
      data-game-scope="confirm"
      data-layer="90"
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
    >
      <section className="ink-dialog ink-paper">
        <h2>{title}</h2>
        <div className="ink-message" data-scroll="">
          {children}
        </div>
        <div className="ink-actions">
          <button data-command="back" data-default className="ink-btn" onClick={cancel}>
            {no}
          </button>
          <button className={risk ? 'ink-danger' : 'ink-primary'} onClick={confirm}>
            {yes}
          </button>
        </div>
      </section>
    </div>
  );
}

/**
 * True for a neutral grey hex colour (`#808080`, `#8a8a8a`, `#999`): V1 MODs use it for
 * "inactive / not yet earned" text, which the 41% tint below would make indistinguishable from body text.
 */
export function isNeutralGreyColor(color: string): boolean {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return false;
  const hex = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const max = Math.max(r, g, b);
  return max - Math.min(r, g, b) <= 12 && max >= 0x60 && max <= 0xc8;
}

export interface RichWuxiaRun {
  text: string;
  color?: string;
  /** CSS font-size em multiplier mapped from Unity `<size=N>` relative to 24px, clamped to `[0.75, 1.5]`. */
  sizeEm?: number;
  bold?: boolean;
  italic?: boolean;
}

const RICH_TAG_RE = /<(\/?)(color|size|b|i)(?:=([^>]*))?>/gi;

/** Parses nested Unity-style `<color=...>`, `<size=N>`, `<b>`, `<i>` tags into flat styled runs. */
export function parseRichWuxiaRuns(raw: string): RichWuxiaRun[] {
  const src = String(raw ?? '');
  if (!src) return [];
  const colorStack: string[] = [];
  const sizeStack: number[] = [];
  let boldDepth = 0;
  let italicDepth = 0;
  const runs: RichWuxiaRun[] = [];
  let lastIndex = 0;

  const pushText = (text: string) => {
    if (!text) return;
    const run: RichWuxiaRun = { text };
    if (colorStack.length) run.color = colorStack[colorStack.length - 1];
    if (sizeStack.length) run.sizeEm = sizeStack[sizeStack.length - 1];
    if (boldDepth > 0) run.bold = true;
    if (italicDepth > 0) run.italic = true;
    runs.push(run);
  };

  RICH_TAG_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = RICH_TAG_RE.exec(src)) !== null) {
    if (m.index > lastIndex) {
      pushText(src.slice(lastIndex, m.index));
    }
    const isClose = m[1] === '/';
    const tag = m[2].toLowerCase();
    const arg = m[3]?.trim();
    if (tag === 'color') {
      if (isClose) {
        if (colorStack.length) colorStack.pop();
      } else if (arg) {
        colorStack.push(arg);
      }
    } else if (tag === 'size') {
      if (isClose) {
        if (sizeStack.length) sizeStack.pop();
      } else if (arg) {
        const px = Number.parseFloat(arg);
        if (Number.isFinite(px) && px > 0) {
          sizeStack.push(Math.max(0.75, Math.min(1.5, Number((px / 24).toFixed(3)))));
        }
      }
    } else if (tag === 'b') {
      if (isClose) boldDepth = Math.max(0, boldDepth - 1);
      else boldDepth += 1;
    } else if (tag === 'i') {
      if (isClose) italicDepth = Math.max(0, italicDepth - 1);
      else italicDepth += 1;
    }
    lastIndex = RICH_TAG_RE.lastIndex;
  }
  if (lastIndex < src.length) {
    pushText(src.slice(lastIndex));
  }
  return runs;
}

/** `strength`: percent of the marked colour kept; the rest is the surrounding text colour. */
export function renderRichWuxiaText(raw: string, strength = 41): React.ReactNode {
  const runs = parseRichWuxiaRuns(raw);
  if (runs.length === 0) return raw;
  return runs.map((run, idx) => {
    if (!run.color && !run.sizeEm && !run.bold && !run.italic) {
      return <React.Fragment key={idx}>{run.text}</React.Fragment>;
    }
    const style: React.CSSProperties = {};
    if (run.color) {
      if (isNeutralGreyColor(run.color)) {
        style.opacity = 0.5;
      } else {
        style.color = `color-mix(in srgb, ${run.color} ${strength}%, currentColor)`;
      }
    }
    if (run.sizeEm) {
      style.fontSize = `${run.sizeEm}em`;
    }
    if (run.italic) {
      style.fontStyle = 'italic';
    }
    const isBold = Boolean(run.bold || (run.color && !isNeutralGreyColor(run.color)));
    return (
      <span key={idx} style={style} className={isBold ? 'font-bold' : undefined}>
        {run.text}
      </span>
    );
  });
}
