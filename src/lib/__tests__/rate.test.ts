// The rating prompt is asked only once a headache was just written down as over, with none running, at 1 and at 10
// headaches, each once; nothing is asked if the "asked" mark could not be saved.
import { DEFAULT_SETTINGS, type Data, type Entry } from '../model';
import { askIfCalm, noteOver, rateDue } from '../rate';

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

beforeEach(() => { mockAsked.length = 0; jest.useFakeTimers(); noteOver('e0'); });
afterEach(() => jest.useRealTimers());

test('due at 1 and 10 headaches, once each', () => {
  expect(rateDue(diary([]))).toEqual([]);
  expect(rateDue(diary(n(1)))).toEqual([1]);
  expect(rateDue(diary(n(9), [1]))).toEqual([]);
  expect(rateDue(diary(n(10), [1]))).toEqual([10]);
  expect(rateDue(diary(n(12)))).toEqual([1, 10]); // a restored diary: both marked, one prompt
  expect(rateDue(diary(n(12), [1, 10]))).toEqual([]);
});

test('only real headaches count towards the tenth: over, five minutes or longer, with times the person has settled', () => {
  const short = (i: number) => ({ ...attack(i), endAt: attack(i).startAt + 4 * 60_000 });
  const guess = (i: number) => ({ ...attack(i), day: '2026-11-05' });
  expect(rateDue(diary([...n(9), short(9)], [1]))).toEqual([]);
  expect(rateDue(diary([...n(9), guess(9)], [1]))).toEqual([]);
  expect(rateDue(diary([...n(10), short(10), guess(11)], [1]))).toEqual([10]);
  expect(rateDue(diary([{ ...attack(0), endAt: attack(0).startAt + 5 * 60_000 }]))).toEqual([1]); // five minutes exactly
});

test('a headache with a guessed time is no reason to ask, however it was written down as over', () => {
  noteOver('e0');
  expect(rateDue(diary([{ ...attack(0), day: '2026-11-05' }]))).toEqual([]);
});

test('someone the older version asked at 3 (and 10) is not asked again at the first', () => {
  expect(rateDue(diary(n(3), [3]))).toEqual([]);
  expect(rateDue(diary(n(10), [3]))).toEqual([10]);
  expect(rateDue(diary(n(30), [3, 10]))).toEqual([]);
});

test('only when one was just written down as over, and never with one running', () => {
  noteOver('gone'); // written down, then deleted
  expect(rateDue(diary(n(5)))).toEqual([]);
  noteOver('e0');
  expect(rateDue(diary([...n(3), attack(9, null)]))).toEqual([]);
  noteOver('e9'); // reopened with "It hasn't stopped yet"
  expect(rateDue(diary([...n(3), attack(9, null)]))).toEqual([]);
});

test('daily ratings do not count as headaches', () => {
  const days = [0, 1, 2].map(i => ({ ...attack(i), kind: 'day', day: '2026-11-0' + (i + 1) } as unknown as Entry));
  expect(rateDue(diary(days))).toEqual([]);
});

test('a damaged "asked" setting is treated as nothing asked, not a crash', () => {
  const d = diary(n(3));
  (d.settings as unknown as Record<string, unknown>).rateAsked = 'oops';
  expect(rateDue(d)).toEqual([1]);
});

test('marks first, then asks; asks nothing when the mark is not saved', async () => {
  const saved: number[][] = [];
  await settle(askIfCalm(() => diary(n(3)), () => false));
  expect(mockAsked).toEqual([]);
  noteOver('e0'); // a refused mark ends that moment; the next headache's end asks
  await settle(askIfCalm(() => diary(n(12)), a => { saved.push(a); expect(mockAsked).toEqual([]); return true; }));
  expect(saved).toEqual([[1, 10]]);
  expect(mockAsked).toEqual([1]);
});

test('rechecks after the wait: a headache logged meanwhile, or leaving Today, cancels it', async () => {
  const saved: number[][] = [];
  let d = diary(n(3));
  const p = settle(askIfCalm(() => d, a => { saved.push(a); return true; }));
  d = diary([...n(3), attack(9, null)]);
  await p;
  await settle(askIfCalm(() => diary(n(3)), a => { saved.push(a); return true; }, () => false));
  expect(saved).toEqual([]);
  expect(mockAsked).toEqual([]);
});
