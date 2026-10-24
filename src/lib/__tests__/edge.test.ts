// Edge cases: clock changes, month and year ends, leap years, odd text in exports, damaged backups, years of data.
// Runs in UK time (see jest.setup.js), where the clock changes are.
import { fromBackup, toBackup } from '../backup';
import { toCsv } from '../csv';
import {
  type Data, daySeverities, daysTouched, DEFAULT_SETTINGS, type Dose, duration, type Entry, entriesOn, HOUR, medicineDays, monthGrid,
  monthSummary, ongoing,
} from '../model';

const at = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
let n = 0;
const attack = (start: number, end: number | null, severity: number, extra: Partial<Entry> = {}): Entry =>
  ({ id: 'e' + n++, kind: 'attack', startAt: start, endAt: end, severity, day: null, notes: '', tags: [], createdAt: start, updatedAt: start, ...extra });
const dose = (medicineId: string, takenAt: number): Dose => ({ id: 'x' + n++, medicineId, takenAt, entryId: null, relief: null });
const data = (p: Partial<Data>): Data => ({ entries: [], medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS }, ...p });

test('tests run in UK time', () => {
  expect(new Date(at(2026, 7, 1)).getTimezoneOffset()).toBe(-60);
  expect(new Date(at(2026, 12, 1)).getTimezoneOffset()).toBe(0);
});

describe('clock changes, month, year and leap days', () => {
  test('an attack across the March clock change (23-hour day) covers each day once', () => {
    expect(daysTouched(attack(at(2026, 3, 28, 22), at(2026, 3, 30, 2), 2), 0)).toEqual(['2026-03-28', '2026-03-29', '2026-03-30']);
  });

  test('an attack ending at 00:30 on the night the clocks go back still counts the next day', () => {
    expect(daysTouched(attack(at(2026, 10, 24, 23), at(2026, 10, 25, 0, 30), 1), 0)).toEqual(['2026-10-24', '2026-10-25']);
  });

  test('New Year: an attack from 31 Dec 23:00 to 1 Jan 01:00 counts in both months and years', () => {
    const es = [attack(at(2026, 12, 31, 23), at(2027, 1, 1, 1), 3)];
    expect(monthSummary(es, 2026, 11, 0).headacheDays).toBe(1);
    expect(monthSummary(es, 2027, 0, 0).headacheDays).toBe(1);
  });

  test('leap years: February has 29 days in 2028 and 28 in 2027', () => {
    const days = (y: number) => monthGrid(y, 1).flat().filter(Boolean);
    expect(days(2028)).toHaveLength(29);
    expect(days(2028).at(-1)).toBe('2028-02-29');
    expect(days(2027)).toHaveLength(28);
  });

  test('a month that starts on a Sunday puts the 1st in the last column (Monday-first)', () => {
    const g = monthGrid(2026, 1); // 1 Feb 2026 is a Sunday
    expect(g[0].slice(0, 6).every(c => c === null)).toBe(true);
    expect(g[0][6]).toBe('2026-02-01');
    expect(g.every(w => w.length === 7)).toBe(true);
  });

  test('daylight saving does not shift a dose at 00:30 into the day before', () => {
    expect(medicineDays([dose('m', at(2026, 3, 29, 0, 30)), dose('m', at(2026, 3, 29, 23, 59))], 'm', 2026, 2)).toBe(1);
  });
});

describe('odd entries', () => {
  test('an end time before the start time counts as one day, never zero or negative', () => {
    expect(daysTouched(attack(at(2026, 5, 10, 15), at(2026, 5, 10, 9), 2), 0)).toEqual(['2026-05-10']);
  });

  test('an attack left running for 60 days covers 61 days and is still the ongoing one', () => {
    const live = attack(at(2026, 8, 1, 9), null, 1);
    expect(daysTouched(live, at(2026, 9, 30, 9))).toHaveLength(61);
    expect(ongoing([attack(at(2026, 9, 1), at(2026, 9, 1, 15), 2), live])).toBe(live);
  });

  test('two running attacks: the newer one is shown as ongoing', () => {
    const older = attack(at(2026, 9, 1, 8), null, 1), newer = attack(at(2026, 9, 2, 8), null, 3);
    expect(ongoing([newer, older])).toBe(newer);
  });

  test('doses: two on one day count once; 23:59 and 00:01 are two days; other medicines and months are not counted', () => {
    const ds = [dose('m', at(2026, 6, 3, 8)), dose('m', at(2026, 6, 3, 20)), dose('m', at(2026, 6, 4, 23, 59)), dose('m', at(2026, 6, 5, 0, 1)),
      dose('other', at(2026, 6, 6)), dose('m', at(2026, 7, 1, 0, 1)), dose('m', at(2026, 5, 31, 23, 59))];
    expect(medicineDays(ds, 'm', 2026, 5)).toBe(3);
  });

  test('a daily rating and an attack on the same day: the day takes the worse one', () => {
    const day: Entry = { ...attack(at(2026, 4, 2), null, 1), kind: 'day', day: '2026-04-02' };
    const m = daySeverities([day, attack(at(2026, 4, 2, 9), at(2026, 4, 2, 11), 3)], 0);
    expect(m.get('2026-04-02')).toBe(3);
    expect(entriesOn([day], '2026-04-02', 0)).toHaveLength(1);
  });

  test('durations read naturally at the boundaries', () => {
    expect(duration(0)).toBe('under a minute');
    expect(duration(-5 * HOUR)).toBe('under a minute');
    expect(duration(59.6 * 60_000)).toBe('1 h');
    expect(duration(9 * HOUR + 59 * 60_000)).toBe('9 h 59 min');
    expect(duration(47 * HOUR + 59 * 60_000)).toBe('47 h');
    expect(duration(48 * HOUR)).toBe('2 days');
    expect(duration(53 * HOUR)).toBe('2 days 5 h');
  });
});

describe('spreadsheet export with awkward text', () => {
  const tags = [{ id: 's', type: 'symptom' as const, label: 'Aura, visual', hidden: false, sort: 0 }];
  const csv = toCsv(data({
    entries: [
      attack(at(2026, 9, 1, 9), at(2026, 9, 1, 11), 2, { notes: 'said "ouch", then\nslept 😴', tags: ['s', 'deleted-tag'] }),
      attack(at(2026, 9, 2, 9), null, 3, { notes: '=HYPERLINK("http://x")' }),
      attack(at(2026, 9, 3, 9), at(2026, 9, 3, 10), 1, { notes: '-2 hours sleep' }),
    ],
    medicines: [{ id: 'm', name: 'Co-codamol 30/500', limitDays: null, hidden: true, sort: 0 }],
    doses: [dose('m', at(2026, 9, 1, 10)), dose('gone', at(2026, 9, 1, 10))],
    tags,
  }));

  test('starts with the Excel byte-order mark and uses Windows line ends', () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('\r\n');
  });

  test('commas, quotes, new lines and emoji survive inside one quoted cell', () => {
    expect(csv).toContain('"said ""ouch"", then\nslept 😴"');
    expect(csv).toContain('"Aura, visual"');
  });

  test('a note that looks like a formula cannot run in Excel', () => {
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toContain("'-2 hours sleep");
  });

  test('a running attack has an empty end; a hidden medicine still exports; a dose of a removed medicine does not crash', () => {
    expect(csv).toMatch(/Attack,2026-09-02 09:00,,Severe/);
    expect(csv).toContain('Co-codamol 30/500,2026-09-01 10:00');
  });
});

describe('backup files', () => {
  const full = data({
    entries: [attack(at(2026, 9, 1, 9), at(2026, 9, 1, 11), 2, { notes: 'ünïcödé 😴' })],
    medicines: [{ id: 'm', name: 'Sumatriptan', limitDays: 8, hidden: false, sort: 0 }],
    doses: [dose('m', at(2026, 9, 1, 10))],
    tags: [{ id: 's', type: 'symptom', label: 'Nausea', hidden: true, sort: 0 }],
    settings: { ...DEFAULT_SETTINGS, onboarded: true, dailyMode: true },
  });

  test('a backup restores exactly what was saved', () => {
    expect(fromBackup(toBackup(full))).toEqual(full);
  });

  test.each([
    ['not JSON', 'hello'],
    ['empty file', ''],
    ['JSON null', 'null'],
    ['someone else\'s JSON', '{"entries":[]}'],
  ])('refuses a file that is not a backup (%s)', (_, text) => {
    expect(() => fromBackup(text)).toThrow("That file isn't a Dimroom backup.");
  });

  test.each([
    ['an entry with no start time', { entries: [{ id: 'a', kind: 'attack', severity: 2, tags: [] }] }],
    ['a dose with a text time', { entries: [], doses: [{ id: 'd', medicineId: 'm', takenAt: 'yesterday' }] }],
    ['a medicine with no name', { entries: [], medicines: [{ id: 'm' }] }],
    ['a list that is not a list', { entries: [], tags: 'oops' }],
  ])('refuses a damaged backup before changing anything (%s)', (_, body) => {
    expect(() => fromBackup(JSON.stringify({ format: 'dimroom-backup', version: 1, ...body }))).toThrow('damaged');
  });

  test('an older backup without medicines, doses or tags still restores', () => {
    const d = fromBackup(JSON.stringify({ format: 'dimroom-backup', version: 1, entries: [] }));
    expect(d).toMatchObject({ medicines: [], doses: [], tags: [], settings: { onboarded: true } });
  });
});

test('three years of daily ratings and attacks: month numbers in well under a second', () => {
  const es: Entry[] = [];
  for (let i = 0; i < 365 * 3; i++) {
    const t = at(2024, 1, 1) + i * 24 * HOUR;
    es.push({ ...attack(t, null, i % 4), kind: 'day', day: new Date(t).toISOString().slice(0, 10) });
    if (i % 3 === 0) es.push(attack(t, t + 5 * HOUR, 1 + (i % 3)));
  }
  const ds = es.filter((_, i) => i % 2 === 0).map(e => dose('m', e.startAt));
  const t0 = Date.now();
  for (let m = 0; m < 12; m++) monthSummary(es, 2026, m, at(2026, 12, 31), ds);
  expect(Date.now() - t0).toBeLessThan(1000);
});
