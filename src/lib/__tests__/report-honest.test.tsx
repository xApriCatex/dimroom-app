// The doctor's report never prints a time Dimroom guessed, and never stretches a few days into a month (outside read of 1.1.0,
// 2026-12-24). Also what happens to the mark in a backup, forwards and backwards: fixtures/v1.0.3 is the live version's own
// code (`git show 457a70b:src/lib/{backup,model,error-words,report}.ts`, unchanged).
/* eslint-disable @typescript-eslint/no-require-imports -- a fake's own parts are loaded inside it */
import { render } from '@testing-library/react-native';

import Report from '../../app/(tabs)/report';
import { readBackup, toBackup } from '../backup';
import { toCsv } from '../csv';
import { type Data, DEFAULT_SETTINGS, type Dose, type Entry, HOUR, monthSummary, noonOf, timeIsGuess } from '../model';
import { reportData, reportHtml } from '../report';
import * as live from './fixtures/v1.0.3/backup';
import * as liveReport from './fixtures/v1.0.3/report';

const mockStore = { data: null as unknown as Data, now: 0 };
jest.mock('expo-router', () => ({ router: { push: () => {} } }));
jest.mock('expo-haptics', () => ({ impactAsync: async () => {}, ImpactFeedbackStyle: {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/confirm', () => ({ notify: () => {}, confirm: () => Promise.resolve(false) }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ has: true }), plusNow: () => true }));
jest.mock('@/lib/share', () => ({ sharePdf: async () => {}, finishCleanup: () => {} }));
jest.mock('@/lib/store', () => ({
  useData: () => mockStore.data, getData: () => mockStore.data, useNow: () => mockStore.now, useSavingIsOff: () => false, useUnsaved: () => new Set(),
  readyToExport: () => true, setSetting: () => {}, retryRead: () => true, retryPending: () => true,
}));

const at = (mo: number, d: number, h = 12, mi = 0) => new Date(2026, mo - 1, d, h, mi).getTime();
const NOW = at(12, 24, 18);
const attack = (id: string, startAt: number, endAt: number | null, severity: number, day: string | null = null): Entry =>
  ({ id, kind: 'attack', startAt, endAt, severity, day, notes: '', tags: [], createdAt: startAt, updatedAt: startAt });
const guess = (id: string, day: string, severity: number) => attack(id, noonOf(day), noonOf(day) + 2 * HOUR, severity, day);
const dose = (id: string, takenAt: number, entryId: string): Dose => ({ id, medicineId: 'm', takenAt, entryId, relief: 'good' });
const diary = (entries: Entry[], doses: Dose[] = [], settings: Partial<Data['settings']> = {}): Data => ({
  entries, doses, medicines: [{ id: 'm', name: 'Triptan', limitDays: 8, hidden: false, sort: 0 }], tags: [], settings: { ...DEFAULT_SETTINGS, onboarded: true, ...settings },
});
const pdf = (d: Data, months = 3, now = NOW) => reportHtml(d, reportData(d, months, now), '');
const stats = (html: string) => [...html.split('<h2>Calendar</h2>')[0].matchAll(/<b>([^<]*)<\/b><span>([^<]*)<\/span>/g)].map(m => `${m[1]} ${m[2]}`);
const rowsOf = (html: string, table: string) => html.split(table)[1].split('</table>')[0];

describe('months before the diary began', () => {
  const month = (m: number) => new Intl.DateTimeFormat(undefined, { calendar: 'gregory', month: 'long', year: 'numeric' }).format(new Date(2026, m - 1, 1));

  test('a diary begun this month never reads as earlier months without a headache', () => {
    const d = diary([attack('a', at(12, 20, 8), at(12, 20, 11), 2)]);
    const r = reportData(d, 3, NOW), html = pdf(d);
    expect(r.months.map(m => [m.label, m.headache])).toEqual([[`${month(12)} (5 days)`, 1]]);
    expect(r.calendar).toHaveLength(1);
    expect(r.calendar[0].cells.filter(c => c.inside).map(c => c.key)).toEqual(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']);
    for (const m of [9, 10, 11]) expect(rowsOf(html, '<h2>By month</h2>')).not.toContain(month(m));
  });

  test('a month without a headache after the diary began is still there, with its 0', () => {
    const r = reportData(diary([attack('a', at(10, 30, 8), at(10, 30, 11), 2), attack('b', at(12, 1, 8), at(12, 1, 9), 1)]), 3, NOW);
    expect(r.months.map(m => [m.label, m.headache])).toEqual([[`${month(10)} (2 days)`, 1], [month(11), 0], [`${month(12)} (24 days)`, 1]]);
  });

  test('a diary older than the period, or an empty one, keeps every month', () => {
    const old = diary([attack('a', at(5, 2, 8), at(5, 2, 11), 2)]);
    for (const d of [old, diary([])]) expect(reportData(d, 3, NOW).months.map(m => m.key)).toEqual(['2026-09-', '2026-10-', '2026-11-', '2026-12-']);
  });
});

describe('a guessed time in what the doctor and the person get', () => {
  const known = [attack('k1', at(11, 2, 8), at(11, 2, 11), 2), attack('k2', at(12, 5, 8), at(12, 5, 17), 3)]; // 3 h and 9 h
  const d = diary([...known, guess('g1', '2026-12-10', 3)], [dose('x1', noonOf('2026-12-10'), 'g1'), dose('x2', at(12, 10, 16), 'g1'), dose('x3', at(12, 5, 9), 'k2')]);

  test('the median and the longest leave it out; its day, its severity and its medicine day count as always', () => {
    const r = reportData(d, 3, NOW);
    expect(r).toMatchObject({ medianHours: 6, timeNotKnown: 1, headacheDays: 3, severeDays: 2, medicineDays: 2 });
    expect(r.attacks).toHaveLength(3);
    expect(r.months.map(m => [m.headache, m.severe, m.longestH, m.timeNotKnown])).toEqual([[1, 0, 3, 0], [2, 2, 9, 1]]); // begun on 2 November: no earlier month
    expect(monthSummary(d.entries, 2026, 11, NOW).headacheDays).toBe(2);
  });

  test('the PDF says the time is not known: in the log, by the median, and under the months', () => {
    const html = pdf(d);
    expect(stats(html)).toContain('3 attacks, median 6 h (time not known for 1)');
    expect(rowsOf(html, '<table class="log">')).toContain('<td>not known</td><td>not known</td><td>Severe</td><td>-</td><td><bdi>Triptan</bdi> (helped)<br>16:00 <bdi>Triptan</bdi> (helped)</td>');
    expect(html).not.toContain('12:00');
    expect(html).toContain('The patient did not give the time of 1 attack. Its day is counted; no length here includes it.');
  });

  test('with nothing else in the diary there is no median and no longest attack, rather than a wrong one', () => {
    const two = diary([guess('g1', '2026-12-10', 3), guess('g2', '2026-12-12', 1)]);
    const html = pdf(two);
    expect(stats(html)).toContain('2 attacks (time not known for 2)');
    expect(rowsOf(html, '<h2>By month</h2>')).toMatch(/December 2026[^<]*<\/td><td>2<\/td><td>1<\/td><td>0<\/td><td>not known<\/td>/);
    expect(html).toContain('of 2 attacks. Their days are counted; no length here includes them.');
    expect(html).not.toMatch(/12:00|2 h\b|median/);
  });

  test('settled, it is a headache like any other and nothing says "not known"', () => {
    const settled = diary(d.entries.map(e => ({ ...e, day: null })), d.doses);
    const html = pdf(settled);
    expect(reportData(settled, 3, NOW).medianHours).toBe(3); // 2, 3 and 9
    expect(html).not.toContain('not known');
    expect(html).toContain('<td>12:00</td><td>2 h</td><td>Severe</td>');
    expect(html).not.toContain('did not give the time');
  });

  test('the spreadsheet gives its day and says the time is not known', () => {
    const lines = toCsv(d).split('\r\n');
    expect(lines).toContain('Attack,2026-12-10,Time not known,Severe,,,');
    expect(lines).toContain('Attack,2026-12-05 08:00,2026-12-05 17:00,Severe,,,');
    expect(lines).toContain('Triptan,2026-12-10,Helped,2026-12-10,');
    expect(lines).toContain('Triptan,2026-12-10 16:00,Helped,2026-12-10,');
    expect(lines).toContain('Triptan,2026-12-05 09:00,Helped,2026-12-05 08:00,');
  });
});

describe('the mark in a backup', () => {
  const marked = diary([attack('k', at(12, 5, 8), at(12, 5, 17), 3), guess('g', '2026-12-10', 2)], [dose('x', noonOf('2026-12-10'), 'g')]);

  test('a backup made now brings it back, with nothing filled in', () => {
    const back = readBackup(toBackup(marked), NOW);
    expect(back).toEqual({ data: marked, filled: 0 });
    expect(back.data.entries.map(timeIsGuess)).toEqual([false, true]);
  });

  test("a backup written by the live 1.0.3's own code opens unchanged, and nothing in it is marked", () => {
    // What 1.0.3 saves for a headache added on the Calendar: noon to two, and no day.
    const old = diary([attack('c', noonOf('2026-12-10'), noonOf('2026-12-10') + 2 * HOUR, 2), attack('r', at(12, 24, 9), null, 1),
      { ...attack('d', noonOf('2026-12-11'), null, 1, '2026-12-11'), kind: 'day' }], [dose('x', noonOf('2026-12-10'), 'c')]);
    const back = readBackup(live.toBackup(old), NOW);
    expect(back).toEqual({ data: old, filled: 0 });
    expect(back.data.entries.some(timeIsGuess)).toBe(false);
    expect(pdf(back.data)).not.toContain('not known');
  });

  test('1.0.3 opens a backup made now, whole; it shows the guess as a time, as it always did, and keeps the mark for the next update', () => {
    const inOld = live.readBackup(toBackup(marked), NOW);
    expect(inOld).toEqual({ data: marked, filled: 0 });
    expect(liveReport.reportHtml(inOld.data, liveReport.reportData(inOld.data, 3, NOW), '')).toContain('<td>12:00</td><td>2 h</td><td>Moderate</td>');
    expect(readBackup(live.toBackup(inOld.data), NOW).data.entries.map(timeIsGuess)).toEqual([false, true]);
  });

  test('a day that is not a date marks nothing, and is counted as filled in', () => {
    const file = JSON.parse(toBackup(marked));
    file.entries[0].day = 'yesterday';
    file.entries[1].day = 7;
    const back = readBackup(JSON.stringify(file), NOW);
    expect(back.filled).toBe(2);
    expect(back.data.entries.map(e => e.day)).toEqual([null, null]);
  });
});

describe('a diary that covers fewer than 28 days shows plain counts', () => {
  const show = async (d: Data, now = NOW) => { mockStore.data = d; mockStore.now = now; return render(<Report />); };
  /** One severe headache with medicine on the first day, so the diary covers `days` days up to NOW. */
  const covering = (days: number) => {
    const start = at(12, 24 - days + 1, 9);
    return diary([attack('a', start, start + 3 * HOUR, 3)], [dose('x', start + HOUR, 'a')]);
  };

  test('one headache in a two-day diary is one headache day, on the Report tab', async () => {
    const s = await show(covering(2));
    expect(s.getByText('headache day')).toBeTruthy();
    expect(s.getByText('medicine day')).toBeTruthy();
    expect(s.getAllByText('1')).toHaveLength(3); // with "1 attack"
    expect(s.getByText('Your diary starts 23 Dec 2026 and covers 2 days so far, so these are plain counts. Days a month show once it covers 28.')).toBeTruthy();
    expect(s.queryByText(/days a month$|monthly figures|15\.2/)).toBeNull();
  });

  test('and everywhere in the PDF, the medicine table included; the monthly limit the person set stays', () => {
    const html = pdf(covering(2));
    expect(stats(html)).toEqual(['1 headache day', '1 severe day', '1 attack, median 3 h', '1 day with medicine']);
    expect(html).toContain('(91 days). Diary started 23 Dec 2026 and covers 2 days: the figures are plain counts, not days a month</p>');
    expect(html).not.toMatch(/15\.2|headache days a month|Days a month|monthly figures/);
    expect(html).toContain("<th>Doses</th><th>Days used</th><th>Patient's own monthly limit</th><th>Relief reported</th>");
    expect(html).toContain('<td>Triptan</td><td>1</td><td>1</td><td>8 days</td><td>1 helped, 0 a bit, 0 didn\'t</td>');
  });

  test('two of each, and none, read right; a diary begun today covers 1 day', () => {
    const two = diary([attack('a', at(12, 20, 9), at(12, 20, 10), 1), attack('b', at(12, 22, 9), at(12, 22, 10), 1)]);
    expect(stats(pdf(two))).toEqual(['2 headache days', '0 severe days', '2 attacks, median 1 h', '0 days with medicine']);
    expect(pdf(covering(1))).toContain('covers 1 day: ');
  });

  test('27 days: counts. 28 days: days a month, as in the live version but for the days before the diary began', async () => {
    expect(reportData(covering(27), 3, NOW)).toMatchObject({ rateDays: 27, countsOnly: true });
    const d28 = covering(28);
    expect(reportData(d28, 3, NOW)).toMatchObject({ rateDays: 28, countsOnly: false, headacheDaysPerMonth: 1.1 });
    const rest = (html: string) => html.replace(/<h2>Calendar<\/h2>.*?<\/table>/s, '').replace(/<h2>By month<\/h2>.*?<\/table>/s, '');
    for (const months of [1, 3, 6]) {
      const now = pdf(d28, months), before = liveReport.reportHtml(d28, liveReport.reportData(d28, months, NOW), '');
      expect(rest(now)).toBe(rest(before));
      expect(rest(now).length).toBeLessThan(now.length - 1000); // both tables really were taken out
      expect(rowsOf(now, '<h2>By month</h2>').match(/<tr><td>/g)).toHaveLength(2); // November and December
    }
    const s = await show(d28);
    expect(s.getByText('headache days a month')).toBeTruthy();
    expect(s.getByText('medicine days a month')).toBeTruthy();
    expect(s.getByText('Your diary starts 27 Nov 2026, so the monthly figures cover those 28 days.')).toBeTruthy();
  });

  test('an old diary is counted over the period, whatever the period holds; an empty one is unchanged', () => {
    const old = diary([attack('a', at(3, 1, 9), at(3, 1, 12), 3), attack('b', at(12, 20, 9), at(12, 20, 12), 3)]);
    expect(reportData(old, 1, NOW).countsOnly).toBe(false);
    expect(pdf(old, 1)).toBe(liveReport.reportHtml(old, liveReport.reportData(old, 1, NOW), ''));
    expect(pdf(diary([]))).toBe(liveReport.reportHtml(diary([]), liveReport.reportData(diary([]), 3, NOW), ''));
  });
});
