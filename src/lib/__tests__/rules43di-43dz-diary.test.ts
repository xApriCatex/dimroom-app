/* eslint-disable @typescript-eslint/no-require-imports -- fresh store against mocked storage per test */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DEFAULT_SETTINGS, type Data } from '../model';
import type { WriteOp } from '../tables';

const old = (): Data => ({ entries: [], doses: [], medicines: [], tags: [{ id: 'old', type: 'symptom', label: 'Old saved tag', hidden: false, sort: 0 }],
  settings: { ...DEFAULT_SETTINGS, dailyMode: true, reportNotes: 'saved report notes' } });

function start(unreadable = false) {
  const storage = { unreadable, refuse: false, data: old() };
  const notify = jest.fn();
  const db = {
    loadAll: jest.fn(() => { if (storage.unreadable) throw new Error('locked'); return storage.data; }),
    batch: jest.fn((_ops: WriteOp[]) => { if (storage.refuse) throw new Error('full'); }),
    replaceAll: jest.fn((d: Data) => { if (storage.refuse) throw new Error('full'); storage.data = d; }),
  };
  let store!: typeof import('../store');
  jest.isolateModules(() => {
    jest.doMock('../db', () => db);
    jest.doMock('@/components/confirm', () => ({ notify }));
    store = require('../store');
  });
  return { store, db, storage, notify };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('43di: the diary snapshot has exactly one writer after initialization', () => {
  const source = readFileSync(join(__dirname, '..', 'store.ts'), 'utf8');
  const assignments = source.match(/(?<![\w.])data\s*=(?!=)[^\n]+/g) ?? [];
  expect(assignments).toHaveLength(1);
  expect(source).toMatch(/function commit\([^)]*\)\s*{\s*data\s*=/);
});

test('43dk: retry merges choices made while locked and retains an Undo that restores the saved choice', () => {
  const { store, db, storage } = start(true);
  store.setSetting('dailyMode', false);
  const attack = store.startAttack(2);
  store.removeEntry(attack.id);
  expect(db.batch).not.toHaveBeenCalled();
  storage.unreadable = false;
  expect(store.retryRead()).toBe(true);
  expect(store.getData().settings).toMatchObject({ dailyMode: false, reportNotes: 'saved report notes' });
  expect(store.getData().tags).toEqual(old().tags);
  store.undoDelete();
  expect(store.getData().entries).toContainEqual(attack);
});

test('43dk: a rating made during the read lock is merged into the saved day with its notes and linked doses', () => {
  const { store, storage } = start(true);
  const day = '2026-11-30';
  const at = new Date(2026, 10, 30, 12).getTime();
  storage.data.entries = [{ id: 'saved-day', kind: 'day', day, startAt: at, endAt: null, severity: 1, notes: 'saved', tags: [], createdAt: at, updatedAt: at }];
  store.rateDay(day, 3);
  const draft = store.getData().entries[0];
  const med = store.saveMedicine({ name: 'Ibuprofen' });
  store.addDose(med.id, draft.id, at);
  storage.unreadable = false;
  store.retryRead();
  expect(store.getData().entries).toEqual([expect.objectContaining({ id: 'saved-day', severity: 3, notes: 'saved' })]);
  expect(store.getData().doses).toEqual([expect.objectContaining({ entryId: 'saved-day' })]);
});

test('43dm / 43dk: a reset confirmed while unreadable does not wipe a diary that has become readable meanwhile', () => {
  const { store, db, storage } = start(true);
  const shown = store.getData();
  storage.data = { ...old(), entries: [{ id: 'kept', kind: 'attack', day: null, startAt: 1, endAt: 2, severity: 2, notes: 'saved', tags: [], createdAt: 1, updatedAt: 1 }] };
  storage.unreadable = false;
  expect(store.readyToReplace()).toBe(true);
  expect(store.deleteEverything(shown)).toBe(false);
  expect(db.replaceAll).not.toHaveBeenCalled();
  expect(store.getData().entries.map(e => e.id)).toEqual(['kept']);
});

test('43dk: a successful reset while read-locked supersedes the queued edits', () => {
  const { store, db, storage } = start(true);
  store.setSetting('reportNotes', 'unsaved change');
  expect(store.deleteEverything()).toBe(true);
  expect(db.replaceAll).toHaveBeenCalledWith(expect.anything(), true);
  storage.unreadable = false;
  expect(store.retryRead()).toBe(true);
  expect(store.getData().settings.reportNotes).toBe('');
  expect(db.batch).not.toHaveBeenCalled();
  expect(storage.data.settings.reportNotes).toBe('');
});

test('43dm: a destructive action cannot flush half of a grouped save', () => {
  const { store, db } = start();
  store.together(() => {
    store.startAttack(1);
    expect(store.deleteEverything()).toBe(false);
    expect(db.batch).not.toHaveBeenCalled();
  });
  expect(store.getData().entries).toHaveLength(1);
  expect(db.batch).toHaveBeenCalledTimes(1);
});

test('43dw: removal takes only the entry and the linked doses the screen showed', () => {
  const { store } = start();
  const first = store.startAttack(1);
  const m = store.saveMedicine({ name: 'Ibuprofen' });
  const dose = store.addDose(m.id, first.id);
  expect(store.removeEntry(first.id, first, [])).toBe(false);
  store.updateDose(dose.id, { relief: 'good' });
  store.removeDose(dose.id, dose);
  expect(store.getData().doses).toHaveLength(1);
  expect(store.getData().entries).toHaveLength(1);
});

test('43be / 43dm: a destructive action waits for owed writes instead of discarding them', () => {
  const { store, db, storage } = start();
  const attack = store.startAttack(2);
  storage.refuse = true;
  store.setSetting('reportNotes', 'keep trying');
  expect(store.removeEntry(attack.id)).toBe(false);
  expect(store.deleteEverything()).toBe(false);
  expect(store.getData().entries).toContainEqual(attack);
  expect(store.getData().settings.reportNotes).toBe('keep trying');
  expect(db.replaceAll).not.toHaveBeenCalled();
  storage.refuse = false;
  expect(store.deleteEverything()).toBe(true);
});

test('43do: an Undo handler retained from before another delete cannot undo the newer one', () => {
  const { store } = start();
  const first = store.startAttack(1);
  const second = store.startAttack(2);
  store.removeEntry(first.id);
  store.removeEntry(second.id);
  store.undoDelete(1);
  expect(store.getData().entries).toEqual([]);
  store.undoDelete(2);
  expect(store.getData().entries).toEqual([second]);
});

test('43dw: a delayed delete carrying a pre-restore entry cannot delete the restored same-ID entry', () => {
  const { store } = start();
  const first = store.startAttack(1);
  const restored = { ...first, notes: 'restored' };
  store.replaceAllData({ ...store.getData(), entries: [restored] });
  expect(store.removeEntry(first.id, first)).toBe(false);
  expect(store.getData().entries).toEqual([restored]);
});

test('43dm: replacing the diary cannot act on an out-of-date snapshot at the storage entry point', () => {
  const { store, db } = start();
  const shown = store.getData();
  store.startAttack(2);
  expect(store.replaceAllData(old(), shown)).toBe(false);
  expect(db.replaceAll).not.toHaveBeenCalled();
  expect(store.getData().entries).toHaveLength(1);
});
