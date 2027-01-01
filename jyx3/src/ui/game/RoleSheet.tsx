/**
 * MOD-laid-out role sheet parts shared by the party sheet (`ui.getRolePanelExtra`) and the battle
 * inspect panel (`ui.getBattleInspectExtra`): attribute grid, martial-arts list with switchable
 * columns (`skillViews`) and extra pages (`tabs`).
 */
import { useState } from 'react';
import { ChevronLeft, ChevronRight, Repeat } from 'lucide-react';
import { toLuaArray, type RoleSheetAttr, type RoleSheetExtra } from '../../core/extensions/coreHookTypes';
import { nextSheetPage, paginateSkills, sheetPages, sheetSkillViews } from './roleSheetLogic';

export { sheetAttrs } from './roleSheetLogic';
import { t as tr, tMod } from '../../core/i18n';
import { useGameStore } from '../../store/gameStore';
import { getModRules } from '../../core/rules/modRules';
import { SkillArt, renderRichWuxiaText } from './Ink';
import { useLocale } from '../common/useI18n';
import './RoleSheet.css';

const rich = (v: unknown) => renderRichWuxiaText(tMod(String(v ?? '')));

export function SheetAttrGrid({
  attrs,
  className,
  columns,
  rowColumns,
}: {
  attrs: RoleSheetAttr[];
  className: string;
  columns?: number;
  rowColumns?: number[];
}) {
  useLocale();
  const cols = Math.floor(Number(columns));
  const fallbackCols = cols >= 1 && cols <= 8 ? cols : 0;
  const cleanRows = Array.isArray(rowColumns)
    ? rowColumns.map((n) => Math.floor(Number(n))).filter((n) => n >= 1 && n <= 8)
    : [];

  const renderCell = (a: RoleSheetAttr, i: number, rowMaxCols: number) =>
    a.wide && !a.label && a.value == null ? (
      <div key={i} className="role-sheet-gap" />
    ) : (
      <div
        key={i}
        data-wide={a.wide || undefined}
        title={a.hint ? tMod(a.hint) : undefined}
        style={
          !a.wide && a.colSpan
            ? {
                gridColumn: `span ${Math.max(1, Math.min(rowMaxCols || 8, Math.floor(a.colSpan)))}`,
              }
            : undefined
        }
      >
        <span style={a.labelColor ? { color: a.labelColor } : undefined}>{rich(a.label)}</span>
        <b style={a.color ? { color: a.color } : undefined}>
          {rich(a.value)}
          {a.suffix != null && a.suffix !== '' && <small> {rich(a.suffix)}</small>}
        </b>
      </div>
    );

  if (cleanRows.length > 0) {
    const groups: Array<{ cols: number; items: Array<{ a: RoleSheetAttr; i: number }> }> = [];
    let cursor = 0;
    let rowIdx = 0;
    while (cursor < attrs.length) {
      const rc =
        rowIdx < cleanRows.length
          ? cleanRows[rowIdx]
          : fallbackCols || cleanRows[cleanRows.length - 1];
      const items: Array<{ a: RoleSheetAttr; i: number }> = [];
      let used = 0;
      while (cursor < attrs.length) {
        const a = attrs[cursor];
        if (a.wide) {
          if (items.length > 0) break;
          items.push({ a, i: cursor++ });
          break;
        }
        const span = a.colSpan ? Math.max(1, Math.min(rc, Math.floor(a.colSpan))) : 1;
        if (items.length > 0 && used + span > rc) break;
        items.push({ a, i: cursor++ });
        used += span;
        if (used >= rc) break;
      }
      groups.push({ cols: rc, items });
      rowIdx++;
    }
    return (
      <div className={className + ' role-sheet-attrs'} data-row-layout="">
        {groups.map((g, gi) => (
          <div
            key={gi}
            className="role-sheet-attr-row"
            data-cols={g.cols}
            style={{ gridTemplateColumns: `repeat(${g.cols}, minmax(0, 1fr))` }}
          >
            {g.items.map(({ a, i }) => renderCell(a, i, g.cols))}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className={className + ' role-sheet-attrs'}
      style={fallbackCols ? { gridTemplateColumns: `repeat(${fallbackCols}, minmax(0, 1fr))` } : undefined}
    >
      {attrs.map((a, i) => renderCell(a, i, fallbackCols || 8))}
    </div>
  );
}

export interface SheetSkill {
  skillId: string;
  level: number;
}

/**
 * Tab row (martial arts + MOD pages) and the active page. `compact` (battle inspect) replaces the
 * tab row by one 切换信息 button. Keyed by the owner so a new role starts on the martial arts.
 */
export function RoleSheetPages({
  skills,
  extra,
  skillsTitle,
  compact,
  showSkills = true,
  pageSize,
}: {
  skills: SheetSkill[];
  extra: RoleSheetExtra | null | undefined;
  skillsTitle: React.ReactNode;
  compact?: boolean;
  showSkills?: boolean;
  pageSize?: number;
}) {
  useLocale();
  const mod = useGameStore((s) => s.activeMod);
  const pages = sheetPages(extra);
  const views = sheetSkillViews(extra);
  const [pageId, setPageId] = useState<string | null>(showSkills ? null : (nextSheetPage(pages, null, false) ?? null));
  const [viewIdx, setViewIdx] = useState(0);
  const [skillPage, setSkillPage] = useState(0);
  const page = pageId === null ? null : (pages.find((p) => String(p.id) === pageId && !p.disabled) ?? null);
  const onSkills = !page && showSkills;
  const view = views.length ? views[viewIdx % views.length] : null;
  const notes = extra?.skillNotes;
  const skillStyles = extra?.skillStyles;
  const skillsTitleStyle = extra?.skillsTitleColor ? { color: extra.skillsTitleColor } : undefined;
  const skillsTitleHint = extra?.skillsTitleHint ? tMod(extra.skillsTitleHint) : undefined;
  const validSkills = skills.filter((sk) => mod.skills.some((s) => s.id === sk.skillId));
  const paged = paginateSkills(validSkills, skillPage, pageSize ?? 0);

  const header = compact ? (
    <div className="ink-row role-sheet-head">
      <h4 style={!page ? skillsTitleStyle : undefined} title={!page ? skillsTitleHint : undefined}>
        {page ? tMod(page.title) : skillsTitle}
      </h4>
      {onSkills && view && views.length > 1 && (
        <button className="role-sheet-view" title={tr('切换武功显示')} onClick={() => setViewIdx((i) => i + 1)}>
          <Repeat size={14} />
          {tMod(view.label)}
        </button>
      )}
      {(pages.some((p) => !p.disabled) || !showSkills) && (
        <button
          className="role-sheet-view"
          onClick={() => setPageId((cur) => nextSheetPage(pages, page ? cur : null, showSkills))}
        >
          {tr('切换信息')}
        </button>
      )}
    </div>
  ) : (
    <div className="ink-tabs">
      {showSkills && (
        <button
          aria-pressed={onSkills}
          style={skillsTitleStyle}
          title={skillsTitleHint}
          onClick={() => setPageId(null)}
        >
          {skillsTitle}
        </button>
      )}
      {pages.map((p) => (
        <button
          key={p.id}
          disabled={p.disabled || undefined}
          title={p.disabled && p.reason ? tMod(p.reason) : undefined}
          onClick={() => setPageId(String(p.id))}
          aria-pressed={page?.id === p.id}
        >
          {tMod(p.title)}
        </button>
      ))}
      {onSkills && view && views.length > 1 && (
        <button
          className="role-sheet-view"
          title={tr('切换武功显示')}
          onClick={() => setViewIdx((i) => i + 1)}
        >
          <Repeat size={14} />
          {tMod(view.label)}
        </button>
      )}
    </div>
  );

  return (
    <>
      {header}
      {page ? (
        <div className="role-sheet-lines">
          {toLuaArray<string>(page.lines).map((ln, i) => (
            <p key={i}>{rich(ln)}</p>
          ))}
        </div>
      ) : onSkills ? (
        <>
          <div className="learned-arts">
            {paged.items.map((sk) => {
              const def = mod.skills.find((s) => s.id === sk.skillId);
              if (!def) return null;
              const cell = view?.cells?.[sk.skillId];
              const skStyle = skillStyles?.[sk.skillId];
              return (
                <div key={sk.skillId} title={skStyle?.hint ? tMod(skStyle.hint) : undefined}>
                  <SkillArt name={def.name} category={def.category} iconUrl={def.iconUrl} />
                  {skStyle?.prefix && (
                    <span className="role-sheet-skill-prefix">{rich(skStyle.prefix)}</span>
                  )}
                  <span
                    className="role-sheet-skill-name"
                    style={skStyle?.nameColor ? { color: skStyle.nameColor } : undefined}
                  >
                    {tMod(def.name)}
                    {notes?.[sk.skillId] && <small>{tMod(notes[sk.skillId])}</small>}
                  </span>
                  <small style={skStyle?.levelColor ? { color: skStyle.levelColor } : undefined}>
                    {sk.level}/{getModRules().maxSkillLevel} {tr('级')}
                  </small>
                  {view && <small className="role-sheet-cell">{cell ? rich(cell) : '—'}</small>}
                </div>
              );
            })}
          </div>
          {paged.totalPages > 1 && (
            <div className="role-sheet-pager">
              <button
                type="button"
                className="ink-btn"
                disabled={paged.page <= 0}
                onClick={() => setSkillPage(Math.max(0, paged.page - 1))}
              >
                <ChevronLeft size={14} />
                {tr('上一页')}
              </button>
              <span>
                {paged.page + 1} / {paged.totalPages}
              </span>
              <button
                type="button"
                className="ink-btn"
                disabled={paged.page >= paged.totalPages - 1}
                onClick={() => setSkillPage(Math.min(paged.totalPages - 1, paged.page + 1))}
              >
                {tr('下一页')}
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </>
      ) : null}
    </>
  );
}
