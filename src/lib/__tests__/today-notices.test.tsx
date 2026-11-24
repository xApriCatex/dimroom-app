// Today's passing notices are spoken to VoiceOver (rule 41l): accessibilityLiveRegion and role="alert" do nothing on iOS.
/* eslint-disable @typescript-eslint/no-require-imports -- the screen is loaded after its fakes are in place */
import { act, render } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

let mockFailWrites = false;
jest.mock('../db', () => ({
  loadAll: () => ({ entries: [], medicines: [], doses: [], tags: [], settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 } }),
  put: () => { if (mockFailWrites) throw new Error('database or disk is full'); },
  del: () => { if (mockFailWrites) throw new Error('full'); },
  batch: () => { if (mockFailWrites) throw new Error('full'); },
  putSetting: () => {}, replaceAll: () => {}, repairs: () => 0,
}));
jest.mock('expo-router', () => ({ Redirect: () => null, router: { push: () => {}, back: () => {} }, useFocusEffect: () => {} }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => {}, selectionAsync: () => {}, notificationAsync: () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/confirm', () => ({ notify: () => {}, confirm: () => Promise.resolve(false) }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ has: false }) }));

const store = require('../store') as typeof import('../store');
const Today = require('../../app/(tabs)/index').default as () => React.JSX.Element;

beforeEach(() => { Platform.OS = 'ios'; jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] }); });
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); mockFailWrites = false; });

test('rule 41l: deleting an entry says "Entry deleted. Undo is available." once', async () => {
  const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  const e = store.startAttack(2, Date.now() - 3_600_000, Date.now() - 600_000);
  await render(<Today />);
  expect(say).not.toHaveBeenCalled();
  await act(async () => store.removeEntry(e.id));
  expect(say).toHaveBeenCalledTimes(1);
  expect(say).toHaveBeenLastCalledWith('Entry deleted. Undo is available.');
});

test('rule 41l: when the phone refuses a save, the not-saved warning is spoken once, not on every further failure', async () => {
  const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  await render(<Today />);
  mockFailWrites = true;
  await act(async () => { store.startAttack(2); });
  await act(async () => { store.setSetting('haptics', true); });
  const warnings = say.mock.calls.filter(([w]) => /not saved yet/.test(w));
  expect(warnings).toHaveLength(1);
});
