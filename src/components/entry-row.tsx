import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useBigText } from '@/components/ui';
import { duration, type Entry, entryDayMs, timeIsGuess } from '@/lib/model';
import { C, F, SEV, SEV_NAME, SEV_TEXT } from '@/theme';

const dayFmt = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', weekday: 'short', day: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat(undefined, { calendar: 'gregory', hour: 'numeric', minute: '2-digit' });

export function fmtDay(ms: number) { return dayFmt.format(ms); }
export function fmtTime(ms: number) { return timeFmt.format(ms); }

export function openEntry(id: string) {
  router.push({ pathname: '/entry/[id]', params: { id } });
}

/** One line of history: "Thu 2 Oct · 21:40 · 3 h" with a severity tag. Tap to see or change it. */
export function EntryRow({ e, now, medicine }: { e: Entry; now: number; medicine?: boolean }) {
  const big = useBigText();
  const what = e.kind === 'day'
    ? `${fmtDay(entryDayMs(e))} · daily rating`
    : timeIsGuess(e) ? `${fmtDay(e.startAt)} · time not known`
    : `${fmtDay(e.startAt)} · ${fmtTime(e.startAt)} · ${e.endAt === null ? `going for ${duration(now - e.startAt)}` : duration(e.endAt - e.startAt)}`;
  return (
    <Pressable onPress={() => openEntry(e.id)} style={({ pressed }) => [st.row, big && st.stacked, pressed && { backgroundColor: C.cardHigh }]}
      accessibilityRole="button" accessibilityLabel={`${what}, ${SEV_NAME[e.severity]}${medicine ? ', medicine taken' : ''}`} accessibilityHint="Opens the entry">
      <View style={{ flexShrink: 1, gap: 2 }}>
        <Text style={st.what}>{what}</Text>
        {medicine || e.notes.trim() ? <Text style={st.sub}>{[medicine && 'medicine taken', e.notes.trim() && 'note'].filter(Boolean).join(' · ')}</Text> : null}
      </View>
      <View style={[st.tag, { backgroundColor: SEV[e.severity] }]}>
        <Text style={[st.tagText, { color: SEV_TEXT[e.severity] }]}>{SEV_NAME[e.severity]}</Text>
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 12, minHeight: 52,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  what: { fontFamily: F.sans, fontSize: 16, lineHeight: 21, color: C.text, fontVariant: ['tabular-nums'] },
  sub: { fontFamily: F.sans, fontSize: 14, lineHeight: 19, color: C.muted },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 8 },
  tag: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  tagText: { fontFamily: F.sans, fontSize: 14, lineHeight: 19, fontWeight: '600' },
});
