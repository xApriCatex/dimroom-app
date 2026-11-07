// Medicines: the user's own list, each with an optional monthly limit they were given. Dimroom only counts against it.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Field, Muted, NameField, Screen, SwitchRow, useBigText } from '@/components/ui';
import { usePlus } from '@/lib/plus';
import { saveMedicine, useData } from '@/lib/store';

export default function Medicines() {
  const { medicines } = useData();
  const plus = usePlus().has;
  const big = useBigText();
  const taken = (id: string) => (name: string) => medicines.some(x => x.id !== id && x.name.trim().toLowerCase() === name.trim().toLowerCase());
  const [name, setName] = useState('');
  const add = () => {
    if (!name.trim()) return;
    saveMedicine({ name: name.trim() });
    setName('');
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Muted>Add the medicines you take for headaches. If your doctor gave you a limit (for example "no more than 10 days a month"), enter it and Dimroom will show how many days you've used this month.{plus ? '' : ' The count on Today is part of Plus.'} Changes save as you type.</Muted>
      {medicines.map(m => (
        <Card key={m.id}>
          <NameField saved={m.name} label="Medicine name" taken={taken(m.id)} save={name => saveMedicine({ ...m, name })} />
          <View style={[st.limit, big && st.stacked]}>
            <Muted style={big ? undefined : { flex: 1 }}>Days a month your doctor said (optional)</Muted>
            <Field style={{ width: 80, textAlign: 'center' }} keyboardType="number-pad" value={m.limitDays ? String(m.limitDays) : ''} placeholder="-"
              onChangeText={t => { const v = parseInt(t.replace(/\D/g, ''), 10); saveMedicine({ ...m, limitDays: v > 0 && v <= 31 ? v : null }); }}
              accessibilityLabel={`Monthly limit in days for ${m.name}`} />
          </View>
          <SwitchRow label="Show when adding medicine" value={!m.hidden} onChange={v => saveMedicine({ ...m, hidden: !v })}
            hint={m.hidden ? 'Hidden from the list only. Its doses stay in your history, totals, report and export.' : undefined} />
        </Card>
      ))}
      <Card>
        <Field placeholder="Add a medicine, e.g. Ibuprofen 400 mg" value={name} onChangeText={setName} onSubmitEditing={add} returnKeyType="done" />
        {name.trim() ? <Button label={`Add ${name.trim()}`} onPress={add} /> : null}
      </Card>
    </Screen>
  );
}

const st = StyleSheet.create({
  limit: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start' },
});
