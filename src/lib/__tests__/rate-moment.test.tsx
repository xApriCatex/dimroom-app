// When Today brings up Apple's rating prompt (43fx, 41r): right after a headache was written down as over, on the screen
// itself with its real buttons. Never on opening the app, never with a headache running, never once Today was left.
/* eslint-disable @typescript-eslint/no-require-imports -- a fake's own parts are loaded inside it */
import { act, fireEvent, render } from '@testing-library/react-native';
import { AppState } from 'react-native';

import Calendar from '../../app/(tabs)/calendar';
import Today from '../../app/(tabs)/index';
import EntryScreen from '../../app/entry/[id]';
import type { Data, Entry } from '../model';
import { forgetOver } from '../rate';
import { setCleanupStatus } from '../cleanup-status';
import { addPastHeadache } from '../just-over';
import { dateKey, timeIsGuess } from '../model';
import * as store from '../store';

const HOUR = 3_600_000;
const mockAsked = { n: 0 };
const mockFocus = { on: true, set: new Set<() => void>() };
const mockParams = { id: '' };
const mockWrites = { fail: false, failMark: false };
const mockTold: string[] = [];
jest.mock('expo-store-review', () => ({ isAvailableAsync: async () => true, requestReview: async () => { mockAsked.n++; } }));
jest.mock('../db', () => ({
  loadAll: () => ({ entries: [], medicines: [], doses: [], tags: [], settings: {} }),
  put: () => {}, del: () => {}, putSetting: () => {}, replaceAll: () => true, repairs: () => 0,
  batch: (ops: { key?: string }[]) => { if (mockWrites.fail || (mockWrites.failMark && ops.some(o => o.key === 'rateAsked'))) throw new Error('database or disk is full'); },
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
jest.mock('@/components/confirm', () => ({ notify: (title: string) => { mockTold?.push(title); }, confirm: () => Promise.resolve(false) }));
type Field = { label: string; onChange: (ms: number) => void };
const mockSet: Record<string, (ms: number) => void> = {};
jest.mock('@/components/time-field', () => ({ TimeField: (p: Field) => { mockSet[p.label] = p.onChange; return null; } }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ has: false }), plusNow: () => false }));

const attack = (i: number, endAt: number | null): Entry => ({ id: `old${i}`, kind: 'attack', startAt: Date.now() - (50 + i) * HOUR, endAt, severity: 2, day: null, notes: '', tags: [], createdAt: 0, updatedAt: 0 });
const past = (k: number) => Array.from({ length: k }, (_, i) => attack(i, Date.now() - 48 * HOUR));

/** The app as just opened on a phone that holds these headaches: nothing written down as over in this run yet. */
function open(entries: Entry[], rateAsked?: number[]) {
  forgetOver();
  const settings: Data['settings'] = { ...store.getData().settings, onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3, rateAsked };
  expect(store.replaceAllData({ entries, medicines: [], doses: [], tags: [{ id: 't', type: 'symptom', label: 'Aura', hidden: false, sort: 0 }], settings })).toBe(true);
}

/** A headache that began an hour ago and is still going. */
const begin = (severity: number) => store.startAttack(severity, Date.now() - HOUR);
// What the phone tells the app when it is left, locked or opened again.
const phoneTells = (AppState.addEventListener as unknown as jest.Mock).mock.calls.filter(c => c[0] === 'change').map(c => c[1] as (s: string) => void);
const phone = (state: string) => act(async () => { phoneTells.forEach(f => f(state)); });
const later = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const show = (on: boolean) => act(async () => { mockFocus.on = on; mockFocus.set.forEach(l => l()); });

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  jest.replaceProperty(AppState, 'currentState', 'active');
  phoneTells.forEach(f => f('background')); // each test is an app just opened
  mockAsked.n = 0; mockFocus.on = true; mockFocus.set.clear(); mockWrites.fail = mockWrites.failMark = false; mockTold.length = 0; setCleanupStatus('idle');
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

test('the first headache, tapped as stopped: asked once Today has settled, once', async () => {
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
  await later(5000);
  expect(mockAsked.n).toBe(0); // still going
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(1000);
  expect(mockAsked.n).toBe(0);
  await later(1000);
  expect(mockAsked.n).toBe(1);
  expect(store.getData().settings.rateAsked).toEqual([1]);
  await act(async () => { begin(3); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(5000);
  expect(mockAsked.n).toBe(1); // the second headache asks nothing
});

test('opening the app never asks, however many headaches it holds: it is mostly opened for the next one', async () => {
  open(past(12));
  await render(<Today />);
  await later(60_000);
  expect(mockAsked.n).toBe(0);
});

test('asked by the older version at 3: not again at the first, only at the tenth', async () => {
  open(past(5), [3]);
  const s = await render(<Today />);
  for (let n = 6; n <= 10; n++) {
    expect(mockAsked.n).toBe(0);
    await act(async () => { begin(1); });
    await fireEvent.press(s.getByText('My headache has stopped'));
    await later(5000);
  }
  expect(mockAsked.n).toBe(1);
  expect(store.getData().settings.rateAsked).toEqual([3, 10]);
});

test('Today left before it settled: nothing is asked then, and it comes when Today is shown again', async () => {
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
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
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(700);
  await act(async () => { store.startAttack(3); });
  await later(10_000);
  expect(mockAsked.n).toBe(0);
});

test('the next headache begun and then deleted does not bring the one before back', async () => {
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(700);
  await act(async () => { mockParams.id = store.startAttack(3).id; });
  await act(async () => { store.removeEntry(mockParams.id); });
  await later(10_000);
  expect(mockAsked.n).toBe(0);
});

test('nothing is asked while an entry could not be saved', async () => {
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
  mockWrites.fail = true;
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(10_000);
  expect(mockAsked.n).toBe(0);
});

test.each(['calendar', 'entry'])('a past headache settled, or one ended on its own page, counts too, back on Today (%s)', async where => {
  mockFocus.on = false;
  open([]);
  await render(<Today />);
  if (where === 'calendar') {
    const s = await render(<Calendar />);
    await fireEvent.press(s.getByText('Add a headache on this day'));
    await show(true);
    await later(5000);
    expect(mockAsked.n).toBe(0); // its time is still a guess
    await show(false);
    mockParams.id = store.getData().entries[0].id;
    const page = await render(<EntryScreen />);
    await fireEvent.press(page.getByText('These times are right'));
  } else {
    await act(async () => { mockParams.id = begin(2).id; });
    const s = await render(<EntryScreen />);
    await fireEvent.press(s.getByText('It stopped just now'));
  }
  await later(5000);
  expect(mockAsked.n).toBe(0); // Today is not showing
  await show(true);
  await later(2000);
  expect(mockAsked.n).toBe(1);
});

test.each(['inactive', 'background'])('(a) the phone is locked or the app left before the ask (%s): dropped for good, and earned again by the next headache', async state => {
  expect(phoneTells.length).toBeGreaterThan(0);
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(500);
  await phone(state);
  await later(3 * HOUR);
  await phone('active');
  await later(5000);
  await show(false); // hours later: a look at the calendar, and back
  await show(true);
  await later(5000);
  expect(mockAsked.n).toBe(0);
  expect(store.getData().settings.rateAsked).toBeUndefined();
  await act(async () => { begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(5000);
  expect(mockAsked.n).toBe(1);
});

test('(a) the app stays open on another screen: ten minutes later it is no longer that moment', async () => {
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await show(false);
  await later(11 * 60_000);
  await show(true);
  await later(5000);
  expect(mockAsked.n).toBe(0);
  expect(store.getData().settings.rateAsked).toBeUndefined();
});

test('(b) the phone refuses to save "asked": nobody is asked, nothing is remembered as asked, no warning, and the next headache asks', async () => {
  open([]);
  const s = await render(<Today />);
  mockWrites.failMark = true;
  await act(async () => { begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(60_000);
  expect(mockAsked.n).toBe(0);
  expect(store.getData().settings.rateAsked).toBeUndefined();
  expect(mockTold).toEqual([]);
  expect(store.allSaved()).toBe(true);
  mockWrites.failMark = false;
  await act(async () => { store.retryPending(); });
  await act(async () => { begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(5000);
  expect(mockAsked.n).toBe(1);
  expect(store.getData().settings.rateAsked).toEqual([1]);
});

test('(c) the end was refused by the phone and saved later: still not a success to ask about', async () => {
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
  mockWrites.fail = true;
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(1000);
  mockWrites.fail = false;
  await act(async () => { store.retryPending(); });
  await later(10_000);
  expect(store.allSaved()).toBe(true);
  expect(mockAsked.n).toBe(0);
});

test('(c) a save refused during the wait, or a warning on the screen, cancels it', async () => {
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(700);
  mockWrites.fail = true;
  await act(async () => { store.setSetting('reportNotes', 'x'); });
  await later(10_000);
  mockWrites.fail = false;
  await act(async () => { store.retryPending(); setCleanupStatus('failed'); begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(10_000);
  expect(mockAsked.n).toBe(0);
  expect(store.getData().settings.rateAsked).toBeUndefined();
});

/** A headache's own page, opened from Recent (or anywhere else) while Today is behind it; `visit` is what is done there, then back to Today. */
async function onItsPage(id: string, visit: (page: Awaited<ReturnType<typeof render>>) => Promise<void>) {
  await show(false);
  mockParams.id = id;
  const page = await render(<EntryScreen />);
  await visit(page);
  await page.unmount();
  await show(true);
}

test('(c) a past headache with a guessed time: asked only once its time is settled and Today is back, and the card follows', async () => {
  open([]);
  const s = await render(<Today />);
  let id = '';
  await act(async () => { id = addPastHeadache(3, dateKey(Date.now() - 48 * HOUR))!; });
  await later(10_000);
  expect(mockAsked.n).toBe(0);
  await onItsPage(id, async () => { await later(5000); }); // opened and closed, nothing said about the time
  await later(10_000);
  expect(mockAsked.n).toBe(0);
  expect(timeIsGuess(store.getData().entries[0])).toBe(true);
  expect(s.getByText(/The time is not known/)).toBeTruthy();
  await onItsPage(id, async () => { await act(async () => { mockSet.Ended(store.getData().entries[0].endAt! + HOUR); }); });
  expect(s.getByText('Saved. It lasted 3 h.')).toBeTruthy();
  expect(s.queryByText(/not known/)).toBeNull();
  await later(2000);
  expect(mockAsked.n).toBe(1);
  expect(store.getData().settings.rateAsked).toEqual([1]);
});

test('settling a guess is a new moment once: opening it or setting its time again is not, even if nothing was asked the first time', async () => {
  open([]);
  await render(<Today />);
  let id = '';
  await act(async () => { id = addPastHeadache(3, dateKey(Date.now() - 48 * HOUR))!; });
  await onItsPage(id, async page => { await fireEvent.press(page.getByText('These times are right')); });
  await later(500);
  await phone('inactive'); // a glance at the notifications before the ask: that moment is gone
  await phone('active');
  await later(5000);
  await onItsPage(id, async () => { await act(async () => { mockSet.Started(store.getData().entries[0].startAt - HOUR); }); });
  await later(10_000);
  expect(mockAsked.n).toBe(0);
});

test('opening the details of a stopped headache again does not earn a rating again', async () => {
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(600);
  await phone('inactive');
  await phone('active');
  await fireEvent.press(s.getByText('Change the time or add details'));
  await onItsPage(store.getData().entries[0].id, async () => { await later(1000); });
  await later(10_000);
  expect(mockAsked.n).toBe(0);
  expect(store.getData().settings.rateAsked).toBeUndefined();
});

test('a stop the phone refused never becomes a moment later, not even when it is saved and its details are opened', async () => {
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
  mockWrites.fail = true;
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(1000);
  mockWrites.fail = false;
  await act(async () => { store.retryPending(); });
  await later(1000);
  await fireEvent.press(s.getByText('Change the time or add details'));
  await onItsPage(store.getData().entries[0].id, async () => { await act(async () => { mockSet.Ended(Date.now() - 60_000); }); });
  await later(10_000);
  expect(store.allSaved()).toBe(true);
  expect(mockAsked.n).toBe(0);
});

test('a guess settled while the phone refuses to save is no moment either', async () => {
  open([]);
  await render(<Today />);
  let id = '';
  await act(async () => { id = addPastHeadache(3, dateKey(Date.now() - 48 * HOUR))!; });
  await onItsPage(id, async page => { mockWrites.fail = true; await fireEvent.press(page.getByText('These times are right')); });
  mockWrites.fail = false;
  await act(async () => { store.retryPending(); });
  await later(10_000);
  expect(store.allSaved()).toBe(true);
  expect(mockAsked.n).toBe(0);
});

test('tries of a few seconds and unsettled guesses do not bring the tenth forward', async () => {
  open([...past(7), { ...attack(20, null), endAt: attack(20, null).startAt + 60_000 }, { ...attack(21, Date.now() - 48 * HOUR), day: dateKey(Date.now() - 71 * HOUR) }], [1]);
  const s = await render(<Today />);
  for (let real = 8; real <= 10; real++) {
    expect(mockAsked.n).toBe(0);
    await act(async () => { begin(1); });
    await fireEvent.press(s.getByText('My headache has stopped'));
    await later(5000);
  }
  expect(mockAsked.n).toBe(1);
  expect(store.getData().settings.rateAsked).toEqual([1, 10]);
});

test('trying the buttons (over in under five minutes) asks nothing and does not use up the first ask', async () => {
  open([]);
  const s = await render(<Today />);
  await act(async () => { store.startAttack(2); });
  await later(4 * 60_000);
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(10_000);
  expect(mockAsked.n).toBe(0);
  expect(store.getData().settings.rateAsked).toBeUndefined();
  await act(async () => { begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(5000);
  expect(mockAsked.n).toBe(1);
});

test.each([0, 1, 2, 5, 12])('updating from the live version with %d headaches: opening, tabs and coming back ask nothing', async n => {
  open(past(n), n >= 3 ? [3] : undefined);
  await render(<Today />);
  await later(5000);
  await show(false);
  await show(true);
  await phone('background');
  await later(HOUR);
  await phone('active');
  await later(5000);
  expect(mockAsked.n).toBe(0);
});

test('a stop taken back during the wait asks nothing', async () => {
  open([]);
  const s = await render(<Today />);
  await act(async () => { begin(2); });
  await fireEvent.press(s.getByText('My headache has stopped'));
  await later(1000);
  await fireEvent.press(s.getByText("It hasn't stopped yet"));
  await later(10_000);
  expect(mockAsked.n).toBe(0);
  expect(store.getData().entries[0].endAt).toBeNull();
});
