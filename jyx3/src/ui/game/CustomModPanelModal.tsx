import React from 'react';
import { Sparkles, X } from 'lucide-react';
import {
  toLuaArray,
  type CustomPanelAction,
  type CustomPanelCardItem,
  type CustomPanelListItem,
  type CustomPanelSpec,
  type CustomPanelTab,
  type CustomPanelWidget,
} from '../../core/extensions/coreHookTypes';
import { useGameStore } from '../../store/gameStore';

function renderRichText(raw: string): React.ReactNode {
  const parts = String(raw ?? '').split(/(<color=[^>]+>.*?<\/color>)/gi);
  return parts.map((part, idx) => {
    const m = /^<color=([^>]+)>(.*?)<\/color>$/i.exec(part);
    if (m) {
      return (
        <span key={idx} style={{ color: m[1] }} className="font-semibold">
          {m[2]}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const SIZE_CLASSES: Record<NonNullable<CustomPanelSpec['size']>, string> = {
  sm: 'max-w-lg',
  md: 'max-w-2xl',
  lg: 'max-w-4xl',
  xl: 'max-w-5xl',
};

const BANNER_TONES: Record<string, string> = {
  gold: 'border-[#ac8955]/60 bg-[#cfa853]/10 text-[#ffe8bc]',
  crimson: 'border-[#ba5147]/60 bg-[#ba5147]/15 text-[#ffcdc7]',
  jade: 'border-[#879ab9]/60 bg-[#879ab9]/10 text-[#dfebff]',
  violet: 'border-[#ae91c3]/60 bg-[#ae91c3]/10 text-[#e9ddfb]',
};

const ACTION_TONES: Record<string, string> = {
  gold:'border-[#d4af71]/60 bg-[#ac7132]/15 text-[#f1d6a7] hover:bg-[#ac7132]/30',
  primary:'border-stone-100/70 bg-[#fcf8e9] text-stone-900 hover:bg-white',
  danger:'border-rose-400/70 bg-rose-600/25 text-rose-200 hover:bg-rose-600/40',
  secondary:'border-stone-500/80 bg-stone-800 text-stone-200 hover:bg-stone-700',
};

/**
 * Sandboxed declarative UI panel rendered on demand when a MOD calls `jyx3.ui.openPanel(panelId, params)`
 * and provides a `ui.renderCustomPanel` hook. Zero raw HTML/JS execution — 100% styled in JYX3 Wuxia theme.
 */
export const CustomModPanelModal: React.FC = () => {
  const {
    activeCustomPanel,
    modExtensionRuntime,
    runtime,
    battle,
    closeCustomPanel,
    setCustomPanelTab,
    refreshCustomPanel,
    invokeCustomLuaApi,
  } = useGameStore();

  if(!activeCustomPanel)return null;
  const spec = modExtensionRuntime?.hasHook('ui.renderCustomPanel') && modExtensionRuntime.invokeHookSync(
    'ui.renderCustomPanel',
    {
      panelId: activeCustomPanel.panelId,
      activeTabId: activeCustomPanel.activeTabId,
      params: activeCustomPanel.params ?? {},
      runtime: runtime ?? undefined,
      battle: battle ?? undefined,
    },
    () => undefined
  ) as CustomPanelSpec | undefined;

  if (!spec || typeof spec !== 'object' || !spec.title) {
    return <div className="ink-shade" role="alertdialog" data-layer="75" data-game-scope="custom-error">
      <section className="ink-dialog ink-paper">
        <h2>面板暂不可用</h2>
        <p>无法显示此作品的面板「{activeCustomPanel.panelId}」。</p>
        <button className="ink-primary" data-default data-command="back" onClick={()=>closeCustomPanel(activeCustomPanel.panelId)}>返回</button>
      </section>
    </div>;
  }

  const tabs = spec.tabs ? toLuaArray<CustomPanelTab>(spec.tabs) : [];
  const resolvedTabId =
    activeCustomPanel.activeTabId && tabs.some((t) => t.id === activeCustomPanel.activeTabId)
      ? activeCustomPanel.activeTabId
      : spec.activeTabId && tabs.some((t) => t.id === spec.activeTabId)
        ? spec.activeTabId
        : tabs[0]?.id;
  const activeTab = tabs.find((t) => t.id === resolvedTabId);
  const widgets = activeTab
    ? toLuaArray<CustomPanelWidget>(activeTab.widgets)
    : toLuaArray<CustomPanelWidget>(spec.widgets);
  const headerBadges = spec.headerBadges
    ? toLuaArray<{ label: string; value: string; color?: string }>(spec.headerBadges)
    : [];
  const footerActions = spec.footerActions
    ? toLuaArray<CustomPanelAction>(spec.footerActions)
    : [];
  const closable = spec.closable !== false;
  const sizeClass = SIZE_CLASSES[spec.size ?? 'lg'] ?? SIZE_CLASSES.lg;

  const triggerAction = async (act: CustomPanelAction) => {
    if (act.disabled || !act.actionApi) return;
    const args = act.actionArgs ? toLuaArray<unknown>(act.actionArgs) : [];
    await invokeCustomLuaApi(act.actionApi, args);
    if (act.closeAfter) {
      closeCustomPanel(activeCustomPanel.panelId);
    } else {
      refreshCustomPanel();
    }
  };

  const renderActionBtn = (act: CustomPanelAction, compact = false) => {
    const toneCls = ACTION_TONES[act.tone ?? 'gold'] ?? ACTION_TONES.gold;
    return (
      <button
        key={act.id}
        type="button"
        disabled={act.disabled}
        data-testid={`custom-panel-action-${act.id}`}
        onClick={() => void triggerAction(act)}
        className={`jyx2-font rounded border transition ${
          compact ? 'px-3 py-1 text-sm' : 'px-4 py-1.5 text-base tracking-wider'
        } ${toneCls} ${act.disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'}`}
      >
        {act.label}
      </button>
    );
  };

  const renderWidget = (w: CustomPanelWidget, idx: number) => {
    if (!w || typeof w !== 'object') return null;

    if (w.kind === 'banner') {
      const toneCls = BANNER_TONES[w.tone ?? 'gold'] ?? BANNER_TONES.gold;
      return (
        <div
          key={`w_banner_${idx}`}
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 ${toneCls}`}
        >
          <div className="space-y-0.5">
            <div className="jyx2-font flex items-center gap-2 text-lg font-bold tracking-wider">
              <Sparkles className="h-4 w-4 shrink-0 text-[#FFDB00]" />
              <span>{renderRichText(w.title)}</span>
            </div>
            {w.subtitle && (
              <div className="text-xs leading-relaxed text-stone-200/90">
                {renderRichText(w.subtitle)}
              </div>
            )}
          </div>
          {w.badge && (
            <span className="jyx2-font rounded border border-amber-400/50 bg-black/50 px-2.5 py-0.5 text-xs text-[#FFDB00]">
              {w.badge}
            </span>
          )}
        </div>
      );
    }

    if (w.kind === 'stats') {
      const items = toLuaArray<{ label: string; value: string; sub?: string; color?: string }>(
        w.items
      );
      const colCls =
        w.columns === 2
          ? 'grid-cols-2'
          : w.columns === 4
            ? 'grid-cols-2 sm:grid-cols-4'
            : 'grid-cols-2 sm:grid-cols-3';
      return (
        <div key={`w_stats_${idx}`} className={`grid gap-2.5 ${colCls}`}>
          {items.map((st, i) => (
            <div
              key={`${st.label}_${i}`}
              className="rounded-lg border border-white/15 bg-black/50 px-3.5 py-2.5"
            >
              <div className="text-xs text-stone-400">{st.label}</div>
              <div
                className="jyx2-font mt-0.5 text-xl font-bold tracking-wide"
                style={{ color: st.color || '#ecd1a5' }}
              >
                {st.value}
              </div>
              {st.sub && <div className="mt-0.5 text-[11px] text-stone-400">{st.sub}</div>}
            </div>
          ))}
        </div>
      );
    }

    if (w.kind === 'progress') {
      const max = Math.max(1, Number(w.max) || 1);
      const val = Math.max(0, Number(w.value) || 0);
      const pct = Math.min(100, Math.round((val / max) * 100));
      return (
        <div
          key={`w_prog_${idx}`}
          className="rounded-lg border border-white/15 bg-black/45 px-3.5 py-2.5"
        >
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="jyx2-font text-sm text-stone-200">{w.label}</span>
            <span className="text-stone-300">
              {w.hint || `${val} / ${max} (${pct}%)`}
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-stone-800">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${pct}%`, backgroundColor: w.color || '#F59E0B' }}
            />
          </div>
        </div>
      );
    }

    if (w.kind === 'text') {
      const lines = toLuaArray<string>(w.lines);
      return (
        <div
          key={`w_text_${idx}`}
          className="space-y-1.5 rounded-lg border border-white/10 bg-black/40 px-4 py-3 text-sm leading-relaxed text-stone-200"
        >
          {lines.map((ln, i) => (
            <div key={i}>{renderRichText(ln)}</div>
          ))}
        </div>
      );
    }

    if (w.kind === 'cards') {
      const cards = toLuaArray<CustomPanelCardItem>(w.items);
      const colCls =
        w.columns === 1
          ? 'grid-cols-1'
          : w.columns === 3
            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
            : 'grid-cols-1 sm:grid-cols-2';
      return (
        <div key={`w_cards_${idx}`} className={`grid gap-3 ${colCls}`}>
          {cards.map((card) => {
            const tags = card.tags ? toLuaArray<string>(card.tags) : [];
            return (
              <div
                key={card.id}
                data-testid={`custom-panel-card-${card.id}`}
                className={`flex flex-col justify-between gap-2.5 rounded-lg border p-3.5 transition ${
                  card.active
                    ? 'border-amber-400/80 bg-amber-950/35 shadow-[0_0_16px_rgba(251,191,36,0.16)]'
                    : card.locked
                      ? 'border-white/10 bg-black/50 opacity-85'
                      : 'border-white/15 bg-stone-950/75 hover:border-amber-400/40'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="jyx2-font text-lg font-bold text-white">{card.title}</div>
                      {card.subtitle && (
                        <div className="text-xs text-amber-300/90">{card.subtitle}</div>
                      )}
                    </div>
                    {card.badge && (
                      <span
                        className="shrink-0 rounded border border-white/15 bg-black/60 px-2 py-0.5 text-[11px] font-medium"
                        style={{ color: card.badgeColor || (card.active ? '#f4e6be' : '#eec789') }}
                      >
                        {card.badge}
                      </span>
                    )}
                  </div>
                  {card.description && (
                    <p className="text-xs leading-relaxed text-stone-300">
                      {renderRichText(card.description)}
                    </p>
                  )}
                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {tags.map((t, ti) => (
                        <span
                          key={`${card.id}_tag_${ti}`}
                          className="rounded bg-stone-800/90 px-1.5 py-0.5 text-[10px] text-sky-200"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {(card.meta || card.action) && (
                  <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2">
                    <span className="text-xs text-stone-400">
                      {card.meta ? renderRichText(card.meta) : ''}
                    </span>
                    {card.action && renderActionBtn(card.action, true)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    if (w.kind === 'list') {
      const items = toLuaArray<CustomPanelListItem>(w.items);
      return (
        <div
          key={`w_list_${idx}`}
          className="divide-y divide-white/10 overflow-hidden rounded-lg border border-white/15 bg-black/45"
        >
          {items.map((item, i) => (
            <div
              key={item.id ?? `${item.label}_${i}`}
              className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="jyx2-font text-base text-white">
                    {renderRichText(item.label)}
                  </span>
                  {item.badge && (
                    <span className="rounded bg-amber-950/80 px-1.5 py-0.5 text-[10px] text-amber-300">
                      {item.badge}
                    </span>
                  )}
                </div>
                {item.description && (
                  <div className="mt-0.5 text-xs text-stone-400">
                    {renderRichText(item.description)}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2.5">
                {item.value && (
                  <span className="jyx2-font text-base text-[#FFDB00]">
                    {renderRichText(item.value)}
                  </span>
                )}
                {item.action && renderActionBtn(item.action, true)}
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (w.kind === 'actions') {
      const actions = toLuaArray<CustomPanelAction>(w.items);
      const alignCls =
        w.align === 'center'
          ? 'justify-center'
          : w.align === 'right'
            ? 'justify-end'
            : 'justify-start';
      return (
        <div key={`w_acts_${idx}`} className={`flex flex-wrap gap-2.5 ${alignCls}`}>
          {actions.map((a) => renderActionBtn(a, false))}
        </div>
      );
    }

    if (w.kind === 'divider') {
      return (
        <div key={`w_div_${idx}`} className="flex items-center gap-2 py-0.5">
          <div className="h-px flex-1 bg-white/15" />
          {w.label && <span className="jyx2-font text-xs text-amber-300/90">{w.label}</span>}
          <div className="h-px flex-1 bg-white/15" />
        </div>
      );
    }

    return null;
  };

  return (
    <div
      data-testid={`custom-mod-panel-${spec.id}`}
      data-game-scope="custom-panel" data-layer="75" aria-label={spec.title} role="dialog" aria-modal="true"
      onClick={() => closable && closeCustomPanel(activeCustomPanel.panelId)}
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/82 p-3 backdrop-blur-[2px] md:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`ink-custom-panel flex max-h-[86vh] w-full flex-col overflow-hidden ${sizeClass}`}
      >
        {/* Header */}
        <div className="custom-head flex flex-wrap items-center justify-between gap-3 border-b border-white/15 bg-black/45 px-5 py-3.5">
          <div>
            <h2 className="jyx2-font text-2xl tracking-widest text-[#f6e6c8] md:text-3xl">
              {spec.title}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {headerBadges.map((b, i) => (
              <div
                key={`${b.label}_${i}`}
                className="border border-white/20 jyx2-font px-3 py-1 text-sm"
                style={{ color: b.color || '#efca95' }}
              >
                {b.label}：{b.value}
              </div>
            ))}
            {closable && (
              <button
                type="button"
                data-testid="custom-panel-close-btn" data-command="back"
                onClick={() => closeCustomPanel(activeCustomPanel.panelId)}
                className="border border-white/30 flex items-center gap-1 px-3 py-1 text-base"
              >
                <X className="h-4 w-4" /> 关闭
              </button>
            )}
          </div>
        </div>

        {/* Optional Tabs Bar */}
        {tabs.length > 0 && (
          <div className="custom-tabs flex gap-2 border-b border-white/15 bg-black/30 px-5 py-2.5">
            {tabs.map((tab,index) => {
              const isSel = tab.id === resolvedTabId;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={isSel}
                  data-command={[
                    tabs[(index+1)%tabs.length]===activeTab?'prev':'',
                    tabs[(index+tabs.length-1)%tabs.length]===activeTab?'next':'',
                  ].join(' ')}
                  data-testid={`custom-panel-tab-${tab.id}`}
                  onClick={e => {
                    if(e.detail===0)e.currentTarget.focus({preventScroll:true});
                    setCustomPanelTab(tab.id);
                  }}
                  className={`jyx2-font flex items-center gap-1.5 px-4 py-1 text-lg tracking-wider transition ${
                    isSel ? 'bg-[#faf5e7] text-stone-900' : 'border border-white/20 text-stone-200'
                  }`}
                >
                  <span>{tab.title}</span>
                  {tab.badge && (
                    <span className="rounded bg-black/50 px-1.5 py-0.5 text-xs text-amber-300">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Body Widgets */}
        <div data-scroll="" key={resolvedTabId} className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
          {spec.subtitle && <div className="text-sm text-stone-300">{renderRichText(spec.subtitle)}</div>}
          {widgets.map((w, idx) => renderWidget(w, idx))}
        </div>

        {/* Optional Footer Actions */}
        {footerActions.length > 0 && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-white/15 bg-black/45 px-5 py-3">
            {footerActions.map((a) => renderActionBtn(a, false))}
          </div>
        )}
      </div>
    </div>
  );
};
