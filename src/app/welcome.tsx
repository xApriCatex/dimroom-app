// First run: one question to set the mode, then optional medicines. Skippable; no account.
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Body, Button, Card, Field, Muted, Screen, Title } from '@/components/ui';
import { saveMedicine, setSetting, useData } from '@/lib/store';

export default function Welcome() {
  const { medicines } = useData();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');

  const choose = (daily: boolean) => { setSetting('dailyMode', daily); setStep(2); };
  const add = () => { if (name.trim()) { saveMedicine({ name: name.trim() }); setName(''); } };
  const finish = () => { setSetting('onboarded', true); router.replace('/'); };

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <View style={{ height: 24 }} />
      <Title>{step === 1 ? 'Welcome to Dimroom' : 'Your medicines'}</Title>
      {step === 1 ? (
        <>
          <Body>A calm diary for headaches and migraine. No account, and your diary is kept on this phone, not on a server.</Body>
          <Card style={{ gap: 12 }}>
            <Body style={{ fontWeight: '600' }}>Do you get headache attacks, a daily headache, or both?</Body>
            <Button label="Attacks that start and stop" onPress={() => choose(false)} />
            <Button label="A headache most days" onPress={() => choose(true)} />
            <Button label="Both" onPress={() => choose(true)} />
            <Muted>Daily ratings are part of Dimroom Plus.</Muted>
          </Card>
          <Muted>You can change this any time in Settings. Dimroom is a diary, not medical advice.</Muted>
        </>
      ) : (
        <>
          <Body>Add what you take for headaches, so it's ready to pick when you log a headache. You can skip this.</Body>
          {medicines.map(m => <Muted key={m.id}>· {m.name}</Muted>)}
          <Field testID="welcome-medicine" placeholder="e.g. Ibuprofen 400 mg" value={name} onChangeText={setName} onSubmitEditing={add} returnKeyType="done" />
          {name.trim() ? <Button label={`Add ${name.trim()}`} kind="quiet" onPress={add} /> : null}
          <Button label={medicines.length ? 'Done' : 'Skip for now'} big onPress={finish} />
        </>
      )}
    </Screen>
  );
}
