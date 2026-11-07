// Settings: modes, lists, getting data out and back in, and deleting it.
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { Linking } from 'react-native';

import { confirm, notify } from '@/components/confirm';
import { Group, H2, Muted, Row, Screen, SwitchRow } from '@/components/ui';
import { fromBackup, toBackup } from '@/lib/backup';
import { toCsv } from '@/lib/csv';
import { dateKey } from '@/lib/model';
import { pickText, shareText } from '@/lib/share';
import { usePlus } from '@/lib/plus';
import { SITE } from '@/lib/plus-common';
import { deleteEverything, getData, replaceAllData, setSetting, useData } from '@/lib/store';

export default function Settings() {
  const d = useData();
  const n = d.entries.length;
  const plus = usePlus();

  const restore = async () => {
    const text = await pickText();
    if (!text) return;
    try {
      const next = fromBackup(text);
      if (await confirm('Restore this backup?', `It has ${next.entries.length} entries. It replaces everything in Dimroom now (${n} entries).`, 'Restore')) {
        if (replaceAllData(next)) notify('Restored', `${next.entries.length} entries are back.`);
        else notify("Couldn't restore", "Dimroom couldn't write to this phone's storage (it may be full), so nothing was changed. Your diary is as it was.");
      }
    } catch (err) {
      notify("Couldn't restore", (err as Error).message);
    }
  };

  const wipe = async () => {
    if (!(await confirm('Delete everything?', `This removes all ${n} entries, your medicines and notes from this phone. Save a backup first if you might want them.`, 'Continue'))) return;
    if (!(await confirm('Are you sure?', 'This cannot be undone.', 'Delete everything'))) return;
    if (!deleteEverything()) notify("Couldn't delete", "Dimroom couldn't write to this phone's storage, so nothing was deleted. Your diary is as it was.");
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {plus.status !== 'open' && (
        <Group>
          <Row label="Dimroom Plus" value={plus.status === 'plus' ? 'On ›' : undefined} onPress={() => router.push('/plus')} />
        </Group>
      )}

      <Group>
        <SwitchRow label="Daily mode" hint={`Rate each day in one tap, for headaches that don't start and stop.${plus.has ? '' : ' Part of Plus.'}`}
          value={d.settings.dailyMode && plus.has} onChange={v => (v && !plus.has ? router.push('/plus') : setSetting('dailyMode', v))} />
        <SwitchRow label="Vibration on tap" value={d.settings.haptics} onChange={v => setSetting('haptics', v)} />
      </Group>

      <Group>
        <Row label="Medicines" value={`${d.medicines.filter(m => !m.hidden).length} ›`} onPress={() => router.push('/medicines')} />
        <Row label="Symptoms" onPress={() => router.push({ pathname: '/tags/[type]', params: { type: 'symptom' } })} />
        <Row label="Possible triggers" onPress={() => router.push({ pathname: '/tags/[type]', params: { type: 'trigger' } })} />
      </Group>

      <H2>Your data</H2>
      <Group>
        <Row label="Export as a spreadsheet" onPress={() => shareText(toCsv(getData()), `Dimroom export ${dateKey(Date.now())}.csv`, 'text/csv')} />
        <Row label="Save a backup file" onPress={() => shareText(toBackup(getData()), `Dimroom backup ${dateKey(Date.now())}.json`, 'application/json')} />
        <Row label="Restore from a backup file" onPress={restore} />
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
