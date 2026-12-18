import type { Jyx3EngineFs } from '../sdk';
import {
  ENGINE_FS_QUOTA_BYTES,
  createMemoryEngineFs,
  normalizeEngineFsPath,
} from '../core/runtime/engineHost';

/**
 * `jyx3.engine.fs` backed by IndexedDB. Every target (browser, Tauri desktop WebView, Android
 * WebView, iOS WKWebView) provides IndexedDB, so one implementation covers all platforms and
 * no native file access is handed to MODs.
 */
const DB_NAME = 'jyx3_engine_mod_fs_v1';
const STORE = 'files';

interface FileRecord {
  key: string;
  modId: string;
  path: string;
  text: string;
  size: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: 'key' });
        store.createIndex('modId', 'modId', { unique: false });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

const recordKey = (modId: string, path: string) => `${modId}\u0000${path}`;

function requirePath(raw: string): string {
  const p = normalizeEngineFsPath(raw);
  if (!p) throw new Error(`Invalid MOD file path: ${raw}`);
  return p;
}

async function listRecords(modId: string): Promise<FileRecord[]> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readonly');
  return promisify(tx.objectStore(STORE).index('modId').getAll(modId)) as Promise<FileRecord[]>;
}

export function createIndexedDbEngineFs(modId: string, quotaBytes = ENGINE_FS_QUOTA_BYTES): Jyx3EngineFs {
  if (typeof indexedDB === 'undefined') return createMemoryEngineFs(quotaBytes);
  return {
    async readText(path) {
      const p = requirePath(path);
      const db = await openDb();
      const rec = (await promisify(
        db.transaction(STORE, 'readonly').objectStore(STORE).get(recordKey(modId, p))
      )) as FileRecord | undefined;
      return rec ? rec.text : null;
    },
    async writeText(path, text) {
      const p = requirePath(path);
      const value = String(text);
      const size = value.length * 2;
      const existing = await listRecords(modId);
      const used = existing.reduce((n, r) => n + (r.path === p ? 0 : r.size), 0);
      if (used + size > quotaBytes) throw new Error('MOD storage quota exceeded');
      const db = await openDb();
      const rec: FileRecord = { key: recordKey(modId, p), modId, path: p, text: value, size };
      await promisify(db.transaction(STORE, 'readwrite').objectStore(STORE).put(rec));
    },
    async list(prefix = '') {
      return (await listRecords(modId))
        .map((r) => r.path)
        .filter((p) => p.startsWith(prefix))
        .sort();
    },
    async remove(path) {
      const p = requirePath(path);
      const db = await openDb();
      const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
      // Queue both requests before awaiting so they share one live transaction.
      const countReq = store.count(recordKey(modId, p));
      const delReq = store.delete(recordKey(modId, p));
      const [count] = await Promise.all([promisify(countReq), promisify(delReq)]);
      return count > 0;
    },
  };
}
