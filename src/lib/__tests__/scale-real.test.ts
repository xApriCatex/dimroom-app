/* eslint-disable @typescript-eslint/no-require-imports -- the store and storage file are loaded fresh, after their fakes */
// Rule 42j: years of a heavy user's diary, made by the app's own code (the store's startAttack, rateDay, addDose,
// toggleTag, updateEntry and removeEntry, writing through the real phone storage code to a real SQLite file), not by
// a uniform loop. It has what a real diary has: a rating every day, bursts of two or three attacks in a day, attacks
// that run over midnight and for days, an attack left running, up to three doses each, notes, symptoms and triggers,
// a medicine later hidden, deleted entries, and the report at its longest choice (6 months). Timings take the fastest
// of three runs, so a busy PC does not fail them.
import type { Data } from '../model';

jest.mock('expo-sqlite', () => require('../../../test-support/fake-expo-sqlite'));

type Store = typeof import('../store');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const YEARS = 10;

function fastest(f: () => void): number {
  let best = Infinity;
  for (let i = 0; i < 3; i++) { const t = performance.now(); f(); best = Math.min(best, performance.now() - t); }
  return best;
}

function startStore(): Store {
  let store!: Store;
  jest.isolateModules(() => {
    jest.doMock('../db', () => jest.requireActual('../db.native'));
    jest.doMock('@/components/confirm', () => ({ notify: jest.fn(), confirm: jest.fn() }));
    const rn = require('react-native');
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation((() => ({ remove() {} })) as never);
    store = require('../store');
  });
  return store;
}

// A seeded random, so every run makes the same diary.
let seed = 42;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };

let end = 0;
let made: Data;
beforeAll(() => {
  require('expo-sqlite').__fake.reset();
  const { dateKey } = require('../model') as typeof import('../model');
  const s = startStore();
  s.setSetting('dailyMode', true);
  s.setSetting('reportMonths', 6);
  const meds = ['Sumatriptan 50 mg', 'Ibuprofen 400 mg', 'Paracetamol', 'Rizatriptan', 'Naproxen'].map((name, i) =>
    s.saveMedicine({ name, limitDays: i < 2 ? 10 : null }));
  const tags = [
    ...['Nausea', 'Light hurts', 'Sound hurts', 'Aura', 'Dizzy', 'Neck pain'].map(label => s.saveTag({ label, type: 'symptom' })),
    ...['Stress', 'Poor sleep', 'Period', 'Red wine', 'Skipped meal', 'Screens', 'Weather', 'Travel'].map(label => s.saveTag({ label, type: 'trigger' })),
  ];
  const start = Date.UTC(2016, 0, 1, 7); // ten years, ending before this test was written
  end = start + YEARS * 365 * DAY;
  for (let t = start; t < end; t += DAY) {
    s.rateDay(dateKey(t + 5 * HOUR), Math.floor(rnd() * 4));
    const bad = rnd() < 0.45; // a heavy, chronic month: about 14 attack days a month
    if (!bad) continue;
    const attacks = rnd() < 0.2 ? 2 + Math.floor(rnd() * 2) : 1; // bursts
    for (let a = 0; a < attacks; a++) {
      const at = t + (a * 6 + rnd() * 5) * HOUR;
      const long = rnd() < 0.05 ? (24 + rnd() * 60) * HOUR : (1 + rnd() * 14) * HOUR; // over midnight, or for days
      const e = s.startAttack(1 + Math.floor(rnd() * 3), at);
      s.endAttack(e.id, at + long);
      for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) s.addDose(meds[Math.floor(rnd() * meds.length)].id, e.id, at + k * 2 * HOUR);
      for (let k = 0; k < Math.floor(rnd() * 5); k++) s.toggleTag(e.id, tags[Math.floor(rnd() * tags.length)].id);
      if (rnd() < 0.3) s.updateEntry(e.id, { notes: 'Woke with it, behind the left eye. Took the first tablet late, at the school gate. ' + 'x'.repeat(Math.floor(rnd() * 400)) });
      if (rnd() < 0.02) s.removeEntry(e.id);
    }
    if (rnd() < 0.1) s.addDose(meds[1].id, null, t + 3 * HOUR); // a dose with no attack
  }
  s.saveMedicine({ ...meds[3], hidden: true }); // stopped taking it, history kept
  s.startAttack(2, end + DAY); // one still running
  made = s.getData();
}, 240_000);

test('the diary made by the app is the size a heavy user reaches in five years', () => {
  expect(made.entries.filter(e => e.kind === 'day').length).toBeGreaterThanOrEqual(YEARS * 365);
  expect(made.entries.filter(e => e.kind === 'attack').length).toBeGreaterThan(YEARS * 12 * 14);
  expect(made.doses.length).toBeGreaterThan(YEARS * 12 * 20);
  expect(made.entries.some(e => e.kind === 'attack' && e.endAt === null)).toBe(true);
});

test('ten years of a heavy diary: opening, the calendar, the report, the exports and one more entry stay quick', () => {
  const { loadAll } = jest.requireActual('../db.native') as typeof import('../db.native');
  const { monthSummary, daySeverities } = require('../model') as typeof import('../model');
  const { reportData, reportHtml } = require('../report') as typeof import('../report');
  const { toCsv } = require('../csv') as typeof import('../csv');
  const { toBackup, fromBackup } = require('../backup') as typeof import('../backup');

  const now = end + 3 * DAY; // a few days after the last entry (its doses can fall after the last day's start)
  const times: Record<string, number> = {
    open: fastest(() => { expect(loadAll().entries.length).toBe(made.entries.length); }),
    // The diary's own last twelve months, so the calendar is timed on full months, not empty ones.
    calendar: fastest(() => {
      daySeverities(made.entries, now);
      const last = new Date(end);
      for (let m = 0; m < 12; m++) {
        const d = new Date(last.getFullYear(), last.getMonth() - m, 1);
        expect(monthSummary(made.entries, d.getFullYear(), d.getMonth(), now, made.doses).headacheDays).toBeGreaterThan(5);
      }
    }),
    // The report's figures and its page text; turning that page into a PDF is the phone's print engine and is not timed here.
    report: fastest(() => { expect(reportHtml(made, reportData(made, 6, now), made.settings.reportNotes).length).toBeGreaterThan(10_000); }),
    csv: fastest(() => { toCsv(made); }),
    backup: fastest(() => { fromBackup(toBackup(made), now); }),
  };
  const s = startStore(); // a cold start over the same file
  times.oneMore = fastest(() => { const e = s.startAttack(2, now - HOUR, now); s.removeEntry(e.id); });
  console.log('rule 42j timings (ms, fastest of 3):', JSON.stringify(Object.fromEntries(Object.entries(times).map(([k, v]) => [k, Math.round(v)]))));
  expect(times.open).toBeLessThan(1500);
  expect(times.calendar).toBeLessThan(500);
  expect(times.report).toBeLessThan(1000);
  expect(times.csv).toBeLessThan(1000);
  expect(times.backup).toBeLessThan(1500);
  expect(times.oneMore).toBeLessThan(200);
});

// Rule 43fj: every spy (the AppState stand-ins above) is taken back after each test.
afterEach(() => jest.restoreAllMocks());
