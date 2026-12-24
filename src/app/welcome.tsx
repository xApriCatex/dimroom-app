// First run: a headache now goes straight to "How bad is it?", with nothing to set up first. Otherwise one question to
// set the mode, then optional medicines. Skippable; no account.
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { HowBad } from '@/components/how-bad';
import { Body, Button, Card, Field, Muted, Screen, Title } from '@/components/ui';
import { saveMedicine, setSetting, startAttack, together, useData } from '@/lib/store';

export default function Welcome() {
  const { medicines } = useData();
  const [step, setStep] = useState<1 | 2 | 'now'>(1);
  const [name, setName] = useState('');

  const choose = (daily: boolean) => { setSetting('dailyMode', daily); setStep(2); };
  const add = () => { if (name.trim()) { saveMedicine({ name: name.trim() }); setName(''); } };
  const finish = () => { setSetting('onboarded', true); router.replace('/'); };
  // Saved together, so closing the app right after the tap never brings the welcome back over a headache already logged.
  const logNow = (severity: number) => { together(() => { startAttack(severity); setSetting('onboarded', true); }); router.replace('/'); };

  if (step === 'now') {
    return (
      <Screen edges={['top', 'left', 'right', 'bottom']}>
        <View style={{ height: 24 }} />
        <HowBad title="How bad is it?" note="Starts now. You can change the time and add details later." hint="Saves the headache starting now" wait onPick={logNow} />
        <Button label="Back" kind="quiet" onPress={() => setStep(1)} />
      </Screen>
    );
  }

  return (
    <Screen edges={['top', 'left', 'right', 'bottom']}>
      <View style={{ height: 24 }} />
      <Title>{step === 1 ? 'Welcome to Dimroom' : 'Your medicines'}</Title>
      {step === 1 ? (
        <>
          <Body>A calm diary for headaches and migraine. No account, and your diary is kept on this phone, not on a server.</Body>
          <Button label="I have a headache now" big onPress={() => setStep('now')} hint="Then choose how bad it is. No questions first." />
          <Card style={{ gap: 12 }}>
            <Body style={{ fontWeight: '600' }}>Do you get headache attacks, a daily headache, or both?</Body>
            <Button label="Attacks that start and stop" kind="quiet" onPress={() => choose(false)} />
            <Button label="A headache most days" kind="quiet" onPress={() => choose(true)} />
            <Button label="Both" kind="quiet" onPress={() => choose(true)} />
            <Muted>Logging headaches is free. Daily ratings are part of Dimroom Plus.</Muted>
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
