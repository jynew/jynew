import { useRef, useState } from 'react';
import { Eye, RotateCcw, Sun } from 'lucide-react';
import {
  AtmosphereParticleSchema, SceneAtmosphereSchema, SceneThemeSchema,
  type SceneAtmosphere, type SceneAtmospherePreset, type SceneDef, type SceneTheme,
} from '../../../core/schema/modSchema';
import type { GraphicsQuality } from '../../../engine/core/types';
import { GRAPHICS_LEVELS } from '../../../engine/core/graphicsQuality';
import { t as tr } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

type Values = Required<SceneAtmosphere>;
type Scalar = { [K in keyof Values]: Values[K] extends number ? K : never }[keyof Values];

const themes: Record<SceneTheme, string> = {
  village: '村落', bamboo: '竹林', manor: '山庄', world: '大地图',
  snow: '雪地', night_inn: '夜间客栈', altar: '祭坛',
};
const particleLabels: Record<Values['particleMode'], string> = {
  none: '关', motes: '浮光', blossom: '花瓣', snow: '落雪',
  firefly: '萤火', embers: '余烬', dust: '微尘', rain: '落雨', hail: '冰雹',
};
const qualities = { low: '流畅', medium: '均衡', high: '高清', extreme: '极致' };
const tabs = ['后处理', '光影', '环境'] as const;
const row = 'grid grid-cols-[4.4rem_minmax(0,1fr)_3rem_1.2rem] items-center gap-1 text-[11px]';
const select = 'min-w-0 rounded border border-stone-700/75 bg-stone-900 px-1 py-1 text-[11px] text-stone-200';

interface Props {
  scene: SceneDef;
  defaults?: Values;
  quality: GraphicsQuality;
  presets?: SceneAtmospherePreset[];
  onQuality: (quality: GraphicsQuality) => void;
  onTheme: (theme: SceneTheme) => void;
  onPreview: (patch: SceneAtmosphere) => void;
  onCommit: (patch: SceneAtmosphere, key: keyof SceneAtmosphere | 'all') => void;
  onSavePreset?: (name: string) => void;
  onApplyPreset?: (presetId: string) => void;
  onRenamePreset?: (presetId: string, name: string) => void;
  onOverwritePreset?: (presetId: string) => void;
  onDeletePreset?: (presetId: string) => void;
}

/** Dragging updates the renderer only. Serialize the MOD and record undo once on release. */
function Slider({ field, label, value, step, onUpdate }: {
  field: Scalar;
  label: string;
  value: number;
  step: number;
  onUpdate: (next: number, preview: boolean) => void;
}) {
  useLocale();
  const schema = SceneAtmosphereSchema.shape[field].unwrap();
  const min = schema.minValue!;
  const max = schema.maxValue!;
  const dragging = useRef(false);
  const pending = useRef<number | null>(null);
  const [text, setText] = useState<string | null>(null);
  const digits = step === 1 ? 0 : step < .001 ? 4 : 2;
  const finish = () => {
    dragging.current = false;
    if (pending.current !== null) onUpdate(pending.current, false);
    pending.current = null;
    setText(null);
  };
  const change = (next: number, preview: boolean) => {
    const result = Math.max(min, Math.min(max, next));
    if (preview) pending.current = result;
    onUpdate(result, preview);
  };

  return (
    <>
      <input
        type="range" min={min} max={max} step={step} aria-label={label}
        value={pending.current ?? value}
        className="h-5 w-full min-w-0 cursor-ew-resize accent-amber-400"
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onChange={(e) => {
          const next = e.target.valueAsNumber;
          if (dragging.current) setText(next.toFixed(digits));
          change(next, dragging.current);
        }}
        onLostPointerCapture={finish}
        onBlur={finish}
      />
      <input
        aria-label={label + tr('数值')} type="number" min={min} max={max} step={step}
        className="w-full rounded border border-stone-700/70 bg-stone-900 py-0.5 text-center text-[11px] tabular-nums text-stone-100 [appearance:textfield] focus:border-amber-400 [&::-webkit-inner-spin-button]:appearance-none"
        value={text ?? value.toFixed(digits)}
        onChange={(e) => {
          setText(e.target.value);
          if (Number.isFinite(e.target.valueAsNumber)) change(e.target.valueAsNumber, false);
        }}
        onBlur={() => setText(null)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
    </>
  );
}

export function SceneAtmospherePanel({
  scene, defaults, quality, presets = [], onQuality, onTheme, onPreview, onCommit,
  onSavePreset, onApplyPreset, onRenamePreset, onOverwritePreset, onDeletePreset,
}: Props) {
  useLocale();
  const [tab, setTab] = useState<typeof tabs[number]>('后处理');
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [newPresetName, setNewPresetName] = useState('');
  const [renamingPreset, setRenamingPreset] = useState(false);
  const [renameText, setRenameText] = useState('');
  const activePreset = presets.find((p) => p.id === selectedPresetId) ?? presets[0] ?? null;
  const patch = scene.atmosphere ?? {};
  const count = Object.keys(patch).length;
  const values = { ...defaults, ...patch };
  const reset = (key: keyof Values, label: string) => (
    <button
      type="button" disabled={patch[key] === undefined} aria-label={tr('重置') + label}
      title={tr('恢复') + label + tr('的场景预设')}
      className="grid h-5 place-items-center text-amber-300 hover:text-amber-100 disabled:text-stone-700"
      onClick={() => {
        const next = { ...patch };
        delete next[key];
        onCommit(next, key);
      }}
    >
      <RotateCcw size={12} />
    </button>
  );
  const caption = (key: keyof Values, label: string) => (
    <span className={patch[key] === undefined ? 'text-stone-300' : 'text-amber-300'}>{label}</span>
  );
  const slider = (key: Scalar, label: string, step = .01) => (
    <div key={key} className={row}>
      {caption(key, label)}
      <Slider field={key} label={label} value={values[key]!} step={step}
        onUpdate={(value, preview) => {
          const next = { ...patch, [key]: value };
          if (preview) onPreview(next);
          else onCommit(next, key);
        }}
      />
      {reset(key, label)}
    </div>
  );
  const color = (key: 'sunColor' | 'shadowTint' | 'tint', label: string) => (
    <div key={key} className={row}>
      {caption(key, label)}
      <label className="col-span-2 flex cursor-pointer items-center gap-1.5 rounded border border-stone-700/70 bg-stone-900 px-1">
        <input aria-label={label} type="color" className="h-6 w-0 flex-1 cursor-pointer" value={values[key]}
          onChange={(e) => onCommit({ ...patch, [key]: e.target.value }, key)} />
        <span className="font-mono text-stone-300 uppercase">{values[key]}</span>
      </label>
      {reset(key, label)}
    </div>
  );

  return (
    <section aria-label={tr('光照与后处理')} className="rounded-lg border border-amber-700/45 bg-stone-950/80 text-[11px] text-stone-300">
      <div className="flex items-center gap-1.5 rounded-t-lg bg-stone-900 px-2 py-2">
        <Sun size={14} className="text-amber-300" />
        <h3 className="flex-1 font-semibold text-stone-100">{tr('光照与后处理')}</h3>
        <button type="button" disabled={!count} title={tr('按住查看未修改的场景预设，松开恢复当前效果')}
          className="flex touch-none items-center gap-1 text-amber-300 select-none active:text-amber-100 disabled:text-stone-600"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onPreview({}); }}
          onLostPointerCapture={() => onPreview(patch)}
          onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') onPreview({}); }}
          onKeyUp={() => onPreview(patch)}
          onBlur={() => onPreview(patch)}
        ><Eye size={13} />{tr('按住对照')}</button>
      </div>
      <div className="space-y-2 p-2">
        <div className="grid grid-cols-2 gap-1.5">
          <label className="grid gap-1 text-stone-400">{tr('场景主题')}
            <select className={select} value={scene.theme} onChange={(e) => onTheme(e.target.value as SceneTheme)}>
              {SceneThemeSchema.options.map((t) => <option key={t} value={t}>{tr(themes[t])}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-stone-400" title={tr('仅切换编辑器画质，不修改玩家设置')}>{tr('预览画质')}
            <select className={select} value={quality} onChange={(e) => onQuality(e.target.value as GraphicsQuality)}>
              {GRAPHICS_LEVELS.map((q) => <option key={q} value={q}>{tr(qualities[q])}</option>)}
            </select>
          </label>
        </div>
        {(onSavePreset || presets.length > 0) && (
          <div className="space-y-1.5 rounded border border-stone-800 bg-stone-900/60 p-1.5">
            <div className="flex items-center justify-between text-[10px] text-stone-400">
              <span>{tr('自定义预设')}</span>
              <span className="font-mono text-stone-500">{presets.length}</span>
            </div>
            {presets.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center gap-1">
                  <select
                    aria-label={tr('自定义预设')}
                    className={select + ' flex-1'}
                    value={activePreset?.id ?? ''}
                    onChange={(e) => {
                      setSelectedPresetId(e.target.value);
                      setRenamingPreset(false);
                    }}
                  >
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  {onApplyPreset && activePreset && (
                    <button
                      type="button"
                      onClick={() => onApplyPreset(activePreset.id)}
                      className="rounded border border-amber-500/60 bg-amber-500/15 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      {tr('应用')}
                    </button>
                  )}
                </div>
                {activePreset && !renamingPreset && (
                  <div className="flex flex-wrap items-center gap-1 text-[10px]">
                    {onOverwritePreset && (
                      <button
                        type="button"
                        onClick={() => onOverwritePreset(activePreset.id)}
                        className="rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-stone-300 hover:border-amber-500/50 hover:text-amber-200"
                      >
                        {tr('覆盖更新')}
                      </button>
                    )}
                    {onRenamePreset && (
                      <button
                        type="button"
                        onClick={() => {
                          setRenameText(activePreset.name);
                          setRenamingPreset(true);
                        }}
                        className="rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-stone-300 hover:text-stone-100"
                      >
                        {tr('重命名')}
                      </button>
                    )}
                    {onDeletePreset && (
                      <button
                        type="button"
                        onClick={() => {
                          onDeletePreset(activePreset.id);
                          setSelectedPresetId('');
                          setRenamingPreset(false);
                        }}
                        className="ml-auto rounded border border-rose-900/60 bg-rose-950/40 px-1.5 py-0.5 text-rose-300 hover:bg-rose-900/50"
                      >
                        {tr('删除')}
                      </button>
                    )}
                  </div>
                )}
                {activePreset && renamingPreset && onRenamePreset && (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      className="min-w-0 flex-1 rounded border border-amber-500/60 bg-stone-950 px-1.5 py-0.5 text-[10px] text-stone-100"
                    />
                    <button
                      type="button"
                      disabled={!renameText.trim()}
                      onClick={() => {
                        onRenamePreset(activePreset.id, renameText.trim());
                        setRenamingPreset(false);
                      }}
                      className="rounded border border-amber-500/60 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200 disabled:opacity-40"
                    >
                      {tr('确认')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingPreset(false)}
                      className="rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[10px] text-stone-400"
                    >
                      {tr('取消')}
                    </button>
                  </div>
                )}
              </div>
            )}
            {onSavePreset && (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={newPresetName}
                  onChange={(e) => setNewPresetName(e.target.value)}
                  placeholder={tr('输入预设名称（如松林午雾）')}
                  className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[10px] text-stone-100 placeholder:text-stone-500"
                />
                <button
                  type="button"
                  disabled={!newPresetName.trim()}
                  onClick={() => {
                    onSavePreset(newPresetName.trim());
                    setNewPresetName('');
                  }}
                  className="shrink-0 rounded border border-emerald-600/60 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  {tr('保存为预设')}
                </button>
              </div>
            )}
          </div>
        )}
        <div className="grid grid-cols-3 gap-0.5 rounded bg-stone-900 p-0.5">
          {tabs.map((name) => (
            <button type="button" key={name} aria-pressed={name === tab} onClick={() => setTab(name)}
              className={`min-w-0 truncate rounded px-1 py-1 text-[10px] ${name === tab ? 'bg-amber-400/15 font-semibold text-amber-200' : 'text-stone-400 hover:text-stone-100'}`}
            >{tr(name)}</button>
          ))}
        </div>
        {!defaults ? <p>{tr('正在读取场景光照…')}</p> : tab === '后处理' ? (
          <>
            {slider('exposure', tr('曝光'))}
            {slider('contrast', tr('对比度'))}
            {slider('saturation', tr('饱和度'))}
            {color('tint', tr('亮部色调'))}
            {color('shadowTint', tr('暗部色调'))}
            {slider('vignette', tr('暗角'))}
            {slider('sharpness', tr('清晰度'))}
            {slider('bloomStrength', tr('泛光'))}
            <div className="border-t border-stone-800 pt-2 font-medium text-stone-400">{tr('环境光遮蔽 AO')}</div>
            {slider('ambientOcclusion', tr('遮蔽强度'))}
            {slider('occlusionRadius', tr('半径 (m)'))}
          </>
        ) : tab === '光影' ? (
          <>
            {slider('sunElevation', tr('太阳高度 °'), 1)}
            {slider('sunAzimuth', tr('太阳方位 °'), 1)}
            {slider('sunIntensity', tr('主光强度'))}
            {color('sunColor', tr('主光颜色'))}
            {slider('shadowStrength', tr('投影浓度'))}
            {slider('lightShafts', tr('体积光束'))}
            {slider('cloudShadows', tr('流动云影'))}
          </>
        ) : (
          <>
            {slider('aerialPerspective', tr('空气透视'))}
            {slider('fogDensity', tr('雾浓度'), .0001)}
            {slider('windStrength', tr('风力'))}
            <div className={row}>
              {caption('particleMode', tr('环境粒子'))}
              <select aria-label={tr('环境粒子')} className={select + ' col-span-2'} value={values.particleMode}
                onChange={(e) => onCommit({ ...patch, particleMode: e.target.value as Values['particleMode'] }, 'particleMode')}>
                {AtmosphereParticleSchema.options.map((key) => <option key={key} value={key}>{tr(particleLabels[key])}</option>)}
              </select>
              {reset('particleMode', tr('环境粒子'))}
            </div>
            {slider('particleDensity', tr('粒子密度'))}
          </>
        )}
        <p className="text-[10px] leading-relaxed text-stone-400">
          {quality === 'low' ? tr('流畅档仅预览基础调色、光源、雾和少量粒子。')
            : quality === 'medium' ? tr('切到高清或极致可预览泛光、光束和云影。')
            : tr('AO 和清晰度从均衡档启用，泛光、光束和云影从高清档启用。')}
        </p>
        <div className="flex items-center justify-between border-t border-stone-800 pt-2">
          <span className="text-stone-400">{count ? tr('本场景已调整 {count} 项', { count }) : tr('沿用场景预设')}</span>
          <button type="button" disabled={!count} onClick={() => onCommit({}, 'all')}
            className="text-amber-300 hover:underline disabled:text-stone-600">{tr('恢复场景预设')}</button>
        </div>
      </div>
    </section>
  );
}
