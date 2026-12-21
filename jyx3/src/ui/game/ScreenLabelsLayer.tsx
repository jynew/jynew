import React, { useSyncExternalStore } from 'react';
import type { ScreenLabelItem } from '../../engine/SceneRenderer';
import type { Forecast } from '../../core/battle/tacticalPreview';
import { t as tr, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import { BuffIcon, buffTitle } from './BuffBadges';

/**
 * Projected 3D labels (world landmarks, battle unit flags). The renderer emits them every frame in
 * battle; keeping them in their own store and component means a frame only re-renders this layer,
 * not the whole game view (which also re-runs MOD HUD hooks), and unchanged frames render nothing.
 */
export interface ScreenLabelFeed {
  get: () => ScreenLabelItem[];
  set: (next: ScreenLabelItem[]) => void;
  subscribe: (fn: () => void) => () => void;
}

const buffKey = (l: ScreenLabelItem) => l.buffs?.map((b) => `${b.id}:${b.stacks}:${b.turns ?? ''}`).join('|') ?? '';

function sameLabel(a: ScreenLabelItem, b: ScreenLabelItem): boolean {
  return (
    a.id === b.id &&
    a.x === b.x &&
    a.y === b.y &&
    a.title === b.title &&
    a.kind === b.kind &&
    a.team === b.team &&
    a.hpPct === b.hpPct &&
    a.mpPct === b.mpPct &&
    a.active === b.active &&
    a.hovered === b.hovered &&
    a.poison === b.poison &&
    buffKey(a) === buffKey(b)
  );
}

export function sameLabels(a: readonly ScreenLabelItem[], b: readonly ScreenLabelItem[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!sameLabel(a[i], b[i])) return false;
  return true;
}

export function createScreenLabelFeed(): ScreenLabelFeed {
  let current: ScreenLabelItem[] = [];
  const subs = new Set<() => void>();
  return {
    get: () => current,
    set: (next) => {
      if (sameLabels(current, next)) return;
      current = next;
      for (const fn of [...subs]) fn();
    },
    subscribe: (fn) => {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
  };
}

export const ScreenLabelsLayer = React.memo(function ScreenLabelsLayer({
  feed,
  hits,
}: {
  feed: ScreenLabelFeed;
  hits: readonly Forecast[] | undefined;
}) {
  useLocale();
  const labels = useSyncExternalStore(feed.subscribe, feed.get, feed.get);
  return (
    <>
      {labels.map((lbl) => {
        const index = hits?.findIndex((h) => h.unit.unitId === lbl.id) ?? -1;
        const hit = index >= 0 ? hits?.[index] : undefined;
        const health = Math.max(0, Math.min(100, (lbl.hpPct ?? 1) * 100));
        const loss = hit?.hpLoss ? health * Math.min(1, hit.hpLoss / Math.max(hit.unit.role.hp, 1)) : 0;
        return (
          <div
            key={lbl.id}
            style={{
              left: 0,
              top: 0,
              transform: `translate3d(${lbl.x}px, ${lbl.y}px, 0) translate(-50%, -100%)`,
            }}
            className="absolute"
          >
            {lbl.kind === 'unit' ? (
              <div
                className={'unit-flag ' + lbl.team + (lbl.active ? ' active' : '') + (lbl.hovered ? ' hovered' : '')}
              >
                {hit && <strong className="hit-stamp">{tr('甲乙丙丁戊己庚辛壬癸')[index] ?? index + 1}</strong>}
                {(lbl.active || lbl.hovered || lbl.team === 'player') && <b>{tMod(lbl.title)}</b>}
                <span>
                  <em style={{ width: health + '%' }} />
                  <i style={{ width: health + '%' }} />
                  {loss > 0 && <u style={{ left: health - loss + '%', width: loss + '%' }} />}
                </span>
                {(lbl.poison ?? 0) > 0 && <small>{tr('毒')}</small>}
                {lbl.buffs?.length ? (
                  <div className="unit-buffs" title={lbl.buffs.map(buffTitle).join('\n')}>
                    {lbl.buffs.map((b) => (
                      <BuffIcon key={b.id} badge={b} />
                    ))}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="world-label">{tMod(lbl.title)}</div>
            )}
          </div>
        );
      })}
    </>
  );
});
