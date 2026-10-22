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
  if (o.format !== FORMAT || !Array.isArray(o.entries)) throw new Error("That file isn't a Dimroom backup.");
  return {
    entries: o.entries as Data['entries'], medicines: (o.medicines ?? []) as Data['medicines'], doses: (o.doses ?? []) as Data['doses'],
    tags: (o.tags ?? []) as Data['tags'], settings: { ...DEFAULT_SETTINGS, ...(o.settings as object), onboarded: true },
  };
}
