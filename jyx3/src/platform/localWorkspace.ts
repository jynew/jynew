import {
  deserializeProjectFilesToMod,
  MANAGED_PRUNE_PREFIXES,
  serializeModToProjectFiles,
  type ProjectMarker,
} from '../core/mod/modProjectFormat';
import { validateMod } from '../core/mod/validateMod';
import { ModPackageSchema, type ModPackage } from '../core/schema/modSchema';
import {
  buildEntryFromModPackage,
  parseModSourcePayload,
  sanitizeModId,
  type ModCatalogEntry,
  type ModCloneOrigin,
  type ModSourceConfig,
} from '../core/store/modSourceSchema';
import { createBlankMod } from '../data/blankMod';
import {
  addRecentLocalProjectPath,
  deleteStoredMod,
  getDirectoryHandle,
  getLocalProjectMeta,
  isTauriRuntime,
  listRecentLocalProjectPaths,
  removeRecentLocalProjectPath,
  saveDirectoryHandle,
  saveLocalProjectMeta,
  saveStoredMod,
} from './storage';

export interface FsHandleExt extends FileSystemDirectoryHandle {
  values(): AsyncIterableIterator<FileSystemHandle>;
  queryPermission(desc?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission(desc?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}

type WindowWithPicker = Window & {
  showDirectoryPicker?: (opts?: {
    mode?: 'read' | 'readwrite';
    startIn?: string;
  }) => Promise<FsHandleExt>;
};

export type LocalProjectBinding =
  | {
      backend: 'disk-path';
      projectPath: string;
      modId: string;
      format: 'directory' | 'single-file';
      clonedFrom?: ModCloneOrigin;
    }
  | {
      backend: 'fs-handle';
      handleKey: string;
      dirName: string;
      relativePath?: string;
      modId: string;
      format: 'directory';
      clonedFrom?: ModCloneOrigin;
    }
  | {
      backend: 'browser-idb';
      modId: string;
      format: 'storage';
      clonedFrom?: ModCloneOrigin;
    };

export interface LocalWorkspaceCapabilities {
  hasDiskBridge: boolean;
  hasDirectoryPicker: boolean;
  defaultWorkspaceDir?: string;
  runtimeKind: 'tauri' | 'vite-dev' | 'browser';
}

interface TauriDirEntry {
  name: string;
  path: string;
  is_dir: boolean;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

async function fetchFsBridge<T>(
  route: string,
  method: 'GET' | 'POST' = 'POST',
  body?: unknown
): Promise<T> {
  const resp = await fetch(`/__jyx3_fs__${route}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-cache',
  });
  const json = (await resp.json()) as T & { ok?: boolean; error?: string };
  if (!resp.ok) {
    throw new Error(json.error || `HTTP ${resp.status}`);
  }
  return json;
}

let cachedBridgeProbe: { checkedAt: number; cap: LocalWorkspaceCapabilities } | null = null;

export async function detectLocalWorkspaceCapabilities(
  forceRefresh = false
): Promise<LocalWorkspaceCapabilities> {
  const hasPicker =
    typeof window !== 'undefined' &&
    typeof (window as WindowWithPicker).showDirectoryPicker === 'function';

  if (isTauriRuntime()) {
    try {
      const defaultDir = await tauriInvoke<string>('get_default_projects_dir');
      return {
        hasDiskBridge: true,
        hasDirectoryPicker: hasPicker,
        defaultWorkspaceDir: defaultDir,
        runtimeKind: 'tauri',
      };
    } catch {
      return {
        hasDiskBridge: false,
        hasDirectoryPicker: hasPicker,
        runtimeKind: 'tauri',
      };
    }
  }

  if (
    !forceRefresh &&
    cachedBridgeProbe &&
    Date.now() - cachedBridgeProbe.checkedAt < 10_000
  ) {
    return cachedBridgeProbe.cap;
  }

  if (typeof fetch === 'function' && typeof window !== 'undefined') {
    try {
      const info = await fetchFsBridge<{
        available?: boolean;
        defaultWorkspaceDir?: string;
      }>('/info', 'GET');
      if (info?.available) {
        const cap: LocalWorkspaceCapabilities = {
          hasDiskBridge: true,
          hasDirectoryPicker: hasPicker,
          defaultWorkspaceDir: info.defaultWorkspaceDir,
          runtimeKind: 'vite-dev',
        };
        cachedBridgeProbe = { checkedAt: Date.now(), cap };
        return cap;
      }
    } catch {
      // pure static browser runtime without Vite dev fs bridge
    }
  }

  const cap: LocalWorkspaceCapabilities = {
    hasDiskBridge: false,
    hasDirectoryPicker: hasPicker,
    runtimeKind: 'browser',
  };
  cachedBridgeProbe = { checkedAt: Date.now(), cap };
  return cap;
}

export async function ensureDirHandlePermission(
  handle: FileSystemDirectoryHandle,
  mode: 'read' | 'readwrite' = 'readwrite',
  requestIfPrompt = false
): Promise<boolean> {
  const h = handle as FsHandleExt;
  if (typeof h.queryPermission !== 'function') return true;
  const cur = await h.queryPermission({ mode });
  if (cur === 'granted') return true;
  if (!requestIfPrompt || typeof h.requestPermission !== 'function') return false;
  const req = await h.requestPermission({ mode });
  return req === 'granted';
}

async function getSubDirHandle(
  root: FileSystemDirectoryHandle,
  relPath: string,
  create: boolean
): Promise<FileSystemDirectoryHandle> {
  let cur = root;
  const parts = relPath.split('/').filter(Boolean);
  for (const seg of parts) {
    cur = await cur.getDirectoryHandle(seg, { create });
  }
  return cur;
}

async function tryGetFileText(
  dir: FileSystemDirectoryHandle,
  name: string
): Promise<string | null> {
  try {
    const fh = await dir.getFileHandle(name, { create: false });
    const file = await fh.getFile();
    return await file.text();
  } catch {
    return null;
  }
}

export async function readFilesFromDirHandle(
  rootHandle: FileSystemDirectoryHandle
): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  const readSingle = async (rel: string) => {
    const parts = rel.split('/');
    const fileName = parts.pop()!;
    try {
      const targetDir = parts.length > 0 ? await getSubDirHandle(rootHandle, parts.join('/'), false) : rootHandle;
      const txt = await tryGetFileText(targetDir, fileName);
      if (txt !== null) files[rel] = txt;
    } catch {
      // missing file
    }
  };

  await readSingle('.jyx3-project.json');
  await readSingle('mod.manifest.json');
  await readSingle('AGENTS.md');
  await readSingle('ai/ai-context.json');

  const readSub = async (sub: string, ext: string) => {
    try {
      const subDir = (await rootHandle.getDirectoryHandle(sub, { create: false })) as FsHandleExt;
      for await (const entry of subDir.values()) {
        if (entry.kind === 'file' && entry.name.endsWith(ext)) {
          const f = await (entry as FileSystemFileHandle).getFile();
          files[`${sub}/${entry.name}`] = await f.text();
        }
      }
    } catch {
      // folder missing
    }
  };

  await readSub('data', '.json');
  await readSub('scenes', '.scene.json');
  await readSub('events', '.event.json');
  await readSub('scripts', '.lua');

  if (!files['mod.manifest.json']) {
    const h = rootHandle as FsHandleExt;
    for await (const entry of h.values()) {
      if (
        entry.kind === 'file' &&
        entry.name.endsWith('.json') &&
        entry.name !== '.jyx3-project.json' &&
        entry.name !== 'catalog.json'
      ) {
        const f = await (entry as FileSystemFileHandle).getFile();
        files[entry.name] = await f.text();
      }
    }
  }

  return files;
}

export async function writeFilesToDirHandle(
  rootHandle: FileSystemDirectoryHandle,
  files: Record<string, string>,
  pruneStale = true
): Promise<void> {
  const writtenKeys = new Set<string>();
  for (const [rawKey, content] of Object.entries(files)) {
    const norm = rawKey.replace(/\\/g, '/').replace(/^\.\//, '');
    const parts = norm.split('/').filter(Boolean);
    const fileName = parts.pop();
    if (!fileName) continue;
    const targetDir = parts.length > 0 ? await getSubDirHandle(rootHandle, parts.join('/'), true) : rootHandle;
    const fh = await targetDir.getFileHandle(fileName, { create: true });
    const writable = await fh.createWritable();
    await writable.write(content);
    await writable.close();
    writtenKeys.add(norm);
  }

  if (pruneStale) {
    for (const prefix of MANAGED_PRUNE_PREFIXES) {
      const subName = prefix.slice(0, -1);
      try {
        const subDir = (await rootHandle.getDirectoryHandle(subName, { create: false })) as FsHandleExt;
        const toDelete: string[] = [];
        for await (const entry of subDir.values()) {
          if (entry.kind !== 'file') continue;
          const isManaged =
            (subName === 'scenes' && entry.name.endsWith('.scene.json')) ||
            (subName === 'events' && entry.name.endsWith('.event.json')) ||
            (subName === 'scripts' && entry.name.endsWith('.lua'));
          if (!isManaged) continue;
          if (!writtenKeys.has(`${subName}/${entry.name}`)) {
            toDelete.push(entry.name);
          }
        }
        for (const name of toDelete) {
          await subDir.removeEntry(name);
        }
      } catch {
        // subfolder not present
      }
    }
  }
}

export function createStarterWuxiaMod(opts: {
  id: string;
  name: string;
  author: string;
  description?: string;
}): ModPackage {
  const base = createBlankMod();
  const id = sanitizeModId(opts.id);
  const startScene = base.scenes[0];

  base.meta = {
    id,
    name: opts.name.trim() || '新建江湖模组',
    version: '1.0.0',
    author: opts.author.trim() || 'JYX3 Creator',
    description:
      opts.description?.trim() ||
      '包含初始村落场景、引路侠客 NPC、秘宝木箱与分支剧情的武侠 RPG 起手工程。',
    tags: ['本地工程', '武侠'],
  };

  base.characters.push({
    id: 'npc_elder_guide',
    name: '青云老丈',
    title: '村口隐士',
    portraitId: 'elder_sage',
    modelStyle: 'elder',
    sex: 'male',
    level: 8,
    exp: 0,
    maxHp: 320,
    maxMp: 180,
    mpType: 'harmony',
    attack: 45,
    defence: 35,
    qinggong: 38,
    iq: 80,
    heal: 25,
    usePoison: 0,
    dePoison: 15,
    antiPoison: 25,
    quanzhang: 40,
    yujian: 45,
    shuadao: 20,
    qimen: 20,
    anqi: 15,
    wuxuechangshi: 40,
    pinde: 85,
    shengwang: 20,
    attackPoison: 0,
    zuoyouhubo: false,
    hpInc: 20,
    skills: [{ skillId: 'basic_fist', level: 3 }],
    items: [],
    bio: '隐居山谷多年的老侠客，最喜提携初入江湖的少年。',
  });

  base.events = [
    {
      id: 'ev_welcome',
      name: '山谷奇遇·开场指点',
      description: '与青云老丈交谈并可选择切磋或直接获赠盘缠。',
      nodes: [
        {
          id: 'n_start',
          type: 'start',
          position: { x: 60, y: 140 },
          data: {},
          next: 'n_talk_1',
          outputs: {},
        },
        {
          id: 'n_talk_1',
          type: 'talk',
          position: { x: 290, y: 140 },
          data: {
            speakerId: 'npc_elder_guide',
            text: '少侠初临此谷，凉亭东侧尚有一口木箱，若能切磋一二，老夫另有丹药相赠。',
          },
          next: 'n_ask',
          outputs: {},
        },
        {
          id: 'n_ask',
          type: 'askYesNo',
          position: { x: 530, y: 140 },
          data: { prompt: '是否与青云老丈切磋武艺？' },
          outputs: { yes: 'n_battle', no: 'n_gift' },
        },
        {
          id: 'n_battle',
          type: 'startBattle',
          position: { x: 780, y: 80 },
          data: { battleId: 'battle_demo' },
          outputs: { win: 'n_gift', lose: 'n_talk_lose' },
        },
        {
          id: 'n_gift',
          type: 'addItem',
          position: { x: 1030, y: 140 },
          data: { itemId: 'jinchuang_pill', count: 2 },
          next: 'n_msg_ok',
          outputs: {},
        },
        {
          id: 'n_msg_ok',
          type: 'showMessage',
          position: { x: 1270, y: 140 },
          data: { message: '获得青云老丈相赠的金创药 × 2！' },
          outputs: {},
        },
        {
          id: 'n_talk_lose',
          type: 'talk',
          position: { x: 1030, y: 270 },
          data: {
            speakerId: 'npc_elder_guide',
            text: '无妨，多加修习拳脚，日后再来讨教。',
          },
          outputs: {},
        },
      ],
    },
  ];

  startScene.name = '青云村口';
  startScene.subtitle = '初入江湖 · 3D 场景编辑器可自由增删摆件/NPC/宝箱';
  startScene.props = [
    {
      id: 'prop_pavilion_1',
      name: '迎客凉亭',
      kind: 'pavilion',
      position: { x: -6, y: 0, z: -4 },
      rotation: { x: 0, y: 0.35, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    },
    {
      id: 'prop_pine_1',
      name: '苍松',
      kind: 'pine',
      position: { x: 8, y: 0, z: -7 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1.1, y: 1.1, z: 1.1 },
    },
    {
      id: 'prop_lantern_1',
      name: '石灯笼',
      kind: 'lantern',
      position: { x: 2.5, y: 0, z: 1.5 },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    },
  ];
  startScene.npcs = [
    {
      id: 'npc_guide_1',
      characterId: 'npc_elder_guide',
      displayName: '青云老丈',
      position: { x: -1.8, y: 0, z: 1.2 },
      rotY: 0.4,
      interactRadius: 2.8,
      hiddenByDefault: false,
      eventId: 'ev_welcome',
    },
  ];
  startScene.chests = [
    {
      id: 'chest_starter_1',
      name: '山谷木箱',
      position: { x: 4.5, y: 0, z: -1.5 },
      rotY: -0.4,
      silver: 150,
      items: [{ itemId: 'jinchuang_pill', count: 2 }],
    },
  ];

  return base;
}

export async function pickWritableDirectoryHandle(): Promise<{
  ok: boolean;
  handle?: FileSystemDirectoryHandle;
  name?: string;
  error?: string;
}> {
  try {
    const picker = (window as WindowWithPicker).showDirectoryPicker;
    if (!picker) {
      return { ok: false, error: '当前浏览器不支持文件夹选择 API' };
    }
    const dirHandle = await picker({ mode: 'readwrite' });
    const granted = await ensureDirHandlePermission(dirHandle, 'readwrite', true);
    if (!granted) {
      return { ok: false, error: '未获得该本地文件夹的读写权限' };
    }
    return { ok: true, handle: dirHandle, name: dirHandle.name };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      return { ok: false, error: '已取消选择目录' };
    }
    return { ok: false, error: (err as Error).message || '选择目录失败' };
  }
}

export async function listDefaultWorkspaceProjects(): Promise<ModCatalogEntry[]> {
  const cap = await detectLocalWorkspaceCapabilities();
  if (!cap.hasDiskBridge || !cap.defaultWorkspaceDir) return [];

  let entries: ModCatalogEntry[] = [];
  if (cap.runtimeKind === 'vite-dev') {
    try {
      const res = await fetchFsBridge<{ ok: boolean; mods?: ModCatalogEntry[] }>(
        '/list-workspace',
        'POST',
        { createIfMissing: false }
      );
      entries = res.mods ?? [];
    } catch {
      entries = [];
    }
  } else if (cap.runtimeKind === 'tauri') {
    const scan = await scanDiskDirTauri(cap.defaultWorkspaceDir);
    entries = scan.mods;
  }

  // Also include recent custom-path local projects outside defaultWorkspaceDir
  const seenPaths = new Set(
    entries
      .map((e) => e.projectPath?.toLowerCase())
      .filter((p): p is string => Boolean(p))
  );
  const recentPaths = listRecentLocalProjectPaths();
  for (const p of recentPaths) {
    if (seenPaths.has(p.toLowerCase())) continue;
    const opened = await openLocalProjectFromPath(p, { recordRecent: false });
    if (opened.ok && opened.mod && opened.binding?.backend === 'disk-path') {
      seenPaths.add(opened.binding.projectPath.toLowerCase());
      entries.push(
        buildEntryFromModPackage(opened.mod, {
          projectPath: opened.binding.projectPath,
          projectFormat: opened.binding.format,
          writable: true,
          clonedFrom: opened.binding.clonedFrom,
          tags: opened.mod.meta.tags?.length ? opened.mod.meta.tags : ['本地工程', 'AI友好'],
        })
      );
    }
  }

  return entries;
}

async function scanDiskDirTauri(dirPath: string): Promise<{
  ok: boolean;
  sourceName: string;
  description: string;
  mods: ModCatalogEntry[];
  error?: string;
}> {
  try {
    const entries = await tauriInvoke<TauriDirEntry[]>('list_dir_entries', { dirPath });
    const mods: ModCatalogEntry[] = [];
    const seen = new Set<string>();
    let sourceName = dirPath.split(/[\\/]/).filter(Boolean).pop() || '本地目录';
    let description = `本地目录 ${dirPath}`;

    const hasRootManifest = entries.some((e) => !e.is_dir && e.name === 'mod.manifest.json');
    if (hasRootManifest) {
      const files = await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
        projectPath: dirPath,
      });
      const res = deserializeProjectFilesToMod(files);
      if (res.ok) {
        sourceName = res.mod.meta.name;
        seen.add(dirPath);
        mods.push(
          buildEntryFromModPackage(res.mod, {
            projectPath: dirPath,
            projectFormat: 'directory',
            writable: true,
            clonedFrom: res.marker?.clonedFrom,
          })
        );
      }
    }

    for (const ent of entries) {
      if (ent.is_dir) {
        try {
          const subFiles = await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
            projectPath: ent.path,
          });
          if (!subFiles['mod.manifest.json']) continue;
          const res = deserializeProjectFilesToMod(subFiles);
          if (res.ok && !seen.has(ent.path)) {
            seen.add(ent.path);
            mods.push(
              buildEntryFromModPackage(res.mod, {
                projectPath: ent.path,
                projectFormat: 'directory',
                writable: true,
                clonedFrom: res.marker?.clonedFrom,
              })
            );
          }
        } catch {
          // ignore non-project dir
        }
      } else if (
        ent.name.endsWith('.json') &&
        ent.name !== 'catalog.json' &&
        ent.name !== '.jyx3-project.json' &&
        ent.name !== 'mod.manifest.json'
      ) {
        try {
          const files = await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
            projectPath: ent.path,
          });
          const rawText = Object.values(files)[0];
          if (!rawText) continue;
          const pkgRes = ModPackageSchema.safeParse(JSON.parse(rawText));
          if (pkgRes.success && !seen.has(ent.path)) {
            seen.add(ent.path);
            mods.push(
              buildEntryFromModPackage(pkgRes.data, {
                projectPath: ent.path,
                projectFormat: 'single-file',
                writable: true,
              })
            );
          }
        } catch {
          // ignore non-mod json
        }
      }
    }

    return { ok: true, sourceName, description, mods };
  } catch (err) {
    return {
      ok: false,
      sourceName: dirPath,
      description: '',
      mods: [],
      error: (err as Error).message || String(err),
    };
  }
}

export async function createLocalModProject(
  mod: ModPackage,
  opts: {
    target: 'workspace-disk' | 'pick-folder' | 'custom-path' | 'browser-idb';
    projectPath?: string;
    parentDir?: string;
    folderName?: string;
    dirHandle?: FileSystemDirectoryHandle;
    clonedFrom?: ModCloneOrigin;
  }
): Promise<{
  ok: boolean;
  binding?: LocalProjectBinding;
  mod?: ModPackage;
  error?: string;
}> {
  const folderName = sanitizeModId(opts.folderName || mod.meta.id);
  const files = serializeModToProjectFiles(mod, { clonedFrom: opts.clonedFrom });

  try {
    if (opts.target === 'workspace-disk' || opts.target === 'custom-path') {
      const cap = await detectLocalWorkspaceCapabilities();
      if (!cap.hasDiskBridge) {
        return {
          ok: false,
          error: '当前运行环境不支持直接路径写入，请选择「本地文件夹」或使用桌面/开发模式',
        };
      }
      const directPath = opts.projectPath?.trim();
      const parentDir = opts.parentDir?.trim() || cap.defaultWorkspaceDir;
      if (!directPath && !parentDir) {
        return { ok: false, error: '未指定本地目录路径' };
      }

      if (cap.runtimeKind === 'vite-dev') {
        const res = await fetchFsBridge<{ ok: boolean; projectPath: string }>(
          '/create-project',
          'POST',
          directPath
            ? { projectPath: directPath, files }
            : { parentDir, folderName, files }
        );
        addRecentLocalProjectPath(res.projectPath);
        return {
          ok: true,
          mod,
          binding: {
            backend: 'disk-path',
            projectPath: res.projectPath,
            modId: mod.meta.id,
            format: 'directory',
            clonedFrom: opts.clonedFrom,
          },
        };
      }

      const sep = (directPath || parentDir!).includes('\\') ? '\\' : '/';
      const projectPath =
        directPath ||
        (parentDir!.endsWith(sep)
          ? `${parentDir!}${folderName}`
          : `${parentDir!}${sep}${folderName}`);
      await tauriInvoke<void>('write_mod_project_dir', {
        projectPath,
        files,
        pruneStale: true,
      });
      addRecentLocalProjectPath(projectPath);
      return {
        ok: true,
        mod,
        binding: {
          backend: 'disk-path',
          projectPath,
          modId: mod.meta.id,
          format: 'directory',
          clonedFrom: opts.clonedFrom,
        },
      };
    }

    if (opts.target === 'pick-folder') {
      let dirHandle = opts.dirHandle;
      if (!dirHandle) {
        const picked = await pickWritableDirectoryHandle();
        if (!picked.ok || !picked.handle) {
          return { ok: false, error: picked.error || '未选择本地目录' };
        }
        dirHandle = picked.handle;
      } else {
        const granted = await ensureDirHandlePermission(dirHandle, 'readwrite', true);
        if (!granted) {
          return { ok: false, error: '未获得该本地文件夹的写入权限' };
        }
      }
      await writeFilesToDirHandle(dirHandle, files, true);
      const handleKey = `proj_${mod.meta.id}_${Date.now().toString(36)}`;
      await saveDirectoryHandle(handleKey, dirHandle);
      return {
        ok: true,
        mod,
        binding: {
          backend: 'fs-handle',
          handleKey,
          dirName: dirHandle.name,
          modId: mod.meta.id,
          format: 'directory',
          clonedFrom: opts.clonedFrom,
        },
      };
    }

    // browser-idb fallback (or explicit browser library target)
    await saveStoredMod(mod);
    await saveLocalProjectMeta({
      modId: mod.meta.id,
      clonedFrom: opts.clonedFrom,
      updatedAt: new Date().toISOString(),
    });
    return {
      ok: true,
      mod,
      binding: {
        backend: 'browser-idb',
        modId: mod.meta.id,
        format: 'storage',
        clonedFrom: opts.clonedFrom,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: (err as Error).message || '创建本地工程失败',
    };
  }
}

export async function saveLocalModProject(
  binding: LocalProjectBinding,
  mod: ModPackage
): Promise<{ ok: boolean; error?: string }> {
  try {
    if (binding.backend === 'browser-idb') {
      await saveStoredMod(mod);
      await saveLocalProjectMeta({
        modId: mod.meta.id,
        clonedFrom: binding.clonedFrom,
        updatedAt: new Date().toISOString(),
      });
      return { ok: true };
    }

    if (binding.backend === 'fs-handle') {
      const rootHandle = await getDirectoryHandle(binding.handleKey);
      if (!rootHandle) {
        return { ok: false, error: '找不到已授权的本地文件夹句柄，请重新打开工程目录' };
      }
      const granted = await ensureDirHandlePermission(rootHandle, 'readwrite', true);
      if (!granted) {
        return { ok: false, error: '文件夹读写权限已被收回，请重新授权' };
      }
      const targetHandle = binding.relativePath
        ? await getSubDirHandle(rootHandle, binding.relativePath, true)
        : rootHandle;
      const files = serializeModToProjectFiles(mod, { clonedFrom: binding.clonedFrom });
      await writeFilesToDirHandle(targetHandle, files, true);
      return { ok: true };
    }

    // disk-path
    const cap = await detectLocalWorkspaceCapabilities();
    if (!cap.hasDiskBridge) {
      return { ok: false, error: '当前运行环境无磁盘桥接服务' };
    }

    const files =
      binding.format === 'single-file'
        ? {
            [binding.projectPath.split(/[\\/]/).pop() || `${mod.meta.id}.jyx3mod.json`]:
              JSON.stringify(mod, null, 2),
          }
        : serializeModToProjectFiles(mod, { clonedFrom: binding.clonedFrom });

    if (cap.runtimeKind === 'vite-dev') {
      if (binding.format === 'single-file') {
        const idx = Math.max(binding.projectPath.lastIndexOf('/'), binding.projectPath.lastIndexOf('\\'));
        const parentDir = binding.projectPath.slice(0, idx);
        const fileName = binding.projectPath.slice(idx + 1);
        await fetchFsBridge('/write-project', 'POST', {
          projectPath: parentDir,
          files: { [fileName]: files[fileName] },
          pruneStale: false,
        });
      } else {
        await fetchFsBridge('/write-project', 'POST', {
          projectPath: binding.projectPath,
          files,
          pruneStale: true,
        });
      }
      return { ok: true };
    }

    if (binding.format === 'single-file') {
      const idx = Math.max(
        binding.projectPath.lastIndexOf('/'),
        binding.projectPath.lastIndexOf('\\')
      );
      const parentDir = idx >= 0 ? binding.projectPath.slice(0, idx) : '.';
      const fileName = idx >= 0 ? binding.projectPath.slice(idx + 1) : binding.projectPath;
      await tauriInvoke<void>('write_mod_project_dir', {
        projectPath: parentDir,
        files: { [fileName]: files[fileName] },
        pruneStale: false,
      });
    } else {
      await tauriInvoke<void>('write_mod_project_dir', {
        projectPath: binding.projectPath,
        files,
        pruneStale: true,
      });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message || '保存失败' };
  }
}

export async function reloadLocalModProject(binding: LocalProjectBinding): Promise<{
  ok: boolean;
  mod?: ModPackage;
  marker?: ProjectMarker;
  error?: string;
}> {
  try {
    if (binding.backend === 'browser-idb') {
      return { ok: false, error: '浏览器内存工程无需从磁盘重载' };
    }

    if (binding.backend === 'fs-handle') {
      const rootHandle = await getDirectoryHandle(binding.handleKey);
      if (!rootHandle) {
        return { ok: false, error: '找不到文件夹句柄，请重新打开本地文件夹' };
      }
      const granted = await ensureDirHandlePermission(rootHandle, 'read', true);
      if (!granted) {
        return { ok: false, error: '未获得读取该本地文件夹的权限' };
      }
      const targetHandle = binding.relativePath
        ? await getSubDirHandle(rootHandle, binding.relativePath, false)
        : rootHandle;
      const files = await readFilesFromDirHandle(targetHandle);
      const res = deserializeProjectFilesToMod(files);
      if (!res.ok) return { ok: false, error: res.error };
      return { ok: true, mod: res.mod, marker: res.marker };
    }

    // disk-path
    const cap = await detectLocalWorkspaceCapabilities();
    if (!cap.hasDiskBridge) {
      return { ok: false, error: '当前运行环境无磁盘桥接服务' };
    }
    const files =
      cap.runtimeKind === 'vite-dev'
        ? (
            await fetchFsBridge<{ ok: boolean; files: Record<string, string> }>(
              '/read-project',
              'POST',
              { projectPath: binding.projectPath }
            )
          ).files
        : await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
            projectPath: binding.projectPath,
          });

    const res = deserializeProjectFilesToMod(files);
    if (!res.ok) return { ok: false, error: res.error };
    const report = validateMod(res.mod);
    if (!report.valid) {
      return {
        ok: true,
        mod: res.mod,
        marker: res.marker,
        error: `已重载但存在校验错误: ${report.errors[0]?.message ?? ''}`,
      };
    }
    return { ok: true, mod: res.mod, marker: res.marker };
  } catch (err) {
    return { ok: false, error: (err as Error).message || '读取磁盘工程失败' };
  }
}

export async function openLocalProjectFromPicker(): Promise<{
  ok: boolean;
  mod?: ModPackage;
  binding?: LocalProjectBinding;
  error?: string;
}> {
  try {
    const picker = (window as WindowWithPicker).showDirectoryPicker;
    if (!picker) {
      return { ok: false, error: '当前浏览器不支持选择本地目录（请使用 Chrome/Edge 或桌面端）' };
    }
    const dirHandle = await picker({ mode: 'readwrite' });
    const granted = await ensureDirHandlePermission(dirHandle, 'readwrite', true);
    if (!granted) {
      return { ok: false, error: '未获得该本地文件夹的读写权限' };
    }
    const files = await readFilesFromDirHandle(dirHandle);
    const res = deserializeProjectFilesToMod(files);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    const handleKey = `proj_${res.mod.meta.id}_${Date.now().toString(36)}`;
    await saveDirectoryHandle(handleKey, dirHandle);
    return {
      ok: true,
      mod: res.mod,
      binding: {
        backend: 'fs-handle',
        handleKey,
        dirName: dirHandle.name,
        modId: res.mod.meta.id,
        format: 'directory',
        clonedFrom: res.marker?.clonedFrom,
      },
    };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      return { ok: false, error: '已取消选择目录' };
    }
    return { ok: false, error: (err as Error).message || '打开目录失败' };
  }
}

export async function openLocalProjectFromPath(
  projectPath: string,
  opts: { recordRecent?: boolean } = {}
): Promise<{
  ok: boolean;
  mod?: ModPackage;
  binding?: LocalProjectBinding;
  error?: string;
}> {
  const clean = projectPath.trim();
  if (!clean) return { ok: false, error: '请输入工程目录或 .jyx3mod.json 路径' };
  const cap = await detectLocalWorkspaceCapabilities();
  if (!cap.hasDiskBridge) {
    return { ok: false, error: '当前运行环境不支持按磁盘路径打开，请使用文件夹选择或导入 JSON' };
  }
  try {
    let files: Record<string, string>;
    let format: 'directory' | 'single-file' = 'directory';
    let resolvedPath = clean;
    if (cap.runtimeKind === 'vite-dev') {
      const res = await fetchFsBridge<{
        ok: boolean;
        projectPath: string;
        format: 'directory' | 'single-file';
        files: Record<string, string>;
      }>('/read-project', 'POST', { projectPath: clean });
      files = res.files;
      format = res.format;
      resolvedPath = res.projectPath;
    } else {
      files = await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
        projectPath: clean,
      });
      format = files['mod.manifest.json'] ? 'directory' : 'single-file';
    }
    const parsed = deserializeProjectFilesToMod(files);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    if (opts.recordRecent !== false) {
      addRecentLocalProjectPath(resolvedPath);
    }
    return {
      ok: true,
      mod: parsed.mod,
      binding: {
        backend: 'disk-path',
        projectPath: resolvedPath,
        modId: parsed.mod.meta.id,
        format,
        clonedFrom: parsed.marker?.clonedFrom,
      },
    };
  } catch (err) {
    return { ok: false, error: (err as Error).message || '读取本地工程失败' };
  }
}

export async function pickLocalSourceDirectory(): Promise<{
  ok: boolean;
  handleKey?: string;
  name?: string;
  error?: string;
}> {
  try {
    const picker = (window as WindowWithPicker).showDirectoryPicker;
    if (!picker) {
      return { ok: false, error: '当前浏览器不支持文件夹选择 API' };
    }
    const dirHandle = await picker({ mode: 'readwrite' });
    const granted = await ensureDirHandlePermission(dirHandle, 'readwrite', true);
    if (!granted) {
      return { ok: false, error: '未获得目录访问权限' };
    }
    const handleKey = `src_dir_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    await saveDirectoryHandle(handleKey, dirHandle);
    return { ok: true, handleKey, name: dirHandle.name };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      return { ok: false, error: '已取消选择目录' };
    }
    return { ok: false, error: (err as Error).message || '选择本地目录失败' };
  }
}

export async function scanLocalDirectorySource(
  config: ModSourceConfig,
  opts?: { requestPermission?: boolean }
): Promise<{
  ok: boolean;
  status: 'ready' | 'needs-permission' | 'error';
  sourceName?: string;
  description?: string;
  mods: ModCatalogEntry[];
  error?: string;
}> {
  if (config.localPath) {
    const cap = await detectLocalWorkspaceCapabilities();
    if (!cap.hasDiskBridge) {
      return {
        ok: false,
        status: 'error',
        mods: [],
        error: '当前运行环境不支持扫描本地磁盘路径，请改用文件夹授权或导入 JSON',
      };
    }
    if (cap.runtimeKind === 'vite-dev') {
      try {
        const res = await fetchFsBridge<{
          ok: boolean;
          sourceName: string;
          description: string;
          mods: ModCatalogEntry[];
          error?: string;
        }>('/scan-source', 'POST', { dirPath: config.localPath });
        if (!res.ok) {
          return { ok: false, status: 'error', mods: [], error: res.error || '扫描失败' };
        }
        return {
          ok: true,
          status: 'ready',
          sourceName: res.sourceName,
          description: res.description,
          mods: res.mods,
        };
      } catch (err) {
        return { ok: false, status: 'error', mods: [], error: (err as Error).message };
      }
    }
    const tauriScan = await scanDiskDirTauri(config.localPath);
    if (!tauriScan.ok) {
      return { ok: false, status: 'error', mods: [], error: tauriScan.error };
    }
    return {
      ok: true,
      status: 'ready',
      sourceName: tauriScan.sourceName,
      description: tauriScan.description,
      mods: tauriScan.mods,
    };
  }

  if (config.fsHandleKey) {
    const rootHandle = await getDirectoryHandle(config.fsHandleKey);
    if (!rootHandle) {
      return {
        ok: false,
        status: 'needs-permission',
        mods: [],
        error: '本地目录句柄未找到或已失效，请重新授权文件夹',
      };
    }
    const granted = await ensureDirHandlePermission(
      rootHandle,
      'readwrite',
      Boolean(opts?.requestPermission)
    );
    if (!granted) {
      return {
        ok: false,
        status: 'needs-permission',
        mods: [],
        error: '需要重新点击授权以访问该本地文件夹',
      };
    }

    const mods: ModCatalogEntry[] = [];
    const seen = new Set<string>();
    let sourceName = rootHandle.name || config.name;
    let description = `本地授权目录: ${rootHandle.name}`;

    // 1. Root itself is a split MOD project
    const rootManifest = await tryGetFileText(rootHandle, 'mod.manifest.json');
    if (rootManifest !== null) {
      const files = await readFilesFromDirHandle(rootHandle);
      const res = deserializeProjectFilesToMod(files);
      if (res.ok) {
        sourceName = res.mod.meta.name;
        seen.add(res.mod.meta.id);
        mods.push(
          buildEntryFromModPackage(res.mod, {
            fsHandleKey: config.fsHandleKey,
            fsRelativePath: '',
            projectFormat: 'directory',
            writable: true,
            clonedFrom: res.marker?.clonedFrom,
          })
        );
      }
    }

    // 2. Optional catalog.json inside root
    const catText = await tryGetFileText(rootHandle, 'catalog.json');
    if (catText) {
      try {
        const parsed = parseModSourcePayload(JSON.parse(catText), undefined, sourceName);
        if (parsed.ok) {
          sourceName = parsed.catalog.sourceName || sourceName;
          description = parsed.catalog.description || description;
          for (const entry of parsed.catalog.mods) {
            if (entry.inlinePackage && !seen.has(entry.id)) {
              seen.add(entry.id);
              mods.push({ ...entry, writable: true });
            }
          }
        }
      } catch {
        // ignore bad catalog
      }
    }

    // 3. Immediate subdirectories & single JSON files
    const h = rootHandle as FsHandleExt;
    for await (const ent of h.values()) {
      if (ent.kind === 'directory') {
        const sub = ent as FileSystemDirectoryHandle;
        const subManifest = await tryGetFileText(sub, 'mod.manifest.json');
        if (subManifest !== null) {
          const subFiles = await readFilesFromDirHandle(sub);
          const res = deserializeProjectFilesToMod(subFiles);
          if (res.ok && !seen.has(res.mod.meta.id)) {
            seen.add(res.mod.meta.id);
            mods.push(
              buildEntryFromModPackage(res.mod, {
                fsHandleKey: config.fsHandleKey,
                fsRelativePath: ent.name,
                projectFormat: 'directory',
                writable: true,
                clonedFrom: res.marker?.clonedFrom,
              })
            );
          }
        }
      } else if (
        ent.kind === 'file' &&
        ent.name.endsWith('.json') &&
        ent.name !== 'catalog.json' &&
        ent.name !== '.jyx3-project.json' &&
        ent.name !== 'mod.manifest.json'
      ) {
        try {
          const f = await (ent as FileSystemFileHandle).getFile();
          const pkg = JSON.parse(await f.text()) as unknown;
          const pkgRes = ModPackageSchema.safeParse(pkg);
          if (pkgRes.success && !seen.has(pkgRes.data.meta.id)) {
            seen.add(pkgRes.data.meta.id);
            mods.push(
              buildEntryFromModPackage(pkgRes.data, {
                inlinePackage: pkgRes.data,
                projectFormat: 'single-file',
                writable: false,
              })
            );
          }
        } catch {
          // ignore
        }
      }
    }

    return {
      ok: true,
      status: 'ready',
      sourceName,
      description,
      mods,
    };
  }

  return {
    ok: false,
    status: 'error',
    mods: [],
    error: '本地目录源缺少 localPath 或 fsHandleKey',
  };
}

export async function readModPackageFromLocalEntry(entry: ModCatalogEntry): Promise<{
  mod: ModPackage;
  binding: LocalProjectBinding;
}> {
  if (entry.projectPath) {
    const res = await openLocalProjectFromPath(entry.projectPath);
    if (!res.ok || !res.mod || !res.binding) {
      throw new Error(res.error || `无法读取本地工程: ${entry.projectPath}`);
    }
    return { mod: res.mod, binding: res.binding };
  }

  if (entry.fsHandleKey) {
    const rootHandle = await getDirectoryHandle(entry.fsHandleKey);
    if (!rootHandle) {
      throw new Error('找不到本地目录句柄，请重新授权该数据源');
    }
    const granted = await ensureDirHandlePermission(rootHandle, 'readwrite', true);
    if (!granted) {
      throw new Error('未获得该本地目录的读写权限');
    }
    const targetHandle = entry.fsRelativePath
      ? await getSubDirHandle(rootHandle, entry.fsRelativePath, false)
      : rootHandle;
    const files = await readFilesFromDirHandle(targetHandle);
    const parsed = deserializeProjectFilesToMod(files);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    return {
      mod: parsed.mod,
      binding: {
        backend: 'fs-handle',
        handleKey: entry.fsHandleKey,
        dirName: rootHandle.name,
        relativePath: entry.fsRelativePath || undefined,
        modId: parsed.mod.meta.id,
        format: 'directory',
        clonedFrom: parsed.marker?.clonedFrom ?? entry.clonedFrom,
      },
    };
  }

  if (entry.inlinePackage) {
    const meta = await getLocalProjectMeta(entry.id);
    return {
      mod: entry.inlinePackage,
      binding: {
        backend: 'browser-idb',
        modId: entry.id,
        format: 'storage',
        clonedFrom: meta?.clonedFrom ?? entry.clonedFrom,
      },
    };
  }

  throw new Error(`本地 MOD【${entry.name}】缺少可读工程路径或数据包`);
}

export async function deleteLocalProject(
  binding: LocalProjectBinding
): Promise<{ ok: boolean; error?: string }> {
  try {
    if (binding.backend === 'browser-idb') {
      await deleteStoredMod(binding.modId);
      return { ok: true };
    }
    if (binding.backend === 'disk-path') {
      const cap = await detectLocalWorkspaceCapabilities();
      if (!cap.hasDiskBridge) {
        return { ok: false, error: '当前运行环境无磁盘桥接服务' };
      }
      if (cap.runtimeKind === 'vite-dev') {
        await fetchFsBridge('/delete-project', 'POST', { projectPath: binding.projectPath });
      } else {
        await tauriInvoke<void>('delete_mod_project_dir', {
          projectPath: binding.projectPath,
        });
      }
      removeRecentLocalProjectPath(binding.projectPath);
      return { ok: true };
    }
    return { ok: false, error: '浏览器授权文件夹工程请直接在系统文件管理器中删除' };
  } catch (err) {
    return { ok: false, error: (err as Error).message || '删除本地工程失败' };
  }
}
