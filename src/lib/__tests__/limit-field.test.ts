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

test('on a phone whose JavaScript has no Unicode digit classes, the common digit sets still work', () => {
  const Real = RegExp;
  let parse!: typeof parseLimit;
  global.RegExp = function (p: string, f?: string) { if (f?.includes('u')) throw new SyntaxError('no \p'); return new Real(p, f); } as unknown as RegExpConstructor;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    jest.isolateModules(() => { parse = require('../model').parseLimit; });
  } finally { global.RegExp = Real; }
  expect([parse('١٠'), parse('๑๒'), parse('10'), parse('1.5')]).toEqual([10, 12, 10, null]);
});
