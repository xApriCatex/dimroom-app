/* eslint-disable @typescript-eslint/no-require-imports -- the screens and the purchase code are loaded after their fakes */
// Codex read of the 1.0.1 changes (codex/runs/20261128-031644-dimroom-1.0.1-diff-read.md): one test per finding that held
// up. Each failed on the code before its fix.
import { act, fireEvent, render } from '@testing-library/react-native';
import { spawnSync } from 'child_process';
import { join } from 'path';

import { readBackup, toBackup } from '../backup';
import { daysTouched, DEFAULT_SETTINGS, type Entry } from '../model';

const OLD = new Date(1989, 5, 14, 9).getTime(); // an attack backdated to 1989, which 1.0 allowed
const old: Entry = { id: 'old', kind: 'attack', startAt: OLD, endAt: OLD + 3_600_000, severity: 2, day: null, notes: '', tags: [], createdAt: OLD, updatedAt: OLD };
const oldDay: Entry = { id: 'oldday', kind: 'day', startAt: new Date(1989, 5, 20, 12).getTime(), endAt: null, severity: 1, day: '1989-06-20', notes: '', tags: [], createdAt: OLD, updatedAt: OLD };
const mockInitial = () => ({ entries: [old, oldDay], medicines: [{ id: 'm', name: 'Ibuprofen', limitDays: 10, hidden: false, sort: 0 }, { id: 'n', name: 'Naproxen', limitDays: null, hidden: false, sort: 1 }], doses: [], tags: [],
  settings: { onboarded: true, dailyMode: true, haptics: false, reportNotes: '', reportMonths: 3 } });
const mockOrder: string[] = [];
const mockNote = { written: true };
jest.mock('../db', () => ({
  loadAll: () => mockInitial(),
  put: () => {}, del: () => {}, putSetting: () => {}, batch: () => {}, replaceAll: () => { mockOrder.push('delete'); }, repairs: () => 0,
}));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock('expo-router', () => ({ Redirect: () => null, router: { push: () => {}, back: () => {} }, useFocusEffect: () => {} }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => {}, selectionAsync: () => {}, notificationAsync: () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/confirm', () => ({ notify: () => {}, confirm: () => Promise.resolve(true) }));
jest.mock('@/lib/plus', () => ({
  usePlus: () => ({ has: true, status: 'plus', offers: [], busy: false, error: null, checkError: null }),
  plusNow: () => true, loadOffers: () => {}, checkAgain: () => {}, buyPlus: () => {}, restorePlus: async () => 'none', manageSubscription: () => {},
}));
jest.mock('@/lib/share', () => ({
  oweCleanup: () => { mockOrder.push('owe'); return mockNote.written; }, clearFiles: () => { mockOrder.push('clear'); }, settleCleanup: () => {},
  pickText: async () => null, shareText: async () => {}, sharePdf: async () => {},
}));

const store = require('../store') as typeof import('../store');
const Calendar = require('../../app/(tabs)/calendar').default as () => React.JSX.Element;
const Medicines = require('../../app/medicines').default as () => React.JSX.Element;
const Settings = require('../../app/settings').default as () => React.JSX.Element;
const PlusScreen = require('../../app/plus').default as () => React.JSX.Element;
const { TimeField: PhoneField } = jest.requireActual('../../components/time-field') as typeof import('../../components/time-field');

/** A backup as 1.0 wrote it: no sort, hidden, createdAt or other later fields. */
const v10 = (medName: string) => JSON.stringify({
  format: 'dimroom-backup', version: 1, savedAt: '2026-11-01T10:00:00.000Z',
  entries: [{ id: 'e', kind: 'attack', startAt: Date.UTC(2026, 9, 1, 9), endAt: Date.UTC(2026, 9, 1, 11), severity: 2, tags: [] }],
  medicines: [{ id: 'm', name: medName, limitDays: null }, { id: 'n', name: 'Paracetamol', limitDays: 8 }],
  doses: [{ id: 'd', medicineId: 'm', entryId: 'e', takenAt: Date.UTC(2026, 9, 1, 9, 30) }], tags: [], settings: { onboarded: true },
});
const NOW = Date.UTC(2026, 10, 28, 12);

afterEach(() => jest.restoreAllMocks());

describe('finding 1: a 1.0 backup with a medicine whose name was cleared still restores', () => {
  it('restores every entry and dose, names the medicine, and counts the name as filled in', () => {
    const plain = readBackup(v10('Sumatriptan'), NOW);
    const { data, filled } = readBackup(v10('  '), NOW);
    expect(data.entries).toHaveLength(1);
    expect(data.doses).toHaveLength(1);
    expect(data.medicines.find(m => m.id === 'm')?.name).toBe('Unnamed medicine');
    expect(filled).toBe(plain.filled + 1);
  });
});

describe('finding 2: an attack backdated before 1990 in 1.0 stays reachable, with its dates unchanged', () => {
  it('a backup holding it restores', () => {
    const text = toBackup({ entries: [old], medicines: [], doses: [], tags: [], settings: DEFAULT_SETTINGS });
    expect(readBackup(text, NOW).data.entries[0].startAt).toBe(OLD);
  });

  it('editing only its notes, severity or end keeps its times', () => {
    store.updateEntry('old', { notes: 'from the old diary' });
    store.updateEntry('old', { severity: 3 });
    const e = store.getData().entries.find(x => x.id === 'old')!;
    expect([e.startAt, e.endAt]).toEqual([OLD, OLD + 3_600_000]);
  });

  it('its old daily rating can be changed', () => {
    store.rateDay('1989-06-20', 3);
    expect(store.getData().entries.find(x => x.id === 'oldday')?.severity).toBe(3);
  });

  it('the calendar pages back to its month, and no further', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(new Date(1990, 0, 10, 12).getTime());
    const r = await render(<Calendar />);
    for (let i = 0; i < 7; i++) await act(async () => fireEvent.press(r.getByLabelText('Previous month')));
    expect(r.queryByText(/June 1989/)).toBeTruthy();
    await act(async () => fireEvent.press(r.getByLabelText('Previous month')));
    expect(r.queryByText(/May 1989/)).toBeNull();
  });

  it('its time picker shows its own time, not the first time a new entry may have', async () => {
    const r = await render(<PhoneField label="Started" value={OLD} onChange={() => {}} max={NOW} />);
    const picker = (r.container as unknown as { queryAll: (f: (n: { type: string }) => boolean) => { props: { minimumDate: Date } }[] })
      .queryAll(n => n.type === 'DateTimePicker')[0];
    expect(picker.props.minimumDate.getTime()).toBeLessThanOrEqual(OLD);
  });
});

describe('finding 7: a rating made across the date line restores', () => {
  it('a day two dates ahead of this phone (Kiritimati to Pago Pago) is genuine, three is not', () => {
    const now = new Date(2026, 1, 1, 23, 30).getTime();
    const day = (key: string, startAt: number) => toBackup({ entries: [{ ...oldDay, id: 'k', day: key, startAt, createdAt: startAt, updatedAt: startAt }],
      medicines: [], doses: [], tags: [], settings: DEFAULT_SETTINGS });
    expect(() => readBackup(day('2026-02-03', now + 13 * 3_600_000), now)).not.toThrow();
    expect(() => readBackup(day('2026-02-04', now + 13 * 3_600_000), now)).toThrow(/after tomorrow/);
  });
});

describe('finding 8: typing an out-of-range limit digit by digit never leaves part of it saved', () => {
  it('"32" typed over 10 leaves 10, not 3', async () => {
    const r = await render(<Medicines />);
    const box = () => r.getByLabelText('Monthly limit in days for Ibuprofen');
    await fireEvent.changeText(box(), '3');
    await fireEvent.changeText(box(), '32');
    expect(store.getData().medicines[0].limitDays).toBe(10);
    expect(r.getByText(/The limit is still 10 days\./)).toBeTruthy();
  });

  it('re-read: "32" typed into an empty limit leaves it empty, not 3', async () => {
    const r = await render(<Medicines />);
    const box = () => r.getByLabelText('Monthly limit in days for Naproxen');
    await fireEvent.changeText(box(), '3');
    await fireEvent.changeText(box(), '32');
    expect(store.getData().medicines.find(m => m.id === 'n')?.limitDays).toBeNull();
  });
});

describe('finding 9: a clock change at midnight does not drop a headache day', () => {
  it('Havana, 8 March 2026 (midnight becomes 01:00): an attack into 9 March touches both days', () => {
    const model = join(__dirname, '..', 'model.ts').split('\\').join('/');
    const code = `process.env.TZ = 'America/Havana';
      const m = await import('file:///${model.replace(/^\//, '')}');
      const s = new Date(2026, 2, 8, 18).getTime(), e = new Date(2026, 2, 9, 0, 30).getTime();
      const f = new Date(2026, 2, 7, 22).getTime(), g = new Date(2026, 2, 8, 1, 0).getTime();
      console.log(JSON.stringify([m.daysTouched({ kind: 'attack', startAt: s, endAt: e }, 0), m.daysTouched({ kind: 'attack', startAt: f, endAt: g }, 0)]));`;
    const out = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', code], { encoding: 'utf8' });
    expect(out.stderr).toBe('');
    // the second attack ends exactly when 8 March starts (01:00 that day), so it touches only 7 March
    expect(JSON.parse(out.stdout)).toEqual([['2026-03-08', '2026-03-09'], ['2026-03-07']]);
  });
});

describe('finding 11: a subscriber still has the Terms of Use link', () => {
  it('the Plus screen shows Terms of Use and the privacy policy when Plus is on', async () => {
    const r = await render(<PlusScreen />);
    expect(r.getByText('Terms of Use')).toBeTruthy();
    expect(r.getByText('Privacy Policy')).toBeTruthy();
  });
});

describe('re-read of the fixes', () => {
  it('a damaged time never freezes the day count', () => {
    const at = new Date(2026, 10, 1, 9).getTime();
    expect(daysTouched({ ...old, startAt: NaN }, NOW)).toEqual([]);
    expect(daysTouched({ ...old, startAt: at, endAt: NaN }, NOW)).toEqual(['2026-11-01']);
  });

  it('a 1960 attack with no bookkeeping times restores, and its own re-export restores again', () => {
    const t = new Date(1960, 4, 2, 9).getTime();
    const file = JSON.stringify({ format: 'dimroom-backup', version: 1, entries: [{ id: 'a', kind: 'attack', startAt: t, endAt: t + 3_600_000, severity: 2, tags: [] }],
      medicines: [], doses: [], tags: [], settings: {} });
    const once = readBackup(file, NOW).data;
    expect(readBackup(toBackup(once), NOW).data.entries[0].createdAt).toBe(t);
  });

  it('the refusal names the last date a daily rating may have, not only tomorrow', () => {
    const rating = toBackup({ entries: [{ ...oldDay, id: 'r', day: '2026-12-01', startAt: NOW, createdAt: NOW, updatedAt: NOW }], medicines: [], doses: [], tags: [], settings: DEFAULT_SETTINGS });
    expect(() => readBackup(rating, NOW)).toThrow(/2026-11-29; a daily rating may be dated up to 2026-11-30/);
  });
});

// Last: it deletes the diary the tests above use.
describe('finding 3: Delete everything notes the clean-up before the diary is deleted', () => {
  it('owes the clean-up first, then deletes, then clears the files', async () => {
    mockOrder.length = 0;
    const r = await render(<Settings />);
    await act(async () => fireEvent.press(r.getByLabelText('Delete everything')));
    expect(mockOrder).toEqual(['owe', 'delete', 'clear']);
  });

  it('re-read: if the note cannot be written, the files are cleared before the diary goes', async () => {
    mockOrder.length = 0;
    mockNote.written = false;
    const r = await render(<Settings />);
    await act(async () => fireEvent.press(r.getByLabelText('Delete everything')));
    expect(mockOrder.slice(0, 3)).toEqual(['owe', 'clear', 'delete']);
  });
});
