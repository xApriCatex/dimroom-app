// Doctor report: pick a period, add notes for the appointment, share a PDF summary.
import { router } from 'expo-router';
import { useRef, useState } from 'react';

import { notify } from '@/components/confirm';
import { Button, Chip, Chips, Field, H2, Muted, Screen, Stats, Title } from '@/components/ui';
import { plusNow, usePlus } from '@/lib/plus';
import { dateFmt, RATE_MIN_DAYS, reportData, reportHtml } from '@/lib/report';
import { sharePdf } from '@/lib/share';
import { getData, readyToExport, setSetting, useData, useNow, useSavingIsOff } from '@/lib/store';

const fileDate = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', day: 'numeric', month: 'short', year: 'numeric' });

export default function Report() {
  const d = useData();
  const readOff = useSavingIsOff();
  const now = useNow(60_000);
  const job = useRef(0);
  const since = useRef(0); // when the PDF was asked for: the second half of a double tap is not "stop waiting"
  const [busy, setBusy] = useState(false);
  const plus = usePlus().has;
  const months = d.settings.reportMonths;
  const r = reportData(d, months, now);

  const make = async () => {
    if (busy || !plusNow()) return; // rule 41f: the report waits for the save and stops if it failed
    const mine = ++job.current;
    since.current = performance.now();
    const allowed = () => job.current === mine && plusNow();
    setBusy(true);
    try {
      if (!(await readyToExport('make the report')) || !allowed()) return;
      // QA H3: the diary and the date as they are at the tap, not as the screen last drew them (an attack saved a moment
      // ago, or a minute past midnight, is in the PDF). QA H9: Plus is asked again once the PDF is made.
      const at = Date.now(), fresh = getData();
      await sharePdf(reportHtml(fresh, reportData(fresh, fresh.settings.reportMonths, at), fresh.settings.reportNotes),
        `Dimroom report ${fileDate.format(at)}.pdf`, allowed);
    } catch {
      if (job.current === mine) notify("Couldn't make the report", 'Please try again.');
    } finally {
      if (job.current === mine) setBusy(false);
    }
  };

  return (
    <Screen>
      <Title>Report</Title>
      <Muted>A summary for your doctor of headache days, medicine use, your calendar and your notes.</Muted>

      {d.entries.length === 0 && (
        <Muted>{plus ? 'Nothing logged yet. The report fills in as you log headaches; you can still make one now to see what your doctor will get.' : 'Nothing logged yet. The report fills in as you log headaches.'}</Muted>
      )}

      <H2>Period</H2>
      <Chips>
        {[1, 3, 6].map(n => <Chip key={n} flex label={n === 1 ? 'Last month' : `Last ${n} months`} on={months === n} onPress={() => setSetting('reportMonths', n)} />)}
      </Chips>

      <Stats items={[
        r.countsOnly ? [r.headacheDays, `headache ${r.headacheDays === 1 ? 'day' : 'days'}`] : [r.headacheDaysPerMonth, 'headache days a month'],
        [r.attacks.length, r.attacks.length === 1 ? 'attack' : 'attacks'],
        r.countsOnly ? [r.medicineDays, `medicine ${r.medicineDays === 1 ? 'day' : 'days'}`] : [r.medicineDaysPerMonth, 'medicine days a month'],
      ]} />
      {r.countsOnly ? (
        <Muted>{`Your diary starts ${dateFmt.format(r.rateFrom)} and covers ${r.rateDays} ${r.rateDays === 1 ? 'day' : 'days'} so far, so these are plain counts. Days a month show once it covers ${RATE_MIN_DAYS}.`}</Muted>
      ) : r.rateDays < r.days && (
        <Muted>{`Your diary starts ${dateFmt.format(r.rateFrom)}, so the monthly figures cover those ${r.rateDays} days.`}</Muted>
      )}

      <H2>Notes for the appointment</H2>
      {/* Codex 1.0.2 read: while the diary can't be read the box would show blank, and what was typed would later replace
          the saved notes whole, so it is read-only until the diary is back. */}
      <Field multiline placeholder={readOff ? "Your notes show here once your diary can be read again" : "Questions for your doctor, what you've noticed, what you'd like to try"}
        value={d.settings.reportNotes} editable={!readOff} onChangeText={t => setSetting('reportNotes', t)} />

      {plus ? (
        <Button label={busy ? 'Stop waiting for the PDF' : 'Create and share PDF'} big busy={busy} onPress={() => {
          if (!busy) void make();
          else if (performance.now() - since.current > 1000) { job.current++; setBusy(false); } else return false;
        }} />
      ) : (
        <Button label="Get Plus to create the PDF" big onPress={() => router.push('/plus')} />
      )}
      <Muted style={{ textAlign: 'center' }}>Made on this phone. Nothing is uploaded.</Muted>
    </Screen>
  );
}

