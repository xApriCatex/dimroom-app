// Today: log a headache in two taps, or see and end the one that's running. Rate the day in daily mode.
import { Redirect, router, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { EntryRow, fmtDay, fmtTime, openEntry } from '@/components/entry-row';
import { Body, Button, Card, Chip, Chips, H2, HEADING_MAX, Muted, Screen, Stats } from '@/components/ui';
import { dailyRating, dateKey, duration, medicineDays, monthSummary, ongoing } from '@/lib/model';
import { plusNow, usePlus } from '@/lib/plus';
import { askIfCalm, rateDue } from '@/lib/rate';
import { endAttack, getData, isSaved, rateToday, retryPending, setSetting, undoDelete, updateEntry, useData, useNow, useRecentlyDeleted, useSavingIsOff, useUnsaved } from '@/lib/store';
import { C, F, SEV, SEV_NAME, SEV_TEXT } from '@/theme';

const headFmt = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', weekday: 'long', day: 'numeric', month: 'long' });

export default function Today() {
  const d = useData();
  const now = useNow(1000 * 5);
  const plus = usePlus().has;
  const deleted = useRecentlyDeleted(now);
  const off = useSavingIsOff();
  const unsaved = useUnsaved();
  // Rule 41l: VoiceOver ignores live regions and role="alert", so the Undo card and the not-saved warning are spoken when
  // they appear (once per delete, and once each time saving starts failing).
  const deletedAt = deleted?.at;
  const failing = unsaved.size > 0;
  useEffect(() => { if (deletedAt && Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility('Entry deleted. Undo is available.'); }, [deletedAt]);
  useEffect(() => {
    if (failing && Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility("A change is not saved yet: this phone's storage refused it. Dimroom keeps trying.");
  }, [failing]);
  // Apple's rating prompt, only at a calm moment (src/lib/rate.ts); `due` changes only when a new count is reached.
  const due = d.settings.onboarded && !off && !failing ? rateDue(d, now).join() : '';
  const focused = useRef(false);
  useFocusEffect(useCallback(() => { focused.current = true; return () => { focused.current = false; }; }, []));
  useEffect(() => {
    if (!due) return;
    let live = true;
    void askIfCalm(getData, asked => { try { setSetting('rateAsked', asked); return isSaved('setting:rateAsked'); } catch { return false; } },
      Date.now, () => live && focused.current);
    return () => { live = false; };
  }, [due]);
  // A diary that couldn't be read is not a new one (rule 43dc): the root shows could-not-open instead of setup.
  if (!d.settings.onboarded && !off) return <Redirect href="/welcome" />;

  const { entries, doses, medicines, settings } = d;
  const live = ongoing(entries);
  const date = new Date(now);
  const y = date.getFullYear(), m = date.getMonth();
  const month = monthSummary(entries, y, m, now, doses);
  const todayKey = dateKey(now);
  const rating = dailyRating(entries, todayKey);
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
          <Pressable onPress={undoDelete} accessibilityRole="button" hitSlop={10}><Text style={st.undoText}>Undo</Text></Pressable>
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

      {settings.dailyMode && !plus && (
        <Card>
          <Muted>Rating each day in one tap is part of Dimroom Plus. The ratings you already gave stay on your calendar.</Muted>
          <Button label="See Dimroom Plus" kind="quiet" onPress={() => router.push('/plus')} />
          {/* QA M1: without Plus the daily question can still be switched off, here and in Settings. */}
          <Button label="Turn off daily mode" kind="quiet" onPress={() => setSetting('dailyMode', false)} />
        </Card>
      )}

      {unsaved.size > 0 && (
        <Card>
          {/* no-announce: spoken by the effect above in its own words, once when saving starts failing; a count read aloud would go stale */}
          <Muted style={{ color: C.text }} accessibilityRole="alert" accessibilityLiveRegion="polite">
            {unsaved.size === 1 ? '1 change is' : `${unsaved.size} changes are`} not saved yet: this phone's storage refused it. Dimroom keeps trying. Freeing some space on the phone helps.
          </Muted>
          {/* Re-read #1: a way to try now, after freeing space, instead of waiting for the next half-minute try. */}
          <Button label="Try saving again" kind="quiet" onPress={() => { retryPending(); }} />
        </Card>
      )}

      {live ? (
        <Card style={{ gap: 14 }}>
          <Body style={st.since} maxFontSizeMultiplier={HEADING_MAX}>{off || unsaved.has(`entry:${live.id}`) ? 'Headache noted, not saved yet · still going' : 'Headache saved · still going'}</Body>
          <Muted>Started {dateKey(live.startAt) === todayKey ? '' : `${fmtDay(live.startAt)}, `}{fmtTime(live.startAt)}, {duration(now - live.startAt)} so far. Tap below when it stops.</Muted>
          <Chips>
            {[1, 2, 3].map(s => (
              <Chip key={s} flex label={SEV_NAME[s]} on={live.severity === s} bg={SEV[s]} color={SEV_TEXT[s]} onPress={() => updateEntry(live.id, { severity: s })} />
            ))}
          </Chips>
          <Button label="My headache has stopped" big onPress={() => endAttack(live.id)} hint="Records the end time as now" />
          <Button label="Add medicine, symptoms or notes" kind="quiet" onPress={() => openEntry(live.id)} />
        </Card>
      ) : (
        <Button label="Log a headache" big onPress={() => router.push('/log')} hint="Then choose how bad it is" />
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
      {entries.length === 0 && <Muted>Nothing logged yet. When a headache starts, tap the button above; you can add details later.</Muted>}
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
