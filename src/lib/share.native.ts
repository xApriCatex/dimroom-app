// Getting files out of (and back into) the phone: the share sheet for the PDF, spreadsheet and backup; the file picker to restore.
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { AppState } from 'react-native';

// Delete everything can be tapped while a report is still being made (rule 42i). Each wipe bumps this count; a file
// finished after a wipe is deleted, not shared, so a report of the deleted diary never opens or stays behind.
let wipes = 0;
// Files and folders that could not be deleted (the system still had them open) and a cache that could not be listed:
// tried again on the next share, export or wipe, and at the next launch (a note on disk says a clean-up is owed), so a
// deleted diary's report does not stay behind for good.
type Removable = { uri: string; exists: boolean; delete(): void };
const stuck = new Map<string, Removable>();
let clearPending = false;
const owed = () => new File(Paths.document, 'cleanup-owed');

function remove(f: Removable) {
  try { if (f.exists) f.delete(); stuck.delete(f.uri); } catch { stuck.set(f.uri, f); }
}

function noteOwed() {
  try {
    const n = owed();
    if (clearPending || stuck.size) { if (!n.exists) n.create(); } else if (n.exists) n.delete();
  } catch { /* the note is a backup for the in-memory list; this run still retries */ }
}

// The note on disk is read once per run, at launch or the first share: it speaks of an earlier run's files, and files
// made in this run after that are not to be wiped again because an old one is still stuck (Codex read 3).
let lastRunChecked = false;

function retry() {
  let fromLastRun = false;
  if (!lastRunChecked) {
    lastRunChecked = true;
    try { fromLastRun = owed().exists; } catch {}
  }
  if (clearPending || fromLastRun) clearFiles(false);
  else { for (const f of [...stuck.values()]) remove(f); noteOwed(); }
}

/** At launch: finishes a clean-up a wipe in an earlier run could not complete. */
export function finishCleanup() {
  retry();
}

// A new file is about to take this place: whatever was owed a deletion there has gone, and the new file must not be.
function replace(dest: File) {
  if (dest.exists) dest.delete();
  stuck.delete(dest.uri);
  noteOwed();
}

// Rule 43l: checked again just before the share sheet opens. A file finished after a wipe is deleted (rule 42i), and
// one finished after the person left the app is kept for the next tap but never shown over another app.
function stillWanted(mine: number, file: File): boolean {
  if (mine !== wipes) { remove(file); noteOwed(); return false; }
  return AppState.currentState === 'active';
}

// Rule 43fc: a print the phone never finishes is given up on after a minute (the report screen says "Couldn't make the
// report", with Try again), and a PDF that turns up after that is deleted, never shared.
const PRINT_MS = 60_000;
async function printWithin(o: Parameters<typeof Print.printToFileAsync>[0]) {
  const job = Print.printToFileAsync(o);
  let t: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>(ok => { t = setTimeout(() => ok(null), PRINT_MS); });
  const r = await Promise.race([job, late]).finally(() => clearTimeout(t));
  if (r) return r;
  job.then(x => { remove(new File(x.uri)); noteOwed(); }, () => {});
  throw new Error('The report took too long to make.');
}

/** allowed is asked again once the PDF is made, just before the share sheet (QA H9): a report that needs Plus is not
 *  shared, and not kept, if Plus ended while it was printing. */
export async function sharePdf(html: string, name: string, allowed: () => boolean) {
  retry();
  const mine = wipes;
  const made = new File((await printWithin({ html, width: 595, height: 842 })).uri);
  // Checked before anything else is touched: a report from before a wipe must not delete or replace a newer one.
  if (mine !== wipes) { remove(made); noteOwed(); return; }
  // Re-read #5: Plus is asked first, so a report no longer allowed is deleted even if the person has left the app.
  if (!allowed()) { remove(made); noteOwed(); return; }
  const dest = new File(Paths.cache, name);
  try {
    replace(dest);
    await made.move(dest);
  } catch (e) {
    remove(made); // a move that failed leaves the printed file where it was: it is deleted, not left behind
    noteOwed();
    throw e;
  }
  if (!stillWanted(mine, dest)) return;
  if (!allowed()) { remove(dest); noteOwed(); return; }
  await Sharing.shareAsync(dest.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Share report' });
}

export async function shareText(text: string, name: string, mimeType: string) {
  retry();
  const mine = wipes;
  const f = new File(Paths.cache, name);
  replace(f);
  f.create();
  await f.write(text); // a promise from Expo 58 on (rule 43d): share only once written
  if (!stillWanted(mine, f)) return;
  await Sharing.shareAsync(f.uri, { mimeType, dialogTitle: 'Save or send' });
}

/** Codex read of 1.0.1, finding 3: Delete everything notes the clean-up on disk before the diary goes, so an app
 *  closed after the diary is deleted but before its cached reports are still finishes at the next launch. Says whether the
 *  note is on disk; if it is not, the caller clears the files before the diary goes instead (re-read). */
export function oweCleanup(): boolean {
  try { if (!owed().exists) owed().create(); return owed().exists; } catch { return false; }
}
/** The diary was not deleted after all: the note goes back to what is really owed. */
export function settleCleanup() {
  noteOwed();
}

/** Removes the copies of reports, exports, backups and picked files left in the app's cache, so Delete everything leaves nothing. */
export function clearFiles(wipe = true) {
  if (wipe) wipes++;
  // Noted before anything is deleted, so an app closed halfway through still finishes at the next launch.
  try { if (!owed().exists) owed().create(); } catch {}
  let files: Removable[] = [];
  try { files = Paths.cache.list(); clearPending = false; } catch { clearPending = true; }
  for (const f of files) remove(f);
  for (const f of [...stuck.values()]) remove(f);
  noteOwed();
}

/** Lets the user pick a backup file; returns its text, or null if they cancelled. */
export async function pickText(): Promise<string | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'public.json', '*/*'], copyToCacheDirectory: true });
  if (r.canceled || !r.assets?.[0]) return null;
  return new File(r.assets[0].uri).textSync();
}
