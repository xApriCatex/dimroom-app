// The backup file: everything in the diary as one JSON file the user keeps (Files, email, wherever they like).
import { type Data, DEFAULT_SETTINGS } from './model';

const FORMAT = 'dimroom-backup';

export function toBackup(d: Data): string {
  return JSON.stringify({ format: FORMAT, version: 1, savedAt: new Date().toISOString(), ...d }, null, 1);
}

/** Reads a backup file; throws a plain-English message if it isn't one. */
export function fromBackup(text: string): Data {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text); } catch { throw new Error("That file isn't a Dimroom backup."); }
  if (!o || o.format !== FORMAT || !Array.isArray(o.entries)) throw new Error("That file isn't a Dimroom backup.");
  // Check every row before anything is replaced, so a damaged file is refused in plain words.
  // Every backup Dimroom writes has all four lists, so a missing one means the file was cut short or edited.
  const damaged = () => { throw new Error('That backup file is damaged, so nothing was changed.'); };
  const rows = (k: string, ok: (r: Record<string, unknown>) => boolean) => {
    const list = o[k];
    if (!Array.isArray(list) || !list.every(r => r && typeof r === 'object' && typeof r.id === 'string' && ok(r))) damaged();
    return list as Record<string, unknown>[];
  };
  const time = (v: unknown) => typeof v === 'number' && v > Date.UTC(1990, 0) && v < Date.UTC(2200, 0); // a real date, not 1e30
  if (o.version !== 1 || (o.settings !== undefined && (typeof o.settings !== 'object' || o.settings === null))) damaged();
  const medicines = rows('medicines', r => typeof r.name === 'string');
  rows('tags', r => (r.type === 'symptom' || r.type === 'trigger') && typeof r.label === 'string');
  rows('entries', r => (r.kind === 'attack' || (r.kind === 'day' && typeof r.day === 'string')) && time(r.startAt)
    && (r.endAt === null || r.endAt === undefined || time(r.endAt)) && [0, 1, 2, 3].includes(r.severity as number)
    && Array.isArray(r.tags) && r.tags.every(t => typeof t === 'string'));
  const medIds = new Set(medicines.map(m => m.id));
  rows('doses', r => typeof r.medicineId === 'string' && medIds.has(r.medicineId) && time(r.takenAt));
  return {
    entries: o.entries as Data['entries'], medicines: o.medicines as Data['medicines'], doses: o.doses as Data['doses'],
    tags: o.tags as Data['tags'], settings: { ...DEFAULT_SETTINGS, ...(o.settings as object), onboarded: true },
  };
}
