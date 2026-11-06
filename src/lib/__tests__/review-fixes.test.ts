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
