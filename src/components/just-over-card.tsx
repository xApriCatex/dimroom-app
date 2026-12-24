// What Today shows right after a headache was written down: that it is saved, how long it lasted, and one tap to put the
// time right. A headache left running overnight would otherwise go into the diary, and to the doctor, as far too long.
import { useEffect } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text } from 'react-native';

import { fmtDay, fmtTime, openEntry } from '@/components/entry-row';
import { Body, Button, Card, HEADING_MAX, Muted } from '@/components/ui';
import { justMoved, type JustOver, notStopped } from '@/lib/just-over';
import { duration, type Entry, timeIsGuess } from '@/lib/model';
import { C, F, SEV_NAME } from '@/theme';

export function JustOverCard({ e, endAt, state, saved }: { e: Entry; endAt: number; state: JustOver['state']; saved: boolean }) {
  const guessed = timeIsGuess(e);
  const title = !saved ? 'Noted, not saved yet' : guessed ? `Saved for ${fmtDay(e.startAt)}` : `Saved. It lasted ${duration(endAt - e.startAt)}.`;
  useEffect(() => { if (Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility(title); }, [title]);
  return (
    <Card style={{ gap: 12 }}>
      <Body style={st.title} maxFontSizeMultiplier={HEADING_MAX}>{title}</Body>
      <Muted>
        {SEV_NAME[e.severity]}{
          guessed ? `. The time is not known: ${fmtTime(e.startAt)} to ${fmtTime(endAt)} is Dimroom's guess. Set the real one if you remember it; if not, leave it as it is.`
          : state === 'stopped' ? `, ended ${fmtTime(endAt)}. It's on your calendar. If it stopped earlier than that, change the time.`
          : `. It's on your calendar.`}
      </Muted>
      <Button label={guessed ? 'Set the time or add details' : 'Change the time or add details'} kind="quiet"
        onPress={() => { if (justMoved()) return false; openEntry(e.id); }} />
      {state === 'stopped' && (
        <Pressable onPress={() => notStopped(e.id)} accessibilityRole="button" hitSlop={8}>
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
