import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { startPlus } from '@/lib/plus';
import { finishCleanup } from '@/lib/share';
import { C, F } from '@/theme';

const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: C.bg, card: C.bg, text: C.text, border: C.line, primary: C.text } };
const pushed = { headerShown: true, headerStyle: { backgroundColor: C.bg }, headerTintColor: C.text, headerShadowVisible: false,
  headerTitleStyle: { fontFamily: F.serif, fontWeight: '600' as const }, headerBackButtonDisplayMode: 'minimal' as const };

export default function RootLayout() {
  useEffect(() => { void startPlus(); finishCleanup(); }, []);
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
    </ThemeProvider>
  );
}
