// B7: the medicine limit field ("Days a month your doctor said"). iOS's number pad types the digits of the phone's
// region, so a phone set to an Arabic or Persian region sends "١٠" for 10. Before the fix that read as no limit.
import { parseLimit } from '../model';

test.each([
  ['10', 10], ['1', 1], ['31', 31],
  ['١٠', 10], // Arabic-Indic 10
  ['۱۵', 15], // Persian 15
  ['१२', 12], // Devanagari 12
  ['８', 8], // full-width 8
  [' 10 ', 10], ['10 days', 10],
])('a typed limit of %p is %p days', (typed, days) => {
  expect(parseLimit(typed)).toBe(days);
});

test.each([[''], ['0'], ['32'], ['99'], ['-'], ['abc'], ['00']])('%p is no limit', typed => {
  expect(parseLimit(typed)).toBeNull();
});

// Codex read: Thai and Gujarati digits were ignored, and pasted "1.5", "-10" or "1e1" were read as 15, 10 and 11.
test.each([
  ['๑๐', 10], // Thai 10
  ['૧૦', 10], // Gujarati 10
  ['১২', 12], // Bengali 12
  ['１０ days', 10],
])('a typed limit of %p is %p days', (typed, days) => {
  expect(parseLimit(typed)).toBe(days);
});

test.each([['1.5'], ['-10'], ['1e1'], ['+5'], ['1,5'], ['5-6'], ['10 days 3']])('%p is no limit, not a guess', typed => {
  expect(parseLimit(typed)).toBeNull();
});

test('on a phone whose JavaScript has no Unicode digit classes, every digit set still works', () => {
  const Real = RegExp;
  let parse!: typeof parseLimit;
  global.RegExp = function (p: string, f?: string) { if (f?.includes('u')) throw new SyntaxError('no \p'); return new Real(p, f); } as unknown as RegExpConstructor;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    jest.isolateModules(() => { parse = require('../model').parseLimit; });
  } finally { global.RegExp = Real; }
  expect([parse('١٠'), parse('๑๒'), parse('10'), parse('1.5')]).toEqual([10, 12, 10, null]);
  // Codex read 2: the fallback knows every script's digits, not only the common ones
  expect([parse('௧௦'), parse('೧೦'), parse('១០'), parse('᠑᠐')]).toEqual([10, 10, 10, 10]);
  expect([parse('10 days'), parse('10 /'), parse('10 days/x')]).toEqual([10, null, null]);
  // Codex read 3: full-width symbols and emoji are not words either; other scripts' words still are
  expect([parse('10 ％'), parse('10 ／'), parse('10 💊'), parse('10 days／garbage')]).toEqual([null, null, null, null]);
  expect([parse('10 أيام'), parse('10 días'), parse('10 दिन'), parse('10 дней'), parse('10 日')]).toEqual([10, 10, 10, 10, 10]);
});

test('Tamil, Kannada, Khmer and Mongolian digits count too (Codex read 2)', () => {
  expect([parseLimit('௧௦'), parseLimit('೧೦'), parseLimit('១០'), parseLimit('᠑᠐')]).toEqual([10, 10, 10, 10]);
});

test('a number followed by a word in any script counts; followed by symbols or slashes it does not (Codex read 2)', () => {
  expect([parseLimit('10 أيام'), parseLimit('10 días'), parseLimit('10 दिन')]).toEqual([10, 10, 10]);
  expect([parseLimit('10 /'), parseLimit('10 %'), parseLimit('10 days/garbage'), parseLimit('10 #')]).toEqual([null, null, null, null]);
});

// Mutation run 2026-11-16: the fallback table lost the 9 of every non-Western script, and two spaces lost the limit.
test('on a phone with no Unicode digit classes, a 9 in Arabic, Persian or Devanagari digits still counts', () => {
  const Real = RegExp;
  let parse!: typeof parseLimit;
  global.RegExp = function (p: string, f?: string) { if (f?.includes('u')) throw new SyntaxError('no \p'); return new Real(p, f); } as unknown as RegExpConstructor;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    jest.isolateModules(() => { parse = require('../model').parseLimit; });
  } finally { global.RegExp = Real; }
  expect([parse('١٩'), parse('۹'), parse('१९'), parse('9')]).toEqual([19, 9, 19, 9]);
});

test('a limit typed with two spaces before the word still counts', () => {
  expect(parseLimit('10  days')).toBe(10);
});
