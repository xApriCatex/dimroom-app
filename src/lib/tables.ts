// Column lists shared by both storage versions: each row field, its SQLite column, and how it is stored.
export type TableName = 'entry' | 'medicine' | 'dose' | 'tag';
type Col = [field: string, column: string, kind?: 'json' | 'bool'];

/** One change to saved data. The store hands storage a list of these, and storage saves the whole list or none of it. */
export type WriteOp = { kind: 'put'; t: TableName; obj: { id: string } } | { kind: 'del'; t: TableName; id: string }
  | { kind: 'setting'; key: string; value: unknown };

export const TABLES: Record<TableName, Col[]> = {
  entry: [['id', 'id'], ['kind', 'kind'], ['startAt', 'start_at'], ['endAt', 'end_at'], ['severity', 'severity'], ['day', 'day'],
    ['notes', 'notes'], ['tags', 'tags', 'json'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']],
  medicine: [['id', 'id'], ['name', 'name'], ['limitDays', 'limit_days'], ['hidden', 'hidden', 'bool'], ['sort', 'sort']],
  dose: [['id', 'id'], ['entryId', 'entry_id'], ['medicineId', 'medicine_id'], ['takenAt', 'taken_at'], ['relief', 'relief']],
  tag: [['id', 'id'], ['type', 'type'], ['label', 'label'], ['hidden', 'hidden', 'bool'], ['sort', 'sort']],
};

export function toRow(table: TableName, obj: Record<string, unknown>): unknown[] {
  return TABLES[table].map(([f, , k]) => (k === 'json' ? JSON.stringify(obj[f] ?? []) : k === 'bool' ? (obj[f] ? 1 : 0) : obj[f] ?? null));
}

/** `onRepair` is called once for each damaged value read as its default, so the repair can be counted (rule 41g). */
export function fromRow<T>(table: TableName, row: Record<string, unknown>, onRepair: () => void = () => {}): T {
  const o: Record<string, unknown> = {};
  for (const [f, c, k] of TABLES[table]) {
    const v = row[c];
    o[f] = k === 'json' ? safeList(v, onRepair) : k === 'bool' ? !!v : v;
  }
  return o as T;
}

/** A damaged list column reads as empty instead of stopping the whole diary from opening. */
function safeList(v: unknown, onRepair: () => void): unknown[] {
  try {
    const x = JSON.parse((v as string) || '[]');
    if (Array.isArray(x)) return x;
  } catch { /* counted below */ }
  onRepair();
  return [];
}
