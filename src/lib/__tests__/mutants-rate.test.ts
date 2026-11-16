// B3 (mutation testing): the rating prompt at its edges.
const mockStore = { available: true, asked: 0 };
jest.mock('expo-store-review', () => ({
  isAvailableAsync: async () => mockStore.available,
  requestReview: async () => { mockStore.asked++; },
}));

import { DEFAULT_SETTINGS, type Data, type Entry } from '../model';
import { askIfCalm, rateDue } from '../rate';

const H = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 7, 12);
const attack = (i: number, endAt: number): Entry =>
  ({ id: `e${i}`, kind: 'attack', startAt: NOW - (48 + i) * H, endAt, severity: 2, day: null, notes: '', tags: [], createdAt: 0, updatedAt: 0 });
const diary = (endAt: number, settings: Partial<Data['settings']> = {}): Data =>
  ({ entries: [0, 1, 2].map(i => attack(i, endAt)), medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS, onboarded: true, ...settings } });
const settle = async (p: Promise<void>) => { await jest.advanceTimersByTimeAsync(2000); await p; };

beforeEach(() => { mockStore.available = true; mockStore.asked = 0; jest.useFakeTimers(); });
afterEach(() => jest.useRealTimers());

test('exactly six hours after the last headache is calm enough', () => {
  expect(rateDue(diary(NOW - 6 * H), NOW)).toEqual([3]);
  expect(rateDue(diary(NOW - 6 * H + 1), NOW)).toEqual([]);
});

test('a diary that never stored an "asked" list is marked with just the count asked', async () => {
  const save = jest.fn(() => true);
  await settle(askIfCalm(() => diary(NOW - 24 * H, { rateAsked: undefined }), save, () => NOW));
  expect(save).toHaveBeenCalledWith([3]);
  expect(mockStore.asked).toBe(1);
});

test('when the phone cannot show the prompt, it is not marked as asked, so it can come later', async () => {
  mockStore.available = false;
  const save = jest.fn(() => true);
  await settle(askIfCalm(() => diary(NOW - 24 * H), save, () => NOW));
  expect(save).not.toHaveBeenCalled();
  expect(mockStore.asked).toBe(0);
});

test('nothing is marked or asked until Today has had its moment to settle', async () => {
  const save = jest.fn(() => true);
  const p = askIfCalm(() => diary(NOW - 24 * H), save, () => NOW);
  await jest.advanceTimersByTimeAsync(1400);
  expect(save).not.toHaveBeenCalled();
  expect(mockStore.asked).toBe(0);
  await settle(p);
  expect(mockStore.asked).toBe(1);
});
