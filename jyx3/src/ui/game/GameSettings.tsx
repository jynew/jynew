import { useEffect, useState, type ReactNode } from 'react';
import { platformAllowsOnlineEngineMods } from '../../core/runtime/enginePermissionPolicy';
import { getActiveGameRenderer } from '../../platform/activeGameRenderer';
import { getRuntimePlatform } from '../../platform/engineModTrust';
import {
  BookOpen,
  Gamepad2,
  Keyboard,
  Mouse,
  Monitor,
  Puzzle,
  Radio,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../../assets/audioEngine';
import { useRuntimeAssetVersion } from '../../assets/assetResolver';
import { LOCALE_META, SUPPORTED_LOCALES } from '../../core/i18n';
import { defaultControls, type Scheme } from '../../core/navigation/controller';
import { deviceQuality, GRAPHICS_LEVELS, GRAPHICS_PROFILES } from '../../engine/core/graphicsQuality';
import { useGameStore } from '../../store/gameStore';
import { useI18n } from '../common/useI18n';
import { Sheet } from './Ink';
import { useControls, getSchemeName } from './controls/controlStore';
import { addKeyInterceptor } from './controls/keyIntercept';
import { tMod } from '../../core/i18n';
import {
  effectiveHotkey,
  formatKeyName,
  hotkeyContexts,
  readHotkeyOverrides,
  writeHotkeyOverride,
} from '../../core/extensions/modUiInput';
import type { ModSettingValue } from '../../core/extensions/coreHookTypes';
import {
  DISPLAY_MODES,
  displayModeSupported,
  getDisplayState,
  resolutionKey,
  setDisplaySettings,
  type DisplayMode,
  type DisplayState,
} from '../../platform/displayMode';
import {
  getSoftwareCursorEnabled,
  setSoftwareCursorEnabled,
  subscribeSoftwareCursor,
} from '../../platform/softwareCursor';

const qualityLabels = {
  low: ['流畅', '保留场景原色和角色脚影，减少粒子并关闭实时投影。'],
  medium: ['均衡', '开启实时投影、环境光遮蔽和清晰度增强。'],
  high: ['高清', '开启抗锯齿、泛光、穿林光束和流动云影。'],
  extreme: ['极致', '细化投影、光束和环境光遮蔽，显示全部草木与粒子。'],
} as const;
const schemes = [
  ['auto', Radio],
  ['mouse', Mouse],
  ['keyboard', Keyboard],
  ['gamepad', Gamepad2],
  ['touch', Smartphone],
] as const;
const sections = [
  ['操作方式', Gamepad2],
  ['画面与声音', Monitor],
  ['按键指南', BookOpen],
] as const;
/** Extra tab with the active MOD's settings entries and hotkeys (shown only when it has some). */
const modSection = ['作品设置', Puzzle] as const;
const hotkeyContextLabels = {
  world: '探索',
  battle: '战棋',
  rolePanel: '侠客',
  bag: '背包',
} as const;

/** MOD settings (`ui.getSettingsExtra`) and rebindable MOD hotkeys (`sdk.ui.registerHotkey`). */
function ModSettingsPanel() {
  const { t } = useI18n();
  useRuntimeAssetVersion();
  const { modExtensionRuntime, activeMod } = useGameStore();
  const modId = activeMod.meta.id;
  const [, setRev] = useState(0);
  const [overrides, setOverrides] = useState(() => readHotkeyOverrides(modId));
  const [capturing, setCapturing] = useState<string | null>(null);
  const entries = modExtensionRuntime?.getSettingEntries() ?? [];
  const hotkeys = modExtensionRuntime?.getHotkeys() ?? [];
  const sdk = modExtensionRuntime?.getSdk();

  useEffect(() => setOverrides(readHotkeyOverrides(modId)), [modId]);

  // While rebinding, the next key press becomes the new key (Esc cancels).
  useEffect(() => {
    if (!capturing) return;
    return addKeyInterceptor((event, ctx) => {
      if (ctx.phase !== 'down' || event.repeat) return true;
      if (ctx.key !== 'escape' && ctx.key && !['tab', 'shift', 'control', 'alt', 'meta'].includes(ctx.key)) {
        setOverrides(writeHotkeyOverride(modId, capturing, ctx.key));
      }
      setCapturing(null);
      return true;
    });
  }, [capturing, modId]);

  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const change = (id: string, value: ModSettingValue) => {
    modExtensionRuntime?.applySettingChange(id, value);
    setRev((r) => r + 1);
  };

  const runAction = async (entry: (typeof entries)[number]) => {
    if (!entry.actionApi || !modExtensionRuntime || busyActionId) return;
    setBusyActionId(entry.id);
    try {
      await modExtensionRuntime.callCustomApi(entry.actionApi, entry.actionArgs ?? []);
    } catch (err) {
      useGameStore
        .getState()
        .pushToast(t('操作失败：{msg}', { msg: (err as Error)?.message ?? String(err) }), 'warn');
    } finally {
      setBusyActionId(null);
      setRev((r) => r + 1);
    }
  };

  return (
    <>
      {entries.length > 0 && <h3>{t('作品设置')}</h3>}
      {entries.map((entry) => {
        const value = sdk?.game.getSetting(entry.id);
        const rowLabel = entry.badge
          ? `${tMod(entry.label)} · ${tMod(entry.badge)}`
          : tMod(entry.label);
        return (
          <div key={entry.id} data-testid={`mod-setting-${entry.id}`}>
            <Row label={rowLabel}>
              {entry.type === 'action' ? (
                <button
                  type="button"
                  disabled={entry.disabled || busyActionId === entry.id}
                  onClick={() => void runAction(entry)}
                >
                  {tMod(entry.actionLabel ?? entry.label)}
                </button>
              ) : entry.type === 'toggle'
                ? [true, false].map((on) => (
                    <button
                      key={String(on)}
                      disabled={entry.disabled}
                      aria-pressed={value === on}
                      onClick={() => change(entry.id, on)}
                    >
                      {on ? t('开') : t('关')}
                    </button>
                  ))
                : (entry.options ?? []).map((opt) => (
                    <button
                      key={String(opt.value)}
                      disabled={entry.disabled}
                      aria-pressed={value === opt.value}
                      onClick={() => change(entry.id, opt.value)}
                    >
                      {tMod(opt.label)}
                    </button>
                  ))}
            </Row>
            {entry.hint && <p className="config-help">{tMod(entry.hint)}</p>}
          </div>
        );
      })}
      {hotkeys.length > 0 && (
        <>
          <h3>{t('作品快捷键')}</h3>
          <div className="config-guide">
            <table>
              <thead>
                <tr>
                  <th>{t('操作')}</th>
                  <th>{t('适用界面')}</th>
                  <th>{t('键盘')}</th>
                </tr>
              </thead>
              <tbody>
                {hotkeys.map((hk) => (
                  <tr key={hk.id} data-testid={`mod-hotkey-${hk.id}`}>
                    <td>{tMod(hk.label ?? hk.id)}</td>
                    <td>{hotkeyContexts(hk.context).map((c) => t(hotkeyContextLabels[c])).join(' / ')}</td>
                    <td>
                      <button aria-pressed={capturing === hk.id} onClick={() => setCapturing(hk.id)}>
                        {capturing === hk.id ? t('请按新按键…') : formatKeyName(effectiveHotkey(hk, overrides))}
                      </button>
                      {overrides[hk.id] && (
                        <button onClick={() => setOverrides(writeHotkeyOverride(modId, hk.id, null))}>
                          {t('恢复默认')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="config-help">{t('点按键后按下新按键即可改键，Esc 取消。作品快捷键优先于游戏自带按键。')}</p>
        </>
      )}
    </>
  );
}

const displayModeLabels: Record<DisplayMode, string> = {
  fullscreen: '全屏',
  borderless: '无边框窗口',
  windowed: '窗口化',
};

/** Desktop (Tauri) window mode and size. Hidden in browsers and the mobile apps. */
function DisplayModeSection() {
  const { t } = useI18n();
  const [state, setState] = useState<DisplayState | null>(null);
  const [failed, setFailed] = useState(false);
  const [applying, setApplying] = useState(false);
  const [softCursor, setSoftCursor] = useState(() => getSoftwareCursorEnabled());
  useEffect(() => {
    let alive = true;
    void getDisplayState().then((s) => alive && setState(s));
    const unsub = subscribeSoftwareCursor(setSoftCursor);
    return () => {
      alive = false;
      unsub();
    };
  }, []);
  if (!state) return null;
  const { settings } = state;
  const apply = (next: Partial<DisplayState['settings']>) => {
    if (applying) return;
    setFailed(false);
    setApplying(true);
    setDisplaySettings({ ...settings, ...next })
      .then((s) => {
        if (s) setState(s);
        for (const delay of [150, 400]) {
          window.setTimeout(() => window.dispatchEvent(new Event('resize')), delay);
        }
        if (next.mode === 'fullscreen' && !getSoftwareCursorEnabled()) {
          useGameStore
            .getState()
            .pushToast(t('已切换为全屏模式（若鼠标指针不可见，可按 F9 开启软绘指针）'), 'info');
        }
      })
      .catch(() => setFailed(true))
      .finally(() => setApplying(false));
  };
  const current = resolutionKey(settings.width, settings.height);
  const sizes: [string, number | null, number | null][] = [
    ['auto', null, null],
    ...state.resolutions.map(([w, h]) => [resolutionKey(w, h), w, h] as [string, number, number]),
  ];
  // A saved size that no longer fits this monitor still shows as selected.
  if (!sizes.some(([key]) => key === current)) sizes.push([current, settings.width ?? null, settings.height ?? null]);
  return (
    <div data-testid="display-mode-settings">
      <Row label={t('显示模式')}>
        {DISPLAY_MODES.map((mode) => (
          <button
            key={mode}
            disabled={applying}
            data-default={settings.mode === mode || undefined}
            aria-pressed={settings.mode === mode}
            onClick={() => apply({ mode })}
          >
            {t(displayModeLabels[mode])}
          </button>
        ))}
      </Row>
      {settings.mode === 'windowed' && (
        <Row label={t('窗口大小')}>
          {sizes.map(([key, w, h]) => (
            <button
              key={key}
              disabled={applying}
              aria-pressed={current === key}
              onClick={() => apply({ width: w, height: h })}
            >
              {key === 'auto' ? t('默认') : `${w} × ${h}`}
            </button>
          ))}
        </Row>
      )}
      <p className="config-help" aria-live="polite">
        {failed
          ? t('显示模式切换失败，请重试。')
          : t('全屏与无边框窗口使用桌面分辨率，窗口大小只在窗口化时生效。设置会在下次启动时保留。')}
      </p>
      <Row label={t('鼠标指针')}>
        <button aria-pressed={!softCursor} onClick={() => setSoftwareCursorEnabled(false)}>
          {t('系统原生')}
        </button>
        <button
          data-testid="software-cursor-toggle-on"
          aria-pressed={softCursor}
          onClick={() => setSoftwareCursorEnabled(true)}
        >
          {t('游戏内软绘')}
        </button>
      </Row>
      <p className="config-help">
        {t('全屏模式下若遇 Steam 覆盖层或显卡驱动导致鼠标指针消失，可切换为「游戏内软绘」，或随时按 F9 快速切换。')}
      </p>
    </div>
  );
}

function ControlsGuide({ swap }: { swap: boolean }) {
  const { t } = useI18n();
  const [accept, back] = swap ? ['B', 'A'] : ['A', 'B'];
  const groups = [
    [
      t('通用'),
      [
        [t('移动焦点'), t('方向键 / WASD / Tab'), t('左摇杆或方向键')],
        [t('确认 / 返回'), 'Enter / Esc', `${accept} / ${back}`],
        [t('翻页或切换侠客'), 'Q / E', 'LB / RB'],
        [t('滚动长内容'), 'Page Up / Page Down', t('右摇杆上下')],
        [t('首页打开 GitHub'), 'G', t('选中 GitHub 后按 {key}', { key: accept })],
      ],
    ],
    [
      t('探索'),
      [
        [t('行走 / 加速'), t('方向键或 WASD / Shift'), t('左摇杆 / 按住 L3')],
        [t('互动 / 交付物品'), t('空格 / F'), `${accept} / X`],
        [t('侠客 / 背包 / 地图'), 'C / B / M', t('Y / RB / 视图键')],
        [t('选择界面按钮'), 'Tab', 'LB'],
        [t('转动 / 缩放镜头'), t('Q、E / −、+'), t('右摇杆 / LT、RT')],
        [t('打开系统'), 'Esc', t('菜单键或 {key}', { key: back })],
      ],
    ],
    [
      t('战棋'),
      [
        [t('指令 / 选格'), t('方向键或 WASD'), t('左摇杆或方向键')],
        [t('查看上一个或下一个目标'), '[  /  ]', 'LB / RB'],
        [t('滚动多人预判'), 'Page Up / Page Down', t('按住 L3，右摇杆上下')],
        [t('确认 / 取消或撤销移动'), 'Enter / Esc', `${accept} / ${back}`],
        [t('标记敌方威胁 / 自动战斗'), 'T / E', 'X / Y'],
        [t('镜头回正 / 旋转'), t('空格或 Home / Shift + Q、E'), t('R3 / 右摇杆')],
        [t('战报 / 游戏设置'), 'L / O', t('视图键 / 菜单键')],
        [t('移动 / 物品 / 施展武功'), t('M / B / 1 至 9'), t('选择指令后按 {key}', { key: accept })],
        [t('切换武功栏 / 指令栏'), 'Z', '—'],
      ],
    ],
  ] as const;
  return (
    <div className="config-guide">
      <p>
        {t('键鼠可左键选路、右键拖动镜头、滚轮缩放。战棋左键移动，攻击时点格锁定，再点同格或确认出招。右键可取消或撤回移动。')}
      </p>
      <p>
        {t('手机请横握。探索时一手拨动摇杆，另一手拖动画面转动镜头。战斗中单指拖地图，双指缩放，点格后按底栏确认。大地图镜头固定。')}
      </p>
      {groups.map(([title, rows]) => (
        <section key={title}>
          <h3>{title}</h3>
          <table>
            <thead>
              <tr>
                <th>{t('操作')}</th>
                <th>{t('键盘')}</th>
                <th>{t('手柄')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([name, keys, pad]) => (
                <tr key={name}>
                  <td>{name}</td>
                  <td>{keys}</td>
                  <td>{pad}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <p>
        {t('战棋按住 Shift 配合 WASD 可平移镜头，按 V 切换战斗速度。威胁范围按敌方当前可移动位置和武功计算，不代表敌人一定会攻击。')}
      </p>
    </div>
  );
}
const help: Record<Scheme, string> = {
  auto: '跟随最近一次操作更新按键提示。触屏设备自动显示虚拟摇杆。',
  mouse: '左键移动与选择，右键拖动镜头或撤回战斗指令，滚轮缩放。',
  keyboard:
    '方向键或 WASD 移动，回车确认，Esc 返回，Tab 切换焦点。场景中 C 看队伍，B 开背包，M 查地图。',
  gamepad:
    '左摇杆移动或选格，右摇杆转镜头或滚动，扳机缩放。肩键切页，菜单键打开系统。首次连接请按手柄任意键。',
  touch: '拖动摇杆移动，点右侧按钮互动。战斗先点格子查看预判，再点确认执行。',
};
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="config-row">
      <span>{label}</span>
      <div>{children}</div>
    </div>
  );
}
function Slider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  set,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  set: (v: number) => void;
}) {
  return (
    <Row label={label}>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
      />
      <output>{value}%</output>
    </Row>
  );
}
export function GameSettings({ onBack }: { onBack: () => void }) {
  const { preference, detectedSystemLocale, setPreference, t } = useI18n();
  const { prefs, setPrefs, padNames, unavailable, device } = useControls();
  const {
    audioMuted,
    toggleAudio,
    graphicsQuality,
    automaticGraphics,
    setGraphicsQuality,
    viewportMode,
    setViewportMode,
    battleCameraFollow,
    setBattleCameraFollow,
    interactTargetNameMode,
    setInteractTargetNameMode,
    allowOnlineEngineMods,
    setAllowOnlineEngineMods,
    modExtensionRuntime,
  } = useGameStore();
  const hasModTab =
    (modExtensionRuntime?.getHotkeys().length ?? 0) > 0 ||
    (modExtensionRuntime?.getSettingEntries().length ?? 0) > 0;
  const tabs = hasModTab ? [...sections, modSection] : sections;
  const engineModsSupported = platformAllowsOnlineEngineMods(getRuntimePlatform());
  const [music, setMusic] = useState(() => Math.round(audioEngine.getBgmVolume() * 100));
  const [sfx, setSfx] = useState(() => Math.round(audioEngine.getSfxVolume() * 100));
  const [section, setSection] = useState(0);
  const advice = getActiveGameRenderer()?.graphicsAdvice(graphicsQuality);
  const recommended = advice?.recommended ?? deviceQuality();
  // Virtual-stick options only matter when touch input is (or may be) in use.
  const showStickOptions = prefs.scheme === 'touch' || (prefs.scheme === 'auto' && device === 'touch');
  return (
    <Sheet title={t('游戏设置')} seal={t('调校')} id="settings" onBack={onBack} className="ink-config" layer={60}>
      <div className="config-tabs ink-tabs">
        {tabs.map(([title, Icon], i) => (
          <button
            key={title}
            aria-pressed={section === i}
            data-command={
              i === (section + 1) % tabs.length
                ? 'next'
                : i === (section + tabs.length - 1) % tabs.length
                  ? 'prev'
                  : undefined
            }
            onClick={(e) => {
              if (e.detail === 0) e.currentTarget.focus({ preventScroll: true });
              setSection(i);
            }}
          >
            <Icon />
            {t(title)}
          </button>
        ))}
      </div>
      <div className="ink-scroll config-body" data-scroll="" key={section}>
        {section === 0 ? (
          <>
            <div className="config-choices">
              {schemes.map(([type, Icon]) => (
                <button
                  key={type}
                  data-default={prefs.scheme === type || undefined}
                  aria-pressed={prefs.scheme === type}
                  onClick={() => setPrefs({ scheme: type })}
                >
                  <Icon />
                  {getSchemeName(type)}
                </button>
              ))}
            </div>
            <p className="config-help">
              {t(help[prefs.scheme])}
              {prefs.scheme === 'auto' && <span>{t('当前使用{device}', { device: getSchemeName(device) })}</span>}
            </p>
            <h3>{t('移动方式')}</h3>
            <Row label={t('默认移动方式')}>
              {[false, true].map((run) => (
                <button
                  key={String(run)}
                  aria-pressed={prefs.defaultRun === run}
                  onClick={() => setPrefs({ defaultRun: run })}
                >
                  {run ? t('跑步') : t('走路')}
                </button>
              ))}
            </Row>
            <p className="config-help">{t('按住 Shift 或手柄 L3 可临时切换跑步/走路状态。')}</p>
            <h3>
              {t('手柄')}{' '}
              <small>
                {padNames.length
                  ? t('已连接 {count} 支 · {names}', { count: padNames.length, names: padNames.join('、') })
                  : unavailable
                    ? t('当前环境不提供手柄接口')
                    : t('等待连接 · 接好后按任意手柄键')}
              </small>
            </h3>
            {padNames.length > 0 && (
            <>
            <Row label={t('确认与返回')}>
              {[false, true].map((swap) => (
                <button
                  key={String(swap)}
                  aria-pressed={prefs.swapAB === swap}
                  onClick={() => setPrefs({ swapAB: swap })}
                >
                  {swap ? t('B 确认 · A 返回') : t('A 确认 · B 返回')}
                </button>
              ))}
            </Row>
            <Slider
              label={t('摇杆死区')}
              value={Math.round(prefs.deadZone * 100)}
              min={10}
              max={50}
              set={(v) => setPrefs({ deadZone: v / 100 })}
            />
            </>
            )}
            {showStickOptions && (
            <>
            <h3>{t('虚拟摇杆')}</h3>
            <Row label={t('摇杆位置')}>
              {[false, true].map((leftHanded) => (
                <button
                  key={String(leftHanded)}
                  aria-pressed={prefs.leftHanded === leftHanded}
                  onClick={() => setPrefs({ leftHanded })}
                >
                  {leftHanded ? t('右侧') : t('左侧')}
                </button>
              ))}
            </Row>
            <Slider
              label={t('摇杆大小')}
              min={75}
              max={135}
              step={5}
              value={prefs.stickSize}
              set={(stickSize) => setPrefs({ stickSize })}
            />
            </>
            )}
            <button
              className="ink-btn"
              onClick={() => setPrefs({ ...defaultControls, reducedMotion: prefs.reducedMotion })}
            >
              {t('恢复操作默认值')}
            </button>
          </>
        ) : section === 2 ? (
          <ControlsGuide swap={prefs.swapAB} />
        ) : section === 3 && hasModTab ? (
          <ModSettingsPanel />
        ) : (
          <>
            <h3>{t('语言')}</h3>
            <Row label={t('界面语言')}>
              <button
                data-default={preference === 'auto' || undefined}
                aria-pressed={preference === 'auto'}
                title={t('系统检测 · {lang}', { lang: LOCALE_META[detectedSystemLocale].nativeName })}
                onClick={() => setPreference('auto')}
              >
                {t('跟随系统')}
              </button>
              {SUPPORTED_LOCALES.map((locId) => (
                <button
                  key={locId}
                  data-default={preference === locId || undefined}
                  aria-pressed={preference === locId}
                  onClick={() => setPreference(locId)}
                >
                  {LOCALE_META[locId].nativeName}
                </button>
              ))}
            </Row>
            <h3>{t('场景与界面')}</h3>
            {displayModeSupported() && <DisplayModeSection />}
            <Row label={t('画面品质')}>
              <button
                data-default={automaticGraphics || undefined}
                aria-pressed={automaticGraphics}
                onClick={() => setGraphicsQuality('auto')}
              >
                {t('自动档 · {level}', { level: t(qualityLabels[automaticGraphics ? graphicsQuality : recommended][0]) })}
              </button>
              {GRAPHICS_LEVELS.map((val) => (
                <button
                  key={val}
                  data-default={!automaticGraphics && graphicsQuality === val || undefined}
                  aria-pressed={!automaticGraphics && graphicsQuality === val}
                  onClick={() => setGraphicsQuality(val)}
                >
                  {t(qualityLabels[val][0])}
                </button>
              ))}
            </Row>
            <p className="config-help" aria-live="polite">
              {t('最高 {height}p，{desc}', {
                height: advice?.height ?? GRAPHICS_PROFILES[graphicsQuality].height,
                desc: t(qualityLabels[graphicsQuality][1]),
              })}
              <span>{t('本机建议 · {level}', { level: t(qualityLabels[recommended][0]) })}</span>
            </p>
            <Row label={t('镜头视角')}>
              {(
                [
                  ['topdown', t('顶视 · 远')],
                  ['topdown_close', t('顶视 · 近')],
                  ['follow', t('跟随')],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  aria-pressed={viewportMode === val}
                  onClick={() => setViewportMode(val)}
                >
                  {label}
                </button>
              ))}
            </Row>
            <p className="config-help">{t('大地图使用固定视角。普通场景按 Q / E 旋转镜头。')}</p>
            <Row label={t('战棋镜头')}>
              <button
                aria-pressed={battleCameraFollow}
                onClick={() => setBattleCameraFollow(true)}
              >
                {t('跟随')}
              </button>
              <button
                aria-pressed={!battleCameraFollow}
                onClick={() => setBattleCameraFollow(false)}
              >
                {t('固定')}
              </button>
            </Row>
            <Row label={t('交互提示名称')}>
              {(
                [
                  ['auto', t('跟随 MOD')],
                  ['show', t('显示')],
                  ['hide', t('隐藏')],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  aria-pressed={interactTargetNameMode === val}
                  onClick={() => setInteractTargetNameMode(val)}
                >
                  {label}
                </button>
              ))}
            </Row>
            <p className="config-help">
              {t('控制探索时 NPC、宝箱与机关交互按钮是否显示目标名称；传送门始终显示目的地。')}
            </p>
            <Row label={t('界面动效')}>
              <button
                aria-pressed={!prefs.reducedMotion}
                onClick={() => setPrefs({ reducedMotion: false })}
              >
                {t('跟随系统')}
              </button>
              <button
                aria-pressed={prefs.reducedMotion}
                onClick={() => setPrefs({ reducedMotion: true })}
              >
                {t('减弱')}
              </button>
            </Row>
            <h3>{t('声音')}</h3>
            <Row label={t('游戏声音')}>
              <button aria-pressed={!audioMuted} onClick={toggleAudio}>
                {audioMuted ? <VolumeX /> : <Volume2 />}
                {audioMuted ? t('已静音') : t('已开启')}
              </button>
            </Row>
            <Slider
              label={t('背景音乐')}
              value={music}
              set={(v) => {
                setMusic(v);
                audioEngine.setBgmVolume(v / 100);
              }}
            />
            <Slider
              label={t('动作音效')}
              value={sfx}
              set={(v) => {
                setSfx(v);
                audioEngine.setSfxVolume(v / 100);
              }}
            />
            {engineModsSupported && (
              <>
                <h3>{t('MOD 安全')}</h3>
                <Row label={t('在线引擎级 MOD')}>
                  <button
                    aria-pressed={!allowOnlineEngineMods}
                    onClick={() => setAllowOnlineEngineMods(false)}
                  >
                    {t('不允许')}
                  </button>
                  <button
                    aria-pressed={allowOnlineEngineMods}
                    onClick={() => setAllowOnlineEngineMods(true)}
                  >
                    {t('允许申请')}
                  </button>
                </Row>
                <p className="config-help">
                  {t('允许后，来自网络、导入文件或创意工坊的 MOD 可以申请引擎级权限，每个 MOD 仍需你单独确认。引擎级 MOD 能改写任何游戏规则并访问网络。')}
                </p>
              </>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
