import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ScrollText, Dice5 } from 'lucide-react';
import { Back, KeyHint } from './controls/Controls';
import { addKeyInterceptor } from './controls/keyIntercept';
import { useCommands } from './controls/navigation';
import { GameSettings } from './GameSettings';
import { GameLoadingScreen } from './GameLoadingScreen';
import { SaveSheet } from './SaveSheet';
import { useNewV1Saves, V1ImportSheet } from './V1ImportSheet';
import { Confirm, Sheet, Meter, Portrait, sampleId } from './Ink';
import './title.css';
import { useResolvedAsset, useRuntimeAssetVersion } from '../../assets/assetResolver';
import { audioEngine, resolveModMusicPrefix } from '../../assets/audioEngine';
import { resolveImageAssetUrl } from '../../assets/jyx2Assets';
import {
  toLuaArray,
  type BeforeNewGameResult,
  type RollPanelExtraData,
  type TitleMenuButton,
  type VersionBannerExtension,
} from '../../core/extensions/coreHookTypes';
import { APP_META, getAppReleaseInfo } from '../../core/meta/appMeta';
import {
  RUNTIME_AND_EDITOR_CREDITS,
  TOOLCHAIN_CREDITS,
} from '../../core/meta/openSourceCredits';
import { DonorWall } from '../common/DonorWall';
import { createRoleInstance, rollProtagonistStats } from '../../core/rpg/roleLogic';
import type { RoleInstance } from '../../core/schema/saveSchema';
import { useGameStore } from '../../store/gameStore';
import { CustomModPanelModal } from './CustomModPanelModal';
import { VideoOverlay } from './VideoOverlay';
import { consumeNewGameRequest, useTitleFlowStore } from '../../store/titleFlowStore';
import { t, tMod } from '../../core/i18n';
import { isTauriRuntime } from '../../platform/storage';
import { useLocale } from '../common/useI18n';

type MenuSubView = 'home' | 'name' | 'stats' | 'load' | 'settings' | 'info';

export function stepRollCheatBuffer(
  buf: string,
  rawKey: string,
  repeat = false
): { buf: string; triggered: boolean; suppress: boolean } {
  if (repeat || rawKey.length !== 1) return { buf, triggered: false, suppress: false };
  const k = rawKey.toLowerCase();
  const suppress =
    (k === 'a' && buf.endsWith('b')) ||
    (k === 'e' && buf.endsWith('bab')) ||
    (k === 'r' && buf.endsWith('babe'));
  const next = (buf + k).slice(-8);
  if (next === 'baberuth') {
    return { buf: '', triggered: true, suppress: true };
  }
  return { buf: next, triggered: false, suppress };
}

export const TitleScreen: React.FC = () => {
  useLocale();
  const {
    activeMod,
    loadingMod,
    modExtensionRuntime,
    modStorageRev,
    saves,
    tempDebugSave,
    startNewGame,
    loadFromSave,
    syncCreateTeamDebugSave,
    exitToStore,
    returnToEditor,
    returnToEditorAfterTest,
    initPersistence,
    invokeCustomLuaApi,
    pushToast,
  } = useGameStore();

  const [subView, setSubView] = useState<MenuSubView>('home');
  /** Params of the new game being set up (`sdk.game.startNewGame`, title buttons). */
  const [newGameParams, setNewGameParams] = useState<Record<string, unknown>>({});
  const [pendingConfirm, setPendingConfirm] = useState<{ text: string; params: Record<string, unknown>; skipSetup?: boolean } | null>(null);
  const newGameRequest = useTitleFlowStore((s) => s.newGameRequest);
  const v1Saves = useNewV1Saves();

  // Only after the new-game hook and any confirmation have allowed character setup.
  const creatingRole = subView === 'name' || subView === 'stats';
  useEffect(() => {
    if (!creatingRole || returnToEditorAfterTest) return;
    let active = true;
    let release: (() => void) | undefined;
    void import('./GamePlayView').then(({ primeStartingScene }) => {
      if (active) release = primeStartingScene();
    }).catch(() => {}); // Ordinary entry retries the game module and reports errors.
    return () => { active = false; release?.(); };
  }, [activeMod, creatingRole, returnToEditorAfterTest]);

  const protDef =
    activeMod.characters.find((c) => c.id === activeMod.protagonistId) ?? activeMod.characters[0];
  const useJyx2Roller = Boolean(activeMod.jyx2Meta?.useJyx2Roller);

  const rawDefaultName = activeMod.jyx2Meta?.defaultRoleName ?? protDef.name;
  const localizedDefaultName = tMod(rawDefaultName);
  const userEditedNameRef = useRef(false);
  const lastDefaultIdentityRef = useRef(`${protDef.id}:${rawDefaultName}`);

  const [customName, setCustomName] = useState(localizedDefaultName);
  const [rolledRole, setRolledRole] = useState<RoleInstance>(() =>
    rollProtagonistStats(protDef, protDef.name, Math.random, useJyx2Roller, modExtensionRuntime, {})
  );

  useEffect(() => {
    const identityKey = `${protDef.id}:${rawDefaultName}`;
    if (lastDefaultIdentityRef.current !== identityKey) {
      lastDefaultIdentityRef.current = identityKey;
      userEditedNameRef.current = false;
    }
    if (!userEditedNameRef.current) {
      setCustomName(localizedDefaultName);
    }
    setRolledRole(
      rollProtagonistStats(protDef, rawDefaultName, Math.random, useJyx2Roller, modExtensionRuntime, newGameParams)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- params only change through openNewGame, which rerolls itself
  }, [protDef, rawDefaultName, localizedDefaultName, useJyx2Roller, modExtensionRuntime]);

  useEffect(() => {
    audioEngine.setMusicPrefix(resolveModMusicPrefix(activeMod));
  }, [activeMod]);

  const activeModOriginId = useGameStore((s) => s.activeModOrigin?.sourceId ?? '');
  useEffect(() => {
    if (loadingMod) return;
    void syncCreateTeamDebugSave();
  }, [activeMod.meta.id, activeModOriginId, loadingMod, syncCreateTeamDebugSave]);

  const wakeAudio = () => {
    audioEngine.setMusicPrefix(resolveModMusicPrefix(activeMod));
    audioEngine.resumeIfNeeded();
    audioEngine.playBgm(activeMod.jyx2Meta?.titleMusicId ?? '16');
  };

  const handleReroll = (cheating = false) => {
    wakeAudio();
    audioEngine.playSfx('click');
    setRolledRole(
      rollProtagonistStats(
        protDef,
        customName,
        Math.random,
        useJyx2Roller,
        modExtensionRuntime,
        newGameParams,
        cheating
      )
    );
  };
  const handleRerollRef = useRef(handleReroll);
  handleRerollRef.current = handleReroll;

  useEffect(() => {
    if (subView !== 'stats') return;
    let buf = '';
    return addKeyInterceptor((e, ctx) => {
      if (ctx.phase !== 'down' || ctx.scope !== 'stats') return false;
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return false;
      const step = stepRollCheatBuffer(buf, e.key, e.repeat);
      buf = step.buf;
      if (step.triggered) {
        handleRerollRef.current(true);
      }
      return step.suppress;
    });
  }, [subView]);

  const handleStartGame = () => {
    // Only unlock audio context & set music bank — do NOT re-play title BGM right before startNewGame switches to scene BGM.
    audioEngine.setMusicPrefix(resolveModMusicPrefix(activeMod));
    audioEngine.resumeIfNeeded();
    const trimmed = customName.trim();
    const finalName =
      !trimmed || !userEditedNameRef.current || trimmed === localizedDefaultName
        ? rawDefaultName
        : trimmed;
    const finalRole: RoleInstance = {
      ...rolledRole,
      name: finalName,
    };
    startNewGame(finalRole, returnToEditorAfterTest, undefined, { params: newGameParams });
  };

  useCommands('stats', (cmd, source, key) => {
    if (subView !== 'stats') return false;
    if (cmd === 'accept' && source === 'keyboard' && key === 'enter') {
      if (document.activeElement?.closest('[data-command="back"]')) return false;
      handleStartGame();
      return true;
    }
    return false;
  });

  /** Enters naming → roll with these params once the confirmation (if any) is accepted. */
  const enterNewGame = (params: Record<string, unknown>, skipSetup = false) => {
    if (skipSetup) {
      startNewGame(createRoleInstance(protDef), returnToEditorAfterTest, undefined, { params });
      return;
    }
    setNewGameParams(params);
    setRolledRole(
      rollProtagonistStats(protDef, rawDefaultName, Math.random, useJyx2Roller, modExtensionRuntime, params)
    );
    setSubView('name');
  };

  /** New game requested (menu, title button or `sdk.game.startNewGame`): `game.beforeNewGame` first. */
  const openNewGame = (params: Record<string, unknown> = {}) => {
    let verdict: BeforeNewGameResult | null | undefined = null;
    if (modExtensionRuntime?.hasHook('game.beforeNewGame')) {
      try {
        verdict = modExtensionRuntime.invokeHookSync('game.beforeNewGame', { params: { ...params } }, () => null) as
          | BeforeNewGameResult
          | null
          | undefined;
      } catch {
        verdict = null;
      }
    }
    if (verdict && verdict.allow === false) {
      pushToast(tMod(verdict.reason) || t('现在无法开始新游戏'), 'warn');
      return;
    }
    const nextParams =
      verdict?.params && typeof verdict.params === 'object' ? { ...verdict.params } : { ...params };
    if (verdict?.confirmText) {
      setPendingConfirm({ text: verdict.confirmText, params: nextParams, skipSetup: verdict.skipSetup });
      return;
    }
    enterNewGame(nextParams, verdict?.skipSetup);
  };
  const openNewGameRef = useRef(openNewGame);
  openNewGameRef.current = openNewGame;

  useEffect(() => {
    useTitleFlowStore.setState({ titleMounted: true });
    return () => useTitleFlowStore.setState({ titleMounted: false, newGameRequest: null });
  }, []);

  useEffect(() => {
    if (!newGameRequest) return;
    consumeNewGameRequest();
    openNewGameRef.current(newGameRequest.params);
  }, [newGameRequest]);

  // Classic 12 attributes matching GameConst.ProItemDic + RandomPropertyComponent (4 columns x 3 rows)
  const rollExtra: RollPanelExtraData | null =
    subView === 'stats' && modExtensionRuntime?.hasHook('ui.getRollPanelExtra')
      ? ((modExtensionRuntime.invokeHookSync(
          'ui.getRollPanelExtra',
          { role: rolledRole, params: newGameParams },
          () => null
        ) as RollPanelExtraData | null | undefined) ?? null)
      : null;
  const defaultAttrItems: Array<{ key: string; label: string; max: number }> = [
    { key: 'maxMp', label: t('内力'), max: useJyx2Roller ? 40 : 160 },
    { key: 'attack', label: t('武力'), max: useJyx2Roller ? 30 : 40 },
    { key: 'qinggong', label: t('轻功'), max: useJyx2Roller ? 30 : 40 },
    { key: 'defence', label: t('防御'), max: useJyx2Roller ? 30 : 35 },
    { key: 'maxHp', label: t('生命'), max: useJyx2Roller ? 50 : 240 },
    { key: 'heal', label: t('医疗'), max: useJyx2Roller ? 30 : 25 },
    { key: 'usePoison', label: t('使毒'), max: 30 },
    { key: 'dePoison', label: t('解毒'), max: 30 },
    { key: 'quanzhang', label: t('拳掌'), max: useJyx2Roller ? 30 : 35 },
    { key: 'yujian', label: t('剑术'), max: useJyx2Roller ? 30 : 35 },
    { key: 'shuadao', label: t('刀术'), max: 30 },
    { key: 'anqi', label: t('暗器'), max: 30 },
  ];
  const extraAttrLabels: Record<string, string> = {
    iq: t('资质'),
    qimen: t('奇门'),
    wuxuechangshi: t('武学常识'),
    antiPoison: t('抗毒'),
    attackPoison: t('攻击带毒'),
    pinde: t('品德'),
    shengwang: t('声望'),
    tili: t('体力'),
  };
  const roleValues = rolledRole as unknown as Record<string, unknown>;
  const attrOrder = rollExtra?.attrOrder ? toLuaArray<string>(rollExtra.attrOrder) : [];
  const jyx2AttrItems: Array<{ key: string; label: string; value: number; max: number }> = (
    attrOrder.length > 0
      ? attrOrder.map((key) => {
          const known = defaultAttrItems.find((a) => a.key === key);
          return {
            key,
            label: rollExtra?.attrLabels?.[key]
              ? tMod(rollExtra.attrLabels[key])
              : (known?.label ?? extraAttrLabels[key] ?? key),
            max: Number(rollExtra?.attrMax?.[key]) > 0 ? Number(rollExtra?.attrMax?.[key]) : (known?.max ?? 100),
          };
        })
      : defaultAttrItems.map((a) =>
          Number(rollExtra?.attrMax?.[a.key]) > 0 ? { ...a, max: Number(rollExtra?.attrMax?.[a.key]) } : a
        )
  ).map((a) => ({ ...a, value: Number(roleValues[a.key]) || 0 }));
  const rollExtraLines = rollExtra?.extraLines ? toLuaArray<string>(rollExtra.extraLines) : [];

  const logoAsset = useResolvedAsset(activeMod.jyx2Meta?.titleLogoUrl);
  const bgAsset = useResolvedAsset(activeMod.jyx2Meta?.titleBgUrl);
  const logoUrl = logoAsset.pending ? undefined : (logoAsset.url || resolveImageAssetUrl(activeMod.jyx2Meta?.titleLogoUrl));
  const bgUrl = bgAsset.pending ? undefined : (bgAsset.url || resolveImageAssetUrl(activeMod.jyx2Meta?.titleBgUrl));

  const runtimeAssetVersion = useRuntimeAssetVersion();
  const versionBanner: VersionBannerExtension | null = modExtensionRuntime?.hasHook(
    'ui.getVersionBanner'
  )
    ? (modExtensionRuntime.invokeHookSync(
        'ui.getVersionBanner',
        { mod: activeMod.meta },
        () => null
      ) as VersionBannerExtension | null)
    : null;
  const extraTitleButtons = versionBanner?.extraButtons
    ? toLuaArray<{ id: string; label: string; actionApi: string }>(versionBanner.extraButtons)
    : [];
  const modTitleButtons: TitleMenuButton[] = useMemo(
    () =>
      modExtensionRuntime?.hasHook('ui.getTitleButtons')
        ? toLuaArray<TitleMenuButton>(
            modExtensionRuntime.invokeHookSync('ui.getTitleButtons', { mod: activeMod.meta }, () => [])
          ).filter((b) => b && typeof b.id === 'string' && typeof b.label === 'string')
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- modStorageRev & saves trigger refresh after V1 import or storage changes
    [modExtensionRuntime, activeMod.meta, modStorageRev, saves.length, runtimeAssetVersion]
  );
  const beforeNewGameButtons = modTitleButtons.filter((b) => b.placement === 'beforeNewGame');
  const afterNewGameButtons = modTitleButtons.filter((b) => b.placement !== 'beforeNewGame');
  const renderModTitleButton = (btn: TitleMenuButton, isDefault = false) => (
    <button
      key={`mod_${btn.id}`}
      data-default={isDefault ? true : undefined}
      disabled={btn.disabled}
      data-testid={`title-mod-button-${btn.id}`}
      onClick={() => {
        if (btn.newGameParams && typeof btn.newGameParams === 'object') {
          openNewGame({ ...btn.newGameParams });
        } else if (btn.actionApi) {
          void invokeCustomLuaApi(btn.actionApi, [btn.id]);
        }
      }}
    >
      {tMod(btn.label)}
      {btn.hint && <small>{tMod(btn.hint)}</small>}
    </button>
  );

  const sample = activeMod.meta.id === sampleId;
  const back = () => setSubView('home');
  const rollName = () => {
    const name = customName.trim() || protDef.name;
    setCustomName(name);
    setRolledRole(rollProtagonistStats(protDef, name, Math.random, useJyx2Roller, modExtensionRuntime, newGameParams));
    setSubView('stats');
  };
  return (
    <div
      className="ink-title ink-paper"
      onClick={(event) => {
        if (!(event.target as Element).closest('a')) wakeAudio();
      }}
    >
      {sample ? (
        <div className="title-company" />
      ) : bgUrl ? (
        <img className="title-cover" alt="" src={bgUrl} />
      ) : (
        <div className="title-solo">
          <Portrait id={protDef.portraitId} name={protDef.name} large />
        </div>
      )}
      <div className="title-main" data-game-scope="home">
        <div className="title-type">
          {logoUrl ? (
            <img src={logoUrl} alt={tMod(activeMod.meta.name)} />
          ) : sample ? (
            <div className="title-calligraphy" role="img" aria-label={tMod(activeMod.meta.name)} />
          ) : (
            <h1>{tMod(activeMod.meta.name)}</h1>
          )}
          <div className="title-motto">
            {sample ? t('借躯追魂　七日破局') : tMod(activeMod.meta.author) || tMod(activeMod.meta.name)}
          </div>
        </div>
        <nav className="title-menu" data-scroll="">
          {beforeNewGameButtons.map((btn, i) => renderModTitleButton(btn, i === 0))}
          <button data-default={beforeNewGameButtons.length === 0 ? true : undefined} onClick={() => openNewGame({})}>
            {t('重新开始')}
          </button>
          {afterNewGameButtons.map((btn) => renderModTitleButton(btn))}
          {extraTitleButtons.map((btn) => (
            <button key={btn.id} onClick={() => void invokeCustomLuaApi(btn.actionApi, [])}>
              {tMod(btn.label)}
            </button>
          ))}
          {tempDebugSave && tempDebugSave.modId === activeMod.meta.id && (
            <button
              data-testid="title-temp-debug-save"
              onClick={() => {
                if (useGameStore.getState().pendingSaveLoadLabel) return;
                wakeAudio();
                useGameStore.getState().setPendingSaveLoad(t('正在载入存档…'));
                const run = () => {
                  try {
                    loadFromSave(tempDebugSave);
                  } catch {
                    useGameStore.getState().setPendingSaveLoad(null);
                  }
                };
                if (typeof requestAnimationFrame === 'function') {
                  requestAnimationFrame(() => requestAnimationFrame(run));
                } else {
                  run();
                }
              }}
            >
              {t('进入调试存档')}
              <small>{t('临时调试档')}</small>
            </button>
          )}
          <button
            onClick={() => {
              void initPersistence();
              setSubView('load');
            }}
          >
            {t('载入游戏')}
          </button>
          <button data-command="start" onClick={() => setSubView('settings')}>
            {t('游戏设置')}
          </button>
        </nav>
        <footer>
          <span>
            {tMod(versionBanner?.text) || tMod(activeMod.meta.name)}　{t('· 版本')} {activeMod.meta.version}
          </span>
          <button
            data-command="back"
            onClick={(e) => {
              e.stopPropagation();
              exitToStore();
            }}
          >
            <ArrowLeft />
            {t('返回启动器')}
          </button>
          {returnToEditorAfterTest && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                returnToEditor();
              }}
            >
              <ArrowLeft />
              {t('返回 侠启Studio')}
            </button>
          )}
          <button data-command="info" onClick={() => setSubView('info')}>
            <ScrollText />
            {t('版本信息')}
          </button>
        </footer>
      </div>
      {subView === 'name' && (
        <div className="ink-shade" data-game-scope="name" data-layer="30">
          <section className="ink-paper ink-dialog title-name">
            <div className="ink-row">
              <h2>{t('侠客留名')}</h2>
              <Back onClick={back} />
            </div>
            <div className="ink-row">
              <Portrait id={protDef.portraitId} name={customName || localizedDefaultName} />
              <input
                value={customName}
                maxLength={20}
                placeholder={t('请输入姓名')}
                aria-label={t('姓名')}
                onChange={(e) => {
                  userEditedNameRef.current = true;
                  setCustomName(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    rollName();
                  }
                }}
              />
              <small>{customName.length}/20</small>
            </div>
            <button data-default className="ink-primary" onClick={rollName}>
              {t('确定')}
              <KeyHint keyName="Enter" action="accept" />
            </button>
          </section>
        </div>
      )}
      {subView === 'stats' && (
        <Sheet title={t('初始属性')} id="stats" onBack={() => setSubView('name')} seal={t('身世')}>
          <div className="roll-wrap ink-scroll" data-scroll="">
            <div className="roll-face">
              <Portrait id={protDef.portraitId} name={customName} large />
              <b className="ink-sign">{customName}</b>
            </div>
            <div className="roll-stats">
              <h3>{rollExtra?.title ? tMod(rollExtra.title) : t('这样的属性你满意吗？')}</h3>
              <div className="roll-grid" key={jyx2AttrItems.map((a) => a.value).join('-')}>
                {jyx2AttrItems.map(({ key, label, value, max }) => (
                  <div key={key}>
                    <div className="ink-row">
                      {label}
                      <b style={{ color: value >= max ? 'var(--cinnabar)' : undefined }}>{value}</b>
                    </div>
                    <Meter kind="stat" value={value} total={max} />
                  </div>
                ))}
              </div>
              {rollExtraLines.length > 0 && (
                <div className="roll-extra" data-testid="roll-extra-lines">
                  {rollExtraLines.map((line, i) => (
                    <p key={i}>{tMod(line)}</p>
                  ))}
                </div>
              )}
              <div className="ink-actions">
                {!rollExtra?.hideReroll && (
                  <button
                    className="ink-btn"
                    data-command="alt"
                    data-key="r x"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleReroll(false)}
                  >
                    <Dice5 size={18} />
                    {t('重掷')}
                    <KeyHint keyName="R" action="alt" />
                  </button>
                )}
                <button data-default data-key="z" className="ink-primary" onClick={handleStartGame}>
                  {t('满意，启程')}
                  <KeyHint keyName="Enter" action="accept" />
                </button>
              </div>
            </div>
          </div>
        </Sheet>
      )}
      {subView === 'load' && <SaveSheet mode="load" onBack={back} onLoaded={back} allowDelete />}
      {subView === 'home' && v1Saves.sources.length > 0 && (
        <V1ImportSheet found={v1Saves.sources} onClose={v1Saves.dismiss} />
      )}
      {subView === 'settings' && <GameSettings onBack={back} />}
      {subView === 'info' && (
        <Sheet id="info" title={t('版本信息与开源致谢')} seal={t('题记')} onBack={back}>
          <article className="ink-scroll title-detail" data-scroll="">
            <h3>{tMod(activeMod.meta.name)}</h3>
            <p>
              {tMod(activeMod.meta.author)}　·　{activeMod.meta.version}
            </p>
            {versionBanner?.text && <p>{tMod(versionBanner.text)}</p>}
            <p>{tMod(activeMod.meta.description)}</p>
            <p>
              {activeMod.scenes.length} {t('处场景')}{'　'}
              {activeMod.characters.length} {t('位人物')}{'　'}
              {Object.keys(activeMod.scripts ?? {}).length} {t('段 TypeScript 脚本')}
            </p>
            <hr style={{ borderColor: 'rgba(83,61,43,0.2)', margin: '10px 0' }} />
            <p>
              <strong>{t('开源仓库：')}</strong>
              <a
                href={APP_META.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: 'underline' }}
              >
                github.com/jynew/jynew
              </a>
              {!isTauriRuntime() && (
                <>
                  {' · '}
                  <a
                    href={APP_META.sponsorsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={t('通过 GitHub Sponsors 自愿赞助项目')}
                    style={{ textDecoration: 'underline' }}
                  >
                    GitHub Sponsors
                  </a>
                  {' · '}
                  <a
                    href={APP_META.afdianUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={t('通过爱发电（微信 / 支付宝）自愿无偿捐赠')}
                    style={{ textDecoration: 'underline' }}
                  >
                    {t('爱发电')}
                  </a>
                </>
              )}
            </p>
            <p>
              <strong>{t('引擎发布版本：')}</strong>
              {getAppReleaseInfo().displayVersion}
              {getAppReleaseInfo().builtAt ? `（${getAppReleaseInfo().builtAt}）` : ''} ·{' '}
              <strong>{t('联系我们：')}</strong>
              <a href={APP_META.contactMailto} style={{ textDecoration: 'underline' }}>
                {APP_META.contactEmail}
              </a>
            </p>
            <p>
              <strong>{t('引用的第三方开源组件：')}</strong>
            </p>
            <ul style={{ margin: '4px 0 8px 16px', lineHeight: 1.7 }}>
              {RUNTIME_AND_EDITOR_CREDITS.map((c) => (
                <li key={c.name}>
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ textDecoration: 'underline', fontWeight: 600 }}
                  >
                    {c.name}
                  </a>{' '}
                  ({c.license}) — {t(c.purpose)}
                </li>
              ))}
            </ul>
            <p style={{ fontSize: '0.88em', opacity: 0.8 }}>
              {t('构建与工具链开源组件：')}
              {TOOLCHAIN_CREDITS.map((c) => `${c.name} (${c.license})`).join(' · ')}
            </p>
            <hr style={{ borderColor: 'rgba(83,61,43,0.2)', margin: '12px 0' }} />
            <DonorWall variant="ink" showDonateCta={!isTauriRuntime()} compact />
          </article>
        </Sheet>
      )}
      {pendingConfirm && (
        <Confirm
          title={t('开始新游戏')}
          cancel={() => setPendingConfirm(null)}
          confirm={() => {
            const params = pendingConfirm.params;
            setPendingConfirm(null);
            enterNewGame(params, pendingConfirm.skipSetup);
          }}
        >
          <p>{tMod(pendingConfirm.text)}</p>
        </Confirm>
      )}
      <CustomModPanelModal />
      <VideoOverlay />
      <GameLoadingScreen
        visible={loadingMod}
        mod={activeMod}
        kind="mod"
        hooks={modExtensionRuntime}
        transitionKey={`mod:${activeMod.meta.id}`}
      />
    </div>
  );
};
