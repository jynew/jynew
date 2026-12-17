import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import {
  computeDropZoneFromPoint,
  dockPanelToGroup,
  equalizeDockDivider,
  resizeDockSplit,
  sanitizeDockTree,
  setActiveDockTab,
  type DockDropZone,
  type DockNode,
  type DockSplitNode,
  type DockTabsNode,
} from '../../core/editor/dockLayout';
import { useDockLayoutStore } from '../../store/dockLayoutStore';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

export interface DockPanelSpec {
  id: string;
  title: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  content: React.ReactNode;
}

interface DockWorkspaceProps {
  workspaceId: string;
  panels: DockPanelSpec[];
  defaultLayout: DockNode;
}

interface DragDockState {
  panelId: string;
  panelTitle: string;
  sourceGroupId: string;
  clientX: number;
  clientY: number;
  targetGroupId: string | null;
  targetZone: DockDropZone | null;
}

const DROP_ZONE_LABELS: Record<DockDropZone, string> = {
  left: '停靠到左侧',
  right: '停靠到右侧',
  top: '停靠到上方',
  bottom: '停靠到下方',
  center: '合并为标签页',
};

const DROP_ZONE_STYLE: Record<DockDropZone, React.CSSProperties> = {
  left: { top: 4, bottom: 4, left: 4, width: '36%' },
  right: { top: 4, bottom: 4, right: 4, width: '36%' },
  top: { left: 4, right: 4, top: 4, height: '36%' },
  bottom: { left: 4, right: 4, bottom: 4, height: '36%' },
  center: { inset: 8 },
};

/**
 * Mounts a persistent panel host element into the active dock slot without unmounting
 * React children (critical for keeping Three.js WebGL canvases & editor state alive across re-docks!).
 */
const PanelSlotHost: React.FC<{
  panelId: string;
  getHostElement: (panelId: string) => HTMLDivElement;
}> = ({ panelId, getHostElement }) => {
  useLocale();
  const slotRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot) return;
    const host = getHostElement(panelId);
    if (host.parentElement !== slot) {
      slot.appendChild(host);
    }
    return () => {
      if (host.parentElement === slot) {
        slot.removeChild(host);
      }
    };
  }, [panelId, getHostElement]);

  return <div ref={slotRef} className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden" />;
};

export const DockWorkspace: React.FC<DockWorkspaceProps> = ({
  workspaceId,
  panels,
  defaultLayout,
}) => {
  useLocale();
  const storedRaw = useDockLayoutStore((s) => s.layouts[workspaceId]);
  const setLayout = useDockLayoutStore((s) => s.setLayout);
  const updateLayout = useDockLayoutStore((s) => s.updateLayout);
  const resetWorkspaceLayout = useDockLayoutStore((s) => s.resetWorkspaceLayout);

  const panelIds = useMemo(() => panels.map((p) => p.id), [panels]);
  const panelMap = useMemo(() => {
    const m = new Map<string, DockPanelSpec>();
    for (const p of panels) m.set(p.id, p);
    return m;
  }, [panels]);

  const layout = useMemo(
    () => (storedRaw ? sanitizeDockTree(storedRaw, panelIds, defaultLayout) : defaultLayout),
    [storedRaw, panelIds, defaultLayout]
  );

  const layoutRef = useRef<DockNode>(layout);
  layoutRef.current = layout;

  const [maximizedPanelId, setMaximizedPanelId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<DragDockState | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Persistent DOM containers per panelId (created once, moved across slots via appendChild)
  const hostMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const getHostElement = useCallback((panelId: string): HTMLDivElement => {
    let el = hostMapRef.current.get(panelId);
    if (!el) {
      el = document.createElement('div');
      el.className = 'flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden';
      el.dataset.dockPanelContent = panelId;
      hostMapRef.current.set(panelId, el);
    }
    return el;
  }, []);

  // Ensure every panel has a host element created during render so createPortal mounts immediately
  const panelHosts = useMemo(
    () => panels.map((p) => ({ panel: p, host: getHostElement(p.id) })),
    [panels, getHostElement]
  );

  // Pointer-based drag-to-dock handler
  const startTabDrag = useCallback(
    (
      e: React.PointerEvent,
      panelId: string,
      panelTitle: string,
      sourceGroupId: string
    ) => {
      if (e.button !== 0) return;
      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;

      const hitTestTarget = (
        cx: number,
        cy: number
      ): { groupId: string | null; zone: DockDropZone | null } => {
        const container = rootRef.current;
        if (!container) return { groupId: null, zone: null };
        const groupEls = container.querySelectorAll<HTMLElement>('[data-dock-group-id]');
        for (const el of groupEls) {
          const rect = el.getBoundingClientRect();
          if (cx >= rect.left && cx <= rect.right && cy >= rect.top && cy <= rect.bottom) {
            const gid = el.dataset.dockGroupId || null;
            if (!gid) continue;
            const zone = computeDropZoneFromPoint(
              cx - rect.left,
              cy - rect.top,
              rect.width,
              rect.height
            );
            return { groupId: gid, zone };
          }
        }
        return { groupId: null, zone: null };
      };

      const onMove = (ev: PointerEvent) => {
        if (!dragging) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
          dragging = true;
          document.body.style.userSelect = 'none';
          document.body.style.cursor = 'grabbing';
        }
        const hit = hitTestTarget(ev.clientX, ev.clientY);
        setDragState({
          panelId,
          panelTitle,
          sourceGroupId,
          clientX: ev.clientX,
          clientY: ev.clientY,
          targetGroupId: hit.groupId,
          targetZone: hit.zone,
        });
      };

      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        document.body.style.userSelect = '';
        document.body.style.cursor = '';

        if (dragging) {
          const hit = hitTestTarget(ev.clientX, ev.clientY);
          if (hit.groupId && hit.zone) {
            const nextTree = dockPanelToGroup(
              layoutRef.current,
              panelId,
              hit.groupId,
              hit.zone
            );
            setLayout(workspaceId, nextTree);
          }
          setDragState(null);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [setLayout, workspaceId]
  );

  // Pointer-based split divider drag handler
  const startSplitResize = useCallback(
    (
      e: React.PointerEvent<HTMLDivElement>,
      splitNode: DockSplitNode,
      dividerIndex: number,
      splitContainerEl: HTMLDivElement | null
    ) => {
      if (e.button !== 0 || !splitContainerEl) return;
      e.preventDefault();
      const handleEl = e.currentTarget;
      try {
        handleEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure in synthetic test environments
      }
      const isHoriz = splitNode.direction === 'horizontal';
      const rect = splitContainerEl.getBoundingClientRect();
      const totalPx = Math.max(1, isHoriz ? rect.width : rect.height);
      const startCoord = isHoriz ? e.clientX : e.clientY;
      const baseTree = layoutRef.current;

      document.body.style.userSelect = 'none';
      document.body.style.cursor = isHoriz ? 'col-resize' : 'row-resize';

      const onMove = (ev: PointerEvent) => {
        const curCoord = isHoriz ? ev.clientX : ev.clientY;
        const deltaFraction = (curCoord - startCoord) / totalPx;
        const next = resizeDockSplit(baseTree, splitNode.id, dividerIndex, deltaFraction);
        setLayout(workspaceId, next);
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [setLayout, workspaceId]
  );

  const renderTabsLeaf = (leaf: DockTabsNode) => {
    const activeId = leaf.panelIds.includes(leaf.activePanelId)
      ? leaf.activePanelId
      : leaf.panelIds[0];
    const isDropTarget = dragState && dragState.targetGroupId === leaf.id && dragState.targetZone;
    const isSelfSoloDrop =
      dragState &&
      dragState.sourceGroupId === leaf.id &&
      leaf.panelIds.length === 1;

    return (
      <div
        key={leaf.id}
        data-dock-group-id={leaf.id}
        className="relative flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden bg-stone-950"
      >
        {/* Dock Window Tab Bar */}
        <div className="flex h-8 shrink-0 items-center justify-between gap-1 border-b border-stone-800 bg-stone-900/95 px-1.5 select-none">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {leaf.panelIds.map((pid) => {
              const spec = panelMap.get(pid);
              if (!spec) return null;
              const isActive = pid === activeId;
              const isBeingDragged = dragState?.panelId === pid;
              return (
                <div
                  key={pid}
                  role="tab"
                  aria-selected={isActive}
                  data-dock-tab={pid}
                  onPointerDown={(e) => startTabDrag(e, pid, spec.title, leaf.id)}
                  onClick={() => {
                    if (!isActive) {
                      updateLayout(workspaceId, panelIds, defaultLayout, (cur) =>
                        setActiveDockTab(cur, leaf.id, pid)
                      );
                    }
                  }}
                  title={t('拖拽此标签可停靠到任意窗口的上/下/左/右或合并为标签页')}
                  className={`group flex shrink-0 cursor-grab items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition active:cursor-grabbing ${
                    isActive
                      ? 'border border-amber-500/40 bg-stone-800 font-semibold text-amber-200'
                      : 'border border-transparent text-stone-400 hover:bg-stone-800/60 hover:text-stone-200'
                  } ${isBeingDragged ? 'opacity-40' : ''}`}
                >
                  <GripVertical className="h-3 w-3 shrink-0 text-stone-500 group-hover:text-amber-400" />
                  {spec.icon && <span className="shrink-0">{spec.icon}</span>}
                  <span className="max-w-[160px] truncate">{spec.title}</span>
                  {spec.badge && <span className="ml-0.5 shrink-0">{spec.badge}</span>}
                </div>
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            {storedRaw && (
              <button
                type="button"
                onClick={() => {
                  setMaximizedPanelId(null);
                  resetWorkspaceLayout(workspaceId);
                }}
                title={t('恢复当前工作区默认布局')}
                className="rounded p-1 text-stone-500 transition hover:bg-stone-800 hover:text-amber-300"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setMaximizedPanelId((cur) => (cur === activeId ? null : activeId))
              }
              title={maximizedPanelId === activeId ? t('还原窗口大小') : t('最大化此窗口')}
              className="rounded p-1 text-stone-400 transition hover:bg-stone-800 hover:text-stone-100"
            >
              {maximizedPanelId === activeId ? (
                <Minimize2 className="h-3 w-3" />
              ) : (
                <Maximize2 className="h-3 w-3" />
              )}
            </button>
          </div>
        </div>

        {/* Active Panel Content Slot */}
        {activeId && <PanelSlotHost panelId={activeId} getHostElement={getHostElement} />}

        {/* Live Dock Drop-Zone Preview Overlay */}
        {isDropTarget && !isSelfSoloDrop && dragState.targetZone && (
          <div className="pointer-events-none absolute inset-0 z-40">
            <div
              className="absolute flex items-center justify-center rounded-lg border-2 border-sky-400 bg-sky-500/20 shadow-[0_0_20px_rgba(56,189,248,0.35)] backdrop-blur-[1px] transition-all duration-75"
              style={DROP_ZONE_STYLE[dragState.targetZone]}
            >
              <span className="rounded-md bg-stone-950/90 px-2.5 py-1 text-xs font-bold text-sky-200 shadow">
                {t(DROP_ZONE_LABELS[dragState.targetZone])}
              </span>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderNode = (node: DockNode): React.ReactNode => {
    if (node.type === 'tabs') {
      return renderTabsLeaf(node);
    }
    return <DockSplitContainer key={node.id} node={node} renderNode={renderNode} onStartResize={startSplitResize} onDoubleClickDivider={(splitId, idx) => setLayout(workspaceId, equalizeDockDivider(layoutRef.current, splitId, idx))} />;
  };

  const activeMaximizedSpec = maximizedPanelId ? panelMap.get(maximizedPanelId) : null;

  return (
    <div
      ref={rootRef}
      data-dock-workspace={workspaceId}
      className="relative flex h-full w-full min-h-0 min-w-0 overflow-hidden bg-stone-950"
    >
      {/* Keep every panel's React subtree portaled into its persistent host container */}
      {panelHosts.map(({ panel, host }) => (
        <React.Fragment key={panel.id}>
          {createPortal(panel.content, host)}
        </React.Fragment>
      ))}

      {activeMaximizedSpec ? (
        <div className="flex h-full w-full min-h-0 min-w-0 flex-col overflow-hidden bg-stone-950">
          <div className="flex h-8 shrink-0 items-center justify-between border-b border-stone-800 bg-stone-900/95 px-2 select-none">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-200">
              {activeMaximizedSpec.icon}
              <span>{activeMaximizedSpec.title}</span>
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                {t('已最大化')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMaximizedPanelId(null)}
              className="flex items-center gap-1 rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[11px] text-stone-200 hover:border-amber-500"
            >
              <Minimize2 className="h-3 w-3" /> {t('还原布局')}
            </button>
          </div>
          <PanelSlotHost panelId={activeMaximizedSpec.id} getHostElement={getHostElement} />
        </div>
      ) : (
        renderNode(layout)
      )}

      {/* Floating Drag Ghost Pill */}
      {dragState && (
        <div
          className="pointer-events-none fixed z-[90] flex items-center gap-1.5 rounded-lg border border-sky-400/70 bg-stone-900/95 px-2.5 py-1 text-xs font-semibold text-sky-200 shadow-2xl backdrop-blur"
          style={{
            left: dragState.clientX + 12,
            top: dragState.clientY + 12,
          }}
        >
          <GripVertical className="h-3.5 w-3.5 text-sky-400" />
          <span>{dragState.panelTitle}</span>
          {dragState.targetZone && (
            <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
              {t(DROP_ZONE_LABELS[dragState.targetZone])}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

const DockSplitContainer: React.FC<{
  node: DockSplitNode;
  renderNode: (n: DockNode) => React.ReactNode;
  onStartResize: (
    e: React.PointerEvent<HTMLDivElement>,
    splitNode: DockSplitNode,
    dividerIndex: number,
    splitContainerEl: HTMLDivElement | null
  ) => void;
  onDoubleClickDivider: (splitId: string, dividerIndex: number) => void;
}> = ({ node, renderNode, onStartResize, onDoubleClickDivider }) => {
  useLocale();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isHoriz = node.direction === 'horizontal';

  return (
    <div
      ref={containerRef}
      data-dock-split-id={node.id}
      data-dock-direction={node.direction}
      className={`flex h-full w-full min-h-0 min-w-0 overflow-hidden ${
        isHoriz ? 'flex-row' : 'flex-col'
      }`}
    >
      {node.children.map((child, idx) => {
        const weight = node.sizes[idx] ?? 1 / node.children.length;
        return (
          <React.Fragment key={child.id}>
            <div
              className="relative flex min-h-0 min-w-0 overflow-hidden"
              style={{
                flexGrow: weight,
                flexShrink: 1,
                flexBasis: '0%',
              }}
            >
              {renderNode(child)}
            </div>
            {idx < node.children.length - 1 && (
              <div
                role="separator"
                aria-orientation={isHoriz ? 'vertical' : 'horizontal'}
                data-dock-divider={`${node.id}:${idx}`}
                onPointerDown={(e) => onStartResize(e, node, idx, containerRef.current)}
                onDoubleClick={() => onDoubleClickDivider(node.id, idx)}
                title={t('拖拽调整窗口大小（双击均分）')}
                className={`group relative z-20 shrink-0 select-none bg-stone-800/90 transition-colors hover:bg-amber-400/90 active:bg-amber-400 ${
                  isHoriz
                    ? 'w-[5px] cursor-col-resize'
                    : 'h-[5px] cursor-row-resize'
                }`}
              >
                <div
                  className={`pointer-events-none absolute bg-stone-600/40 group-hover:bg-amber-300 ${
                    isHoriz
                      ? 'top-1/2 left-1/2 h-8 w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-full'
                      : 'top-1/2 left-1/2 h-[2px] w-8 -translate-x-1/2 -translate-y-1/2 rounded-full'
                  }`}
                />
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};
