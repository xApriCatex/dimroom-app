// Getting files out of (and back into) the phone: the share sheet for the PDF, spreadsheet and backup; the file picker to restore.
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { deleteAsync, readDirectoryAsync } from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { AppState } from 'react-native';

import { setCleanupStatus } from './cleanup-status';
import { AppError } from './error-words';

// Delete everything can be tapped while a report is still being made (rule 42i). Each wipe bumps this count; a file
// finished after a wipe is deleted, not shared, so a report of the deleted diary never opens or stays behind.
let wipes = 0;
// Files and folders that could not be deleted (the system still had them open) and a cache that could not be listed:
// tried again on the next share, export or wipe, and at the next launch (a note on disk says a clean-up is owed), so a
// deleted diary's report does not stay behind for good.
const stuck = new Set<string>();
let clearPending = false;
let notePending = false;
const owed = () => new File(Paths.document, 'cleanup-owed');
const writing = new Map<string, Promise<void>>();

function writeTo(uri: string, work: () => Promise<void>) {
  const previous = writing.get(uri);
  const next = previous ? previous.catch(() => {}).then(work) : work();
  writing.set(uri, next);
  return next.finally(() => { if (writing.get(uri) === next) writing.delete(uri); });
}

async function remove(uri: string) {
  try { await deleteAsync(uri, { idempotent: true }); stuck.delete(uri); }
  catch { stuck.add(uri); }
}

function noteOwed() {
  try {
    const n = owed();
    if (clearPending || stuck.size) { if (!n.exists) n.create(); } else if (n.exists) n.delete();
    notePending = false;
  } catch { notePending = true; }
}

// The note on disk is read once per run, at launch or the first share: it speaks of an earlier run's files, and files
// made in this run after that are not to be wiped again because an old one is still stuck (Codex read 3).
let lastRunChecked = false;
let running: Promise<boolean> | undefined;
let again = false;
const CLEANUP_MS = 5000;
const hasWork = () => clearPending || stuck.size > 0 || notePending;

function retry(requested = false): Promise<boolean> | undefined {
  if (!lastRunChecked) {
    try { clearPending ||= owed().exists; lastRunChecked = true; }
    catch { setCleanupStatus('failed'); return Promise.resolve(false); }
  }
  if (running) { again ||= requested; return running; }
  if (!hasWork()) return;

  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<false>(resolve => {
    timer = setTimeout(() => { setCleanupStatus('waiting'); resolve(false); }, CLEANUP_MS);
  });
  const job = (async () => {
    do {
      again = false;
      if (clearPending) {
        const mine = wipes;
        try {
          const names = await readDirectoryAsync(Paths.cache.uri);
          names.forEach(name => stuck.add(Paths.join(Paths.cache, name)));
          if (mine === wipes) clearPending = false;
        } catch { /* a new attempt must list the cache again */ }
      }
      for (const uri of [...stuck]) await remove(uri);
      noteOwed();
    } while (again && hasWork());
    return !hasWork();
  })().then(ok => { setCleanupStatus(ok ? 'idle' : 'failed'); return ok; })
    .finally(() => { clearTimeout(timer); running = undefined; });
  running = Promise.race([job, deadline]);
  return running;
}

/** At launch: finishes a clean-up a wipe in an earlier run could not complete. */
export function finishCleanup() {
  return retry(true) ?? Promise.resolve(true);
}

// A new file is about to take this place: whatever was owed a deletion there has gone, and the new file must not be.
function replace(dest: File) {
  if (dest.exists) dest.delete();
  if (stuck.delete(dest.uri)) { noteOwed(); if (!hasWork()) setCleanupStatus('idle'); }
}

async function discard(file: File) {
  await remove(file.uri);
  noteOwed();
  if (hasWork() && !running) setCleanupStatus('failed');
}
// Rule 43l: checked again just before the share sheet opens. A file finished after a wipe is deleted (rule 42i), and
// one finished after the person left the app is kept for the next tap but never shown over another app.
// Rule 43fc: a print the phone never finishes is given up on after a minute (the report screen says "Couldn't make the
// report", with Try again), and a PDF that turns up after that is deleted, never shared.
const PRINT_MS = 60_000;
async function printWithin(o: Parameters<typeof Print.printToFileAsync>[0]) {
  const job = Print.printToFileAsync(o);
  let t: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>(ok => { t = setTimeout(() => ok(null), PRINT_MS); });
  const r = await Promise.race([job, late]).finally(() => clearTimeout(t));
  if (r) return r;
  job.then(x => discard(new File(x.uri)), () => {});
  throw new AppError('The report took too long to make.');
}

/** allowed is asked again once the PDF is made, just before the share sheet (QA H9): a report that needs Plus is not
 *  shared, and not kept, if Plus ended while it was printing. */
export async function sharePdf(html: string, name: string, allowed: () => boolean) {
  const mine = wipes;
  const cleaning = retry();
  if (cleaning) await cleaning;
  if (mine !== wipes) return;
  if (running) throw new AppError('Dimroom is still clearing old files. Try again.');
  const made = new File((await printWithin({ html, width: 595, height: 842 })).uri);
  // Checked before anything else is touched: a report from before a wipe must not delete or replace a newer one.
  if (mine !== wipes) { await discard(made); return; }
  // Re-read #5: Plus is asked first, so a report no longer allowed is deleted even if the person has left the app.
  if (!allowed()) { await discard(made); return; }
  const dest = new File(Paths.cache, name);
  await writeTo(dest.uri, async () => {
    if (mine !== wipes || !allowed()) { await discard(made); return; }
    try {
      replace(dest);
      await made.move(dest);
    } catch (e) {
      await discard(made); // a move that failed leaves the printed file where it was
      throw e;
    }
    if (mine !== wipes || !allowed()) { await discard(dest); return; }
    if (AppState.currentState !== 'active') return;
    await Sharing.shareAsync(dest.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Share report' });
  });
}

export async function shareText(text: string, name: string, mimeType: string) {
  const mine = wipes;
  const cleaning = retry();
  if (cleaning) await cleaning;
  if (mine !== wipes) return;
  if (running) throw new AppError('Dimroom is still clearing old files. Try again.');
  const f = new File(Paths.cache, name);
  await writeTo(f.uri, async () => {
    if (mine !== wipes) return;
    replace(f);
    f.create();
    await f.write(text); // a promise from Expo 58 on (rule 43d): share only once written
    if (mine !== wipes) { await discard(f); return; }
    if (AppState.currentState !== 'active') return;
    await Sharing.shareAsync(f.uri, { mimeType, dialogTitle: 'Save or send' });
  });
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
  if (hasWork() && !running) setCleanupStatus('failed');
}

/** Removes the copies of reports, exports, backups and picked files left in the app's cache, so Delete everything leaves nothing. */
export function clearFiles() {
  wipes++;
  clearPending = true;
  noteOwed();
  return finishCleanup();
}

/** Lets the user pick a backup file; returns its text, or null if they cancelled. */
export async function pickText(current = () => true): Promise<string | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'public.json', '*/*'], copyToCacheDirectory: true });
  if (r.canceled || !r.assets?.[0]) return null;
  const copy = new File(r.assets[0].uri);
  try { return current() ? await copy.text() : null; }
  finally {
    if (copy.uri.startsWith(Paths.cache.uri.replace(/\/?$/, '/'))) void discard(copy);
  }
}
