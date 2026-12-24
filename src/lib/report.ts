// The doctor report: numbers for a period, and the two-page HTML that becomes the PDF. Pure, so it can be tested.
import { type Data, dateKey, daySeverities, doseTimeIsGuess, duration, type Entry, HOUR, RELIEF_NAME, timeIsGuess } from './model';

/** Days a month are worked out only for a diary that covers at least this many days of the period: one headache in a
 *  two-day diary is one headache day, not "15.2 headache days a month". Below it the report shows plain counts. */
export const RATE_MIN_DAYS = 28;

export type ReportData = {
  from: number; to: number; days: number; rateFrom: number; rateDays: number;
  headacheDaysPerMonth: number; severeDaysPerMonth: number; medicineDaysPerMonth: number;
  /** The same three as counted, and whether to show these instead (RATE_MIN_DAYS). */
  headacheDays: number; severeDays: number; medicineDays: number; countsOnly: boolean;
  /** `timeNotKnown`: attacks whose times are only Dimroom's guess. Their days count; no length here includes them. */
  attacks: Entry[]; medianHours: number | null; timeNotKnown: number;
  months: { label: string; key: string; days: number; headache: number; severe: number; medicine: number; longestH: number; timeNotKnown: number }[];
  medicines: { name: string; doses: number; days: number; perMonth: number; good: number; partial: number; none: number; limit: number | null }[];
  /** Counted on headache entries ("n of N attacks"). */
  symptoms: [string, number][]; triggers: [string, number][];
  /** Counted on daily ratings in the period ("n of N rated days"), kept apart so neither count is mixed with the other. */
  ratedDays: number; daySymptoms: [string, number][]; dayTriggers: [string, number][];
  calendar: { label: string; cells: { key: string; sev: number; med: boolean; inside: boolean }[] }[];
  severity: Map<string, number>;
};

const monthName = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', month: 'long', year: 'numeric' });
const shortMonth = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', month: 'short' });

/** Report numbers for the last `months` months up to `now` (3 months on 3 Oct = 4 Jul to 3 Oct). */
export function reportData(d: Data, months: number, now: number): ReportData {
  const end = new Date(now);
  // The same date `months` back, held inside that month (31 May less 3 months is 28 Feb, not 3 Mar), then the day after.
  const back = new Date(end.getFullYear(), end.getMonth() - months, 1);
  const lastOfBack = new Date(back.getFullYear(), back.getMonth() + 1, 0).getDate();
  const fromDate = new Date(back.getFullYear(), back.getMonth(), Math.min(end.getDate(), lastOfBack) + 1);
  const from = fromDate.getTime(), to = now;
  const monthCount = (end.getFullYear() - fromDate.getFullYear()) * 12 + end.getMonth() - fromDate.getMonth() + 1;
  const days = Math.round((new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime() - from) / 86_400_000) + 1; // whole dates, so the time of day doesn't change it
  // Rates are worked out over the days the diary covers: a diary started last week is not averaged over 3 months
  // (UX review 2026-11-28). The first entry or dose inside the period starts it; none yet, the whole period.
  // A daily rating counts from its stored date, not its time stamp: after a time-zone change the stamp can fall on the
  // day before (Codex read 2026-11-29).
  const midnight = (t: number) => { const x = new Date(t); return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
  const dayStart = (k: string) => { const [y, m, dd] = k.split('-').map(Number); return new Date(y, m - 1, dd).getTime(); };
  const firstDay = Math.min(
    ...d.entries.map(e => (e.kind === 'day' && e.day ? dayStart(e.day) : midnight(e.startAt))),
    ...d.doses.map(x => midnight(x.takenAt)),
  );
  const rateFrom = Number.isFinite(firstDay) ? Math.max(from, Math.min(firstDay, to)) : from;
  const rateDays = Math.round((new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime() - rateFrom) / 86_400_000) + 1;
  const perMonth = (n: number) => +(n / (rateDays / 30.44)).toFixed(1);
  const inKey = (k: string) => k >= dateKey(from) && k <= dateKey(to);
  // A day before the diary began is not a day without a headache. Months wholly before it are left out of the table and the
  // calendar, and the month it began in says how many days it covers (2026-12-24: "October, 0 headache days" for a diary begun in December).
  const kept = (k: string) => inKey(k) && k >= dateKey(rateFrom);
  const sev = daySeverities(d.entries, now);
  const doses = d.doses.filter(x => x.takenAt >= from && x.takenAt <= to);
  const medDays = new Set(doses.map(x => dateKey(x.takenAt)));
  const hd = [...sev].filter(([k, s]) => inKey(k) && s > 0);
  const attacks = d.entries.filter(e => e.kind === 'attack' && e.startAt >= from && e.startAt <= to).sort((a, b) => a.startAt - b.startAt);
  const lens = attacks.filter(a => a.endAt !== null && !timeIsGuess(a)).map(a => Math.max(0, a.endAt! - a.startAt) / 3_600_000).sort((a, b) => a - b);

  const monthsOut: ReportData['months'] = [];
  const calendar: ReportData['calendar'] = [];
  for (let i = 0; i < monthCount; i++) {
    const y = fromDate.getFullYear(), m = fromDate.getMonth() + i;
    const first = new Date(y, m, 1);
    const prefix = dateKey(first.getTime()).slice(0, 8);
    const inMonth = hd.filter(([k]) => k.startsWith(prefix));
    const monthAttacks = attacks.filter(a => dateKey(a.startAt).startsWith(prefix));
    const covered = Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, k) => dateKey(new Date(y, m, k + 1).getTime())).filter(kept).length;
    if (!covered) continue;
    const full = new Date(y, m + 1, 0).getDate();
    monthsOut.push({
      label: monthName.format(first) + (covered < full ? ` (${covered} ${covered === 1 ? 'day' : 'days'})` : ''), key: prefix,
      days: covered,
      headache: inMonth.length, severe: inMonth.filter(([, s]) => s === 3).length,
      medicine: [...medDays].filter(k => k.startsWith(prefix)).length,
      // In hours, not rounded (QA H4): a 20-minute attack is not "0 h". The page prints it with duration().
      longestH: Math.max(0, ...monthAttacks.filter(a => !timeIsGuess(a)).map(a => ((a.endAt ?? now) - a.startAt) / 3_600_000)),
      timeNotKnown: monthAttacks.filter(timeIsGuess).length,
    });
    const cells = [];
    for (let day = 1; day <= new Date(y, m + 1, 0).getDate(); day++) {
      const key = dateKey(new Date(y, m, day).getTime());
      cells.push({ key, sev: sev.get(key) ?? 0, med: medDays.has(key), inside: kept(key) });
    }
    calendar.push({ label: shortMonth.format(first), cells });
  }

  const medicines = d.medicines.map(med => {
    const mine = doses.filter(x => x.medicineId === med.id);
    const mdays = new Set(mine.map(x => dateKey(x.takenAt))).size;
    return {
      name: med.name, doses: mine.length, days: mdays, perMonth: perMonth(mdays), limit: med.limitDays,
      good: mine.filter(x => x.relief === 'good').length, partial: mine.filter(x => x.relief === 'partial').length,
      none: mine.filter(x => x.relief === 'none').length,
    };
  }).filter(m => m.doses > 0);

  const rated = d.entries.filter(e => e.kind === 'day' && e.day !== null && inKey(e.day));
  const count = (type: 'symptom' | 'trigger', from: Entry[] = attacks) => {
    const c = new Map<string, number>();
    for (const a of from) for (const id of a.tags) {
      const t = d.tags.find(x => x.id === id);
      if (t?.type === type) c.set(t.label, (c.get(t.label) ?? 0) + 1);
    }
    return [...c].sort((a, b) => b[1] - a[1]).slice(0, 6);
  };

  const severeDays = hd.filter(([, s]) => s === 3).length;
  return {
    from, to, days, rateFrom, rateDays,
    headacheDaysPerMonth: perMonth(hd.length), severeDaysPerMonth: perMonth(severeDays), medicineDaysPerMonth: perMonth(medDays.size),
    headacheDays: hd.length, severeDays, medicineDays: medDays.size, countsOnly: rateDays < RATE_MIN_DAYS,
    attacks, timeNotKnown: attacks.filter(timeIsGuess).length,
    medianHours: lens.length ? (lens[Math.floor((lens.length - 1) / 2)] + lens[Math.floor(lens.length / 2)]) / 2 : null,
    months: monthsOut, medicines, symptoms: count('symptom'), triggers: count('trigger'),
    ratedDays: rated.length, daySymptoms: count('symptom', rated), dayTriggers: count('trigger', rated), calendar, severity: sev,
  };
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const SHADE = ['#ffffff', '#d9dde6', '#8e9ab3', '#2f3d5c'];
const SEV_WORD = ['None', 'Mild', 'Moderate', 'Severe'];
const dayFmt = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', weekday: 'short', day: '2-digit', month: 'short' });
export const dateFmt = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', day: '2-digit', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', hour: 'numeric', minute: '2-digit' });

const plural = (n: number, one: string, more = `${one}s`) => (n === 1 ? one : more);

/** Two A4 pages of plain, printable HTML (light, even though the app is dark: doctors print it). */
export function reportHtml(d: Data, r: ReportData, notes: string): string {
  const period = `${dateFmt.format(r.from)} to ${dateFmt.format(r.to)} (${r.days} days)` +
    (r.countsOnly ? `. Diary started ${dateFmt.format(r.rateFrom)} and covers ${r.rateDays} ${plural(r.rateDays, 'day')}: the figures are plain counts, not days a month`
      : r.rateDays < r.days ? `. Diary started ${dateFmt.format(r.rateFrom)}: monthly figures cover those ${r.rateDays} days` : '');
  const attacks = (r.countsOnly ? plural(r.attacks.length, 'attack') : 'attacks') + (r.medianHours !== null ? `, median ${duration(r.medianHours * HOUR)}` : '')
    + (r.timeNotKnown ? ` (time not known for ${r.timeNotKnown})` : '');
  const stats = r.countsOnly ? [
    [r.headacheDays, plural(r.headacheDays, 'headache day')], [r.severeDays, plural(r.severeDays, 'severe day')], [r.attacks.length, attacks],
    [r.medicineDays, `${plural(r.medicineDays, 'day')} with medicine`],
  ] : [
    [r.headacheDaysPerMonth, 'headache days a month'], [r.severeDaysPerMonth, 'severe days a month'], [r.attacks.length, attacks],
    [r.medicineDaysPerMonth, 'days a month with medicine'],
  ];
  const cal = r.calendar.map(m => `<tr><th>${m.label}</th>${m.cells.map(c =>
    `<td style="background:${c.inside ? SHADE[c.sev] : '#f1f2f4'}">${c.med ? `<i style="background:${c.sev === 3 ? '#fff' : '#1d1f22'}"></i>` : ''}</td>`).join('')}</tr>`).join('');
  const dayNums = Array.from({ length: 31 }, (_, i) => `<td class="n">${[1, 8, 15, 22, 29].includes(i + 1) ? i + 1 : ''}</td>`).join('');
  const rows = (cells: (string | number)[][]) => cells.map(c => `<tr>${c.map(v => `<td>${esc(String(v))}</td>`).join('')}</tr>`).join('');
  const tagName = (id: string, type: string) => d.tags.find(t => t.id === id && t.type === type)?.label.toLowerCase();
  const MAX_LOG = 30; // one page; the spreadsheet export has everything
  const shown = r.attacks.slice(-MAX_LOG);
  const log = shown.map(a => {
    const meds = d.doses.filter(x => x.entryId === a.id).sort((x, y) => x.takenAt - y.takenAt)
      .map(x => `${doseTimeIsGuess(x, a) ? '' : `${timeFmt.format(x.takenAt)} `}<bdi>${esc(d.medicines.find(m => m.id === x.medicineId)?.name ?? 'Medicine')}</bdi>${x.relief ? ` (${RELIEF_NAME[x.relief].toLowerCase()})` : ''}`).join('<br>') || '-';
    const syms = a.tags.map(id => tagName(id, 'symptom')).filter(Boolean).map(s => `<bdi>${esc(s!)}</bdi>`).join(', ') || '-';
    const guess = timeIsGuess(a);
    return `<tr><td>${dayFmt.format(a.startAt)}</td><td>${guess ? 'not known' : timeFmt.format(a.startAt)}</td><td>${guess ? 'not known' : a.endAt ? duration(a.endAt - a.startAt) : 'ongoing'}</td><td>${SEV_WORD[a.severity]}</td><td>${syms}</td><td>${meds}</td></tr>`;
  }).join('');
  // Symptoms and triggers are counted on headache entries; daily ratings get their own line, so an empty attack count never
  // reads as "none recorded" when the daily ratings carry them.
  const onDays = r.daySymptoms.length + r.dayTriggers.length > 0;
  const list = (items: [string, number][]) => items.map(([k, n]) => `<tr><td>${esc(k)}</td><td class="r">${n} of ${r.attacks.length} attacks</td></tr>`).join('')
    || `<tr><td>${onDays ? 'None on headache entries' : 'None recorded'}</td></tr>`;
  const dayList = (items: [string, number][]) => items.map(([k, n]) => `<bdi>${esc(k)}</bdi> ${n} of ${r.ratedDays}`).join(', ') || 'none';
  const dayLine = onDays ? `<p><b>On daily ratings</b> (${r.ratedDays} rated ${r.ratedDays === 1 ? 'day' : 'days'}): symptoms ${dayList(r.daySymptoms)}; possible triggers ${dayList(r.dayTriggers)}.</p>` : '';
  const notKnown = r.timeNotKnown ? `
<p style="color:#62666d;font-size:7.5pt">The patient did not give the time of ${r.timeNotKnown} ${plural(r.timeNotKnown, 'attack')}. ${plural(r.timeNotKnown, 'Its day is', 'Their days are')} counted; no length here includes ${plural(r.timeNotKnown, 'it', 'them')}.</p>` : '';
  const head = `<div class="hd"><h1>Headache diary summary</h1><p>${period}</p></div>`;
  const foot = (p: number) => `<div class="ft"><span>Recorded by the patient in Dimroom. A diary, not a diagnosis.</span><span>Part ${p} of 2</span></div>`;

  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font: 9pt/1.35 -apple-system, Helvetica, Arial, sans-serif; color: #1d1f22; }
.page { width: 595pt; min-height: 842pt; padding: 40pt 42pt 50pt; position: relative; page-break-after: always; }
.page:last-child { page-break-after: auto; }
.hd { border-bottom: 1pt solid #1d1f22; padding-bottom: 8pt; margin-bottom: 14pt; }
h1 { font-size: 17pt; margin: 0 0 3pt; } .hd p { margin: 0; color: #62666d; }
h2 { font-size: 10.5pt; margin: 16pt 0 6pt; }
.stats { display: flex; gap: 8pt; } .stats div { flex: 1; } .stats b { display: block; font-size: 20pt; } .stats span { color: #62666d; font-size: 8pt; }
table { width: 100%; border-collapse: collapse; } th { text-align: left; font-size: 7.5pt; color: #62666d; font-weight: 600; padding: 3pt 4pt; border-bottom: .6pt solid #c9ccd1; }
td { padding: 3pt 4pt; vertical-align: top; } .r { text-align: right; color: #62666d; }
table.cal { border-collapse: separate; border-spacing: 2pt; width: auto; } .cal td { width: 13pt; height: 13pt; border: .5pt solid #c9ccd1; padding: 0; text-align: center; }
.cal td.n { border: 0; height: 9pt; font-size: 6.5pt; color: #62666d; } .cal th { border: 0; padding: 0 6pt 0 0; font-size: 8pt; }
.cal i { display: inline-block; width: 3.4pt; height: 3.4pt; border-radius: 2pt; }
.log td { border-bottom: .4pt solid #e3e5e8; font-size: 8pt; }
.two { display: flex; gap: 24pt; } .two > div { flex: 1; }
.notes { white-space: pre-wrap; border: .6pt solid #c9ccd1; padding: 8pt; min-height: 40pt; }
.ft { position: absolute; left: 42pt; right: 42pt; bottom: 20pt; display: flex; justify-content: space-between; color: #62666d; font-size: 7.5pt; }
</style></head><body>
<div class="page">${head}
<div class="stats">${stats.map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}</div>
<h2>Calendar</h2><table class="cal"><tr><th></th>${dayNums}</tr>${cal}</table>
<p style="color:#62666d;font-size:7.5pt">Shading: light mild, mid moderate, dark severe. Dot: medicine taken that day.</p>
<h2>By month</h2><table><tr><th>Month</th><th>Headache days</th><th>Severe days</th><th>Medicine days</th><th>Longest attack</th></tr>
${rows(r.months.map(m => [m.label, m.headache, m.severe, m.medicine, m.longestH ? duration(m.longestH * HOUR) : m.timeNotKnown ? 'not known' : '-']))}</table>${notKnown}
<h2>Medicine (as entered by the patient)</h2>${r.medicines.length ? `<table><tr><th>Medicine</th><th>Doses</th><th>Days used</th>${r.countsOnly ? '' : '<th>Days a month</th>'}<th>Patient's own monthly limit</th><th>Relief reported</th></tr>
${rows(r.medicines.map(m => [m.name, m.doses, m.days, ...(r.countsOnly ? [] : [m.perMonth]), m.limit ? `${m.limit} days` : '-', `${m.good} helped, ${m.partial} a bit, ${m.none} didn't`]))}</table>` : '<p>No medicine recorded.</p>'}
<div class="two"><div><h2>Possible triggers (patient's notes, from headache entries)</h2><table>${list(r.triggers)}</table></div><div><h2>Symptoms (from headache entries)</h2><table>${list(r.symptoms)}</table></div></div>
${dayLine}
${foot(1)}</div>
<div class="page">${head}
<h2>Attack log${r.attacks.length > MAX_LOG ? ` (latest ${MAX_LOG} of ${r.attacks.length})` : ''}</h2><table class="log"><tr><th>Date</th><th>Start</th><th>Length</th><th>Peak</th><th>Symptoms</th><th>Medicine taken</th></tr>${log || '<tr><td colspan="6">No attacks recorded in this period.</td></tr>'}</table>
<h2>Notes for the appointment</h2><div class="notes" dir="auto">${esc(notes) || '&nbsp;'}</div>
${foot(2)}</div>
</body></html>`;
}
