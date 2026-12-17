import { useState, type ReactNode } from 'react';
import {
  BookOpen,
  Gamepad2,
  Keyboard,
  Mouse,
  Monitor,
  Radio,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../../assets/audioEngine';
import { defaultControls, type Scheme } from '../../core/navigation/controller';
import { deviceQuality, GRAPHICS_LEVELS, GRAPHICS_PROFILES } from '../../engine/core/graphicsQuality';
import { useGameStore } from '../../store/gameStore';
import { Sheet } from './Ink';
import { useControls, schemeNames } from './controls/controlStore';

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

function ControlsGuide({ swap }: { swap: boolean }) {
  const [accept, back] = swap ? ['B', 'A'] : ['A', 'B'];
  const groups = [
    [
      '通用',
      [
        ['移动焦点', '方向键 / WASD / Tab', '左摇杆或方向键'],
        ['确认 / 返回', 'Enter / Esc', accept + ' / ' + back],
        ['翻页或切换侠客', 'Q / E', 'LB / RB'],
        ['滚动长内容', 'Page Up / Page Down', '右摇杆上下'],
        ['首页打开 GitHub', 'G', '选中 GitHub 后按 ' + accept],
      ],
    ],
    [
      '探索',
      [
        ['行走 / 加速', '方向键或 WASD / Shift', '左摇杆 / 按住 L3'],
        ['互动 / 交付物品', '空格 / F', accept + ' / X'],
        ['侠客 / 背包 / 地图', 'C / B / M', 'Y / RB / 视图键'],
        ['选择界面按钮', 'Tab', 'LB'],
        ['转动 / 缩放镜头', 'Q、E / −、+', '右摇杆 / LT、RT'],
        ['打开系统', 'Esc', '菜单键或 ' + back],
      ],
    ],
    [
      '战棋',
      [
        ['指令 / 选格', '方向键或 WASD', '左摇杆或方向键'],
        ['查看上一个或下一个目标', '[  /  ]', 'LB / RB'],
        ['滚动多人预判', 'Page Up / Page Down', '按住 L3，右摇杆上下'],
        ['确认 / 取消或撤销移动', 'Enter / Esc', accept + ' / ' + back],
        ['标记敌方威胁 / 自动战斗', 'T / E', 'X / Y'],
        ['镜头回正 / 旋转', '空格或 Home / Shift + Q、E', 'R3 / 右摇杆'],
        ['战报 / 游戏设置', 'L / O', '视图键 / 菜单键'],
        ['移动 / 物品 / 施展武功', 'M / B / 1 至 9', '选择指令后按 ' + accept],
      ],
    ],
  ] as const;
  return (
    <div className="config-guide">
      <p>
        键鼠可左键选路、右键拖动镜头、滚轮缩放。战棋左键移动，攻击时点格锁定，再点同格或确认出招。右键可取消或撤回移动。
      </p>
      <p>
        手机请横握。探索时一手拨动摇杆，另一手拖动画面转动镜头。战斗中单指拖地图，双指缩放，点格后按底栏确认。大地图镜头固定。
      </p>
      {groups.map(([title, rows]) => (
        <section key={title}>
          <h3>{title}</h3>
          <table>
            <thead>
              <tr>
                <th>操作</th>
                <th>键盘</th>
                <th>手柄</th>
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
        战棋按住 Shift 配合 WASD 可平移镜头，按 V
        切换战斗速度。威胁范围按敌方当前可移动位置和武功计算，不代表敌人一定会攻击。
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
  const { prefs, setPrefs, padNames, unavailable, device } = useControls();
  const { audioMuted, toggleAudio, graphicsQuality, setGraphicsQuality, viewportMode, setViewportMode } =
    useGameStore();
  const [music, setMusic] = useState(() => Math.round(audioEngine.getBgmVolume() * 100));
  const [sfx, setSfx] = useState(() => Math.round(audioEngine.getSfxVolume() * 100));
  const [section, setSection] = useState(0);
  return (
    <Sheet title="游戏设置" seal="调校" id="settings" onBack={onBack} className="ink-config" layer={60}>
      <div className="config-tabs ink-tabs">
        {sections.map(([title, Icon], i) => (
          <button
            key={title}
            aria-pressed={section === i}
            data-command={
              i === (section + 1) % sections.length
                ? 'next'
                : i === (section + sections.length - 1) % sections.length
                  ? 'prev'
                  : undefined
            }
            onClick={(e) => {
              if (e.detail === 0) e.currentTarget.focus({ preventScroll: true });
              setSection(i);
            }}
          >
            <Icon />
            {title}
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
                  {schemeNames[type]}
                </button>
              ))}
            </div>
            <p className="config-help">
              {help[prefs.scheme]}
              {prefs.scheme === 'auto' && <span>当前使用{schemeNames[device]}</span>}
            </p>
            <h3>
              手柄{' '}
              <small>
                {padNames.length
                  ? '已连接 ' + padNames.length + ' 支 · ' + padNames.join('、')
                  : unavailable
                    ? '当前环境不提供手柄接口'
                    : '等待连接 · 接好后按任意手柄键'}
              </small>
            </h3>
            <Row label="确认与返回">
              {[false, true].map((swap) => (
                <button
                  key={String(swap)}
                  aria-pressed={prefs.swapAB === swap}
                  onClick={() => setPrefs({ swapAB: swap })}
                >
                  {swap ? 'B 确认 · A 返回' : 'A 确认 · B 返回'}
                </button>
              ))}
            </Row>
            <Slider
              label="摇杆死区"
              value={Math.round(prefs.deadZone * 100)}
              min={10}
              max={50}
              set={(v) => setPrefs({ deadZone: v / 100 })}
            />
            <p className="config-help">
              {help.gamepad} 探索时 X 使用物品，Y 查看侠客，RB 打开背包。战斗时 X 查看威胁，Y
              切换自动战斗。
            </p>
            <h3>虚拟摇杆</h3>
            <Row label="摇杆位置">
              {[false, true].map((leftHanded) => (
                <button
                  key={String(leftHanded)}
                  aria-pressed={prefs.leftHanded === leftHanded}
                  onClick={() => setPrefs({ leftHanded })}
                >
                  {leftHanded ? '右侧' : '左侧'}
                </button>
              ))}
            </Row>
            <Slider
              label="摇杆大小"
              min={75}
              max={135}
              step={5}
              value={prefs.stickSize}
              set={(stickSize) => setPrefs({ stickSize })}
            />
            <p className="config-help">
              手动模式固定界面提示与摇杆布局，仍可用其他设备切回。手柄掉线时可继续使用键鼠或触屏。
            </p>
            <button
              className="ink-btn"
              onClick={() => setPrefs({ ...defaultControls, reducedMotion: prefs.reducedMotion })}
            >
              恢复操作默认值
            </button>
          </>
        ) : section === 2 ? (
          <ControlsGuide swap={prefs.swapAB} />
        ) : (
          <>
            <h3>场景与界面</h3>
            <Row label="画面品质">
              {GRAPHICS_LEVELS.map((val) => (
                <button
                  key={val}
                  data-default={graphicsQuality === val || undefined}
                  aria-pressed={graphicsQuality === val}
                  onClick={() => setGraphicsQuality(val)}
                >
                  {qualityLabels[val][0]}
                </button>
              ))}
            </Row>
            <p className="config-help" aria-live="polite">
              最高 {GRAPHICS_PROFILES[graphicsQuality].height}p，{qualityLabels[graphicsQuality][1]}
              <span>本机建议 · {qualityLabels[deviceQuality()][0]}</span>
            </p>
            <Row label="镜头视角">
              {(
                [
                  ['topdown', '顶视 · 远'],
                  ['topdown_close', '顶视 · 近'],
                  ['follow', '跟随'],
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
            <p className="config-help">大地图使用固定视角。普通场景按 Q / E 旋转镜头。</p>
            <Row label="界面动效">
              <button
                aria-pressed={!prefs.reducedMotion}
                onClick={() => setPrefs({ reducedMotion: false })}
              >
                跟随系统
              </button>
              <button
                aria-pressed={prefs.reducedMotion}
                onClick={() => setPrefs({ reducedMotion: true })}
              >
                减弱
              </button>
            </Row>
            <h3>声音</h3>
            <Row label="游戏声音">
              <button aria-pressed={!audioMuted} onClick={toggleAudio}>
                {audioMuted ? <VolumeX /> : <Volume2 />}
                {audioMuted ? '已静音' : '已开启'}
              </button>
            </Row>
            <Slider
              label="背景音乐"
              value={music}
              set={(v) => {
                setMusic(v);
                audioEngine.setBgmVolume(v / 100);
              }}
            />
            <Slider
              label="动作音效"
              value={sfx}
              set={(v) => {
                setSfx(v);
                audioEngine.setSfxVolume(v / 100);
              }}
            />
          </>
        )}
      </div>
    </Sheet>
  );
}
