// The diary's data and the rules that turn entries into days. Pure functions only, so they can be tested on Windows.

export type Entry = {
  id: string;
  kind: 'attack' | 'day';
  startAt: number; // ms; for a daily rating, noon of that day
  endAt: number | null; // null while an attack is still going
  severity: number; // attacks 1-3, daily ratings 0-3
  day: string | null; // 'YYYY-MM-DD' for daily ratings
  notes: string;
  tags: string[]; // tag ids (symptoms and possible triggers)
  createdAt: number;
  updatedAt: number;
};

export type Medicine = { id: string; name: string; limitDays: number | null; hidden: boolean; sort: number };
export type Relief = 'good' | 'partial' | 'none' | null;
export type Dose = { id: string; entryId: string | null; medicineId: string; takenAt: number; relief: Relief };
export type Tag = { id: string; type: 'symptom' | 'trigger'; label: string; hidden: boolean; sort: number };
/** A link's list name, checked: only these two lists exist (a junk link opens "not found", never a half-working list). */
export const isTagType = (v: unknown): v is Tag['type'] => v === 'symptom' || v === 'trigger';
export type Settings = { onboarded: boolean; dailyMode: boolean; haptics: boolean; reportNotes: string; reportMonths: number; rateAsked?: number[] };
export type Data = { entries: Entry[]; medicines: Medicine[]; doses: Dose[]; tags: Tag[]; settings: Settings };

export const DEFAULT_SETTINGS: Settings = { onboarded: false, dailyMode: false, haptics: true, reportNotes: '', reportMonths: 3 };
export const SEED_SYMPTOMS = ['Light sensitivity', 'Sound sensitivity', 'Nausea', 'Aura', 'Vomiting', 'Neck pain', 'Dizziness'];
export const SEED_TRIGGERS = ['Poor sleep', 'Period', 'Missed meal', 'Stress', 'Alcohol', 'Weather', 'Screen time', 'Dehydration'];
export const RELIEF_NAME: Record<string, string> = { good: 'Helped', partial: 'Helped a bit', none: "Didn't help" };

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

/** Local calendar date of a moment, as 'YYYY-MM-DD'. */
export function dateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Noon on a 'YYYY-MM-DD' date, local time. */
export function noonOf(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}

/** Local midnight at the start of the day containing ms. */
export function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Every local date an entry touches. An attack from 22:00 to 03:00 touches two days. */
export function daysTouched(e: Entry, now: number): string[] {
  if (e.kind === 'day') return e.day ? [e.day] : [];
  const end = Math.max(e.endAt ?? now, e.startAt);
  const keys: string[] = [];
  const d = new Date(startOfDay(e.startAt));
  // An attack that ends exactly at midnight (22:00 to 00:00) does not touch the next day; the first day always counts.
  while (d.getTime() < end || keys.length === 0) {
    keys.push(dateKey(d.getTime()));
    d.setDate(d.getDate() + 1); // calendar step, safe across clock changes
  }
  return keys;
}

/** Worst severity per date. A daily rating of None (0) records the day but does not make it a headache day. */
export function daySeverities(entries: Entry[], now: number): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of entries) for (const k of daysTouched(e, now)) m.set(k, Math.max(m.get(k) ?? 0, e.severity));
  return m;
}

const monthPrefix = (year: number, month: number) => `${year}-${String(month + 1).padStart(2, '0')}-`;

export type MonthSummary = { headacheDays: number; severeDays: number; medicineDays: number };

/** Headache days, severe days and days with any medicine in a month (month is 0-11). */
export function monthSummary(entries: Entry[], year: number, month: number, now: number, doses: Dose[] = []): MonthSummary {
  const prefix = monthPrefix(year, month);
  let headacheDays = 0, severeDays = 0;
  for (const [k, sev] of daySeverities(entries, now)) {
    if (!k.startsWith(prefix) || sev === 0) continue;
    headacheDays++;
    if (sev === 3) severeDays++;
  }
  const medicineDays = new Set(doses.map(d => dateKey(d.takenAt)).filter(k => k.startsWith(prefix))).size;
  return { headacheDays, severeDays, medicineDays };
}

/** Distinct days in a month with at least one dose of this medicine (spec check 6). */
export function medicineDays(doses: Dose[], medicineId: string, year: number, month: number): number {
  const prefix = monthPrefix(year, month);
  return new Set(doses.filter(d => d.medicineId === medicineId).map(d => dateKey(d.takenAt)).filter(k => k.startsWith(prefix))).size;
}

/** The attack still running, if any (the most recent one without an end). */
export function ongoing(entries: Entry[]): Entry | undefined {
  return entries.filter(e => e.kind === 'attack' && e.endAt === null).sort((a, b) => b.startAt - a.startAt)[0];
}

/** The daily rating for a date, if one was given. */
export function dailyRating(entries: Entry[], key: string): Entry | undefined {
  return entries.find(e => e.kind === 'day' && e.day === key);
}

/** Entries that touch a date, newest first. */
export function entriesOn(entries: Entry[], key: string, now: number): Entry[] {
  return entries.filter(e => daysTouched(e, now).includes(key)).sort((a, b) => b.startAt - a.startAt);
}

/** The date an entry belongs to: a daily rating's own date (stable if the phone's time zone changes), else its start. */
export function entryDayMs(e: Entry): number {
  return e.kind === 'day' && e.day ? noonOf(e.day) : e.startAt;
}

/** "3 h 10 min", "45 min", "2 days 4 h". */
export function duration(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  if (mins < 1) return 'under a minute';
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60), m = mins % 60;
  if (h < 48) return m && h < 10 ? `${h} h ${m} min` : `${h} h`;
  const d = Math.floor(h / 24), rh = h % 24;
  return rh ? `${d} days ${rh} h` : `${d} days`;
}

/** Monday-first grid of a month: weeks of 7 cells, null outside the month. */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(dateKey(new Date(year, month, d).getTime()));
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Start and end for a headache added afterwards on a date: 12:00 to 14:00, or on today the two hours before now
 *  (from midnight at the earliest), so it is never in the future and never zero minutes long when there is time for it. */
export function pastAttackTimes(key: string, now: number): [number, number] {
  if (key !== dateKey(now)) return [noonOf(key), noonOf(key) + 2 * HOUR];
  const start = Math.max(startOfDay(now), Math.min(noonOf(key), now - 2 * HOUR));
  return [start, Math.min(start + 2 * HOUR, now)];
}

// Where 0 sits in each digit set a phone's number pad may type: Western, Arabic-Indic, Persian, Devanagari, Bengali,
// full-width. iOS shows the digits of the phone's region, so "10" can arrive as Arabic-Indic digits (B7).
const ZEROS = [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xff10];
/** A typed monthly limit: 1-31 days, or null for no limit. Digits of any of the sets above count; nothing else does. */
export function parseLimit(typed: string): number | null {
  let digits = '';
  for (const ch of typed) {
    const c = ch.codePointAt(0)!;
    const zero = ZEROS.find(z => c >= z && c <= z + 9);
    if (zero !== undefined) digits += String(c - zero);
  }
  const v = parseInt(digits, 10);
  return v > 0 && v <= 31 ? v : null;
}

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
