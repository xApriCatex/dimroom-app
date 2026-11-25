import { DarkTheme, type ErrorBoundaryProps, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { notify } from '@/components/confirm';
import { Button, Muted } from '@/components/ui';
import { startPlus } from '@/lib/plus';
import { finishCleanup } from '@/lib/share';
import { retryPending, retryRead, useSavingIsOff } from '@/lib/store';
import { C, F } from '@/theme';

/** Rule 43dc: a screen that crashed shows this instead of a blank app. It says only what it knows. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <View style={st.over}>
      <Text style={st.title} accessibilityRole="header">Something went wrong</Text>
      <Muted>Dimroom hit a problem showing this screen.</Muted>
      <Button label="Try again" onPress={() => { void retry(); }} />
    </View>
  );
}

/** Rule 43dc: the diary on the phone couldn't be read, so saving is off. Said plainly, over everything, with Try again,
 *  instead of the app opening as if the diary were empty (it would have shown the welcome screen). */
function CouldNotOpen() {
  const again = () => {
    if (retryRead()) retryPending();
    else notify("Still couldn't open your diary", "Dimroom still can't read it from this phone's storage. Nothing has been written over it. Close Dimroom and open it again, or restart the phone.");
  };
  return (
    <View style={[StyleSheet.absoluteFill, st.over]}>
      <Text style={st.title} accessibilityRole="header">Couldn't open your diary</Text>
      <Muted>Dimroom couldn't read your diary from this phone's storage, so it isn't saving anything, to keep from writing over it.</Muted>
      <Button label="Try again" onPress={again} />
    </View>
  );
}

const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: C.bg, card: C.bg, text: C.text, border: C.line, primary: C.text } };
const pushed = { headerShown: true, headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text, headerShadowVisible: false,
  headerTitleStyle: { fontFamily: F.serif, fontWeight: '600' as const }, headerBackButtonDisplayMode: 'minimal' as const };

export default function RootLayout() {
  useEffect(() => { void startPlus(); finishCleanup(); }, []);
  const off = useSavingIsOff();
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="log"
          options={{ presentation: 'formSheet', sheetAllowedDetents: [0.62], sheetGrabberVisible: true, sheetCornerRadius: 24,
            contentStyle: { backgroundColor: C.card } }}
        />
        <Stack.Screen name="entry/[id]" options={{ presentation: 'modal', contentStyle: { backgroundColor: C.bg } }} />
        <Stack.Screen name="plus" options={{ presentation: 'modal', contentStyle: { backgroundColor: C.bg } }} />
        <Stack.Screen name="welcome" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
        <Stack.Screen name="settings" options={{ ...pushed, title: 'Settings' }} />
        <Stack.Screen name="medicines" options={{ ...pushed, title: 'Medicines' }} />
        <Stack.Screen name="tags/[type]" options={{ ...pushed, title: '' }} />
      </Stack>
      {off && <CouldNotOpen />}
    </ThemeProvider>
  );
}

const st = StyleSheet.create({
  over: { flex: 1, backgroundColor: C.bg, padding: 24, gap: 16, justifyContent: 'center' },
  title: { fontFamily: F.serif, fontSize: 26, lineHeight: 32, fontWeight: '600', color: C.text },
});
