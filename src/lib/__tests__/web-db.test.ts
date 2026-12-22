/* eslint-disable @typescript-eslint/no-require-imports -- the browser storage file is loaded by its own name */
// Rule 41a for the browser preview: nothing stored is a new diary; something stored that can't be read is an error,
// never an empty diary that the next save would write over.
type WebDb = typeof import('../db');

const KEY = 'dimroom.v2';
let box: Map<string, string>;
let web!: WebDb;

beforeEach(() => {
  box = new Map();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => box.get(k) ?? null,
    setItem: (k: string, v: string) => { box.set(k, v); },
    removeItem: (k: string) => { box.delete(k); },
    get length() { return box.size; },
    key: (i: number) => [...box.keys()][i] ?? null,
  };
  jest.isolateModules(() => { web = require('../db.ts'); });
});
afterEach(() => { delete (globalThis as { localStorage?: unknown }).localStorage; });

test('rule 41a: nothing stored yet opens a new, empty diary', () => {
  expect(web.loadAll().entries).toEqual([]);
});

test.each([
  ['cut-off text', '{"entries":[{"id":"a"'],
  ['not an object', '42'],
  ['an array instead of a diary', '[]'],
  ['an empty saved record', ''],
  ['a list that is not a list', '{"entries":"oops","medicines":[],"doses":[],"tags":[]}'],
])('rule 41a: a stored diary that cannot be read is an error, and a save does not write over it (%s)', (_, text) => {
  box.set(KEY, text);
  expect(() => web.loadAll()).toThrow();
  expect(() => web.put('entry', { id: 'new' })).toThrow();
  expect(box.get(KEY)).toBe(text);
});

test('43be: unavailable browser storage refuses a write instead of reporting it saved', () => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
  expect(() => web.putSetting('haptics', false)).toThrow();
  expect(() => web.writeMeta('plusUntil', null)).toThrow();
});

test('43dk: a deliberate reset keeps a damaged browser diary aside before replacing it', () => {
  box.set(KEY, '');
  const fresh = { entries: [], tags: [], doses: [], medicines: [], settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 as const } };
  web.replaceAll(fresh, true);
  expect(web.loadAll()).toEqual(fresh);
  const archive = [...box.keys()].find(key => key.startsWith(`${KEY}.damaged.`));
  expect(archive && box.get(archive)).toBe('');
});

test('42i / 43dk: a later Delete everything on a readable diary removes the damaged copy kept aside', () => {
  box.set(KEY, '{"entries":[{"id":"PRIVATE"');
  const fresh = { entries: [], tags: [], doses: [], medicines: [], settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 as const } };
  web.replaceAll(fresh, true);
  expect([...box.keys()].some(key => key.startsWith(`${KEY}.damaged.`))).toBe(true);
  web.replaceAll(fresh);
  expect([...box.keys()].some(key => key.startsWith(`${KEY}.damaged.`))).toBe(true);
  web.replaceAll(fresh, true);
  expect([...box.keys()].some(key => key.startsWith(`${KEY}.damaged.`))).toBe(false);
  expect(web.loadAll()).toEqual(fresh);
});

test('a good diary still loads, and a missing list reads as empty', () => {
  box.set(KEY, JSON.stringify({ entries: [{ id: 'e1' }], settings: { haptics: false } }));
  const d = web.loadAll();
  expect(d.entries).toEqual([{ id: 'e1' }]);
  expect(d.medicines).toEqual([]);
  expect(d.settings.haptics).toBe(false);
});

test('rule 41g: lists missing from the stored diary are filled in as empty and counted', () => {
  box.set(KEY, JSON.stringify({ entries: [], settings: {} }));
  expect(web.loadAll().tags).toEqual([]);
  expect(web.repairs()).toBe(3);
  box.set(KEY, JSON.stringify({ entries: [], medicines: [], doses: [], tags: [], settings: {} }));
  web.loadAll();
  expect(web.repairs()).toBe(0);
});

test('43hn: saving a setting preserves the original missing list and its count', () => {
  const original = '{"entries":[],"tags":[],"doses":[]}';
  box.set(KEY, original);
  web.loadAll();
  web.putSetting('dailyMode', true);
  expect([...box.values()]).toContain(original);
  web.loadAll();
  expect(web.repairs()).toBe(1);
});
