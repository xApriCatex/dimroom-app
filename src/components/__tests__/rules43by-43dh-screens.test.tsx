// APP-CHECKLIST sweep 2026-11-25, rules 43by-43dh, on the screens. Each test failed before its fix.
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { ErrorBoundary } from '@/app/_layout';
import EntryScreen from '@/app/entry/[id]';
import Settings from '@/app/settings';
import { EntryRow } from '@/components/entry-row';
import type { Data, Entry } from '@/lib/model';

const settings = { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 as const };
const mockState = { data: { entries: [], medicines: [], doses: [], tags: [], settings } as Data, off: false, readOk: false };
const mockConfirm = jest.fn(async (..._a: unknown[]) => false);
const mockNotify = jest.fn();
const mockShare = jest.fn(async (..._a: unknown[]) => {});
const mockRetryRead = jest.fn(() => mockState.readOk);

jest.mock('expo-constants', () => ({ expoConfig: { version: '1.0.0' } }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('expo-router', () => {
  const Stack = ({ children }: { children: unknown }) => children;
  Stack.Screen = function Screen() { return null; };
  return {
    Stack, ThemeProvider: ({ children }: { children: unknown }) => children, DarkTheme: { colors: {} },
    Redirect: () => null, router: { push: () => {}, back: () => {} }, useFocusEffect: () => {}, useLocalSearchParams: () => ({ id: 'e1' }),
  };
});
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('expo-haptics', () => ({ impactAsync: () => {}, selectionAsync: () => {}, notificationAsync: () => {} }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/confirm', () => ({ confirm: (...a: unknown[]) => mockConfirm(...a), notify: (...a: unknown[]) => mockNotify(...a) }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ status: 'open', has: true }), startPlus: async () => {} }));
jest.mock('@/lib/share', () => ({ shareText: (...a: unknown[]) => mockShare(...a), pickText: async () => null, clearFiles: () => {}, finishCleanup: () => {} }));
jest.mock('@/lib/store', () => ({
  useData: () => mockState.data, getData: () => mockState.data, useNow: () => Date.now(), readyToExport: () => true,
  useSavingIsOff: () => mockState.off, useUnsaved: () => new Set(), retryRead: () => mockRetryRead(), retryPending: () => true,
  replaceAllData: () => true, deleteEverything: () => {}, setSetting: () => {},
  addDose: () => {}, endAttack: () => {}, removeDose: () => {}, removeEntry: () => {}, saveMedicine: () => {}, together: (f: () => void) => f(),
  toggleTag: () => {}, updateDose: () => {}, updateEntry: () => {},
}));

const T0 = Date.now() - 3 * 3_600_000;
const attack = (over: Partial<Entry> = {}): Entry => ({ id: 'e1', kind: 'attack', startAt: T0, endAt: T0 + 3_600_000, severity: 2, day: null,
  notes: '', tags: [], createdAt: T0, updatedAt: T0, ...over });

beforeEach(() => {
  jest.clearAllMocks();
  mockState.data = { entries: [], medicines: [], doses: [], tags: [], settings };
  mockState.off = false;
});

describe('43by: a backup is read back through the restore checks before it is shared', () => {
  test('a diary that would not restore is not shared unless the person agrees, and the reason is given', async () => {
    mockState.data = { ...mockState.data, entries: [attack({ tags: ['gone'] })] }; // names a symptom the diary no longer lists
    const r = await render(<Settings />);
    await fireEvent.press(r.getByText('Save a backup file'));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
    expect(mockConfirm.mock.calls[0][0]).toBe("This backup wouldn't restore");
    expect(mockConfirm.mock.calls[0][1]).toMatch(/damaged/);
    expect(mockShare).not.toHaveBeenCalled();
  });
  test('a sound diary is shared without a question', async () => {
    mockState.data = { ...mockState.data, entries: [attack()] };
    const r = await render(<Settings />);
    await fireEvent.press(r.getByText('Save a backup file'));
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(1));
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});

test('43cq: a note of only spaces and line breaks is not marked as a note', async () => {
  const r = await render(<EntryRow e={attack({ notes: '  \n ' })} now={Date.now()} />);
  expect(r.queryByText(/note/)).toBeNull();
  const r2 = await render(<EntryRow e={attack({ notes: ' real ' })} now={Date.now()} />);
  expect(r2.getByText('note')).toBeTruthy();
});

test('43cx: two medicines or symptoms of the same name (from a restored file) are told apart on the entry screen', async () => {
  mockState.data = {
    ...mockState.data,
    entries: [attack()],
    medicines: [{ id: 'm1', name: 'Ibuprofen', limitDays: null, hidden: false, sort: 0 }, { id: 'm2', name: 'Ibuprofen', limitDays: null, hidden: false, sort: 1 }],
    doses: [{ id: 'd1', entryId: 'e1', medicineId: 'm1', takenAt: T0, relief: null }, { id: 'd2', entryId: 'e1', medicineId: 'm2', takenAt: T0 + 60_000, relief: null }],
    tags: [{ id: 't1', type: 'symptom', label: 'Nausea', hidden: false, sort: 0 }, { id: 't2', type: 'symptom', label: 'nausea', hidden: false, sort: 1 }],
  };
  const r = await render(<EntryScreen />);
  expect(r.getByText('Ibuprofen (2)')).toBeTruthy(); // the second dose card
  expect(r.getByText('nausea (2)')).toBeTruthy();
  await fireEvent.press(r.getByText('Add another medicine'));
  expect(r.getAllByText('Ibuprofen (2)')).toHaveLength(2); // dose card and chip
});

describe('43dc: a diary that could not be opened says so, and the root catches a crash', () => {
  test('could-not-open with Try again, instead of the app as if empty', async () => {
    mockState.off = true;
    mockState.readOk = false;
    const r = await render(<Settings />);
    expect(r.getByText("Couldn't open your diary")).toBeTruthy();
    await fireEvent.press(r.getByText('Try again'));
    expect(mockRetryRead).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith("Still couldn't open your diary", expect.any(String));
  });
  test('nothing extra while the diary opened', async () => {
    const r = await render(<RootLayout />);
    expect(r.queryByText("Couldn't open your diary")).toBeNull();
  });
  test('the error screen offers Try again and claims nothing about the diary', async () => {
    const retry = jest.fn(async () => {});
    const r = await render(<ErrorBoundary error={new Error('boom')} retry={retry} />);
    expect(r.getByText('Something went wrong')).toBeTruthy();
    expect(r.queryByText(/safe|saved|lost/i)).toBeNull();
    await fireEvent.press(r.getByText('Try again'));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
