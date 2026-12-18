import {
  createMemoryModInstallStorage,
  type InstalledModRecord,
  type ModInstallStorage,
} from '../core/store/modInstaller';

/**
 * Local copies of MODs downloaded in full load mode, in IndexedDB. Every target (browser, Tauri
 * desktop WebView, Android WebView, iOS WKWebView) provides IndexedDB, so one implementation covers
 * all platforms. Files are stored as Blobs, which the WebViews keep on disk.
 */
const DB_NAME = 'jyx3_installed_mods_v1';
const MODS = 'mods';
const FILES = 'files';

interface FileRow {
  key: string;
  /** `${installKey}\u0000${generation}` */
  owner: string;
  installKey: string;
  path: string;
  blob: Blob;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(MODS, { keyPath: 'installKey' });
        const files = req.result.createObjectStore(FILES, { keyPath: 'key' });
        files.createIndex('owner', 'owner', { unique: false });
        files.createIndex('installKey', 'installKey', { unique: false });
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

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

const owner = (installKey: string, gen: number) => `${installKey}\u0000${gen}`;
const fileKey = (installKey: string, gen: number, path: string) => `${owner(installKey, gen)}\u0000${path}`;

/** Deletes every file row of `installKey` for which `keep(generation)` is false. */
async function pruneFiles(installKey: string, keep: (gen: number) => boolean): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(FILES, 'readwrite');
  const index = tx.objectStore(FILES).index('installKey');
  const req = index.openCursor(IDBKeyRange.only(installKey));
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    const row = cursor.value as FileRow;
    const gen = Number(row.owner.slice(row.owner.lastIndexOf('\u0000') + 1));
    if (!keep(gen)) cursor.delete();
    cursor.continue();
  };
  await txDone(tx);
}

const idbStorage: ModInstallStorage = {
  async getRecord(installKey) {
    const db = await openDb();
    const rec = await promisify(db.transaction(MODS).objectStore(MODS).get(installKey));
    return (rec as InstalledModRecord | undefined) ?? null;
  },
  async putFile(installKey, gen, path, blob) {
    const db = await openDb();
    const tx = db.transaction(FILES, 'readwrite');
    const row: FileRow = { key: fileKey(installKey, gen, path), owner: owner(installKey, gen), installKey, path, blob };
    tx.objectStore(FILES).put(row);
    await txDone(tx);
  },
  async getFile(installKey, gen, path) {
    const db = await openDb();
    const row = await promisify(db.transaction(FILES).objectStore(FILES).get(fileKey(installKey, gen, path)));
    return (row as FileRow | undefined)?.blob ?? null;
  },
  async commit(record) {
    const db = await openDb();
    const tx = db.transaction(MODS, 'readwrite');
    tx.objectStore(MODS).put(record);
    await txDone(tx);
    await pruneFiles(record.installKey, (gen) => gen === record.generation);
  },
  async dropGeneration(installKey, gen) {
    await pruneFiles(installKey, (g) => g !== gen);
  },
  async touch(installKey, patch) {
    const db = await openDb();
    const tx = db.transaction(MODS, 'readwrite');
    const store = tx.objectStore(MODS);
    const req = store.get(installKey);
    req.onsuccess = () => {
      if (req.result) store.put({ ...(req.result as InstalledModRecord), ...patch });
    };
    await txDone(tx);
  },
};

const memoryStorage = createMemoryModInstallStorage();

export function getModInstallStorage(): ModInstallStorage {
  return hasIndexedDb() ? idbStorage : memoryStorage;
}

export async function listInstalledMods(): Promise<InstalledModRecord[]> {
  if (!hasIndexedDb()) return [...memoryStorage.records.values()];
  try {
    const db = await openDb();
    return (await promisify(db.transaction(MODS).objectStore(MODS).getAll())) as InstalledModRecord[];
  } catch {
    return [];
  }
}

/** Every stored file of the record's current generation, as path → Blob. */
export async function readInstalledFiles(record: InstalledModRecord): Promise<Map<string, Blob>> {
  const out = new Map<string, Blob>();
  if (!hasIndexedDb()) {
    for (const f of record.files) {
      const b = await memoryStorage.getFile(record.installKey, record.generation, f.path);
      if (b) out.set(f.path, b);
    }
    return out;
  }
  const db = await openDb();
  const rows = (await promisify(
    db.transaction(FILES).objectStore(FILES).index('owner').getAll(owner(record.installKey, record.generation))
  )) as FileRow[];
  for (const row of rows) out.set(row.path, row.blob);
  return out;
}

export async function deleteInstalledMod(installKey: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStorage.records.delete(installKey);
    return;
  }
  const db = await openDb();
  const tx = db.transaction(MODS, 'readwrite');
  tx.objectStore(MODS).delete(installKey);
  await txDone(tx);
  await pruneFiles(installKey, () => false);
}

/**
 * Asks the browser not to evict downloaded MODs under storage pressure (web only; native
 * WebViews keep app data until the app is removed). Best effort.
 */
export async function requestPersistentModStorage(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      const already = await navigator.storage.persisted?.();
      if (!already) await navigator.storage.persist();
    }
  } catch {
    // ignore
  }
}
