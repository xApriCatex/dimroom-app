// The first five minutes (1.1.0): a headache now is saved in two taps, someone with none now can add their last one, what
// was saved is said out loud with a way to put the time right, and nothing paid stands above the log button.
/* eslint-disable @typescript-eslint/no-require-imports -- a fake's own parts are loaded inside it */
import { act, fireEvent, render } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, Platform } from 'react-native';

import Past from '../../app/past';
import Report from '../../app/(tabs)/report';
import Today from '../../app/(tabs)/index';
import EntryScreen from '../../app/entry/[id]';
import Welcome from '../../app/welcome';
import { type Data, dateKey, type Entry, noonOf } from '../model';
import * as store from '../store';
import type { WriteOp } from '../tables';

const HOUR = 3_600_000;
const mockNav: string[] = [];
const mockDisk = { fail: false, batches: [] as WriteOp[][] };
const mockPlus = { has: false };
const mockParams = { id: '' };
jest.mock('../db', () => ({
  loadAll: () => ({ entries: [], medicines: [], doses: [], tags: [], settings: {} }),
  put: () => {}, del: () => {}, putSetting: () => {}, replaceAll: () => true, repairs: () => 0,
  batch: (ops: WriteOp[]) => { if (mockDisk.fail) throw new Error('database or disk is full'); mockDisk.batches.push(ops); },
}));
jest.mock('expo-router', () => ({
  Redirect: () => null, useFocusEffect: () => {}, useLocalSearchParams: () => mockParams,
  router: {
    push: (to: string | { params: { id: string } }) => { mockNav.push(typeof to === 'string' ? `push ${to}` : `entry ${to.params.id}`); },
    replace: (to: string) => { mockNav.push(`replace ${to}`); }, back: () => { mockNav.push('back'); },
  },
}));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => {}, selectionAsync: () => {}, notificationAsync: () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/confirm', () => ({ notify: () => {}, confirm: () => Promise.resolve(false) }));
jest.mock('@/components/time-field', () => ({ TimeField: () => null }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ has: mockPlus.has }), plusNow: () => mockPlus.has }));

const DAY_TWO = new Date(2026, 11, 24, 9, 12).getTime();
const attack = (o: Partial<Entry>): Entry => ({ id: 'a', kind: 'attack', startAt: DAY_TWO - 15 * HOUR, endAt: null, severity: 2, day: null, notes: '', tags: [], createdAt: 0, updatedAt: 0, ...o });
function open(entries: Entry[], settings: Partial<Data['settings']> = {}) {
  expect(store.replaceAllData({ entries, medicines: [], doses: [], tags: [{ id: 't', type: 'symptom', label: 'Aura', hidden: false, sort: 0 }],
    settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3, ...settings } })).toBe(true);
  mockDisk.batches.length = 0;
}
const later = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const phoneTells = (AppState.addEventListener as unknown as jest.Mock).mock.calls.filter(c => c[0] === 'change').map(c => c[1] as (s: string) => void);
const phone = (state: string) => act(async () => { phoneTells.forEach(f => f(state)); });
const entries = () => store.getData().entries;

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'], now: DAY_TWO });
  Platform.OS = 'ios';
  mockNav.length = 0; mockDisk.fail = false; mockPlus.has = false;
  phoneTells.forEach(f => f('background')); // each test starts from an app just opened
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('a headache now, straight from the welcome', () => {
  test('two taps: saved as running now, and the welcome never comes back; both in one write', async () => {
    open([], { onboarded: false });
    const s = await render(<Welcome />);
    await fireEvent.press(s.getByText('I have a headache now'));
    expect(entries()).toEqual([]);
    await later(600);
    await fireEvent.press(s.getByText('Severe'));
    await fireEvent.press(s.getByText('Severe')); // a shaky second tap
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toMatchObject({ kind: 'attack', severity: 3, endAt: null });
    expect(Math.abs(entries()[0].startAt - Date.now())).toBeLessThan(1000);
    expect(store.getData().settings).toMatchObject({ onboarded: true, dailyMode: false });
    expect(mockDisk.batches.map(b => b.map(o => (o.kind === 'setting' ? o.key : o.kind)))).toEqual([['put', 'onboarded']]);
    expect(mockNav).toEqual(['replace /']);
  });

  test('the second half of a double tap does not choose how bad it is, and Back returns to the question', async () => {
    open([], { onboarded: false });
    const s = await render(<Welcome />);
    await fireEvent.press(s.getByText('I have a headache now'));
    await later(200);
    await fireEvent.press(s.getByText('Moderate'));
    expect(entries()).toEqual([]);
    await fireEvent.press(s.getByText('Back'));
    expect(s.getByText('Attacks that start and stop')).toBeTruthy();
    expect(store.getData().settings.onboarded).toBe(false);
  });
});

describe('no headache right now', () => {
  test('an empty Today offers a past one; a diary with something in it does not', async () => {
    open([]);
    const s = await render(<Today />);
    await fireEvent.press(s.getByText('Add a past headache'));
    expect(mockNav).toEqual(['push /past']);
    await act(async () => { store.startAttack(1); });
    expect(s.queryByText('Add a past headache')).toBeNull();
  });

  test.each([[/^Yesterday/, 1], [/^Tue/, 2], [/^Mon/, 3]] as const)('%s and how bad: saved on that day, nothing before the last tap', async (label, back) => {
    open([]);
    const s = await render(<Past />);
    await later(600);
    await fireEvent.press(s.getByText(label));
    await fireEvent.press(s.getByText('Severe')); // too soon after the day: ignored
    expect(entries()).toEqual([]);
    await later(600);
    await fireEvent.press(s.getByText('Mild'));
    const day = dateKey(DAY_TWO - back * 24 * HOUR);
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toMatchObject({ kind: 'attack', severity: 1, startAt: noonOf(day), endAt: noonOf(day) + 2 * HOUR });
    expect(mockNav).toEqual(['back']);
  });

  test('earlier today is in the past and not zero minutes long', async () => {
    open([]);
    const s = await render(<Past />);
    await later(600);
    await fireEvent.press(s.getByText('Earlier today'));
    await later(600);
    await fireEvent.press(s.getByText('Moderate'));
    const e = entries()[0];
    expect(dateKey(e.startAt)).toBe('2026-12-24');
    expect(e.endAt! - e.startAt).toBe(2 * HOUR);
    expect(e.endAt!).toBeLessThanOrEqual(Date.now());
  });

  test('43dm: midnight passes with the sheet open: the day saved is the one that was tapped', async () => {
    jest.setSystemTime(new Date(2026, 11, 24, 23, 59, 50).getTime());
    open([]);
    const s = await render(<Past />);
    await later(600);
    await fireEvent.press(s.getByText(/^Yesterday/));
    await later(60_000);
    await fireEvent.press(s.getByText('Mild'));
    expect(dateKey(entries()[0].startAt)).toBe('2026-12-23');
  });

  test('Today says the time is not known, until it is settled on its own page', async () => {
    open([]);
    const past = await render(<Past />);
    await later(600);
    await fireEvent.press(past.getByText(/^Yesterday/));
    await later(600);
    await fireEvent.press(past.getByText('Severe'));
    mockNav.length = 0;
    const s = await render(<Today />);
    expect(s.getByText(/^Saved for .*23/)).toBeTruthy();
    expect(s.getByText(/^Severe\. The time is not known: 12:00.* to (14:00|2:00).* is Dimroom's guess\. Set the real one if you remember it; if not, leave it as it is\.$/)).toBeTruthy();
    expect(s.queryByText("It hasn't stopped yet")).toBeNull();
    await fireEvent.press(s.getByText('Set the time or add details'));
    expect(mockNav).toEqual([`entry ${entries()[0].id}`]);
    mockParams.id = entries()[0].id;
    const page = await render(<EntryScreen />);
    expect(s.getByText(/The time is not known/)).toBeTruthy(); // opening it is not settling it
    await fireEvent.press(page.getByText('These times are right'));
    expect(s.queryByText(/not known/)).toBeNull();
    expect(s.getByText('Saved. It lasted 2 h.')).toBeTruthy();
    expect(s.queryByText("It hasn't stopped yet")).toBeNull(); // yesterday's headache is not one that may still be going
  });
});

describe('a headache that has stopped', () => {
  test('day two: what was saved is said, with the length and a way to put the end right', async () => {
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    open([attack({})]);
    const s = await render(<Today />);
    expect(s.queryByText(/You can put the phone down/)).toBeNull();
    await fireEvent.press(s.getByText('My headache has stopped'));
    expect(s.getByText('Saved. It lasted 15 h.')).toBeTruthy();
    expect(say).toHaveBeenCalledWith('Saved. It lasted 15 h.');
    expect(s.getByText(/^Moderate, ended 0?9:12.*It's on your calendar\. If it stopped earlier than that, change the time\.$/)).toBeTruthy();
    await later(600);
    await fireEvent.press(s.getByText('Change the time or add details'));
    expect(mockNav).toEqual(['entry a']);
    mockParams.id = 'a';
    await render(<EntryScreen />);
    expect(s.queryByText(/If it stopped earlier/)).toBeNull();
  });

  test('a shaky double tap on stop opens nothing and takes nothing back; one on "It hasn\'t stopped yet" does not stop it again', async () => {
    open([attack({})]);
    const s = await render(<Today />);
    await fireEvent.press(s.getByText('My headache has stopped'));
    await later(200);
    await fireEvent.press(s.getByText('Log a headache'));
    await fireEvent.press(s.getByText('Change the time or add details'));
    await fireEvent.press(s.getByText("It hasn't stopped yet"));
    expect(mockNav).toEqual([]);
    expect(entries()[0].endAt).toBe(DAY_TWO);
    await later(600);
    await fireEvent.press(s.getByText("It hasn't stopped yet"));
    expect(entries()[0].endAt).toBeNull();
    await later(200);
    await fireEvent.press(s.getByText('My headache has stopped'));
    expect(entries()[0].endAt).toBeNull();
    await later(600);
    await fireEvent.press(s.getByText('My headache has stopped'));
    expect(entries()[0].endAt).not.toBeNull();
    await later(600);
    await fireEvent.press(s.getByText('Log a headache'));
    expect(mockNav).toEqual(['push /log']);
  });

  test('never says saved when the phone refused it', async () => {
    open([attack({})]);
    const s = await render(<Today />);
    mockDisk.fail = true;
    await fireEvent.press(s.getByText('My headache has stopped'));
    expect(s.getByText('Noted, not saved yet')).toBeTruthy();
    expect(s.queryByText(/^Saved/)).toBeNull();
    mockDisk.fail = false;
    await act(async () => { store.retryPending(); });
    expect(s.getByText('Saved. It lasted 15 h.')).toBeTruthy();
  });

  test('the card goes when the phone is put away, when the headache is deleted and when the next one begins', async () => {
    open([attack({})]);
    const s = await render(<Today />);
    await fireEvent.press(s.getByText('My headache has stopped'));
    await phone('inactive'); // the rating sheet itself, or a glance at the notifications
    expect(s.getByText(/^Saved\. It lasted/)).toBeTruthy();
    await phone('background');
    expect(s.queryByText(/^Saved\. It lasted/)).toBeNull();
    let id = '';
    await act(async () => { id = store.startAttack(2, Date.now() - HOUR).id; });
    await later(600);
    await fireEvent.press(s.getByText('My headache has stopped'));
    expect(s.getByText(/^Saved\. It lasted/)).toBeTruthy();
    await act(async () => { store.startAttack(1); });
    expect(s.queryByText(/^Saved\. It lasted/)).toBeNull();
    await act(async () => { store.removeEntry(store.getData().entries.find(e => e.endAt === null)!.id); });
    expect(s.queryByText(/^Saved\. It lasted/)).toBeNull(); // the one before does not come back
    await act(async () => { store.removeEntry(id); });
    expect(s.queryByText(/^Saved\. It lasted/)).toBeNull();
  });

  test('a headache just begun says the phone can be put down, but not while it is unsaved', async () => {
    open([]);
    const s = await render(<Today />);
    await act(async () => { store.startAttack(2); });
    expect(s.getByText(/You can put the phone down\. Tap below when it stops\./)).toBeTruthy();
    mockDisk.fail = true;
    await act(async () => { store.updateEntry(entries()[0].id, { severity: 3 }); });
    expect(s.queryByText(/put the phone down/)).toBeNull();
  });
});

describe('what is paid never stands in the way', () => {
  const order = (tree: unknown, ...words: string[]) => words.map(w => JSON.stringify(tree).indexOf(w));

  test('a headache most days, no Plus: the log button comes first, and the card says what is free', async () => {
    open([], { dailyMode: true });
    const s = await render(<Today />);
    const [log, plus] = order(s.toJSON(), 'Log a headache', 'See Dimroom Plus');
    expect(log).toBeGreaterThan(-1);
    expect(plus).toBeGreaterThan(log);
    expect(s.getByText(/^A headache most days\? Log it once and leave it running: every day counts until you say it has stopped\./)).toBeTruthy();
    expect(s.queryByText(/The ratings you already gave/)).toBeNull(); // none were given
  });

  test('someone who has rated days is told they stay', async () => {
    open([attack({ id: 'r', kind: 'day', day: '2026-12-20', startAt: noonOf('2026-12-20') })], { dailyMode: true });
    const s = await render(<Today />);
    expect(s.getByText('Rating each day in one tap is part of Dimroom Plus. The ratings you already gave stay on your calendar.')).toBeTruthy();
  });

  test('what the card promises is what the diary counts: one left running for a week is a headache day each day', async () => {
    open([attack({ startAt: new Date(2026, 11, 18, 8).getTime() })], { dailyMode: true });
    const s = await render(<Today />);
    expect(JSON.stringify(s.toJSON())).toMatch(/"7"\]?[\s\S]{0,400}headache days/);
  });

  test('the empty Report offers to make one now only to someone who can', async () => {
    open([]);
    const free = await render(<Report />);
    expect(free.getByText('Nothing logged yet. The report fills in as you log headaches.')).toBeTruthy();
    await free.unmount();
    mockPlus.has = true;
    const paid = await render(<Report />);
    expect(paid.getByText(/you can still make one now/)).toBeTruthy();
  });
});
