import { fromBackup, toBackup } from '../backup';
import { toCsv } from '../csv';
import { type Data, DEFAULT_SETTINGS, type Dose, type Entry, medicineDays, monthSummary } from '../model';
import { reportData, reportHtml } from '../report';

const at = (mo: number, d: number, h = 12, mi = 0) => new Date(2026, mo - 1, d, h, mi).getTime();
const attack = (id: string, start: number, end: number | null, severity: number, tags: string[] = []): Entry =>
  ({ id, kind: 'attack', startAt: start, endAt: end, severity, day: null, notes: '', tags, createdAt: start, updatedAt: start });
const dose = (id: string, medicineId: string, takenAt: number, entryId: string | null = null, relief: Dose['relief'] = null): Dose =>
  ({ id, medicineId, takenAt, entryId, relief });

const data: Data = {
  entries: [
    attack('a1', at(8, 5, 9), at(8, 5, 15), 2, ['s1', 't1']),
    attack('a2', at(9, 10, 22), at(9, 11, 6), 3, ['s1']),
    attack('a3', at(9, 20, 14), at(9, 20, 17), 1, ['t1']),
    { id: 'd1', kind: 'day', startAt: at(9, 25), endAt: null, severity: 2, day: '2026-09-25', notes: 'tired, "foggy"', tags: [], createdAt: 0, updatedAt: 0 },
  ],
  medicines: [{ id: 'm1', name: 'Triptan', limitDays: 10, hidden: false, sort: 0 }, { id: 'm2', name: 'Ibuprofen', limitDays: null, hidden: false, sort: 1 }],
  doses: [
    dose('x1', 'm1', at(9, 10, 22, 30), 'a2', 'good'), dose('x2', 'm1', at(9, 11, 3), 'a2', 'partial'),
    dose('x3', 'm2', at(9, 20, 14, 30), 'a3', 'none'), dose('x4', 'm1', at(8, 5, 10), 'a1', 'good'),
  ],
  tags: [{ id: 's1', type: 'symptom', label: 'Nausea', hidden: false, sort: 0 }, { id: 't1', type: 'trigger', label: 'Poor sleep', hidden: false, sort: 0 }],
  settings: { ...DEFAULT_SETTINGS, onboarded: true },
};
const NOW = at(9, 30, 18);

test('medicine days count distinct days, and a dose after midnight is a new day (spec check 6)', () => {
  expect(medicineDays(data.doses, 'm1', 2026, 8)).toBe(2); // 10 Sep 22:30 and 11 Sep 03:00
  expect(medicineDays(data.doses, 'm1', 2026, 7)).toBe(1);
  expect(monthSummary(data.entries, 2026, 8, NOW, data.doses).medicineDays).toBe(3);
});

test('report numbers for the last month match the diary (spec check 8)', () => {
  const r = reportData(data, 1, NOW);
  expect(r.months.map(m => m.label)).toEqual(['August 2026 (1 day)', 'September 2026']); // 31 Aug to 30 Sep
  expect(r.months[1]).toMatchObject({ headache: 4, severe: 2, medicine: 3, longestH: 8 }); // 10, 11, 20, 25 Sep; 10+11 severe
  expect(r.attacks.map(a => a.id)).toEqual(['a2', 'a3']);
  expect(r.medicines.find(m => m.name === 'Triptan')).toMatchObject({ doses: 2, days: 2, good: 1, partial: 1, limit: 10 });
  expect(r.symptoms).toEqual([['Nausea', 1]]);
});

test('a three-month report covers every month and the calendar marks medicine days', () => {
  const r = reportData(data, 3, NOW);
  expect(r.months.map(m => m.key)).toEqual(['2026-07-', '2026-08-', '2026-09-']);
  expect(r.calendar[2].cells.find(c => c.key === '2026-09-11')).toMatchObject({ sev: 3, med: true });
});

test('the report HTML has two pages, the notes and no unescaped input', () => {
  const html = reportHtml(data, reportData(data, 3, NOW), 'Ask about <preventives>');
  expect(html.match(/class="page"/g)).toHaveLength(2);
  expect(html).toContain('Ask about &lt;preventives&gt;');
  expect(html).toContain('Triptan');
  expect(html).not.toMatch(/predict|detect|treatment advice/i);
});

test('CSV has every entry and dose, quoted where needed, with a byte-order mark (spec check 9)', () => {
  const csv = toCsv(data);
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  const lines = csv.slice(1).split('\r\n');
  expect(lines.filter(l => /^(Attack|Daily rating),/.test(l))).toHaveLength(4);
  expect(lines.filter(l => /^(Triptan|Ibuprofen),/.test(l))).toHaveLength(4);
  expect(csv).toContain('"tired, ""foggy"""');
});

test('a backup file round-trips, and other files are refused', () => {
  const back = fromBackup(toBackup(data));
  expect(back.entries).toEqual(data.entries);
  expect(back.doses).toEqual(data.doses);
  expect(() => fromBackup('{"hello":1}')).toThrow("isn't a Dimroom backup");
  expect(() => fromBackup('not json')).toThrow("isn't a Dimroom backup");
});
