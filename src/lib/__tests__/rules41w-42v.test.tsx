// APP-CHECKLIST helper pass, rules 41w-42v.
// 42s / 41x / 41y: nothing can be saved before the first time the backup loader keeps (1 January 1990), from the
//   iPhone picker, the browser picker, the calendar or the store itself, so a diary always restores.
// 42o: the Undo bar ends even when the phone's clock is put back after the delete.
// 42m: a right-to-left name beside other text is isolated, in the PDF report and in the spreadsheet.
// 42r: a backup saved from the app reads back to the same diary.
// 42u: no invisible characters in the app code or the tests.
/* eslint-disable @typescript-eslint/no-require-imports -- the screens are loaded after their fakes are in place */
import { act, fireEvent, render, renderHook } from '@testing-library/react-native';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

import { readBackup, toBackup } from '../backup';
import { toCsv } from '../csv';
import { type Data, DAY, DEFAULT_SETTINGS, EARLIEST, type Entry, FIRST_DAY } from '../model';
import { reportData, reportHtml } from '../report';
import { INVISIBLE } from './scan-jsx';

jest.mock('../db', () => ({
  loadAll: () => ({ entries: [], medicines: [], doses: [], tags: [], settings: { onboarded: true, dailyMode: true, haptics: false, reportNotes: '', reportMonths: 3 } }),
  put: () => {}, del: () => {}, putSetting: () => {}, batch: () => {}, replaceAll: () => {}, repairs: () => 0,
}));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('expo-router', () => ({ Redirect: () => null, router: { push: () => {}, back: () => {} }, useFocusEffect: () => {} }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => {}, selectionAsync: () => {}, notificationAsync: () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/confirm', () => ({ notify: () => {}, confirm: () => Promise.resolve(false) }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ has: true }) }));

const store = require('../store') as typeof import('../store');
// Rule 43co: the screen is loaded here, never inside a test's time limit.
const Calendar = require('../../app/(tabs)/calendar').default as () => React.JSX.Element;
const { TimeField: PhoneField } = jest.requireActual('../../components/time-field') as typeof import('../../components/time-field');
const { TimeField: WebField } = jest.requireActual('../../components/time-field.web') as typeof import('../../components/time-field.web');

type Node = { type: string; props: Record<string, any>; queryAll: (f: (n: Node) => boolean) => Node[] };
const only = (root: unknown, type: string): Node => {
  const found = (root as Node).queryAll(n => n.type === type);
  expect(found).toHaveLength(1);
  return found[0];
};
const NOW = Date.UTC(2026, 10, 16, 12);
const local = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
/** A one-entry backup, as the app writes it, with the entry starting at `at`. */
const backupAt = (at: number) => {
  const e: Entry = { id: 'e', kind: 'attack', startAt: at, endAt: at + 3_600_000, severity: 2, day: null, notes: '', tags: [], createdAt: at, updatedAt: at };
  return toBackup({ entries: [e], medicines: [], doses: [], tags: [], settings: DEFAULT_SETTINGS });
};

afterEach(() => jest.restoreAllMocks());

describe('42s: nothing is saved before the first time a backup keeps', () => {
  it('the earliest time is kept by the backup loader; so is an older one 1.0 allowed (Codex read of 1.0.1, finding 2), but not a junk one', () => {
    expect(() => readBackup(backupAt(EARLIEST), NOW)).not.toThrow();
    expect(() => readBackup(backupAt(Date.UTC(1989, 11, 31, 12)), NOW)).not.toThrow();
    expect(() => readBackup(backupAt(Date.UTC(999, 11, 31, 12)), NOW)).toThrow();
    expect(FIRST_DAY).toBe('1990-01-02');
  });

  it('the iPhone picker never offers a time before it, with or without its own lower limit', async () => {
    const r = await render(<PhoneField label="Started" value={NOW} onChange={() => {}} max={NOW} />);
    expect(only(r.container, 'DateTimePicker').props.minimumDate).toEqual(new Date(EARLIEST));
    const r2 = await render(<PhoneField label="Ended" value={NOW} onChange={() => {}} min={NOW - DAY} max={NOW} />);
    expect(only(r2.container, 'DateTimePicker').props.minimumDate).toEqual(new Date(NOW - DAY));
  });

  it('the browser picker has the same first time, and ignores a typed time outside its range', async () => {
    const seen: number[] = [];
    const r = await render(<WebField label="Started" value={NOW} onChange={t => seen.push(t)} max={NOW} />);
    const input = only(r.container, 'input');
    expect(input.props.min).toBe(local(EARLIEST));
    for (const v of ['1985-06-01T10:00', '2099-01-01T10:00', local(EARLIEST), local(NOW - DAY)]) input.props.onChange({ target: { value: v } });
    expect(seen).toEqual([EARLIEST, new Date(local(NOW - DAY)).getTime()]);
  });

  it('the store moves an earlier time up to it, and never rates a day before it', () => {
    const old = Date.UTC(1980, 0, 1);
    const e = store.startAttack(2, old, old + 3_600_000);
    expect([e.startAt, e.endAt]).toEqual([EARLIEST, EARLIEST]);
    const f = store.startAttack(2, NOW - 3_600_000, NOW);
    store.updateEntry(f.id, { startAt: old });
    expect(store.getData().entries.find(x => x.id === f.id)?.startAt).toBe(EARLIEST);
    const m = store.saveMedicine({ name: 'Triptan' } as never);
    const d = store.addDose(m.id, null, old);
    expect(d.takenAt).toBe(EARLIEST);
    const d2 = store.addDose(m.id, null, NOW);
    store.updateDose(d2.id, { takenAt: old });
    expect(store.getData().doses.find(x => x.id === d2.id)?.takenAt).toBe(EARLIEST);
    store.rateDay('1989-12-31', 2);
    store.rateDay('1990-01-01', 2);
    store.rateDay(FIRST_DAY, 2);
    expect(store.getData().entries.filter(x => x.kind === 'day').map(x => x.day)).toEqual([FIRST_DAY]);
    // and the whole diary still restores
    expect(() => readBackup(toBackup(store.getData()), Date.now())).not.toThrow();
  });

  it('the calendar stops paging back at January 1990', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(new Date(1990, 1, 10, 12).getTime());
    const r = await render(<Calendar />);
    const back = r.getByLabelText('Previous month');
    await act(async () => fireEvent.press(back));
    expect(r.queryByText(/January 1990/)).toBeTruthy();
    await act(async () => fireEvent.press(r.getByLabelText('Previous month')));
    expect(r.queryByText(/December 1989/)).toBeNull();
    expect(r.queryByText(/January 1990/)).toBeTruthy();
  });
});

describe('42o: the Undo bar ends when the clock is put back', () => {
  it('shows just after a delete (even to a screen whose "now" is a little behind), and goes after 8 s either way', async () => {
    const at = Date.UTC(2026, 10, 16, 9);
    jest.spyOn(Date, 'now').mockReturnValue(at);
    const e = store.startAttack(2, at - 3_600_000, at - 60_000);
    let now = at;
    const h = await renderHook(() => store.useRecentlyDeleted(now));
    await act(async () => store.removeEntry(e.id));
    expect(h.result.current?.entry.id).toBe(e.id);
    for (const [t, shown] of [[at - 4_000, true], [at + 7_000, true], [at + 9_000, false], [at - 3_600_000, false]] as const) {
      now = t;
      await h.rerender(undefined);
      expect([t - at, Boolean(h.result.current)]).toEqual([t - at, shown]);
    }
    await act(async () => store.undoDelete());
  });
});

const RTL: Data = {
  entries: [{ id: 'a', kind: 'attack', startAt: Date.UTC(2026, 10, 10, 9), endAt: Date.UTC(2026, 10, 10, 12), severity: 2, day: null,
    notes: 'שלום', tags: ['s1', 's2', 't1', 't2'], createdAt: 0, updatedAt: 0 },
  { id: 'r', kind: 'day', startAt: Date.UTC(2026, 10, 12, 12), endAt: null, severity: 2, day: '2026-11-12', notes: '', tags: ['s2'], createdAt: 0, updatedAt: 0 }],
  medicines: [{ id: 'm', name: 'אקמול', limitDays: null, hidden: false, sort: 0 }],
  doses: [{ id: 'x', entryId: 'a', medicineId: 'm', takenAt: Date.UTC(2026, 10, 10, 10), relief: 'good' }],
  tags: [
    { id: 's1', type: 'symptom', label: 'Nausea', hidden: false, sort: 0 }, { id: 's2', type: 'symptom', label: 'בחילה', hidden: false, sort: 1 },
    { id: 't1', type: 'trigger', label: 'Stress', hidden: false, sort: 0 }, { id: 't2', type: 'trigger', label: 'لحر', hidden: false, sort: 1 },
  ],
  settings: { ...DEFAULT_SETTINGS, onboarded: true },
};
const FSI = String.fromCodePoint(0x2068);
const PDI = String.fromCodePoint(0x2069);

describe('42m: right-to-left names beside other text are isolated', () => {
  it('in the spreadsheet, a right-to-left label joined with others is isolated, and English or a lone label is written as typed', () => {
    const csv = toCsv(RTL);
    expect(csv).toContain(`Nausea; ${FSI}בחילה${PDI}`);
    expect(csv).toContain(`Stress; ${FSI}لحر${PDI}`);
    expect(csv).toContain(',שלום\r\n'); // a note is its own cell
    expect(csv).toContain(',בחילה,,'); // a lone label is the whole cell
    expect(csv.charCodeAt(0)).toBe(0xfeff); // the byte-order mark is still written
  });

  it('in the PDF report, each name is isolated beside its time or the next name, and the notes take their own direction', () => {
    const html = reportHtml(RTL, reportData(RTL, 3, Date.UTC(2026, 10, 16, 12)), 'שלום, doctor');
    expect(html).toContain('<bdi>אקמול</bdi>');
    expect(html).toContain('<bdi>nausea</bdi>, <bdi>בחילה</bdi>');
    expect(html).toContain('<bdi>בחילה</bdi> 1 of 1');
    expect(html).toContain('<div class="notes" dir="auto">');
  });
});

describe('42r: a backup the app saves reads back to the same diary', () => {
  it('round-trips every row and setting, with nothing filled in', () => {
    const { data, filled } = readBackup(toBackup(RTL), Date.UTC(2026, 10, 16, 12));
    expect(filled).toBe(0);
    expect(data).toEqual(RTL);
  });
});

// The app's own code and its tests are held to the same rule as the scan checks: a byte-order mark or isolate mark
// it needs is written as its \u escape, so it can be seen and cannot be lost or doubled by an editor.
const ROOT = join(__dirname, '..', '..', '..');
const sources = (d: string): string[] => readdirSync(d).flatMap(n => {
  const p = join(d, n);
  if (n === 'fixtures' || n === 'node_modules' || n === '__snapshots__') return [];
  return statSync(p).isDirectory() ? sources(p) : /\.(tsx?|js)$/.test(n) ? [p] : [];
});

describe('42u: no invisible characters in the app code or the tests', () => {
  it('the detector catches a hidden character and passes plain text', () => {
    expect(INVISIBLE.test(`return '${String.fromCodePoint(0xfeff)}' + lines`)).toBe(true);
    expect(INVISIBLE.test(`no${String.fromCodePoint(0x200b)}-announce:`)).toBe(true);
    expect(INVISIBLE.test("return '\\ufeff' + lines, with a tab\tand a curly ’ quote")).toBe(false);
  });
  for (const f of [...sources(join(ROOT, 'src')), ...sources(join(ROOT, 'test-support')), join(ROOT, 'jest.global-setup.js'), join(ROOT, 'jest.setup.js')]) {
    it(`${f.slice(ROOT.length + 1)} holds none`, () => {
      const lines = readFileSync(f, 'utf8').split('\n');
      expect(lines.map((l, i) => (INVISIBLE.test(l) ? i + 1 : 0)).filter(Boolean)).toEqual([]);
    });
  }
});
