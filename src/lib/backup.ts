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
  const rows = (k: string, ok: (r: Record<string, unknown>) => boolean) => {
    const list = o[k] ?? [];
    if (!Array.isArray(list) || !list.every(r => r && typeof r === 'object' && typeof r.id === 'string' && ok(r)))
      throw new Error('That backup file is damaged, so nothing was changed.');
  };
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  rows('entries', r => (r.kind === 'attack' || r.kind === 'day') && num(r.startAt) && num(r.severity) && Array.isArray(r.tags));
  rows('medicines', r => typeof r.name === 'string');
  rows('doses', r => typeof r.medicineId === 'string' && num(r.takenAt));
  rows('tags', r => (r.type === 'symptom' || r.type === 'trigger') && typeof r.label === 'string');
  return {
    entries: o.entries as Data['entries'], medicines: (o.medicines ?? []) as Data['medicines'], doses: (o.doses ?? []) as Data['doses'],
    tags: (o.tags ?? []) as Data['tags'], settings: { ...DEFAULT_SETTINGS, ...(o.settings as object), onboarded: true },
  };
}
