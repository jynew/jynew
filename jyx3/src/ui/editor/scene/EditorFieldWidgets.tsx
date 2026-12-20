import React, { useEffect, useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { PropKind } from '../../../core/schema/modSchema';
import { t } from '../../../core/i18n';
import { parseEventTriggerRef } from '../../../core/runtime/triggerResolver';
import { useLocale } from '../../common/useI18n';

export const ASSET_DRAG_MIME = 'application/x-jyx3-editor-asset';

export type DraggedEditorAssetPayload =
  | { kind: 'prop'; propKind: PropKind; gltfUrl?: string; name?: string }
  | {
      kind: 'npc';
      characterId: string;
      entityKind?: 'npc' | 'bed' | 'object';
      gltfUrl?: string;
      name?: string;
    }
  | { kind: 'chest'; name?: string; silver?: number; gltfUrl?: string }
  | { kind: 'portal'; targetSceneId: string; name?: string }
  | { kind: 'trigger'; eventId: string; name?: string }
  | { kind: 'spawn'; name?: string };

export function serializeDraggedAsset(payload: DraggedEditorAssetPayload): string {
  return JSON.stringify(payload);
}

export function parseDraggedAsset(
  dt: DataTransfer | null | undefined
): DraggedEditorAssetPayload | null {
  if (!dt) return null;
  const raw = dt.getData(ASSET_DRAG_MIME) || dt.getData('text/plain');
  if (!raw || !raw.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(raw) as DraggedEditorAssetPayload;
    if (parsed && typeof parsed === 'object' && typeof parsed.kind === 'string') {
      return parsed;
    }
  } catch {
    // Ignore non-JSON drag payloads
  }
  return null;
}

export function radToDeg(rad: number): number {
  return Math.round((rad * 180) / Math.PI);
}

export function degToRad(deg: number): number {
  return Number(((deg * Math.PI) / 180).toFixed(3));
}

export const ComponentSection: React.FC<{
  title: string;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  rightSlot?: React.ReactNode;
  accent?: 'amber' | 'sky' | 'emerald' | 'purple' | 'stone';
  children: React.ReactNode;
}> = ({
  title,
  icon,
  defaultOpen = true,
  rightSlot,
  accent = 'stone',
  children,
}) => {
  useLocale();
  const [open, setOpen] = useState(defaultOpen);
  const borderCls =
    accent === 'amber'
      ? 'border-amber-700/45'
      : accent === 'sky'
        ? 'border-sky-700/45'
        : accent === 'emerald'
          ? 'border-emerald-700/45'
          : accent === 'purple'
            ? 'border-purple-700/45'
            : 'border-stone-800';

  return (
    <section className={`overflow-hidden rounded-lg border ${borderCls} bg-stone-950/75`}>
      <div className="flex items-center justify-between gap-1 bg-stone-900/90 px-2 py-1.5 select-none">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] font-semibold text-stone-200 hover:text-amber-200"
        >
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-500" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-500" />
          )}
          {icon && <span className="shrink-0">{icon}</span>}
          <span className="truncate">{title}</span>
        </button>
        {rightSlot && <div className="flex shrink-0 items-center gap-1">{rightSlot}</div>}
      </div>
      {open && <div className="space-y-2.5 border-t border-stone-800/80 p-2.5">{children}</div>}
    </section>
  );
};

/**
 * Event trigger field: free text with search suggestions (every TS script export `#run` and every
 * legacy event graph). Accepts any trigger syntax the runtime understands (`lua:695`,
 * `events/695#run`, `ts:...`, `api:...`, event graph ids) and shows what the value resolves to,
 * so converted MODs whose triggers use the legacy `lua:<key>` form are not shown as unlinked.
 */
export const EventSelect: React.FC<{
  value: string;
  emptyLabel: string;
  events: Array<{ id: string; name: string }>;
  luaKeys: string[];
  onChange: (val: string) => void;
}> = ({ value, emptyLabel, events, luaKeys, onChange }) => {
  useLocale();
  const listId = useId();
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(value);
  }, [value, focused]);

  const scriptMap = useMemo(
    () => Object.fromEntries(luaKeys.map((k) => [k, ''])) as Record<string, string>,
    [luaKeys]
  );
  const eventIds = useMemo(() => new Set(events.map((e) => e.id)), [events]);
  const commit = (raw: string) => {
    const next = raw.trim();
    if (next !== value) onChange(next);
  };

  const shown = focused ? text.trim() : value;
  const parsed = parseEventTriggerRef(shown, scriptMap, eventIds);
  let status: { text: string; tone: 'muted' | 'ok' | 'bad' };
  if (parsed.kind === 'disabled') {
    status = { text: shown ? t('（已禁用）') : emptyLabel, tone: 'muted' };
  } else if (parsed.kind === 'api') {
    status = { text: t('→ 自定义 API：{name}', { name: parsed.apiName ?? '' }), tone: 'ok' };
  } else if (parsed.kind === 'eventGraph') {
    const ev = events.find((e) => e.id === parsed.eventGraphId);
    status = { text: t('→ [事件] {name}', { name: ev?.name ?? parsed.eventGraphId ?? '' }), tone: 'ok' };
  } else if (parsed.kind === 'script' && parsed.scriptKey && parsed.scriptKey in scriptMap) {
    status = {
      text: t('→ 脚本 scripts/{key}.ts#{fn}', { key: parsed.scriptKey, fn: parsed.exportName || 'run' }),
      tone: 'ok',
    };
  } else {
    status = { text: t('未找到脚本或事件：{ref}', { ref: shown }), tone: 'bad' };
  }

  return (
    <div>
      <input
        list={listId}
        value={text}
        placeholder={emptyLabel}
        spellCheck={false}
        onFocus={() => setFocused(true)}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          // Picking a suggestion commits at once; typed text commits on blur / Enter.
          if (luaKeys.some((k) => `${k}#run` === next) || eventIds.has(next)) commit(next);
        }}
        onBlur={() => {
          setFocused(false);
          commit(text);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
          if (e.key === 'Escape') setText(value);
        }}
        className="inp"
        aria-label={emptyLabel}
      />
      <datalist id={listId}>
        {luaKeys.map((k) => (
          <option key={`${k}#run`} value={`${k}#run`}>
            {t('TypeScript 脚本 (scripts/*.ts)')}
          </option>
        ))}
        {events.map((ev) => (
          <option key={ev.id} value={ev.id}>
            {t('[事件]')} {ev.name}
          </option>
        ))}
      </datalist>
      <div
        className={`mt-0.5 truncate text-[10px] ${
          status.tone === 'ok' ? 'text-emerald-400/80' : status.tone === 'bad' ? 'text-rose-400' : 'text-stone-500'
        }`}
        title={status.text}
      >
        {status.text}
      </div>
    </div>
  );
};

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => { useLocale(); return (
  <div>
    <label className="mb-1 block text-[11px] text-stone-400">{label}</label>
    {children}
  </div>
); };

export const NumericInput: React.FC<{
  value: number;
  step?: number;
  className?: string;
  onCommit: (next: number) => void;
}> = ({ value, step = 0.25, className = 'inp text-center', onCommit }) => {
  useLocale();
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(String(value));
    }
  }, [value, focused]);

  return (
    <input
      type="number"
      step={step}
      value={text}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        const parsed = Number(text);
        if (text.trim() === '' || !Number.isFinite(parsed)) {
          setText(String(value));
        } else {
          setText(String(parsed));
          if (parsed !== value) onCommit(parsed);
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const parsed = Number(raw);
        if (raw.trim() !== '' && raw !== '-' && raw !== '-.' && Number.isFinite(parsed)) {
          onCommit(parsed);
        }
      }}
      className={className}
    />
  );
};

const AXIS_STYLE = {
  x: { label: 'X', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/40' },
  y: { label: 'Y', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' },
  z: { label: 'Z', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' },
} as const;

/**
 * Unity-style Vec3 Transform editor with colored X/Y/Z axis badges that support
 * horizontal pointer drag-scrubbing (just like Unity Inspector numeric fields).
 */
export const Vec3Fields: React.FC<{
  label: string;
  val: { x: number; y: number; z: number };
  step?: number;
  hideLabel?: boolean;
  uniformLock?: boolean;
  onChange: (v: { x: number; y: number; z: number }) => void;
}> = ({ label, val, step = 0.25, hideLabel = false, uniformLock = false, onChange }) => {
  useLocale();
  const commitAxis = (axis: 'x' | 'y' | 'z', nextVal: number) => {
    const rounded = Number(nextVal.toFixed(step < 1 ? 2 : 0));
    if (uniformLock && Math.abs(val[axis]) > 1e-4) {
      const ratio = rounded / val[axis];
      onChange({
        x: Number((val.x * ratio).toFixed(2)),
        y: Number((val.y * ratio).toFixed(2)),
        z: Number((val.z * ratio).toFixed(2)),
      });
    } else {
      onChange({ ...val, [axis]: rounded });
    }
  };

  const startScrub = (e: React.PointerEvent, axis: 'x' | 'y' | 'z') => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startVal = val[axis];
    const baseVec = { ...val };
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const mult = ev.shiftKey ? 5 : ev.altKey ? 0.2 : 1;
      const delta = (dx / 6) * step * mult;
      const nextRaw = Number((startVal + delta).toFixed(step < 1 ? 2 : 0));
      if (uniformLock && Math.abs(baseVec[axis]) > 1e-4) {
        const ratio = nextRaw / baseVec[axis];
        onChange({
          x: Number((baseVec.x * ratio).toFixed(2)),
          y: Number((baseVec.y * ratio).toFixed(2)),
          z: Number((baseVec.z * ratio).toFixed(2)),
        });
      } else {
        onChange({ ...baseVec, [axis]: nextRaw });
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div>
      {!hideLabel && (
        <label className="mb-1 block text-[11px] text-stone-400">{label}</label>
      )}
      <div className="grid grid-cols-3 gap-1">
        {(['x', 'y', 'z'] as const).map((axis) => (
          <div
            key={axis}
            className="flex min-w-0 items-center overflow-hidden rounded-md border border-stone-700/80 bg-stone-950 focus-within:border-amber-500"
          >
            <span
              onPointerDown={(e) => startScrub(e, axis)}
              title={t('按住左右拖拽微调 {label}（Shift 加速 / Alt 精细）', { label: AXIS_STYLE[axis].label })}
              className={`flex h-full w-4 shrink-0 cursor-ew-resize items-center justify-center border-r text-[9px] font-bold select-none ${AXIS_STYLE[axis].cls}`}
            >
              {AXIS_STYLE[axis].label}
            </span>
            <NumericInput
              step={step}
              value={val[axis]}
              onCommit={(nextVal) => commitAxis(axis, nextVal)}
              className="w-full min-w-0 bg-transparent px-1 py-1 text-center font-mono text-[11px] text-stone-100 focus:outline-none"
            />
          </div>
        ))}
      </div>
    </div>
  );
};
