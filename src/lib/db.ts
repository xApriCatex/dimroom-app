// Browser preview storage (for design review on the PC). The phone uses db.native.ts (SQLite) instead.
import { type Data, DEFAULT_SETTINGS } from './model';
import type { TableName } from './tables';

const KEY = 'dimroom.v2';
const LISTS: Record<TableName, keyof Omit<Data, 'settings'>> = { entry: 'entries', medicine: 'medicines', dose: 'doses', tag: 'tags' };

function read(): Data {
  try {
    const d = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null');
    if (d && typeof d === 'object') {
      const list = (v: unknown) => (Array.isArray(v) ? v : []); // a damaged list reads as empty instead of crashing the app
      const settings = d.settings && typeof d.settings === 'object' ? d.settings : {};
      return { entries: list(d.entries), medicines: list(d.medicines), doses: list(d.doses), tags: list(d.tags), settings: { ...DEFAULT_SETTINGS, ...settings } };
    }
  } catch { /* fall through to an empty diary */ }
  return { entries: [], medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS } };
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
