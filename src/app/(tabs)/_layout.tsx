import { NativeTabs } from 'expo-router/unstable-native-tabs';

import { C } from '@/theme';

export default function TabsLayout() {
  return (
    <NativeTabs tintColor={C.text} labelStyle={{ color: C.muted }} backgroundColor={C.bg}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Today</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'sun.horizon', selected: 'sun.horizon.fill' }} md={{ default: 'today', selected: 'today' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="calendar">
        <NativeTabs.Trigger.Label>Calendar</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'calendar', selected: 'calendar' }} md={{ default: 'calendar_month', selected: 'calendar_month' }} />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="report">
        <NativeTabs.Trigger.Label>Report</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'doc.text', selected: 'doc.text.fill' }} md={{ default: 'description', selected: 'description' }} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
