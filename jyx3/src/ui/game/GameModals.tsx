import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  LockKeyhole,
  LogOut,
  Settings2,
  Save,
  BookOpen,
  ChevronLeft,
} from 'lucide-react';
import { hasIllustratedDialoguePortrait } from '../../assets/jyx2Assets';
import { paginateDialogueText, type DialoguePaginationOptions } from '../../core/ui/dialoguePagination';
import { debugConsoleHelp, useGameStore } from '../../store/gameStore';
import { getPartyLeader } from '../../core/rpg/partyOrder';
import { toLuaArray, type ModExtensionLogEntry } from '../../core/extensions/coreHookTypes';
import { renderRichWuxiaText, Confirm, Portrait, Vitals } from './Ink';
import { copyTextToClipboard } from '../../platform/clipboard';
import { KeyHint } from './controls/Controls';
import { useCommands } from './controls/navigation';
import { GameSettings } from './GameSettings';
import { SaveSheet } from './SaveSheet';
import './overlays.css';
import { t, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

export { TeamModal, BagModal, ShopModal, SelectRolePickerModal } from './Inventory';
export type { BagEquipSelectProps, BagBattleItemSelectProps } from './Inventory';

export const DialogueModal: React.FC = () => {
  useLocale();
  const { dialogue, activeMod } = useGameStore();

  const [pageIdx, setPageIdx] = useState(0);
  const [portraitMissing, setPortraitMissing] = useState(false);
  const [choiceSeq, setChoiceSeq] = useState(0);
  const passage = useRef<HTMLDivElement>(null);

  const asking = Boolean(dialogue && (dialogue.kind === 'yesno' || dialogue.kind === 'choice'));
  const speaker = dialogue && dialogue.kind !== 'message' ? dialogue : null;
  const headPrefix = activeMod.jyx2Meta?.assetHeadPrefix ?? 'head';
  const showPortrait = Boolean(
    !portraitMissing &&
      speaker?.portraitId != null &&
      hasIllustratedDialoguePortrait(speaker.portraitId, headPrefix)
  );

  const [pageBudget, setPageBudget] = useState<DialoguePaginationOptions>(() => ({
    maxColsPerLine: showPortrait ? 26 : 36,
    maxLines: 2,
    maxVisualChars: showPortrait ? 56 : 74,
  }));

  useLayoutEffect(() => {
    const pane = passage.current;
    if (!pane) return;
    const measure = () => {
      const style = getComputedStyle(pane);
      const fontSize = Math.max(14, parseFloat(style.fontSize) || 20);
      const lineHeight = Math.max(fontSize * 1.35, parseFloat(style.lineHeight) || fontSize * 1.7);
      const width = pane.clientWidth;
      const height = pane.clientHeight;
      if (width <= 0 || height <= 0) return;

      // Keep comfortable RPG line capacity (strictly fitting inside fixed height, never scrolling)
      const measuredCols = Math.max(12, Math.floor((width * 0.92) / fontSize));
      const measuredLines = Math.max(1, Math.min(3, Math.floor((height + 2) / lineHeight)));
      const maxColsPerLine = Math.min(showPortrait ? 30 : 38, measuredCols);
      const maxLines = measuredLines;
      const maxVisualChars = Math.min(showPortrait ? 68 : 82, maxColsPerLine * maxLines);

      setPageBudget((prev) =>
        prev.maxColsPerLine === maxColsPerLine &&
        prev.maxLines === maxLines &&
        prev.maxVisualChars === maxVisualChars
          ? prev
          : { maxColsPerLine, maxLines, maxVisualChars }
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(pane);
    return () => ro.disconnect();
  }, [Boolean(dialogue), showPortrait, Boolean(speaker?.speakerName)]);

  const localizedDialogueText =
    dialogue && (dialogue.kind === 'talk' || dialogue.kind === 'message')
      ? tMod(dialogue.text)
      : '';
  const pages = useMemo(
    () => (localizedDialogueText ? paginateDialogueText(localizedDialogueText, pageBudget) : ['']),
    [localizedDialogueText, pageBudget]
  );
  const clampedPageIdx = Math.min(pageIdx, Math.max(0, pages.length - 1));
  const activePageText = pages[clampedPageIdx] ?? '';

  useEffect(() => {
    setPageIdx(0);
    setPortraitMissing(false);
    if (dialogue && (dialogue.kind === 'yesno' || dialogue.kind === 'choice')) {
      setChoiceSeq((s) => s + 1);
      if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.talk-choices')) {
        document.activeElement.blur();
      }
    }
  }, [dialogue]);

  const handleAdvance = () => {
    if (!dialogue || (dialogue.kind !== 'talk' && dialogue.kind !== 'message')) return;
    if (clampedPageIdx < pages.length - 1) {
      setPageIdx(clampedPageIdx + 1);
      return;
    }
    dialogue.resolve();
  };

  if (!dialogue) return null;
  const right =
    dialogue.kind === 'talk'
      ? dialogue.side === 'right'
      : speaker && (speaker.speakerId === activeMod.protagonistId || speaker.speakerId === '0');
  const words =
    dialogue.kind === 'yesno' || dialogue.kind === 'choice'
      ? tMod(dialogue.prompt)
      : activePageText;
  const choices =
    dialogue.kind === 'choice' ? dialogue.options.map((opt) => tMod(opt)) : [t('是'), t('否')];
  return (
    <div
      className={
        'ink-talk ' +
        (right ? 'right ' : '') +
        (asking ? 'asking ' : '') +
        (showPortrait ? 'with-face' : '')
      }
      data-game-scope={asking ? 'choice' : 'talk'}
      data-no-default-focus={asking || undefined}
      data-layer="65"
      onClick={asking ? undefined : handleAdvance}
    >
      {asking && (
        <div className="talk-choices" key={`${choiceSeq}:${words}`} data-scroll="">
          {choices.map((label, i) => (
            <button
              key={i}
              data-command={dialogue.kind === 'yesno' && i === 1 ? 'back' : undefined}
              data-key={
                dialogue.kind === 'yesno' ? (i === 0 ? '1 z' : '2 x') : i < 9 ? String(i + 1) : undefined
              }
              onClick={() =>
                dialogue.kind === 'yesno' ? dialogue.resolve(i === 0) : dialogue.resolve(i)
              }
            >
              <span>{i + 1}</span>
              {renderRichWuxiaText(label)}
            </button>
          ))}
        </div>
      )}
      <section className="talk-line ink-paper">
        {showPortrait && speaker?.portraitId != null && (
          <Portrait
            large
            name={tMod(speaker.speakerName || '')}
            id={speaker.portraitId}
            onMissing={() => setPortraitMissing(true)}
          />
        )}
        {speaker?.speakerName && <h3>{tMod(speaker.speakerName)}</h3>}
        <div
          ref={passage}
          className="talk-words"
          key={clampedPageIdx + '-' + words}
          data-scroll={asking ? 'detail' : undefined}
          aria-live="polite"
        >
          {renderRichWuxiaText(words)}
        </div>
        {!asking && (
          <button data-default className="talk-next">
            {pages.length > 1 && (
              <span>
                {clampedPageIdx + 1} / {pages.length}
              </span>
            )}
            <KeyHint keyName="Space" action="accept" />
            {t('继续')}
            <ChevronDown size={18} />
          </button>
        )}
      </section>
    </div>
  );
};

export const SystemModal: React.FC<{
  onClose: () => void;
  initialView?: 'menu' | 'console';
}> = ({ onClose, initialView = 'menu' }) => {
  useLocale();
  const { exitToTitle, returnToEditor, returnToEditorAfterTest, runDebugCommand, modExtensionRuntime, checkCanOpenConsole, debugLogs, clearDebugLogs } = useGameStore();
  const consoleGate = checkCanOpenConsole('menu');
  const [view, setView] = useState<'menu' | 'save' | 'load' | 'settings' | 'console'>(initialView);
  const [confirmExit, setConfirmExit] = useState(false);
  const [cmdInput, setCmdInput] = useState('');
  const [consoleEntries, setConsoleEntries] = useState<ModExtensionLogEntry[]>([]);
  const [copiedLog, setCopiedLog] = useState(false);

  const mergeConsoleEntries = (incoming: ModExtensionLogEntry[]) => {
    if (incoming.length === 0) return;
    setConsoleEntries((current) => {
      const seen = new Set(current.map((entry) => `${entry.timestamp}|${entry.level}|${entry.message}|${entry.scriptKey ?? ''}`));
      const next = [...current];
      for (const entry of incoming) {
        const key = `${entry.timestamp}|${entry.level}|${entry.message}|${entry.scriptKey ?? ''}`;
        if (!seen.has(key)) {
          seen.add(key);
          next.push(entry);
        }
      }
      return next.slice(-200);
    });
  };

  useEffect(() => {
    if (view === 'console') {
      const merged = [...(modExtensionRuntime?.getLogs() ?? []), ...debugLogs].sort(
        (a, b) => a.timestamp - b.timestamp
      );
      mergeConsoleEntries(merged);
    }
  }, [view, modExtensionRuntime, debugLogs]);

  const handleExecConsole = async () => {
    const raw = cmdInput.trim();
    if (!raw) return;
    const timestamp = Date.now();
    setConsoleEntries((current) => [
      ...current,
      { level: 'info' as const, message: `> ${raw}`, timestamp },
    ].slice(-200));
    const toastsBefore = new Set(useGameStore.getState().toasts.map((toast) => toast.id));
    const closeConsole = await runDebugCommand(raw);
    mergeConsoleEntries(modExtensionRuntime?.getLogs() ?? []);
    // Echo the command's own toasts into the log so the result stays readable.
    const replies = useGameStore.getState().toasts.filter((toast) => !toastsBefore.has(toast.id));
    setConsoleEntries((current) => [
      ...current,
      ...(replies.length
        ? replies.map((toast) => ({
            level: toast.tone === 'warn' ? ('warn' as const) : ('info' as const),
            message: toast.text,
            timestamp: Date.now(),
          }))
        : [{ level: 'info' as const, message: t('命令已提交'), timestamp: Date.now() }]),
    ].slice(-200));
    setCmdInput('');
    if (closeConsole) onClose();
  };
  const handleCopyConsoleLogs = async () => {
    const text = consoleEntries
      .map((entry) => {
        const ts = new Date(entry.timestamp).toLocaleTimeString();
        const tag = entry.scriptKey ? ` [${entry.scriptKey}]` : '';
        return `${ts}${tag} ${entry.message}`;
      })
      .join('\n');
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedLog(true);
      setTimeout(() => setCopiedLog(false), 1500);
    }
  };
  const menu = () => setView('menu');
  if (view === 'settings') return <GameSettings onBack={menu} />;
  if (view === 'load' || view === 'save')
    return <SaveSheet mode={view} onBack={menu} onLoaded={onClose} />;
  if (view === 'console')
    return (
      <div className="ink-shade" data-game-scope="console" data-layer="55">
        <div className="ink-paper ink-dialog" style={{ maxHeight: 'min(92cqh, 760px, 100%)', overflowY: 'auto' }}>
          <div className="ink-row">
            <h2>{t('控制台')}</h2>
            <button data-command="back" data-key="`" className="ink-btn" onClick={menu}>
              {t('返回')}
            </button>
          </div>
          <input
            value={cmdInput}
            placeholder={t('输入 help 查看全部指令')}
            data-default
            aria-label={t('控制台命令')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleExecConsole();
            }}
            onChange={(e) => setCmdInput(e.target.value)}
          />
          <button className="ink-primary" data-command="start" onClick={() => void handleExecConsole()}>
            {t('执行')}
          </button>
          <div className="mt-3 rounded-lg border border-stone-700/70 bg-stone-950/70 p-2.5 select-text" data-testid="debug-console-log-list">
            <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-stone-400">
              <span>{t('日志')}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={consoleEntries.length === 0}
                  data-testid="debug-console-copy-btn"
                  className="rounded border border-stone-700 px-2 py-0.5 text-[10px] text-stone-400 hover:text-stone-100 disabled:opacity-40"
                  onClick={() => void handleCopyConsoleLogs()}
                >
                  {copiedLog ? t('已复制') : t('复制')}
                </button>
                <button
                  type="button"
                  className="rounded border border-stone-700 px-2 py-0.5 text-[10px] text-stone-400 hover:text-stone-100"
                  onClick={() => {
                    setConsoleEntries([]);
                    clearDebugLogs();
                  }}
                >
                  {t('清空')}
                </button>
              </div>
            </div>
            {consoleEntries.length === 0 ? (
              <div className="py-4 text-center text-[11px] text-stone-600">{t('暂无日志')}</div>
            ) : (
              <div className="space-y-1 font-mono text-[10px] leading-relaxed" aria-live="polite">
                {consoleEntries.map((entry, index) => (
                  <div
                    key={`${entry.timestamp}-${index}`}
                    className={
                      entry.level === 'error'
                        ? 'text-rose-300'
                        : entry.level === 'warn'
                          ? 'text-amber-300'
                          : 'text-stone-300'
                    }
                  >
                    <span className="mr-1 text-stone-600">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </span>
                    {entry.scriptKey && <span className="mr-1 text-cyan-400">[{entry.scriptKey}]</span>}
                    {entry.message}
                  </div>
                ))}
              </div>
            )}
          </div>
          <p className="config-help">{t('支持指令：{list}', { list: debugConsoleHelp() })} | {t('原版剧情指令，如 AddItem(10,1)、Join(36)')}</p>
        </div>
      </div>
    );
  return (
    <div className="ink-shade" data-game-scope="system" data-layer="55">
      <nav className="ink-paper ink-dialog system-menu">
        <h2>{t('系统')}</h2>
        <button data-default onClick={() => setView('save')}>
          <Save />
          {t('保存游戏')}
        </button>
        <button onClick={() => setView('load')}>
          <BookOpen />
          {t('载入游戏')}
        </button>
        <button onClick={() => setView('settings')}>
          <Settings2 />
          {t('游戏设置')}
        </button>
        <button onClick={() => setConfirmExit(true)}>
          <LogOut />
          {t('回到主菜单')}
        </button>
        {returnToEditorAfterTest && (
          <button onClick={returnToEditor}>
            <ChevronLeft />
            {t('返回 侠启Studio')}
          </button>
        )}
        <button data-command="back start" onClick={onClose}>
          <ChevronLeft />
          {t('返回游戏')}
        </button>
        {!consoleGate.hidden && (
          <button
            className="system-console"
            data-key="`"
            disabled={!consoleGate.allow}
            title={consoleGate.reason}
            onClick={() => setView('console')}
          >
            {t('控制台')}
            <KeyHint keyName="`" />
          </button>
        )}
      </nav>
      {confirmExit && (
        <Confirm
          title={t('回到主菜单？')}
          risk
          yes={t('离开游戏')}
          confirm={() => {
            setConfirmExit(false);
            exitToTitle();
          }}
          cancel={() => setConfirmExit(false)}
        >
          {t('未保存的进度将会丢失。')}
        </Confirm>
      )}
    </div>
  );
};

export const EndingModal: React.FC = () => {
  useLocale();
  const { ending, runtime, exitToTitle, returnToEditor, returnToEditorAfterTest } = useGameStore();
  const [creditsDone, setCreditsDone] = useState(false);
  const [fastForward, setFastForward] = useState(false);

  const isScroll = Boolean(ending?.scroll);
  const baseDurationMs = Math.max(
    4000,
    Math.min(120000, ending?.scrollDurationMs ?? (isScroll ? 24000 : 5200))
  );

  useEffect(() => {
    if (!ending) {
      setCreditsDone(false);
      setFastForward(false);
      return;
    }
    const waitMs = fastForward
      ? Math.min(2400, Math.round(baseDurationMs / 3))
      : baseDurationMs;
    const timer = window.setTimeout(() => setCreditsDone(true), waitMs);
    return () => window.clearTimeout(timer);
  }, [ending, fastForward, baseDurationMs]);

  if (!ending) return null;

  const isDefeat = ending.endingKind === 'bad' || ending.title.includes('败') || ending.title.includes('死');
  const lead = getPartyLeader(runtime?.party, useGameStore.getState().activeMod.protagonistId);
  const lines = Array.isArray(ending.lines) ? ending.lines : [];
  const scrollCssDur = `${Math.max(3, Math.round((fastForward ? baseDurationMs / 3 : baseDurationMs) / 1000))}s`;

  const renderBody = () => (
    <>
      <span className="ink-seal">{ending.seal ? tMod(ending.seal) : t('终章')}</span>
      <h2>{tMod(ending.title)}</h2>
      {ending.summary && <p>{tMod(ending.summary)}</p>}
      {lines.map((line, i) =>
        line.trim() === '' ? (
          <div key={i} className="ending-spacer" aria-hidden="true" />
        ) : (
          <p key={i} className="ending-credit-line">
            {renderRichWuxiaText(tMod(line))}
          </p>
        )
      )}
      {!ending.hideDefaultStats && lead && (
        <p>
          {tMod(lead.name)} · {lead.level} {t('级 声望')} {lead.shengwang}　{t('道德')} {lead.pinde}　{t('同行')}{' '}
          {runtime?.party.length ?? 1} {t('人')}
        </p>
      )}
      {!ending.hideDefaultFooter && (
        <small>{ending.footer ? tMod(ending.footer) : t('飞雪连天射白鹿 笑书神侠倚碧鸳')}</small>
      )}
      {ending.hideDefaultFooter && ending.footer && <small>{tMod(ending.footer)}</small>}
    </>
  );

  return (
    <section
      className={'ink-end ' + (isDefeat ? 'ink-defeat' : '') + (isScroll ? ' ink-end-scroll' : '')}
      data-game-scope="ending"
      data-layer="68"
      onClick={() => {
        if (!creditsDone) setFastForward(true);
      }}
    >
      {isScroll ? (
        <div className="ending-scroll-stage" data-scroll="">
          <div
            className={'ending-prose ending-scroll-track' + (creditsDone ? ' is-done' : '')}
            style={{ ['--ending-scroll-dur' as string]: scrollCssDur }}
          >
            {renderBody()}
          </div>
        </div>
      ) : (
        <div className="ending-prose" data-scroll="">
          {renderBody()}
        </div>
      )}
      {!creditsDone && !fastForward ? (
        <div className="ink-actions">
          <button
            className="ink-btn"
            data-default
            onClick={(e) => {
              e.stopPropagation();
              setFastForward(true);
            }}
          >
            {t('加速显示')}
            <KeyHint keyName="Space" action="accept" />
          </button>
        </div>
      ) : (
        <div className="ink-actions">
          {!ending.returnToTitleOnly && (
            <button
              className="ink-primary"
              data-default
              onClick={(e) => {
                e.stopPropagation();
                ending.resolve();
              }}
            >
              {t('继续江湖')}
            </button>
          )}
          <button
            className={ending.returnToTitleOnly ? 'ink-primary' : 'ink-btn'}
            data-default={ending.returnToTitleOnly ? true : undefined}
            onClick={(e) => {
              e.stopPropagation();
              ending.resolve();
              exitToTitle();
            }}
          >
            {t('回到主菜单')}
          </button>
          {returnToEditorAfterTest && (
            <button
              className="ink-btn"
              onClick={(e) => {
                e.stopPropagation();
                ending.resolve();
                returnToEditor();
              }}
            >
              {t('返回 侠启Studio')}
            </button>
          )}
        </div>
      )}
    </section>
  );
};

export const GameOverModal: React.FC = () => {
  useLocale();
  const { gameOver, exitToTitle, returnToEditor, returnToEditorAfterTest } = useGameStore();
  const [loads, setLoads] = useState(false);
  if (!gameOver) return null;
  if (loads)
    return <SaveSheet mode="load" onBack={() => setLoads(false)} onLoaded={() => setLoads(false)} />;
  return (
    <section className="ink-end ink-defeat" data-game-scope="over" data-layer="70">
      <div className="ending-prose">
        <span className="ink-seal">{t('败北')}</span>
        <h2>{t('侠客陨落')}</h2>
        <p>{t('胜败乃兵家常事，请大侠重新来过！')}</p>
      </div>
      <div className="ink-actions">
        <button data-default className="ink-primary" onClick={() => setLoads(true)}>
          {t('读取存档')}
        </button>
        <button className="ink-btn" onClick={exitToTitle}>
          {t('返回标题')}
        </button>
        {returnToEditorAfterTest && (
          <button className="ink-btn" onClick={returnToEditor}>
            {t('返回 侠启Studio')}
          </button>
        )}
      </div>
    </section>
  );
};

export const BattleSelectRoleModal: React.FC = () => {
  useLocale();
  const { pendingBattleSelect, runtime, resolveBattlePartySelect, invokeCustomLuaApi } = useGameStore();
  const protagonistId = useGameStore((s) => s.activeMod.protagonistId);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const config = pendingBattleSelect?.config;
  const lockedReasons = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of toLuaArray<{ characterId: string; reason?: string }>(config?.locked)) {
      if (l && l.characterId !== undefined) map.set(String(l.characterId), l.reason ? String(l.reason) : '');
    }
    return map;
  }, [config]);

  /** Required members first, then `wanted` (party order kept for the fill-up), capped at maxSize. */
  const buildSelection = (wanted: string[] | null): string[] => {
    if (!pendingBattleSelect || !runtime) return [];
    const next = [...pendingBattleSelect.requiredIds];
    const pool = wanted ?? runtime.party.map((m) => m.characterId);
    for (const cid of pool) {
      if (next.length >= pendingBattleSelect.maxSize) break;
      if (next.includes(cid) || lockedReasons.has(cid)) continue;
      if (!runtime.party.some((m) => m.characterId === cid)) continue;
      next.push(cid);
    }
    return next;
  };

  useEffect(() => {
    if (!pendingBattleSelect || !runtime) {
      setSelectedIds([]);
      return;
    }
    const pre = pendingBattleSelect.config?.preselect;
    setSelectedIds(buildSelection(pre !== undefined ? toLuaArray<string>(pre).map(String) : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingBattleSelect, runtime, lockedReasons]);

  const minSelectedForCmd = pendingBattleSelect
    ? Math.max(1, Math.min(pendingBattleSelect.maxSize, Math.floor(Number(config?.minSelected) || 1)))
    : 1;
  useCommands('deploy', (cmd, source, key) => {
    if (!pendingBattleSelect || !runtime) return false;
    if (cmd === 'accept' && source === 'keyboard') {
      if (key === ' ') {
        const ae = document.activeElement;
        if (
          document.documentElement.dataset.nav === 'keys' &&
          ae instanceof HTMLElement &&
          ae.closest('.deploy-cards')
        ) {
          return false;
        }
        return true;
      }
      if (key === 'enter') {
        if (selectedIds.length >= minSelectedForCmd) {
          resolveBattlePartySelect(selectedIds);
        }
        return true;
      }
    }
    return false;
  });

  if (!pendingBattleSelect || !runtime) return null;
  const reqSet = new Set(pendingBattleSelect.requiredIds);
  const cancelApi = config?.cancelApi ? String(config.cancelApi) : '';
  const canSelectAll = pendingBattleSelect.maxSize > 1 && !config?.hideSelectAll;
  const canSelectNone =
    pendingBattleSelect.maxSize > 1 || pendingBattleSelect.requiredIds.length === 0;
  const minSelected = minSelectedForCmd;
  const showOrder = config?.keepSelectionOrder !== false || Boolean(config?.reorderParty);

  const toggle = (cid: string) => {
    if (reqSet.has(cid) || lockedReasons.has(cid)) return;
    setSelectedIds((prev) => {
      if (prev.includes(cid)) return prev.filter((id) => id !== cid);
      if (prev.length >= pendingBattleSelect.maxSize) return prev;
      return [...prev, cid];
    });
  };

  const handleSelectAll = () => {
    setSelectedIds(buildSelection(null));
  };
  const handleSelectNone = () => {
    setSelectedIds(buildSelection([]));
  };
  // `config.preselect` is the MOD's remembered lineup (e.g. the last fight's); offer it back.
  const lastLineup = config?.preselect !== undefined ? toLuaArray<string>(config.preselect).map(String) : null;
  const handleSelectLast = () => {
    if (lastLineup) setSelectedIds(buildSelection(lastLineup));
  };
  // Cards: protagonist first, then the remembered lineup, then everyone else in party order.
  const rank = (cid: string) =>
    cid === protagonistId ? -1 : lastLineup && lastLineup.includes(cid) ? lastLineup.indexOf(cid) : 1e6;
  const cards = runtime.party
    .map((member, i) => ({ member, i }))
    .sort((a, b) => rank(a.member.characterId) - rank(b.member.characterId) || a.i - b.i)
    .map(({ member }) => member);

  const handleCancel = async () => {
    if (!cancelApi) {
      resolveBattlePartySelect(null);
      return;
    }
    const res = await invokeCustomLuaApi(cancelApi, [pendingBattleSelect.battleDef.id, [...selectedIds]]);
    if (res !== undefined && res !== null) setSelectedIds(buildSelection(toLuaArray<string>(res).map(String)));
  };

  return (
    <section data-game-scope="deploy" data-layer="60" className="ink-sheet ink-paper ink-deploy">
      <header className="ink-head">
        <span className="ink-seal">{t('出阵')}</span>
        <h2>{config?.title ? tMod(config.title) : t('选择出战人员')}</h2>
        <div className="ink-tools">
          {t('已选')} {selectedIds.length} / {pendingBattleSelect.maxSize} {t('人')}
        </div>
      </header>
      <h3>{tMod(pendingBattleSelect.battleDef.name)}</h3>
      <div className="deploy-cards ink-scroll" data-scroll="">
        {cards.map((member) => {
          const req = reqSet.has(member.characterId);
          const locked = !req && lockedReasons.has(member.characterId);
          const reason = lockedReasons.get(member.characterId);
          const checked = selectedIds.includes(member.characterId);
          const order = showOrder && checked ? selectedIds.indexOf(member.characterId) + 1 : 0;
          return (
            <button
              key={member.characterId}
              aria-pressed={checked}
              disabled={req || locked}
              title={locked && reason ? tMod(reason) : undefined}
              onClick={() => toggle(member.characterId)}
            >
              <em>
                {req || locked ? <LockKeyhole size={14} /> : checked ? <Check size={16} /> : null}
                {req
                  ? t('必选')
                  : locked
                    ? reason
                      ? tMod(reason)
                      : t('不可出战')
                    : checked
                      ? t('已出战')
                      : t('待命')}
                {order > 0 && <b className="deploy-order"> {order}</b>}
              </em>
              <Portrait large name={tMod(member.name)} id={member.portraitId} />
              <div className="ink-row">
                <b>{tMod(member.name)}</b>
                <small>{member.level} {t('级')}</small>
              </div>
              <Vitals role={member} />
            </button>
          );
        })}
      </div>
      <footer className="ink-actions">
        {canSelectAll && (
          <button className="ink-btn" data-command="alt" onClick={handleSelectAll}>
            {t('全选')}
            <KeyHint keyName="" action="alt" />
          </button>
        )}
        {canSelectNone && (
          <button className="ink-btn" data-command="back" onClick={handleSelectNone}>
            {t('全部取消')}
            <KeyHint keyName="Esc" action="back" />
          </button>
        )}
        {lastLineup && lastLineup.length > 0 && (
          <button className="ink-btn" onClick={handleSelectLast}>
            {t('上次选择')}
          </button>
        )}
        {Boolean(cancelApi) && (
          <button className="ink-btn" onClick={() => void handleCancel()}>
            {config?.cancelLabel ? tMod(config.cancelLabel) : t('取消')}
          </button>
        )}
        <button
          className="ink-primary"
          data-default
          data-command="start"
          disabled={selectedIds.length < minSelected}
          title={selectedIds.length < minSelected ? t('至少选择 {count} 人出战', { count: minSelected }) : undefined}
          onClick={() => resolveBattlePartySelect(selectedIds)}
        >
          {t('确认出战')}
          <KeyHint keyName="Enter" action="accept" />
        </button>
      </footer>
    </section>
  );
};

export const OwnerTransferConfirmModal: React.FC = () => {
  useLocale();
  const {
    pendingOwnerTransfer: pending,
    runtime,
    activeMod,
    confirmOwnerTransfer,
    cancelOwnerTransfer,
  } = useGameStore();
  if (!pending || !runtime) return null;
  const item = activeMod.items.find((i) => i.id === pending.itemId);
  const next = runtime.party[pending.roleIndex];
  return (
    <Confirm
      title={t('转交物品？')}
      confirm={confirmOwnerTransfer}
      cancel={cancelOwnerTransfer}
      yes={t('确认转交')}
    >
      {tMod(item?.name) || t('该物品')}{t('由')}{tMod(pending.currentOwnerName)}{t('持有，卸下后将交给')}{tMod(next?.name) || t('该角色')}。
    </Confirm>
  );
};
export const CastrationConfirmModal: React.FC = () => {
  useLocale();
  const { pendingCastration, activeMod, confirmCastrateAndUse, cancelCastration } = useGameStore();
  if (!pendingCastration) return null;
  const item = activeMod.items.find((i) => i.id === pendingCastration.itemId);
  return (
    <Confirm
      title={t('挥刀自宫？')}
      confirm={confirmCastrateAndUse}
      cancel={cancelCastration}
      yes={t('挥刀自宫')}
      risk
    >
      {t('欲练【')}{item?.name ? tMod(item.name) : t('此神功')}{t('】，必先自宫。此决定无法挽回。')}
    </Confirm>
  );
};
