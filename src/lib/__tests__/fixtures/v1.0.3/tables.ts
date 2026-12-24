// Column lists shared by both storage versions: each row field, its SQLite column, and how it is stored.
import type { Data } from './model';
export type TableName = 'entry' | 'medicine' | 'dose' | 'tag';
type Col = [field: string, column: string, kind?: 'json' | 'bool'];

/** One change to saved data. The store hands storage a list of these, and storage saves the whole list or none of it. */
export type WriteOp = { kind: 'put'; t: TableName; obj: { id: string } } | { kind: 'del'; t: TableName; id: string }
  | { kind: 'setting'; key: string; value: unknown };

const LISTS = { entry: 'entries', medicine: 'medicines', dose: 'doses', tag: 'tags' } as const;

/** Applies the edits to a fresh snapshot, including edits made before the diary could be read. */
export function applyWrites(data: Data, ops: WriteOp[]): Data {
  const next = { ...data, settings: { ...data.settings } };
  for (const op of ops) {
    if (op.kind === 'setting') { (next.settings as Record<string, unknown>)[op.key] = op.value; continue; }
    const key = LISTS[op.t];
    const id = op.kind === 'put' ? op.obj.id : op.id;
    const list = (next[key] as { id: string }[]).filter(x => x.id !== id);
    (next[key] as { id: string }[]) = op.kind === 'put' ? [...list, op.obj] : list;
  }
  return next;
}

export const TABLES: Record<TableName, Col[]> = {
  entry: [['id', 'id'], ['kind', 'kind'], ['startAt', 'start_at'], ['endAt', 'end_at'], ['severity', 'severity'], ['day', 'day'],
    ['notes', 'notes'], ['tags', 'tags', 'json'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']],
  medicine: [['id', 'id'], ['name', 'name'], ['limitDays', 'limit_days'], ['hidden', 'hidden', 'bool'], ['sort', 'sort']],
  dose: [['id', 'id'], ['entryId', 'entry_id'], ['medicineId', 'medicine_id'], ['takenAt', 'taken_at'], ['relief', 'relief']],
  tag: [['id', 'id'], ['type', 'type'], ['label', 'label'], ['hidden', 'hidden', 'bool'], ['sort', 'sort']],
};

export function toRow(table: TableName, obj: Record<string, unknown>): unknown[] {
  return TABLES[table].map(([f, , k]) => (k === 'json' ? JSON.stringify(obj[f] ?? []) : k === 'bool' ? (obj[f] ? 1 : 0) : enc(obj[f] ?? null)));
}

// Rule 43db: the phone's SQLite cuts a text value off at a NUL character, so a note pasted with one would lose the rest.
// Text holding a NUL (or starting with the mark itself) is stored as the mark plus its JSON form, which has no NUL, and
// read back whole. Every other value, and everything saved before this, is stored and read exactly as it was.
const MARK = '\u0001~';
export function enc(v: unknown): unknown {
  return typeof v === 'string' && (v.includes('\0') || v.startsWith('\u0001')) ? MARK + JSON.stringify(v) : v;
}
export function dec(v: unknown): unknown {
  if (typeof v !== 'string' || !v.startsWith(MARK)) return v;
  try { const s = JSON.parse(v.slice(MARK.length)); if (typeof s === 'string') return s; } catch { /* not ours: kept as it is */ }
  return v;
}

/** `onRepair` is called once for each damaged value read as its default, so the repair can be counted (rule 41g). */
export function fromRow<T>(table: TableName, row: Record<string, unknown>, onRepair: () => void = () => {}): T {
  const o: Record<string, unknown> = {};
  for (const [f, c, k] of TABLES[table]) {
    const v = row[c];
    o[f] = k === 'json' ? safeList(v, onRepair) : k === 'bool' ? !!v : dec(v);
  }
  return o as T;
}

/** A damaged list column reads as empty instead of stopping the whole diary from opening. */
function safeList(v: unknown, onRepair: () => void): unknown[] {
  try {
    const x = JSON.parse(v as string);
    if (Array.isArray(x) && x.every(id => typeof id === 'string')) return x;
  } catch { /* counted below */ }
  onRepair();
  return [];
}
