// Medicines: the user's own list, each with an optional monthly limit they were given. Dimroom only counts against it.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, Field, Muted, Screen, SwitchRow } from '@/components/ui';
import { usePlus } from '@/lib/plus';
import type { Medicine } from '@/lib/model';
import { saveMedicine, useData } from '@/lib/store';

/** Renaming keeps what is typed on screen, but a cleared name is never saved: leaving the box brings the old one back. */
function NameField({ medicine }: { medicine: Medicine }) {
  const [text, setText] = useState(medicine.name);
  return (
    <Field value={text} accessibilityLabel="Medicine name"
      onChangeText={t => { setText(t); if (t.trim()) saveMedicine({ ...medicine, name: t }); }}
      onBlur={() => { if (!text.trim()) setText(medicine.name); }} />
  );
}

export default function Medicines() {
  const { medicines } = useData();
  const plus = usePlus().has;
  const [name, setName] = useState('');
  const add = () => {
    if (!name.trim()) return;
    saveMedicine({ name: name.trim() });
    setName('');
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Muted>Add the medicines you take for headaches. If your doctor gave you a limit (for example "no more than 10 days a month"), enter it and Dimroom will show how many days you've used this month.{plus ? '' : ' The count on Today is part of Plus.'}</Muted>
      {medicines.map(m => (
        <Card key={m.id}>
          <NameField medicine={m} />
          <View style={st.limit}>
            <Muted style={{ flex: 1 }}>Days a month your doctor said (optional)</Muted>
            <Field style={{ width: 80, textAlign: 'center' }} keyboardType="number-pad" value={m.limitDays ? String(m.limitDays) : ''} placeholder="-"
              onChangeText={t => { const v = parseInt(t.replace(/\D/g, ''), 10); saveMedicine({ ...m, limitDays: v > 0 && v <= 31 ? v : null }); }}
              accessibilityLabel={`Monthly limit in days for ${m.name}`} />
          </View>
          <SwitchRow label="Show when adding medicine" value={!m.hidden} onChange={v => saveMedicine({ ...m, hidden: !v })} />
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
});
