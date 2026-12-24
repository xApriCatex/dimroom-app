/* eslint-disable @typescript-eslint/no-require-imports -- the store and the purchase code are loaded fresh, after their fakes */
// QA sweep 2026-11-24 (reports/qa-sweep-2026-11-24-dimroom.md): one test per finding fixed in the shared code. Each one
// failed before its fix. The real phone storage (db.native.ts over real SQLite) is used wherever saving is involved.
import { readBackup } from '../backup';
import { toCsv } from '../csv';
import { type Data, DEFAULT_SETTINGS, startOfNextDay } from '../model';
import { reportData, reportHtml } from '../report';

jest.mock('expo-sqlite', () => require('../../../test-support/fake-expo-sqlite'));

type Store = typeof import('../store');
type Plus = typeof import('../plus.native');
const HOUR = 3_600_000, DAY = 24 * HOUR;
const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const tick = () => new Promise(r => setTimeout(r, 0));
const sqlite = () => require('expo-sqlite').__fake;

function startStore(): Store {
  let store!: Store;
  jest.isolateModules(() => {
    jest.doMock('../db', () => jest.requireActual('../db.native'));
    jest.doMock('@/components/confirm', () => ({ notify: jest.fn(), confirm: jest.fn() }));
    jest.spyOn(require('react-native').AppState, 'addEventListener').mockImplementation((() => ({ remove() {} })) as never);
    store = require('../store');
  });
  return store;
}
const diary = (over: Partial<Data> = {}): Data => ({ entries: [], medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS, onboarded: true }, ...over });

beforeEach(() => sqlite().reset());

describe('dates', () => {
  test('C1: rating today just after midnight rates the new day and leaves yesterday alone', () => {
    const store = startStore();
    store.rateDay('2026-11-23', 1); // yesterday's rating, given before midnight
    store.rateToday(3, at(2026, 11, 24, 0, 1)); // the screen still drew the 23rd; the tap is on the 24th
    const days = store.getData().entries.filter(e => e.kind === 'day').map(e => [e.day, e.severity]).sort();
    expect(days).toEqual([['2026-11-23', 1], ['2026-11-24', 3]]);
  });

  test('H2: the end of the day the clocks go back is the next midnight, not 24 hours on', () => {
    expect(startOfNextDay(at(2026, 10, 25, 1))).toBe(at(2026, 10, 26)); // a 25-hour day in London
    const late = { id: 'a', kind: 'attack', startAt: at(2026, 10, 25, 23, 30), endAt: null, severity: 2, day: null, notes: '', tags: [], createdAt: 0, updatedAt: 0 };
    const file = JSON.stringify({ format: 'dimroom-backup', version: 1, ...diary({ entries: [late as never] }) });
    expect(readBackup(file, at(2026, 10, 25, 23, 45)).data.entries).toHaveLength(1);
  });
});

describe('backup, report and spreadsheet', () => {
  test('C2: a backup whose entry names a symptom the file does not list is refused, and nothing is replaced', () => {
    const e = { id: 'a', kind: 'attack', startAt: at(2026, 9, 1, 9), endAt: at(2026, 9, 1, 12), severity: 2, day: null, notes: '', tags: ['gone'], createdAt: 0, updatedAt: 0 };
    const file = JSON.stringify({ format: 'dimroom-backup', version: 1, ...diary({ entries: [e as never] }) });
    expect(() => readBackup(file, at(2026, 11, 24))).toThrow(/damaged: 1 part/);
  });

  test('re-read #8 and C2: a blank id, or a symptom with no name, is refused as damage', () => {
    const file = (over: Partial<Data>) => JSON.stringify({ format: 'dimroom-backup', version: 1, ...diary(over) });
    const e = { id: '', kind: 'attack', startAt: at(2026, 9, 1, 9), endAt: at(2026, 9, 1, 12), severity: 2, day: null, notes: '', tags: [], createdAt: 0, updatedAt: 0 };
    expect(() => readBackup(file({ entries: [e as never] }), at(2026, 11, 24))).toThrow(/damaged: 1 part/);
    const t = { id: 't', type: 'symptom', label: '  ', hidden: false, sort: 0 };
    expect(() => readBackup(file({ tags: [t as never] }), at(2026, 11, 24))).toThrow(/damaged: 1 part/);
  });

  test('H4: a 20-minute attack is 20 min in the doctor report, never 0 h', () => {
    const e = { id: 'a', kind: 'attack' as const, startAt: at(2026, 11, 10, 9), endAt: at(2026, 11, 10, 9, 20), severity: 2, day: null, notes: '', tags: [], createdAt: 0, updatedAt: 0 };
    const d = diary({ entries: [e] });
    const r = reportData(d, 1, at(2026, 11, 24));
    expect(r.medianHours).toBeCloseTo(1 / 3);
    const html = reportHtml(d, r, '');
    expect(html).toContain('<b>1</b><span>attack, median 20 min</span>'); // a 15-day diary: plain counts
    expect(html).toContain('<td>20 min</td>');
    expect(html).not.toMatch(/\b0 h\b/);
  });

  test('H5: a dose logged on a daily rating is not shown as taken during an attack', () => {
    const day = { id: 'r', kind: 'day' as const, startAt: at(2026, 9, 10, 12), endAt: null, severity: 1, day: '2026-09-10', notes: '', tags: [], createdAt: 0, updatedAt: 0 };
    const d = diary({ entries: [day], medicines: [{ id: 'm', name: 'Triptan', limitDays: null, hidden: false, sort: 0 }],
      doses: [{ id: 'x', entryId: 'r', medicineId: 'm', takenAt: at(2026, 9, 10, 8), relief: null }] });
    const lines = toCsv(d).split('\r\n');
    expect(lines).toContain('Medicine,Taken,Relief,During attack starting,On daily rating for');
    expect(lines).toContain('Triptan,2026-09-10 08:00,,,2026-09-10');
  });
});

describe('linked rows are saved together (real SQLite)', () => {
  // The store retries a refused write every half minute; fake timers keep that retry from outliving the test.
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const refuse = (sql: string) => { const raw = sqlite().raw('dimroom.db'); raw.exec(sql); raw.close(); };

  test('C3: a delete the phone refuses halfway leaves the attack and its medicine both on the phone', () => {
    const store = startStore();
    const m = store.saveMedicine({ name: 'Ibuprofen' });
    const e = store.startAttack(2, at(2026, 11, 20, 9), at(2026, 11, 20, 12));
    store.addDose(m.id, e.id, at(2026, 11, 20, 10));
    refuse("CREATE TRIGGER no_del BEFORE DELETE ON entry BEGIN SELECT RAISE(ABORT, 'full'); END;");
    store.removeEntry(e.id);
    const after = startStore().getData(); // the app closed before the retry
    expect(after.entries.map(x => x.id)).toEqual([e.id]);
    expect(after.doses.map(x => x.entryId)).toEqual([e.id]);
  });

  test('C3: an Undo the phone refuses halfway does not bring the attack back without its medicine', () => {
    const store = startStore();
    const m = store.saveMedicine({ name: 'Ibuprofen' });
    const e = store.startAttack(2, at(2026, 11, 20, 9), at(2026, 11, 20, 12));
    store.addDose(m.id, e.id, at(2026, 11, 20, 10));
    store.removeEntry(e.id);
    refuse("CREATE TRIGGER no_dose BEFORE INSERT ON dose BEGIN SELECT RAISE(ABORT, 'full'); END;");
    store.undoDelete();
    const after = startStore().getData();
    expect(after.entries.length === 0 ? 'neither' : after.doses.length ? 'both' : 'split').not.toBe('split');
  });

  test('re-read #1: a change the phone refuses for good does not stop later changes from being saved', () => {
    const store = startStore();
    const old = store.startAttack(2, at(2026, 11, 20, 9), at(2026, 11, 20, 12));
    refuse("CREATE TRIGGER no_del BEFORE DELETE ON entry BEGIN SELECT RAISE(ABORT, 'damaged'); END;");
    store.removeEntry(old.id); // refused every time
    const fresh = store.startAttack(3, at(2026, 11, 21, 9), at(2026, 11, 21, 11));
    store.setSetting('reportNotes', 'for Dr Shah');
    expect(store.retryPending()).toBe(false); // the delete is still waiting
    const after = startStore().getData(); // the app closed
    expect(after.entries.map(x => x.id).sort()).toEqual([old.id, fresh.id].sort());
    expect(after.settings.reportNotes).toBe('for Dr Shah');
  });

  test('re-read #1: a new medicine and its first dose are saved together or not at all', () => {
    const store = startStore();
    const e = store.startAttack(2, at(2026, 11, 20, 9), at(2026, 11, 20, 12));
    refuse("CREATE TRIGGER no_dose BEFORE INSERT ON dose BEGIN SELECT RAISE(ABORT, 'full'); END;");
    store.together(() => { const m = store.saveMedicine({ name: 'Sumatriptan' }); store.addDose(m.id, e.id, at(2026, 11, 20, 10)); });
    const after = startStore().getData();
    expect([after.medicines.length, after.doses.length]).toEqual([0, 0]);
  });

  test("re-read #2: Undo keeps the notes, symptoms and medicine of the rating given since", () => {
    const store = startStore();
    const m = store.saveMedicine({ name: 'Ibuprofen' });
    const t = store.saveTag({ type: 'symptom', label: 'Aura' });
    store.rateDay('2026-11-20', 1);
    const first = store.getData().entries[0];
    store.updateEntry(first.id, { notes: 'woke with it' });
    store.removeEntry(first.id);
    store.rateDay('2026-11-20', 3);
    const second = store.getData().entries.find(e => e.kind === 'day')!;
    store.updateEntry(second.id, { notes: 'worse after lunch', tags: [t.id] });
    store.addDose(m.id, second.id, at(2026, 11, 20, 13));
    store.undoDelete();
    for (const d of [store.getData(), startStore().getData()]) {
      const days = d.entries.filter(e => e.day === '2026-11-20');
      expect(days.map(e => e.id)).toEqual([first.id]);
      expect(days[0].notes).toBe('woke with it\n\nworse after lunch');
      expect(days[0].tags).toEqual([t.id]);
      expect(d.doses.map(x => x.entryId)).toEqual([first.id]);
    }
  });

  test('re-read #2: Undo of a running headache, with another started since, never leaves two running', () => {
    jest.setSystemTime(at(2026, 11, 20, 12));
    const store = startStore();
    const a = store.startAttack(2, at(2026, 11, 20, 9));
    store.removeEntry(a.id); // deleted at 12:00 while still going
    const b2 = store.startAttack(3, at(2026, 11, 20, 11));
    store.undoDelete();
    const d = store.getData();
    expect(d.entries.filter(e => e.endAt === null).map(e => e.id)).toEqual([b2.id]);
    expect(d.entries.find(e => e.id === a.id)?.endAt).toBe(at(2026, 11, 20, 11)); // ended when the new one began
  });

  test('H1: Undo of a deleted rating after rating the day again leaves one rating, with the medicine on it', () => {
    const store = startStore();
    const m = store.saveMedicine({ name: 'Ibuprofen' });
    store.rateDay('2026-11-20', 1);
    const first = store.getData().entries[0];
    store.removeEntry(first.id);
    store.rateDay('2026-11-20', 3);
    const second = store.getData().entries[0];
    store.addDose(m.id, second.id, at(2026, 11, 20, 12));
    store.undoDelete();
    for (const d of [store.getData(), startStore().getData()]) {
      expect(d.entries.filter(e => e.day === '2026-11-20').map(e => e.id)).toEqual([first.id]);
      expect(d.doses.map(x => x.entryId)).toEqual([first.id]);
    }
  });
});

// ---------------- Dimroom Plus ----------------
const YEAR = 'app.dimroom.plus.yearly', MONTH = 'app.dimroom.plus.monthly';
const BOTH = [{ id: YEAR, displayPrice: '£24.99' }, { id: MONTH, displayPrice: '£2.99' }];
function loadPlus(over: Record<string, unknown>) {
  const handlers: ((s: string) => void)[] = [];
  let plus!: Plus, kit!: Record<string, jest.Mock>;
  jest.isolateModules(() => {
    jest.doMock('expo-iap', () => ({
      ErrorCode: { UserCancelled: 'user-cancelled' },
      purchaseUpdatedListener: jest.fn(), purchaseErrorListener: jest.fn(), finishTransaction: jest.fn(async () => {}),
      initConnection: jest.fn(async () => true), getActiveSubscriptions: jest.fn(async () => []),
      fetchProducts: jest.fn(async () => BOTH), restorePurchases: jest.fn(async () => {}), requestPurchase: jest.fn(async () => {}),
      ...over,
    }));
    jest.doMock('../db', () => jest.requireActual('../db.native'));
    jest.doMock('react', () => ({ ...jest.requireActual('react'), useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));
    const rn = require('react-native');
    rn.AppState.currentState = 'active';
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => { handlers.push(h); return { remove() {} }; }) as never);
    plus = require('../plus.native');
    kit = require('expo-iap');
  });
  const foreground = async () => { handlers.forEach(h => h('active')); for (let i = 0; i < 5; i++) await tick(); };
  return { plus, kit, foreground, peek: () => plus.usePlus() };
}

describe('Dimroom Plus', () => {
  beforeEach(() => jest.useFakeTimers({ doNotFake: ['setTimeout', 'nextTick', 'setImmediate', 'queueMicrotask'] }));
  afterEach(() => jest.useRealTimers());

  test('H6: a subscriber confirmed in their paid period keeps Plus on a cold start with no App Store; after it ends, not', async () => {
    const until = Date.now() + 30 * DAY;
    const first = loadPlus({ getActiveSubscriptions: jest.fn(async () => [{ productId: YEAR, isActive: true, expirationDateIOS: until }]) });
    await first.plus.startPlus();
    expect(first.peek().status).toBe('plus');
    const offline = { initConnection: jest.fn(async () => { throw new Error('offline'); }) };
    const cold = loadPlus(offline); // the app closed and opened again with no signal
    await cold.plus.startPlus();
    expect(cold.peek()).toMatchObject({ status: 'plus', has: true });
    jest.setSystemTime(until + 1);
    const later = loadPlus(offline);
    await later.plus.startPlus();
    expect(later.peek()).toMatchObject({ status: 'free', has: false });
  });

  // A guard on the H6 fix itself (old code kept nothing, so it passed there): keeping Plus must never outlive a
  // "not subscribed" from Apple.
  test('H6: a conclusive "not subscribed" clears what was kept', async () => {
    const subs = jest.fn(async () => [{ productId: YEAR, isActive: true, expirationDateIOS: Date.now() + 30 * DAY }] as object[]);
    const a = loadPlus({ getActiveSubscriptions: subs });
    await a.plus.startPlus();
    subs.mockImplementation(async () => []);
    await a.plus.refreshPlus();
    const cold = loadPlus({ initConnection: jest.fn(async () => { throw new Error('offline'); }) });
    await cold.plus.startPlus();
    expect(cold.peek().status).toBe('free');
  });

  test("H7: Restore acts on a real answer, never on what an older check left behind", async () => {
    const answers: ((v: object[]) => void)[] = [];
    const subs = jest.fn(() => new Promise<object[]>(r => answers.push(r)));
    const { plus, peek } = loadPlus({ getActiveSubscriptions: subs });
    const starting = plus.startPlus();
    while (answers.length < 1) await tick();
    answers[0]([]);
    await starting;
    const restoring = plus.restorePlus();
    while (answers.length < 2) await tick();
    void plus.refreshPlus(); // coming back to the app, while Restore's own check is out
    answers[1]([{ productId: YEAR, isActive: true }]); // Restore's check: Plus
    answers[2]([{ productId: YEAR, isActive: true }]);
    await expect(restoring).resolves.toBe('plus');
    expect(peek().status).toBe('plus');
  });

  test('re-read #4: Restore never says "Plus is on" while the newest check, and the screen, say not subscribed', async () => {
    const answers: ((v: object[]) => void)[] = [];
    const subs = jest.fn(() => new Promise<object[]>(r => answers.push(r)));
    const { plus, peek } = loadPlus({ getActiveSubscriptions: subs });
    const starting = plus.startPlus();
    while (answers.length < 1) await tick();
    answers[0]([]);
    await starting;
    const restoring = plus.restorePlus();
    while (answers.length < 2) await tick();
    void plus.refreshPlus();
    answers[1]([{ productId: YEAR, isActive: true }]); // Restore's own, older check
    answers[2]([]); // the newest: not subscribed (a refund)
    await expect(restoring).resolves.toBe('none');
    expect(peek().status).toBe('free');
  });

  test('re-read #3: a check that fails after the paid period ended does not keep Plus on', async () => {
    const subs = jest.fn(async () => [{ productId: MONTH, isActive: true, expirationDateIOS: Date.now() + DAY }] as object[]);
    const { plus, peek } = loadPlus({ getActiveSubscriptions: subs });
    await plus.startPlus();
    expect(peek().status).toBe('plus');
    jest.setSystemTime(Date.now() + 2 * DAY); // the app left open past the end of the month, with no signal
    subs.mockImplementation(async () => { throw new Error('offline'); });
    await plus.refreshPlus();
    expect(peek()).toMatchObject({ status: 'free', has: false, checkError: expect.any(String) });
  });

  test('re-read #6: prices arriving later do not wipe the message that a purchase failed', async () => {
    const { plus, kit, peek } = loadPlus({});
    await plus.startPlus();
    kit.requestPurchase.mockImplementation(async () => { throw Object.assign(new Error('sheet'), { code: 'unknown' }); });
    await plus.buyPlus(YEAR);
    await plus.loadOffers(); // the paywall came back into view
    expect(peek().error).toMatch(/^The purchase didn't go through/);
  });

  test('H8: prices are fetched again on return; a withdrawn plan is no longer offered or bought', async () => {
    const { plus, kit, foreground, peek } = loadPlus({});
    await plus.startPlus();
    expect(peek().offers.map(o => o.id)).toEqual([YEAR, MONTH]);
    kit.fetchProducts.mockImplementation(async () => [BOTH[1]]); // the yearly plan withdrawn
    await foreground();
    expect(peek().offers.map(o => o.id)).toEqual([MONTH]);
    await plus.buyPlus(YEAR);
    expect(kit.requestPurchase).not.toHaveBeenCalled();
  });

  test('H8 / 43bq: an empty catalogue or a lookup that fails empties the paywall and says so', async () => {
    const { plus, kit, peek } = loadPlus({});
    await plus.startPlus();
    kit.fetchProducts.mockImplementation(async () => { throw new Error('offline'); });
    await plus.loadOffers();
    expect(peek()).toMatchObject({ offers: [], error: expect.stringMatching(/Couldn't reach/) });
    kit.fetchProducts.mockImplementation(async () => []);
    await plus.loadOffers();
    expect(peek()).toMatchObject({ offers: [], error: expect.stringMatching(/Couldn't get prices/) });
  });

  test('M3: a purchase sheet that fails to open says so; a cancel stays quiet', async () => {
    const { plus, kit, peek } = loadPlus({});
    await plus.startPlus();
    kit.requestPurchase.mockImplementation(async () => { throw Object.assign(new Error('sheet'), { code: 'unknown' }); });
    await plus.buyPlus(YEAR);
    expect(peek()).toMatchObject({ busy: false, error: expect.stringMatching(/^The purchase didn't go through/) });
    kit.requestPurchase.mockImplementation(async () => { throw Object.assign(new Error('cancel'), { code: 'user-cancelled' }); });
    await plus.buyPlus(YEAR);
    expect(peek()).toMatchObject({ busy: false, error: null });
  });

  test('H9: plusNow reads Plus at this moment', async () => {
    const subs = jest.fn(async () => [{ productId: YEAR, isActive: true }] as object[]);
    const { plus } = loadPlus({ getActiveSubscriptions: subs });
    await plus.startPlus();
    expect(plus.plusNow()).toBe(true);
    subs.mockImplementation(async () => []);
    await plus.refreshPlus();
    expect(plus.plusNow()).toBe(false);
  });
});

// Rule 43fj: every spy (the AppState stand-ins above) is taken back after each test.
afterEach(() => jest.restoreAllMocks());
