/* eslint-disable @typescript-eslint/no-require-imports -- the store is loaded fresh, after its fakes */
// B8: the phone's clock moved by hand, or by a flight, while a headache is running. Nothing may show a negative
// length, lose the running attack, drop it from its day, or ask for a rating mid-attack. These guard behaviour that
// was already right when the pass was run (2026-11-16).
import { dateKey, daysTouched, duration, ongoing } from '../model';
import { noteOver, rateDue } from '../rate';

jest.mock('expo-sqlite', () => require('../../../test-support/fake-expo-sqlite'));

type Store = typeof import('../store');
const HOUR = 3_600_000;

function startStore(): Store {
  let store!: Store;
  jest.isolateModules(() => {
    jest.doMock('../db', () => jest.requireActual('../db.native'));
    jest.doMock('@/components/confirm', () => ({ notify: jest.fn(), confirm: jest.fn() }));
    const rn = require('react-native');
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation((() => ({ remove() {} })) as never);
    store = require('../store');
  });
  return store;
}

beforeEach(() => {
  require('expo-sqlite').__fake.reset();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

test('clock moved back three days while an attack runs: still running, still on its day, ends with no negative length', () => {
  const started = new Date(2026, 10, 20, 9).getTime();
  jest.setSystemTime(started);
  const s = startStore();
  for (let i = 0; i < 3; i++) { const e = s.startAttack(1, started - (i + 5) * 24 * HOUR); s.endAttack(e.id, started - (i + 5) * 24 * HOUR + HOUR); }
  const live = s.startAttack(3);

  const back = started - 3 * 24 * HOUR; // the phone's clock is now three days earlier
  jest.setSystemTime(back);
  const d = s.getData();
  expect(ongoing(d.entries)?.id).toBe(live.id);
  expect(duration(back - live.startAt)).toBe('under a minute'); // Today's "so far" never reads negative
  expect(daysTouched(d.entries.find(e => e.id === live.id)!, back)).toEqual([dateKey(started)]);
  // One of the three finished headaches just written down as over: without the running one the prompt would be due...
  noteOver(d.entries.find(e => e.id !== live.id)!.id);
  expect(rateDue({ ...d, entries: d.entries.filter(e => e.id !== live.id) })).toEqual([1]);
  expect(rateDue(d)).toEqual([]); // ...but one is running: no rating prompt

  s.endAttack(live.id); // tapped "it stopped" on the moved clock
  const ended = s.getData().entries.find(e => e.id === live.id)!;
  expect(ended.endAt).toBe(ended.startAt);
  expect(duration(ended.endAt! - ended.startAt)).toBe('under a minute');
});

test('clock moved forward past midnight while an attack runs: it touches both days, and only those', () => {
  const started = new Date(2026, 10, 20, 22).getTime();
  jest.setSystemTime(started);
  const s = startStore();
  const live = s.startAttack(2);
  const later = new Date(2026, 10, 21, 1).getTime();
  jest.setSystemTime(later);
  expect(daysTouched(s.getData().entries.find(e => e.id === live.id)!, later)).toEqual(['2026-11-20', '2026-11-21']);
});

// Rule 43fj: every spy (the AppState stand-ins above) is taken back after each test.
afterEach(() => jest.restoreAllMocks());
