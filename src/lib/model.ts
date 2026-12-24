// The diary's data and the rules that turn entries into days. Pure functions only, so they can be tested on Windows.

export type Entry = {
  id: string;
  kind: 'attack' | 'day';
  startAt: number; // ms; for a daily rating, noon of that day
  endAt: number | null; // null while an attack is still going
  severity: number; // attacks 1-3, daily ratings 0-3
  /** 'YYYY-MM-DD' for daily ratings. On a headache it is empty, except while its times are Dimroom's guess: then the day the
   *  person chose, which is all they said (timeIsGuess). Every version since 1.0 keeps this field, in the diary and in a
   *  backup, and left it empty on headaches, so nothing in an older diary is marked and no older file had to change. */
  day: string | null;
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
/** A second tap this soon after the first is the same shaky tap, not a new one. */
export const SHAKY_MS = 500;
export const DAY = 24 * HOUR;

// 42s: the backup loader keeps only times after 1 January 1990 (UTC), so nothing earlier may be saved, or every later
// restore of the diary is refused. The second of January is the first local day that is after it in every time zone.
export const FIRST_DAY = '1990-01-02';
export const EARLIEST = new Date(1990, 0, 2).getTime();
/** A time moved up to the earliest one the app keeps. */
export const notBeforeEarliest = (ms: number) => Math.max(EARLIEST, ms);
/** The earliest time a picker offers: never before EARLIEST (42s), unless the time it shows, or the start it follows,
 *  is older (an attack 1.0 let someone date before 1990; Codex read of 1.0.1, finding 2): then that, so the store and
 *  the picker agree and the old time can still be shown and kept. */
export function lowestTime(value: number, min?: number): number {
  const floor = Math.min(EARLIEST, value, min ?? Infinity);
  return Math.max(min ?? floor, floor);
}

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

/** Local midnight at the end of the day containing ms: the next calendar day, never "+ 24 hours", which is an hour off
 *  on the days the clocks change (QA H2). */
export function startOfNextDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

/** A headache added afterwards, whose times are still Dimroom's guess: the person chose its day and has not set a time, or
 *  said the guess is right, on its own page. Its day counts like any other; its times are shown and used nowhere as known. */
export const timeIsGuess = (e: Entry | undefined) => e?.kind === 'attack' && !!e.day && e.endAt !== null;
/** A medicine added to such a headache is put on the guessed start, so its time is a guess too until someone sets it. */
export const doseTimeIsGuess = (x: Dose, e: Entry | undefined) => timeIsGuess(e) && x.takenAt === e?.startAt;

/** Every local date an entry touches. An attack from 22:00 to 03:00 touches two days. */
export function daysTouched(e: Entry, now: number): string[] {
  if (e.kind === 'day') return e.day ? [e.day] : [];
  // Codex re-read of 1.0.1: a time that is not a number (a damaged row) touches no day, and an end that is not one counts
  // as the start, so the loop below always ends instead of freezing the calendar or the report.
  if (!Number.isFinite(e.startAt)) return [];
  const stop = e.endAt ?? now;
  const end = Number.isFinite(stop) ? Math.max(stop, e.startAt) : e.startAt;
  const keys: string[] = [];
  const s = new Date(e.startAt);
  // An attack that ends exactly when a day begins (22:00 to 00:00) does not touch that day; the first day always counts.
  // Codex read of 1.0.1, finding 9: the step is by calendar date at noon, which every date has. Stepping from midnight
  // carried a clock change at midnight (Havana, 8 March 2026: 00:00 becomes 01:00) into every later day and dropped one.
  for (let i = 0; ; i++) {
    const noon = new Date(s.getFullYear(), s.getMonth(), s.getDate() + i, 12).getTime();
    if (i > 0 && startOfDay(noon) >= end) break;
    keys.push(dateKey(noon));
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

// iOS's number pad types the digits of the phone's region, so "10" can arrive as Arabic-Indic, Thai or other digits (B7).
// Every Unicode decimal digit counts: each script's digits are a run of ten in a row, so a digit's value is its place in
// its run. Should the phone's JavaScript lack Unicode classes, this table of every set's 0 (Unicode 16; longer runs
// listed every ten) does the same job.
const ZEROS = [
  0x30, 0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xde6, 0xe50, 0xed0, 0xf20,
  0x1040, 0x1090, 0x17e0, 0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50, 0x1bb0, 0x1c40, 0x1c50, 0xa620, 0xa8d0, 0xa900,
  0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10, 0x104a0, 0x10d30, 0x10d40, 0x11066, 0x110f0, 0x11136, 0x111d0, 0x112f0, 0x11450,
  0x114d0, 0x11650, 0x116c0, 0x116d0, 0x116da, 0x11730, 0x118e0, 0x11950, 0x11bf0, 0x11c50, 0x11d50, 0x11da0, 0x11de0,
  0x11f50, 0x16130, 0x16a60, 0x16ac0, 0x16b50, 0x16d70, 0x1ccf0, 0x1d7ce, 0x1d7d8, 0x1d7e2, 0x1d7ec, 0x1d7f6, 0x1e140,
  0x1e2f0, 0x1e4f0, 0x1e5f1, 0x1e950, 0x1fbf0,
];
let isDigit: (ch: string) => boolean;
// The word after the number ("10 days"): letters and their accents only, in any script.
let word: RegExp;
try {
  const nd = new RegExp('^\\p{Nd}$', 'u');
  isDigit = ch => nd.test(ch);
  word = new RegExp('^[\\p{L}\\p{M}]+$', 'u');
} catch {
  isDigit = ch => ZEROS.some(z => ch.codePointAt(0)! - z >= 0 && ch.codePointAt(0)! - z <= 9);
  // Without Unicode classes: the letters and accents of Latin, Greek, Cyrillic, Hebrew, Arabic, the Indian and
  // South-East Asian scripts, kana, Chinese and Korean. Symbols, emoji and full-width punctuation do not count.
  word = /^[A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f\u0300-\u036f\u0370-\u03ff\u0400-\u04ff\u05b0-\u05ea\u0610-\u061a\u0620-\u065f\u066e-\u06d3\u06d5-\u06ff\u0900-\u0963\u0971-\u0de5\u0e01-\u0e4e\u0e81-\u0ecf\u1000-\u103f\u1780-\u17d3\u3041-\u309f\u30a1-\u30fa\u4e00-\u9fff\uac00-\ud7a3]+$/;
}
function digitValue(ch: string): number {
  let c = ch.codePointAt(0)!, n = 0;
  while (n < 60 && isDigit(String.fromCodePoint(c - 1))) { c--; n++; }
  return n % 10;
}

/** A typed monthly limit: 1-31 days, or null for no limit. A whole number in any script's digits, optionally followed
 *  by a word ("10 days"); anything else ("1.5", "-10", "1e1", mixed-up text) is no limit rather than a guess. */
export function parseLimit(typed: string): number | null {
  let plain = '';
  for (const ch of typed) plain += isDigit(ch) ? String(digitValue(ch)) : ch;
  const m = /^\s*(\d+)(?:\s+(\S+))?\s*$/.exec(plain);
  const v = m && (m[2] === undefined || word.test(m[2])) ? parseInt(m[1], 10) : NaN;
  return v > 0 && v <= 31 ? v : null;
}

/** What the limit box saves (rule 43p): null (no limit) only when it is empty, the days when `parseLimit` reads them, and
 *  undefined when it can't: then nothing is saved and the box says why. The box and the save both use this one reader. */
export function readLimit(typed: string): number | null | undefined {
  return typed.trim() === '' ? null : parseLimit(typed) ?? undefined;
}

/** The one name key (rule 43ct): a medicine, symptom or trigger typed in any case, with spaces round it, is the same one. */
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Labels for a list of choices (rule 43cx): a name that repeats one before it (two "Ibuprofen" from a restored file)
 *  gets its number, "Ibuprofen (2)", so the two can be told apart. Use as `items.map(menuLabels(items, x => x.name))`. */
export function menuLabels<T>(items: readonly T[], name: (x: T) => string) {
  const labels = new Map<T, string>();
  items.forEach((x, i) => {
    const n = items.slice(0, i).filter(y => sameName(name(y), name(x))).length;
    labels.set(x, n ? `${name(x)} (${n + 1})` : name(x));
  });
  return (x: T) => labels.get(x) ?? name(x);
}

/** A new item's place in a list (rule 43dg): after the last one, not at the count, so a gap never puts it in the middle. */
export const nextSort = (list: readonly { sort: number }[]) => list.reduce((m, x) => Math.max(m, x.sort + 1), 0);

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
