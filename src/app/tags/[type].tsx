// Symptoms or possible triggers: rename, hide, or add your own.
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Button, Card, Field, Group, Muted, NameField, NotFound, Screen, SwitchRow } from '@/components/ui';
import { isTagType } from '@/lib/model';
import { saveTag, useData } from '@/lib/store';

export default function Tags() {
  const { type } = useLocalSearchParams<{ type: string }>();
  const { tags } = useData();
  const [label, setLabel] = useState('');
  const [renaming, setRenaming] = useState(false);
  if (!isTagType(type)) return <NotFound message="This list doesn't exist. Symptoms and possible triggers are in Settings." />;

  const mine = tags.filter(t => t.type === type);
  const taken = (id: string) => (name: string) => mine.some(x => x.id !== id && x.label.trim().toLowerCase() === name.trim().toLowerCase());
  const add = () => {
    if (!label.trim()) return;
    saveTag({ type, label: label.trim() });
    setLabel('');
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: type === 'symptom' ? 'Symptoms' : 'Possible triggers' }} />
      <Muted>
        {renaming
          ? 'Type a new name. It saves as you type, and entries that use it show the new name.'
          : "Switch off the ones that don't apply to you. Entries that already use them keep them."}
      </Muted>
      {renaming ? (
        mine.map(t => <NameField key={t.id} saved={t.label} label={`Name for ${t.label}`} taken={taken(t.id)} save={name => saveTag({ ...t, label: name })} />)
      ) : (
        <Group>
          {mine.map(t => <SwitchRow key={t.id} label={t.label} value={!t.hidden} onChange={v => saveTag({ ...t, hidden: !v })} />)}
        </Group>
      )}
      <Button label={renaming ? 'Done renaming' : 'Rename'} kind="quiet" onPress={() => setRenaming(!renaming)} />
      {!renaming && (
        <Card>
          <Field placeholder={type === 'symptom' ? 'Add a symptom, e.g. Tinnitus' : 'Add a trigger, e.g. Bright light'} value={label}
            onChangeText={setLabel} onSubmitEditing={add} returnKeyType="done" />
          {label.trim() ? <Button label={`Add ${label.trim()}`} onPress={add} /> : null}
        </Card>
      )}
    </Screen>
  );
}
