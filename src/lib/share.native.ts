// Getting files out of (and back into) the phone: the share sheet for the PDF, spreadsheet and backup; the file picker to restore.
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

// Delete everything can be tapped while a report is still being made (rule 42i). Each wipe bumps this count; a file
// finished after a wipe is deleted, not shared, so a report of the deleted diary never opens or stays behind.
let wipes = 0;
// Files that could not be deleted (the system still had them open) and a cache that could not be listed: tried again
// on the next share, export or wipe, so a deleted diary's report does not stay behind for good.
const stuck = new Set<string>();
let clearPending = false;

function remove(f: { uri: string; exists: boolean; delete(): void }) {
  try { if (f.exists) f.delete(); stuck.delete(f.uri); } catch { stuck.add(f.uri); }
}

function retry() {
  if (clearPending) clearFiles(false);
  for (const uri of [...stuck]) remove(new File(uri));
}

export async function sharePdf(html: string, name: string) {
  retry();
  const mine = wipes;
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 });
  const made = new File(uri);
  // Checked before anything else is touched: a report from before a wipe must not delete or replace a newer one.
  if (mine !== wipes) { remove(made); return; }
  const dest = new File(Paths.cache, name);
  if (dest.exists) dest.delete();
  made.move(dest);
  await Sharing.shareAsync(dest.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Share report' });
}

export async function shareText(text: string, name: string, mimeType: string) {
  retry();
  const f = new File(Paths.cache, name);
  if (f.exists) f.delete();
  f.create();
  f.write(text);
  await Sharing.shareAsync(f.uri, { mimeType, dialogTitle: 'Save or send' });
}

/** Removes the copies of reports, exports, backups and picked files left in the app's cache, so Delete everything leaves nothing. */
export function clearFiles(wipe = true) {
  if (wipe) wipes++;
  let files: { uri: string; exists: boolean; delete(): void }[] = [];
  try { files = Paths.cache.list(); } catch { clearPending = true; return; }
  clearPending = false;
  for (const f of files) remove(f);
  for (const uri of [...stuck]) remove(new File(uri));
}

/** Lets the user pick a backup file; returns its text, or null if they cancelled. */
export async function pickText(): Promise<string | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'public.json', '*/*'], copyToCacheDirectory: true });
  if (r.canceled || !r.assets?.[0]) return null;
  return new File(r.assets[0].uri).textSync();
}
