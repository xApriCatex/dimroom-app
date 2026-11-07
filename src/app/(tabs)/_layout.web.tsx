// Browser preview only: simple bottom tabs standing in for the iPhone's native tab bar.
import { Tabs } from 'expo-router';

import { C } from '@/theme';

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarStyle: { backgroundColor: C.bg, borderTopColor: C.line },
      tabBarActiveTintColor: C.text, tabBarInactiveTintColor: C.muted, tabBarIconStyle: { display: 'none' }, tabBarLabelStyle: { fontSize: 15, lineHeight: 20, marginBottom: 14 } }}>
      <Tabs.Screen name="index" options={{ title: 'Today' }} />
      <Tabs.Screen name="calendar" options={{ title: 'Calendar' }} />
      <Tabs.Screen name="report" options={{ title: 'Report' }} />
    </Tabs>
  );
}
