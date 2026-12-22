// Phone storage: SQLite on the device. Nothing leaves the phone.
import { Directory, File } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';

import { type Data, DEFAULT_SETTINGS, type Dose, type Entry, type Medicine, newId, type Settings, type Tag } from './model';
import { enc, fromRow, TABLES, type TableName, toRow, type WriteOp } from './tables';


// Each step runs once, in order; never edit an old step, add a new one.
const MIGRATIONS = [
  `CREATE TABLE entry (
     id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, start_at INTEGER NOT NULL, end_at INTEGER, severity INTEGER NOT NULL,
     day TEXT, notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
   CREATE INDEX entry_start ON entry (start_at);`,
  `ALTER TABLE entry ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
   CREATE TABLE medicine (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, limit_days INTEGER, hidden INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE dose (id TEXT PRIMARY KEY NOT NULL, entry_id TEXT, medicine_id TEXT NOT NULL, taken_at INTEGER NOT NULL, relief TEXT);
   CREATE INDEX dose_taken ON dose (taken_at);
   CREATE TABLE tag (id TEXT PRIMARY KEY NOT NULL, type TEXT NOT NULL, label TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0);
   CREATE TABLE setting (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);`,
  // The app's own bookkeeping, never part of the diary: whether this file has been rebuilt once since 1.0 (rule 42i).
  `CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);`,
];

// Opened on first use, not when the file loads: a storage error while opening or migrating then throws from loadAll,
// where the store catches it and keeps saving off (rule 41a), instead of crashing the app before it can start.
const DIARY = 'dimroom.db';
const RESET = 'dimroom-reset.db';
const RESET_READY = 'resetReady';
let opened: SQLite.SQLiteDatabase | null = null;
const directory = () => SQLite.defaultDatabaseDirectory && `file://${SQLite.defaultDatabaseDirectory}`;
const file = (name: string) => directory() ? new File(directory(), name) : null;

function open(): SQLite.SQLiteDatabase {
  if (opened) return opened;
  const main = file(DIARY);
  if (main?.exists) {
    if (main.size === 0) throw new Error('Empty diary database');
  } else if (main) {
    const stage = file(RESET)!;
    if (stage.exists) {
      // The confirmed replacement committed before the old file moved. A failed rename still leaves it readable.
      const saved = SQLite.openDatabaseSync(RESET);
      try {
        if (!saved.getFirstSync('SELECT value FROM meta WHERE key = ?', RESET_READY)) throw new Error('Incomplete diary reset');
      } finally { saved.closeSync(); }
      try { stage.moveSync(main); } catch { return opened = openDiary(RESET); }
    }
  }
  return opened = openDiary(DIARY);
}

function openDiary(name: string): SQLite.SQLiteDatabase {
  const d = SQLite.openDatabaseSync(name);
  try {
    initialize(d);
    return d;
  } catch (e) { d.closeSync(); throw e; }
}

function initialize(d: SQLite.SQLiteDatabase) {
  // Deleted rows are overwritten in the file, not just marked free, so a deleted note or Delete everything leaves no
  // readable diary text behind in the storage file (rule 42i).
  d.execSync('PRAGMA secure_delete = ON');
  const v = d.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
  for (let i = v; i < MIGRATIONS.length; i++) {
    d.withTransactionSync(() => {
      d.execSync(MIGRATIONS[i]);
      d.execSync(`PRAGMA user_version = ${i + 1}`);
    });
  }
  // Build 6 (1.0) did not overwrite deleted rows, so text deleted there can still sit in the file: in whole free pages and
  // in the unused gaps of pages still in use. Rebuilding the file once scrubs both; after that, deletes overwrite in
  // place (rule 42i). If the rebuild cannot run (file busy), the next launch tries again.
  scrub(d, !d.getFirstSync("SELECT 1 AS done FROM meta WHERE key = 'scrubbed'"));
}

function scrub(d: SQLite.SQLiteDatabase, always: boolean) {
  try {
    const free = d.getFirstSync<{ freelist_count: number }>('PRAGMA freelist_count')?.freelist_count ?? 0;
    if (!always && free === 0) return;
    d.execSync('VACUUM');
    d.runSync("INSERT OR REPLACE INTO meta (key, value) VALUES ('scrubbed', '1')");
  } catch { /* the diary still works; the next launch tries again */ }
}

// Damaged values read back as their defaults on the last load (rule 41g); the store tells the user how many.
// 43hn: keep the original SQLite fields until the transaction replacing them commits.
const damaged = new Map<string, object>();
const missing = new Set<string>();
export const repairs = () => missing.size;
/** Of those, the ones found at this start. One already kept aside was told about once, not at every start (43ec). */
export const unread = () => damaged.size;
function remember(key: string, row: object) {
  damaged.set(key, row);
  missing.add(key);
}
function archive(db: SQLite.SQLiteDatabase, key: string) {
  const row = damaged.get(key);
  if (row) db.runSync('INSERT INTO meta (key, value) VALUES (?, ?)', `damaged:${newId()}`, JSON.stringify(row));
}
// A broken date cannot safely contribute to a calendar or a file of figures.
const time = (v: unknown) => typeof v === 'number' && Number.isFinite(new Date(v).getTime());
const all = <T>(t: TableName) => open().getAllSync<Record<string, unknown>>(`SELECT * FROM ${t}`).flatMap(r => {
  const bad = () => remember(`${t}:${r.id}`, r);
  if ((t === 'entry' && (!time(r.start_at) || (r.end_at !== null && !time(r.end_at)) ||
      ![0, 1, 2, 3].includes(r.severity as number) || (r.kind !== 'attack' && r.kind !== 'day'))) ||
      (t === 'dose' && !time(r.taken_at))) {
    bad();
    return [];
  }
  return [fromRow<T>(t, r, bad)];
});

export function loadAll(): Data {
  damaged.clear();
  missing.clear();
  for (const r of open().getAllSync<{ key: string }>("SELECT key FROM meta WHERE key LIKE 'missing:%'")) {
    missing.add(r.key.slice('missing:'.length));
  }
  const settings: Settings = { ...DEFAULT_SETTINGS };
  for (const r of open().getAllSync<{ key: string; value: string }>('SELECT * FROM setting')) {
    try { (settings as Record<string, unknown>)[r.key] = JSON.parse(r.value); } catch { remember(`setting:${r.key}`, r); /* a damaged value keeps the usual setting */ }
  }
  return { entries: all<Entry>('entry'), medicines: all<Medicine>('medicine'), doses: all<Dose>('dose'), tags: all<Tag>('tag'), settings };
}

export function put(t: TableName, obj: object) {
  batch([{ kind: 'put', t, obj: obj as { id: string } }]);
}

function putInto(db: SQLite.SQLiteDatabase, t: TableName, obj: object) {
  const cols = TABLES[t].map(c => c[1]);
  db.runSync(
    `INSERT OR REPLACE INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    toRow(t, obj as Record<string, unknown>) as SQLite.SQLiteBindValue[],
  );
}

export function del(t: TableName, id: string) {
  batch([{ kind: 'del', t, id }]);
}

export function putSetting(key: string, value: unknown) {
  batch([{ kind: 'setting', key, value }]);
}

const settingInto = (db: SQLite.SQLiteDatabase, key: string, value: unknown) =>
  db.runSync('INSERT OR REPLACE INTO setting (key, value) VALUES (?, ?)', key, JSON.stringify(value));

/** Several changes as one (QA C3): every one reaches the file or none does, so an attack and its doses are never split
 *  by a refused write or the app closing halfway. */
export function batch(ops: WriteOp[]) {
  const db = open();
  const changes = new Map<string, boolean>();
  db.withTransactionSync(() => {
    for (const op of ops) {
      if (missing.size) {
        const key = op.kind === 'setting' ? `setting:${op.key}` : `${op.t}:${enc(op.kind === 'put' ? op.obj.id : op.id)}`;
        if (missing.has(key)) {
          if (!changes.has(key)) archive(db, key);
          const stillMissing = op.kind === 'put' && op.t === 'entry' && !(op.obj as Entry).tags?.length;
          writeMeta('missing:' + key, stillMissing ? '1' : null);
          changes.set(key, stillMissing);
        }
      }
      if (op.kind === 'put') putInto(db, op.t, op.obj);
      else if (op.kind === 'del') db.runSync(`DELETE FROM ${op.t} WHERE id = ?`, enc(op.id) as string);
      else settingInto(db, op.key, op.value);
    }
  });
  for (const [key, stillMissing] of changes) {
    damaged.delete(key);
    if (!stillMissing) missing.delete(key);
  }
}

/** The app's own bookkeeping (not part of the diary, so never in a backup and never wiped with it). */
export function readMeta(key: string): string | null {
  return open().getFirstSync<{ value: string }>('SELECT value FROM meta WHERE key = ?', key)?.value ?? null;
}
export function writeMeta(key: string, value: string | null) {
  if (value === null) open().runSync('DELETE FROM meta WHERE key = ?', key);
  else open().runSync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', key, value);
}

// A separate journalled file survives a refused write to the diary database. It holds only the store's last answer.
let plusCopy: SQLite.SQLiteDatabase | undefined;
function openPlusCopy() {
  if (plusCopy) return plusCopy;
  const db = SQLite.openDatabaseSync('dimroom-plus.db');
  try { db.execSync('CREATE TABLE IF NOT EXISTS entitlement (id INTEGER PRIMARY KEY, value TEXT NOT NULL)'); }
  catch (e) { db.closeSync(); throw e; }
  plusCopy = db;
  return db;
}

export function readPlusCopy(): string | null {
  return openPlusCopy().getFirstSync<{ value: string }>('SELECT value FROM entitlement WHERE id = 1')?.value ?? null;
}

export function writePlusCopy(value: string) {
  openPlusCopy().runSync('INSERT OR REPLACE INTO entitlement (id, value) VALUES (1, ?)', value);
}

function replaceRows(db: SQLite.SQLiteDatabase, d: Data, staged = false, wipe = false) {
  db.withTransactionSync(() => {
    if (!staged) {
      // Delete everything means everything (42i): a damaged original is not kept either.
      if (wipe) db.runSync("DELETE FROM meta WHERE key LIKE 'damaged:%'");
      else for (const key of damaged.keys()) archive(db, key);
      db.runSync("DELETE FROM meta WHERE key LIKE 'missing:%'");
    }
    for (const t of Object.keys(TABLES) as TableName[]) db.runSync(`DELETE FROM ${t}`);
    db.runSync('DELETE FROM setting');
    d.entries.forEach(e => putInto(db, 'entry', e));
    d.medicines.forEach(m => putInto(db, 'medicine', m));
    d.doses.forEach(x => putInto(db, 'dose', x));
    d.tags.forEach(x => putInto(db, 'tag', x));
    Object.entries(d.settings).forEach(([k, val]) => settingInto(db, k, val));
    if (staged) db.runSync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', RESET_READY, '1');
  });
  damaged.clear();
  missing.clear();
  // Rebuild the file so no freed page from before this version survives (rule 42i); if that fails, the next launch
  // rebuilds it. The app never turns on SQLite's write-ahead log (the journal is the default, deleted on each commit),
  // so the checkpoint is only a guard should that ever change.
  scrub(db, true);
  try { db.execSync('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* no write-ahead log in use */ }
}

function removeKeptAside() {
  const dir = directory();
  if (!dir) return;
  try {
    for (const item of new Directory(dir).list()) {
      if (item.name.startsWith('dimroom-damaged-')) { try { item.delete(); } catch { /* still open; next Delete everything */ } }
    }
  } catch { /* the folder could not be listed; next Delete everything */ }
}

/** An explicit wipe can replace a confirmed cut-off or malformed file. A busy/read-only disk is never classified as damaged. */
export function replaceAll(d: Data, resetDamaged = false) {
  try {
    replaceRows(open(), d, false, resetDamaged);
    // Delete everything on a readable diary also removes recovery copies kept from an earlier damaged reset, so no old
    // diary text stays on the phone (rule 42i). A copy that cannot be removed now is tried at the next Delete everything.
    if (resetDamaged) removeKeptAside();
  } catch (e) {
    const main = file(DIARY);
    if (!resetDamaged || !main?.exists || !/empty diary database|file is not a database|database disk image is malformed/i.test(String(e))) throw e; // raw-ok: read, not shown
    if (opened) { opened.closeSync(); opened = null; }
    const staged = openDiary(RESET);
    try { replaceRows(staged, d, true); } finally { staged.closeSync(); }

    const archive = new Directory(directory(), `dimroom-damaged-${newId()}`);
    archive.create();
    const files = ['', '-journal', '-wal', '-shm'].map(suffix => ({ name: DIARY + suffix, source: file(DIARY + suffix)! }))
      .filter(({ source }) => source.exists);
    for (const { name, source } of files) source.copySync(new File(archive, name));
    // Move the database last. Before that point a restart still sees the original, and afterwards it sees the staged reset.
    for (const { name, source } of files.reverse()) source.moveSync(new File(archive, `${name}.source`));
    try { file(RESET)!.moveSync(main); } catch { /* open() can read the committed staging database on the next attempt */ }
  }
}
