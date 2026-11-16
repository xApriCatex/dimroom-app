/* eslint-disable @typescript-eslint/no-require-imports -- each test loads the phone storage file fresh, by name */
// Rules 42b, 42c and 42i on the phone's own storage file (db.native.ts), run against a real SQLite file on disk.
// Before this file, no test ran db.native.ts at all: every store test swapped it for a stand-in.
import type { Data } from '../model';

jest.mock('expo-sqlite', () => require('../../../test-support/fake-expo-sqlite'));

type NativeDb = typeof import('../db.native');
type Fake = {
  dir: string; reset(): void; bytes(name: string): string;
  raw(file: string): { prepare(sql: string): { get(): Record<string, unknown> }; close(): void };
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

beforeEach(() => fake().reset());

test('rule 42b: a new phone gets every table, and what is saved reads back the same', () => {
  const db = load();
  expect(db.loadAll().entries).toEqual([]);
  const d = diary();
  db.replaceAll(d);
  const again = load().loadAll(); // a cold start reads the file, not memory
  expect(again).toEqual(d);
  const raw = fake().raw('dimroom.db');
  expect(raw.prepare('PRAGMA user_version').get().user_version).toBe(2);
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
