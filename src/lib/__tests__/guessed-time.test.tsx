// A past headache is saved with a time Dimroom guessed (noon to two). It stays marked as a guess, on every screen, until the
// person sets a time or says it is right on its own page, however that page was opened (outside read of 1.1.0, 2026-12-24).
/* eslint-disable @typescript-eslint/no-require-imports -- a fake's own parts are loaded inside it */
import { act, fireEvent, render } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, Platform } from 'react-native';

import Calendar from '../../app/(tabs)/calendar';
import Today from '../../app/(tabs)/index';
import EntryScreen from '../../app/entry/[id]';
import Past from '../../app/past';
import { toCsv } from '../csv';
import { addPastHeadache, setTimes } from '../just-over';
import { dateKey, type Entry, noonOf, timeIsGuess } from '../model';
import * as store from '../store';

const HOUR = 3_600_000;
const NOW = new Date(2026, 11, 24, 9, 12).getTime(); // a Thursday
const YESTERDAY = '2026-12-23';
const mockNav: string[] = [];
const mockParams = { id: '' };
const mockDisk = { fail: false };
const mockBuzz = { n: 0 };
type Picker = { value: Date; onChange: (e: { type: string }, d?: Date) => void };
const mockPickers: Record<string, Picker> = {};
jest.mock('../db', () => ({
  loadAll: () => ({ entries: [], medicines: [], doses: [], tags: [], settings: {} }),
  put: () => {}, del: () => {}, putSetting: () => {}, replaceAll: () => true, repairs: () => 0,
  batch: () => { if (mockDisk.fail) throw new Error('database or disk is full'); },
}));
jest.mock('expo-router', () => ({
  Redirect: () => null, useFocusEffect: () => {}, useLocalSearchParams: () => mockParams,
  router: {
    push: (to: string | { params: { id: string } }) => { mockNav.push(typeof to === 'string' ? `push ${to}` : `entry ${to.params.id}`); },
    replace: () => {}, back: () => { mockNav.push('back'); },
  },
}));
jest.mock('@react-native-community/datetimepicker', () => function Picker(p: Picker & { accessibilityLabel: string }) { mockPickers[p.accessibilityLabel] = p; return null; });
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: async () => { mockBuzz.n++; }, ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/confirm', () => ({ notify: () => {}, confirm: () => Promise.resolve(true) }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ has: false }), plusNow: () => false }));

const attack = (o: Partial<Entry>): Entry => ({ id: 'a', kind: 'attack', startAt: NOW - 15 * HOUR, endAt: null, severity: 2, day: null, notes: '', tags: [], createdAt: 0, updatedAt: 0, ...o });
function open(entries: Entry[] = [], haptics = false) {
  expect(store.replaceAllData({ entries, medicines: [{ id: 'm', name: 'Triptan', limitDays: null, hidden: false, sort: 0 }], doses: [], tags: [{ id: 't', type: 'symptom', label: 'Aura', hidden: false, sort: 0 }],
    settings: { onboarded: true, dailyMode: false, haptics, reportNotes: '', reportMonths: 3 } })).toBe(true);
}
const later = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const phoneTells = (AppState.addEventListener as unknown as jest.Mock).mock.calls.filter(c => c[0] === 'change').map(c => c[1] as (s: string) => void);
const phone = (state: string) => act(async () => { phoneTells.forEach(f => f(state)); });
const entry = () => store.getData().entries[0];
const pick = (label: string, ms: number, type = 'set') => act(async () => { mockPickers[label].onChange({ type }, new Date(ms)); });
/** A headache added for yesterday, and the page it opens. */
async function pageOfGuess() {
  await act(async () => { mockParams.id = addPastHeadache(2, YESTERDAY)!; });
  return render(<EntryScreen />);
}

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'], now: NOW });
  Platform.OS = 'ios';
  mockNav.length = 0; mockDisk.fail = false; mockBuzz.n = 0;
  phoneTells.forEach(f => f('background')); // each test starts from an app just opened
  open();
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('the mark stays until the person settles the time', () => {
  test('the phone put away, the page opened and closed, how bad and a note changed: still a guess, and every screen says so', async () => {
    const page = await pageOfGuess();
    expect(page.getByText('Time not known')).toBeTruthy();
    expect(page.getByText(/^The times below are Dimroom's guess\. Set the real ones if you remember them\. If you don't, leave them:/)).toBeTruthy();
    expect(page.queryByText(/^Lasted/)).toBeNull();
    await pick('Started', noonOf(YESTERDAY), 'dismissed'); // iOS reports a picker that was only opened and closed
    await pick('Ended', noonOf(YESTERDAY) + 2 * HOUR); // or set back to the time it showed
    await fireEvent.press(page.getByText('Severe'));
    await fireEvent.press(page.getByText('Aura'));
    await act(async () => { store.updateEntry(mockParams.id, { notes: 'after lunch?' }); });
    await fireEvent.press(page.getByText('Done'));
    await page.unmount();
    await phone('background');
    expect(entry()).toMatchObject({ severity: 3, notes: 'after lunch?', tags: ['t'], startAt: noonOf(YESTERDAY), endAt: noonOf(YESTERDAY) + 2 * HOUR });
    expect(timeIsGuess(entry())).toBe(true);
    const today = await render(<Today />);
    expect(today.getByText('Wed 23 Dec · time not known')).toBeTruthy();
    expect(today.getByLabelText(/^Wed 23 Dec · time not known, Severe/)).toBeTruthy();
    expect(JSON.stringify(today.toJSON())).not.toMatch(/12:00|2 h/);
    const calendar = await render(<Calendar />);
    await fireEvent.press(calendar.getByLabelText(/^Wednesday,? 23 December, Severe/)); // the day itself is shaded as always
    expect(calendar.getByText('Wed 23 Dec · time not known')).toBeTruthy();
  });

  test('deleted and brought back with Undo, it is still a guess', async () => {
    await act(async () => { mockParams.id = addPastHeadache(1, YESTERDAY)!; });
    await act(async () => { store.removeEntry(mockParams.id); store.undoDelete(); });
    expect(timeIsGuess(entry())).toBe(true);
  });

  test('a time set on its page ends it, whichever of the two', async () => {
    for (const [label, change] of [['Started', -3 * HOUR], ['Ended', 5 * HOUR]] as const) {
      open();
      const page = await pageOfGuess();
      await pick(label, noonOf(YESTERDAY) + change);
      expect(timeIsGuess(entry())).toBe(false);
      expect(page.queryByText('Time not known')).toBeNull();
      expect(page.getByText('Lasted 5 h')).toBeTruthy();
      await page.unmount();
    }
  });

  test('"These times are right" ends it and changes neither time', async () => {
    const page = await pageOfGuess();
    await fireEvent.press(page.getByText('These times are right'));
    expect(entry()).toMatchObject({ startAt: noonOf(YESTERDAY), endAt: noonOf(YESTERDAY) + 2 * HOUR, day: null });
    expect(page.getByText('Lasted 2 h')).toBeTruthy();
    expect(page.queryByText('These times are right')).toBeNull();
    const today = await render(<Today />);
    expect(today.getByText(/^Wed 23 Dec · 12:00 · 2 h$/)).toBeTruthy();
  });

  test('it cannot be turned into a running headache that counts from a guessed start; once the start is set it can', async () => {
    const page = await pageOfGuess();
    expect(page.queryByText("It hasn't stopped yet")).toBeNull();
    await pick('Started', noonOf(YESTERDAY) - HOUR);
    await fireEvent.press(page.getByText("It hasn't stopped yet"));
    expect(entry()).toMatchObject({ startAt: noonOf(YESTERDAY) - HOUR, endAt: null, day: null });
  });

  test('a headache with its own times is never marked: started and stopped, or changed on its page', async () => {
    await act(async () => { mockParams.id = store.startAttack(2, NOW - 5 * HOUR).id; });
    const page = await render(<EntryScreen />);
    await fireEvent.press(page.getByText('It stopped just now'));
    expect(page.getByText('Lasted 5 h')).toBeTruthy();
    expect(page.queryByText('Time not known')).toBeNull();
    expect(timeIsGuess(entry())).toBe(false);
  });
});

describe('the Calendar makes the same guess and treats it the same', () => {
  test('marked, its page opens, and Today says the time is not known until it is settled there', async () => {
    const calendar = await render(<Calendar />);
    await fireEvent.press(calendar.getByLabelText(/^Tuesday,? 22 December/));
    await fireEvent.press(calendar.getByText('Add a headache on this day'));
    expect(entry()).toMatchObject({ severity: 2, day: '2026-12-22', startAt: noonOf('2026-12-22'), endAt: noonOf('2026-12-22') + 2 * HOUR });
    expect(mockNav).toEqual([`entry ${entry().id}`]);
    expect(calendar.getByText('Tue 22 Dec · time not known')).toBeTruthy();
    const today = await render(<Today />);
    expect(today.getByText(/^Moderate\. The time is not known: 12:00 to 14:00 is Dimroom's guess\. Set the real one if you remember it; if not, leave it as it is\.$/)).toBeTruthy();
    mockParams.id = entry().id;
    const page = await render(<EntryScreen />);
    expect(today.getByText(/^Moderate\. The time is not known/)).toBeTruthy(); // opening it settles nothing
    await fireEvent.press(page.getByText('These times are right'));
    expect(today.queryByText(/not known/)).toBeNull();
    expect(today.getByText('Saved. It lasted 2 h.')).toBeTruthy();
  });
});

describe('a medicine added while the time was a guess', () => {
  test('its time is not known either; it goes along when the start is set, also while the wheel is still turning', async () => {
    const page = await pageOfGuess();
    await fireEvent.press(page.getByText('Add medicine taken'));
    await fireEvent.press(page.getByText('Triptan'));
    expect(page.getAllByText('Time not known')).toHaveLength(2); // the headache's and the medicine's
    expect(toCsv(store.getData())).toContain(`Triptan,${YESTERDAY},,${YESTERDAY},`);
    await pick('Started', noonOf(YESTERDAY) - 4 * HOUR);
    await pick('Started', noonOf(YESTERDAY) - 4 * HOUR - 30 * 60_000); // hours first, then minutes
    expect(entry().startAt).toBe(noonOf(YESTERDAY) - 4.5 * HOUR);
    expect(store.getData().doses[0].takenAt).toBe(entry().startAt);
    expect(page.queryByText('Time not known')).toBeNull();
    expect(toCsv(store.getData())).toContain(`Triptan,${YESTERDAY} 07:30,,${YESTERDAY} 07:30,`);
  });

  test('one whose time the person set stays where it was put, and is known', async () => {
    const page = await pageOfGuess();
    await fireEvent.press(page.getByText('Add medicine taken'));
    await fireEvent.press(page.getByText('Triptan'));
    await pick('Taken', noonOf(YESTERDAY) + HOUR);
    expect(page.getAllByText('Time not known')).toHaveLength(1);
    await pick('Started', noonOf(YESTERDAY) - HOUR);
    expect(store.getData().doses[0].takenAt).toBe(noonOf(YESTERDAY) + HOUR);
  });

  test('a headache with its own times keeps its medicine where it is when the start is changed, as before', async () => {
    open([attack({ endAt: NOW - 10 * HOUR })]);
    mockParams.id = 'a';
    const page = await render(<EntryScreen />);
    await fireEvent.press(page.getByText('Add medicine taken'));
    await fireEvent.press(page.getByText('Triptan'));
    await pick('Started', NOW - 14 * HOUR);
    expect(entry().startAt).toBe(NOW - 14 * HOUR);
    expect(store.getData().doses[0].takenAt).toBe(NOW - 15 * HOUR);
  });
});

describe('a day in the future is never saved', () => {
  test("the phone's date moves back while the sheet is open: nothing is saved, it says why, and the day is chosen again", async () => {
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const s = await render(<Past />);
    await later(600);
    await fireEvent.press(s.getByText('Earlier today')); // 24 December
    await later(600);
    jest.setSystemTime(NOW - 24 * HOUR); // 23 December
    await fireEvent.press(s.getByText('Severe'));
    expect(store.getData().entries).toEqual([]);
    expect(mockNav).toEqual([]);
    expect(s.getByText('The date on this phone has changed, so nothing was saved yet. Choose the day again.')).toBeTruthy();
    expect(say).toHaveBeenCalledWith('The date on this phone has changed, so nothing was saved yet. Choose the day again.');
    await fireEvent.press(s.getByText(/^Yesterday, Tue/)); // the second half of a shaky double tap
    expect(s.queryByText('How bad was it?')).toBeNull();
    await later(600);
    await fireEvent.press(s.getByText(/^Yesterday, Tue 22 Dec/)); // the list is the new date's
    await later(600);
    await fireEvent.press(s.getByText('Severe'));
    expect(entry()).toMatchObject({ severity: 3, day: '2026-12-22', startAt: noonOf('2026-12-22') });
    expect(mockNav).toEqual(['back']);
  });

  test('nor from the Calendar, nor by any other way in', async () => {
    const calendar = await render(<Calendar />);
    jest.setSystemTime(NOW - 24 * HOUR);
    await fireEvent.press(calendar.getByText('Add a headache on this day'));
    expect(addPastHeadache(1, dateKey(NOW))).toBeNull();
    expect(store.getData().entries).toEqual([]);
    expect(mockNav).toEqual([]);
  });
});

describe('no buzz for a tap that is ignored', () => {
  test('how bad it was: too soon is silent, the real tap buzzes once, a second one is silent', async () => {
    open([], true);
    const s = await render(<Past />);
    await fireEvent.press(s.getByText('Earlier today')); // too soon after the sheet opened
    expect(mockBuzz.n).toBe(0);
    await later(600);
    await fireEvent.press(s.getByText('Earlier today'));
    expect(mockBuzz.n).toBe(1);
    await fireEvent.press(s.getByText('Mild'));
    expect(mockBuzz.n).toBe(1);
    await later(600);
    await fireEvent.press(s.getByText('Mild'));
    await fireEvent.press(s.getByText('Mild'));
    expect(mockBuzz.n).toBe(2);
    expect(store.getData().entries).toHaveLength(1);
  });

  test('Today: the second half of a double tap on stop', async () => {
    open([attack({})], true);
    const s = await render(<Today />);
    await fireEvent.press(s.getByText('My headache has stopped'));
    expect(mockBuzz.n).toBe(1);
    await fireEvent.press(s.getByText('Log a headache'));
    await fireEvent.press(s.getByText('Change the time or add details'));
    expect(mockNav).toEqual([]);
    expect(mockBuzz.n).toBe(1);
    await later(600);
    await fireEvent.press(s.getByText('Log a headache'));
    expect(mockBuzz.n).toBe(2);
  });
});

test('settling the time of a headache that is gone does nothing', () => {
  expect(() => setTimes('gone', { startAt: NOW })).not.toThrow();
  expect(store.getData().entries).toEqual([]);
});
