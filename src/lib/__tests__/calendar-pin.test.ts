/// <reference types="jest" />
// Rule 42e: every date format names the Western calendar, so a phone set to the Buddhist, Japanese or Islamic
// calendar shows the same year and month the app works with. A time-only format is fine either way.
// 41z / 42u: each call is read whole, even when its options run over several lines, and the check is shown to catch
// an unpinned format and pass a pinned one.
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

import { callArgs } from './scan-jsx';

const SRC = join(__dirname, '..', '..');
function files(d: string): string[] {
  return readdirSync(d).flatMap(n => {
    const p = join(d, n);
    if (n === '__tests__' || n === 'node_modules') return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

const FORMATTERS = ['Intl\\.DateTimeFormat', 'toLocaleDateString', 'toLocaleString'];
/** The argument text of each date format in a file that shows a date part but does not name the Western calendar. */
const unpinned = (s: string) =>
  callArgs(s, FORMATTERS).filter(a => /\b(year|month|day|weekday|dateStyle)\b/.test(a) && !/calendar:\s*'gregory'/.test(a));

it('the check catches an unpinned date format, even split over lines, and passes a pinned or time-only one', () => {
  expect(unpinned("const f = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });")).toHaveLength(1);
  expect(unpinned("const f = new Intl.DateTimeFormat(undefined, {\n  calendar: 'gregory',\n  month: 'long',\n});\nconst g = new Intl.DateTimeFormat(\n  undefined,\n  { day: 'numeric' },\n);")).toHaveLength(1);
  expect(unpinned("d.toLocaleDateString(undefined, { weekday: 'long' })")).toHaveLength(1);
  expect(unpinned("const f = new Intl.DateTimeFormat(undefined, {\n  calendar: 'gregory',\n  month: 'long',\n});")).toEqual([]);
  expect(unpinned("const t = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });")).toEqual([]);
});

it('every Intl date format pins the Western calendar', () => {
  const bad: string[] = [];
  for (const f of files(SRC)) for (const a of unpinned(readFileSync(f, 'utf8'))) bad.push(`${f.slice(SRC.length + 1)}: ${a.replace(/\s+/g, ' ')}`);
  expect(bad).toEqual([]);
});

it.each(['th-TH', 'ja-JP-u-ca-japanese', 'en-US-u-ca-islamic', 'en-GB-u-ca-buddhist'])('%s gives 2026 with the pinned calendar', loc => {
  const s = new Intl.DateTimeFormat(loc, { calendar: 'gregory', day: 'numeric', month: 'short', year: 'numeric', numberingSystem: 'latn' })
    .format(new Date(Date.UTC(2026, 9, 13, 12)));
  expect(s).toContain('2026');
});
