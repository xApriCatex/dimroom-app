import { act, fireEvent, render, renderHook } from '@testing-library/react-native';
import type { ComponentType } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import Today from '@/app/(tabs)/index';
import Calendar from '@/app/(tabs)/calendar';
import Report from '@/app/(tabs)/report';
import Missing from '@/app/+not-found';
import { ErrorBoundary } from '@/app/_layout';
import Entry from '@/app/entry/[id]';
import Log from '@/app/log';
import Medicines from '@/app/medicines';
import Plus from '@/app/plus';
import Settings, { restoreBackup } from '@/app/settings';
import Tags from '@/app/tags/[type]';
import Welcome from '@/app/welcome';
import type { Data } from '@/lib/model';
import { DEFAULT_SETTINGS } from '@/lib/model';
import { setCleanupStatus } from '@/lib/cleanup-status';
import { getData, removeEntry, replaceAllData, setSetting, startAttack, useRecentlyDeleted } from '@/lib/store';

let mockRefuse = false;
let mockPlus = false;
let mockPlusStatus = 'free';
let mockId = 'missing';
let mockConfirm = async (_title: string) => true;
let mockPinned: Data | undefined;
let mockPinnedUndo: ReturnType<typeof useRecentlyDeleted> | undefined;
const mockNotify = jest.fn();
const mockUndo = jest.fn<void, [number?]>();
const mockClearFiles = jest.fn();
const mockFinishCleanup = jest.fn(async () => { setCleanupStatus('idle'); return true; });
const mockPickText = jest.fn<Promise<string | null>, []>(async () => null);
let mockReadOff = false;
let mockTagType = 'symptom';
const mockConfirmFn = jest.fn((title: string, ..._details: string[]) => mockConfirm(title));
const mockPlusState = { offers: [{ id: 'app.dimroom.plus.yearly', price: '£24.99' }], loadingOffers: false };

jest.mock('@/lib/db', () => ({
  loadAll: (): Data => ({ entries: [], doses: [], medicines: [], tags: [], settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 } }),
  batch: () => { if (mockRefuse) throw new Error('full'); },
  replaceAll: () => { if (mockRefuse) throw new Error('full'); },
}));
jest.mock('@/lib/store', () => {
  const store = jest.requireActual('@/lib/store');
  return { ...store, useData: () => { const fresh = store.useData(); return mockPinned ?? fresh; },
    useRecentlyDeleted: (now: number) => { const fresh = store.useRecentlyDeleted(now); return mockPinnedUndo ?? fresh; },
    undoDelete: (...args: [number?]) => { mockUndo(...args); store.undoDelete(...args); },
    useSavingIsOff: () => { const fresh = store.useSavingIsOff(); return mockReadOff || fresh; } };
});
jest.mock('@/lib/plus', () => ({
  usePlus: () => ({ has: mockPlus, status: mockPlusStatus, ...mockPlusState }), plusNow: () => mockPlus,
  startPlus: jest.fn(), manageSubscription: jest.fn(), loadOffers: jest.fn(), checkAgain: jest.fn(), buyPlus: jest.fn(), restorePlus: jest.fn(),
}));
jest.mock('@/lib/share', () => ({
  clearFiles: () => mockClearFiles(), oweCleanup: () => true, finishCleanup: () => mockFinishCleanup(),
  settleCleanup: jest.fn(), sharePdf: jest.fn(), shareText: jest.fn(), pickText: () => mockPickText(),
}));
jest.mock('@/components/confirm', () => ({ confirm: (...args: [string, ...string[]]) => mockConfirmFn(...args), notify: (...args: unknown[]) => mockNotify(...args) }));
jest.mock('expo-router', () => ({ Redirect: () => null, router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  Stack: { Screen: () => null }, DarkTheme: { colors: {} },
  useFocusEffect: () => {}, useLocalSearchParams: () => ({ id: mockId, type: mockTagType }) }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: async () => {}, ImpactFeedbackStyle: {} }));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

beforeEach(() => {
  jest.useFakeTimers();
  mockRefuse = false;
  mockPlus = false;
  mockPlusStatus = 'free';
  mockId = 'missing';
  mockConfirm = async () => true;
  mockPinned = undefined;
  mockPinnedUndo = undefined;
  mockReadOff = false;
  mockTagType = 'symptom';
  setCleanupStatus('idle');
  mockPlusState.loadingOffers = false;
  jest.clearAllMocks();
  replaceAllData({ entries: [], doses: [], medicines: [], tags: [], settings: { ...DEFAULT_SETTINGS, onboarded: true, haptics: false } });
});
afterEach(() => jest.useRealTimers());

const screens: [string, ComponentType, (() => void)?][] = [['Today', Today], ['Calendar', Calendar], ['Report locked and empty', Report], ['Link missing', Missing],
  ['Entry missing', Entry], ['Log', Log], ['Medicines empty', Medicines], ['Plus paywall', Plus], ['Settings', Settings], ['Tags', Tags], ['Welcome', Welcome],
  ['Entry editor', Entry, () => { mockId = startAttack(2).id; }], ['Tags missing', Tags, () => { mockTagType = 'old-link'; }],
  ['Plus subscribed', Plus, () => { mockPlusStatus = 'plus'; mockPlus = true; }], ['Report available', Report, () => { mockPlus = true; }],
  ['Navigation error', () => <ErrorBoundary error={new Error('fixture')} retry={async () => {}} />]];

const screenCases = screens.map(([name, Screen, setup]) => ({ name, Screen, setup }));

test.each(screenCases)('43bm: $name shows the failed-save warning and clears it when Try again saves', async ({ Screen, setup }) => {
  setup?.();
  mockRefuse = true;
  setSetting('haptics', true);
  const r = await render(<Screen />);
  expect(r.getByText(/not saved yet/)).toBeTruthy();
  mockRefuse = false;
  await fireEvent.press(r.getByText('Try saving again'));
  expect(r.queryByText(/not saved yet/)).toBeNull();
});

test.each(screenCases)('43bm: $name shows the shared retry if the diary cannot be read', async ({ Screen, setup }) => {
  setup?.();
  mockReadOff = true;
  const r = await render(<Screen />);
  expect(r.getByText("Couldn't open your diary")).toBeTruthy();
  expect(r.getAllByText('Try again').length).toBeGreaterThan(0);
});

test('43bm / 43dz: one warning prefers a failed save over read lock, and Try again clears the older cleanup debt', async () => {
  mockRefuse = true;
  setSetting('reportNotes', 'still owed');
  mockReadOff = true;
  setCleanupStatus('failed');
  const r = await render(<Report />);
  expect(r.getByText(/not saved yet/)).toBeTruthy();
  expect(r.queryByText("Couldn't open your diary")).toBeNull();
  await fireEvent.press(r.getByText('Try saving again'));
  expect(mockFinishCleanup).not.toHaveBeenCalled();
  mockRefuse = false;
  mockReadOff = false;
  await fireEvent.press(r.getByText('Try saving again'));
  expect(mockFinishCleanup).toHaveBeenCalledTimes(1);
  expect(r.queryByText(/old copies/)).toBeNull();
});

test('43bs: a missing-entry route waits for a readable diary before saying it is gone', async () => {
  mockReadOff = true;
  const r = await render(<Entry />);
  expect(r.queryByText(/isn't in your diary/)).toBeNull();
  mockReadOff = false;
  await r.rerender(<Entry />);
  expect(r.getByText(/isn't in your diary/)).toBeTruthy();
  expect(r.getByText('Go back')).toBeTruthy();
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

test('43be / 43dm: Delete everything with a save still owed deletes nothing and says why', async () => {
  const first = startAttack(1);
  mockRefuse = true;
  setSetting('reportNotes', 'owed');
  const r = await render(<Settings />);
  await act(async () => { await fireEvent.press(r.getByText('Delete everything')); });
  expect(getData().entries).toContainEqual(first);
  expect(getData().settings.reportNotes).toBe('owed');
  expect(mockClearFiles).not.toHaveBeenCalled();
  expect(mockNotify).toHaveBeenCalledWith("Couldn't delete", expect.stringMatching(/not saved|aren't saved/i));
});

test('43dm: the delete prompt count comes from the screen and a retained tap cannot delete changes since it rendered', async () => {
  startAttack(1);
  mockPinned = getData();
  const r = await render(<Settings />);
  await act(async () => { startAttack(2); });
  await act(async () => { await fireEvent.press(r.getByLabelText('Delete everything')); });
  expect(getData().entries).toHaveLength(2);
  expect(mockClearFiles).not.toHaveBeenCalled();
  expect(mockConfirmFn.mock.calls[0][0]).toBe('Delete everything?');
  expect(mockConfirmFn.mock.calls[0][1]).toContain('all 1 entries');
});

test('43dq: a late confirmation cannot restore over a diary that changed while the prompt was open', async () => {
  mockPickText.mockResolvedValueOnce(JSON.stringify({ format: 'dimroom-backup', version: 1, entries: [], doses: [], medicines: [], tags: [], settings: {} }));
  mockConfirm = async () => { startAttack(1); return true; };
  await restoreBackup();
  expect(getData().entries).toHaveLength(1);
  expect(mockNotify).toHaveBeenCalledWith("Couldn't restore", 'Your diary changed while the confirmation was open. Try again.');
});

test('43do: the Undo button carries the deletion that Today actually showed', async () => {
  const first = startAttack(1);
  const second = startAttack(2);
  removeEntry(first.id);
  const r = await render(<Today />);
  const hook = await renderHook(() => useRecentlyDeleted(Date.now()));
  mockPinnedUndo = hook.result.current;
  expect(mockPinnedUndo?.entry.id).toBe(first.id);
  await act(async () => { removeEntry(second.id); });
  // The native Pressable uses a responder for taps, so take its retained callback from the rendered button.
  let pressable = r.getByRole('button', { name: 'Undo' }).unstable_fiber;
  while (pressable && typeof pressable.memoizedProps?.onPress !== 'function') pressable = pressable.return;
  const undo = pressable?.memoizedProps.onPress as (() => void) | undefined;
  expect(undo).toBeDefined();
  await act(async () => undo!());
  expect(mockUndo).toHaveBeenCalledWith(mockPinnedUndo?.version);
  expect(getData().entries).toEqual([]);
  await hook.unmount();
});

test('Codex 1.0.2: the appointment notes box is read-only while the diary cannot be read, so it never replaces saved notes', async () => {
  mockReadOff = true;
  const r = await render(<Report />);
  const box = r.getByPlaceholderText('Your notes show here once your diary can be read again');
  expect(box.props.editable).toBe(false);
});

test('43dk: the reset confirmation while unreadable explains the preserved recovery copy', async () => {
  mockReadOff = true;
  mockConfirm = async () => false;
  const r = await render(<Settings />);
  await fireEvent.press(r.getByText('Delete everything'));
  expect(mockConfirmFn.mock.calls[0][1]).toContain('keeps a recovery copy');
  expect(mockConfirmFn.mock.calls[0][1]).not.toContain('0 entries');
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

test('43bk: the listing, onboarding and paywall match free logging and one-tap Plus ratings and reporting', async () => {
  const listing = JSON.parse(readFileSync(resolve(__dirname, '../../../../dimroom-store/listing.json'), 'utf8'));
  expect(listing.description).toMatch(/Daily mode: rate the whole day in one tap/);
  expect(listing.description).toMatch(/logging headaches, your history, the calendar and spreadsheet export are free/i);
  expect(listing.description).toMatch(/a PDF for the last 1, 3 or 6 months/);
  const sheet = await render(<Log />);
  await fireEvent.press(sheet.getByText('Mild'));
  expect(getData().entries).toHaveLength(1);
  await sheet.unmount();
  const welcome = await render(<Welcome />);
  expect(welcome.getByText(/Daily ratings are part of Dimroom Plus/)).toBeTruthy();
  await fireEvent.press(welcome.getByText('A headache most days'));
  await welcome.unmount();
  const home = await render(<Today />);
  expect(home.getByText(/Rating each day in one tap is part of Dimroom Plus/)).toBeTruthy();
  mockPlus = true;
  await home.rerender(<Today />);
  await fireEvent.press(home.getAllByRole('checkbox', { name: 'Moderate' })[0]);
  expect(getData().entries.filter(e => e.kind === 'day')).toHaveLength(1);
  await home.unmount();
  const paywall = await render(<Plus />);
  expect(paywall.getByText(/A PDF summary of your headache days/)).toBeTruthy();
  expect(paywall.queryByText(/two-page/i)).toBeNull();
  expect(paywall.getByText(/days a month you've used/)).toBeTruthy();
  await paywall.unmount();
  mockPlus = false;
  const report = await render(<Report />);
  expect(report.queryByText(/Two pages/)).toBeNull();
  expect(report.getByText('Get Plus to create the PDF')).toBeTruthy();
  mockPlus = true;
  await report.rerender(<Report />);
  expect(report.getByText('Create and share PDF')).toBeTruthy();
});
