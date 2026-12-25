import type { AiChatMessage } from './aiChatProvider';

export interface AiTaskUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiTaskSummary {
  id: string;
  modId: string;
  title: string;
  preview: string;
  createdAt: number;
  updatedAt: number;
  starred: boolean;
  activeSkillId: string | null;
  messageCount: number;
  changeCount: number;
  usage: AiTaskUsage;
}

export interface AiTaskRecord<TEntry = unknown> extends AiTaskSummary {
  history: AiChatMessage[];
  entries: TEntry[];
}

export function deriveAiTaskTitle(
  entries: ReadonlyArray<{ kind: string; text?: string }>,
  fallback = '新任务'
): string {
  for (const entry of entries) {
    if (entry.kind === 'user' && typeof entry.text === 'string' && entry.text.trim()) {
      const firstLine = entry.text.trim().split(/\r?\n/)[0].trim();
      if (firstLine) {
        return firstLine.length > 48 ? `${firstLine.slice(0, 48)}…` : firstLine;
      }
    }
  }
  return fallback;
}

export function deriveAiTaskPreview(
  entries: ReadonlyArray<{ kind: string; text?: string; change?: { summary?: string[] } }>
): string {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if ((e.kind === 'assistant' || e.kind === 'user') && typeof e.text === 'string' && e.text.trim()) {
      const compact = e.text.trim().replace(/\s+/g, ' ');
      return compact.length > 96 ? `${compact.slice(0, 96)}…` : compact;
    }
    if (e.kind === 'change' && e.change?.summary?.length) {
      const compact = e.change.summary.join('；');
      return compact.length > 96 ? `${compact.slice(0, 96)}…` : compact;
    }
  }
  return '';
}

export function toAiTaskSummary<TEntry extends { kind: string }>(
  record: AiTaskRecord<TEntry>
): AiTaskSummary {
  return {
    id: record.id,
    modId: record.modId,
    title: record.title,
    preview: record.preview,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    starred: record.starred,
    activeSkillId: record.activeSkillId,
    messageCount: record.messageCount,
    changeCount: record.changeCount,
    usage: { ...record.usage },
  };
}

function fuzzyMatchTokens(query: string, hay: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const target = hay.toLowerCase();
  for (const tok of tokens) {
    if (target.includes(tok)) continue;
    // Subsequence fallback so abbreviations / partial chars match cleanly
    let ti = 0;
    for (let i = 0; i < target.length && ti < tok.length; i++) {
      if (target[i] === tok[ti]) ti++;
    }
    if (ti < tok.length) return false;
  }
  return true;
}

export interface GroupedAiTasks {
  today: AiTaskSummary[];
  earlier: AiTaskSummary[];
}

export function filterAndGroupAiTasks(
  tasks: ReadonlyArray<AiTaskSummary>,
  opts: {
    query?: string;
    starredOnly?: boolean;
    modId?: string | null;
    now?: number;
  } = {}
): GroupedAiTasks {
  const now = opts.now ?? Date.now();
  const d = new Date(now);
  const startOfToday = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const q = (opts.query ?? '').trim();

  const filtered = tasks
    .filter((task) => {
      if (opts.starredOnly && !task.starred) return false;
      if (opts.modId && task.modId !== opts.modId) return false;
      if (q && !fuzzyMatchTokens(q, `${task.title} ${task.preview} ${task.modId}`)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);

  const today: AiTaskSummary[] = [];
  const earlier: AiTaskSummary[] = [];
  for (const task of filtered) {
    if (task.updatedAt >= startOfToday) today.push(task);
    else earlier.push(task);
  }
  return { today, earlier };
}

export function formatAiTaskTime(ts: number, now = Date.now()): string {
  const date = new Date(ts);
  const nowDate = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const isSameDay =
    date.getFullYear() === nowDate.getFullYear() &&
    date.getMonth() === nowDate.getMonth() &&
    date.getDate() === nowDate.getDate();
  if (isSameDay) return hhmm;
  const isSameYear = date.getFullYear() === nowDate.getFullYear();
  if (isSameYear) return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${hhmm}`;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
