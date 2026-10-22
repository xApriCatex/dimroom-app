// Symptoms or possible triggers: rename, hide, or add your own.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Button, Card, Field, Group, Muted, Screen, SwitchRow } from '@/components/ui';
import { saveTag, useData } from '@/lib/store';

export default function Tags() {
  const { type } = useLocalSearchParams<{ type: 'symptom' | 'trigger' }>();
  const { tags } = useData();
  const [label, setLabel] = useState('');
  const mine = tags.filter(t => t.type === type);
  const add = () => {
    if (!label.trim()) return;
    saveTag({ type, label: label.trim() });
    setLabel('');
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: type === 'symptom' ? 'Symptoms' : 'Possible triggers' }} />
      <Muted>Switch off the ones that don't apply to you. Entries that already use them keep them.</Muted>
      <Group>
        {mine.map(t => <SwitchRow key={t.id} label={t.label} value={!t.hidden} onChange={v => saveTag({ ...t, hidden: !v })} />)}
      </Group>
      <Card>
        <Field placeholder={type === 'symptom' ? 'Add a symptom, e.g. Tinnitus' : 'Add a trigger, e.g. Bright light'} value={label}
          onChangeText={setLabel} onSubmitEditing={add} returnKeyType="done" />
        {label.trim() ? <Button label={`Add ${label.trim()}`} onPress={add} /> : null}
      </Card>
    </Screen>
  );
}
