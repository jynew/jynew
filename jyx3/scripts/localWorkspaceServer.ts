import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  deserializeProjectFilesToMod,
  inferAssetFormatFromPath,
  inferModelFormatFromPath,
  isProjectDirContent,
  MANAGED_PRUNE_PREFIXES,
  PROJECT_DIR_NOT_EMPTY,
  wrapperCandidates,
} from '../src/core/mod/modProjectFormat';
import { ModPackageSchema } from '../src/core/schema/modSchema';
import {
  buildEntryFromModPackage,
  parseModSourcePayload,
  type ModCatalogEntry,
  type ModSourceConfig,
} from '../src/core/store/modSourceSchema';

export function isSafeRelativePath(rel: string): boolean {
  if (!rel || typeof rel !== 'string') return false;
  if (rel.includes('\0')) return false;
  const normalized = rel.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return false;
  const segments = normalized.split('/');
  if (segments.some((s) => s === '..' || s === '.')) return false;
  return true;
}

function resolveInsideRoot(rootDir: string, rel: string): string {
  if (!isSafeRelativePath(rel)) {
    throw new Error(`非法相对路径: ${rel}`);
  }
  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(absRoot, rel.replace(/\\/g, '/'));
  const relBack = path.relative(absRoot, absTarget);
  if (relBack.startsWith('..') || path.isAbsolute(relBack)) {
    throw new Error(`路径越界: ${rel}`);
  }
  return absTarget;
}

export interface ReadDiskProjectResult {
  projectPath: string;
  format: 'directory' | 'single-file';
  files: Record<string, string>;
  discoveredAssets?: Array<{ path: string; sizeBytes: number }>;
  mtimeMs: number;
}

const ASSET_MIME_TYPES: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json; charset=utf-8',
  '.fbx': 'application/octet-stream',
  '.obj': 'text/plain; charset=utf-8',
  '.mtl': 'text/plain; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.tga': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function resolveAssetInsideProject(rawProjectPath: string, rawRelPath: string): {
  absRoot: string;
  normRel: string;
  absFile: string;
} {
  const absRoot = path.resolve(rawProjectPath);
  const normRel = rawRelPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!isSafeRelativePath(normRel) || !normRel.startsWith('assets/')) {
    throw new Error(`非法资源路径（必须位于 assets/ 目录下）: ${rawRelPath}`);
  }
  const absFile = resolveInsideRoot(absRoot, normRel);
  return { absRoot, normRel, absFile };
}

export function writeProjectAssetToDisk(
  rawProjectPath: string,
  relPath: string,
  data: Buffer
): { relPath: string; sizeBytes: number } {
  const { absRoot, normRel, absFile } = resolveAssetInsideProject(rawProjectPath, relPath);
  fs.mkdirSync(absRoot, { recursive: true });
  fs.mkdirSync(path.dirname(absFile), { recursive: true });
  fs.writeFileSync(absFile, data);
  return { relPath: normRel, sizeBytes: data.byteLength };
}

export function readProjectAssetFromDisk(
  rawProjectPath: string,
  relPath: string
): { buffer: Buffer; contentType: string } {
  const { absFile } = resolveAssetInsideProject(rawProjectPath, relPath);
  if (!fs.existsSync(absFile) || !fs.statSync(absFile).isFile()) {
    throw new Error(`资源文件不存在: ${relPath}`);
  }
  const ext = path.extname(absFile).toLowerCase();
  return {
    buffer: fs.readFileSync(absFile),
    contentType: ASSET_MIME_TYPES[ext] ?? 'application/octet-stream',
  };
}

export function listProjectModelAssetsOnDisk(
  rawProjectPath: string
): Array<{ path: string; sizeBytes: number }> {
  const absRoot = path.resolve(rawProjectPath);
  const assetsRoot = path.join(absRoot, 'assets');
  if (!fs.existsSync(assetsRoot) || !fs.statSync(assetsRoot).isDirectory()) {
    return [];
  }
  const out: Array<{ path: string; sizeBytes: number }> = [];
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        const rel = path.relative(absRoot, full).replace(/\\/g, '/');
        const isModelsDir = rel.toLowerCase().startsWith('assets/models/');
        const ok = isModelsDir
          ? Boolean(inferModelFormatFromPath(ent.name))
          : Boolean(inferAssetFormatFromPath(ent.name));
        if (ok) {
          const st = fs.statSync(full);
          out.push({ path: rel, sizeBytes: st.size });
        }
      }
    }
  };
  walk(assetsRoot);
  out.sort((a, b) => a.path.localeCompare(b.path));
  return out;
}

export function deleteProjectAssetFromDisk(
  rawProjectPath: string,
  relPath: string
): { deleted: boolean } {
  const { absFile } = resolveAssetInsideProject(rawProjectPath, relPath);
  if (!fs.existsSync(absFile)) {
    return { deleted: false };
  }
  fs.rmSync(absFile, { force: true });
  return { deleted: true };
}

export function readProjectFromDisk(rawProjectPath: string): ReadDiskProjectResult {
  const absPath = path.resolve(rawProjectPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`路径不存在: ${absPath}`);
  }
  const stat = fs.statSync(absPath);
  if (stat.isFile()) {
    const content = fs.readFileSync(absPath, 'utf-8');
    return {
      projectPath: absPath,
      format: 'single-file',
      files: { [path.basename(absPath)]: content },
      mtimeMs: stat.mtimeMs,
    };
  }

  const files: Record<string, string> = {};
  let latestMtime = stat.mtimeMs;

  const tryRead = (rel: string) => {
    const p = path.join(absPath, rel);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      const st = fs.statSync(p);
      if (st.mtimeMs > latestMtime) latestMtime = st.mtimeMs;
      files[rel] = fs.readFileSync(p, 'utf-8');
    }
  };

  tryRead('.jyx3-project.json');
  tryRead('mod.manifest.json');
  tryRead('AGENTS.md');
  tryRead('tsconfig.json');
  tryRead('.jyx3/jyx3.d.ts');
  tryRead('ai/ai-context.json');

  const readSubdir = (
    sub: string,
    extFilter: (name: string) => boolean,
    recursive = false
  ) => {
    const subDir = path.join(absPath, sub);
    if (!fs.existsSync(subDir) || !fs.statSync(subDir).isDirectory()) return;
    const walk = (dir: string, relPrefix: string) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          if (recursive) walk(p, `${relPrefix}/${ent.name}`);
          continue;
        }
        if (!ent.isFile() || !extFilter(ent.name)) continue;
        const st = fs.statSync(p);
        if (st.mtimeMs > latestMtime) latestMtime = st.mtimeMs;
        files[`${relPrefix}/${ent.name}`] = fs.readFileSync(p, 'utf-8');
      }
    };
    walk(subDir, sub);
  };

  readSubdir('data', (n) => n.endsWith('.json'));
  readSubdir('locales', (n) => n.endsWith('.json'));
  readSubdir('scenes', (n) => n.endsWith('.scene.json'));
  readSubdir('events', (n) => n.endsWith('.event.json'));
  readSubdir('scripts', (n) => n.endsWith('.ts'), true);

  if (!files['mod.manifest.json']) {
    for (const ent of fs.readdirSync(absPath, { withFileTypes: true })) {
      if (!ent.isFile() || !ent.name.endsWith('.json')) continue;
      if (ent.name === '.jyx3-project.json' || ent.name === 'catalog.json') continue;
      const p = path.join(absPath, ent.name);
      const st = fs.statSync(p);
      if (st.mtimeMs > latestMtime) latestMtime = st.mtimeMs;
      files[ent.name] = fs.readFileSync(p, 'utf-8');
    }
  }

  return {
    projectPath: absPath,
    format: files['mod.manifest.json'] ? 'directory' : 'single-file',
    files,
    discoveredAssets: files['mod.manifest.json'] ? listProjectModelAssetsOnDisk(absPath) : [],
    mtimeMs: latestMtime,
  };
}

export function assertSafeProjectTargetDir(
  rawProjectPath: string,
  archivedReadOnlyDir?: string
): string {
  const absRoot = path.resolve(rawProjectPath);
  const parsed = path.parse(absRoot);
  if (absRoot === parsed.root) {
    throw new Error(`安全保护：禁止直接操作磁盘根目录: ${absRoot}`);
  }
  const normLower = absRoot.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
  const homeLower = os.homedir().replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
  if (normLower === homeLower) {
    throw new Error(`安全保护：禁止直接以用户主目录作为 MOD 工程目录: ${absRoot}`);
  }
  const forbiddenPrefixes = [
    '/etc',
    '/usr',
    '/bin',
    '/sbin',
    '/system',
    '/library',
    'c:/windows',
    'c:/program files',
    'c:/program files (x86)',
  ];
  for (const prefix of forbiddenPrefixes) {
    if (normLower === prefix || normLower.startsWith(`${prefix}/`)) {
      throw new Error(`安全保护：禁止在系统目录执行写入/删除操作: ${absRoot}`);
    }
  }
  if (archivedReadOnlyDir) {
    const roLower = path
      .resolve(archivedReadOnlyDir)
      .replace(/\\/g, '/')
      .toLowerCase()
      .replace(/\/+$/, '');
    if (normLower === roLower || normLower.startsWith(`${roLower}/`)) {
      throw new Error(`安全保护：禁止写入或删除已封存只读目录: ${absRoot}`);
    }
  }
  return absRoot;
}

/** Creates a project in a new or empty directory; never overwrites existing files. */
export function createProjectOnDisk(
  rawProjectPath: string,
  files: Record<string, string>,
  archivedReadOnlyDir?: string
): { projectPath: string; writtenCount: number } {
  const absRoot = assertSafeProjectTargetDir(rawProjectPath, archivedReadOnlyDir);
  if (
    fs.existsSync(absRoot) &&
    (!fs.statSync(absRoot).isDirectory() || fs.readdirSync(absRoot).some(isProjectDirContent))
  ) {
    throw new Error(`${PROJECT_DIR_NOT_EMPTY}: ${absRoot}`);
  }
  return writeProjectToDisk(absRoot, files, false, archivedReadOnlyDir);
}

export function writeProjectToDisk(
  rawProjectPath: string,
  files: Record<string, string>,
  pruneStale = true,
  archivedReadOnlyDir?: string
): { projectPath: string; writtenCount: number } {
  const absRoot = assertSafeProjectTargetDir(rawProjectPath, archivedReadOnlyDir);
  fs.mkdirSync(absRoot, { recursive: true });

  // On case-insensitive systems a rewritten file keeps its old casing on disk.
  const foldCase = process.platform === 'win32' || process.platform === 'darwin';
  const pruneKey = (key: string) => (foldCase ? key.toLowerCase() : key);
  const normalizedKeys = new Set<string>();
  let writtenCount = 0;

  for (const [rawKey, content] of Object.entries(files)) {
    const normKey = rawKey.replace(/\\/g, '/').replace(/^\.\//, '');
    const absFile = resolveInsideRoot(absRoot, normKey);
    let existingIsCrlf = false;
    if (fs.existsSync(absFile) && fs.statSync(absFile).isFile()) {
      const existing = fs.readFileSync(absFile, 'utf-8');
      existingIsCrlf = existing.includes('\r\n');
      if (
        existing === content ||
        (existingIsCrlf && !content.includes('\r') && existing.replace(/\r\n/g, '\n') === content)
      ) {
        normalizedKeys.add(pruneKey(normKey));
        continue;
      }
    }
    fs.mkdirSync(path.dirname(absFile), { recursive: true });
    const outContent = existingIsCrlf && !content.includes('\r') ? content.replace(/\n/g, '\r\n') : content;
    fs.writeFileSync(absFile, outContent, 'utf-8');
    normalizedKeys.add(pruneKey(normKey));
    writtenCount++;
  }

  if (pruneStale) {
    for (const prefix of MANAGED_PRUNE_PREFIXES) {
      const subName = prefix.slice(0, -1);
      const subDir = path.join(absRoot, subName);
      if (!fs.existsSync(subDir) || !fs.statSync(subDir).isDirectory()) continue;
      const pruneWalk = (dir: string, relPrefix: string) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) {
            if (subName === 'scripts') pruneWalk(full, `${relPrefix}/${ent.name}`);
            continue;
          }
          if (!ent.isFile()) continue;
          const isManaged =
            (subName === 'scenes' && ent.name.endsWith('.scene.json')) ||
            (subName === 'events' && ent.name.endsWith('.event.json')) ||
            (subName === 'scripts' && ent.name.endsWith('.ts'));
          if (!isManaged) continue;
          const rel = `${relPrefix}/${ent.name}`;
          if (!normalizedKeys.has(pruneKey(rel))) {
            fs.rmSync(full, { force: true });
          }
        }
      };
      pruneWalk(subDir, subName);
    }
  }

  return { projectPath: absRoot, writtenCount };
}

export function deleteProjectFromDisk(
  rawProjectPath: string,
  archivedReadOnlyDir?: string
): { deleted: boolean } {
  const absPath = assertSafeProjectTargetDir(rawProjectPath, archivedReadOnlyDir);
  if (!fs.existsSync(absPath)) {
    return { deleted: false };
  }
  const stat = fs.statSync(absPath);
  if (stat.isFile()) {
    if (!absPath.endsWith('.jyx3mod.json') && !absPath.endsWith('.json')) {
      throw new Error('仅允许删除 .jyx3mod.json / .json 工程文件');
    }
    fs.rmSync(absPath, { force: true });
    return { deleted: true };
  }

  const hasMarker =
    fs.existsSync(path.join(absPath, '.jyx3-project.json')) ||
    fs.existsSync(path.join(absPath, 'mod.manifest.json'));
  if (!hasMarker) {
    throw new Error('安全保护：仅允许删除包含 .jyx3-project.json 或 mod.manifest.json 的 MOD 工程目录');
  }
  fs.rmSync(absPath, { recursive: true, force: true });
  return { deleted: true };
}

export interface ScanLocalSourceResult {
  ok: boolean;
  dirPath: string;
  sourceName: string;
  description: string;
  mods: ModCatalogEntry[];
  error?: string;
}

const IGNORED_SINGLE_JSON = new Set([
  'catalog.json',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'mod.manifest.json',
  '.jyx3-project.json',
]);

/** `dir`, or the only project folder inside it (`<id>/<id>/`, as zip extraction leaves it). */
export function resolveWrappedProjectDir(dir: string): string {
  const hasManifest = (d: string) => fs.existsSync(path.join(d, 'mod.manifest.json'));
  if (hasManifest(dir) || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return dir;
  const subDirs = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
  const hits = wrapperCandidates(subDirs).filter((e) => hasManifest(path.join(dir, e.name)));
  return hits.length === 1 ? path.join(dir, hits[0].name) : dir;
}

export function scanLocalSourceDirectory(rawDirPath: string): ScanLocalSourceResult {
  const absDir = path.resolve(rawDirPath);
  if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) {
    return {
      ok: false,
      dirPath: absDir,
      sourceName: path.basename(absDir) || absDir,
      description: '',
      mods: [],
      error: `目录不存在: ${absDir}`,
    };
  }

  const mods: ModCatalogEntry[] = [];
  const seenPaths = new Set<string>();
  const seenIds = new Set<string>();
  let sourceName = path.basename(absDir) || '本地目录源';
  let description = `本地目录 ${absDir}`;

  const pushEntry = (entry: ModCatalogEntry) => {
    const pKey = entry.projectPath ? path.resolve(entry.projectPath) : '';
    if (pKey && seenPaths.has(pKey)) return;
    if (seenIds.has(entry.id) && !pKey) return;
    if (pKey) seenPaths.add(pKey);
    seenIds.add(entry.id);
    mods.push(entry);
  };

  // 1. Directory itself is a split MOD project
  if (fs.existsSync(path.join(absDir, 'mod.manifest.json'))) {
    try {
      const read = readProjectFromDisk(absDir);
      const res = deserializeProjectFilesToMod(read.files);
      if (res.ok) {
        sourceName = res.mod.meta.name;
        pushEntry(
          buildEntryFromModPackage(res.mod, {
            projectPath: absDir,
            projectFormat: 'directory',
            writable: true,
            updatedAt: new Date(read.mtimeMs).toISOString(),
            clonedFrom: res.marker?.clonedFrom,
            tags: res.mod.meta.tags?.length ? res.mod.meta.tags : ['本地工程'],
          })
        );
      }
    } catch {
      // ignore invalid project
    }
  }

  // 2. Optional catalog.json inside directory
  const catalogFile = path.join(absDir, 'catalog.json');
  if (fs.existsSync(catalogFile) && fs.statSync(catalogFile).isFile()) {
    try {
      const rawCat = JSON.parse(fs.readFileSync(catalogFile, 'utf-8')) as unknown;
      const parsed = parseModSourcePayload(rawCat, undefined, sourceName);
      if (parsed.ok) {
        sourceName = parsed.catalog.sourceName || sourceName;
        description = parsed.catalog.description || description;
        for (const entry of parsed.catalog.mods) {
          let resolvedProjectPath = entry.projectPath;
          let projectFormat = entry.projectFormat;
          let writable = entry.writable;
          if (!resolvedProjectPath && entry.packageUrl && !/^https?:/i.test(entry.packageUrl)) {
            const candidate = path.resolve(absDir, entry.packageUrl.replace(/^\//, ''));
            if (fs.existsSync(candidate)) {
              resolvedProjectPath = candidate;
              const st = fs.statSync(candidate);
              projectFormat = st.isDirectory() ? 'directory' : 'single-file';
              writable = writable ?? true;
            }
          }
          pushEntry({
            ...entry,
            projectPath: resolvedProjectPath,
            projectFormat,
            writable: writable ?? Boolean(resolvedProjectPath || entry.inlinePackage),
          });
        }
      }
    } catch {
      // ignore invalid catalog.json
    }
  }

  // 3. Immediate subdirectories containing mod.manifest.json
  for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const child = path.join(absDir, ent.name);
    const subDir = seenPaths.has(absDir) ? child : resolveWrappedProjectDir(child);
    if (!fs.existsSync(path.join(subDir, 'mod.manifest.json'))) continue;
    try {
      const read = readProjectFromDisk(subDir);
      const res = deserializeProjectFilesToMod(read.files);
      if (res.ok) {
        pushEntry(
          buildEntryFromModPackage(res.mod, {
            projectPath: subDir,
            projectFormat: 'directory',
            writable: true,
            updatedAt: new Date(read.mtimeMs).toISOString(),
            clonedFrom: res.marker?.clonedFrom,
            tags: res.mod.meta.tags?.length ? res.mod.meta.tags : ['本地工程'],
          })
        );
      }
    } catch {
      // skip invalid subdir
    }
  }

  // 4. Immediate single-file *.jyx3mod.json / valid ModPackage *.json
  for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
    if (!ent.isFile() || !ent.name.endsWith('.json')) continue;
    if (IGNORED_SINGLE_JSON.has(ent.name)) continue;
    const filePath = path.join(absDir, ent.name);
    try {
      const st = fs.statSync(filePath);
      const parsedJson = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
      const pkgRes = ModPackageSchema.safeParse(parsedJson);
      if (pkgRes.success) {
        pushEntry(
          buildEntryFromModPackage(pkgRes.data, {
            projectPath: filePath,
            projectFormat: 'single-file',
            writable: true,
            packageSizeBytes: st.size,
            updatedAt: st.mtime.toISOString(),
            tags: pkgRes.data.meta.tags?.length ? pkgRes.data.meta.tags : ['本地文件'],
          })
        );
      }
    } catch {
      // skip non-mod json
    }
  }

  return {
    ok: true,
    dirPath: absDir,
    sourceName,
    description,
    mods,
  };
}

function directoryHasModMarkers(dirPath: string): boolean {
  try {
    if (fs.existsSync(path.join(dirPath, 'mod.manifest.json'))) return true;
    if (fs.existsSync(path.join(dirPath, 'catalog.json'))) return true;
    for (const ent of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (ent.isDirectory() && fs.existsSync(path.join(dirPath, ent.name, 'mod.manifest.json'))) {
        return true;
      }
      if (ent.isFile() && ent.name.endsWith('.jyx3mod.json')) {
        return true;
      }
    }
  } catch {
    // ignore permission errors
  }
  return false;
}

function directoryMatchesChildHints(dirPath: string, childHints: readonly string[]): boolean {
  try {
    const actual = new Set(fs.readdirSync(dirPath).map((n) => n.toLowerCase()));
    if (childHints.length === 0) {
      return actual.size === 0;
    }
    const normHints = childHints.map((h) => h.trim().toLowerCase()).filter(Boolean);
    if (normHints.length === 0) return actual.size === 0;
    return normHints.every((h) => actual.has(h));
  } catch {
    return false;
  }
}

/**
 * Safely resolves a single folder name (from an expired browser FileSystemDirectoryHandle)
 * against high-probability local roots without doing a slow full-disk scan.
 */
export function resolveLocalDirectoryByName(
  rawDirName: string,
  projectRoot: string,
  opts: { recentProjectPaths?: string[]; childHints?: string[] } = {}
): { ok: boolean; dirPath?: string; candidates: string[]; error?: string } {
  const dirName = rawDirName.trim();
  if (
    !dirName ||
    dirName === '.' ||
    dirName === '..' ||
    /[\\/:*?"<>|\0]/.test(dirName)
  ) {
    return { ok: false, candidates: [], error: '目录名不合法' };
  }

  const defaultWorkspaceDir = path.resolve(projectRoot, 'local-mods');
  const workspaceParent = path.dirname(path.resolve(projectRoot));
  const projectDriveRoot = path.parse(path.resolve(projectRoot)).root;
  const homeDir = os.homedir();

  const searchParents: string[] = [
    defaultWorkspaceDir,
    path.resolve(projectRoot),
    workspaceParent,
    projectDriveRoot,
    homeDir,
    path.join(homeDir, 'Desktop'),
    path.join(homeDir, 'Documents'),
    path.join(homeDir, 'Downloads'),
  ];

  for (const rp of opts.recentProjectPaths ?? []) {
    const clean = rp?.trim();
    if (!clean) continue;
    const parent = path.dirname(path.resolve(clean));
    searchParents.push(parent, path.dirname(parent));
  }

  if (process.platform === 'win32') {
    for (const letter of ['C', 'D', 'E', 'F']) {
      searchParents.push(`${letter}:\\`);
    }
  }

  const seenParents = new Set<string>();
  const matches: string[] = [];
  const seenMatches = new Set<string>();

  for (const parent of searchParents) {
    if (!parent) continue;
    const parentKey = parent.toLowerCase();
    if (seenParents.has(parentKey)) continue;
    seenParents.add(parentKey);

    const candidate = path.resolve(parent, dirName);
    const candKey = candidate.toLowerCase();
    if (seenMatches.has(candKey)) continue;
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        seenMatches.add(candKey);
        matches.push(candidate);
      }
    } catch {
      // ignore inaccessible drives/folders
    }
  }

  if (matches.length === 0) {
    return { ok: false, candidates: [], error: `未在常见本地目录中找到文件夹 "${dirName}"` };
  }

  if (Array.isArray(opts.childHints)) {
    const hinted = matches.filter((m) => directoryMatchesChildHints(m, opts.childHints!));
    if (hinted.length === 1) {
      return { ok: true, dirPath: hinted[0], candidates: hinted };
    }
    if (hinted.length > 1) {
      const withMod = hinted.filter(directoryHasModMarkers);
      if (withMod.length === 1) {
        return { ok: true, dirPath: withMod[0], candidates: withMod };
      }
      return { ok: true, dirPath: hinted[0], candidates: hinted };
    }
    return { ok: false, candidates: matches, error: `找到同名目录但内容不匹配` };
  }

  if (matches.length === 1) {
    return { ok: true, dirPath: matches[0], candidates: matches };
  }

  const withMods = matches.filter(directoryHasModMarkers);
  if (withMods.length === 1) {
    return { ok: true, dirPath: withMods[0], candidates: withMods };
  }
  return { ok: true, dirPath: (withMods[0] ?? matches[0]), candidates: matches };
}

function isLoopbackRequest(req: IncomingMessage): boolean {
  const remote = req.socket?.remoteAddress || '';
  const isLocalAddr =
    remote === '127.0.0.1' ||
    remote === '::1' ||
    remote === '::ffff:127.0.0.1' ||
    remote === '';
  if (!isLocalAddr) return false;
  const host = (req.headers.host || '').split(':')[0].toLowerCase();
  if (!host) return true;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export function validateBridgeRequestSecurity(
  req: Pick<IncomingMessage, 'method' | 'headers' | 'socket'>
): { ok: true } | { ok: false; status: number; error: string } {
  if (!isLoopbackRequest(req as IncomingMessage)) {
    return {
      ok: false,
      status: 403,
      error: '仅允许本机回环请求访问本地文件系统桥接',
    };
  }

  const method = (req.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    return {
      ok: false,
      status: 403,
      error: '禁止跨源预检请求访问本地文件系统桥接',
    };
  }

  const reqHost = String(req.headers.host || '').trim().toLowerCase();
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return {
      ok: false,
      status: 403,
      error: `已拦截跨源请求 (Sec-Fetch-Site: ${secFetchSite})`,
    };
  }

  const origin = String(req.headers.origin || '').trim();
  if (origin) {
    try {
      const originUrl = new URL(origin);
      if (
        (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') ||
        (reqHost && originUrl.host.toLowerCase() !== reqHost)
      ) {
        return {
          ok: false,
          status: 403,
          error: `已拦截非同源 Origin 请求: ${origin}`,
        };
      }
    } catch {
      return {
        ok: false,
        status: 403,
        error: `无效的 Origin 请求头: ${origin}`,
      };
    }
  }

  if (method !== 'GET' && method !== 'HEAD') {
    const referer = String(req.headers.referer || '').trim();
    if (referer && reqHost) {
      try {
        const refUrl = new URL(referer);
        if (refUrl.host.toLowerCase() !== reqHost) {
          return {
            ok: false,
            status: 403,
            error: `已拦截跨源 Referer 写请求: ${referer}`,
          };
        }
      } catch {
        return {
          ok: false,
          status: 403,
          error: '无效的 Referer 请求头',
        };
      }
    }

    // Require a CORS non-simple header on every mutating POST so browsers cannot send simple CSRF POSTs
    const contentType = String(req.headers['content-type'] || '').trim().toLowerCase();
    const hasBridgeHeader = String(req.headers['x-jyx3-bridge'] || '').trim() === '1';
    const hasAssetHeaders =
      typeof req.headers['x-jyx3-project-path'] === 'string' &&
      typeof req.headers['x-jyx3-asset-path'] === 'string';
    const hasJsonContentType = contentType.startsWith('application/json');
    if (!hasBridgeHeader && !hasAssetHeaders && !hasJsonContentType) {
      return {
        ok: false,
        status: 403,
        error: '写请求必须携带同源 JSON Content-Type 或 X-JYX3-Bridge 校验头（防止跨站 CSRF）',
      };
    }
  }

  return { ok: true };
}

function readRequestBuffer(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readRequestJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf-8').trim();
        resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export interface PersistedWorkspaceState {
  version: 1;
  userSources: ModSourceConfig[];
  recentProjectPaths: string[];
  hiddenProjectPaths: string[];
  updatedAt: string;
}

export function getWorkspaceStateFilePath(): string {
  return path.join(os.homedir(), '.jyx3', 'workspace-state.json');
}

export function readWorkspaceStateFromDisk(
  stateFilePath = getWorkspaceStateFilePath()
): PersistedWorkspaceState {
  const empty: PersistedWorkspaceState = {
    version: 1,
    userSources: [],
    recentProjectPaths: [],
    hiddenProjectPaths: [],
    updatedAt: '',
  };
  try {
    if (!fs.existsSync(stateFilePath)) return empty;
    const raw = fs.readFileSync(stateFilePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspaceState>;
    return {
      version: 1,
      userSources: Array.isArray(parsed.userSources) ? parsed.userSources : [],
      recentProjectPaths: Array.isArray(parsed.recentProjectPaths)
        ? parsed.recentProjectPaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        : [],
      hiddenProjectPaths: Array.isArray(parsed.hiddenProjectPaths)
        ? parsed.hiddenProjectPaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return empty;
  }
}

export function writeWorkspaceStateToDisk(
  patch: Partial<PersistedWorkspaceState>,
  stateFilePath = getWorkspaceStateFilePath()
): PersistedWorkspaceState {
  const prev = readWorkspaceStateFromDisk(stateFilePath);
  const next: PersistedWorkspaceState = {
    version: 1,
    userSources: Array.isArray(patch.userSources) ? patch.userSources : prev.userSources,
    recentProjectPaths: Array.isArray(patch.recentProjectPaths)
      ? patch.recentProjectPaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : prev.recentProjectPaths,
    hiddenProjectPaths: Array.isArray(patch.hiddenProjectPaths)
      ? patch.hiddenProjectPaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : prev.hiddenProjectPaths,
    updatedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(stateFilePath), { recursive: true });
  fs.writeFileSync(stateFilePath, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function openLocalProjectDirInExplorer(
  rawProjectPath: string,
  archivedReadOnlyDir?: string,
  subPath?: string
): { openedDir: string } {
  const absPath = path.resolve(rawProjectPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`工程目录不存在: ${absPath}`);
  }
  const stat = fs.statSync(absPath);
  const baseDir = stat.isFile() ? path.dirname(absPath) : absPath;
  if (!fs.existsSync(baseDir) || !fs.statSync(baseDir).isDirectory()) {
    throw new Error(`目标不是有效目录: ${baseDir}`);
  }
  assertSafeProjectTargetDir(baseDir, archivedReadOnlyDir);

  let targetPath = baseDir;
  let revealFile = false;
  if (subPath && subPath.trim()) {
    const cleanRel = subPath
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .split('/')
      .filter((s) => s && s !== '.');
    if (cleanRel.some((s) => s === '..')) {
      throw new Error(`非法子路径: ${subPath}`);
    }
    let resolved = path.resolve(baseDir, ...cleanRel);
    while (!fs.existsSync(resolved) && resolved !== baseDir) {
      const parent = path.dirname(resolved);
      if (parent === resolved) break;
      resolved = parent;
    }
    if (fs.existsSync(resolved)) {
      targetPath = resolved;
      revealFile = fs.statSync(resolved).isFile();
    }
  }

  if (process.platform === 'win32') {
    const args = revealFile ? [`/select,${targetPath}`] : [targetPath];
    const child = spawn('explorer.exe', args, {
      detached: true,
      stdio: 'ignore',
      shell: false,
    });
    child.unref();
  } else if (process.platform === 'darwin') {
    const args = revealFile ? ['-R', targetPath] : [targetPath];
    const child = spawn('open', args, {
      detached: true,
      stdio: 'ignore',
      shell: false,
    });
    child.unref();
  } else {
    const dir = revealFile ? path.dirname(targetPath) : targetPath;
    const child = spawn('xdg-open', [dir], {
      detached: true,
      stdio: 'ignore',
      shell: false,
    });
    child.unref();
  }

  return { openedDir: targetPath };
}

function validateSafeProjectExcelRelPath(relPath: string): string {
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!norm.startsWith('excel/') || !norm.toLowerCase().endsWith('.xlsx')) {
    throw new Error(`非法 Excel 路径（须位于 excel/*.xlsx）: ${relPath}`);
  }
  const segs = norm.split('/');
  if (segs.some((s) => !s || s === '.' || s === '..')) {
    throw new Error(`非法 Excel 路径段: ${relPath}`);
  }
  return norm;
}

function listProjectExcelFilesOnDisk(projectPath: string): string[] {
  const root = path.resolve(projectPath);
  const excelDir = path.join(root, 'excel');
  if (!fs.existsSync(excelDir) || !fs.statSync(excelDir).isDirectory()) return [];
  const results: string[] = [];
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name.startsWith('~$') || ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.name.toLowerCase().endsWith('.xlsx')) {
        results.push(path.relative(root, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(excelDir);
  return results.sort();
}

export function createLocalWorkspaceMiddleware(projectRoot: string) {
  const defaultWorkspaceDir = path.resolve(projectRoot, 'local-mods');
  const archivedJyx2Dir = path.resolve(projectRoot, '..', 'jyx2');

  return async (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void
  ): Promise<void> => {
    const rawUrl = (req.url || '').split('?')[0];
    if (!rawUrl.startsWith('/__jyx3_fs__')) {
      next();
      return;
    }

    const secCheck = validateBridgeRequestSecurity(req);
    if (!secCheck.ok) {
      sendJson(res, secCheck.status, { ok: false, error: secCheck.error });
      return;
    }

    try {
      if (rawUrl === '/__jyx3_fs__/info' && req.method === 'GET') {
        sendJson(res, 200, {
          available: true,
          defaultWorkspaceDir,
          platform: process.platform,
        });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/create-team-debug' && req.method === 'GET') {
        const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const modId = (parsedUrl.searchParams.get('modId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const dirParam = (parsedUrl.searchParams.get('dir') || '').trim();
        const candidates: string[] = [];
        if (dirParam && !dirParam.includes('..') && !path.isAbsolute(dirParam)) {
          const baseDir = path.resolve(defaultWorkspaceDir, dirParam);
          if (baseDir.startsWith(path.resolve(defaultWorkspaceDir))) {
            if (modId) candidates.push(path.join(baseDir, `${modId}.CreateTeamDebug.txt`));
            candidates.push(path.join(baseDir, 'CreateTeamDebug.txt'));
          }
        }
        if (modId) candidates.push(path.resolve(process.cwd(), `${modId}.CreateTeamDebug.txt`));
        candidates.push(path.resolve(process.cwd(), 'CreateTeamDebug.txt'));
        for (const fp of candidates) {
          if (fs.existsSync(fp) && fs.statSync(fp).isFile() && fs.statSync(fp).size <= 256 * 1024) {
            sendJson(res, 200, {
              ok: true,
              text: fs.readFileSync(fp, 'utf8'),
              sourcePath: fp,
            });
            return;
          }
        }
        sendJson(res, 200, { ok: true, text: null, sourcePath: null });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/workspace-state' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, state: readWorkspaceStateFromDisk() });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/workspace-state' && req.method === 'POST') {
        const stateBody = await readRequestJson(req);
        const patch: Partial<PersistedWorkspaceState> = {};
        if (Array.isArray(stateBody.userSources)) {
          patch.userSources = stateBody.userSources as ModSourceConfig[];
        }
        if (Array.isArray(stateBody.recentProjectPaths)) {
          patch.recentProjectPaths = stateBody.recentProjectPaths as string[];
        }
        if (Array.isArray(stateBody.hiddenProjectPaths)) {
          patch.hiddenProjectPaths = stateBody.hiddenProjectPaths as string[];
        }
        const state = writeWorkspaceStateToDisk(patch);
        sendJson(res, 200, { ok: true, state });
        return;
      }

      if (rawUrl.startsWith('/__jyx3_fs__/asset/') && (req.method === 'GET' || req.method === 'HEAD')) {
        const rest = rawUrl.slice('/__jyx3_fs__/asset/'.length);
        const slashIdx = rest.indexOf('/');
        if (slashIdx <= 0) {
          sendJson(res, 400, { ok: false, error: '无效的资源 URL' });
          return;
        }
        const token = rest.slice(0, slashIdx);
        const relEncoded = rest.slice(slashIdx + 1);
        const base64 = token.replace(/-/g, '+').replace(/_/g, '/');
        const projectPath = Buffer.from(base64, 'base64').toString('utf-8');
        const relPath = decodeURIComponent(relEncoded);
        let asset: { buffer: Buffer; contentType: string } | null = null;
        for (const rootDir of [
          projectPath,
          path.join(projectRoot, 'dist'),
          path.join(projectRoot, 'public'),
        ]) {
          try {
            asset = readProjectAssetFromDisk(rootDir, relPath);
            break;
          } catch {
            // Try next fallback root
          }
        }
        if (!asset) {
          sendJson(res, 404, { ok: false, error: `资源文件不存在: ${relPath}` });
          return;
        }
        const total = asset.buffer.length;
        const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('Content-Type', asset.contentType);
        if (rangeHeader) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
          if (!match || total === 0) {
            res.statusCode = 416;
            res.setHeader('Content-Range', `bytes */${total}`);
            res.end();
            return;
          }
          const start = match[1]
            ? Number(match[1])
            : match[2]
              ? Math.max(0, total - Number(match[2]))
              : NaN;
          const end = match[1]
            ? match[2]
              ? Math.min(total - 1, Number(match[2]))
              : total - 1
            : total - 1;
          if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= total || end < start) {
            res.statusCode = 416;
            res.setHeader('Content-Range', `bytes */${total}`);
            res.end();
            return;
          }
          const slice = asset.buffer.subarray(start, end + 1);
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
          res.setHeader('Content-Length', String(slice.length));
          res.end(req.method === 'HEAD' ? undefined : slice);
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Length', String(total));
        res.end(req.method === 'HEAD' ? undefined : asset.buffer);
        return;
      }

      if (rawUrl === '/__jyx3_fs__/write-asset' && req.method === 'POST') {
        const hdrProject = req.headers['x-jyx3-project-path'];
        const hdrRel = req.headers['x-jyx3-asset-path'];
        if (typeof hdrProject === 'string' && typeof hdrRel === 'string') {
          const projectPath = decodeURIComponent(hdrProject).trim();
          const relPath = decodeURIComponent(hdrRel).trim();
          if (!projectPath || !relPath) {
            sendJson(res, 400, { ok: false, error: '缺少资源目标路径参数' });
            return;
          }
          assertSafeProjectTargetDir(projectPath, archivedJyx2Dir);
          const rawBuf = await readRequestBuffer(req);
          const result = writeProjectAssetToDisk(projectPath, relPath, rawBuf);
          sendJson(res, 200, { ok: true, ...result });
          return;
        }
        const assetBody = await readRequestJson(req);
        const projectPath = String(assetBody.projectPath ?? '').trim();
        const relPath = String(assetBody.relPath ?? '').trim();
        const base64 = String(assetBody.base64 ?? '');
        if (!projectPath || !relPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 或 relPath 参数' });
          return;
        }
        assertSafeProjectTargetDir(projectPath, archivedJyx2Dir);
        const result = writeProjectAssetToDisk(
          projectPath,
          relPath,
          Buffer.from(base64, 'base64')
        );
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      const body = req.method === 'POST' ? await readRequestJson(req) : {};

      if (rawUrl === '/__jyx3_fs__/list-assets') {
        const projectPath = String(body.projectPath ?? '').trim();
        if (!projectPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 参数' });
          return;
        }
        sendJson(res, 200, { ok: true, assets: listProjectModelAssetsOnDisk(projectPath) });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/delete-asset') {
        const projectPath = String(body.projectPath ?? '').trim();
        const relPath = String(body.relPath ?? '').trim();
        if (!projectPath || !relPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 或 relPath 参数' });
          return;
        }
        const result = deleteProjectAssetFromDisk(projectPath, relPath);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/list-workspace') {
        if (body.createIfMissing) {
          fs.mkdirSync(defaultWorkspaceDir, { recursive: true });
        }
        if (!fs.existsSync(defaultWorkspaceDir)) {
          sendJson(res, 200, {
            ok: true,
            dirPath: defaultWorkspaceDir,
            sourceName: '本地工程工作区',
            description: defaultWorkspaceDir,
            mods: [],
          });
          return;
        }
        sendJson(res, 200, scanLocalSourceDirectory(defaultWorkspaceDir));
        return;
      }

      if (rawUrl === '/__jyx3_fs__/scan-source') {
        const dirPath = String(body.dirPath ?? '').trim();
        if (!dirPath) {
          sendJson(res, 400, { ok: false, error: '缺少 dirPath 参数' });
          return;
        }
        sendJson(res, 200, scanLocalSourceDirectory(dirPath));
        return;
      }

      if (rawUrl === '/__jyx3_fs__/resolve-dir-by-name') {
        const dirName = String(body.dirName ?? '').trim();
        if (!dirName) {
          sendJson(res, 400, { ok: false, error: '缺少 dirName 参数' });
          return;
        }
        const persisted = readWorkspaceStateFromDisk();
        const childHints = Array.isArray(body.childHints)
          ? (body.childHints as unknown[]).filter((x): x is string => typeof x === 'string')
          : undefined;
        const resolved = resolveLocalDirectoryByName(dirName, projectRoot, {
          recentProjectPaths: persisted.recentProjectPaths,
          childHints,
        });
        sendJson(res, 200, resolved);
        return;
      }

      if (rawUrl === '/__jyx3_fs__/create-project') {
        const directPath = String(body.projectPath ?? '').trim();
        const files = (body.files ?? {}) as Record<string, string>;
        if (directPath) {
          const projectPath = path.resolve(directPath);
          const result = createProjectOnDisk(projectPath, files, archivedJyx2Dir);
          sendJson(res, 200, { ok: true, ...result });
          return;
        }
        const parentDir = String(body.parentDir ?? '').trim() || defaultWorkspaceDir;
        const folderName = String(body.folderName ?? '').trim();
        if (!folderName || !isSafeRelativePath(folderName) || folderName.includes('/')) {
          sendJson(res, 400, { ok: false, error: 'folderName 必须是合法的单级目录名' });
          return;
        }
        const projectPath = path.resolve(parentDir, folderName);
        const result = createProjectOnDisk(projectPath, files, archivedJyx2Dir);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/read-project') {
        const projectPath = String(body.projectPath ?? '').trim();
        if (!projectPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 参数' });
          return;
        }
        if (body.optional && !fs.existsSync(path.resolve(projectPath))) {
          sendJson(res, 200, { ok: false, missing: true, error: `路径不存在: ${projectPath}` });
          return;
        }
        const read = readProjectFromDisk(projectPath);
        // A single package file in the folder wins over a project nested below it.
        const inner =
          read.format === 'single-file' && !deserializeProjectFilesToMod(read.files).ok
            ? resolveWrappedProjectDir(path.resolve(projectPath))
            : read.projectPath;
        const result = inner === read.projectPath ? read : readProjectFromDisk(inner);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/write-project') {
        const projectPath = String(body.projectPath ?? '').trim();
        const files = (body.files ?? {}) as Record<string, string>;
        const pruneStale = body.pruneStale !== false;
        if (!projectPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 参数' });
          return;
        }
        const result = writeProjectToDisk(projectPath, files, pruneStale, archivedJyx2Dir);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/open-in-explorer') {
        const projectPath = String(body.projectPath ?? '').trim();
        const subPath = body.subPath ? String(body.subPath).trim() : undefined;
        if (!projectPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 参数' });
          return;
        }
        const result = openLocalProjectDirInExplorer(projectPath, archivedJyx2Dir, subPath);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/list-project-excel') {
        const projectPath = String(body.projectPath ?? '').trim();
        if (!projectPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 参数' });
          return;
        }
        const files = listProjectExcelFilesOnDisk(projectPath);
        sendJson(res, 200, { ok: true, files });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/read-project-excel') {
        const projectPath = String(body.projectPath ?? '').trim();
        const relPath = validateSafeProjectExcelRelPath(String(body.relPath ?? ''));
        if (!projectPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 参数' });
          return;
        }
        const full = path.resolve(projectPath, relPath);
        const buf = fs.readFileSync(full);
        sendJson(res, 200, { ok: true, base64: buf.toString('base64') });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/write-project-excel') {
        const projectPath = String(body.projectPath ?? '').trim();
        const relPath = validateSafeProjectExcelRelPath(String(body.relPath ?? ''));
        const base64 = String(body.base64 ?? '');
        if (!projectPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 参数' });
          return;
        }
        assertSafeProjectTargetDir(path.resolve(projectPath), archivedJyx2Dir);
        const full = path.resolve(projectPath, relPath);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, Buffer.from(base64, 'base64'));
        sendJson(res, 200, { ok: true, writtenPath: full });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/delete-project') {
        const projectPath = String(body.projectPath ?? '').trim();
        if (!projectPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 参数' });
          return;
        }
        const result = deleteProjectFromDisk(projectPath, archivedJyx2Dir);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      sendJson(res, 404, { ok: false, error: `未知本地文件桥接路由: ${rawUrl}` });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: (err as Error).message || '本地文件操作失败' });
    }
  };
}
