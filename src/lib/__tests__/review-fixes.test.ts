// Fixes from the outside review of 24 Oct 2026: report numbers that moved with the clock, the median, and stricter backup checks.
import { fromBackup, toBackup } from '../backup';
import { DEFAULT_SETTINGS, type Data, type Entry } from '../model';
import { reportData } from '../report';

const at = (y: number, mo: number, d: number, h = 12) => new Date(y, mo - 1, d, h).getTime();
const attack = (id: string, start: number, hours: number): Entry =>
  ({ id, kind: 'attack', startAt: start, endAt: start + hours * 3_600_000, severity: 2, day: null, notes: '', tags: [], createdAt: start, updatedAt: start });
const data = (p: Partial<Data>): Data => ({ entries: [], medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS }, ...p });

test('the report gives the same numbers at 08:00 and 18:00 on the same day', () => {
  const es = Array.from({ length: 30 }, (_, i) => attack('a' + i, at(2026, 9, 25 + i, 9), 1));
  const morning = reportData(data({ entries: es }), 1, at(2026, 10, 24, 8));
  const evening = reportData(data({ entries: es }), 1, at(2026, 10, 24, 18));
  expect(morning.days).toBe(30);
  expect(evening.days).toBe(30);
  expect(morning.headacheDaysPerMonth).toBe(evening.headacheDaysPerMonth);
});

test('median of an even number of attacks is the middle two averaged (1 h and 9 h -> 5 h)', () => {
  const r = reportData(data({ entries: [attack('a', at(2026, 10, 1), 1), attack('b', at(2026, 10, 3), 9)] }), 1, at(2026, 10, 24));
  expect(r.medianHours).toBe(5);
});

describe('backup checks', () => {
  const good = JSON.parse(toBackup(data({
    entries: [attack('a', at(2026, 9, 1), 2)], medicines: [{ id: 'm', name: 'Ibuprofen', limitDays: null, hidden: false, sort: 0 }],
    doses: [{ id: 'd', medicineId: 'm', takenAt: at(2026, 9, 1), entryId: 'a', relief: null }],
  })));
  const tryWith = (change: Record<string, unknown>) => () => fromBackup(JSON.stringify({ ...good, ...change }));

  test('a file with its medicine list cut off is refused, not restored as "no medicines"', () => {
    const { medicines: _, ...rest } = good;
    expect(() => fromBackup(JSON.stringify(rest))).toThrow('damaged');
  });
  test('impossible dates and severities are refused', () => {
    expect(tryWith({ entries: [{ ...good.entries[0], startAt: 1e30 }] })).toThrow('damaged');
    expect(tryWith({ entries: [{ ...good.entries[0], severity: 7 }] })).toThrow('damaged');
  });
  test('a dose of a medicine that is not in the file is refused', () => {
    expect(tryWith({ doses: [{ ...good.doses[0], medicineId: 'nope' }] })).toThrow('damaged');
  });
  test('a good file still restores', () => {
    expect(tryWith({})().doses).toHaveLength(1);
  });
});

describe('rule 41k: a restore applies the same date rules as entering by hand', () => {
  const now = at(2026, 11, 7, 9);
  const dayEntry = (day: string): Entry => ({ id: 'd' + day, kind: 'day', startAt: at(+day.slice(0, 4), +day.slice(5, 7), 1), endAt: null, severity: 1, day, notes: '', tags: [], createdAt: 1, updatedAt: 1 });
  const file = (entries: Entry[], doses: Data['doses'] = []) => toBackup(data({ entries, doses, medicines: [{ id: 'm', name: 'Ibuprofen', limitDays: null, hidden: false, sort: 0 }] }));
  test('an attack starting the day after tomorrow is refused in plain words (rule 43cn: tomorrow is allowed)', () => {
    expect(() => fromBackup(file([attack('a', at(2026, 11, 9, 10), 1)]), now)).toThrow(/1 entry dated after tomorrow \(2026-11-08; a daily rating may be dated up to 2026-11-09\)/);
  });
  test('a dose taken next week is refused', () => {
    expect(() => fromBackup(file([attack('a', at(2026, 11, 1), 1)], [{ id: 'x', medicineId: 'm', takenAt: at(2026, 11, 14), entryId: null, relief: null }]), now)).toThrow(/after tomorrow/);
  });
  test('an attack that ends before it starts is refused', () => {
    expect(() => fromBackup(file([{ ...attack('a', at(2026, 11, 1), 1), endAt: at(2026, 10, 31) }]), now)).toThrow('damaged');
  });
  test('a day that does not exist (30 February) or a day rated before it comes is refused', () => {
    expect(() => fromBackup(file([dayEntry('2026-02-30')]), now)).toThrow('damaged');
    expect(() => fromBackup(file([dayEntry('2026-11-10')]), now)).toThrow(/after tomorrow/); // the 9th may be genuine across the date line (1.0.1 read, 7)
  });
  test('an attack still going today and a day rated today are accepted', () => {
    const d = fromBackup(file([{ ...attack('a', at(2026, 11, 7, 6), 1), endAt: null }, dayEntry('2026-11-07')]), now);
    expect(d.entries).toHaveLength(2);
  });
});
