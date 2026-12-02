import { act, fireEvent, render } from '@testing-library/react-native';
import type { ComponentType } from 'react';
import { Pressable } from 'react-native';

import Today from '@/app/(tabs)/index';
import Calendar from '@/app/(tabs)/calendar';
import Report from '@/app/(tabs)/report';
import Missing from '@/app/+not-found';
import Entry from '@/app/entry/[id]';
import Log from '@/app/log';
import Medicines from '@/app/medicines';
import Plus from '@/app/plus';
import Settings from '@/app/settings';
import Tags from '@/app/tags/[type]';
import Welcome from '@/app/welcome';
import type { Data } from '@/lib/model';
import { DEFAULT_SETTINGS } from '@/lib/model';
import { getData, replaceAllData, setSetting, startAttack } from '@/lib/store';

let mockRefuse = false;
let mockPlus = false;
let mockId = 'missing';
let mockConfirm = async (_title: string) => true;
const mockNotify = jest.fn();
const mockClearFiles = jest.fn();
const mockConfirmFn = jest.fn((title: string) => mockConfirm(title));
const mockPlusState = { offers: [{ id: 'app.dimroom.plus.yearly', price: '£24.99' }], loadingOffers: false };

jest.mock('@/lib/db', () => ({
  loadAll: (): Data => ({ entries: [], doses: [], medicines: [], tags: [], settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 } }),
  batch: () => { if (mockRefuse) throw new Error('full'); },
  replaceAll: () => { if (mockRefuse) throw new Error('full'); },
}));
jest.mock('@/lib/plus', () => ({
  usePlus: () => ({ has: mockPlus, status: 'free', ...mockPlusState }), plusNow: () => mockPlus,
  loadOffers: jest.fn(), checkAgain: jest.fn(), buyPlus: jest.fn(), restorePlus: jest.fn(),
}));
jest.mock('@/lib/share', () => ({
  clearFiles: () => mockClearFiles(), oweCleanup: () => true, finishCleanup: jest.fn(),
  settleCleanup: jest.fn(), sharePdf: jest.fn(), shareText: jest.fn(), pickText: jest.fn(),
}));
jest.mock('@/components/confirm', () => ({ confirm: (title: string) => mockConfirmFn(title), notify: (...args: unknown[]) => mockNotify(...args) }));
jest.mock('expo-router', () => ({ Redirect: () => null, router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  Stack: { Screen: () => null },
  useFocusEffect: () => {}, useLocalSearchParams: () => ({ id: mockId, type: 'symptom' }) }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: async () => {}, ImpactFeedbackStyle: {} }));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

beforeEach(() => {
  jest.useFakeTimers();
  mockRefuse = false;
  mockPlus = false;
  mockId = 'missing';
  mockConfirm = async () => true;
  mockPlusState.loadingOffers = false;
  jest.clearAllMocks();
  replaceAllData({ entries: [], doses: [], medicines: [], tags: [], settings: { ...DEFAULT_SETTINGS, onboarded: true, haptics: false } });
});
afterEach(() => jest.useRealTimers());

const screens: [string, ComponentType][] = [['Today', Today], ['Calendar', Calendar], ['Report', Report], ['Link missing', Missing],
  ['Entry missing', Entry], ['Log', Log], ['Medicines empty', Medicines], ['Plus', Plus], ['Settings', Settings], ['Tags', Tags], ['Welcome', Welcome]];

test.each(screens)('43bm: %s shows the failed-save warning and clears it when Try again saves', async (_name, Screen) => {
  mockRefuse = true;
  setSetting('haptics', true);
  const r = await render(<Screen />);
  expect(r.getByText(/not saved yet/)).toBeTruthy();
  mockRefuse = false;
  await fireEvent.press(r.getByText('Try saving again'));
  expect(r.queryByText(/not saved yet/)).toBeNull();
});

test('43dm: Delete everything does not delete entries added during the confirmation', async () => {
  const first = startAttack(1);
  mockConfirm = async title => {
    if (title === 'Are you sure?') startAttack(2);
    return true;
  };
  const r = await render(<Settings />);
  await act(async () => { await fireEvent.press(r.getByText('Delete everything')); });
  expect(getData().entries).toContainEqual(first);
  expect(getData().entries).toHaveLength(2);
  expect(mockClearFiles).not.toHaveBeenCalled();
  expect(mockNotify).toHaveBeenCalledWith(expect.any(String), expect.stringMatching(/changed/i));
});

test('43dm: the delete prompt count comes from the screen and a retained tap cannot delete changes since it rendered', async () => {
  startAttack(1);
  const r = await render(<Settings />);
  const stale = r.UNSAFE_getAllByType(Pressable).find(node => node.props.accessibilityLabel === 'Delete everything')!.props.onPress;
  await act(async () => { startAttack(2); });
  await act(async () => { await stale(); });
  expect(getData().entries).toHaveLength(2);
  expect(mockClearFiles).not.toHaveBeenCalled();
  expect(mockConfirmFn.mock.calls[0][0]).toBe('Delete everything?');
});

test('43bh: a stale settings control cannot enable daily mode after Plus turns off', async () => {
  mockPlus = true;
  const r = await render(<Settings />);
  mockPlus = false;
  await fireEvent(r.getByLabelText('Daily mode'), 'valueChange', true);
  expect(getData().settings.dailyMode).not.toBe(true);
});

test('43bq: the paywall displays loading and hides a previous offer while prices are fetched', async () => {
  mockPlusState.loadingOffers = true;
  const r = await render(<Plus />);
  expect(r.getByText(/Getting prices/)).toBeTruthy();
  expect(r.queryByText(/£24.99/)).toBeNull();
});
