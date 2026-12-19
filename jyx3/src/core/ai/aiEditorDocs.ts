/**
 * MOD development documentation fed to the in-editor AI assistant.
 *
 * Sources:
 * - `mod_guide`: the per-MOD authoring guide (`AGENTS.md`, `generateProjectAgentsMarkdown`), the same
 *   document written into every local project for external AI agents. Its core sections (scene rules,
 *   TypeScript scripting, EventGraph) go straight into the system prompt; the rest is read on demand.
 * - `sdk_types`: the ambient `declare module 'jyx3'` typings (`JYX3_SDK_DTS`) used by the script editor.
 * - `handbook`: the beginner-facing creator handbook (zh-CN), loaded lazily by the host.
 *
 * Pure TypeScript, no React / DOM.
 */
import type { ModPackage } from '../schema/modSchema';
import { generateProjectAgentsMarkdown } from '../mod/modProjectFormat';
import { JYX3_SDK_DTS } from '../../sdk/generatedSdkDts';

export type AiDocSource = 'mod_guide' | 'sdk_types' | 'handbook';
export const AI_DOC_SOURCES: AiDocSource[] = ['mod_guide', 'sdk_types', 'handbook'];

/** `AGENTS.md` sections (by number) embedded in the system prompt. */
export const AI_PROMPT_GUIDE_SECTIONS = ['3', '4', '5'];

export interface MarkdownSection {
  heading: string;
  /** Leading section number such as `3` or `0.3`, when the heading has one. */
  number?: string;
  body: string;
}

/** Splits Markdown into sections at headings of exactly `level` (`##` = 2). Code fences are respected. */
export function splitMarkdownSections(md: string, level = 2): MarkdownSection[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const marker = `${'#'.repeat(level)} `;
  const sections: MarkdownSection[] = [];
  let current: { heading: string; lines: string[] } | null = null;
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (!inFence && line.startsWith(marker)) {
      if (current) sections.push(finish(current));
      current = { heading: line.slice(marker.length).trim(), lines: [line] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) sections.push(finish(current));
  return sections;

  function finish(s: { heading: string; lines: string[] }): MarkdownSection {
    const num = /^(\d+(?:\.\d+)*)\.?\s/.exec(s.heading)?.[1];
    return { heading: s.heading, ...(num ? { number: num } : {}), body: s.lines.join('\n').trim() };
  }
}

const guideCache = new WeakMap<ModPackage, MarkdownSection[]>();

export function getModGuideSections(mod: ModPackage): MarkdownSection[] {
  let cached = guideCache.get(mod);
  if (!cached) {
    cached = splitMarkdownSections(generateProjectAgentsMarkdown(mod), 2);
    guideCache.set(mod, cached);
  }
  return cached;
}

function findSection(sections: MarkdownSection[], wanted: string): MarkdownSection | undefined {
  const w = wanted.trim().toLowerCase().replace(/^§/, '');
  if (!w) return undefined;
  return (
    sections.find((s) => s.number === w.replace(/\.$/, '')) ??
    sections.find((s) => s.heading.toLowerCase() === w) ??
    sections.find((s) => s.heading.toLowerCase().includes(w))
  );
}

function listHeadings(sections: MarkdownSection[]): string {
  return sections.map((s) => `- ${s.heading}`).join('\n');
}

/** Text placed in the cached system-prompt prefix. */
export function buildPromptGuideExcerpt(mod: ModPackage): string {
  const sections = getModGuideSections(mod);
  const embedded = sections.filter((s) => s.number && AI_PROMPT_GUIDE_SECTIONS.includes(s.number));
  const others = sections.filter((s) => s.number && !AI_PROMPT_GUIDE_SECTIONS.includes(s.number));
  return [
    '# JYX3 MOD authoring guide (core sections of this project\'s AGENTS.md)',
    '',
    'The guide describes the on-disk project layout. In this editor you change the same data through apply_mod_patch:',
    'scenes/*.scene.json → upsertScene / patchScene / upsertProp / upsertNpc / upsertChest / upsertPortal / upsertTrigger;',
    'events/<id>.event.json → upsertEvent; scripts/<key>.ts → setScript with key "<key>" (no "scripts/" prefix, no ".ts");',
    'data/characters|skills|items|battles|shops.json → upsertCharacter / upsertSkill / upsertItem / upsertBattle / upsertShop;',
    'mod.manifest.json start fields → updateStartConfig; meta → updateMeta. Files you cannot reach this way (assets, locales) need the user.',
    '',
    ...embedded.map((s) => s.body),
    '',
    '# More documentation (read with read_docs)',
    'source "mod_guide", other sections:',
    listHeadings(others),
    'source "sdk_types": the full `declare module \'jyx3\'` typings; pass query (a type, hook or function name) to get matching declarations.',
    'source "handbook": the creator handbook in Chinese (editor UI, workflows, story recipes, V1.x migration); pass section or query.',
  ].join('\n');
}

export function splitSdkDeclarations(dts: string = JYX3_SDK_DTS): string[] {
  return dts
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b && !b.startsWith('//'));
}

export interface ReadDocsArgs {
  source: string;
  section?: string;
  query?: string;
}

const MAX_QUERY_HITS = 12;

function searchSections(sections: MarkdownSection[], query: string): string {
  const q = query.trim().toLowerCase();
  const hits = sections.filter((s) => s.body.toLowerCase().includes(q));
  if (!hits.length) return `No section mentions "${query}". Sections:\n${listHeadings(sections)}`;
  return hits
    .slice(0, 4)
    .map((s) => s.body)
    .join('\n\n---\n\n');
}

/** Resolves a `read_docs` tool call. `loadHandbook` is supplied by the host (lazy asset import). */
export async function readAiDocs(
  mod: ModPackage,
  args: ReadDocsArgs,
  loadHandbook?: () => Promise<string>
): Promise<string> {
  const source = args.source as AiDocSource;
  if (source === 'mod_guide') {
    const sections = getModGuideSections(mod);
    if (args.section) {
      const found = findSection(sections, args.section);
      return found ? found.body : `No section "${args.section}". Sections:\n${listHeadings(sections)}`;
    }
    if (args.query) return searchSections(sections, args.query);
    return `Sections of the MOD authoring guide:\n${listHeadings(sections)}`;
  }
  if (source === 'sdk_types') {
    const blocks = splitSdkDeclarations();
    const q = (args.query ?? args.section ?? '').trim().toLowerCase();
    if (!q) {
      const names = blocks
        .map((b) => /export\s+(?:declare\s+)?(?:type|interface|function|const|class)\s+([A-Za-z0-9_]+)/.exec(b)?.[1])
        .filter(Boolean);
      return `Exported names of module 'jyx3' (pass query to read one):\n${names.join(', ')}`;
    }
    const named = blocks.filter((b) =>
      new RegExp(`(?:type|interface|function|const|class)\\s+${q.replace(/[^a-z0-9_]/gi, '')}\\b`, 'i').test(b)
    );
    const hits = named.length ? named : blocks.filter((b) => b.toLowerCase().includes(q));
    if (!hits.length) return `No declaration mentions "${q}".`;
    const out = hits.slice(0, MAX_QUERY_HITS).join('\n\n');
    return hits.length > MAX_QUERY_HITS ? `${out}\n\n…${hits.length - MAX_QUERY_HITS} more matches; narrow the query` : out;
  }
  if (source === 'handbook') {
    if (!loadHandbook) return 'The handbook is not available in this environment.';
    const md = await loadHandbook();
    // Subsections first so a match returns the smallest useful piece.
    const sections = [...splitMarkdownSections(md, 3), ...splitMarkdownSections(md, 2)];
    if (args.section) {
      const found = findSection(sections, args.section);
      if (found) return found.body;
    }
    if (args.query || args.section) return searchSections(sections, args.query ?? args.section ?? '');
    return `Handbook sections:\n${listHeadings(splitMarkdownSections(md, 2))}`;
  }
  return `Unknown source "${args.source}". Use one of: ${AI_DOC_SOURCES.join(', ')}`;
}
