// Today: log a headache in two taps, or see and end the one that's running. Rate the day in daily mode.
import { Redirect, router, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { EntryRow, fmtDay, fmtTime, openEntry } from '@/components/entry-row';
import { JustOverCard } from '@/components/just-over-card';
import { TookMedicine } from '@/components/took-medicine';
import { Body, Button, Card, Chip, Chips, H2, HEADING_MAX, Muted, Screen, Stats } from '@/components/ui';
import { useCleanupStatus } from '@/lib/cleanup-status';
import { clearJustOver, justMoved, stopHeadache, useJustOver } from '@/lib/just-over';
import { dailyRating, dateKey, duration, HOUR, medicineDays, monthSummary, ongoing } from '@/lib/model';
import { plusNow, usePlus } from '@/lib/plus';
import { askIfCalm, forgetOver, rateDue, useOver } from '@/lib/rate';
import { allSaved, getData, rateToday, saveRateAsked, setSetting, undoDelete, updateEntry, useData, useNow, useRecentlyDeleted, useSavingIsOff, useUnsaved } from '@/lib/store';
import { C, F, SEV, SEV_NAME, SEV_TEXT } from '@/theme';

const headFmt = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', weekday: 'long', day: 'numeric', month: 'long' });

export default function Today() {
  const d = useData();
  const now = useNow(1000 * 5);
  const plus = usePlus().has;
  const deleted = useRecentlyDeleted(now);
  const off = useSavingIsOff();
  const unsaved = useUnsaved();
  // Rule 41l: VoiceOver ignores live regions and role="alert", so each new Undo is spoken once.
  const deletedVersion = deleted?.version;
  const failing = unsaved.size > 0;
  useEffect(() => { if (deletedVersion && Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility('Entry deleted. Undo is available.'); }, [deletedVersion]);
  const just = useJustOver();
  const runningId = ongoing(d.entries)?.id;
  useEffect(() => { if (runningId) clearJustOver(); }, [runningId]);
  // Apple's rating prompt, only once a headache was just written down as over (src/lib/rate.ts), while Today is showing,
  // everything is saved and no warning is on the screen.
  const over = useOver();
  const warning = useCleanupStatus() !== 'idle';
  const spoilt = off || failing || warning || !!runningId;
  useEffect(() => { if (spoilt) forgetOver(); }, [spoilt]);
  const due = d.settings.onboarded && !spoilt ? rateDue(d, over).join() : '';
  useFocusEffect(useCallback(() => {
    if (!due) return;
    let here = true;
    void askIfCalm(getData, saveRateAsked, () => here && allSaved());
    return () => { here = false; };
  }, [due]));
  // A diary that couldn't be read is not a new one (rule 43dc): the root shows could-not-open instead of setup.
  if (!d.settings.onboarded && !off) return <Redirect href="/welcome" />;

  const { entries, doses, medicines, settings } = d;
  const live = ongoing(entries);
  const date = new Date(now);
  const y = date.getFullYear(), m = date.getMonth();
  const month = monthSummary(entries, y, m, now, doses);
  const todayKey = dateKey(now);
  const rating = dailyRating(entries, todayKey);
  const done = !live && just ? entries.find(e => e.id === just.id) : undefined;
  const rated = entries.some(e => e.kind === 'day');
  const recent = [...entries].sort((a, b) => b.startAt - a.startAt).filter(e => e !== live).slice(0, 5);
  // A medicine hidden from the add list still shows its count while it has days this month (hiding never drops a count).
  const limited = plus ? medicines.filter(x => x.limitDays && (!x.hidden || medicineDays(doses, x.id, y, m) > 0)) : [];

  return (
    <Screen>
      <View style={st.top}>
        <View style={{ flexShrink: 1 }}>
          <Muted>{headFmt.format(now)}</Muted>
          <Text style={st.title} accessibilityRole="header" maxFontSizeMultiplier={HEADING_MAX}>Today</Text>
        </View>
        <Pressable onPress={() => router.push('/settings')} accessibilityRole="button" accessibilityLabel="Settings" hitSlop={10} style={st.gear}>
          <SymbolView name="gearshape" tintColor={C.muted} size={24} fallback={<Text style={st.gearText}>Settings</Text>} />
        </Pressable>
      </View>

      {deleted && (
        <Card style={st.undo}>
          <Body style={{ flexShrink: 1 }}>Entry deleted.</Body>
          <Pressable onPress={() => undoDelete(deleted.version)} accessibilityRole="button" hitSlop={10}><Text style={st.undoText}>Undo</Text></Pressable>
        </Card>
      )}

      {settings.dailyMode && plus && (
        <Card>
          <Body style={{ fontWeight: '600' }}>How's today?</Body>
          <Muted>For the day as a whole, like a background headache. For one attack, use Log a headache.</Muted>
          <Chips>
            {[0, 1, 2, 3].map(s => (
              <Chip key={s} flex label={SEV_NAME[s]} on={rating?.severity === s} bg={SEV[s] === SEV[0] ? C.accent : SEV[s]} color={s === 0 ? C.accentText : SEV_TEXT[s]}
                onPress={() => { if (plusNow()) rateToday(s); }} /* QA C1: the day at the tap; Plus at the tap too (1.0.1 re-read) */ />
            ))}
          </Chips>
        </Card>
      )}

      {done && just && typeof done.endAt === 'number' && (
        <JustOverCard key={done.id} e={done} endAt={done.endAt} state={just.state} saved={!off && !unsaved.has(`entry:${done.id}`)} />
      )}

      {live ? (
        <Card style={{ gap: 14 }}>
          <Body style={st.since} maxFontSizeMultiplier={HEADING_MAX}>{off || unsaved.has(`entry:${live.id}`) ? 'Headache noted, not saved yet · still going' : 'Headache saved · still going'}</Body>
          <Muted>Started {dateKey(live.startAt) === todayKey ? '' : `${fmtDay(live.startAt)}, `}{fmtTime(live.startAt)}, {duration(now - live.startAt)} so far. {off || unsaved.has(`entry:${live.id}`) || now - live.startAt > HOUR ? '' : 'You can put the phone down. '}Tap below when it stops.</Muted>
          <Chips>
            {[1, 2, 3].map(s => (
              <Chip key={s} flex label={SEV_NAME[s]} on={live.severity === s} bg={SEV[s]} color={SEV_TEXT[s]} onPress={() => updateEntry(live.id, { severity: s })} />
            ))}
          </Chips>
          <Button label="My headache has stopped" big onPress={() => stopHeadache(live.id)} hint="Records the end time as now" />
          <TookMedicine key={live.id} entry={live} medicines={medicines} doses={doses} today={todayKey} />
          <Button label="Add medicine, symptoms or notes" kind="quiet" onPress={() => { if (justMoved()) return false; openEntry(live.id); }} />
        </Card>
      ) : (
        <Button label="Log a headache" big onPress={() => { if (justMoved()) return false; router.push('/log'); }} hint="Then choose how bad it is" />
      )}

      {entries.length === 0 && (
        <>
          <Muted>Nothing logged yet. When a headache starts, tap the button above; you can add details later.</Muted>
          <Muted>Had one in the last few days? Add it, and your calendar starts with it.</Muted>
          <Button label="Add a past headache" kind="quiet" onPress={() => router.push('/past')} hint="Asks which day and how bad it was" />
        </>
      )}

      {/* Below the log button: what is paid never stands between someone and writing a headache down. */}
      {settings.dailyMode && !plus && (
        <Card>
          <Muted>
            {rated
              ? 'Rating each day in one tap is part of Dimroom Plus. The ratings you already gave stay on your calendar.'
              : 'A headache most days? Log it once and leave it running: every day counts until you say it has stopped. Rating each day in one tap is part of Dimroom Plus.'}
          </Muted>
          <Button label="See Dimroom Plus" kind="quiet" onPress={() => router.push('/plus')} />
          {/* QA M1: without Plus the daily question can still be switched off, here and in Settings. */}
          <Button label="Turn off daily mode" kind="quiet" onPress={() => setSetting('dailyMode', false)} />
        </Card>
      )}

      <H2>This month</H2>
      <Stats items={[
        [month.headacheDays, `headache ${month.headacheDays === 1 ? 'day' : 'days'}`],
        [month.severeDays, `severe ${month.severeDays === 1 ? 'day' : 'days'}`],
        [month.medicineDays, `medicine ${month.medicineDays === 1 ? 'day' : 'days'}`],
      ]} />
      {limited.map(x => {
        const used = medicineDays(doses, x.id, y, m);
        return (
          <Muted key={x.id} accessibilityLabel={`${x.name}: ${used} of your ${x.limitDays} days this month`}>
            <Text style={{ color: C.text }}>{x.name}</Text>: {used} of the {x.limitDays} days a month you set
          </Muted>
        );
      })}

      {recent.length > 0 && (
        <>
          <H2>Recent</H2>
          <View>{recent.map(e => <EntryRow key={e.id} e={e} now={now} medicine={doses.some(x => x.entryId === e.id)} />)}</View>
        </>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  title: { fontFamily: F.serif, fontSize: 32, lineHeight: 40, fontWeight: '600', color: C.text, marginTop: 4 },
  gear: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  gearText: { fontFamily: F.sans, fontSize: 16, lineHeight: 21, color: C.muted },
  since: { fontFamily: F.serif, fontSize: 24, lineHeight: 30, fontWeight: '600' },
  undo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 },
  undoText: { fontFamily: F.sans, fontSize: 17, lineHeight: 22, fontWeight: '600', color: C.text, textDecorationLine: 'underline' },
});
