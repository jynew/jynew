import React, { useEffect, useRef, useState } from 'react';
import { Trash2, ArrowLeft, ScrollText, Dice5, BookOpen, Feather } from 'lucide-react';
import { Back, KeyHint } from './controls/Controls';
import { GameSettings } from './GameSettings';
import { GameLoadingScreen } from './GameLoadingScreen';
import { SaveSheet } from './SaveSheet';
import { GitHubLink, Sheet, Meter, Portrait, sampleId } from './Ink';
import './title.css';
import { useResolvedAssetUrl } from '../../assets/assetResolver';
import { audioEngine, resolveModMusicPrefix } from '../../assets/audioEngine';
import { resolveImageAssetUrl } from '../../assets/jyx2Assets';
import { toLuaArray, type VersionBannerExtension } from '../../core/extensions/coreHookTypes';
import { validateMod } from '../../core/mod/validateMod';
import { APP_META, getAppReleaseInfo } from '../../core/meta/appMeta';
import {
  RUNTIME_AND_EDITOR_CREDITS,
  TOOLCHAIN_CREDITS,
} from '../../core/meta/openSourceCredits';
import { rollProtagonistStats } from '../../core/rpg/roleLogic';
import type { ModPackage } from '../../core/schema/modSchema';
import type { RoleInstance } from '../../core/schema/saveSchema';
import { isModSourceEditable } from '../../core/store/modSourceSchema';
import { downloadPortableMod } from '../../platform/modPortableExport';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { LocalProjectModal } from '../store/LocalProjectModal';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';
import { CustomModPanelModal } from './CustomModPanelModal';
import { t, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

type MenuSubView = 'home' | 'name' | 'stats' | 'load' | 'mods' | 'settings' | 'info';

export const TitleScreen: React.FC = () => {
  useLocale();
  const {
    activeMod,
    activeModOrigin,
    builtinMods,
    loadingMod,
    customMods,
    modExtensionRuntime,
    selectBuiltinMod,
    setActiveMod,
    setActiveModOrigin,
    saveCustomMod,
    removeCustomMod,
    startNewGame,
    setAppMode,
    exitToStore,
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

  const protDef =
    activeMod.characters.find((c) => c.id === activeMod.protagonistId) ?? activeMod.characters[0];
  const useJyx2Roller = Boolean(activeMod.jyx2Meta?.useJyx2Roller);

  const rawDefaultName = activeMod.jyx2Meta?.defaultRoleName ?? protDef.name;
  const localizedDefaultName = tMod(rawDefaultName);
  const userEditedNameRef = useRef(false);
  const lastDefaultIdentityRef = useRef(`${protDef.id}:${rawDefaultName}`);

  const [customName, setCustomName] = useState(localizedDefaultName);
  const [rolledRole, setRolledRole] = useState<RoleInstance>(() =>
    rollProtagonistStats(protDef, protDef.name, Math.random, useJyx2Roller, modExtensionRuntime)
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
      rollProtagonistStats(protDef, rawDefaultName, Math.random, useJyx2Roller, modExtensionRuntime)
    );
  }, [protDef, rawDefaultName, localizedDefaultName, useJyx2Roller, modExtensionRuntime]);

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
    const trimmed = customName.trim();
    const finalName =
      !trimmed || !userEditedNameRef.current || trimmed === localizedDefaultName
        ? rawDefaultName
        : trimmed;
    const finalRole: RoleInstance = {
      ...rolledRole,
      name: finalName,
    };
    startNewGame(finalRole, false);
  };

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
        pushToast(t('MOD 校验失败：{message}', { message: report.errors[0]?.message ?? t('格式错误') }), 'warn');
        return;
      }
      await saveCustomMod(parsed);
      // saveCustomMod activates the MOD; do not let it inherit the previous MOD's trusted origin.
      setActiveModOrigin({ sourceKind: 'inline-json' });
      pushToast(t('已导入并激活 MOD【{name}】', { name: tMod(parsed.meta.name) }), 'success');
    } catch {
      pushToast(t('无法解析 MOD JSON 文件'), 'warn');
    } finally {
      e.target.value = '';
    }
  };

  // Classic 12 attributes matching GameConst.ProItemDic + RandomPropertyComponent (4 columns x 3 rows)
  const jyx2AttrItems: Array<{ label: string; value: number; max: number }> = [
    { label: t('内力'), value: rolledRole.maxMp, max: useJyx2Roller ? 40 : 160 },
    { label: t('武力'), value: rolledRole.attack, max: useJyx2Roller ? 30 : 40 },
    { label: t('轻功'), value: rolledRole.qinggong, max: useJyx2Roller ? 30 : 40 },
    { label: t('防御'), value: rolledRole.defence, max: useJyx2Roller ? 30 : 35 },
    { label: t('生命'), value: rolledRole.maxHp, max: useJyx2Roller ? 50 : 240 },
    { label: t('医疗'), value: rolledRole.heal, max: useJyx2Roller ? 30 : 25 },
    { label: t('使毒'), value: rolledRole.usePoison, max: 30 },
    { label: t('解毒'), value: rolledRole.dePoison, max: 30 },
    { label: t('拳掌'), value: rolledRole.quanzhang, max: useJyx2Roller ? 30 : 35 },
    { label: t('剑术'), value: rolledRole.yujian, max: useJyx2Roller ? 30 : 35 },
    { label: t('刀术'), value: rolledRole.shuadao, max: 30 },
    { label: t('暗器'), value: rolledRole.anqi, max: 30 },
  ];

  const resolvedLogoUrl = useResolvedAssetUrl(activeMod.jyx2Meta?.titleLogoUrl);
  const resolvedBgUrl = useResolvedAssetUrl(activeMod.jyx2Meta?.titleBgUrl);
  const logoUrl = resolvedLogoUrl || resolveImageAssetUrl(activeMod.jyx2Meta?.titleLogoUrl);
  const bgUrl = resolvedBgUrl || resolveImageAssetUrl(activeMod.jyx2Meta?.titleBgUrl);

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

  const sample = activeMod.meta.id === sampleId;
  const back = () => setSubView('home');
  const rollName = () => {
    const name = customName.trim() || protDef.name;
    setCustomName(name);
    setRolledRole(rollProtagonistStats(protDef, name, Math.random, useJyx2Roller, modExtensionRuntime));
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
          <button data-default onClick={() => setSubView('name')}>
            {t('重新开始')}
          </button>
          {extraTitleButtons.map((btn) => (
            <button key={btn.id} onClick={() => void invokeCustomLuaApi(btn.actionApi, [])}>
              {tMod(btn.label)}
            </button>
          ))}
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
          <GitHubLink />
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
          <button data-command="view" onClick={() => setSubView('mods')}>
            <BookOpen />
            {t('切换作品')}
          </button>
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
              <h3>{t('这样的属性你满意吗？')}</h3>
              <div className="roll-grid" key={jyx2AttrItems.map((a) => a.value).join('-')}>
                {jyx2AttrItems.map(({ label, value, max }) => (
                  <div key={label}>
                    <div className="ink-row">
                      {label}
                      <b style={{ color: value >= max ? 'var(--cinnabar)' : undefined }}>{value}</b>
                    </div>
                    <Meter kind="stat" value={value} total={max} />
                  </div>
                ))}
              </div>
              <div className="ink-actions">
                <button className="ink-btn" data-command="alt" data-key="r x" onClick={handleReroll}>
                  <Dice5 size={18} />
                  {t('重掷')}
                  <KeyHint keyName="R" action="alt" />
                </button>
                <button data-default data-key="z" className="ink-primary" onClick={handleStartGame}>
                  {t('满意，启程')}
                  <KeyHint keyName="Enter" action="accept" />
                </button>
              </div>
            </div>
          </div>
        </Sheet>
      )}
      {subView === 'load' && <SaveSheet mode="load" onBack={back} allowDelete />}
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
          </article>
        </Sheet>
      )}
      {subView === 'mods' && (
        <Sheet id="mods" title={t('切换作品')} seal={t('篇章')} onBack={back}>
          <div className="ink-scroll save-list" data-scroll="">
            <div className="ink-actions">
              <label tabIndex={0} className="ink-btn" role="button">
                {t('导入作品')}
                <input type="file" accept=".json" onChange={handleImportMod} hidden />
              </label>
              <button
                className="ink-btn"
                onClick={() => {
                  // Same self-contained file as the editor's "export & share" (custom assets embedded).
                  void downloadPortableMod(activeMod, activeModOrigin?.binding ?? null)
                    .then((res) =>
                      pushToast(
                        res.missing.length > 0
                          ? t('已导出 {fileName}，但有 {count} 个资源文件找不到', { fileName: res.fileName, count: res.missing.length })
                          : t('已导出 {fileName}', { fileName: res.fileName }),
                        res.missing.length > 0 ? 'warn' : 'success'
                      )
                    )
                    .catch(() => pushToast(t('导出失败'), 'warn'));
                }}
              >
                {t('导出当前作品')}
              </button>
              <button className="ink-btn" onClick={handleOpenEditor}>
                <Feather size={17} />
                {isActiveModEditable ? t('打开 侠启Studio') : t('克隆到本地编辑')}
              </button>
            </div>
            {builtinMods.map((bm) => (
              <article className="save-row" key={bm.id}>
                <div>
                  <b>{t(bm.label)}</b>
                  <p>{t(bm.subtitle)}</p>
                </div>
                <button
                  className="ink-btn"
                  disabled={loadingMod}
                  onClick={async () => {
                    await selectBuiltinMod(bm.id);
                    back();
                  }}
                >
                  {activeMod.meta.id === bm.id ? t('运行中') : t('切换')}
                </button>
              </article>
            ))}
            {customMods
              .filter((m) => !builtinMods.some((b) => b.id === m.meta.id))
              .map((m) => (
                <article className="save-row" key={m.meta.id}>
                  <div>
                    <b>{tMod(m.meta.name)}</b>
                    <p>{tMod(m.meta.description)}</p>
                  </div>
                  <button
                    className="ink-btn"
                    onClick={() => {
                      setActiveMod(m, { sourceKind: 'local', writable: true });
                      back();
                    }}
                  >
                    {activeMod.meta.id === m.meta.id ? t('已启用') : t('启用')}
                  </button>
                  <button
                    className="ink-danger"
                    aria-label={t('删除 ') + m.meta.name}
                    onClick={() => setPendingDeleteMod(m)}
                  >
                    <Trash2 size={17} />
                  </button>
                </article>
              ))}
          </div>
        </Sheet>
      )}
      {showCloneModal && (
        <LocalProjectModal
          mode="clone"
          cloneSource={{
            mod: activeMod,
            sourceName: activeModOrigin?.sourceName || t('只读数据源'),
          }}
          onClose={() => setShowCloneModal(false)}
        />
      )}
      {pendingDeleteMod && (
        <DeleteLocalConfirmModal
          title={t('删除本地 MOD')}
          targetName={tMod(pendingDeleteMod.meta.name)}
          targetKindLabel={t('浏览器本地 MOD')}
          supportsDeleteLocalFiles={false}
          nonDiskNotice={t('该模组仅保存在浏览器本地数据库（IndexedDB）中，无本地磁盘文件；删除后无法恢复。')}
          busy={deletingMod}
          onCancel={() => setPendingDeleteMod(null)}
          onConfirm={async () => {
            setDeletingMod(true);
            try {
              await removeCustomMod(pendingDeleteMod.meta.id);
              pushToast(t('已删除【{name}】', { name: tMod(pendingDeleteMod.meta.name) }), 'info');
              setPendingDeleteMod(null);
            } finally {
              setDeletingMod(false);
            }
          }}
        />
      )}
      <CustomModPanelModal />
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
