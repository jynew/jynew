import React, { useEffect, useState } from 'react';
import { Trash2, Volume2, VolumeX } from 'lucide-react';
import { useResolvedAssetUrl } from '../../assets/assetResolver';
import { audioEngine, resolveModMusicPrefix } from '../../assets/audioEngine';
import {
  getFallbackPortraitUrl,
  getJyx2UiUrl,
  getPortraitUrl,
  resolveImageAssetUrl,
} from '../../assets/jyx2Assets';
import {
  toLuaArray,
  type VersionBannerExtension,
} from '../../core/extensions/coreHookTypes';
import { validateMod } from '../../core/mod/validateMod';
import { filterSavesForMod, formatSaveSlotTitle } from '../../core/save/saveIsolation';
import { rollProtagonistStats } from '../../core/rpg/roleLogic';
import type { ModPackage } from '../../core/schema/modSchema';
import type { RoleInstance } from '../../core/schema/saveSchema';
import { isModSourceEditable } from '../../core/store/modSourceSchema';
import {
  deleteSaveSlot,
  downloadJsonFile,
  listSaveSlots,
} from '../../platform/storage';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { LocalProjectModal } from '../store/LocalProjectModal';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';
import { CustomModPanelModal } from './CustomModPanelModal';

type MenuSubView = 'home' | 'name' | 'stats' | 'load' | 'mods' | 'settings' | 'info';

export const TitleScreen: React.FC = () => {
  const {
    activeMod,
    activeModOrigin,
    builtinMods,
    loadingMod,
    customMods,
    saves,
    audioMuted,
    graphicsQuality,
    viewportMode,
    modExtensionRuntime,
    selectBuiltinMod,
    setActiveMod,
    saveCustomMod,
    removeCustomMod,
    startNewGame,
    loadFromSave,
    setAppMode,
    exitToStore,
    toggleAudio,
    setGraphicsQuality,
    setViewportMode,
    pushToast,
    initPersistence,
    invokeCustomLuaApi,
  } = useGameStore();

  const loadProjectIntoEditor = useEditorStore((s) => s.loadProjectIntoEditor);
  const [showCloneModal, setShowCloneModal] = useState(false);
  const [pendingDeleteMod, setPendingDeleteMod] = useState<ModPackage | null>(null);
  const [deletingMod, setDeletingMod] = useState(false);

  const isActiveModEditable = activeModOrigin
    ? isModSourceEditable(activeModOrigin.sourceKind, activeModOrigin.writable)
    : !builtinMods.some((b) => b.id === activeMod.meta.id);

  const [subView, setSubView] = useState<MenuSubView>('home');
  const [bgmVol, setBgmVol] = useState(() => Math.round(audioEngine.getBgmVolume() * 100));
  const [sfxVol, setSfxVol] = useState(() => Math.round(audioEngine.getSfxVolume() * 100));

  const protDef =
    activeMod.characters.find((c) => c.id === activeMod.protagonistId) ??
    activeMod.characters[0];
  const useJyx2Roller = Boolean(activeMod.jyx2Meta?.useJyx2Roller);
  const headPrefix = activeMod.jyx2Meta?.assetHeadPrefix ?? 'head';

  const [customName, setCustomName] = useState(
    activeMod.jyx2Meta?.defaultRoleName ?? protDef.name
  );
  const [rolledRole, setRolledRole] = useState<RoleInstance>(() =>
    rollProtagonistStats(protDef, protDef.name, Math.random, useJyx2Roller, modExtensionRuntime)
  );

  useEffect(() => {
    const defName = activeMod.jyx2Meta?.defaultRoleName ?? protDef.name;
    setCustomName(defName);
    setRolledRole(
      rollProtagonistStats(protDef, defName, Math.random, useJyx2Roller, modExtensionRuntime)
    );
  }, [protDef, activeMod.jyx2Meta?.defaultRoleName, useJyx2Roller, modExtensionRuntime]);

  useEffect(() => {
    audioEngine.setMusicPrefix(resolveModMusicPrefix(activeMod));
  }, [activeMod]);

  const wakeAudio = () => {
    audioEngine.setMusicPrefix(resolveModMusicPrefix(activeMod));
    audioEngine.resumeIfNeeded();
    audioEngine.playBgm(activeMod.jyx2Meta?.titleMusicId ?? '16');
  };

  const handleReroll = () => {
    wakeAudio();
    audioEngine.playSfx('click');
    setRolledRole(
      rollProtagonistStats(protDef, customName, Math.random, useJyx2Roller, modExtensionRuntime)
    );
  };

  const handleStartGame = () => {
    wakeAudio();
    const finalRole: RoleInstance = {
      ...rolledRole,
      name: customName.trim() || protDef.name,
    };
    startNewGame(finalRole, false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && subView !== 'home') {
        e.preventDefault();
        setSubView(subView === 'stats' ? 'name' : 'home');
      } else if (subView === 'stats') {
        const k = e.key.toLowerCase();
        if (e.key === 'Enter' || k === 'z') {
          e.preventDefault();
          handleStartGame();
        } else if (k === 'x' || k === 'r') {
          e.preventDefault();
          handleReroll();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subView, rolledRole, customName]);

  const handleOpenEditor = () => {
    if (!isActiveModEditable) {
      setShowCloneModal(true);
      return;
    }
    loadProjectIntoEditor(activeMod, activeModOrigin?.binding ?? null);
    setAppMode('editor');
  };

  const handleImportMod = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ModPackage;
      const report = validateMod(parsed);
      if (!report.valid) {
        pushToast(`MOD 校验失败：${report.errors[0]?.message ?? '格式错误'}`, 'warn');
        return;
      }
      await saveCustomMod(parsed);
      pushToast(`已导入并激活 MOD【${parsed.meta.name}】`, 'success');
    } catch {
      pushToast('无法解析 MOD JSON 文件', 'warn');
    } finally {
      e.target.value = '';
    }
  };

  const handleDeleteSave = async (slotId: string, modId: string) => {
    await deleteSaveSlot(slotId, modId);
    const updated = await listSaveSlots();
    useGameStore.setState({ saves: updated });
  };

  const currentModSaves = filterSavesForMod(saves, activeMod.meta.id);

  // Classic 12 attributes matching GameConst.ProItemDic + RandomPropertyComponent (4 columns x 3 rows)
  const jyx2AttrItems: Array<{ label: string; value: number; max: number }> = [
    { label: '内力', value: rolledRole.maxMp, max: useJyx2Roller ? 40 : 160 },
    { label: '武力', value: rolledRole.attack, max: useJyx2Roller ? 30 : 40 },
    { label: '轻功', value: rolledRole.qinggong, max: useJyx2Roller ? 30 : 40 },
    { label: '防御', value: rolledRole.defence, max: useJyx2Roller ? 30 : 35 },
    { label: '生命', value: rolledRole.maxHp, max: useJyx2Roller ? 50 : 240 },
    { label: '医疗', value: rolledRole.heal, max: useJyx2Roller ? 30 : 25 },
    { label: '使毒', value: rolledRole.usePoison, max: 30 },
    { label: '解毒', value: rolledRole.dePoison, max: 30 },
    { label: '拳掌', value: rolledRole.quanzhang, max: useJyx2Roller ? 30 : 35 },
    { label: '剑术', value: rolledRole.yujian, max: useJyx2Roller ? 30 : 35 },
    { label: '刀术', value: rolledRole.shuadao, max: 30 },
    { label: '暗器', value: rolledRole.anqi, max: 30 },
  ];

  const isClassicJyx2 = loadingMod || activeMod.meta.id === 'jyx2-remake';
  if (loadingMod) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-black select-none">
        <div className="jyx2-font text-xl tracking-[0.25em] text-stone-300">载入中…</div>
      </div>
    );
  }
  const resolvedLogoUrl = useResolvedAssetUrl(activeMod.jyx2Meta?.titleLogoUrl);
  const resolvedBgUrl = useResolvedAssetUrl(
    !isClassicJyx2 ? activeMod.jyx2Meta?.titleBgUrl : undefined
  );
  const logoUrl = resolvedLogoUrl || resolveImageAssetUrl(activeMod.jyx2Meta?.titleLogoUrl);
  const bgUrl = !isClassicJyx2
    ? resolvedBgUrl || resolveImageAssetUrl(activeMod.jyx2Meta?.titleBgUrl)
    : undefined;

  const versionBanner: VersionBannerExtension | null = modExtensionRuntime?.hasHook('ui.getVersionBanner')
    ? (modExtensionRuntime.invokeHookSync(
        'ui.getVersionBanner',
        { mod: activeMod.meta },
        () => null
      ) as VersionBannerExtension | null)
    : null;
  const extraTitleButtons = versionBanner?.extraButtons
    ? toLuaArray<{ id: string; label: string; actionApi: string }>(versionBanner.extraButtons)
    : [];

  return (
    <div
      onClick={wakeAudio}
      className="relative flex h-full w-full flex-col items-center justify-between overflow-hidden bg-black select-none"
    >
      {/* 1:1 GameMainMenu.prefab DefaultBackGround (Pure black ink + Left Swordsman & Right Monk) */}
      {isClassicJyx2 ? (
        <>
          <img
            src={getJyx2UiUrl('Login/imagelogin2.png')}
            alt=""
            className="pointer-events-none absolute top-0 left-0 h-auto w-[28%] max-w-[460px] object-contain opacity-95"
          />
          <img
            src={getJyx2UiUrl('Login/imagelogin1.png')}
            alt=""
            className="pointer-events-none absolute top-0 right-0 h-auto w-[28%] max-w-[460px] object-contain opacity-95"
          />
        </>
      ) : (
        <>
          {bgUrl && (
            <img
              src={bgUrl}
              alt="Wuxia Backdrop"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55"
            />
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/75 via-black/45 to-black/90" />
        </>
      )}

      {/* Top Strip: Return to MOD Store + ReleaseNoteButton */}
      <header className="relative z-10 flex w-full items-start justify-between px-3 pt-2.5">
        <div className="flex items-center gap-2">
          <button
            onClick={(e) => {
              e.stopPropagation();
              exitToStore();
            }}
            className="jyx2-btn px-4 py-1 text-base tracking-wider"
            style={{ color: '#FF9610' }}
          >
            ← 群侠传！启动
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setSubView('info');
            }}
            className="jyx2-btn px-4 py-1 text-base tracking-wider"
            style={{ color: '#FFE0DE' }}
          >
            更新日志
          </button>
        </div>
        {versionBanner?.text && (
          <div className="jyx2-frame-sm jyx2-font px-3 py-1 text-sm text-[#FFDB00]">
            {versionBanner.text}
          </div>
        )}
      </header>

      {/* Center Stage matching GameMainMenu.prefab */}
      <main className="relative z-10 flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-4 pb-6">
        {/* TitleImage (imagelogo.png + red "重制版" matching prefab pos={0, 223}) */}
        <div className="relative mb-6 flex flex-col items-center">
          {logoUrl ? (
            <div className="relative flex flex-col items-center">
              <img
                src={logoUrl}
                alt="金庸群侠传"
                className="w-[300px] drop-shadow-[0_8px_22px_rgba(0,0,0,0.95)] sm:w-[460px] md:w-[580px]"
              />
              <span
                className="jyx2-font self-end pr-4 text-2xl font-bold tracking-[0.2em] sm:text-4xl md:-mt-2"
                style={{ color: '#FF0C10' }}
              >
                重制版
              </span>
            </div>
          ) : (
            <h1
              className="jyx2-font text-center text-5xl font-bold tracking-[0.2em] md:text-7xl"
              style={{ color: '#D62424' }}
            >
              {activeMod.meta.name}
            </h1>
          )}
        </div>

        {/* SubView: Home Main Vertical Menu (homeBtnAndTxtPanel) */}
        {subView === 'home' && (
          <nav className="flex w-full max-w-sm flex-col items-center gap-1.5">
            {loadingMod ? (
              <div className="jyx2-font py-8 text-3xl text-red-600">载入中....</div>
            ) : (
              [
                {
                  label: '重新开始',
                  onClick: () => {
                    wakeAudio();
                    setSubView('name');
                  },
                },
                ...extraTitleButtons.map((btn) => ({
                  label: btn.label,
                  onClick: () => {
                    wakeAudio();
                    void invokeCustomLuaApi(btn.actionApi, []);
                  },
                })),
                {
                  label: '载入游戏',
                  onClick: () => {
                    wakeAudio();
                    void initPersistence();
                    setSubView('load');
                  },
                },
                {
                  label: '游戏设置',
                  onClick: () => setSubView('settings'),
                },
              ].map((item) => (
                <button
                  key={item.label}
                  onClick={item.onClick}
                  className="jyx2-selection jyx2-font w-80 py-2.5 text-center text-2xl tracking-[0.22em] text-white transition hover:scale-105 md:text-3xl"
                >
                  {item.label}
                </button>
              ))
            )}
          </nav>
        )}

        {/* SubView: InputNamePanel (bottom-centered matching prefab) */}
        {subView === 'name' && (
          <div className="mt-4 flex w-full max-w-2xl flex-wrap items-center justify-center gap-4">
            <button
              onClick={() => setSubView('home')}
              className="jyx2-btn px-7 py-2 text-2xl"
              style={{ color: '#EE2616' }}
            >
              返回
            </button>
            <div className="jyx2-frame flex items-center gap-3 px-4 py-1.5">
              <img
                src={getPortraitUrl(protDef.portraitId, customName, headPrefix)}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                    protDef.portraitId,
                    customName
                  );
                }}
                alt={customName}
                className="h-12 w-12 object-cover"
              />
              <input
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const name = customName.trim() || protDef.name;
                    setCustomName(name);
                    setRolledRole(
                      rollProtagonistStats(protDef, name, Math.random, useJyx2Roller, modExtensionRuntime)
                    );
                    setSubView('stats');
                  }
                }}
                maxLength={12}
                placeholder="请输入姓名"
                className="jyx2-font w-48 bg-transparent text-center text-2xl text-white placeholder:text-stone-500 focus:outline-none sm:w-64"
              />
            </div>
            <button
              onClick={() => {
                const name = customName.trim() || protDef.name;
                setCustomName(name);
                setRolledRole(
                  rollProtagonistStats(protDef, name, Math.random, useJyx2Roller)
                );
                setSubView('stats');
              }}
              className="jyx2-btn px-7 py-2 text-2xl"
              style={{ color: '#EE2616' }}
            >
              确定
            </button>
          </div>
        )}

        {/* SubView: StartNewRolePanel / RandomPropertyComponent */}
        {subView === 'stats' && (
          <div className="mt-2 w-full max-w-4xl space-y-4">
            <div className="flex flex-wrap items-center justify-center gap-4">
              <span className="jyx2-font text-2xl md:text-3xl" style={{ color: '#EFCB28' }}>
                {customName.trim() || protDef.name}　这样的属性你满意吗?
              </span>
              <button
                onClick={handleStartGame}
                className="jyx2-btn px-6 py-1.5 text-2xl"
                style={{ color: '#EFCB28' }}
              >
                满意
              </button>
              <button
                onClick={handleReroll}
                className="jyx2-btn px-6 py-1.5 text-2xl"
                style={{ color: '#EFCB28' }}
              >
                不满意
              </button>
              <button
                onClick={() => setSubView('name')}
                className="jyx2-btn px-4 py-1.5 text-lg text-stone-200"
              >
                改名
              </button>
            </div>

            <div className="jyx2-frame grid grid-cols-2 gap-x-6 gap-y-2.5 px-6 py-4 sm:grid-cols-4">
              {jyx2AttrItems.map((item) => {
                const isMax = item.value >= item.max;
                return (
                  <div
                    key={item.label}
                    className="jyx2-font text-center text-xl tracking-wide md:text-2xl"
                    style={{ color: isMax ? '#EFCB28' : '#EE2616' }}
                  >
                    {item.label}：{item.value}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Bottom spacer matching GameMainMenu.prefab */}
      <div className="h-4" />

      {/* Modal: SavePanel (Load Game) */}
      {subView === 'load' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4">
          <div className="jyx2-frame w-full max-w-xl p-5">
            <div className="flex items-center justify-between border-b border-white/15 pb-3">
              <h2 className="jyx2-font text-2xl text-white">
                选择存档位
                <span className="ml-2 text-sm text-[#FF9610]">（{activeMod.meta.name}）</span>
              </h2>
              <button
                onClick={() => setSubView('home')}
                className="jyx2-btn px-4 py-1 text-base"
              >
                关闭
              </button>
            </div>
            <div className="mt-4 max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {currentModSaves.length === 0 ? (
                <div className="jyx2-font py-10 text-center text-lg text-stone-400">
                  当前 MOD 暂无存档
                </div>
              ) : (
                currentModSaves.map((sv) => {
                  const slotTitle = formatSaveSlotTitle(sv.slotId);
                  return (
                  <div
                    key={`${sv.modId}::${sv.slotId}`}
                    className="jyx2-frame-sm flex items-center justify-between gap-4 px-4 py-2.5"
                  >
                    <div className="flex items-center gap-5">
                      <span className="jyx2-font text-2xl text-[#FF9610]">
                        {slotTitle}
                      </span>
                      <div>
                        <div className="jyx2-font text-lg text-white">
                          {sv.label}
                        </div>
                        <div className="text-xs text-[#C8C8C8]">
                          {sv.sceneName} · {new Date(sv.savedAt).toLocaleString()}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => loadFromSave(sv)}
                        className="jyx2-btn px-4 py-1 text-base"
                      >
                        载入
                      </button>
                      <button
                        onClick={() => void handleDeleteSave(sv.slotId, sv.modId)}
                        className="jyx2-btn p-1.5 text-stone-300"
                        title="删除存档"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: ModPanel */}
      {subView === 'mods' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4">
          <div className="jyx2-frame w-full max-w-2xl p-5">
            <div className="flex items-center justify-between border-b border-white/15 pb-3">
              <h2 className="jyx2-font text-2xl text-[#FF9610]">MOD 切换与工程管理</h2>
              <button
                onClick={() => setSubView('home')}
                className="jyx2-btn px-4 py-1 text-base"
              >
                关闭
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <label className="jyx2-btn px-4 py-1.5 text-sm">
                导入 .jyx3mod.json
                <input type="file" accept=".json" onChange={handleImportMod} className="hidden" />
              </label>
              <button
                onClick={() =>
                  downloadJsonFile(`${activeMod.meta.id}.jyx3mod.json`, activeMod)
                }
                className="jyx2-btn px-4 py-1.5 text-sm text-white"
                style={{ color: '#FFFFFF' }}
              >
                导出当前 MOD JSON
              </button>
              <button
                onClick={handleOpenEditor}
                className="jyx2-btn px-4 py-1.5 text-sm"
              >
                {isActiveModEditable ? '进入所见即所得 MOD 编辑器' : '克隆当前 MOD 到本地编辑'}
              </button>
            </div>

            <div className="mt-4 max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {builtinMods.map((bm) => {
                const isActive = activeMod.meta.id === bm.id;
                return (
                  <div
                    key={bm.id}
                    className={`flex items-center justify-between px-3 py-2 ${
                      isActive ? 'jyx2-frame-active' : 'jyx2-frame-sm'
                    }`}
                  >
                    <div>
                      <div className="jyx2-font text-lg text-[#FF9610]">{bm.label}</div>
                      <div className="text-xs text-stone-300">{bm.subtitle}</div>
                    </div>
                    <button
                      disabled={loadingMod}
                      onClick={async () => {
                        await selectBuiltinMod(bm.id);
                        setSubView('home');
                      }}
                      className="jyx2-btn px-4 py-1 text-base"
                      style={{ color: isActive ? '#EFCB28' : '#FF9610' }}
                    >
                      {isActive ? '运行中' : '切换'}
                    </button>
                  </div>
                );
              })}

              {customMods
                .filter((m) => !builtinMods.some((b) => b.id === m.meta.id))
                .map((modItem) => {
                  const isActive = modItem.meta.id === activeMod.meta.id;
                  return (
                    <div
                      key={modItem.meta.id}
                      className="jyx2-frame-sm flex items-center justify-between px-3 py-2"
                    >
                      <div>
                        <div className="jyx2-font text-lg text-white">{modItem.meta.name}</div>
                        <div className="text-xs text-stone-300">{modItem.meta.description}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            setActiveMod(modItem);
                            setSubView('home');
                          }}
                          className="jyx2-btn px-3 py-1 text-base"
                        >
                          {isActive ? '已启用' : '启用'}
                        </button>
                        <button
                          onClick={() => setPendingDeleteMod(modItem)}
                          aria-label={`删除 ${modItem.meta.name}`}
                          className="jyx2-btn p-1.5"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Modal: GameSettingsPanel */}
      {subView === 'settings' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4">
          <div className="jyx2-frame w-full max-w-md p-5">
            <div className="flex items-center justify-between border-b border-white/15 pb-3">
              <h2 className="jyx2-font text-2xl text-[#FF9610]">游戏设置</h2>
              <button
                onClick={() => setSubView('home')}
                className="jyx2-btn px-4 py-1 text-base"
              >
                关闭
              </button>
            </div>
            <div className="mt-5 space-y-5 text-sm">
              <div className="flex items-center justify-between">
                <span className="jyx2-font text-lg text-white">音频开关</span>
                <button
                  onClick={toggleAudio}
                  className="jyx2-btn flex items-center gap-1.5 px-4 py-1 text-base"
                >
                  {audioMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  <span>{audioMuted ? '已静音' : '开启中'}</span>
                </button>
              </div>
              <div className="flex items-center justify-between">
                <span className="jyx2-font text-lg text-white">画面品质</span>
                <div className="flex gap-1.5">
                  {(
                    [
                      ['low', '低'],
                      ['medium', '中'],
                      ['high', '高'],
                      ['extreme', '极致'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      onClick={() => setGraphicsQuality(val)}
                      className={`px-3 py-1 text-base ${
                        graphicsQuality === val
                          ? 'jyx2-frame-active jyx2-font text-[#EFCB28]'
                          : 'jyx2-btn'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="jyx2-font whitespace-nowrap text-lg text-white">镜头视角</span>
                <div className="flex shrink-0 gap-1.5">
                  {(
                    [
                      ['topdown', '顶视角(远)'],
                      ['topdown_close', '顶视角(近)'],
                      ['follow', '跟随视角'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      onClick={() => setViewportMode(val)}
                      className={`whitespace-nowrap px-2.5 py-1 text-sm ${
                        viewportMode === val
                          ? 'jyx2-frame-active jyx2-font text-[#EFCB28]'
                          : 'jyx2-btn'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="jyx2-font mb-1.5 flex justify-between text-lg text-white">
                  <span>背景音乐音量</span>
                  <span className="text-[#FF9610]">{bgmVol}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={bgmVol}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setBgmVol(v);
                    audioEngine.setBgmVolume(v / 100);
                  }}
                  className="w-full accent-[#ff9610]"
                />
              </div>
              <div>
                <div className="jyx2-font mb-1.5 flex justify-between text-lg text-white">
                  <span>动作音效音量</span>
                  <span className="text-[#FF9610]">{sfxVol}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={sfxVol}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setSfxVol(v);
                    audioEngine.setSfxVolume(v / 100);
                  }}
                  className="w-full accent-[#ff9610]"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: InfoPanel */}
      {subView === 'info' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4">
          <div className="jyx2-frame w-full max-w-lg p-6">
            <div className="flex items-center justify-between border-b border-white/15 pb-3">
              <h2 className="jyx2-font text-2xl text-[#FF9610]">JYX3 · 1:1 复刻说明</h2>
              <button
                onClick={() => setSubView('home')}
                className="jyx2-btn px-4 py-1 text-base"
              >
                关闭
              </button>
            </div>
            <div className="mt-4 space-y-2 text-sm leading-relaxed text-stone-200">
              <p>
                本工程基于 Three.js + React + TypeScript (sucrase) + Tauri v2 构建，完整 1:1
                导出《金庸群侠传3D重制版》(jyx2) 全部 Unity 场景、角色骨骼动画、原版配乐、立绘与 Lua 剧情脚本。
              </p>
              <p className="text-[#FF9610]">
                当前模组：{activeMod.meta.name}（{activeMod.scenes.length} 场景 /{' '}
                {activeMod.characters.length} 人物 /{' '}
                {Object.keys(activeMod.scripts ?? {}).length} 段 TypeScript 脚本）
              </p>
            </div>
          </div>
        </div>
      )}
      {showCloneModal && (
        <LocalProjectModal
          mode="clone"
          cloneSource={{
            mod: activeMod,
            sourceName: activeModOrigin?.sourceName || '只读数据源',
          }}
          onClose={() => setShowCloneModal(false)}
        />
      )}
      {pendingDeleteMod && (
        <DeleteLocalConfirmModal
          title="删除本地 MOD"
          targetName={pendingDeleteMod.meta.name}
          targetKindLabel="浏览器本地 MOD"
          supportsDeleteLocalFiles={false}
          nonDiskNotice="该模组仅保存在浏览器本地数据库（IndexedDB）中，无本地磁盘文件；删除后无法恢复。"
          busy={deletingMod}
          onCancel={() => setPendingDeleteMod(null)}
          onConfirm={async () => {
            setDeletingMod(true);
            try {
              await removeCustomMod(pendingDeleteMod.meta.id);
              pushToast(`已删除【${pendingDeleteMod.meta.name}】`, 'info');
              setPendingDeleteMod(null);
            } finally {
              setDeletingMod(false);
            }
          }}
        />
      )}
      <CustomModPanelModal />
    </div>
  );
};
