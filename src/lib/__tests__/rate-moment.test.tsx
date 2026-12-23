// When Today brings up Apple's rating prompt (43fx, 41r): right after a headache was written down as over, on the screen
// itself with its real buttons. Never on opening the app, never with a headache running, never once Today was left.
/* eslint-disable @typescript-eslint/no-require-imports -- the screens are loaded after their fakes are in place */
import { act, fireEvent, render } from '@testing-library/react-native';
import { AppState } from 'react-native';

const HOUR = 3_600_000;
const mockAsked = { n: 0 };
const mockFocus = { on: true, set: new Set<() => void>() };
const mockParams = { id: '' };
let mockStart: unknown[] = [];
let mockRateAsked: number[] | undefined;
let mockFailWrites = false;
jest.mock('expo-store-review', () => ({ isAvailableAsync: async () => true, requestReview: async () => { mockAsked.n++; } }));
jest.mock('../db', () => ({
  loadAll: () => ({ entries: mockStart, medicines: [], doses: [], tags: [{ id: 't', type: 'symptom', label: 'Aura', hidden: false, sort: 0 }],
    settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3, rateAsked: mockRateAsked } }),
  put: () => { if (mockFailWrites) throw new Error('database or disk is full'); },
  del: () => {}, batch: (f: () => void) => { if (mockFailWrites) throw new Error('full'); f(); }, putSetting: () => { if (mockFailWrites) throw new Error('full'); },
  replaceAll: () => {}, repairs: () => 0,
}));
// useFocusEffect as the phone runs it: the effect runs while the screen is showing, and is undone when it is left.
jest.mock('expo-router', () => ({
  Redirect: () => null, router: { push: () => {}, back: () => {} }, useLocalSearchParams: () => mockParams,
  useFocusEffect: (run: () => undefined | (() => void)) => {
    const R = require('react');
    const [on, setOn] = R.useState(mockFocus.on);
    R.useEffect(() => { const l = () => setOn(mockFocus.on); mockFocus.set.add(l); return () => { mockFocus.set.delete(l); }; }, []);
    R.useEffect(() => (on ? run() : undefined), [on, run]);
  },
}));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => {}, selectionAsync: () => {}, notificationAsync: () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/confirm', () => ({ notify: () => {}, confirm: () => Promise.resolve(false) }));
jest.mock('@/components/time-field', () => ({ TimeField: () => null }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ has: false }), plusNow: () => false }));

const attack = (i: number, endAt: number | null) => ({ id: `old${i}`, kind: 'attack', startAt: Date.now() - (50 + i) * HOUR, endAt, severity: 2, day: null, notes: '', tags: [], createdAt: 0, updatedAt: 0 });
const past = (k: number) => Array.from({ length: k }, (_, i) => attack(i, Date.now() - 48 * HOUR));

/** The app opened afresh on a phone that holds these headaches. */
function open(entries: unknown[], rateAsked?: number[]) {
  mockStart = entries; mockRateAsked = rateAsked;
  let store!: typeof import('../store');
  let Today!: () => React.JSX.Element, Calendar!: () => React.JSX.Element, EntryScreen!: () => React.JSX.Element;
  jest.isolateModules(() => {
    jest.doMock('react', () => mockReact); jest.doMock('react-native', () => mockRN);
    store = require('../store');
    Today = require('../../app/(tabs)/index').default;
    Calendar = require('../../app/(tabs)/calendar').default;
    EntryScreen = require('../../app/entry/[id]').default;
  });
  return { store, Today, Calendar, EntryScreen };
}
const mockReact = jest.requireActual('react');
const mockRN = jest.requireActual('react-native');

const later = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const show = (on: boolean) => act(async () => { mockFocus.on = on; mockFocus.set.forEach(l => l()); });

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  jest.replaceProperty(AppState, 'currentState', 'active');
  mockAsked.n = 0; mockFocus.on = true; mockFocus.set.clear(); mockFailWrites = false;
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

test('the first headache, tapped as stopped: asked once Today has settled, once', async () => {
  const { store, Today } = open([]);
  const s = await render(<Today />);
  await act(async () => { store.startAttack(2); });
  await later(5000);
  expect(mockAsked.n).toBe(0); // still going
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(1000);
  expect(mockAsked.n).toBe(0);
  await later(1000);
  expect(mockAsked.n).toBe(1);
  expect(store.getData().settings.rateAsked).toEqual([1]);
  await act(async () => { store.startAttack(3); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(5000);
  expect(mockAsked.n).toBe(1); // the second headache asks nothing
});

test('opening the app never asks, however many headaches it holds: it is mostly opened for the next one', async () => {
  const { Today } = open(past(12));
  await render(<Today />);
  await later(60_000);
  expect(mockAsked.n).toBe(0);
});

test('asked by the older version at 3: not again at the first, only at the tenth', async () => {
  const { store, Today } = open(past(5), [3]);
  const s = await render(<Today />);
  for (let n = 6; n <= 10; n++) {
    expect(mockAsked.n).toBe(0);
    await act(async () => { store.startAttack(1); });
    await fireEvent.press(s.getByText('My headache has stopped'));
    await later(5000);
  }
  expect(mockAsked.n).toBe(1);
  expect(store.getData().settings.rateAsked).toEqual([3, 10]);
});

test('Today left before it settled: nothing is asked then, and it comes when Today is shown again', async () => {
  const { store, Today } = open([]);
  const s = await render(<Today />);
  await act(async () => { store.startAttack(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(500);
  await show(false); // opened the entry to add a note
  await later(10_000);
  expect(mockAsked.n).toBe(0);
  await show(true);
  await later(2000);
  expect(mockAsked.n).toBe(1);
});

test('a headache that begins during the wait cancels it', async () => {
  const { store, Today } = open([]);
  const s = await render(<Today />);
  await act(async () => { store.startAttack(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(700);
  await act(async () => { store.startAttack(3); });
  await later(10_000);
  expect(mockAsked.n).toBe(0);
});

test('nothing is asked while an entry could not be saved', async () => {
  const { store, Today } = open([]);
  const s = await render(<Today />);
  await act(async () => { store.startAttack(2); });
  mockFailWrites = true;
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(10_000);
  expect(mockAsked.n).toBe(0);
});

test('a past headache added on the Calendar, or one ended on its own page, counts too, back on Today', async () => {
  for (const where of ['calendar', 'entry'] as const) {
    mockAsked.n = 0; mockFocus.on = false; mockFocus.set.clear();
    const { store, Today, Calendar, EntryScreen } = open([]);
    await render(<Today />);
    if (where === 'calendar') {
      const s = await render(<Calendar />);
      await fireEvent.press(s.getByText('Add a headache on this day'));
    } else {
      mockParams.id = store.startAttack(2).id;
      const s = await render(<EntryScreen />);
      await fireEvent.press(s.getByText('It stopped just now'));
    }
    await later(5000);
    expect(mockAsked.n).toBe(0); // Today is not showing
    await show(true);
    await later(2000);
    expect(mockAsked.n).toBe(1);
  }
});
