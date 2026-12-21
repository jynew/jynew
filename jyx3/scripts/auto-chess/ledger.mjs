// The Node 22 LTS server includes SQLite. Keep an independent committed row per room.
// One accepted action should never cause every other fight's replay to be rewritten.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openLedger(legacy) {
  fs.mkdirSync(path.dirname(legacy), { recursive: true, mode: 0o700 });
  const file = legacy + '.sqlite';
  // Establish private permissions before SQLite opens its journal. A caller may
  // supply an existing shared parent folder, whose permissions we must not change.
  const fd = fs.openSync(file, fs.constants.O_CREAT | fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW ?? 0), 0o600);
  try {
    if (process.platform !== 'win32') fs.fchmodSync(fd, 0o600);
  } finally { fs.closeSync(fd); }
  const db = new DatabaseSync(file);
  // Do not silently reinterpret a pre-market v2 database if an old path is supplied.
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version !== 3 && (version !== 0 || db.prepare("SELECT 1 FROM sqlite_master WHERE type='table'").get())) {
    db.close();
    throw new Error('Incompatible room store');
  }
  db.exec('PRAGMA user_version=3; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY, payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS checkpoint(n INTEGER PRIMARY KEY CHECK(n=1), savedAt INTEGER NOT NULL)');
  if (process.platform !== 'win32') {
    for (const sidecar of [file + '-wal', file + '-shm']) {
      if (fs.existsSync(sidecar)) fs.chmodSync(sidecar, 0o600);
    }
  }
  const put = db.prepare('INSERT OR REPLACE INTO rooms VALUES(?, ?)');
  const remove = db.prepare('DELETE FROM rooms WHERE id=?');
  const mark = db.prepare('INSERT OR REPLACE INTO checkpoint VALUES(1, ?)');
  const write = (data, changed) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (changed) {
        const room = data.rooms.find((r) => r.id === changed);
        if (room) put.run(changed, JSON.stringify(room));
        else remove.run(changed);
      } else {
        db.exec('DELETE FROM rooms');
        for (const r of data.rooms) put.run(r.id, JSON.stringify(r));
      }
      mark.run(data.savedAt);
      db.exec('COMMIT');
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* SQLite may already have rolled back. */ }
      throw error;
    }
  };
  const checkpoint = db.prepare('SELECT savedAt FROM checkpoint WHERE n=1');
  if (!checkpoint.get()) {
    const first = fs.existsSync(legacy) ? JSON.parse(fs.readFileSync(legacy, 'utf8')) :
      { version: 3, rooms: [], savedAt: Date.now() };
    if (first?.version !== 3 || !Array.isArray(first.rooms)) throw new Error('Incompatible room store');
    write(first);
  }
  return {
    load: () => ({ version: 3, savedAt: checkpoint.get().savedAt,
      rooms: db.prepare('SELECT payload FROM rooms').all().map((row) => JSON.parse(row.payload)) }),
    write,
    close: () => db.close(),
  };
}
