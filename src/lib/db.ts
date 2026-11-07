// Browser preview storage (for design review on the PC). The phone uses db.native.ts (SQLite) instead.
import { type Data, DEFAULT_SETTINGS } from './model';
import type { TableName } from './tables';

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

export function put(t: TableName, obj: object) {
  const d = read();
  const list = d[LISTS[t]] as { id: string }[];
  (d[LISTS[t]] as { id: string }[]) = [...list.filter(x => x.id !== (obj as { id: string }).id), obj as { id: string }];
  write(d);
}

export function del(t: TableName, id: string) {
  const d = read();
  (d[LISTS[t]] as { id: string }[]) = (d[LISTS[t]] as { id: string }[]).filter(x => x.id !== id);
  write(d);
}

export function putSetting(key: string, value: unknown) {
  const d = read();
  (d.settings as Record<string, unknown>)[key] = value;
  write(d);
}

export function replaceAll(d: Data) {
  write(d);
}
