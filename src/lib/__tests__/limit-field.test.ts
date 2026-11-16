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
