// Dimroom Plus: what it adds, the two plans with Apple's prices, restore, and the small print Apple asks for.
import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { notify } from '@/components/confirm';
import { Body, Button, Card, Muted, Screen, Title } from '@/components/ui';
import { PERIOD, SITE } from '@/lib/plus-common';
import { buyPlus, checkAgain, loadOffers, manageSubscription, restorePlus, usePlus } from '@/lib/plus';
import { C, F } from '@/theme';

const TERMS = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

const FEATURES: [string, string][] = [
  ['Doctor report', 'A PDF summary of your headache days, calendar, medicines and notes.'],
  ['Daily mode', "Rate each day in one tap, for headaches that don't start and stop."],
  ['Medicine limits', "See how many of your doctor's days a month you've used."],
];

export default function Plus() {
  const p = usePlus();
  // QA H8: prices are asked for again each time this screen opens, so a changed or withdrawn plan is not shown.
  useFocusEffect(useCallback(() => { void loadOffers(); }, []));

  const restore = async () => {
    const r = await restorePlus();
    if (r === 'busy') return; // a Restore already out answers for both taps
    if (r === 'plus') notify('Plus is on', 'Your subscription has been restored.');
    else if (r === 'failed') notify('Could not reach the App Store', 'Check your connection, then tap Restore purchases again.');
    else notify('Nothing to restore', 'No Dimroom Plus subscription was found for this Apple Account.');
  };

  if (p.status === 'plus' || p.status === 'open') {
    return (
      <Screen>
        <Title>Dimroom Plus</Title>
        <Body>{p.status === 'plus' ? 'Plus is on. Thank you for supporting Dimroom.' : 'Everything is unlocked in this preview.'}</Body>
        {FEATURES.map(([name]) => <Muted key={name}>✓ {name}</Muted>)}
        {p.status === 'plus' && <Button label="Manage subscription" kind="quiet" onPress={manageSubscription} />}
        <Button label="Done" onPress={() => router.back()} />
        <Links />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>Dimroom Plus</Title>
      {p.checkError && (
        <Card>
          <Body accessibilityRole="alert">{p.checkError}</Body>
          <Button label="Check again" kind="quiet" onPress={checkAgain} />
        </Card>
      )}
      <View style={{ gap: 12 }}>
        {FEATURES.map(([name, what]) => (
          <View key={name} style={{ gap: 2 }}>
            <Body style={{ fontWeight: '600' }}>{name}</Body>
            <Muted>{what}</Muted>
          </View>
        ))}
      </View>
      <Card>
        <Body>Logging, your history, the calendar and spreadsheet export stay free, always.</Body>
      </Card>

      {p.loadingOffers ? (
        <Muted style={{ textAlign: 'center' }}>Getting prices from the App Store…</Muted>
      ) : (
        p.offers.map((o, i) => (
          <Button key={o.id} big={i === 0} kind={i === 0 ? 'primary' : 'quiet'} label={`${o.price} ${PERIOD[o.id]}`} busy={p.busy || p.waiting}
            hint={`Subscribe to Dimroom Plus for ${o.price} ${PERIOD[o.id]}`} onPress={() => buyPlus(o.id)} />
        ))
      )}
      {p.waiting && <Muted style={{ textAlign: 'center' }}>Waiting for your family to approve the purchase.</Muted>}
      {p.busy && <Muted style={{ textAlign: 'center' }}>Waiting for the App Store…</Muted>}
      {p.error && (
        <>
          <Muted style={{ textAlign: 'center', color: C.danger }}>{p.error}</Muted>
          <Button label="Try again" kind="quiet" onPress={loadOffers} />
        </>
      )}

      <Muted>
        Plus renews automatically at the price shown until you cancel. Payment is charged to your Apple Account when you confirm. Cancel any time
        in your Apple Account settings, at least 24 hours before the end of the current period.
      </Muted>
      <Button label="Restore purchases" kind="quiet" onPress={restore} />
      <Links />
    </Screen>
  );
}

// Codex read of 1.0.1, finding 11: the terms and privacy links are on the screen whether or not Plus is on.
function Links() {
  return (
    <View style={st.links}>
      <Text style={st.link} accessibilityRole="link" onPress={() => Linking.openURL(TERMS)}>Terms of Use</Text>
      <Text style={st.link} accessibilityRole="link" onPress={() => Linking.openURL(SITE + 'privacy.html')}>Privacy Policy</Text>
    </View>
  );
}

const st = StyleSheet.create({
  links: { flexDirection: 'row', justifyContent: 'center', gap: 24 },
  link: { fontFamily: F.sans, fontSize: 15, lineHeight: 21, color: C.muted, textDecorationLine: 'underline', paddingVertical: 10 },
});
