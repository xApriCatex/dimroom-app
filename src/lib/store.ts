// The diary in memory, mirrored to storage on every change. Screens read it with useData() and refresh by themselves.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { confirm, notify } from '@/components/confirm';

import * as raw from './db';
import {
  type Data, dateKey, DEFAULT_SETTINGS, type Dose, EARLIEST, type Entry, FIRST_DAY, type Medicine, newId, noonOf, notBeforeEarliest, ongoing, type Relief, SEED_SYMPTOMS, SEED_TRIGGERS,
  nextSort, sameName as same, type Settings, type Tag,
} from './model';
import { applyWrites, type WriteOp } from './tables';

// Every write goes through here. A write the phone's storage refuses (full, damaged) is kept as pending and tried
// again: before the next change, when the app comes back, and every half minute while any are left. The screen shows
// what is not saved yet, and the user is told once, in plain words, instead of the app crashing or saying "saved".
// QA C3: linked changes (an attack and its doses, an Undo) are one group, and a group goes to storage all or nothing,
// so it is never half saved: a refused write, or the app closing before the retry, leaves storage as it was.
// Re-read #1: one group storage refuses for good must not hold up the others. Everything pending is tried as one batch
// first (the quick path); if that is refused, each group is tried on its own, in order, and only the refused ones stay.
// Two groups that touch the same row become one group, so a group is never saved without a row it changed.
const pending = new Map<string, { op: WriteOp; g: number }>(); // one per row: the latest change to it wins
let unsaved: ReadonlySet<string> = new Set();
let warned = false;
let retryTimer: ReturnType<typeof setInterval> | null = null;
let grouping = 0;
let groupNo = 0;
let current = 0; // the group the writes being made now belong to

/** Tries every pending write. Returns whether all of them are now saved. */
function flush(): boolean {
  let ok = true;
  if (pending.size) {
    try { raw.batch([...pending.values()].map(p => p.op)); pending.clear(); } catch { ok = false; }
  }
  if (!ok) {
    for (const g of new Set([...pending.values()].map(p => p.g))) {
      const keys = [...pending].filter(([, p]) => p.g === g).map(([k]) => k);
      try { raw.batch(keys.map(k => pending.get(k)!.op)); keys.forEach(k => pending.delete(k)); } catch { /* stays pending */ }
    }
    ok = !pending.size;
  }
  if (ok) warned = false;
  else if (!warned) {
    notify("Couldn't save", "Dimroom couldn't write to this phone's storage (it may be full). Your change stays on screen and Dimroom keeps trying to save it, but it isn't safe until it says saved.");
    warned = true;
  }
  const keys = new Set(pending.keys());
  if (keys.size !== unsaved.size || [...keys].some(k => !unsaved.has(k))) unsaved = keys;
  if (pending.size && !retryTimer) retryTimer = setInterval(retryPending, 30_000);
  if (!pending.size && retryTimer) { clearInterval(retryTimer); retryTimer = null; }
  return ok;
}

/** Tries the unsaved changes again (the app came back, or the half-minute retry). */
export function retryPending(): boolean {
  if (grouping) return false;
  if (unreadable || !pending.size) return !pending.size;
  const ok = flush();
  listeners.forEach(l => l());
  return ok;
}

// If the diary could not be read, it is NOT treated as an empty diary: saving stays off, so nothing written now can
// replace the diary still on the phone (rule 41a). It is read again whenever the app comes back. Restoring a backup or
// deleting everything are deliberate replacements, so they are allowed and switch saving back on once they succeed.
let unreadable = false;
let toldUnreadable = false;
function locked(): boolean {
  if (!unreadable) return false;
  if (!toldUnreadable) notify("Not saving", "Dimroom couldn't read your diary from this phone's storage, so it isn't saving anything, to keep from writing over it. Close Dimroom and open it again.");
  toldUnreadable = true;
  return true;
}
function write(key: string, op: WriteOp) {
  const off = locked();
  const g = grouping ? current : ++groupNo;
  const old = pending.get(key)?.g;
  if (old !== undefined && old !== g) pending.forEach(p => { if (p.g === old) p.g = g; });
  pending.delete(key);
  pending.set(key, { op, g });
  if (!grouping && !off) flush();
}
/** Changes that belong together (an entry and its doses, a new medicine and its first dose) are one group, saved all or
 *  nothing. */
export function together(changes: () => void) {
  if (!grouping) current = ++groupNo;
  grouping++;
  try { changes(); } finally { grouping--; }
  if (!grouping && !unreadable) flush();
}
const db = {
  put: (t: Parameters<typeof raw.put>[0], obj: object) => write(`${t}:${(obj as { id: string }).id}`, { kind: 'put', t, obj: obj as { id: string } }),
  del: (t: Parameters<typeof raw.del>[0], id: string) => write(`${t}:${id}`, { kind: 'del', t, id }),
  putSetting: (key: string, value: unknown) => write(`setting:${key}`, { kind: 'setting', key, value }),
  /** All or nothing: true only once the phone's storage has the new diary. */
  replaceAll: (d: Data, resetDamaged: boolean): boolean => {
    try { raw.replaceAll(d, resetDamaged); } catch { return false; }
    unreadable = false;
    toldUnreadable = false;
    pending.clear(); // the replaced diary supersedes anything not yet saved
    flush();
    return true;
  },
};

/** Before any export or share (rule 41f): saves what is pending first, and says no if that fails or saving is off,
 *  so a file never leaves without the phone having it, or carries the empty stand-in for a diary that couldn't be read. */
export function readyToExport(what: string): boolean | Promise<boolean> {
  if (unreadable) {
    notify(`Couldn't ${what}`, "Dimroom couldn't read your diary from this phone's storage, so there is nothing safe to export yet. Close Dimroom and open it again.");
    return false;
  }
  if (pending.size && !retryPending()) {
    notify(`Couldn't ${what}`, "Your latest changes aren't saved on this phone yet (its storage may be full), so nothing was exported. Free some space and try again.");
    return false;
  }
  const n = raw.repairs?.() ?? 0;
  if (n) {
    const reason = `Dimroom couldn't read ${n} saved ${n === 1 ? 'detail' : 'details'}.`;
    if (!data.entries.length && !data.doses.length) {
      notify(`Couldn't ${what}`, reason);
      return false;
    }
    const snapshot = data;
    return confirm('Some details are missing', reason, 'Continue').then(ok => ok && snapshot === data && !pending.size && !unreadable);
  }
  return true;
}

/** Rows ("entry:<id>", "setting:<key>") changed on screen but not yet saved to the phone. */
export function useUnsaved(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => unsaved, () => unsaved);
}

/** True once a row ("entry:<id>") is on the phone: not waiting in the unsaved queue, and saving is on. */
export const isSaved = (key: string) => !unreadable && !pending.has(key);

/** True when nothing is waiting to be saved and saving is on. */
export const allSaved = () => !unreadable && !pending.size;

/** Saves the app's own note that a rating was asked for (43fx): now, or not at all. A refused write is not queued, not
 *  shown as unsaved and not kept in memory, so "asked" is never remembered when nobody was asked. */
export function saveRateAsked(asked: number[]): boolean {
  if (!allSaved()) return false;
  try { raw.batch([{ kind: 'setting', key: 'rateAsked', value: asked }]); } catch { return false; }
  commit({ settings: { ...data.settings, rateAsked: asked } });
  return true;
}

/** True while the diary on the phone could not be read and saving is off. */
export const savingIsOff = () => unreadable;

const emptyDiary = (): Data => ({ entries: [], medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS } });
let data: Data = (() => { try { return raw.loadAll(); } catch { unreadable = true; return emptyDiary(); } })();
const listeners = new Set<() => void>();

function commit(next: Partial<Data>) {
  data = { ...data, ...next };
  listeners.forEach(l => l());
}

// First run: the starter lists of symptoms and possible triggers.
const starterTags = (): Tag[] => [
  ...SEED_SYMPTOMS.map((label, i) => ({ id: newId() + i, type: 'symptom' as const, label, hidden: false, sort: i })),
  ...SEED_TRIGGERS.map((label, i) => ({ id: newId() + 's' + i, type: 'trigger' as const, label, hidden: false, sort: i })),
];
function seedIfNew() {
  if (unreadable || data.tags.length > 0 || raw.repairs?.()) return;
  const tags = starterTags();
  together(() => tags.forEach(t => db.put('tag', t)));
  commit({ tags });
}
seedIfNew();

function rebaseDailyRatings(loaded: Data) {
  const savedDays = new Map(loaded.entries.filter(e => e.kind === 'day').map(e => [e.day, e]));
  const rebound = new Map<string, string>();
  for (const [key, row] of [...pending]) {
    if (row.op.kind !== 'put' || row.op.t !== 'entry') continue;
    const draft = row.op.obj as Entry;
    const saved = draft.kind === 'day' ? savedDays.get(draft.day) : undefined;
    if (!saved || saved.id === draft.id) continue;
    rebound.set(draft.id, saved.id);
    const notes = [...new Set([saved.notes, draft.notes].filter(Boolean))].join('\n\n');
    const tags = [...new Set([...saved.tags, ...draft.tags])];
    pending.delete(key);
    pending.set(`entry:${saved.id}`, { g: row.g, op: { ...row.op, obj: {
      ...saved, severity: draft.severity, updatedAt: draft.updatedAt, notes, tags,
    } as Entry } });
  }
  for (const row of pending.values()) {
    if (row.op.kind !== 'put' || row.op.t !== 'dose') continue;
    const dose = row.op.obj as Dose;
    const entryId = rebound.get(dose.entryId ?? '');
    if (entryId) row.op = { ...row.op, obj: { ...dose, entryId } as Dose };
  }
}

/** Reads the diary again after a failed read and applies the queued changes on top of the recovered diary. */
export function retryRead(): boolean {
  if (!unreadable) return true;
  let loaded: Data;
  try { loaded = raw.loadAll(); } catch { return false; }
  unreadable = false;
  toldUnreadable = false;
  rebaseDailyRatings(loaded);
  const recovered = applyWrites(loaded, [...pending.values()].map(p => p.op));
  recovered.entries = [...recovered.entries].sort(byStart);
  recovered.medicines = [...recovered.medicines].sort((a, b) => a.sort - b.sort);
  recovered.tags = [...recovered.tags].sort((a, b) => a.sort - b.sort);
  repairsToTell = unreadNow();
  flush();
  commit(recovered);
  seedIfNew();
  tellRepairs();
  return true;
}
AppState.addEventListener?.('change', s => { if (s === 'active') { if (unreadable) retryRead(); else retryPending(); } });

// Damaged details read back as their defaults are said once a screen is showing, with how many (rule 41g).
function unreadNow(): number { return (raw as { unread?: () => number }).unread?.() ?? raw.repairs?.() ?? 0; }
let repairsToTell = unreadable ? 0 : unreadNow();
export const repairsOnLoad = () => repairsToTell;
function tellRepairs() {
  if (!repairsToTell) return;
  const n = repairsToTell;
  repairsToTell = 0;
  setTimeout(() => notify('Some details were repaired', `${n} ${n === 1 ? 'detail' : 'details'} in your diary couldn't be read and ${n === 1 ? 'was' : 'were'} left out or set to the usual value (an empty list, or the usual setting). Everything else is as saved.`), 0);
}
function subscribe(l: () => void) {
  tellRepairs();
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useData(): Data {
  return useSyncExternalStore(subscribe, () => data, () => data);
}

/** The same as a hook, so a screen reads it as state (the React Compiler may memoise a plain call in render). */
export function useSavingIsOff(): boolean {
  return useSyncExternalStore(subscribe, savingIsOff, savingIsOff);
}

export function getData(): Data {
  return data;
}

/** Current time, refreshed every `everyMs` so running timers stay right, and at once when the app comes back, so
 *  "today" is never yesterday after the phone sat locked overnight. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    const back = AppState.addEventListener('change', s => { if (s === 'active') setNow(Date.now()); });
    return () => { clearInterval(t); back.remove(); };
  }, [everyMs]);
  return now;
}

const byStart = (a: Entry, b: Entry) => a.startAt - b.startAt;

function putEntry(e: Entry) {
  db.put('entry', e);
  commit({ entries: [...data.entries.filter(x => x.id !== e.id), e].sort(byStart) });
}

// ---- entries ----
/** `guessedFor`: the day the person chose, when the times are only Dimroom's guess (timeIsGuess in model.ts). */
export function startAttack(severity: number, at = Date.now(), endAt: number | null = null, guessedFor: string | null = null): Entry {
  const now = Date.now();
  const e: Entry = { id: newId(), kind: 'attack', startAt: notBeforeEarliest(at), endAt: endAt === null ? null : notBeforeEarliest(endAt), severity, day: guessedFor, notes: '', tags: [], createdAt: now, updatedAt: now };
  putEntry(e);
  return e;
}

export function updateEntry(id: string, changes: Partial<Omit<Entry, 'id' | 'createdAt'>>) {
  const e = data.entries.find(x => x.id === id);
  if (!e) return;
  const next = { ...e, ...changes, updatedAt: Date.now() };
  // 42s: a time is never moved before the first one new entries may have. Codex read of 1.0.1, finding 2: an attack 1.0
  // let someone date before 1990 keeps its own start as the floor, so editing its notes never moves it.
  const floor = Math.min(EARLIEST, e.startAt);
  next.startAt = Math.max(floor, next.startAt);
  if (next.endAt !== null) next.endAt = Math.max(floor, next.endAt);
  // A start moved past the end (typed, not picked) pulls the end along, so a length is never negative.
  if (next.kind === 'attack' && next.endAt !== null && next.endAt < next.startAt) next.endAt = next.startAt;
  // A time the person has set is theirs: it is no longer Dimroom's guess (timeIsGuess).
  if (next.kind === 'attack' && (next.startAt !== e.startAt || next.endAt !== e.endAt)) next.day = null;
  putEntry(next);
}

export function endAttack(id: string, at = Date.now()) {
  const e = data.entries.find(x => x.id === id);
  if (e) updateEntry(id, { endAt: Math.max(at, e.startAt) });
}

export function toggleTag(entryId: string, tagId: string) {
  const e = data.entries.find(x => x.id === entryId);
  if (e) updateEntry(entryId, { tags: e.tags.includes(tagId) ? e.tags.filter(t => t !== tagId) : [...e.tags, tagId] });
}

/** One rating per day; picking another rating replaces it (spec check 5). */
export function rateDay(key: string, severity: number) {
  const existing = data.entries.find(e => e.kind === 'day' && e.day === key);
  if (key < FIRST_DAY && !existing) return; // 42s: no new rating before the first day; one 1.0 kept can still change
  if (existing) return updateEntry(existing.id, { severity });
  const now = Date.now();
  putEntry({ id: newId(), kind: 'day', startAt: noonOf(key), endAt: null, severity, day: key, notes: '', tags: [], createdAt: now, updatedAt: now });
}

/** QA C1: rates the day it is at the moment of the tap, never the day a screen last drew (a tap just after midnight
 *  must not overwrite yesterday's rating). */
export function rateToday(severity: number, at = Date.now()) {
  rateDay(dateKey(at), severity);
}

let deleteVersion = 0;
let lastDeleted: { entry: Entry; doses: Dose[]; at: number; version: number } | null = null;

export function removeEntry(id: string, expected?: Entry, expectedDoses?: Dose[]) {
  // While locked, only locally created rows exist in memory and their removal is queued too.
  if (!unreadable && !retryPending()) return false;
  const entry = data.entries.find(x => x.id === id);
  if (!entry || (expected && entry !== expected)) return false;
  const doses = data.doses.filter(d => d.entryId === id);
  if (expectedDoses && (expectedDoses.length !== doses.length || doses.some(d => !expectedDoses.includes(d)))) return false;
  together(() => {
    doses.forEach(d => db.del('dose', d.id));
    db.del('entry', id);
  });
  lastDeleted = { entry, doses, at: Date.now(), version: ++deleteVersion };
  commit({ entries: data.entries.filter(x => x.id !== id), doses: data.doses.filter(d => d.entryId !== id) });
  return true;
}

/** The entry deleted in the last few seconds, for the Undo bar. A hook, so the screen reads it as state (with the React
 *  Compiler a plain call in render could be memoised and keep showing a bar that Undo already cleared). */
export function useRecentlyDeleted(now: number, withinMs = 8000) {
  const last = useSyncExternalStore(subscribe, () => lastDeleted, () => lastDeleted);
  // 42o: a clock put back after the delete makes the age negative; the bar still ends, rather than waiting for the clock
  // to catch up. A screen's own "now" may run a few seconds behind the delete, so a small negative age still shows it.
  return last && Math.abs(now - last.at) < withinMs ? last : null;
}

/** Everything is saved, and no Undo of a deleted headache is on offer (its 8 s, and the 5 s a screen's clock may be behind). */
export const settled = () => allSaved() && !(lastDeleted && Math.abs(Date.now() - lastDeleted.at) < 13_000);

export function undoDelete(version = lastDeleted?.version) {
  if (!lastDeleted || lastDeleted.version !== version) return;
  const { entry: deleted, doses, at } = lastDeleted;
  lastDeleted = null;
  if (data.entries.some(e => e.id === deleted.id)) { commit({}); return; }
  // QA H1: one rating per day. Every rating given for that day since the delete is merged into the one brought back: its
  // medicines move across, and its notes and symptoms are added (re-read #2), so nothing entered since is lost.
  const clashes = deleted.kind === 'day' ? data.entries.filter(e => e.kind === 'day' && e.day === deleted.day && e.id !== deleted.id) : [];
  const clashIds = new Set(clashes.map(c => c.id));
  const notes = [deleted.notes, ...clashes.map(c => c.notes)].map(n => n.trim()).filter((n, i, all) => n && all.indexOf(n) === i);
  let entry: Entry = clashes.length
    ? { ...deleted, notes: notes.join('\n\n'), tags: [...new Set([deleted.tags, ...clashes.map(c => c.tags)].flat())], updatedAt: Date.now() }
    : deleted;
  // Re-read #2: only one attack can be running. One deleted while running, with another started since, comes back
  // ended when it was deleted (or when the new one began, if that was sooner).
  const running = entry.kind === 'attack' && entry.endAt === null ? ongoing(data.entries.filter(e => e.id !== entry.id)) : null;
  if (running) entry = { ...entry, endAt: Math.max(entry.startAt, Math.min(at, running.startAt)), updatedAt: Date.now() };
  const moved = data.doses.filter(d => d.entryId !== null && clashIds.has(d.entryId)).map(d => ({ ...d, entryId: entry.id }));
  together(() => {
    db.put('entry', entry);
    doses.forEach(d => db.put('dose', d));
    moved.forEach(d => db.put('dose', d));
    clashes.forEach(c => db.del('entry', c.id));
  });
  const movedIds = new Map(moved.map(d => [d.id, d]));
  commit({
    entries: [...data.entries.filter(e => !clashIds.has(e.id) && e.id !== entry.id), entry].sort(byStart),
    doses: [...data.doses.filter(d => !doses.some(x => x.id === d.id)).map(d => movedIds.get(d.id) ?? d), ...doses],
  });
}

// ---- doses ----
export function addDose(medicineId: string, entryId: string | null, takenAt = Date.now()): Dose {
  const d: Dose = { id: newId(), entryId, medicineId, takenAt: notBeforeEarliest(takenAt), relief: null };
  db.put('dose', d);
  commit({ doses: [...data.doses, d] });
  return d;
}

export function updateDose(id: string, changes: Partial<{ takenAt: number; relief: Relief; medicineId: string }>) {
  const d = data.doses.find(x => x.id === id);
  if (!d) return;
  const next = { ...d, ...changes };
  next.takenAt = Math.max(Math.min(EARLIEST, d.takenAt), next.takenAt); // as updateEntry (finding 2)
  db.put('dose', next);
  commit({ doses: data.doses.map(x => (x.id === id ? next : x)) });
}

/** False when it could not be taken away (the phone would not save), so nothing that offers it says it has gone. */
export function removeDose(id: string, expected?: Dose): boolean {
  if (!unreadable && !retryPending()) return false;
  if (!data.doses.some(d => d.id === id && (!expected || d === expected))) return false;
  db.del('dose', id);
  commit({ doses: data.doses.filter(x => x.id !== id) });
  return true;
}

// ---- medicines ----
const renamed = (old: string, typed: string, taken: boolean) => (!typed.trim() || taken ? old : typed.trim());

export function saveMedicine(m: Partial<Medicine> & { name: string }): Medicine {
  // Typing a medicine that is already on the list (any case) reuses it, so its days are counted in one place.
  const twin = !m.id ? data.medicines.find(x => same(x.name, m.name)) : undefined;
  if (twin) return twin.hidden ? saveMedicine({ ...twin, hidden: false }) : twin;
  const existing = m.id ? data.medicines.find(x => x.id === m.id) : undefined;
  // A rename never leaves a blank name or a second medicine of the same name (its days would count in two places).
  if (existing) m = { ...m, name: renamed(existing.name, m.name, data.medicines.some(x => x.id !== existing.id && same(x.name, m.name))) };
  const next: Medicine = existing
    ? { ...existing, ...m }
    : { id: newId(), name: m.name, limitDays: m.limitDays ?? null, hidden: false, sort: nextSort(data.medicines) };
  db.put('medicine', next);
  commit({ medicines: [...data.medicines.filter(x => x.id !== next.id), next].sort((a, b) => a.sort - b.sort) });
  return next;
}

// ---- symptoms and triggers ----
export function saveTag(t: Partial<Tag> & { label: string; type: Tag['type'] }): Tag {
  const twin = !t.id ? data.tags.find(x => x.type === t.type && same(x.label, t.label)) : undefined;
  if (twin) return twin.hidden ? saveTag({ ...twin, hidden: false }) : twin;
  const existing = t.id ? data.tags.find(x => x.id === t.id) : undefined;
  if (existing) t = { ...t, label: renamed(existing.label, t.label, data.tags.some(x => x.id !== existing.id && x.type === existing.type && same(x.label, t.label))) };
  const next: Tag = existing ? { ...existing, ...t } : { id: newId(), type: t.type, label: t.label, hidden: false, sort: nextSort(data.tags) };
  db.put('tag', next);
  commit({ tags: [...data.tags.filter(x => x.id !== next.id), next].sort((a, b) => a.sort - b.sort) });
  return next;
}

// ---- settings ----
export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  db.putSetting(key, value);
  commit({ settings: { ...data.settings, [key]: value } });
}

// ---- whole diary ----
/** Replaces the whole diary. The screen changes only once the phone's storage has it; if the write fails, the old
 *  diary stays, on screen and on the phone, and this returns false so the caller can say so. */
export function readyToReplace(): boolean {
  // A diary that has become readable is read first, so a reset confirmed as "couldn't count your entries" never
  // replaces entries the user was not shown: the snapshot check then refuses and the screen shows them.
  if (unreadable) retryRead();
  return unreadable || retryPending();
}

export function replaceAllData(next: Data, expected?: Data): boolean {
  return replaceDiary(next, expected, false);
}

function replaceDiary(next: Data, expected: Data | undefined, resetDamaged: boolean): boolean {
  if (!readyToReplace() || (expected && expected !== data)) return false;
  if (!db.replaceAll(next, resetDamaged)) return false;
  lastDeleted = null; // Undo must not bring back an entry into a restored or emptied diary
  commit(next);
  return true;
}

export function deleteEverything(expected?: Data): boolean {
  const empty: Data = { entries: [], medicines: [], doses: [], tags: starterTags(), settings: { ...DEFAULT_SETTINGS, onboarded: true } };
  return replaceDiary(empty, expected, true);
}
