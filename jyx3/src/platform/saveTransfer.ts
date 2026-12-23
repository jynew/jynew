import { t } from '../core/i18n';
import {
  buildSaveBundleFileName,
  createSaveBundle,
  parseSaveImportText,
  type SaveBundleScope,
  type SaveImportPlan,
} from '../core/save/saveBundle';
import { applySaveTransform, transformSaveForWrite } from '../core/save/saveTransforms';
import type { GameSaveData } from '../core/schema/saveSchema';
import { useGameStore } from '../store/gameStore';
import {
  listSaveSlots,
  readDiskModStorage,
  saveExportedJson,
  saveGameSlot,
  writeDiskModStorage,
  type SaveExportedFileResult,
} from './storage';

function getModStorageKey(modId: string): string {
  const safe = (modId || 'default').replace(/[^A-Za-z0-9_-]/g, '_');
  return `jyx3_mod_storage__${safe}`;
}

function readLocalModStorageObj(modId: string): Record<string, unknown> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(getModStorageKey(modId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore invalid JSON
  }
  return {};
}

function writeLocalModStorageObj(modId: string, obj: Record<string, unknown>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(getModStorageKey(modId), JSON.stringify(obj));
  } catch {
    // ignore storage quota errors
  }
}

export async function readModStorageSnapshot(modId: string): Promise<Record<string, unknown>> {
  const local = readLocalModStorageObj(modId);
  const disk = await readDiskModStorage(modId);
  return disk ? { ...local, ...disk } : local;
}

export async function writeImportedModStorage(
  modId: string,
  incoming: Record<string, unknown>
): Promise<void> {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return;
  if (Object.keys(incoming).length === 0) return;
  const existing = await readModStorageSnapshot(modId);
  const merged = { ...existing, ...incoming };
  writeLocalModStorageObj(modId, merged);
  await writeDiskModStorage(modId, merged);
}

export async function exportSavesAsBundle(opts: {
  saves: readonly GameSaveData[];
  scope: SaveBundleScope;
  modId?: string;
  modName?: string;
}): Promise<SaveExportedFileResult & { fileName: string; count: number }> {
  const modIds = Array.from(new Set(opts.saves.map((sv) => sv.modId)));
  const modStorage: Record<string, Record<string, unknown>> = {};
  for (const id of modIds) {
    const snap = await readModStorageSnapshot(id);
    if (Object.keys(snap).length > 0) {
      modStorage[id] = snap;
    }
  }
  const bundle = createSaveBundle({
    saves: opts.saves,
    scope: opts.scope,
    modId: opts.modId,
    modName: opts.modName,
    modStorage,
  });
  const fileName = buildSaveBundleFileName({
    scope: opts.scope,
    modId: opts.modId ?? bundle.modId,
    slotId: opts.scope === 'single' ? bundle.saves[0]?.slotId : undefined,
  });
  const res = await saveExportedJson(fileName, bundle);
  return { ...res, fileName, count: bundle.saves.length };
}

export async function parseSaveImportFiles(files: readonly File[]): Promise<{
  saves: GameSaveData[];
  modStorage: Record<string, Record<string, unknown>>;
  errors: string[];
}> {
  const saves: GameSaveData[] = [];
  const modStorage: Record<string, Record<string, unknown>> = {};
  const errors: string[] = [];

  for (const file of files) {
    try {
      const text = await file.text();
      const parsed = parseSaveImportText(text);
      if (!parsed.ok) {
        errors.push(t('{name}：{error}', { name: file.name, error: parsed.error }));
        continue;
      }
      saves.push(...parsed.saves);
      for (const [id, data] of Object.entries(parsed.modStorage)) {
        modStorage[id] = { ...(modStorage[id] ?? {}), ...data };
      }
    } catch (err) {
      errors.push(
        t('{name}：{error}', {
          name: file.name,
          error: (err as Error).message || t('读取文件失败'),
        })
      );
    }
  }

  return { saves, modStorage, errors };
}

export async function commitSaveImportPlan(plan: SaveImportPlan): Promise<GameSaveData[]> {
  for (const sv of plan.saves) {
    await saveGameSlot(applySaveTransform(transformSaveForWrite, sv));
  }
  for (const [modId, data] of Object.entries(plan.modStorage)) {
    await writeImportedModStorage(modId, data);
  }
  const nextSaves = await listSaveSlots();
  useGameStore.setState((s) => ({
    saves: nextSaves,
    modStorageRev: s.modStorageRev + 1,
  }));
  return nextSaves;
}

export async function refreshGameSaves(): Promise<GameSaveData[]> {
  const nextSaves = await listSaveSlots();
  useGameStore.setState({ saves: nextSaves });
  return nextSaves;
}
