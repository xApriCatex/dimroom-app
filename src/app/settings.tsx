// Settings: modes, lists, getting data out and back in, and deleting it.
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';
import { Linking } from 'react-native';

import { confirm, notify } from '@/components/confirm';
import { Group, H2, Muted, Row, Screen, SwitchRow } from '@/components/ui';
import { readBackup, toBackup } from '@/lib/backup';
import { toCsv } from '@/lib/csv';
import { dateKey } from '@/lib/model';
import { clearFiles, oweCleanup, pickText, settleCleanup, shareText } from '@/lib/share';
import { plusNow, usePlus } from '@/lib/plus';
import { SITE } from '@/lib/plus-common';
import { deleteEverything, getData, readyToExport, readyToReplace, replaceAllData, setSetting, useData, useSavingIsOff } from '@/lib/store';
import { errorWords } from '@/lib/error-words';

// One restore at a time (rule 40a): a second tap while the picker or the question is open does nothing. The entry
// count in the question is read when it is asked (rule 41e), and filled-in details are counted (rule 41g).
let picking: object | null = null;
let confirming = false;
let pickingSince = 0; // the second half of a double tap on Restore is not "stop waiting"
const watchers = new Set<() => void>();
function watchPicker(fn: () => void) {
  watchers.add(fn);
  return () => { watchers.delete(fn); };
}
function setPicker(next: object | null) {
  picking = next;
  if (next) pickingSince = performance.now();
  watchers.forEach(fn => fn());
}
export async function restoreBackup() {
  if (picking || confirming) return;
  let ownConfirmation = false;
  const mine = {};
  setPicker(mine);
  try {
    const text = await pickText(() => picking === mine);
    if (picking !== mine) return;
    ownConfirmation = confirming = true;
    setPicker(null);
    if (text === null) return; // only no file is a cancel; an empty file is explained like any unreadable one (QA L1)
    const { data: next, filled } = readBackup(text);
    const fills = filled ? ` ${filled} missing ${filled === 1 ? 'detail is' : 'details are'} filled in with Dimroom's usual value.` : '';
    const shown = getData();
    if (await confirm('Restore this backup?', `It has ${next.entries.length} entries. It replaces everything in Dimroom now (${shown.entries.length} entries).${fills}`, 'Restore')) {
      readyToReplace(); // a diary that has become readable is read first, so the check below sees it
      if (shown !== getData()) { notify("Couldn't restore", 'Your diary changed while the confirmation was open. Try again.'); return; }
      if (replaceAllData(next, shown)) notify('Restored', `${next.entries.length} entries are back.${fills}`);
      else notify("Couldn't restore", "Dimroom couldn't write to this phone's storage (it may be full), so nothing was changed. Your diary is as it was.");
    }
  } catch (err) {
    if (picking === mine || ownConfirmation) notify("Couldn't restore", errorWords(err));
  } finally {
    if (picking === mine) setPicker(null);
    if (ownConfirmation) confirming = false;
  }
}

export default function Settings() {
  const waiting = useSyncExternalStore(watchPicker, () => !!picking, () => false);
  const d = useData();
  const n = d.entries.length;
  const plus = usePlus();
  const off = useSavingIsOff();

  const exportAs = async (what: string, make: () => string, name: string, type: string) => {
    if (!(await readyToExport(what))) return;
    shareText(make(), `${name} ${dateKey(Date.now())}.${type === 'text/csv' ? 'csv' : 'json'}`, type)
      .catch(e => notify("Couldn't create the file", errorWords(e)));
  };

  // Rule 43by: the backup is read back through the same checks a restore makes before it leaves the phone, so a file
  // that could never be restored is not handed over as if it were safe, unless the person still wants it.
  const saveBackup = async () => {
    if (!(await readyToExport('save a backup'))) return;
    const text = toBackup(getData());
    try { readBackup(text); } catch (err) {
      const reason = errorWords(err, 'It could not be read back.').split(/, so |, which /)[0].replace(/\.?$/, '.');
      if (!(await confirm("This backup wouldn't restore", `Dimroom checked the file before saving it. ${reason} You can still save it, but Dimroom would refuse to restore from it.`, 'Save anyway'))) return;
    }
    shareText(text, `Dimroom backup ${dateKey(Date.now())}.json`, 'application/json')
      .catch(e => notify("Couldn't create the file", errorWords(e)));
  };

  const wipe = async () => {
    const wipeMessage = off
      ? "Dimroom couldn't count your entries. This resets the diary on this phone. If the saved diary is damaged, Dimroom keeps a recovery copy on this phone."
      : `This removes all ${n} entries, your medicines and notes from this phone. Save a backup first if you might want them.`;
    if (!(await confirm('Delete everything?', wipeMessage, 'Continue'))) return;
    if (!(await confirm('Are you sure?', 'This cannot be undone.', 'Delete everything'))) return;
    // Saves anything owed (or reads a diary that has become readable) before comparing, so the check below sees it.
    if (!readyToReplace()) {
      notify("Couldn't delete", "Your latest changes aren't saved on this phone yet (its storage may be full), so nothing was deleted. Free some space and try again.");
      return;
    }
    if (d !== getData()) { notify("Couldn't delete", 'Your diary changed since the delete button was shown. Try again.'); return; }
    // Before the diary goes, so a clean-up cut short is finished at the next launch (finding 3). If the note can't be
    // written, the files are cleared first instead, so no closing of the app can leave them behind (re-read).
    const noted = oweCleanup();
    if (!noted && await clearFiles() === false) {
      notify("Couldn't delete", "Dimroom couldn't clear its old copies of reports and exports on this phone, so nothing was deleted. Try again.");
      return;
    }
    if (!deleteEverything(d)) {
      settleCleanup();
      notify("Couldn't delete", "Dimroom couldn't write to this phone's storage, so nothing was deleted. Your diary is as it was.");
    } else if (noted) void clearFiles();
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {plus.status !== 'open' && (
        <Group>
          <Row label="Dimroom Plus" value={plus.status === 'plus' ? 'On ›' : undefined} onPress={() => router.push('/plus')} />
        </Group>
      )}

      <Group>
        {/* QA M1: the switch shows what is saved, so a daily mode left on without Plus can always be switched off. */}
        <SwitchRow label="Daily mode" hint={`Rate each day in one tap, for headaches that don't start and stop.${plus.has ? '' : d.settings.dailyMode ? ' Part of Plus, so it is paused now. Switch it off to stop seeing it on Today.' : ' Part of Plus.'}`}
          value={d.settings.dailyMode} onChange={v => (v && !plusNow() ? router.push('/plus') : setSetting('dailyMode', v))} />
        <SwitchRow label="Vibration on tap" value={d.settings.haptics} onChange={v => setSetting('haptics', v)} />
      </Group>

      <Group>
        <Row label="Medicines" value={`${d.medicines.filter(m => !m.hidden).length} ›`} onPress={() => router.push('/medicines')} />
        <Row label="Symptoms" onPress={() => router.push({ pathname: '/tags/[type]', params: { type: 'symptom' } })} />
        <Row label="Possible triggers" onPress={() => router.push({ pathname: '/tags/[type]', params: { type: 'trigger' } })} />
      </Group>

      <H2>Your data</H2>
      <Group>
        <Row label="Export as a spreadsheet" onPress={() => exportAs('export', () => toCsv(getData()), 'Dimroom export', 'text/csv')} />
        <Row label="Save a backup file" onPress={() => { void saveBackup(); }} />
        {waiting
          ? <Row label="Stop waiting for the backup file" onPress={() => { if (performance.now() - pickingSince > 1000) setPicker(null); }} />
          : <Row label="Restore from a backup file" onPress={() => { void restoreBackup(); }} />}
        <Row label="Delete everything" danger onPress={wipe} />
      </Group>
      <Muted>Your diary is kept on this phone, not on a server: no account, no tracking, and Dimroom sends none of it anywhere. Your phone's own backup may include it. A backup file is a copy you control, for keeping or moving to a new phone; save one now and then to Files or email it to yourself.</Muted>

      <H2>About</H2>
      <Muted>Dimroom is a diary. It records what you enter and lays it out clearly; it doesn't diagnose anything or give medical advice. Talk to your doctor about your treatment.</Muted>
      <Group>
        <Row label="Help and contact" onPress={() => Linking.openURL(SITE)} />
        <Row label="Privacy policy" onPress={() => Linking.openURL(SITE + 'privacy.html')} />
      </Group>
      <Muted>Version {Constants.expoConfig?.version}</Muted>
    </Screen>
  );
}
