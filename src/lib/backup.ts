// The backup file: everything in the diary as one JSON file the user keeps (Files, email, wherever they like).
import { type Data, DEFAULT_SETTINGS, dateKey, noonOf, startOfNextDay } from './model';
import { AppError } from './error-words';

const FORMAT = 'dimroom-backup';
const OLDEST = Date.UTC(1000, 0); // the first year written with four digits, as every date in the diary is
export const UNNAMED = 'Unnamed medicine';

export function toBackup(d: Data): string {
  return JSON.stringify({ format: FORMAT, version: 1, savedAt: new Date().toISOString(), ...d }, null, 1);
}

/** Reads a backup file; throws a plain-English message if it isn't one. */
export function fromBackup(text: string, now = Date.now()): Data {
  return readBackup(text, now).data;
}

/** Reads a backup file and counts every detail it had to fill in with the app's usual value (rule 41g), so the restore
 *  can say so before anything is replaced. */
export function readBackup(text: string, now = Date.now()): { data: Data; filled: number } {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text); } catch { throw new AppError("That file isn't a Dimroom backup."); }
  if (!o || o.format !== FORMAT || !Array.isArray(o.entries)) throw new AppError("That file isn't a Dimroom backup.");
  // Check every row before anything is replaced, so a damaged file is refused in plain words.
  // Every backup Dimroom writes has all four lists, so a missing one means the file was cut short or edited.
  // Rule 43n: every damaged part is counted (a row, a missing list, a setting of the wrong kind) and the refusal says how many.
  let bad = 0;
  const damaged = () => { bad++; };
  const rows = (k: string, ok: (r: Record<string, unknown>) => boolean) => {
    const list = o[k];
    if (!Array.isArray(list)) { damaged(); return []; }
    const good = (list as Record<string, unknown>[]).filter(r => r && typeof r === 'object' && typeof r.id === 'string' && r.id !== '' && ok(r));
    bad += list.length - good.length + good.length - new Set(good.map(r => r.id)).size; // one id, one row
    return good;
  };
  const optText = (v: unknown) => v === undefined || typeof v === 'string';
  const optBool = (v: unknown) => v === undefined || typeof v === 'boolean';
  // A real calendar date (not 2026-02-30), the same check the calendar applies when a day is picked.
  const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && dateKey(noonOf(v)) === v;
  // A real date, not 1e30. Codex read of 1.0.1, finding 2: 1.0 let an attack be dated any year, so the floor is the year 1000
  // (the first with four digits), not the 1990 that new entries start from (42s).
  const time = (v: unknown) => typeof v === 'number' && v >= OLDEST && v < Date.UTC(2200, 0);
  // Rule 43cs: a number wider than its field is refused, never narrowed: a list place is a whole number the phone can store,
  // and a bookkeeping time is a real date (a missing one is filled in from the start time, below).
  const optSort = (v: unknown) => v === undefined || (Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) < 1e9);
  const optTime = (v: unknown) => v === undefined || (typeof v === 'number' && v >= OLDEST && v < Date.UTC(2200, 0)); // re-read: as early as the start it is filled from
  if (o.version !== 1 || (o.settings !== undefined && (typeof o.settings !== 'object' || o.settings === null))) damaged();
  // A setting of the wrong kind (a report period of "abc") would stop screens from opening, so it is damage too.
  const st = (o.settings ?? {}) as Record<string, unknown>;
  bad += [st.onboarded, st.dailyMode, st.haptics].filter(v => !optBool(v)).length + (optText(st.reportNotes) ? 0 : 1)
    + (st.reportMonths !== undefined && ![1, 3, 6].includes(st.reportMonths as number) ? 1 : 0);
  // Codex read of 1.0.1, finding 1: 1.0 let a medicine's name be cleared, so a blank name is filled in (below), never damage.
  const medicines = rows('medicines', r => typeof r.name === 'string' && optBool(r.hidden)
    && (r.limitDays === null || r.limitDays === undefined || (Number.isInteger(r.limitDays) && (r.limitDays as number) >= 1 && (r.limitDays as number) <= 31)) && optSort(r.sort));
  const tags = rows('tags', r => (r.type === 'symptom' || r.type === 'trigger') && typeof r.label === 'string' && r.label.trim() !== '' && optBool(r.hidden)
    && optSort(r.sort));
  // QA C2: every link in the file must lead somewhere. A symptom or trigger an entry names but the file doesn't list
  // would restore as a blank, so the file is refused, the same as a dose of a medicine it doesn't list.
  const tagIds = new Set(tags.map(t => t.id));
  const entries = rows('entries', r => (r.kind === 'attack' || (r.kind === 'day' && isDate(r.day))) && time(r.startAt)
    && (r.endAt === null || r.endAt === undefined || (time(r.endAt) && (r.endAt as number) >= (r.startAt as number))) && [0, 1, 2, 3].includes(r.severity as number)
    && (r.kind === 'day' || r.severity !== 0) && optText(r.notes) && optTime(r.createdAt) && optTime(r.updatedAt) && Array.isArray(r.tags) && r.tags.every(t => typeof t === 'string' && tagIds.has(t)));
  const medIds = new Set(medicines.map(m => m.id));
  const entryIds = new Set(entries.map(e => e.id));
  rows('doses', r => typeof r.medicineId === 'string' && medIds.has(r.medicineId) && time(r.takenAt)
    && (r.entryId === null || r.entryId === undefined || (typeof r.entryId === 'string' && entryIds.has(r.entryId)))
    && (r.relief === null || r.relief === undefined || ['good', 'partial', 'none'].includes(r.relief as string)));
  if (bad) throw new AppError(`That backup file is damaged: ${bad} ${bad === 1 ? 'part' : 'parts'} of it (entries, medicines, doses, symptoms, triggers or settings) can't be read, so nothing was changed.`);
  // The same date rules as entering by hand (rule 41k): nothing in the future. Rule 43cn: a backup saved in a time zone
  // ahead of this phone can hold tomorrow's date, so the limit is the end of tomorrow; anything later is refused.
  const tomorrow = startOfNextDay(now);
  const limit = startOfNextDay(tomorrow);
  // Codex read of 1.0.1, finding 7: local dates on Earth run up to two apart (Kiritimati is a date ahead of Pago Pago
  // for an hour each night, beyond the usual one), so a rating may be dated the day after tomorrow; times are absolute.
  const lastDay = dateKey(startOfNextDay(tomorrow));
  const late = (v: unknown) => typeof v === 'number' && v >= limit;
  const future = entries.filter(e => late(e.startAt) || late(e.endAt) || (e.kind === 'day' && (e.day as string) > lastDay)).length
    + (o.doses as Record<string, unknown>[]).filter(x => late(x.takenAt)).length;
  if (future) throw new AppError(`That backup has ${future} ${future === 1 ? 'entry' : 'entries'} dated after tomorrow (${dateKey(tomorrow)}; a daily rating may be dated up to ${lastDay}), which Dimroom doesn't allow, so it wasn't restored. Check the date on this phone. Nothing was changed.`);
  // Optional fields an older or hand-edited file left out get the values the app itself would write, and each one is counted.
  let filled = 0;
  const missing = (r: Record<string, unknown>, keys: string[]) => { filled += keys.filter(k => r[k] === undefined).length; };
  // On a headache a day means its times are a guess (timeIsGuess in model.ts), so only a real date is taken for one.
  const noDay = (e: { kind?: unknown; day?: unknown }) => e.kind === 'attack' && !isDate(e.day);
  (o.entries as Record<string, unknown>[]).forEach(e => { missing(e, ['endAt', 'day', 'notes', 'createdAt', 'updatedAt']); if (e.day != null && noDay(e)) filled++; });
  (o.medicines as Record<string, unknown>[]).forEach(m => { missing(m, ['limitDays', 'hidden', 'sort']); if ((m.name as string).trim() === '') filled++; });
  (o.doses as Record<string, unknown>[]).forEach(x => missing(x, ['entryId', 'relief']));
  (o.tags as Record<string, unknown>[]).forEach(t => missing(t, ['hidden', 'sort']));
  missing(st, Object.keys(DEFAULT_SETTINGS).filter(k => k !== 'onboarded'));
  const data: Data = {
    entries: (o.entries as Data['entries']).map(e => ({ ...e, endAt: e.endAt ?? null, day: noDay(e) ? null : e.day ?? null, notes: e.notes ?? '',
      createdAt: e.createdAt ?? e.startAt, updatedAt: e.updatedAt ?? e.startAt })),
    medicines: (o.medicines as Data['medicines']).map((m, i) => ({ ...m, name: m.name.trim() === '' ? UNNAMED : m.name, limitDays: m.limitDays ?? null, hidden: !!m.hidden, sort: m.sort ?? i })),
    doses: (o.doses as Data['doses']).map(x => ({ ...x, entryId: x.entryId ?? null, relief: x.relief ?? null })),
    tags: (o.tags as Data['tags']).map((t, i) => ({ ...t, hidden: !!t.hidden, sort: t.sort ?? i })),
    settings: { ...DEFAULT_SETTINGS, ...(o.settings as object), onboarded: true },
  };
  return { data, filled };
}
