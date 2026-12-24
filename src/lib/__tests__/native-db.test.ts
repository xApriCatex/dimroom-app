/* eslint-disable @typescript-eslint/no-require-imports -- each test loads the phone storage file fresh, by name */
// Rules 42b, 42c and 42i on the phone's own storage file (db.native.ts), run against a real SQLite file on disk.
// Before this file, no test ran db.native.ts at all: every store test swapped it for a stand-in.
import { type Data, type Entry, timeIsGuess } from '../model';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const mockFsFail = { destination: '', copy: false };
jest.mock('expo-sqlite', () => {
  const sqlite = require('../../../test-support/fake-expo-sqlite');
  return { ...sqlite, defaultDatabaseDirectory: 'dimroom-test-directory' };
});
jest.mock('expo-file-system', () => {
  const { copyFileSync, existsSync, mkdirSync, renameSync, statSync } = require('node:fs') as typeof import('node:fs');
  const { join } = require('node:path') as typeof import('node:path');
  const sqlite = require('../../../test-support/fake-expo-sqlite');
  const path = (...parts: (string | { uri: string })[]) => join(...parts.map(p => {
    if (p === 'file://dimroom-test-directory') return sqlite.__fake.dir;
    return typeof p === 'string' ? p : p.uri;
  }));
  return {
    File: class {
      uri: string;
      constructor(...parts: (string | { uri: string })[]) { this.uri = path(...parts); }
      get exists() { return existsSync(this.uri); }
      get size() { return statSync(this.uri).size; }
      copySync(to: { uri: string }) { if (mockFsFail.copy) throw new Error('copy refused'); copyFileSync(this.uri, to.uri); }
      moveSync(to: { uri: string }) {
        if (mockFsFail.destination && to.uri.endsWith(mockFsFail.destination)) throw new Error('move refused');
        renameSync(this.uri, to.uri);
        this.uri = to.uri;
      }
    },
    Directory: class {
      uri: string;
      constructor(...parts: string[]) { this.uri = path(...parts); }
      create() { mkdirSync(this.uri); }
      list() {
        const { readdirSync, rmSync } = require('node:fs') as typeof import('node:fs');
        return readdirSync(this.uri).map(name => ({ name, uri: join(this.uri, name), delete: () => rmSync(join(this.uri, name), { recursive: true }) }));
      }
    },
  };
});

type NativeDb = typeof import('../db.native');
type Fake = {
  dir: string; reset(): void; bytes(name: string): string;
  raw(file: string): { exec(sql: string): void; prepare(sql: string): { get(): Record<string, unknown> }; close(): void };
};
const fake = (): Fake => require('expo-sqlite').__fake;

const load = (file = '../db.native'): NativeDb => {
  let m!: NativeDb;
  jest.isolateModules(() => { m = require(file); });
  return m;
};

const NOTE = 'Took it at the school gate PRIVATE-NOTE-7731';
const diary = (): Data => ({
  entries: [{
    id: 'e1', kind: 'attack', startAt: Date.UTC(2026, 9, 1, 8), endAt: Date.UTC(2026, 9, 1, 14), severity: 3, day: null,
    notes: NOTE, tags: ['t1'], createdAt: 1, updatedAt: 2,
  }],
  medicines: [{ id: 'm1', name: 'SUMATRIPTAN-PRIVATE-NAME', limitDays: 10, hidden: false, sort: 0 }],
  doses: [{ id: 'd1', entryId: 'e1', medicineId: 'm1', takenAt: Date.UTC(2026, 9, 1, 9), relief: 'partial' }],
  tags: [{ id: 't1', type: 'trigger', label: 'PRIVATE-TRIGGER-LABEL', hidden: false, sort: 0 }],
  settings: { onboarded: true, dailyMode: false, haptics: true, reportNotes: 'PRIVATE-REPORT-NOTE', reportMonths: 6 },
});
const empty = (): Data => ({ entries: [], medicines: [], doses: [], tags: [], settings: { onboarded: true, dailyMode: false, haptics: true, reportNotes: '', reportMonths: 3 } });

beforeEach(() => { fake().reset(); mockFsFail.destination = ''; mockFsFail.copy = false; });

test('rule 42b: a new phone gets every table, and what is saved reads back the same', () => {
  const db = load();
  expect(db.loadAll().entries).toEqual([]);
  const d = diary();
  db.replaceAll(d);
  const again = load().loadAll(); // a cold start reads the file, not memory
  expect(again).toEqual(d);
  const raw = fake().raw('dimroom.db');
  expect(raw.prepare('PRAGMA user_version').get().user_version).toBe(3);
  raw.close();
});

test('rule 42b: put, putSetting and del really change the file', () => {
  const db = load();
  db.loadAll();
  const d = diary();
  db.put('entry', d.entries[0]);
  db.putSetting('reportMonths', 12);
  expect(load().loadAll().entries).toEqual(d.entries);
  expect(load().loadAll().settings.reportMonths).toBe(12);
  db.del('entry', 'e1');
  expect(load().loadAll().entries).toEqual([]);
});

test.each(['', 'not a database'])('43dk / 43dt: an existing damaged SQLite file is locked, kept aside, and an explicit wipe survives restart (%j)', text => {
  const name = join(fake().dir, 'dimroom.db');
  writeFileSync(name, text);
  const db = load();
  expect(() => db.loadAll()).toThrow();
  expect(() => db.replaceAll(empty())).toThrow();
  expect(readFileSync(name, 'utf8')).toBe(text);
  db.replaceAll(empty(), true);
  expect(load().loadAll()).toEqual(empty());
  const archive = readdirSync(fake().dir).find(n => n.startsWith('dimroom-damaged-'))!;
  expect(readFileSync(join(fake().dir, archive, 'dimroom.db'), 'utf8')).toBe(text);
});

test('42i / 43dk: a later Delete everything also removes the recovery copy kept from a damaged diary', () => {
  const name = join(fake().dir, 'dimroom.db');
  writeFileSync(name, 'damaged diary PRIVATE-NOTE-7731');
  load().replaceAll(empty(), true);
  expect(readdirSync(fake().dir).some(n => n.startsWith('dimroom-damaged-'))).toBe(true);
  const db = load();
  db.replaceAll(diary());
  db.replaceAll(diary()); // a restore keeps it: only Delete everything removes it
  expect(readdirSync(fake().dir).some(n => n.startsWith('dimroom-damaged-'))).toBe(true);
  db.replaceAll(empty(), true);
  expect(readdirSync(fake().dir).some(n => n.startsWith('dimroom-damaged-'))).toBe(false);
  expect(load().loadAll()).toEqual(empty());
});

test('43dn: when archiving fails, no replacement happens and the original bytes remain readable', () => {
  const name = join(fake().dir, 'dimroom.db');
  writeFileSync(name, 'damaged diary');
  mockFsFail.copy = true;
  expect(() => load().replaceAll(empty(), true)).toThrow('copy refused');
  expect(readFileSync(name, 'utf8')).toBe('damaged diary');
  expect(() => load().loadAll()).toThrow();
});

test('43dn: a refused move of the damaged original leaves both the original and the archived bytes', () => {
  const name = join(fake().dir, 'dimroom.db');
  writeFileSync(name, 'damaged diary');
  mockFsFail.destination = 'dimroom.db.source';
  expect(() => load().replaceAll(empty(), true)).toThrow('move refused');
  expect(readFileSync(name, 'utf8')).toBe('damaged diary');
  const archive = readdirSync(fake().dir).find(n => n.startsWith('dimroom-damaged-'))!;
  expect(readFileSync(join(fake().dir, archive, 'dimroom.db'), 'utf8')).toBe('damaged diary');
});

test('43dn: after promotion fails with the original out of the way the next launch uses the fully written replacement', () => {
  const name = join(fake().dir, 'dimroom.db');
  writeFileSync(name, 'damaged diary');
  mockFsFail.destination = 'dimroom.db';
  load().replaceAll(empty(), true);
  expect(existsSync(name)).toBe(false);
  const archive = readdirSync(fake().dir).find(n => n.startsWith('dimroom-damaged-'))!;
  expect(readFileSync(join(fake().dir, archive, 'dimroom.db'), 'utf8')).toBe('damaged diary');
  expect(load().loadAll()).toEqual(empty());
  mockFsFail.destination = '';
  expect(load().loadAll()).toEqual(empty());
});

test('43dn: a failed staged write leaves the original and does not install the staging database', () => {
  const name = join(fake().dir, 'dimroom.db');
  writeFileSync(name, 'damaged diary');
  const bad = empty();
  bad.entries = [{ ...diary().entries[0], id: null as unknown as string }]; // SQLite refuses the middle of the transaction
  expect(() => load().replaceAll(bad, true)).toThrow(/NOT NULL/);
  expect(readFileSync(name, 'utf8')).toBe('damaged diary');
  expect(() => load().loadAll()).toThrow();
});

test('43be: the Plus answer is persisted in a separate SQLite file even when the diary DB is unreadable', () => {
  const name = join(fake().dir, 'dimroom.db');
  writeFileSync(name, 'damaged diary');
  const db = load();
  expect(() => db.writeMeta('plusUntil', '{}')).toThrow();
  db.writePlusCopy('{"at":1,"until":2}');
  expect(load().readPlusCopy()).toBe('{"at":1,"until":2}');
  expect(readFileSync(name, 'utf8')).toBe('damaged diary');
});

test('rule 42c: a diary written by build 6 (the 1.0 now in review) opens in this version with nothing lost', () => {
  const old = load('../../../test-support/build6/db.native'); // build 6's own storage code, unchanged
  const d = diary();
  old.replaceAll(d);
  old.putSetting('rateAsked', [Date.UTC(2026, 9, 20)]);
  const now = load();
  const got = now.loadAll();
  expect(got.entries).toEqual(d.entries);
  expect(got.medicines).toEqual(d.medicines);
  expect(got.doses).toEqual(d.doses);
  expect(got.tags).toEqual(d.tags);
  expect(got.settings).toEqual({ ...d.settings, rateAsked: [Date.UTC(2026, 9, 20)] });
  expect(now.repairs()).toBe(0);
  now.put('entry', { ...d.entries[0], id: 'e2' }); // and it can keep writing to the old file
  expect(load().loadAll().entries.map(e => e.id).sort()).toEqual(['e1', 'e2']);
});

test('a headache whose time is a guess is still marked after a restart, in the same file as before; an older diary has none', () => {
  const old = load('../../../test-support/build6/db.native');
  const d = diary();
  old.replaceAll(d);
  const db = load();
  expect(db.loadAll().entries.some(timeIsGuess)).toBe(false);
  const guess: Entry = { ...d.entries[0], id: 'g', kind: 'attack', day: '2026-12-23', endAt: d.entries[0].startAt + 1000 };
  db.put('entry', guess);
  const again = load().loadAll().entries;
  expect(again.find(e => e.id === 'g')).toEqual(guess);
  expect(again.filter(timeIsGuess).map(e => e.id)).toEqual(['g']);
  const raw = fake().raw('dimroom.db');
  expect(raw.prepare('PRAGMA user_version').get().user_version).toBe(3); // the live version's number: nothing to convert
  raw.close();
});

test('rule 42i: Delete everything leaves none of the old diary text anywhere in the storage file', () => {
  const db = load();
  db.replaceAll(diary());
  expect(fake().bytes('dimroom.db')).toContain('PRIVATE-NOTE-7731'); // the check can see text when it is there
  db.replaceAll(empty());
  const left = fake().bytes('dimroom.db');
  for (const secret of ['PRIVATE-NOTE-7731', 'SUMATRIPTAN-PRIVATE-NAME', 'PRIVATE-TRIGGER-LABEL', 'PRIVATE-REPORT-NOTE']) {
    expect(left).not.toContain(secret);
  }
});

test('rule 42i: deleting one attack also wipes its note from the file, not only from the list', () => {
  const db = load();
  db.replaceAll(diary());
  db.del('entry', 'e1');
  expect(fake().bytes('dimroom.db')).not.toContain('PRIVATE-NOTE-7731');
});

// Text deleted under 1.0 (which did not overwrite deleted rows) must not survive into 1.0.1's file either.
const diaryWithOldText = () => {
  const old = load('../../../test-support/build6/db.native');
  old.replaceAll(diary());
  const big = 'OLD-DELETED-NOTE-4410 '.repeat(400); // long enough to fill pages of its own, freed when deleted
  old.put('entry', { ...diary().entries[0], id: 'e9', notes: big });
  old.del('entry', 'e9');
  old.put('entry', { ...diary().entries[0], notes: 'rewritten' }); // the old note overwritten under 1.0
  expect(fake().bytes('dimroom.db')).toContain('OLD-DELETED-NOTE-4410'); // 1.0 really left it behind
};

test('rule 42i: text deleted under 1.0 is gone from the file once 1.0.1 opens it', () => {
  diaryWithOldText();
  expect(load().loadAll().entries.map(e => e.notes)).toEqual(['rewritten']);
  expect(fake().bytes('dimroom.db')).not.toContain('OLD-DELETED-NOTE-4410');
});

test('rule 42i: a short note deleted under 1.0, in a page still in use, is gone once 1.0.1 opens the file', () => {
  const old = load('../../../test-support/build6/db.native');
  old.replaceAll(diary());
  old.put('entry', { ...diary().entries[0], id: 'e9', notes: 'SHORT-OLD-NOTE-5521' });
  old.del('entry', 'e9'); // too short to free a page: it sits in a gap of a page the diary still uses
  const raw = fake().raw('dimroom.db');
  expect(raw.prepare('PRAGMA freelist_count').get().freelist_count).toBe(0);
  raw.close();
  expect(fake().bytes('dimroom.db')).toContain('SHORT-OLD-NOTE-5521'); // 1.0 really left it behind
  expect(load().loadAll().entries).toHaveLength(diary().entries.length);
  expect(fake().bytes('dimroom.db')).not.toContain('SHORT-OLD-NOTE-5521');
});

test('rule 42i: Delete everything after upgrading from 1.0 leaves none of the old diary, including what 1.0 had deleted', () => {
  diaryWithOldText();
  const db = load();
  db.replaceAll(empty());
  const left = fake().bytes('dimroom.db');
  for (const secret of ['OLD-DELETED-NOTE-4410', 'PRIVATE-NOTE-7731', 'SUMATRIPTAN-PRIVATE-NAME', 'PRIVATE-TRIGGER-LABEL', 'PRIVATE-REPORT-NOTE']) {
    expect(left).not.toContain(secret);
  }
});

test('rule 42i: if the clean-up at launch could not run (file busy), Delete everything still removes what 1.0 had deleted', () => {
  diaryWithOldText();
  const other = fake().raw('dimroom.db') as unknown as { exec(sql: string): void; prepare(sql: string): { get(): unknown }; close(): void };
  // The file already upgraded (its new bookkeeping table made) but not yet cleaned, as when a launch was cut short.
  other.exec("CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL); PRAGMA user_version = 3;");
  other.exec('BEGIN');
  other.prepare('SELECT * FROM entry').get(); // another reader holds the file open through the launch
  const db = load();
  db.loadAll();
  expect(fake().bytes('dimroom.db')).toContain('OLD-DELETED-NOTE-4410'); // the launch clean-up really was blocked
  other.exec('COMMIT');
  other.close();
  db.replaceAll(empty());
  expect(fake().bytes('dimroom.db')).not.toContain('OLD-DELETED-NOTE-4410');
});

// Rule 42i: Delete everything tapped while the diary is locked by another reader, with the real store over the real
// storage file. The lock is held open across the tap: nothing may be half-deleted, nothing lost, and once the lock
// goes, Delete everything works and the old diary never comes back.
describe('Delete everything while the storage file is busy', () => {
  type Store = typeof import('../store');
  function start() {
    const handlers: ((s: string) => void)[] = [];
    const notify = jest.fn();
    let store!: Store;
    jest.isolateModules(() => {
      jest.doMock('../db', () => jest.requireActual('../db.native'));
      jest.doMock('@/components/confirm', () => ({ notify, confirm: jest.fn() }));
      const rn = require('react-native');
      jest.spyOn(rn.AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => { handlers.push(h); return { remove() {} }; }) as never);
      store = require('../store');
    });
    return { store, notify, foreground: () => handlers.forEach(h => h('active')) };
  }
  type Raw = { exec(sql: string): void; prepare(sql: string): { all(): unknown[] }; close(): void };
  const other = (): Raw => fake().raw('dimroom.db') as unknown as Raw;

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('a launch read that hits a lock, then a tap while another read is still open, then the tap again once free', () => {
    load().replaceAll(diary());

    const writer = other();
    writer.exec('BEGIN EXCLUSIVE'); // the file is locked as the app starts
    const { store, foreground } = start();
    expect(store.savingIsOff()).toBe(true);
    writer.exec('COMMIT');
    writer.close();

    const reader = other();
    reader.exec('BEGIN');
    reader.prepare('SELECT * FROM entry').all(); // a read still running when Delete everything is tapped
    expect(store.deleteEverything()).toBe(false); // refused whole: the caller says "nothing was deleted"
    reader.exec('COMMIT');
    reader.close();
    expect(load().loadAll().entries.map(e => e.notes)).toEqual([NOTE]); // nothing half-deleted

    foreground(); // the lock has gone: the diary reads back
    expect(store.getData().entries.map(e => e.id)).toEqual(['e1']);

    expect(store.deleteEverything()).toBe(true);
    foreground(); // coming back to the app must not read the old diary over the emptied one
    expect(store.getData().entries).toEqual([]);
    const cold = load().loadAll();
    expect(cold.entries).toEqual([]);
    expect(cold.medicines).toEqual([]);
    expect(cold.tags.map(t => t.label)).not.toContain('PRIVATE-TRIGGER-LABEL');
    expect(fake().bytes('dimroom.db')).not.toContain('PRIVATE-NOTE-7731');
  });

  test('Delete everything while the first read failed and is still unread: the wipe wins and is not undone by the later read', () => {
    load().replaceAll(diary());
    const writer = other();
    writer.exec('BEGIN EXCLUSIVE');
    const { store, foreground } = start();
    writer.exec('COMMIT');
    writer.close();
    expect(store.deleteEverything()).toBe(true); // the user chose to wipe a diary the app could not read
    foreground();
    expect(store.getData().entries).toEqual([]);
    expect(load().loadAll().entries).toEqual([]);
    expect(fake().bytes('dimroom.db')).not.toContain('PRIVATE-NOTE-7731');
  });
});

// Rule 43ak: a restore whose later writes are refused (the entries land, then the disk refuses) must roll back whole:
// the diary already on the phone stays exactly as it was, record by record (43aj), and the caller is told (false).
describe.each(['medicine', 'setting'])('a restore refused at the %s write, after the entries went in', table => {
  test('rolls back whole, and the old diary is untouched', () => {
    const db = load();
    db.loadAll();
    const before = diary();
    db.replaceAll(before);
    const raw = fake().raw('dimroom.db');
    raw.exec(`CREATE TRIGGER robot_block BEFORE INSERT ON ${table} BEGIN SELECT RAISE(FAIL, 'disk full (test)'); END`);
    raw.close();
    const next = { ...diary(), entries: [{ ...before.entries[0], id: 'e9', notes: 'restored note' }], doses: [] };
    expect(() => db.replaceAll(next)).toThrow(/disk full/);
    const got = load().loadAll();
    expect(got).toEqual(before);
    expect(got.entries.map(e => [e.id, e.notes])).toEqual([['e1', NOTE]]);
    const fix = fake().raw('dimroom.db');
    fix.exec('DROP TRIGGER robot_block');
    fix.close();
    db.replaceAll(next); // once the disk takes writes again the same restore goes through
    expect(load().loadAll().entries.map(e => [e.id, e.notes])).toEqual([['e9', 'restored note']]);
  });
});

// Rule 43fj: every spy (the AppState stand-ins above) is taken back after each test.
afterEach(() => jest.restoreAllMocks());

test('43hn: a damaged tag list survives a note edit and stays counted until replaced', () => {
  const db = load();
  db.replaceAll(diary());
  const raw = fake().raw('dimroom.db');
  raw.exec("UPDATE entry SET tags = 'broken ['");
  const entry = db.loadAll().entries[0];
  db.batch([{ kind: 'put', t: 'entry', obj: { ...entry, notes: 'edited' } as Entry }]);
  const copy = raw.prepare("SELECT value FROM meta WHERE key LIKE 'damaged:%'").get();
  expect(JSON.parse(copy.value as string)).toMatchObject({ tags: 'broken [', notes: NOTE });
  const cold = load();
  cold.loadAll();
  expect(cold.repairs()).toBe(1);
  cold.put('entry', diary().entries[0]);
  cold.loadAll();
  expect(cold.repairs()).toBe(0);
  raw.close();
});

test('42i, 43hn: Delete everything keeps no damaged original, and one kept aside is told about once (43ec)', () => {
  const db = load();
  db.replaceAll(diary());
  const raw = fake().raw('dimroom.db');
  raw.exec("UPDATE entry SET tags = 'broken ['");
  const entry = db.loadAll().entries[0];
  expect(db.unread()).toBe(1);
  db.put('entry', { ...entry, notes: 'edited' });
  const cold = load();
  cold.loadAll();
  expect(cold.unread()).toBe(0);
  expect(cold.repairs()).toBe(1);
  raw.exec("UPDATE entry SET tags = 'broken again ['");
  cold.loadAll();
  cold.replaceAll({ ...diary(), entries: [], doses: [] }, true);
  expect(raw.prepare("SELECT count(*) AS n FROM meta WHERE key LIKE 'damaged:%' OR key LIKE 'missing:%'").get()).toEqual({ n: 0 });
  raw.close();
});

test('43hs: entries and doses without readable times are counted once each', () => {
  const db = load();
  db.replaceAll(diary());
  const raw = fake().raw('dimroom.db');
  raw.exec("UPDATE entry SET start_at = 'bad', tags = 'bad'; UPDATE dose SET taken_at = 'bad'");
  const d = db.loadAll();
  expect(db.repairs()).toBe(2);
  expect(d.entries).toEqual([]);
  expect(d.doses).toEqual([]);
  raw.close();
});
