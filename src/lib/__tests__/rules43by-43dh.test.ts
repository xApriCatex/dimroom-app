/* eslint-disable @typescript-eslint/no-require-imports -- the phone storage file is loaded fresh, by name */
// APP-CHECKLIST sweep 2026-11-25, rules 43by-43dh: the ones that failed in Dimroom. Each test failed before its fix.
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

import { readBackup } from '../backup';
import { type Data, dateKey, DAY, menuLabels, sameName } from '../model';
import { C, SEV, SEV_TEXT } from '../../theme';

jest.mock('expo-sqlite', () => require('../../../test-support/fake-expo-sqlite'));

const NOW = new Date(2026, 10, 25, 12).getTime();
const file = (over: Partial<Record<keyof Data, unknown>> = {}) => JSON.stringify({
  format: 'dimroom-backup', version: 1, entries: [], doses: [], settings: {},
  medicines: [{ id: 'm1', name: 'Ibuprofen', limitDays: null, hidden: false, sort: 0 }],
  tags: [{ id: 't1', type: 'symptom', label: 'Nausea', hidden: false, sort: 0 }],
  ...over,
});
const rating = (day: string) => ({ id: 'r', kind: 'day', startAt: NOW, endAt: NOW, severity: 1, day, notes: '', tags: [], createdAt: NOW, updatedAt: NOW });

describe('43cn: a restore holds dates up to a day ahead (time zones)', () => {
  test("tomorrow's day rating, saved in a time zone ahead, restores", () => {
    expect(readBackup(file({ entries: [rating(dateKey(NOW + DAY))] }), NOW).data.entries).toHaveLength(1);
  });
  // Codex read of 1.0.1, finding 7: across the date line a genuine rating can be two dates ahead, so three is the first refused.
  test('three days ahead is still refused', () => {
    expect(() => readBackup(file({ entries: [rating(dateKey(NOW + 3 * DAY))] }), NOW)).toThrow(/dated after tomorrow/);
  });
});

describe('43cs: a number in a backup wider than its field is refused, never narrowed', () => {
  const med = (sort: unknown) => file({ medicines: [{ id: 'm1', name: 'Ibuprofen', limitDays: null, hidden: false, sort }] });
  test.each([['abc'], [1e20], [-1], [1.5]])('medicine sort %p', sort => {
    expect(() => readBackup(med(sort), NOW)).toThrow(/damaged/);
  });
  test('a tag sort and an entry time of the wrong kind', () => {
    expect(() => readBackup(file({ tags: [{ id: 't1', type: 'symptom', label: 'Nausea', sort: 'x' }] }), NOW)).toThrow(/damaged/);
    expect(() => readBackup(file({ entries: [{ ...rating(dateKey(NOW)), createdAt: 'yesterday' }] }), NOW)).toThrow(/damaged/);
    expect(() => readBackup(file({ entries: [{ ...rating(dateKey(NOW)), updatedAt: 1e300 }] }), NOW)).toThrow(/damaged/);
  });
  test('ordinary values still restore', () => {
    expect(readBackup(med(7), NOW).data.medicines[0].sort).toBe(7);
    expect(readBackup(med(undefined), NOW).data.medicines[0].sort).toBe(0);
  });
});

describe('43ct / 43cx: one name key, and same-named choices told apart', () => {
  test('sameName ignores case and outer spaces', () => {
    expect(sameName(' ibuprofen ', 'Ibuprofen')).toBe(true);
    expect(sameName('Ibuprofen', 'Ibuprofen 400')).toBe(false);
  });
  test('menuLabels numbers repeats only', () => {
    const items = [{ id: 'a', name: 'Ibuprofen' }, { id: 'b', name: 'Paracetamol' }, { id: 'c', name: 'ibuprofen' }];
    expect(items.map(menuLabels(items, x => x.name))).toEqual(['Ibuprofen', 'Paracetamol', 'ibuprofen (2)']);
  });
  test('no screen or store has its own name comparison', () => {
    const files = walk(join(__dirname, '../..')).filter(f => !f.includes('__tests__') && !f.endsWith(join('lib', 'model.ts')));
    const own = files.filter(f => /\.trim\(\)\.toLowerCase\(\)\s*===/.test(readFileSync(f, 'utf8')));
    expect(own).toEqual([]);
  });
});

describe('43dg: a new sort position is the largest plus one, never the count', () => {
  test('a medicine and a tag added after a gap go last', () => {
    jest.isolateModules(() => {
      jest.doMock('../db', () => ({
        loadAll: () => ({
          entries: [], doses: [], settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 },
          medicines: [{ id: 'm1', name: 'A', limitDays: null, hidden: false, sort: 0 }, { id: 'm2', name: 'B', limitDays: null, hidden: false, sort: 5 }],
          tags: [{ id: 't1', type: 'symptom', label: 'A', hidden: false, sort: 0 }, { id: 't2', type: 'trigger', label: 'B', hidden: false, sort: 5 }],
        }),
        put: () => {}, del: () => {}, putSetting: () => {}, batch: () => {}, replaceAll: () => {}, repairs: () => 0,
      }));
      jest.doMock('@/components/confirm', () => ({ notify: () => {}, confirm: () => Promise.resolve(false) }));
      const store = require('../store') as typeof import('../store');
      expect(store.saveMedicine({ name: 'C' }).sort).toBe(6);
      expect(store.getData().medicines.map(m => m.name)).toEqual(['A', 'B', 'C']);
      expect(store.saveTag({ type: 'symptom', label: 'C' }).sort).toBe(6);
    });
    jest.dontMock('../db'); // '../db' is db.native on the phone preset: the NUL test below needs the real one
  });
});

describe('43db: a NUL character in user text is not cut off on the phone', () => {
  test('notes, names and labels with NUL read back whole from a store that cuts at NUL', () => {
    const fake = require('expo-sqlite').__fake;
    fake.reset();
    let db!: typeof import('../db.native');
    jest.isolateModules(() => { db = require('../db.native'); });
    const d: Data = {
      entries: [{ id: 'e1', kind: 'attack', startAt: NOW - 7200_000, endAt: NOW - 3600_000, severity: 2, day: null, notes: 'before\0after', tags: ['t1'], createdAt: 1, updatedAt: 2 }],
      medicines: [{ id: 'm1', name: 'Ibu\0profen', limitDays: null, hidden: false, sort: 0 }],
      doses: [],
      tags: [{ id: 't1', type: 'trigger', label: '\u0001~"looks encoded"', hidden: false, sort: 0 }],
      settings: { onboarded: true, dailyMode: false, haptics: true, reportNotes: 'x\0y', reportMonths: 3 },
    };
    db.replaceAll(d);
    expect(db.loadAll()).toEqual(d);
    db.del('entry', 'e1');
    expect(db.loadAll().entries).toEqual([]);
  });
  test('the fake really cuts at NUL (so the test above means something)', () => {
    const fake = require('expo-sqlite').__fake;
    fake.reset();
    const h = require('expo-sqlite').openDatabaseSync('cut.db');
    h.execSync('CREATE TABLE t (v TEXT)');
    h.runSync('INSERT INTO t (v) VALUES (?)', 'a\0b');
    expect(h.getFirstSync('SELECT v FROM t').v).toBe('a');
  });
});

// WCAG relative luminance and contrast.
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe('43da: every text colour reaches 4.5:1 on every background it sits on', () => {
  const pairs: [string, string, string, string][] = [];
  for (const t of ['text', 'muted', 'faint', 'danger', 'ok'] as const) for (const b of ['bg', 'card', 'cardHigh'] as const) pairs.push([t, b, C[t], C[b]]);
  pairs.push(['accentText', 'accent', C.accentText, C.accent], ['accentText', 'accentOn', C.accentText, C.accentOn]);
  SEV.forEach((s, i) => pairs.push([`SEV_TEXT[${i}]`, `SEV[${i}]`, SEV_TEXT[i], s]));
  test.each(pairs)('%s on %s', (_t, _b, fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
  test('nothing fades its text when pressed (a faded label drops below 4.5:1)', () => {
    const files = walk(join(__dirname, '../..')).filter(f => !f.includes('__tests__'));
    expect(files.filter(f => /pressed\s*&&\s*\{\s*opacity/.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});

describe('43co: screens are imported at the top of a test file, never inside a test', () => {
  test('no indented require of a screen in any test', () => {
    const tests = walk(join(__dirname, '../..')).filter(f => f.includes('__tests__'));
    const late = tests.filter(f => /^[ \t]+.*require\((['"])(@\/app\/|(\.\.\/)+app\/)/m.test(readFileSync(f, 'utf8')));
    expect(late).toEqual([]);
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}
