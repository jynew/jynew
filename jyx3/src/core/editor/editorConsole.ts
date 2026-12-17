/**
 * Pure Unity-style Editor Console log data structures, deduplication (Collapse),
 * filtering, and severity counter utilities. Zero React/DOM dependencies.
 */
import type { HierarchyTargetRef } from './sceneHierarchy';

export type EditorLogLevel = 'info' | 'warn' | 'error';

export type EditorLogSource =
  | 'Editor'
  | 'Scene'
  | 'Engine'
  | 'Assets'
  | 'Terrain'
  | 'NavMesh'
  | 'Validation'
  | 'Runtime';

export interface EditorLogEntry {
  id: string;
  level: EditorLogLevel;
  source: EditorLogSource;
  message: string;
  details?: string;
  timestamp: number;
  target?: HierarchyTargetRef;
}

export interface CollapsedEditorLogEntry {
  entry: EditorLogEntry;
  count: number;
  lastTimestamp: number;
}

export interface EditorLogFilter {
  showInfo: boolean;
  showWarn: boolean;
  showError: boolean;
  query: string;
  source?: EditorLogSource | 'ALL';
}

export const MAX_CONSOLE_ENTRIES = 500;

export function appendConsoleEntry(
  entries: EditorLogEntry[],
  next: EditorLogEntry,
  maxEntries = MAX_CONSOLE_ENTRIES
): EditorLogEntry[] {
  if (entries.length < maxEntries) {
    return [...entries, next];
  }
  return [...entries.slice(entries.length - maxEntries + 1), next];
}

export function countConsoleLevels(entries: readonly EditorLogEntry[]): {
  info: number;
  warn: number;
  error: number;
  total: number;
} {
  let info = 0;
  let warn = 0;
  let error = 0;
  for (const e of entries) {
    if (e.level === 'error') error++;
    else if (e.level === 'warn') warn++;
    else info++;
  }
  return { info, warn, error, total: entries.length };
}

export function filterAndCollapseConsoleEntries(
  entries: readonly EditorLogEntry[],
  filter: EditorLogFilter,
  collapse: boolean
): CollapsedEditorLogEntry[] {
  const q = filter.query.trim().toLowerCase();

  const filtered = entries.filter((e) => {
    if (e.level === 'info' && !filter.showInfo) return false;
    if (e.level === 'warn' && !filter.showWarn) return false;
    if (e.level === 'error' && !filter.showError) return false;
    if (filter.source && filter.source !== 'ALL' && e.source !== filter.source) {
      return false;
    }
    if (q) {
      const hay = `${e.source} ${e.message} ${e.details ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!collapse) {
    return filtered.map((entry) => ({
      entry,
      count: 1,
      lastTimestamp: entry.timestamp,
    }));
  }

  const byKey = new Map<string, CollapsedEditorLogEntry>();
  const out: CollapsedEditorLogEntry[] = [];
  for (const entry of filtered) {
    const key = `${entry.level}|${entry.source}|${entry.message}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count++;
      existing.lastTimestamp = entry.timestamp;
      existing.entry = entry;
    } else {
      const item: CollapsedEditorLogEntry = {
        entry,
        count: 1,
        lastTimestamp: entry.timestamp,
      };
      byKey.set(key, item);
      out.push(item);
    }
  }
  return out;
}

export function formatLogTime(timestamp: number): string {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}
