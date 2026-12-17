import React, { useEffect, useRef, useState } from 'react';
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
import { useGameStore } from '../../store/gameStore';
import { renderRichWuxiaText, Confirm, Portrait, Vitals } from './Ink';
import { KeyHint } from './controls/Controls';
import { GameSettings } from './GameSettings';
import { SaveSheet } from './SaveSheet';
import './overlays.css';

export { TeamModal, BagModal, ShopModal, SelectRolePickerModal } from './Inventory';
export type { BagEquipSelectProps, BagBattleItemSelectProps } from './Inventory';

const TALK_PAGE_CHARS = 156;

function paginateDialogueText(raw: string, maxChars = TALK_PAGE_CHARS): string[] {
  if (!raw || raw.length <= maxChars) return [raw];
  const pages: string[] = [];
  let cursor = 0;
  while (cursor < raw.length) {
    let end = Math.min(raw.length, cursor + maxChars);
    if (end < raw.length) {
      // Avoid splitting inside <color=...>...</color> tag or mid-sentence
      const lastOpenTag = raw.lastIndexOf('<color=', end);
      const lastCloseTag = raw.lastIndexOf('</color>', end);
      if (lastOpenTag > lastCloseTag) {
        const tagEnd = raw.indexOf('</color>', lastOpenTag);
        if (tagEnd >= 0 && tagEnd + 8 - cursor <= maxChars + 40) {
          end = tagEnd + 8;
        } else if (lastOpenTag > cursor + 20) {
          end = lastOpenTag;
        }
      } else {
        const punct = Math.max(
          raw.lastIndexOf('。', end),
          raw.lastIndexOf('！', end),
          raw.lastIndexOf('？', end),
          raw.lastIndexOf('\n', end)
        );
        if (punct > cursor + maxChars * 0.45) {
          end = punct + 1;
        }
      }
    }
    pages.push(raw.slice(cursor, end));
    cursor = end;
  }
  return pages.length > 0 ? pages : [raw];
}

export const DialogueModal: React.FC = () => {
  const { dialogue, activeMod } = useGameStore();

  const [pageIdx, setPageIdx] = useState(0);
  const passage = useRef<HTMLDivElement>(null);

  const pages =
    dialogue && (dialogue.kind === 'talk' || dialogue.kind === 'message')
      ? paginateDialogueText(dialogue.text)
      : [''];
  const activePageText = pages[Math.min(pageIdx, pages.length - 1)] ?? '';

  useEffect(() => {
    setPageIdx(0);
  }, [dialogue]);

  const handleAdvance = () => {
    if (!dialogue || (dialogue.kind !== 'talk' && dialogue.kind !== 'message')) return;
    const pane = passage.current;
    if (pane && pane.scrollHeight > pane.clientHeight + pane.scrollTop + 1) {
      // A short landscape screen can fit fewer lines than a script page.
      const line = parseFloat(getComputedStyle(pane).lineHeight);
      pane.scrollTop += Math.max(line, Math.floor(pane.clientHeight / line) * line);
      return;
    }
    if (pageIdx < pages.length - 1) {
      setPageIdx((p) => p + 1);
      return;
    }
    dialogue.resolve();
  };

  if (!dialogue) return null;
  const asking = dialogue.kind === 'yesno' || dialogue.kind === 'choice';
  const speaker = dialogue.kind === 'message' ? null : dialogue;
  const right =
    dialogue.kind === 'talk'
      ? dialogue.side === 'right'
      : speaker && (speaker.speakerId === activeMod.protagonistId || speaker.speakerId === '0');
  const words = asking ? dialogue.prompt : activePageText;
  const choices = dialogue.kind === 'choice' ? dialogue.options : ['是', '否'];
  return (
    <div
      className={
        'ink-talk ' +
        (right ? 'right ' : '') +
        (asking ? 'asking ' : '') +
        (speaker?.portraitId != null ? 'with-face' : '')
      }
      data-game-scope={asking ? 'choice' : 'talk'}
      data-layer="65"
      onClick={asking ? undefined : handleAdvance}
    >
      {asking && (
        <div className="talk-choices" key={words} data-scroll="">
          {choices.map((label, i) => (
            <button
              key={i}
              data-default={i === 0 || undefined}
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
        {speaker?.portraitId != null && (
          <Portrait large name={speaker.speakerName || ''} id={speaker.portraitId} />
        )}
        {speaker?.speakerName && <h3>{speaker.speakerName}</h3>}
        <div
          ref={passage}
          className="talk-words"
          key={pageIdx + '-' + words}
          data-scroll="detail"
          aria-live="polite"
        >
          {renderRichWuxiaText(words)}
        </div>
        {!asking && (
          <button data-default className="talk-next">
            {pages.length > 1 && (
              <span>
                {pageIdx + 1} / {pages.length}
              </span>
            )}
            <KeyHint keyName="Space" action="accept" />
            继续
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
  const { exitToTitle, runDebugCommand } = useGameStore();
  const [view, setView] = useState<'menu' | 'save' | 'load' | 'settings' | 'console'>(initialView);
  const [confirmExit, setConfirmExit] = useState(false);
  const [cmdInput, setCmdInput] = useState('');
  const handleExecConsole = async () => {
    if (await runDebugCommand(cmdInput)) onClose();
  };
  const menu = () => setView('menu');
  if (view === 'settings') return <GameSettings onBack={menu} />;
  if (view === 'load' || view === 'save')
    return <SaveSheet mode={view} onBack={menu} onLoaded={onClose} />;
  if (view === 'console')
    return (
      <div className="ink-shade" data-game-scope="console" data-layer="55">
        <div className="ink-paper ink-dialog">
          <div className="ink-row">
            <h2>控制台</h2>
            <button data-command="back" data-key="`" className="ink-btn" onClick={menu}>
              返回
            </button>
          </div>
          <input
            value={cmdInput}
            placeholder="tp 28 或 event lua:91"
            data-default
            aria-label="控制台命令"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleExecConsole();
            }}
            onChange={(e) => setCmdInput(e.target.value)}
          />
          <button className="ink-primary" data-command="start" onClick={() => void handleExecConsole()}>
            执行
          </button>
        </div>
      </div>
    );
  return (
    <div className="ink-shade" data-game-scope="system" data-layer="55">
      <nav className="ink-paper ink-dialog system-menu">
        <h2>
          <span className="ink-seal">江湖</span>系统
        </h2>
        <button data-default onClick={() => setView('save')}>
          <Save />
          保存游戏
        </button>
        <button onClick={() => setView('load')}>
          <BookOpen />
          载入游戏
        </button>
        <button onClick={() => setView('settings')}>
          <Settings2 />
          游戏设置
        </button>
        <button onClick={() => setConfirmExit(true)}>
          <LogOut />
          回到主菜单
        </button>
        <button data-command="back start" onClick={onClose}>
          <ChevronLeft />
          返回游戏
        </button>
        <button className="system-console" data-key="`" onClick={() => setView('console')}>
          控制台
          <KeyHint keyName="`" />
        </button>
      </nav>
      {confirmExit && (
        <Confirm
          title="回到主菜单？"
          risk
          yes="离开游戏"
          confirm={() => {
            setConfirmExit(false);
            exitToTitle();
          }}
          cancel={() => setConfirmExit(false)}
        >
          未保存的进度将会丢失。
        </Confirm>
      )}
    </div>
  );
};

export const EndingModal: React.FC = () => {
  const { ending, runtime, exitToTitle } = useGameStore();
  const [creditsDone, setCreditsDone] = useState(false);
  const [fastForward, setFastForward] = useState(false);

  useEffect(() => {
    if (!ending) {
      setCreditsDone(false);
      setFastForward(false);
      return;
    }
    const timer = window.setTimeout(() => setCreditsDone(true), fastForward ? 1800 : 5200);
    return () => window.clearTimeout(timer);
  }, [ending, fastForward]);

  if (!ending) return null;

  const isDefeat = ending.title.includes('败') || ending.title.includes('死');
  const lead = runtime?.party[0];

  return (
    <section
      className={'ink-end ' + (isDefeat ? 'ink-defeat' : '')}
      data-game-scope="ending"
      data-layer="68"
      onClick={() => {
        if (!creditsDone) setFastForward(true);
      }}
    >
      <div className="ending-prose" data-scroll="">
        <span className="ink-seal">终章</span>
        <h2>{ending.title}</h2>
        <p>{ending.summary}</p>
        {lead && (
          <p>
            {lead.name} · {lead.level} 级　声望 {lead.shengwang}　道德 {lead.pinde}　同行{' '}
            {runtime?.party.length ?? 1} 人
          </p>
        )}
        <small>飞雪连天射白鹿　笑书神侠倚碧鸳</small>
      </div>
      {!creditsDone && !fastForward ? (
        <button className="ink-btn" data-default>
          加速显示
          <KeyHint keyName="Space" action="accept" />
        </button>
      ) : (
        <div className="ink-actions">
          <button className="ink-primary" data-default onClick={() => ending.resolve()}>
            继续江湖
          </button>
          <button
            className="ink-btn"
            onClick={() => {
              ending.resolve();
              exitToTitle();
            }}
          >
            回到主菜单
          </button>
        </div>
      )}
    </section>
  );
};

export const GameOverModal: React.FC = () => {
  const { gameOver, exitToTitle } = useGameStore();
  const [loads, setLoads] = useState(false);
  if (!gameOver) return null;
  if (loads)
    return <SaveSheet mode="load" onBack={() => setLoads(false)} onLoaded={() => setLoads(false)} />;
  return (
    <section className="ink-end ink-defeat" data-game-scope="over" data-layer="70">
      <div className="ending-prose">
        <span className="ink-seal">败北</span>
        <h2>侠客陨落</h2>
        <p>胜败乃兵家常事，请大侠重新来过！</p>
      </div>
      <div className="ink-actions">
        <button data-default className="ink-primary" onClick={() => setLoads(true)}>
          读取存档
        </button>
        <button className="ink-btn" onClick={exitToTitle}>
          返回标题
        </button>
      </div>
    </section>
  );
};

export const BattleSelectRoleModal: React.FC = () => {
  const { pendingBattleSelect, runtime, resolveBattlePartySelect } = useGameStore();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!pendingBattleSelect || !runtime) {
      setSelectedIds([]);
      return;
    }
    const init = [...pendingBattleSelect.requiredIds];
    for (const member of runtime.party) {
      if (init.length >= pendingBattleSelect.maxSize) break;
      if (!init.includes(member.characterId)) {
        init.push(member.characterId);
      }
    }
    setSelectedIds(init);
  }, [pendingBattleSelect, runtime]);
  if (!pendingBattleSelect || !runtime) return null;
  const reqSet = new Set(pendingBattleSelect.requiredIds);
  const canCancel = pendingBattleSelect.battleDef.canRetreat !== false;
  const canSelectAll = pendingBattleSelect.maxSize > 1;

  const toggle = (cid: string) => {
    if (reqSet.has(cid)) return;
    setSelectedIds((prev) => {
      if (prev.includes(cid)) return prev.filter((id) => id !== cid);
      if (prev.length >= pendingBattleSelect.maxSize) return prev;
      return [...prev, cid];
    });
  };

  const handleSelectAll = () => {
    const next = [...pendingBattleSelect.requiredIds];
    for (const member of runtime.party) {
      if (next.length >= pendingBattleSelect.maxSize) break;
      if (!next.includes(member.characterId)) {
        next.push(member.characterId);
      }
    }
    setSelectedIds(next);
  };

  return (
    <section data-game-scope="deploy" data-layer="60" className="ink-sheet ink-paper ink-deploy">
      <header className="ink-head">
        <span className="ink-seal">出阵</span>
        <h2>选择出战人员</h2>
        <div className="ink-tools">
          已选 {selectedIds.length} / {pendingBattleSelect.maxSize} 人
        </div>
      </header>
      <h3>{pendingBattleSelect.battleDef.name}</h3>
      <div className="deploy-cards ink-scroll" data-scroll="">
        {runtime.party.map((member) => {
          const req = reqSet.has(member.characterId);
          const checked = selectedIds.includes(member.characterId);
          return (
            <button
              key={member.characterId}
              aria-pressed={checked}
              disabled={req}
              onClick={() => toggle(member.characterId)}
            >
              <em>
                {req ? <LockKeyhole size={14} /> : checked ? <Check size={16} /> : null}
                {req ? '必选' : checked ? '已出战' : '待命'}
              </em>
              <Portrait large name={member.name} id={member.portraitId} />
              <div className="ink-row">
                <b>{member.name}</b>
                <small>{member.level} 级</small>
              </div>
              <Vitals role={member} />
            </button>
          );
        })}
      </div>
      <footer className="ink-actions">
        {canSelectAll && (
          <button className="ink-btn" data-command="alt" onClick={handleSelectAll}>
            全选
            <KeyHint keyName="" action="alt" />
          </button>
        )}
        {canCancel && (
          <button className="ink-btn" data-command="back" onClick={() => resolveBattlePartySelect(null)}>
            取消
            <KeyHint keyName="Esc" action="back" />
          </button>
        )}
        <button
          className="ink-primary"
          data-default
          data-command="start"
          disabled={!selectedIds.length}
          onClick={() => resolveBattlePartySelect(selectedIds)}
        >
          确认出战
          <KeyHint keyName="Enter" action="accept" />
        </button>
      </footer>
    </section>
  );
};

export const OwnerTransferConfirmModal: React.FC = () => {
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
      title="转交物品？"
      confirm={confirmOwnerTransfer}
      cancel={cancelOwnerTransfer}
      yes="确认转交"
    >
      {item?.name || '该物品'}由{pending.currentOwnerName}持有，卸下后将交给{next?.name || '该角色'}。
    </Confirm>
  );
};
export const CastrationConfirmModal: React.FC = () => {
  const { pendingCastration, activeMod, confirmCastrateAndUse, cancelCastration } = useGameStore();
  if (!pendingCastration) return null;
  const item = activeMod.items.find((i) => i.id === pendingCastration.itemId);
  return (
    <Confirm
      title="挥刀自宫？"
      confirm={confirmCastrateAndUse}
      cancel={cancelCastration}
      yes="挥刀自宫"
      risk
    >
      欲练【{item?.name ?? '此神功'}】，必先自宫。此决定无法挽回。
    </Confirm>
  );
};
