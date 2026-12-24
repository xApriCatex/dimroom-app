// A headache that is already over: which day, how bad, saved. For someone who opens Dimroom with no headache right now.
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { fmtDay } from '@/components/entry-row';
import { HowBad } from '@/components/how-bad';
import { Button, HEADING_MAX, Muted, SaveWarning, useSettled } from '@/components/ui';
import { addPastHeadache } from '@/lib/just-over';
import { dateKey, noonOf } from '@/lib/model';
import { useNow } from '@/lib/store';
import { C, F } from '@/theme';

export default function Past() {
  const now = useNow();
  const settled = useSettled();
  const [day, setDay] = useState<{ key: string; label: string } | null>(null);
  const today = new Date(now);
  const days = [0, 1, 2, 3].map(n => {
    const key = dateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - n, 12).getTime());
    return { key, label: n === 0 ? 'Earlier today' : n === 1 ? `Yesterday, ${fmtDay(noonOf(key))}` : fmtDay(noonOf(key)) };
  });
  return (
    <ScrollView style={st.sheet} contentContainerStyle={st.wrap}>
      <SaveWarning />
      {day ? (
        <HowBad title="How bad was it?" note={`${day.label}. Dimroom guesses the time; you can set the real one next.`} hint="Saves this past headache" wait
          onPick={s => { addPastHeadache(s, day.key); router.back(); }} />
      ) : (
        <>
          <Text style={st.q} accessibilityRole="header" maxFontSizeMultiplier={HEADING_MAX}>Which day was it?</Text>
          <View style={{ gap: 12 }}>
            {/* The day saved is the one the button showed, also when midnight passes before the tap (43dm). */}
            {days.map(x => <Button key={x.key} label={x.label} kind="quiet" onPress={() => { if (settled()) setDay(x); }} />)}
          </View>
          <Muted style={{ textAlign: 'center' }}>Longer ago? Tap its day on the Calendar.</Muted>
        </>
      )}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: C.card },
  wrap: { padding: 24, paddingTop: 32, gap: 20 },
  q: { fontFamily: F.serif, fontSize: 26, lineHeight: 32, fontWeight: '600', color: C.text },
});
