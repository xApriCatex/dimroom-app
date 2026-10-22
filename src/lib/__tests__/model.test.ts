import { daySeverities, daysTouched, duration, type Entry, monthGrid, monthSummary, ongoing } from '../model';

const at = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
let n = 0;
const attack = (start: number, end: number | null, severity: number): Entry =>
  ({ id: String(n++), kind: 'attack', startAt: start, endAt: end, severity, day: null, notes: '', tags: [], createdAt: start, updatedAt: start });
const daily = (day: string, severity: number): Entry =>
  ({ id: String(n++), kind: 'day', startAt: at(+day.slice(0, 4), +day.slice(5, 7), +day.slice(8)), endAt: null, severity, day, notes: '', tags: [], createdAt: 0, updatedAt: 0 });

test('an attack from 22:00 to 03:00 counts on both days (spec check 3)', () => {
  expect(daysTouched(attack(at(2026, 10, 1, 22), at(2026, 10, 2, 3), 2), 0)).toEqual(['2026-10-01', '2026-10-02']);
});

test('a running attack touches every day up to now', () => {
  expect(daysTouched(attack(at(2026, 10, 1, 9), null, 1), at(2026, 10, 3, 8))).toEqual(['2026-10-01', '2026-10-02', '2026-10-03']);
});

test('an attack across the October clock change still covers each calendar day once', () => {
  expect(daysTouched(attack(at(2026, 10, 24, 20), at(2026, 10, 26, 10), 2), 0)).toEqual(['2026-10-24', '2026-10-25', '2026-10-26']);
});

test('a day takes its worst severity; a daily rating of None is not a headache day', () => {
  const es = [attack(at(2026, 10, 5, 8), at(2026, 10, 5, 10), 1), attack(at(2026, 10, 5, 18), at(2026, 10, 5, 23), 3), daily('2026-10-06', 0), daily('2026-10-07', 2)];
  const m = daySeverities(es, 0);
  expect(m.get('2026-10-05')).toBe(3);
  expect(monthSummary(es, 2026, 9, 0)).toMatchObject({ headacheDays: 2, severeDays: 1 });
});

test('month summary only counts days inside the month', () => {
  const es = [attack(at(2026, 9, 30, 22), at(2026, 10, 1, 4), 3)];
  expect(monthSummary(es, 2026, 9, 0)).toMatchObject({ headacheDays: 1, severeDays: 1 });
  expect(monthSummary(es, 2026, 8, 0)).toMatchObject({ headacheDays: 1, severeDays: 1 });
});

test('ongoing finds the running attack', () => {
  const live = attack(at(2026, 10, 3, 9), null, 2);
  expect(ongoing([attack(at(2026, 10, 1), at(2026, 10, 1, 14), 1), live])).toBe(live);
  expect(ongoing([attack(at(2026, 10, 1), at(2026, 10, 1, 14), 1)])).toBeUndefined();
});

test('durations read naturally', () => {
  expect(duration(45 * 60_000)).toBe('45 min');
  expect(duration(190 * 60_000)).toBe('3 h 10 min');
  expect(duration(26 * 3_600_000)).toBe('26 h');
  expect(duration(52 * 3_600_000)).toBe('2 days 4 h');
});

test('October 2026 grid starts on Thursday and has 31 days', () => {
  const g = monthGrid(2026, 9);
  expect(g[0].slice(0, 3)).toEqual([null, null, null]);
  expect(g[0][3]).toBe('2026-10-01');
  expect(g.flat().filter(Boolean)).toHaveLength(31);
});
