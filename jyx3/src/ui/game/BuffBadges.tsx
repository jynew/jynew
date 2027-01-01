import React from 'react';
import { useResolvedAsset } from '../../assets/assetResolver';
import {
  fillBuffText,
  isEmptyBuffText,
  listBuffBadges,
  type BuffBadge,
  type BuffBearer,
} from '../../core/battle/battleBuffs';
import { t as tr, tMod } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import { renderRichWuxiaText } from './Ink';

/** An icon value that is an image path rather than a glyph. */
const isImageIcon = (icon: string | undefined): icon is string => Boolean(icon && /[./]/.test(icon));

/** The square icon of a buff: its image, its glyph, or the first character of its name. */
export function BuffIcon({ badge }: { badge: BuffBadge }) {
  const image = isImageIcon(badge.icon) ? badge.icon : undefined;
  const { url, pending } = useResolvedAsset(image);
  const glyph = image ? '' : badge.icon ? badge.icon.slice(0, 2) : Array.from(tMod(badge.name))[0] ?? '';
  const showStackBadge = badge.showStacks !== false && badge.stacks > 1;
  // Plain spans with own class names: the health-bar flag styles its <i>, <b>, <em> and direct <span>s.
  return (
    <span
      className={'buff-icon ' + badge.kind}
      style={badge.color ? ({ '--buff-color': badge.color } as React.CSSProperties) : undefined}
    >
      {!pending && url ? <img src={url} alt="" draggable={false} /> : glyph}
      {showStackBadge && <span className="buff-stack">{badge.stacks}</span>}
    </span>
  );
}

/** One line of a buff's tooltip: name, stacks, turns left, description. */
export function buffTitle(badge: BuffBadge): string {
  const parts = [tMod(badge.name)];
  if (badge.showStacks !== false && badge.stacks > 1) parts.push(tr('{n} 层', { n: badge.stacks }));
  if (badge.turns !== undefined) parts.push(tr('剩 {n} 回合', { n: badge.turns }));
  const head = parts.join(' · ');
  return badge.description ? head + '\n' + tMod(badge.description) : head;
}

/** A row of buff icons with their stacks (battle HUD, unit cards). Buffs with a `text` show as text instead. */
export function BuffChips({ unit, limit }: { unit: BuffBearer; limit?: number }) {
  useLocale();
  const badges = listBuffBadges(unit).filter((b) => !b.undeclared && b.text === undefined);
  if (!badges.length) return null;
  const shown = limit ? badges.slice(0, limit) : badges;
  return (
    <span className="buff-chips" title={badges.map(buffTitle).join('\n')}>
      {shown.map((b) => (
        <BuffIcon key={b.id} badge={b} />
      ))}
      {shown.length < badges.length && <small>+{badges.length - shown.length}</small>}
    </span>
  );
}

/** Every buff a unit holds with name, stacks, turns left and description (the inspect panel). */
export function BuffList({ unit }: { unit: BuffBearer }) {
  useLocale();
  const badges = listBuffBadges(unit).filter((b) => !b.undeclared && !isEmptyBuffText(b.text));
  if (!badges.length) return null;
  return (
    <ul className="buff-list">
      {badges.map((b) => {
        const richLabel =
          b.text !== undefined
            ? renderRichWuxiaText(
                b.rawText !== undefined ? fillBuffText(tMod(b.rawText), b.stacks) : b.text,
                74
              )
            : null;
        return (
          <li key={b.id} title={buffTitle(b)}>
            <BuffIcon badge={b} />
            <div>
              <strong>
                {richLabel ?? (
                  <>
                    <span
                      style={
                        b.color
                          ? { color: `color-mix(in srgb, ${b.color} 74%, currentColor)` }
                          : undefined
                      }
                    >
                      {tMod(b.name)}
                    </span>
                    {b.showStacks !== false && b.stacks > 1 && <small> × {b.stacks}</small>}
                  </>
                )}
                {b.turns !== undefined && <small> · {tr('剩 {n} 回合', { n: b.turns })}</small>}
              </strong>
              {b.description && <p>{tMod(b.description)}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
