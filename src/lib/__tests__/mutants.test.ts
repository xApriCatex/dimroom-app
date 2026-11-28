// B3 (mutation testing): each test here kills Stryker survivors that changed something a user or a doctor would see.
// Dates are built in local time, so the same diary reads the same in every time zone the suite is run in (rule 42h).
import { readBackup } from '../backup';
import * as M from '../model';
import { type Data, type Dose, type Entry, type Medicine, type Tag } from '../model';
import { reportData, reportHtml } from '../report';

const H = M.HOUR;
const at = (m: number, d: number, h = 0, min = 0, y = 2026) => new Date(y, m, d, h, min).getTime();
const attack = (id: string, start: number, end: number | null, severity: number, tags: string[] = [], extra: Partial<Entry> = {}): Entry =>
  ({ id, kind: 'attack', startAt: start, endAt: end, severity, day: null, notes: '', tags, createdAt: start, updatedAt: start, ...extra });
const rating = (id: string, key: string, severity: number, tags: string[] = []): Entry =>
  ({ id, kind: 'day', startAt: M.noonOf(key), endAt: null, severity, day: key, notes: '', tags, createdAt: 0, updatedAt: 0 });
const diary = (p: Partial<Data>): Data => ({ entries: [], medicines: [], doses: [], tags: [], settings: { ...M.DEFAULT_SETTINGS, onboarded: true }, ...p });

describe('model: what the app shows', () => {
  test('first-launch settings and the starter symptom, trigger and relief words are the ones the listing promises', () => {
    expect(M.DEFAULT_SETTINGS).toEqual({ onboarded: false, dailyMode: false, haptics: true, reportNotes: '', reportMonths: 3 });
    expect(M.SEED_SYMPTOMS).toEqual(['Light sensitivity', 'Sound sensitivity', 'Nausea', 'Aura', 'Vomiting', 'Neck pain', 'Dizziness']);
    expect(M.SEED_TRIGGERS).toEqual(['Poor sleep', 'Period', 'Missed meal', 'Stress', 'Alcohol', 'Weather', 'Screen time', 'Dehydration']);
    expect(M.RELIEF_NAME).toEqual({ good: 'Helped', partial: 'Helped a bit', none: "Didn't help" });
  });

  test('a daily rating marks only its own date, and a rating with no date marks none', () => {
    const r = rating('d', '2026-03-04', 2);
    expect(M.daysTouched(r, at(5, 1))).toEqual(['2026-03-04']);
    expect(M.daysTouched({ ...r, day: null }, at(5, 1))).toEqual([]);
  });

  test('the running headache shown is the newest running attack, never a daily rating or a finished one', () => {
    const entries = [
      attack('old', at(2, 1, 9), null, 1), attack('newest', at(2, 3, 9), null, 2), attack('mid', at(2, 2, 9), null, 1),
      { ...rating('day', '2026-03-05', 1) }, attack('done', at(2, 6, 9), at(2, 6, 10), 1),
    ];
    expect(M.ongoing(entries)?.id).toBe('newest');
    expect(M.ongoing([attack('done', at(2, 6, 9), at(2, 6, 10), 1)])).toBeUndefined();
  });

  test("a day's rating is that day's rating entry, not an attack and not another day's", () => {
    const entries = [attack('a', at(2, 4, 9), at(2, 4, 10), 2, [], { day: '2026-03-04' }), rating('other', '2026-03-03', 1), rating('want', '2026-03-04', 3)];
    expect(M.dailyRating(entries, '2026-03-04')?.id).toBe('want');
    expect(M.dailyRating(entries, '2026-03-05')).toBeUndefined();
  });

  test('a day lists only its own entries, newest first', () => {
    const entries = [attack('morning', at(2, 4, 9), at(2, 4, 10), 1), attack('elsewhere', at(2, 6, 9), at(2, 6, 10), 1),
      attack('evening', at(2, 4, 19), at(2, 4, 20), 2), rating('noon', '2026-03-04', 1)];
    expect(M.entriesOn(entries, '2026-03-04', at(5, 1)).map(e => e.id)).toEqual(['evening', 'noon', 'morning']);
  });

  test("a rating belongs to its own date even if its time says otherwise; an attack belongs to when it started", () => {
    const r = { ...rating('d', '2026-03-04', 1), startAt: at(2, 9, 3) };
    expect(M.entryDayMs(r)).toBe(M.noonOf('2026-03-04'));
    expect(M.entryDayMs(attack('a', at(2, 9, 3), null, 1, [], { day: '2026-03-04' }))).toBe(at(2, 9, 3));
    expect(M.entryDayMs({ ...r, day: null })).toBe(at(2, 9, 3));
  });

  test('lengths at the edges: one minute, ten hours', () => {
    expect(M.duration(29_000)).toBe('under a minute');
    expect(M.duration(60_000)).toBe('1 min');
    expect(M.duration(9 * H + 59 * 60_000)).toBe('9 h 59 min');
    expect(M.duration(10 * H + 5 * 60_000)).toBe('10 h');
  });

  test('a limit typed with a 9 counts, in Western, Persian and Arabic digits', () => {
    expect(M.parseLimit('9')).toBe(9);
    expect(M.parseLimit('19')).toBe(19);
    expect(M.parseLimit('۹')).toBe(9);
    expect(M.parseLimit('١٩')).toBe(19);
  });
});

// ---------------- the doctor report ----------------
// 15 June 2026, 18:00. Three months back is 16 March: the report covers 16 Mar to 15 Jun, 92 days, four months.
const NOW = at(5, 15, 18);
const tags: Tag[] = [
  { id: 'sN', type: 'symptom', label: 'Nausea', hidden: false, sort: 0 }, { id: 'sA', type: 'symptom', label: 'Aura', hidden: false, sort: 1 },
  { id: 'sL', type: 'symptom', label: 'Light sensitivity', hidden: false, sort: 2 }, { id: 'tS', type: 'trigger', label: 'Stress', hidden: false, sort: 0 },
  { id: 'tP', type: 'trigger', label: 'Poor sleep', hidden: false, sort: 1 }, { id: 'tM', type: 'trigger', label: 'Period', hidden: false, sort: 2 },
];
const medicines: Medicine[] = [
  { id: 'm1', name: 'Sumatriptan', limitDays: 10, hidden: false, sort: 0 }, { id: 'm2', name: 'Ibuprofen <200mg>', limitDays: null, hidden: false, sort: 1 },
];
const a2 = attack('a2', at(2, 16, 0), at(2, 16, 1), 1, ['sA', 'gone']); // starts the very first moment of the period; one tag since deleted
const a1 = attack('a1', at(3, 2, 8), at(3, 2, 20), 2, ['sN', 'tS']); // 12 h
const a3 = attack('a3', at(4, 20, 22), at(4, 21, 8), 3, ['sN', 'tS', 'tP']); // 10 h, over midnight
const a4 = attack('a4', at(5, 15, 16), null, 2); // still going
const before = attack('before', at(2, 10, 10), at(2, 10, 12), 3, ['sN']);
const dose = (id: string, medicineId: string, takenAt: number, entryId: string | null, relief: Dose['relief']): Dose => ({ id, medicineId, takenAt, entryId, relief });
const report: Data = diary({
  entries: [a3, a1, before, a4, a2, rating('d1', '2026-04-10', 1, ['sL', 'tM']), rating('d2', '2026-03-01', 2, ['sL']), rating('d3', '2026-05-05', 0, ['tM'])],
  medicines, tags,
  doses: [
    dose('x5', 'm1', at(4, 20, 23), 'a3', null), dose('x1', 'm1', at(2, 16, 0), 'a2', 'good'), dose('x3', 'm1', at(3, 2, 15), 'a1', 'none'),
    dose('x2', 'm1', at(3, 2, 9), 'a1', 'partial'), dose('x0', 'm2', at(2, 10, 11), 'before', 'good'), dose('x9', 'm1', at(5, 15, 19), null, null),
  ],
});
const monthName = (m: number, y = 2026) => new Intl.DateTimeFormat(undefined, { calendar: 'gregory', month: 'long', year: 'numeric' }).format(new Date(y, m, 1));

describe('doctor report numbers', () => {
  const r = reportData(report, 3, NOW);

  test('only attacks, doses and ratings inside the period count, and attacks are listed in time order', () => {
    expect(r.days).toBe(92);
    expect(r.attacks.map(a => a.id)).toEqual(['a2', 'a1', 'a3', 'a4']);
    expect(r.ratedDays).toBe(2);
    expect(r.medianHours).toBe(10); // finished lengths 1, 12, 10: the middle one is 10, and the running one is left out
    expect([r.headacheDaysPerMonth, r.severeDaysPerMonth, r.medicineDaysPerMonth]).toEqual([2, 0.7, 1]);
  });

  test('each month counts only its own days, attacks and medicine; part months say how many days they cover', () => {
    expect(r.months.map(m => [m.label, m.headache, m.severe, m.medicine, m.longestH])).toEqual([
      [`${monthName(2)} (16 days)`, 1, 0, 1, 1], [monthName(3), 2, 0, 1, 12], [monthName(4), 2, 2, 1, 10], [`${monthName(5)} (15 days)`, 1, 0, 0, 2],
    ]);
  });

  test('the calendar has every day of each month, shading only days inside the period', () => {
    expect(r.calendar.map(m => m.cells.length)).toEqual([31, 30, 31, 30]);
    const march = r.calendar[0].cells;
    expect(march[0]).toEqual({ key: '2026-03-01', sev: 2, med: false, inside: false });
    expect(march[9]).toEqual({ key: '2026-03-10', sev: 3, med: false, inside: false });
    expect(march[15]).toEqual({ key: '2026-03-16', sev: 1, med: true, inside: true });
  });

  test('medicine: doses and relief counted per medicine; a medicine not taken in the period is left out', () => {
    expect(r.medicines).toEqual([{ name: 'Sumatriptan', doses: 4, days: 3, perMonth: 1, limit: 10, good: 1, partial: 1, none: 1 }]);
  });

  test('symptoms and triggers are ranked by how often they were noted; a deleted tag is skipped', () => {
    expect(r.symptoms).toEqual([['Nausea', 2], ['Aura', 1]]);
    expect(r.triggers).toEqual([['Stress', 2], ['Poor sleep', 1]]);
    expect(r.daySymptoms).toEqual([['Light sensitivity', 1]]);
    expect(r.dayTriggers).toEqual([['Period', 2]]);
  });

  test('a period over New Year has exactly its own months', () => {
    expect(reportData(diary({}), 3, at(1, 10, 12, 0, 2027)).months).toHaveLength(4);
  });
});

describe('doctor report pages', () => {
  test('the two pages as printed (whole page pinned: wording, shading, dots, log, escaping)', () => {
    expect(reportHtml(report, reportData(report, 3, NOW), 'Ask about <triptans> & "rebound"')).toMatchSnapshot();
  });

  test('an empty period says so in plain words', () => {
    const d = diary({});
    expect(reportHtml(d, reportData(d, 3, NOW), '')).toMatchSnapshot();
  });

  test('the attack log shows the latest 30 and says so; exactly 30 needs no note', () => {
    const many = (n: number) => diary({ entries: Array.from({ length: n }, (_, i) => attack(`k${i}`, at(5, 14, 0, i * 10), at(5, 14, 0, i * 10 + 5), 1)) });
    const d31 = many(31), d30 = many(30);
    const h31 = reportHtml(d31, reportData(d31, 3, NOW), ''), h30 = reportHtml(d30, reportData(d30, 3, NOW), '');
    expect(h31).toContain('Attack log (latest 30 of 31)');
    expect(h31.split('<table class="log">')[1].match(/<tr><td>/g)).toHaveLength(30);
    expect(h30).toContain('<h2>Attack log</h2>');
  });
});

// ---------------- the backup file ----------------
const T = at(5, 14, 9);
const goodFile = () => ({
  format: 'dimroom-backup', version: 1,
  entries: [
    { id: 'a1', kind: 'attack', startAt: T, endAt: T + H, severity: 2, day: null, notes: '', tags: ['s1'], createdAt: T - 5, updatedAt: T - 3 },
    { id: 'd1', kind: 'day', startAt: M.noonOf('2026-06-13'), endAt: null, severity: 0, day: '2026-06-13', notes: '', tags: [], createdAt: T, updatedAt: T },
  ],
  medicines: [{ id: 'm1', name: 'Sumatriptan', limitDays: 10, hidden: false, sort: 0 }],
  doses: [{ id: 'x1', entryId: 'a1', medicineId: 'm1', takenAt: T + 600_000, relief: 'good' }],
  tags: [{ id: 's1', type: 'symptom', label: 'Nausea', hidden: false, sort: 0 }],
  settings: { onboarded: true, dailyMode: false, haptics: true, reportNotes: '', reportMonths: 3 },
});
type File = ReturnType<typeof goodFile> & Record<string, unknown>;
const edited = (edit: (o: File) => void) => { const o = goodFile() as File; edit(o); return JSON.stringify(o); };
const read = (edit: (o: File) => void = () => {}) => readBackup(edited(edit), NOW);
const damaged = (edit: (o: File) => void) => expect(() => read(edit)).toThrow(/^That backup file is damaged: \d+ parts? of it .* can't be read, so nothing was changed\.$/);
const row = (o: File, k: 'entries' | 'medicines' | 'doses' | 'tags', i = 0) => (o[k] as any[])[i];

describe('restoring a backup', () => {
  test('a complete file restores as it is, every detail kept, nothing counted as filled in', () => {
    const { data, filled } = read();
    expect(filled).toBe(0);
    expect(data.entries[0]).toMatchObject({ createdAt: T - 5, updatedAt: T - 3, endAt: T + H });
  });

  test('an older file with every optional detail left out gets the usual values, each one counted', () => {
    const { filled, data } = read(o => {
      for (const k of ['endAt', 'day', 'notes', 'createdAt', 'updatedAt']) delete row(o, 'entries')[k];
      delete row(o, 'entries', 1).day; row(o, 'entries', 1).kind = 'attack'; row(o, 'entries', 1).severity = 1;
      for (const k of ['limitDays', 'hidden', 'sort']) delete row(o, 'medicines')[k];
      for (const k of ['entryId', 'relief']) delete row(o, 'doses')[k];
      for (const k of ['hidden', 'sort']) delete row(o, 'tags')[k];
      o.settings = { onboarded: true } as never;
    });
    expect(filled).toBe(5 + 1 + 3 + 2 + 2 + 4);
    expect(data.entries[0]).toMatchObject({ endAt: null, day: null, notes: '', createdAt: T, updatedAt: T });
  });

  test('a file that is not JSON is not a backup', () => {
    expect(() => readBackup('not json', NOW)).toThrow("That file isn't a Dimroom backup.");
  });

  test.each<[string, (o: File) => void]>([
    ['a later format version', o => { o.version = 2; }],
    ['settings that are not a list of settings', o => { o.settings = null as never; }],
    ['settings that are text', o => { o.settings = 'x' as never; }],
    ['a list that is missing', o => { delete (o as Record<string, unknown>).medicines; }],
    ['an empty row', o => { (o.entries as unknown[]).push(null); }],
    ['a row that is text', o => { (o.tags as unknown[]).push('Nausea'); }],
    ['a row with no id', o => { delete row(o, 'medicines').id; }],
    ['a medicine whose name is not text', o => { row(o, 'medicines').name = 5; }], // a blank one is filled in (Codex read of 1.0.1, 1)
    ['a limit of 0 days', o => { row(o, 'medicines').limitDays = 0; }],
    ['a limit of 32 days', o => { row(o, 'medicines').limitDays = 32; }],
    ['a limit of 2.5 days', o => { row(o, 'medicines').limitDays = 2.5; }],
    ['a tag of an unknown kind', o => { row(o, 'tags').type = 'mood'; }],
    ['a tag whose name is a number', o => { row(o, 'tags').label = 5; }],
    ['a tag hidden "yes"', o => { row(o, 'tags').hidden = 'yes'; }],
    ['an entry of an unknown kind', o => { row(o, 'entries').kind = 'note'; }],
    ['a rating on 30 February', o => { row(o, 'entries', 1).day = '2026-02-30'; }],
    ['a rating whose date is a number', o => { row(o, 'entries', 1).day = 20260613; }],
    ['a rating whose date is short', o => { row(o, 'entries', 1).day = '2026-6-13'; }],
    ['a start that is text', o => { row(o, 'entries').startAt = String(T); }],
    ['a start before the year 1000', o => { row(o, 'entries').startAt = Date.UTC(999, 0); }], // 1970 is a real date 1.0 allowed (1.0.1 read, 2)
    ['a start far in the future', o => { row(o, 'entries').startAt = 1e30; }],
    ['an end before the start', o => { row(o, 'entries').endAt = T - 1; }],
    ['an end that is text', o => { row(o, 'entries').endAt = 'later'; }],
    ['an attack of severity none', o => { row(o, 'entries').severity = 0; }],
    ['notes that are a number', o => { row(o, 'entries').notes = 5; }],
    ['tags that are not a list', o => { row(o, 'entries').tags = 's1'; }],
    ['a tag id that is a number', o => { row(o, 'entries').tags = [5]; }],
    ['a dose of a medicine not in the file', o => { row(o, 'doses').medicineId = 'm9'; }],
    ['a dose with no time', o => { delete row(o, 'doses').takenAt; }],
    ['a dose on an entry not in the file', o => { row(o, 'doses').entryId = 'a9'; }],
    ['a dose whose entry id is a number', o => { row(o, 'doses').entryId = 5; }],
    ['a relief word Dimroom never writes', o => { row(o, 'doses').relief = 'great'; }],
  ])('a damaged file is refused: %s', (_, edit) => damaged(edit));

  test('an attack whose end is its start (zero length) is allowed', () => {
    expect(read(o => { row(o, 'entries').endAt = T; }).data.entries[0].endAt).toBe(T);
  });

  test('anything dated after tomorrow is refused, with the exact count (rule 43cn: tomorrow is allowed for time zones)', () => {
    const endOfToday = M.startOfDay(NOW) + 2 * M.DAY; // the end of tomorrow, the limit since rule 43cn
    const future = (n: number) => `That backup has ${n} ${n === 1 ? 'entry' : 'entries'} dated after tomorrow (2026-06-16; a daily rating may be dated up to 2026-06-17)`;
    expect(() => read(o => { row(o, 'entries').startAt = endOfToday; row(o, 'entries').endAt = endOfToday + H; row(o, 'doses').takenAt = endOfToday; })).toThrow(future(2));
    // started tomorrow, ends the day after
    expect(() => read(o => { row(o, 'entries').startAt = endOfToday - H; row(o, 'entries').endAt = endOfToday + H; })).toThrow(future(1));
    expect(() => read(o => { row(o, 'entries', 1).day = '2026-06-17'; row(o, 'entries', 1).startAt = M.noonOf('2026-06-17'); })).toThrow(future(1));
    expect(() => read(o => { row(o, 'entries').startAt = endOfToday - H; row(o, 'entries').endAt = endOfToday - 1; })).not.toThrow();
  });
});

// ---------------- mutation run 2026-11-16: survivors a user could be hurt by ----------------
describe('restoring a backup (mutation run 2026-11-16)', () => {
  test.each<[string, (o: File) => void]>([
    ['the one tag in the file has no id', o => { delete row(o, 'tags').id; }],
    ['an entry of an unknown kind that carries a real date', o => { row(o, 'entries', 1).kind = 'note'; row(o, 'entries', 1).severity = 1; }],
    ['a dose dated in the year 10^30 (damage, not a clock to check)', o => { row(o, 'doses').takenAt = 1e30; }],
  ])('a damaged file is refused: %s', (_, edit) => damaged(edit));

  test('a file with no settings at all restores, with the usual settings', () => {
    const { data } = read(o => { delete (o as Record<string, unknown>).settings; });
    expect(data.settings).toEqual({ ...M.DEFAULT_SETTINGS, onboarded: true });
  });

  test('limits of 1 and of 31 days, the ends of what the limit field takes, restore', () => {
    expect(read(o => { row(o, 'medicines').limitDays = 1; }).data.medicines[0].limitDays).toBe(1);
    expect(read(o => { row(o, 'medicines').limitDays = 31; }).data.medicines[0].limitDays).toBe(31);
  });
});

describe('doctor report (mutation run 2026-11-16)', () => {
  test('a headache dated after "now" (the phone clock since put back) is not in the report', () => {
    const d = diary({ entries: [attack('in', at(5, 14, 9), at(5, 14, 10), 2), attack('later', at(5, 15, 20), at(5, 15, 21), 2)] });
    expect(reportData(d, 3, NOW).attacks.map(a => a.id)).toEqual(['in']);
  });

  test('at most the six most noted symptoms are listed, so page one stays one page', () => {
    const seven: Tag[] = Array.from({ length: 7 }, (_, i) => ({ id: `q${i}`, type: 'symptom', label: `Symptom ${i}`, hidden: false, sort: i }));
    const d = diary({ entries: [attack('a', at(5, 14, 9), at(5, 14, 10), 2, seven.map(t => t.id))], tags: seven });
    expect(reportData(d, 3, NOW).symptoms).toHaveLength(6);
  });

  test('one rated day says "1 rated day", its symptoms are listed with commas, and no triggers says "none"', () => {
    const d = diary({ entries: [rating('r', '2026-06-01', 2, ['sN', 'sA'])], tags });
    expect(reportHtml(d, reportData(d, 3, NOW), '')).toContain(
      '<p><b>On daily ratings</b> (1 rated day): symptoms <bdi>Nausea</bdi> 1 of 1, <bdi>Aura</bdi> 1 of 1; possible triggers none.</p>');
  });

  test('a medicine taken with no limit of its own shows a dash in the limit column', () => {
    const d = diary({ medicines, doses: [dose('x', 'm2', at(5, 14, 9), null, 'good')] });
    expect(reportHtml(d, reportData(d, 3, NOW), '')).toContain("<td>-</td><td>1 helped, 0 a bit, 0 didn't</td>");
  });
});
