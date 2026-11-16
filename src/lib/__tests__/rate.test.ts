// The rating prompt is asked only at a calm moment: no headache running, the last one over 6+ hours ago, at 3 and
// 10 headaches, each once; nothing is asked if the "asked" mark could not be saved.
import { DEFAULT_SETTINGS, type Data, type Entry } from '../model';
import { askIfCalm, rateDue } from '../rate';

const mockAsked: number[] = [];
jest.mock('expo-store-review', () => ({
  isAvailableAsync: async () => true,
  requestReview: async () => { mockAsked.push(1); },
}));

const H = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 7, 12);
const attack = (i: number, endAt: number | null = NOW - 24 * H): Entry =>
  ({ id: `e${i}`, kind: 'attack', startAt: NOW - (48 + i) * H, endAt, severity: 2, notes: '', tags: [], createdAt: 0, updatedAt: 0 } as unknown as Entry);
const diary = (entries: Entry[], rateAsked: number[] = []): Data =>
  ({ entries, medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS, onboarded: true, rateAsked } });
const n = (k: number) => Array.from({ length: k }, (_, i) => attack(i));

const settle = async (p: Promise<void>) => { await jest.advanceTimersByTimeAsync(2000); await p; };

beforeEach(() => { mockAsked.length = 0; jest.useFakeTimers(); });
afterEach(() => jest.useRealTimers());

test('due at 3 and 10 headaches, once each', () => {
  expect(rateDue(diary(n(2)), NOW)).toEqual([]);
  expect(rateDue(diary(n(3)), NOW)).toEqual([3]);
  expect(rateDue(diary(n(3), [3]), NOW)).toEqual([]);
  expect(rateDue(diary(n(10), [3]), NOW)).toEqual([10]);
  expect(rateDue(diary(n(12)), NOW)).toEqual([3, 10]); // a restored diary: both marked, one prompt
});

test('never mid-attack or soon after one', () => {
  expect(rateDue(diary([...n(3), attack(9, null)]), NOW)).toEqual([]);
  expect(rateDue(diary([...n(2), attack(9, NOW - 2 * H)]), NOW)).toEqual([]);
  expect(rateDue(diary([...n(2), attack(9, NOW - 7 * H)]), NOW)).toEqual([3]);
});

test('daily ratings do not count as headaches', () => {
  const days = [0, 1, 2].map(i => ({ ...attack(i), kind: 'day', day: '2026-11-0' + (i + 1) } as unknown as Entry));
  expect(rateDue(diary(days), NOW)).toEqual([]);
});

test('a damaged "asked" setting is treated as nothing asked, not a crash', () => {
  const d = diary(n(3));
  (d.settings as unknown as Record<string, unknown>).rateAsked = 'oops';
  expect(rateDue(d, NOW)).toEqual([3]);
});

test('marks first, then asks; asks nothing when the mark is not saved', async () => {
  const saved: number[][] = [];
  await settle(askIfCalm(() => diary(n(12)), a => { saved.push(a); return true; }, () => NOW));
  expect(saved).toEqual([[3, 10]]);
  expect(mockAsked).toEqual([1]);
  mockAsked.length = 0;
  await settle(askIfCalm(() => diary(n(3)), () => false, () => NOW));
  expect(mockAsked).toEqual([]);
});

test('rechecks after the wait: a headache logged meanwhile, or leaving Today, cancels it', async () => {
  const saved: number[][] = [];
  let d = diary(n(3));
  const p = settle(askIfCalm(() => d, a => { saved.push(a); return true; }, () => NOW));
  d = diary([...n(3), attack(9, null)]);
  await p;
  expect(saved).toEqual([]);
  expect(mockAsked).toEqual([]);
  await settle(askIfCalm(() => diary(n(3)), a => { saved.push(a); return true; }, () => NOW, () => false));
  expect(saved).toEqual([]);
  expect(mockAsked).toEqual([]);
});
