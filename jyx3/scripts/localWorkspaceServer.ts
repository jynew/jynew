import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import {
  deserializeProjectFilesToMod,
  MANAGED_PRUNE_PREFIXES,
} from '../src/core/mod/modProjectFormat';
import { ModPackageSchema } from '../src/core/schema/modSchema';
import {
  buildEntryFromModPackage,
  parseModSourcePayload,
  type ModCatalogEntry,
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
  mtimeMs: number;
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
  tryRead('ai/ai-context.json');

  const readSubdir = (sub: string, extFilter: (name: string) => boolean) => {
    const subDir = path.join(absPath, sub);
    if (!fs.existsSync(subDir) || !fs.statSync(subDir).isDirectory()) return;
    for (const ent of fs.readdirSync(subDir, { withFileTypes: true })) {
      if (!ent.isFile() || !extFilter(ent.name)) continue;
      const p = path.join(subDir, ent.name);
      const st = fs.statSync(p);
      if (st.mtimeMs > latestMtime) latestMtime = st.mtimeMs;
      files[`${sub}/${ent.name}`] = fs.readFileSync(p, 'utf-8');
    }
  };

  readSubdir('data', (n) => n.endsWith('.json'));
  readSubdir('scenes', (n) => n.endsWith('.scene.json'));
  readSubdir('events', (n) => n.endsWith('.event.json'));
  readSubdir('scripts', (n) => n.endsWith('.lua'));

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
    mtimeMs: latestMtime,
  };
}

export function writeProjectToDisk(
  rawProjectPath: string,
  files: Record<string, string>,
  pruneStale = true
): { projectPath: string; writtenCount: number } {
  const absRoot = path.resolve(rawProjectPath);
  fs.mkdirSync(absRoot, { recursive: true });

  const normalizedKeys = new Set<string>();
  let writtenCount = 0;

  for (const [rawKey, content] of Object.entries(files)) {
    const normKey = rawKey.replace(/\\/g, '/').replace(/^\.\//, '');
    const absFile = resolveInsideRoot(absRoot, normKey);
    fs.mkdirSync(path.dirname(absFile), { recursive: true });
    fs.writeFileSync(absFile, content, 'utf-8');
    normalizedKeys.add(normKey);
    writtenCount++;
  }

  if (pruneStale) {
    for (const prefix of MANAGED_PRUNE_PREFIXES) {
      const subName = prefix.slice(0, -1);
      const subDir = path.join(absRoot, subName);
      if (!fs.existsSync(subDir) || !fs.statSync(subDir).isDirectory()) continue;
      for (const ent of fs.readdirSync(subDir, { withFileTypes: true })) {
        if (!ent.isFile()) continue;
        const isManaged =
          (subName === 'scenes' && ent.name.endsWith('.scene.json')) ||
          (subName === 'events' && ent.name.endsWith('.event.json')) ||
          (subName === 'scripts' && ent.name.endsWith('.lua'));
        if (!isManaged) continue;
        const rel = `${subName}/${ent.name}`;
        if (!normalizedKeys.has(rel)) {
          fs.rmSync(path.join(subDir, ent.name), { force: true });
        }
      }
    }
  }

  return { projectPath: absRoot, writtenCount };
}

export function deleteProjectFromDisk(rawProjectPath: string): { deleted: boolean } {
  const absPath = path.resolve(rawProjectPath);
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
    const subDir = path.join(absDir, ent.name);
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

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function createLocalWorkspaceMiddleware(projectRoot: string) {
  const defaultWorkspaceDir = path.resolve(projectRoot, 'local-mods');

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

    if (!isLoopbackRequest(req)) {
      sendJson(res, 403, { ok: false, error: '仅允许本机回环请求访问本地文件系统桥接' });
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

      const body = req.method === 'POST' ? await readRequestJson(req) : {};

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

      if (rawUrl === '/__jyx3_fs__/create-project') {
        const directPath = String(body.projectPath ?? '').trim();
        const files = (body.files ?? {}) as Record<string, string>;
        if (directPath) {
          const projectPath = path.resolve(directPath);
          const result = writeProjectToDisk(projectPath, files, true);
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
        const result = writeProjectToDisk(projectPath, files, true);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/read-project') {
        const projectPath = String(body.projectPath ?? '').trim();
        if (!projectPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 参数' });
          return;
        }
        const result = readProjectFromDisk(projectPath);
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
        const result = writeProjectToDisk(projectPath, files, pruneStale);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (rawUrl === '/__jyx3_fs__/delete-project') {
        const projectPath = String(body.projectPath ?? '').trim();
        if (!projectPath) {
          sendJson(res, 400, { ok: false, error: '缺少 projectPath 参数' });
          return;
        }
        const result = deleteProjectFromDisk(projectPath);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      sendJson(res, 404, { ok: false, error: `未知本地文件桥接路由: ${rawUrl}` });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: (err as Error).message || '本地文件操作失败' });
    }
  };
}
