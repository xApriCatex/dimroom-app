// The second tap: how bad is it? Saving closes the sheet straight away.
import { router } from 'expo-router';
import { useRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, HEADING_MAX, Muted, SaveWarning } from '@/components/ui';
import { startAttack } from '@/lib/store';
import { C, F, SEV, SEV_NAME, SEV_TEXT } from '@/theme';

export default function Log() {
  const saved = useRef(false);
  const save = (s: number) => {
    if (saved.current) return; // a shaky double tap mid-attack saves one headache, not two
    saved.current = true;
    startAttack(s);
    router.back();
  };
  return (
    <ScrollView style={st.sheet} contentContainerStyle={st.wrap}>
      <SaveWarning />
      <Text style={st.q} accessibilityRole="header" maxFontSizeMultiplier={HEADING_MAX}>How bad is it?</Text>
      <View style={{ gap: 12 }}>
        {[1, 2, 3].map(s => (
          <Button key={s} label={SEV_NAME[s]} big bg={SEV[s]} color={SEV_TEXT[s]} onPress={() => save(s)} hint="Saves the headache starting now" />
        ))}
      </View>
      <Muted style={{ textAlign: 'center' }}>Starts now. You can change the time and add details later.</Muted>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: C.card },
  wrap: { padding: 24, paddingTop: 32, gap: 20 },
  q: { fontFamily: F.serif, fontSize: 26, lineHeight: 32, fontWeight: '600', color: C.text },
});
