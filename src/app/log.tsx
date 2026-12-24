// The second tap: how bad is it? Saving closes the sheet straight away.
import { router } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';

import { HowBad } from '@/components/how-bad';
import { SaveWarning } from '@/components/ui';
import { startAttack } from '@/lib/store';
import { C } from '@/theme';

export default function Log() {
  return (
    <ScrollView style={st.sheet} contentContainerStyle={st.wrap}>
      <SaveWarning />
      <HowBad title="How bad is it?" note="Starts now. You can change the time and add details later." hint="Saves the headache starting now"
        onPick={s => { startAttack(s); router.back(); }} />
    </ScrollView>
  );
}

const st = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: C.card },
  wrap: { padding: 24, paddingTop: 32, gap: 20 },
});
