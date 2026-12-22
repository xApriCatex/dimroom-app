// Browser preview storage (for design review on the PC). The phone uses db.native.ts (SQLite) instead.
import { type Data, DEFAULT_SETTINGS, newId } from './model';
import { applyWrites, type TableName, type WriteOp } from './tables';

const KEY = 'dimroom.v2';

// Nothing stored yet is a new, empty diary. Something stored that can't be read is NOT: it throws, so the store keeps
// saving off instead of writing an empty diary over it (rule 41a).
const lists = ['entries', 'medicines', 'doses', 'tags'] as const;
let lastPartial: string | undefined;
let missing: (typeof lists[number])[] = [];
/** Lists missing from the stored diary and filled in as empty on the last load (rule 41g). */
export const repairs = () => missing.length;

function read(): Data {
  return decode(globalThis.localStorage?.getItem(KEY) ?? null);
}

function decode(text: string | null): Data {
  missing = [];
  if (text === null) return { entries: [], medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS } };
  const d = JSON.parse(text);
  if (!d || typeof d !== 'object' || lists.some(k => d[k] !== undefined && !Array.isArray(d[k]))) throw new Error('damaged diary');
  const settings = d.settings && typeof d.settings === 'object' ? d.settings : {};
  missing = lists.filter(k => d[k] === undefined);
  return { entries: d.entries ?? [], medicines: d.medicines ?? [], doses: d.doses ?? [], tags: d.tags ?? [], settings: { ...DEFAULT_SETTINGS, ...settings } };
}

// A failed write throws, like SQLite on a full phone, so the store can tell the user instead of losing it quietly.
function storage(): Storage {
  const target = globalThis.localStorage;
  if (!target) throw new Error('Browser storage is unavailable');
  return target;
}

function write(d: Data) {
  storage().setItem(KEY, JSON.stringify(d));
}

export function loadAll(): Data {
  return read();
}

export function put(t: TableName, obj: object) {
  batch([{ kind: 'put', t, obj: obj as { id: string } }]);
}

export function del(t: TableName, id: string) {
  batch([{ kind: 'del', t, id }]);
}

export function putSetting(key: string, value: unknown) {
  batch([{ kind: 'setting', key, value }]);
}

/** Several changes as one write: all of them are stored, or (the write refused) none. */
export function batch(ops: WriteOp[]) {
  const next = applyWrites(read(), ops);
  if (!missing.length) return write(next);
  const target = storage();
  const original = target.getItem(KEY)!;
  const left = missing.filter(k => !next[k].length);
  // Keep absent lists absent across unrelated edits and restarts.
  const saved: Partial<Data> = { ...next };
  for (const k of left) delete saved[k];
  if (original !== lastPartial) target.setItem(`${KEY}.damaged.${newId()}`, original);
  const text = JSON.stringify(saved);
  target.setItem(KEY, text);
  lastPartial = left.length ? text : undefined;
  missing = left;
}

const META = 'dimroom.meta.';
export function readMeta(key: string): string | null {
  return globalThis.localStorage?.getItem(META + key) ?? null;
}
export function writeMeta(key: string, value: string | null) {
  const target = storage();
  if (value === null) target.removeItem(META + key);
  else target.setItem(META + key, value);
}

// The preview never uses StoreKit. These mirror the native storage interface.
export const readPlusCopy = () => readMeta('plusCopy');
export const writePlusCopy = (value: string) => writeMeta('plusCopy', value);

export function replaceAll(d: Data, resetDamaged = false) {
  if (resetDamaged) {
    const target = storage();
    const text = target.getItem(KEY);
    let healthy = true;
    if (text !== null) {
      try { decode(text); }
      catch { target.setItem(`${KEY}.damaged.${newId()}`, text); healthy = false; }
    }
    // Delete everything on a readable diary also removes copies kept aside from an earlier damaged one (rule 42i).
    if (healthy) {
      const kept: string[] = [];
      for (let i = 0; i < target.length; i++) { const k = target.key(i); if (k?.startsWith(`${KEY}.damaged.`)) kept.push(k); }
      kept.forEach(k => target.removeItem(k));
    }
  }
  if (missing.length && !resetDamaged) { // Delete everything keeps no original either (42i)
    const original = storage().getItem(KEY);
    if (original !== null) storage().setItem(`${KEY}.damaged.${newId()}`, original);
  }
  write(d);
  lastPartial = undefined;
  missing = [];
}
