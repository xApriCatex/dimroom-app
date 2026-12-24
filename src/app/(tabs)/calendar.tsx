// Calendar: each day shaded by its worst headache; tap a day to see what was logged.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { EntryRow, openEntry } from '@/components/entry-row';
import { Button, Chip, Chips, H2, HEADING_MAX, Muted, Screen, stateA11y, tap, Title } from '@/components/ui';
import { lookedAt } from '@/lib/just-over';
import { dailyRating, dateKey, daySeverities, EARLIEST, entriesOn, FIRST_DAY, monthGrid, monthSummary, pastAttackTimes } from '@/lib/model';
import { plusNow, usePlus } from '@/lib/plus';
import { getData, rateDay, startAttack, useData, useNow } from '@/lib/store';
import { C, F, SEV, SEV_NAME, SEV_TEXT } from '@/theme';

const monthFmt = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', month: 'long', year: 'numeric' });
const dayFmt = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', weekday: 'long', day: 'numeric', month: 'long' });
const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export default function Calendar() {
  const { entries, doses, settings } = useData();
  const plus = usePlus();
  const now = useNow();
  const today = dateKey(now);
  const [ym, setYm] = useState(() => { const d = new Date(now); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [picked, setPicked] = useState(today);
  const sev = daySeverities(entries, now);
  const medDays = new Set(doses.map(x => dateKey(x.takenAt)));
  const sum = monthSummary(entries, ym.y, ym.m, now, doses);
  const shift = (n: number) => { tap(); setYm(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; }); };
  const isFuture = new Date(ym.y, ym.m + 1, 1).getTime() > now; // no paging past the current month
  // 42s: no paging before January 1990, the first month new entries may have, or before the oldest thing kept, if older
  // (an attack 1.0 let someone date earlier; Codex read of 1.0.1, finding 2), so every entry stays reachable.
  const oldest = new Date(entries.reduce((a, e) => Number.isFinite(e.startAt) ? Math.min(a, e.startAt) : a, doses.reduce((a, x) => Number.isFinite(x.takenAt) ? Math.min(a, x.takenAt) : a, EARLIEST)));
  const isFirst = ym.y * 12 + ym.m <= oldest.getFullYear() * 12 + oldest.getMonth();
  const canLog = picked <= today && picked >= FIRST_DAY;
  const pickedEntries = entriesOn(entries, picked, now);
  const [py, pm, pd] = picked.split('-').map(Number);

  return (
    <Screen>
      <Title>Calendar</Title>
      <View style={st.head}>
        <Pressable onPress={() => shift(-1)} disabled={isFirst} accessibilityRole="button" accessibilityLabel="Previous month" {...stateA11y({ disabled: isFirst })} style={[st.arrow, isFirst && { opacity: 0.3 }]} hitSlop={8}>
          <Text style={st.arrowText} maxFontSizeMultiplier={1}>‹</Text>
        </Pressable>
        <View style={{ alignItems: 'center', flex: 1 }}>
          <Text style={st.month} accessibilityRole="header" maxFontSizeMultiplier={HEADING_MAX}>{monthFmt.format(new Date(ym.y, ym.m, 1))}</Text>
          <Muted>{sum.headacheDays} headache {sum.headacheDays === 1 ? 'day' : 'days'} · {sum.severeDays} severe</Muted>
        </View>
        <Pressable onPress={() => shift(1)} disabled={isFuture} accessibilityRole="button" accessibilityLabel="Next month" {...stateA11y({ disabled: isFuture })} style={[st.arrow, isFuture && { opacity: 0.3 }]} hitSlop={8}>
          <Text style={st.arrowText} maxFontSizeMultiplier={1}>›</Text>
        </Pressable>
      </View>

      <View style={st.grid}>
        <View style={st.week}>{WEEK.map((w, i) => <Text key={i} style={st.wd} maxFontSizeMultiplier={1.3}>{w}</Text>)}</View>
        {monthGrid(ym.y, ym.m).map((week, i) => (
          <View key={i} style={st.week}>
            {week.map((k, j) => {
              if (!k) return <View key={j} style={st.cell} />;
              const s = sev.get(k) ?? 0;
              const day = Number(k.slice(8));
              return (
                <Pressable
                  key={j}
                  onPress={() => { tap(); setPicked(k); }}
                  accessibilityRole="button"
                  {...stateA11y({ selected: k === picked })}
                  accessibilityLabel={`${dayFmt.format(new Date(ym.y, ym.m, day))}, ${s ? SEV_NAME[s] : 'no headache logged'}${medDays.has(k) ? ', medicine taken' : ''}`}
                  style={[st.cell, st.day, s ? { backgroundColor: SEV[s] } : st.empty, k === today && st.today, k === picked && st.picked]}>
                  <Text style={[st.dayText, { color: k > today ? C.faint : SEV_TEXT[s] }]} maxFontSizeMultiplier={1.3}>{day}</Text>
                  {medDays.has(k) && <View style={[st.dot, { backgroundColor: s === 3 ? '#0f1115' : C.text }]} />}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <View style={st.legend}>
        {[1, 2, 3].map(s => (
          <View key={s} style={st.legendItem}><View style={[st.swatch, { backgroundColor: SEV[s] }]} /><Muted>{SEV_NAME[s]}</Muted></View>
        ))}
        <View style={st.legendItem}><View style={[st.dot, { position: 'relative', bottom: 0, backgroundColor: C.text }]} /><Muted>Medicine</Muted></View>
      </View>

      <H2>{dayFmt.format(new Date(py, pm - 1, pd))}</H2>
      {settings.dailyMode && (canLog || (picked <= today && dailyRating(entries, picked))) && (plus.has || dailyRating(entries, picked)) && (
        <Chips>
          {[0, 1, 2, 3].map(s => (
            <Chip key={s} flex label={SEV_NAME[s]} on={dailyRating(entries, picked)?.severity === s} bg={s ? SEV[s] : C.accent} color={s ? SEV_TEXT[s] : C.accentText}
              onPress={() => { if (plusNow() || dailyRating(getData().entries, picked)) rateDay(picked, s); }} />
          ))}
        </Chips>
      )}
      {pickedEntries.length
        ? <View>{pickedEntries.map(e => <EntryRow key={e.id} e={e} now={now} medicine={doses.some(x => x.entryId === e.id)} />)}</View>
        : <Muted>Nothing logged on this day.</Muted>}
      {canLog && (
        <Button label="Add a headache on this day" kind="quiet" onPress={() => {
          const { id } = startAttack(2, ...pastAttackTimes(picked, Date.now())); // the time at the tap (QA C1 class)
          lookedAt(id); // its own page opens next, with the times on top
          openEntry(id);
        }} />
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: C.card },
  arrowText: { fontSize: 28, color: C.text, lineHeight: 30 },
  month: { fontFamily: F.serif, fontSize: 21, lineHeight: 27, fontWeight: '600', color: C.text },
  grid: { gap: 6 },
  week: { flexDirection: 'row', gap: 6 },
  wd: { flex: 1, textAlign: 'center', color: C.faint, fontFamily: F.sans, fontSize: 13, lineHeight: 17 },
  cell: { flex: 1, aspectRatio: 1 },
  day: { borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
  empty: { backgroundColor: 'transparent', borderColor: C.line, borderWidth: 1 },
  today: { borderStyle: 'dashed', borderColor: C.muted, borderWidth: 2 },
  picked: { borderStyle: 'solid', borderColor: C.text, borderWidth: 2 },
  dayText: { fontFamily: F.sans, fontSize: 16, lineHeight: 21, fontWeight: '600', fontVariant: ['tabular-nums'] },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6, justifyContent: 'center' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 14, height: 14, borderRadius: 4 },
  dot: { position: 'absolute', bottom: 5, width: 5, height: 5, borderRadius: 3 },
});
