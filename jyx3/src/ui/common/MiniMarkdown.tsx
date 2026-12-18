import React from 'react';

/**
 * Small Markdown renderer for bundled documents (the MOD developer handbook). Supports headings
 * with GitHub-style anchor ids, paragraphs, block quotes, flat lists and task lists, fenced code,
 * tables, rules, and inline bold / code / links. Raw HTML is never interpreted.
 */

export function markdownHeadingSlug(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

function plainText(md: string): string {
  return md.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
}

type LinkHandler = (href: string) => void;

function renderInline(text: string, onLink: LinkHandler, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*(.+?)\*\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)\s]+)\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${keyBase}-${i++}`;
    if (m[1]) {
      out.push(
        <strong key={key} className="font-semibold text-stone-50">
          {renderInline(m[2], onLink, key)}
        </strong>
      );
    } else if (m[3]) {
      out.push(
        <code key={key} className="rounded bg-stone-800 px-1 py-0.5 font-mono text-[0.9em] text-amber-200">
          {m[4]}
        </code>
      );
    } else if (m[5]) {
      const href = m[7];
      out.push(
        <a
          key={key}
          href={href}
          onClick={(e) => {
            e.preventDefault();
            onLink(href);
          }}
          className="text-amber-300 underline decoration-amber-500/40 underline-offset-2 hover:text-amber-200"
        >
          {renderInline(m[6], onLink, key)}
        </a>
      );
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function splitRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

export const MiniMarkdown: React.FC<{ source: string; onLink: LinkHandler }> = ({ source, onLink }) => {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let k = 0;
  const isBlockStart = (l: string) =>
    /^(#{1,6}\s|```|>|\s*[-*]\s|\s*\d+\.\s|\|)/.test(l) || /^---+\s*$/.test(l);

  while (i < lines.length) {
    const line = lines[i];
    const key = `b${k++}`;

    if (!line.trim()) {
      i++;
      continue;
    }

    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = h[1].length;
      const id = markdownHeadingSlug(plainText(h[2]));
      const cls =
        level === 1
          ? 'mt-2 mb-4 text-2xl font-bold text-amber-200'
          : level === 2
            ? 'mt-8 mb-3 border-b border-stone-800 pb-1.5 text-lg font-bold text-amber-100'
            : 'mt-5 mb-2 text-sm font-bold text-stone-100';
      const Tag = (`h${Math.min(level, 4)}` as unknown) as keyof React.JSX.IntrinsicElements;
      blocks.push(
        <Tag key={key} id={id} className={cls}>
          {renderInline(h[2], onLink, key)}
        </Tag>
      );
      i++;
      continue;
    }

    if (/^---+\s*$/.test(line)) {
      blocks.push(<hr key={key} className="my-5 border-stone-800" />);
      i++;
      continue;
    }

    if (line.startsWith('```')) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
      i++;
      blocks.push(
        <pre
          key={key}
          className="my-3 overflow-x-auto rounded-lg border border-stone-800 bg-stone-950 p-3 font-mono text-[11px] leading-relaxed text-stone-200"
        >
          {body.join('\n')}
        </pre>
      );
      continue;
    }

    if (line.startsWith('>')) {
      const body: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) body.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push(
        <blockquote
          key={key}
          className="my-3 rounded-r-lg border-l-2 border-amber-500/60 bg-amber-500/5 px-3 py-2 text-stone-300"
        >
          <MiniMarkdown source={body.join('\n')} onLink={onLink} />
        </blockquote>
      );
      continue;
    }

    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(splitRow(lines[i++]));
      blocks.push(
        <div key={key} className="my-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr>
                {head.map((c, ci) => (
                  <th key={ci} className="border border-stone-800 bg-stone-900 px-2 py-1.5 font-semibold text-stone-100">
                    {renderInline(c, onLink, `${key}h${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {r.map((c, ci) => (
                    <td key={ci} className="border border-stone-800 px-2 py-1.5 align-top text-stone-300">
                      {renderInline(c, onLink, `${key}r${ri}c${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    const listRe = /^\s*([-*]|\d+\.)\s+(.*)$/;
    if (listRe.test(line)) {
      const orderedStart = /^\s*(\d+)\./.exec(line);
      const ordered = Boolean(orderedStart);
      const items: string[] = [];
      while (i < lines.length && listRe.test(lines[i])) items.push(listRe.exec(lines[i++])![2]);
      const ListTag = ordered ? 'ol' : 'ul';
      blocks.push(
        <ListTag
          key={key}
          start={orderedStart ? Number(orderedStart[1]) : undefined}
          className={`my-2 space-y-1 pl-5 text-stone-300 ${ordered ? 'list-decimal' : 'list-disc'}`}
        >
          {items.map((it, ii) => {
            const task = /^\[( |x)\]\s+(.*)$/i.exec(it);
            return (
              <li key={ii} className={task ? 'list-none -ml-5' : ''}>
                {task ? (task[1].trim() ? '☑ ' : '☐ ') : null}
                {renderInline(task ? task[2] : it, onLink, `${key}i${ii}`)}
              </li>
            );
          })}
        </ListTag>
      );
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) para.push(lines[i++]);
    if (para.length === 0) para.push(lines[i++]);
    blocks.push(
      <p key={key} className="my-2 leading-relaxed text-stone-300">
        {para.map((p, pi) => (
          <React.Fragment key={pi}>
            {pi > 0 && <br />}
            {renderInline(p, onLink, `${key}p${pi}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <>{blocks}</>;
};
