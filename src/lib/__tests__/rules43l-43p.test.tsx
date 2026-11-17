/* eslint-disable @typescript-eslint/no-require-imports -- modules are loaded fresh per test, after their fakes */
// APP-CHECKLIST rules 43l-43q (Codex read, 2026-11-17). Each test fails on the code before that read.
// 43l: the rating prompt and the purchase sheet are re-checked at the moment of acting (app in front, answer fresh).
// 43n: a damaged backup is refused with a count; a diary read that works on retry reports its repairs.
// 43p: the medicine limit box keeps what was typed and refuses what it can't read, never saving "no limit" instead.
import { fireEvent, render } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { readBackup, toBackup } from '../backup';
import { DEFAULT_SETTINGS, type Data, type Entry, readLimit } from '../model';
import { askIfCalm } from '../rate';

const mockAsked: number[] = [];
jest.mock('expo-store-review', () => ({ isAvailableAsync: async () => true, requestReview: async () => { mockAsked.push(1); } }));
jest.mock('../db', () => ({
  loadAll: () => ({ entries: [], medicines: [{ id: 'm', name: 'Ibuprofen', limitDays: 10, hidden: false, sort: 0 }], doses: [], tags: [],
    settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 } }),
  put: () => {}, del: () => {}, putSetting: () => {}, replaceAll: () => {}, repairs: () => 0,
}));
jest.mock('expo-router', () => ({ Redirect: () => null, router: { push: () => {}, back: () => {} }, useFocusEffect: () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/confirm', () => ({ notify: () => {}, confirm: () => Promise.resolve(false) }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ has: true }) }));

const H = 3_600_000;
const NOW = Date.UTC(2026, 10, 17, 12);
const headaches = (k: number) => Array.from({ length: k }, (_, i) =>
  ({ id: `e${i}`, kind: 'attack', startAt: NOW - (48 + i) * H, endAt: NOW - 24 * H, severity: 2, notes: '', tags: [], createdAt: 0, updatedAt: 0 } as unknown as Entry));
const diary = (entries: Entry[]): Data => ({ entries, medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS, onboarded: true } });

afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

describe('43l: outward steps are checked at the moment of acting', () => {
  test('no rating prompt when the person left the app during the wait', async () => {
    jest.useFakeTimers();
    mockAsked.length = 0;
    const saved: number[][] = [];
    jest.replaceProperty(AppState, 'currentState', 'background');
    const p = askIfCalm(() => diary(headaches(3)), a => { saved.push(a); return true; }, () => NOW);
    await jest.advanceTimersByTimeAsync(2000);
    await p;
    expect(mockAsked).toEqual([]);
    expect(saved).toEqual([]); // not marked as asked either, so it can still come at the next calm moment
  });

  function loadPlus() {
    const requestPurchase = jest.fn(async () => {});
    let plus!: typeof import('../plus.native');
    jest.isolateModules(() => {
      jest.doMock('expo-iap', () => ({
        ErrorCode: { UserCancelled: 'user-cancelled' }, purchaseUpdatedListener: jest.fn(), purchaseErrorListener: jest.fn(), finishTransaction: jest.fn(),
        initConnection: jest.fn(async () => true), getActiveSubscriptions: jest.fn(async () => []), restorePurchases: jest.fn(async () => {}),
        fetchProducts: jest.fn(async () => [{ id: 'app.dimroom.plus.yearly', displayPrice: '£24.99' }]), requestPurchase,
      }));
      jest.doMock('react', () => ({ ...jest.requireActual('react'), useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));
      jest.spyOn(require('react-native').AppState, 'addEventListener').mockImplementation((() => ({ remove() {} })) as never);
      plus = require('../plus.native');
    });
    return { plus, requestPurchase, rn: require('react-native') as typeof import('react-native') };
  }

  test('the purchase sheet opens only while the app is in front, for a plan on offer', async () => {
    const { plus, requestPurchase } = loadPlus();
    await plus.startPlus();
    await plus.buyPlus('app.dimroom.plus.monthly'); // not offered by the App Store this time
    expect(requestPurchase).not.toHaveBeenCalled();
    const replaced = jest.replaceProperty(AppState, 'currentState', 'background');
    await plus.buyPlus('app.dimroom.plus.yearly');
    expect(requestPurchase).not.toHaveBeenCalled();
    replaced.restore();
    await plus.buyPlus('app.dimroom.plus.yearly');
    expect(requestPurchase).toHaveBeenCalledTimes(1);
  });
});

describe('43n: damaged backups and repaired reads are counted', () => {
  const good = () => JSON.parse(toBackup({ entries: headaches(2), medicines: [{ id: 'm', name: 'Ibuprofen', limitDays: null, hidden: false, sort: 0 }],
    doses: [], tags: [], settings: DEFAULT_SETTINGS })) as Record<string, any>;

  test('the refusal says how many parts are damaged', () => {
    const o = good();
    o.entries[0].severity = 9;
    o.entries[1].startAt = 'yesterday';
    o.settings.reportMonths = 'abc';
    expect(() => readBackup(JSON.stringify(o), NOW)).toThrow("That backup file is damaged: 3 parts of it");
    const one = good();
    delete one.tags;
    expect(() => readBackup(JSON.stringify(one), NOW)).toThrow("damaged: 1 part of it");
  });

  test('a diary that could only be read on retry still says what was repaired', () => {
    jest.useFakeTimers();
    const notify = jest.fn();
    let fails = true;
    let store!: typeof import('../store');
    jest.isolateModules(() => {
      jest.doMock('../db', () => ({
        loadAll: () => { if (fails) throw new Error('busy'); return diary([]); },
        repairs: () => 2, put: () => {}, del: () => {}, putSetting: () => {}, replaceAll: () => {},
      }));
      jest.doMock('@/components/confirm', () => ({ notify, confirm: jest.fn() }));
      jest.spyOn(require('react-native').AppState, 'addEventListener').mockImplementation((() => ({ remove() {} })) as never);
      store = require('../store');
    });
    fails = false;
    expect(store.retryRead()).toBe(true);
    jest.runOnlyPendingTimers();
    expect(notify).toHaveBeenCalledWith('Some details were repaired', expect.stringMatching(/^2 details/));
  });
});

describe('43p: the limit box saves only what it shows', () => {
  test('one reader: empty is no limit, a number is days, anything else is refused', () => {
    expect([readLimit(''), readLimit('  '), readLimit('12'), readLimit('١٠')]).toEqual([null, null, 12, 10]);
    expect([readLimit('1.5'), readLimit('0'), readLimit('40'), readLimit('abc')]).toEqual([undefined, undefined, undefined, undefined]);
  });

  test('"1.5" keeps the typed text, says why and leaves the saved limit alone', async () => {
    const store = require('../store') as typeof import('../store');
    const Medicines = require('../../app/medicines').default;
    const r = await render(<Medicines />);
    const box = r.getByLabelText('Monthly limit in days for Ibuprofen');
    expect(box.props.value).toBe('10');
    fireEvent.changeText(box, '1.5');
    expect(store.getData().medicines[0].limitDays).toBe(10);
    expect(r.getByLabelText('Monthly limit in days for Ibuprofen').props.value).toBe('1.5');
    expect(r.getByText(/isn't a whole number of days from 1 to 31, so it wasn't saved\. The limit is still 10 days\./)).toBeTruthy();
    fireEvent.changeText(r.getByLabelText('Monthly limit in days for Ibuprofen'), '12');
    expect(store.getData().medicines[0].limitDays).toBe(12);
    expect(r.queryByText(/wasn't saved/)).toBeNull();
    fireEvent.changeText(r.getByLabelText('Monthly limit in days for Ibuprofen'), '');
    expect(store.getData().medicines[0].limitDays).toBeNull();
  });
});
