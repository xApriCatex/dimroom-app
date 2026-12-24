// Rules the persona run (tools/dr-personas.js) leans on, at their limits. Each "fix:" test fails on the code before the
// persona testing of 7 Nov 2026. Runs in UK time (jest.setup.js).
import { fromBackup, toBackup } from '../backup';
import { toCsv } from '../csv';
import {
  type Data, dateKey, daySeverities, daysTouched, DEFAULT_SETTINGS, type Dose, duration, type Entry, entryDayMs, HOUR, medicineDays,
  monthSummary, ongoing, pastAttackTimes,
} from '../model';
import { reportData, reportHtml } from '../report';
import { fromRow } from '../tables';

const at = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
let n = 0;
const attack = (start: number, end: number | null, severity: number, extra: Partial<Entry> = {}): Entry =>
  ({ id: 'e' + n++, kind: 'attack', startAt: start, endAt: end, severity, day: null, notes: '', tags: [], createdAt: start, updatedAt: start, ...extra });
const rating = (key: string, severity: number): Entry =>
  ({ id: 'r' + n++, kind: 'day', startAt: at(+key.slice(0, 4), +key.slice(5, 7), +key.slice(8)), endAt: null, severity, day: key, notes: '', tags: [], createdAt: 0, updatedAt: 0 });
const dose = (medicineId: string, takenAt: number, entryId: string | null = null, relief: Dose['relief'] = null): Dose =>
  ({ id: 'x' + n++, medicineId, takenAt, entryId, relief });
const data = (p: Partial<Data>): Data => ({ entries: [], medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS }, ...p });

describe('attack days across midnight and month ends', () => {
  test('fix: an attack from 22:00 to exactly midnight is one headache day, not two', () => {
    expect(daysTouched(attack(at(2026, 5, 10, 22), at(2026, 5, 11, 0), 2), 0)).toEqual(['2026-05-10']);
  });
  test('a minute past midnight is two days', () => {
    expect(daysTouched(attack(at(2026, 5, 10, 22), at(2026, 5, 11, 0, 1), 2), 0)).toEqual(['2026-05-10', '2026-05-11']);
  });
  test('an attack that starts and ends at midnight still counts its day', () => {
    expect(daysTouched(attack(at(2026, 5, 11, 0), at(2026, 5, 11, 0), 1), 0)).toEqual(['2026-05-11']);
  });
  test('31 Jan 23:00 to 1 Feb 02:00: one day in each month, severe in both', () => {
    const es = [attack(at(2026, 1, 31, 23), at(2026, 2, 1, 2), 3)];
    expect(monthSummary(es, 2026, 0, 0)).toEqual({ headacheDays: 1, severeDays: 1, medicineDays: 0 });
    expect(monthSummary(es, 2026, 1, 0)).toEqual({ headacheDays: 1, severeDays: 1, medicineDays: 0 });
  });
  test('28 Feb to 1 Mar 2027 (no leap day) touches exactly two dates', () => {
    expect(daysTouched(attack(at(2027, 2, 28, 20), at(2027, 3, 1, 4), 1), 0)).toEqual(['2027-02-28', '2027-03-01']);
  });
  test('an ongoing attack counts up to now, and its length reads naturally', () => {
    const live = attack(at(2026, 11, 4, 9, 40), null, 2);
    const now = at(2026, 11, 7, 10);
    expect(daysTouched(live, now)).toEqual(['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07']);
    expect(duration(now - live.startAt)).toBe('3 days');
    expect(ongoing([live])).toBe(live);
  });
});

// UK clock changes: these two only mean something in UK time, so a rule 42h run in another zone skips them.
const ukTest = Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/London' ? test : test.skip;
describe('time zones and clock changes', () => {
  test('fix: a daily rating keeps its own date even if its stored moment reads as the next day (phone moved east)', () => {
    const r = { ...rating('2026-03-10', 2), startAt: at(2026, 3, 11, 2) }; // noon London read in a +14 zone
    expect(dateKey(entryDayMs(r))).toBe('2026-03-10');
    expect(daysTouched(r, 0)).toEqual(['2026-03-10']);
  });
  const start = Date.UTC(2026, 9, 25, 0, 30); // 01:30 BST
  const end = Date.UTC(2026, 9, 25, 1, 30); // 01:30 GMT, one hour later
  test('the October clock change: 01:30 to 01:30 again is one real hour, in every zone', () => {
    expect(duration(end - start)).toBe('1 h');
  });
  ukTest('the October clock change in the UK: the attack still counts one day', () => {
    expect(daysTouched(attack(start, end, 2), 0)).toEqual(['2026-10-25']);
  });
  ukTest('the March clock change: 00:30 to 03:30 is two real hours', () => {
    expect(duration(at(2026, 3, 29, 3, 30) - at(2026, 3, 29, 0, 30))).toBe('2 h');
  });
});

describe('adding a headache afterwards from the calendar', () => {
  test('a past day gets 12:00 to 14:00', () => {
    expect(pastAttackTimes('2026-11-01', at(2026, 11, 7, 9))).toEqual([at(2026, 11, 1, 12), at(2026, 11, 1, 14)]);
  });
  test('fix: today at 08:00 gets 06:00 to 08:00, not a zero-minute headache', () => {
    expect(pastAttackTimes('2026-11-07', at(2026, 11, 7, 8))).toEqual([at(2026, 11, 7, 6), at(2026, 11, 7, 8)]);
  });
  test('today at 00:30 starts no earlier than midnight and never in the future', () => {
    expect(pastAttackTimes('2026-11-07', at(2026, 11, 7, 0, 30))).toEqual([at(2026, 11, 7, 0), at(2026, 11, 7, 0, 30)]);
  });
  test('today in the evening gets 12:00 to 14:00', () => {
    expect(pastAttackTimes('2026-11-07', at(2026, 11, 7, 19))).toEqual([at(2026, 11, 7, 12), at(2026, 11, 7, 14)]);
  });
});

describe('medicine days against the user\'s own limit', () => {
  const limit = 10;
  const days = Array.from({ length: 12 }, (_, i) => dose('tr', at(2026, 10, 1 + i * 2, 9)));
  test('12 days used in a month with a limit of 10 reads 12, every dose day counted once', () => {
    expect(medicineDays([...days, dose('tr', at(2026, 10, 1, 21))], 'tr', 2026, 9)).toBe(12);
    expect(12 > limit).toBe(true);
  });
  test('31 Oct 23:59 is October and 1 Nov 00:00 is November', () => {
    const ds = [dose('tr', at(2026, 10, 31, 23, 59)), dose('tr', at(2026, 11, 1, 0, 0))];
    expect(medicineDays(ds, 'tr', 2026, 9)).toBe(1);
    expect(medicineDays(ds, 'tr', 2026, 10)).toBe(1);
  });
  test('a chronic month: 16 headache days, 5 severe, medicine on 9 days', () => {
    const es = Array.from({ length: 16 }, (_, i) => attack(at(2026, 10, 1 + i, 8), at(2026, 10, 1 + i, 14), i < 5 ? 3 : 1));
    const ds = es.slice(0, 9).map(e => dose('tr', e.startAt + HOUR, e.id));
    expect(monthSummary(es, 2026, 9, at(2026, 10, 31), ds)).toEqual({ headacheDays: 16, severeDays: 5, medicineDays: 9 });
  });
});

describe('doctor report figures', () => {
  test('fix: "last 3 months" on 31 May starts on 1 March, not 4 March', () => {
    const r = reportData(data({}), 3, at(2026, 5, 31, 18));
    expect(dateKey(r.from)).toBe('2026-03-01');
    expect(r.days).toBe(92);
    expect(r.months.map(m => m.label)).toEqual(['March 2026', 'April 2026', 'May 2026']);
  });
  test('fix: "last month" on 31 March covers all of March (31 days)', () => {
    const r = reportData(data({}), 1, at(2026, 3, 31, 9));
    expect(dateKey(r.from)).toBe('2026-03-01');
    expect(r.days).toBe(31);
  });
  test('"last month" on 31 January covers all of January', () => {
    expect(dateKey(reportData(data({}), 1, at(2026, 1, 31)).from)).toBe('2026-01-01');
  });
  test('an attack with its end before its start never gives a negative median', () => {
    expect(reportData(data({ entries: [attack(at(2026, 10, 3, 15), at(2026, 10, 3, 9), 2)] }), 1, at(2026, 10, 20)).medianHours).toBe(0);
  });
  test('the PDF holds the period, every figure, the medicine row with the patient\'s limit, and the notes', () => {
    const tags = [{ id: 's', type: 'symptom' as const, label: 'Nausea', hidden: false, sort: 0 }, { id: 't', type: 'trigger' as const, label: 'Stress', hidden: false, sort: 0 }];
    const es = [attack(at(2026, 10, 2, 9), at(2026, 10, 2, 13), 3, { tags: ['s', 't'] }), attack(at(2026, 10, 9, 9), at(2026, 10, 9, 11), 1, { tags: ['s'] }),
      rating('2026-10-20', 2), rating('2026-10-21', 0)];
    const meds = [{ id: 'tr', name: 'Sumatriptan 50 mg', limitDays: 8, hidden: false, sort: 0 }];
    const ds = [dose('tr', at(2026, 10, 2, 10), es[0].id, 'good'), dose('tr', at(2026, 10, 9, 10), es[1].id, 'none')];
    const d = data({ entries: es, medicines: meds, doses: ds, tags });
    const r = reportData(d, 1, at(2026, 10, 31, 20));
    expect(r.days).toBe(31);
    expect(r.months[0]).toMatchObject({ label: 'October 2026 (30 days)', headache: 3, severe: 1, medicine: 2, longestH: 4 });
    expect(r.headacheDaysPerMonth).toBe(3); // 3 days in the 30 since the first entry (2 Oct), scaled to 30.44
    expect(r.medianHours).toBe(3);
    expect(r.medicines).toEqual([{ name: 'Sumatriptan 50 mg', doses: 2, days: 2, perMonth: 2, good: 1, partial: 0, none: 1, limit: 8 }]);
    expect(r.symptoms).toEqual([['Nausea', 2]]);
    expect(r.triggers).toEqual([['Stress', 1]]);
    const html = reportHtml(d, r, 'Ask about preventives 😴');
    expect(html).toContain('01 Oct 2026 to 31 Oct 2026 (31 days)');
    expect(html).toContain("<td>Sumatriptan 50 mg</td><td>2</td><td>2</td><td>2</td><td>8 days</td><td>1 helped, 0 a bit, 1 didn't</td>");
    expect(html).toContain('<b>2</b><span>attacks, median 3 h</span>');
    expect(html).toContain('Ask about preventives 😴');
    expect(html).toContain('2 of 2 attacks');
    expect(html).toContain('A diary, not a diagnosis.');
    expect(html).not.toMatch(/you should|safe dose|overuse|predict/i); // information, never advice
  });
  test('fix: a diary started 3 weeks into a 3-month report counts from its first entry and says so; from 28 days it gives days a month', () => {
    const es = Array.from({ length: 10 }, (_, i) => attack(at(2026, 10, 10, 9) + i * 2 * 24 * HOUR, at(2026, 10, 10, 11) + i * 2 * 24 * HOUR, 2));
    const d = data({ entries: es });
    const r = reportData(d, 3, at(2026, 10, 31, 20));
    expect(r.days).toBe(92); // the period itself is unchanged (1 Aug to 31 Oct)
    expect(r.rateDays).toBe(22); // 10 Oct to 31 Oct
    expect(r.headacheDaysPerMonth).toBe(13.8); // not 3.3 (10 over all 92 days)
    // Outside read of 1.1.0: 22 days are not stretched to a month.
    expect(reportHtml(d, r, '')).toContain('<b>10</b><span>headache days</span>');
    expect(reportHtml(d, r, '')).toContain('Diary started 10 Oct 2026 and covers 22 days: the figures are plain counts, not days a month');
    const week = reportData(d, 3, at(2026, 11, 7, 20));
    expect(week).toMatchObject({ rateDays: 29, headacheDaysPerMonth: 10.5 });
    expect(reportHtml(d, week, '')).toContain('<b>10.5</b><span>headache days a month</span>');
    expect(reportHtml(d, week, '')).toContain('Diary started 10 Oct 2026: monthly figures cover those 29 days');
  });
  test('a long attack log shows the latest 30 and says so', () => {
    const es = Array.from({ length: 40 }, (_, i) => attack(at(2026, 6, 1, 8) + i * 2 * 24 * HOUR, at(2026, 6, 1, 10) + i * 2 * 24 * HOUR, 2));
    const d = data({ entries: es });
    const html = reportHtml(d, reportData(d, 6, at(2026, 9, 30)), '');
    expect(html).toContain('(latest 30 of 40)');
  });
});

// Read with Node's own fs, so a missing fixture fails the test instead of skipping it.
const fs: { readFileSync(p: string, enc: string): string } = jest.requireActual('fs');
const readFixture = (name: string) => fs.readFileSync(expect.getState().testPath!.replace(/personas\.test\.ts$/, 'fixtures/' + name), 'utf8');

describe('backup files', () => {
  const full = data({
    entries: [attack(at(2026, 9, 1, 9), at(2026, 9, 1, 11), 2, { notes: 'line one\nline two, "quoted" 😴', tags: ['s', 't'] }), rating('2026-09-02', 0),
      attack(at(2026, 9, 3, 9), null, 3)],
    medicines: [{ id: 'm', name: 'Sumatriptan', limitDays: 8, hidden: false, sort: 0 }, { id: 'm2', name: 'Old pill', limitDays: null, hidden: true, sort: 1 }],
    doses: [dose('m', at(2026, 9, 1, 10), 'e0', 'partial'), dose('m2', at(2026, 9, 3, 10), null, null)],
    tags: [{ id: 's', type: 'symptom', label: 'Nausea', hidden: true, sort: 0 }, { id: 't', type: 'trigger', label: 'Stress', hidden: false, sort: 3 }],
    settings: { onboarded: true, dailyMode: true, haptics: false, reportNotes: 'Ask about <b>', reportMonths: 6 },
  });
  full.doses[0].entryId = full.entries[0].id;

  test('every field of every row and setting survives a save and restore', () => {
    const back = fromBackup(toBackup(full));
    expect(back).toEqual(full);
    for (const k of ['entries', 'medicines', 'doses', 'tags'] as const) {
      back[k].forEach((row, i) => expect(Object.keys(row).sort()).toEqual(Object.keys(full[k][i]).sort()));
    }
  });

  test('a backup saved by an older Dimroom (fixture file, optional fields left out) restores with the app\'s own defaults', () => {
    const text = readFixture('backup-older.json'); // missing fixture = failure
    const d = fromBackup(text);
    expect(d.entries[0]).toMatchObject({ endAt: null, notes: '', day: null });
    expect(d.medicines[0]).toMatchObject({ limitDays: null, hidden: false, sort: 0 });
    expect(d.doses[0]).toMatchObject({ entryId: null, relief: null });
    expect(d.settings).toEqual({ ...DEFAULT_SETTINGS, onboarded: true });
  });

  const good = JSON.parse(toBackup(full));
  test.each([
    ['two entries with one id', { entries: [good.entries[0], good.entries[0]] }],
    ['a report period of "abc"', { settings: { ...good.settings, reportMonths: 'abc' } }],
    ['daily mode as text', { settings: { ...good.settings, dailyMode: 'yes' } }],
    ['a dose for an entry that is not in the file', { doses: [{ ...good.doses[0], entryId: 'gone' }] }],
    ['a relief nobody can pick', { doses: [{ ...good.doses[0], relief: 'great' }] }],
    ['a daily rating with no real date', { entries: [{ ...good.entries[1], day: 'yesterday' }] }],
    ['an attack rated None', { entries: [{ ...good.entries[0], severity: 0 }] }],
    ['notes that are a number', { entries: [{ ...good.entries[0], notes: 5 }] }],
    ['a medicine whose name is not text', { medicines: [{ ...good.medicines[0], name: 7 }, good.medicines[1]] }], // a blank one is filled in (Codex read of 1.0.1, 1)
    ['a limit of 40 days a month', { medicines: [{ ...good.medicines[0], limitDays: 40 }, good.medicines[1]] }],
  ])('fix: refuses a damaged backup (%s)', (_, change) => {
    expect(() => fromBackup(JSON.stringify({ ...good, ...change }))).toThrow('damaged');
  });

  test('a file cut off halfway is refused', () => {
    const text = toBackup(full);
    expect(() => fromBackup(text.slice(0, Math.floor(text.length / 2)))).toThrow("isn't a Dimroom backup");
  });

  test('the spreadsheet carries every entry, dose, tag and note', () => {
    const csv = toCsv(full);
    expect(csv).toContain('Attack,2026-09-01 09:00,2026-09-01 11:00,Moderate,Nausea,Stress,"line one\nline two, ""quoted"" 😴"');
    expect(csv).toContain('Daily rating,2026-09-02,,None,,,');
    expect(csv).toContain('Attack,2026-09-03 09:00,,Severe,,,');
    expect(csv).toContain('Sumatriptan,2026-09-01 10:00,Helped a bit,2026-09-01 09:00');
    expect(csv).toContain('Old pill,2026-09-03 10:00,,');
  });
});

describe('phone storage rows', () => {
  test('fix: a damaged symptom list in one row reads as empty instead of stopping the diary from opening', () => {
    const row = { id: 'a', kind: 'attack', start_at: 1, end_at: null, severity: 2, day: null, notes: '', tags: '{oops', created_at: 1, updated_at: 1 };
    expect(fromRow<Entry>('entry', row).tags).toEqual([]);
    expect(fromRow<Entry>('entry', { ...row, tags: '"text"' }).tags).toEqual([]);
    expect(fromRow<Entry>('entry', { ...row, tags: '["s1"]' }).tags).toEqual(['s1']);
  });
});

test('three years of data: report and month numbers stay fast', () => {
  const es: Entry[] = [];
  for (let i = 0; i < 365 * 3; i++) es.push(attack(at(2024, 1, 1, 9) + i * 24 * HOUR, at(2024, 1, 1, 13) + i * 24 * HOUR, 1 + (i % 3)));
  const d = data({ entries: es, doses: es.map(e => dose('m', e.startAt + HOUR, e.id)), medicines: [{ id: 'm', name: 'M', limitDays: 10, hidden: false, sort: 0 }] });
  const t0 = Date.now();
  reportHtml(d, reportData(d, 6, at(2026, 12, 31)), '');
  daySeverities(d.entries, at(2026, 12, 31));
  expect(Date.now() - t0).toBeLessThan(1500);
});
