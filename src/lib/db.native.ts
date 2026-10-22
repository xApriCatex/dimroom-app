// Phone storage: SQLite on the device. Nothing leaves the phone.
import * as SQLite from 'expo-sqlite';

import { type Data, DEFAULT_SETTINGS, type Dose, type Entry, type Medicine, type Settings, type Tag } from './model';
import { fromRow, TABLES, type TableName, toRow } from './tables';

const db = SQLite.openDatabaseSync('dimroom.db');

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
];

const v = db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
for (let i = v; i < MIGRATIONS.length; i++) {
  db.withTransactionSync(() => {
    db.execSync(MIGRATIONS[i]);
    db.execSync(`PRAGMA user_version = ${i + 1}`);
  });
}

const all = <T>(t: TableName) => db.getAllSync<Record<string, unknown>>(`SELECT * FROM ${t}`).map(r => fromRow<T>(t, r));

export function loadAll(): Data {
  const settings: Settings = { ...DEFAULT_SETTINGS };
  for (const r of db.getAllSync<{ key: string; value: string }>('SELECT * FROM setting')) {
    try { (settings as Record<string, unknown>)[r.key] = JSON.parse(r.value); } catch { /* ignore a damaged value */ }
  }
  return { entries: all<Entry>('entry'), medicines: all<Medicine>('medicine'), doses: all<Dose>('dose'), tags: all<Tag>('tag'), settings };
}

export function put(t: TableName, obj: object) {
  const cols = TABLES[t].map(c => c[1]);
  db.runSync(
    `INSERT OR REPLACE INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    toRow(t, obj as Record<string, unknown>) as SQLite.SQLiteBindValue[],
  );
}

export function del(t: TableName, id: string) {
  db.runSync(`DELETE FROM ${t} WHERE id = ?`, id);
}

export function putSetting(key: string, value: unknown) {
  db.runSync('INSERT OR REPLACE INTO setting (key, value) VALUES (?, ?)', key, JSON.stringify(value));
}

/** Replace everything (restore from a backup file, or delete all data with an empty set). */
export function replaceAll(d: Data) {
  db.withTransactionSync(() => {
    for (const t of Object.keys(TABLES) as TableName[]) db.runSync(`DELETE FROM ${t}`);
    db.runSync('DELETE FROM setting');
    d.entries.forEach(e => put('entry', e));
    d.medicines.forEach(m => put('medicine', m));
    d.doses.forEach(x => put('dose', x));
    d.tags.forEach(x => put('tag', x));
    Object.entries(d.settings).forEach(([k, val]) => putSetting(k, val));
  });
}
