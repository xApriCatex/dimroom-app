// The diary in memory, mirrored to storage on every change. Screens read it with useData() and refresh by themselves.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { notify } from '@/components/confirm';

import * as raw from './db';
import {
  type Data, DEFAULT_SETTINGS, type Dose, type Entry, type Medicine, newId, noonOf, type Relief, SEED_SYMPTOMS, SEED_TRIGGERS,
  type Settings, type Tag,
} from './model';

// Every write goes through here. If the phone's storage refuses it (full, damaged), the change stays on screen and the
// user is told once, in plain words, instead of the app crashing or losing it without a word.
let warned = false;
function safely(write: () => void) {
  try {
    write();
    warned = false;
  } catch {
    if (!warned) notify("Couldn't save", "Dimroom couldn't write to this phone's storage (it may be full). Your latest change may be lost when the app closes.");
    warned = true;
  }
}
const db = {
  loadAll: raw.loadAll,
  put: (t: Parameters<typeof raw.put>[0], obj: object) => safely(() => raw.put(t, obj)),
  del: (t: Parameters<typeof raw.del>[0], id: string) => safely(() => raw.del(t, id)),
  putSetting: (key: string, value: unknown) => safely(() => raw.putSetting(key, value)),
  replaceAll: (d: Data) => safely(() => raw.replaceAll(d)),
};

let data: Data = (() => { try { return db.loadAll(); } catch { return { entries: [], medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS } }; } })();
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
if (data.tags.length === 0) {
  const tags = starterTags();
  tags.forEach(t => db.put('tag', t));
  data = { ...data, tags };
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useData(): Data {
  return useSyncExternalStore(subscribe, () => data, () => data);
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
export function startAttack(severity: number, at = Date.now(), endAt: number | null = null): Entry {
  const now = Date.now();
  const e: Entry = { id: newId(), kind: 'attack', startAt: at, endAt, severity, day: null, notes: '', tags: [], createdAt: now, updatedAt: now };
  putEntry(e);
  return e;
}

export function updateEntry(id: string, changes: Partial<Omit<Entry, 'id' | 'createdAt'>>) {
  const e = data.entries.find(x => x.id === id);
  if (!e) return;
  const next = { ...e, ...changes, updatedAt: Date.now() };
  // A start moved past the end (typed, not picked) pulls the end along, so a length is never negative.
  if (next.kind === 'attack' && next.endAt !== null && next.endAt < next.startAt) next.endAt = next.startAt;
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
  if (existing) return updateEntry(existing.id, { severity });
  const now = Date.now();
  putEntry({ id: newId(), kind: 'day', startAt: noonOf(key), endAt: null, severity, day: key, notes: '', tags: [], createdAt: now, updatedAt: now });
}

let lastDeleted: { entry: Entry; doses: Dose[]; at: number } | null = null;

export function removeEntry(id: string) {
  const entry = data.entries.find(x => x.id === id);
  if (!entry) return;
  const doses = data.doses.filter(d => d.entryId === id);
  doses.forEach(d => db.del('dose', d.id));
  db.del('entry', id);
  lastDeleted = { entry, doses, at: Date.now() };
  commit({ entries: data.entries.filter(x => x.id !== id), doses: data.doses.filter(d => d.entryId !== id) });
}

/** The entry deleted in the last few seconds, for the Undo bar. A hook, so the screen reads it as state (with the React
 *  Compiler a plain call in render could be memoised and keep showing a bar that Undo already cleared). */
export function useRecentlyDeleted(now: number, withinMs = 8000) {
  console.log("HOOK", now, lastDeleted && lastDeleted.at);
  const last = useSyncExternalStore(subscribe, () => lastDeleted, () => lastDeleted);
  return last && now - last.at < withinMs ? last : null;
}

export function undoDelete() {
  if (!lastDeleted) return;
  const { entry, doses } = lastDeleted;
  lastDeleted = null;
  db.put('entry', entry);
  doses.forEach(d => db.put('dose', d));
  commit({ entries: [...data.entries, entry].sort(byStart), doses: [...data.doses, ...doses] });
}

// ---- doses ----
export function addDose(medicineId: string, entryId: string | null, takenAt = Date.now()): Dose {
  const d: Dose = { id: newId(), entryId, medicineId, takenAt, relief: null };
  db.put('dose', d);
  commit({ doses: [...data.doses, d] });
  return d;
}

export function updateDose(id: string, changes: Partial<{ takenAt: number; relief: Relief; medicineId: string }>) {
  const d = data.doses.find(x => x.id === id);
  if (!d) return;
  const next = { ...d, ...changes };
  db.put('dose', next);
  commit({ doses: data.doses.map(x => (x.id === id ? next : x)) });
}

export function removeDose(id: string) {
  db.del('dose', id);
  commit({ doses: data.doses.filter(x => x.id !== id) });
}

// ---- medicines ----
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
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
    : { id: newId(), name: m.name, limitDays: m.limitDays ?? null, hidden: false, sort: data.medicines.length };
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
  const next: Tag = existing ? { ...existing, ...t } : { id: newId(), type: t.type, label: t.label, hidden: false, sort: data.tags.length };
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
export function replaceAllData(next: Data) {
  db.replaceAll(next);
  lastDeleted = null; // Undo must not bring back an entry into a restored or emptied diary
  commit(next);
}

export function deleteEverything() {
  const empty: Data = { entries: [], medicines: [], doses: [], tags: starterTags(), settings: { ...DEFAULT_SETTINGS, onboarded: true } };
  replaceAllData(empty);
}
