// What Today shows right after a headache was written down: that it is saved, how long it lasted, and one tap to put the
// time right. A headache left running overnight would otherwise go into the diary, and to the doctor, as far too long.
import { useEffect } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text } from 'react-native';

import { fmtDay, fmtTime, openEntry } from '@/components/entry-row';
import { Body, Button, Card, HEADING_MAX, Muted, useSettled } from '@/components/ui';
import { lookedAt, notStopped } from '@/lib/just-over';
import { duration, type Entry } from '@/lib/model';
import { C, F, SEV_NAME } from '@/theme';

export function JustOverCard({ e, endAt, guessed, saved }: { e: Entry; endAt: number; guessed: boolean; saved: boolean }) {
  const settled = useSettled();
  const title = !saved ? 'Noted, not saved yet' : guessed ? `Saved for ${fmtDay(e.startAt)}` : `Saved. It lasted ${duration(endAt - e.startAt)}.`;
  useEffect(() => { if (Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility(title); }, [title]);
  return (
    <Card style={{ gap: 12 }}>
      <Body style={st.title} maxFontSizeMultiplier={HEADING_MAX}>{title}</Body>
      <Muted>
        {guessed
          ? `${SEV_NAME[e.severity]}. The time is a guess, ${fmtTime(e.startAt)} to ${fmtTime(endAt)}: set the real one if you remember it.`
          : `${SEV_NAME[e.severity]}, ended ${fmtTime(endAt)}. It's on your calendar. If it stopped earlier than that, change the time.`}
      </Muted>
      <Button label={guessed ? 'Set the time or add details' : 'Change the time or add details'} kind="quiet"
        onPress={() => { if (settled()) { lookedAt(e.id); openEntry(e.id); } }} />
      {!guessed && (
        <Pressable onPress={() => { if (settled()) notStopped(e.id); }} accessibilityRole="button" hitSlop={8}>
          <Text style={st.link}>It hasn't stopped yet</Text>
        </Pressable>
      )}
    </Card>
  );
}

const st = StyleSheet.create({
  title: { fontFamily: F.serif, fontSize: 24, lineHeight: 30, fontWeight: '600' },
  link: { fontFamily: F.sans, fontSize: 16, lineHeight: 21, color: C.muted, textDecorationLine: 'underline', paddingVertical: 6 },
});
