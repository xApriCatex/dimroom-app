// "How bad is it?": three big buttons, one tap. Used by the log sheet, the welcome screen and a past headache.
import { useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, HEADING_MAX, Muted, useSettled } from '@/components/ui';
import { C, F, SEV, SEV_NAME, SEV_TEXT } from '@/theme';

/** `wait`: the buttons appear where a finger has just tapped, so the second half of a shaky double tap is ignored, without
 *  the buzz that means saved. */
export function HowBad({ title, note, hint, wait, onPick }: { title: string; note: string; hint: string; wait?: boolean; onPick: (severity: number) => void }) {
  const picked = useRef(false);
  const settled = useSettled();
  const pick = (s: number) => {
    if (picked.current || (wait && !settled())) return false; // a shaky double tap mid-attack saves one headache, not two
    picked.current = true;
    onPick(s);
  };
  return (
    <>
      <Text style={st.q} accessibilityRole="header" maxFontSizeMultiplier={HEADING_MAX}>{title}</Text>
      <View style={{ gap: 12 }}>
        {[1, 2, 3].map(s => (
          <Button key={s} label={SEV_NAME[s]} big bg={SEV[s]} color={SEV_TEXT[s]} onPress={() => pick(s)} hint={hint} />
        ))}
      </View>
      <Muted style={{ textAlign: 'center' }}>{note}</Muted>
    </>
  );
}

const st = StyleSheet.create({
  q: { fontFamily: F.serif, fontSize: 26, lineHeight: 32, fontWeight: '600', color: C.text },
});
