// Browser preview storage (for design review on the PC). The phone uses db.native.ts (SQLite) instead.
import { type Data, DEFAULT_SETTINGS } from './model';
import type { TableName, WriteOp } from './tables';

const KEY = 'dimroom.v2';
const LISTS: Record<TableName, keyof Omit<Data, 'settings'>> = { entry: 'entries', medicine: 'medicines', dose: 'doses', tag: 'tags' };

// Nothing stored yet is a new, empty diary. Something stored that can't be read is NOT: it throws, so the store keeps
// saving off instead of writing an empty diary over it (rule 41a).
let fixed = 0;
/** Lists missing from the stored diary and filled in as empty on the last load (rule 41g). */
export const repairs = () => fixed;

function read(): Data {
  const text = globalThis.localStorage?.getItem(KEY) ?? null;
  if (text === null) return { entries: [], medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS } };
  const d = JSON.parse(text);
  const lists = ['entries', 'medicines', 'doses', 'tags'] as const;
  if (!d || typeof d !== 'object' || lists.some(k => d[k] !== undefined && !Array.isArray(d[k]))) throw new Error('damaged diary');
  const settings = d.settings && typeof d.settings === 'object' ? d.settings : {};
  fixed = lists.filter(k => d[k] === undefined).length;
  return { entries: d.entries ?? [], medicines: d.medicines ?? [], doses: d.doses ?? [], tags: d.tags ?? [], settings: { ...DEFAULT_SETTINGS, ...settings } };
}

// A failed write throws, like SQLite on a full phone, so the store can tell the user instead of losing it quietly.
function write(d: Data) {
  globalThis.localStorage?.setItem(KEY, JSON.stringify(d));
}

export function loadAll(): Data {
  return read();
}

function apply(d: Data, op: WriteOp) {
  if (op.kind === 'setting') { (d.settings as Record<string, unknown>)[op.key] = op.value; return; }
  const id = op.kind === 'put' ? op.obj.id : op.id;
  const list = (d[LISTS[op.t]] as { id: string }[]).filter(x => x.id !== id);
  (d[LISTS[op.t]] as { id: string }[]) = op.kind === 'put' ? [...list, op.obj] : list;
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
  const d = read();
  for (const op of ops) apply(d, op);
  write(d);
}

const META = 'dimroom.meta.';
export function readMeta(key: string): string | null {
  return globalThis.localStorage?.getItem(META + key) ?? null;
}
export function writeMeta(key: string, value: string | null) {
  if (value === null) globalThis.localStorage?.removeItem(META + key);
  else globalThis.localStorage?.setItem(META + key, value);
}

// The preview never uses StoreKit. These mirror the native storage interface.
export const readPlusCopy = () => readMeta('plusCopy');
export const writePlusCopy = (value: string) => writeMeta('plusCopy', value);

export function replaceAll(d: Data) {
  write(d);
}
