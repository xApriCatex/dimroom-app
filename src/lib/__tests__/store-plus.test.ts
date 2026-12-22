/* eslint-disable @typescript-eslint/no-require-imports -- modules are loaded fresh per test, after their fakes */
// The diary store and Dimroom Plus on the phone, with the phone's storage and the App Store stood in by fakes.
// Each "fix:" test fails on the code before the persona testing of 7 Nov 2026.
import type { Data } from '../model';
import type { WriteOp } from '../tables';

type Store = typeof import('../store');
type Plus = typeof import('../plus.native');

// ---------------- the diary store ----------------
function loadStore(opts: { failWrites?: boolean; loadThrows?: boolean; repairs?: number } = {}) {
  const rows: Record<string, Map<string, object>> = { entry: new Map(), medicine: new Map(), dose: new Map(), tag: new Map() };
  const notify = jest.fn();
  const db = {
    loadAll: jest.fn((): Data => {
      if (opts.loadThrows) throw new Error('disk I/O error');
      return { entries: [], medicines: [], doses: [], tags: [], settings: { onboarded: true, dailyMode: false, haptics: true, reportNotes: '', reportMonths: 3 } };
    }),
    put: jest.fn((t: string, o: { id: string }) => { if (opts.failWrites) throw new Error('database or disk is full'); rows[t].set(o.id, o); }),
    del: jest.fn((t: string, id: string) => { if (opts.failWrites) throw new Error('full'); rows[t].delete(id); }),
    putSetting: jest.fn((_k: string, _v: unknown) => { if (opts.failWrites) throw new Error('full'); }),
    replaceAll: jest.fn(() => { if (opts.failWrites) throw new Error('full'); }),
    // One write for several changes, all or none, like SQLite's transaction.
    batch: jest.fn((ops: WriteOp[]) => { if (opts.failWrites) throw new Error('full'); ops.forEach(op => (op.kind === 'put' ? db.put(op.t, op.obj) : op.kind === 'del' ? db.del(op.t, op.id) : db.putSetting(op.key, op.value))); }),
    repairs: jest.fn(() => opts.repairs ?? 0),
  };
  let store!: Store;
  const handlers: ((s: string) => void)[] = [];
  jest.isolateModules(() => {
    jest.doMock('../db', () => db);
    jest.doMock('@/components/confirm', () => ({ notify, confirm: jest.fn() }));
    const rn = require('react-native');
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => { handlers.push(h); return { remove() {} }; }) as never);
    store = require('../store');
  });
  const foreground = () => handlers.forEach(h => h('active'));
  return { store, rows, notify, db, foreground };
}

describe('the diary store', () => {
  // A failed save starts the half-minute retry; fake timers keep it from outliving the test.
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  test('fix: when the phone storage is full the change stays on screen, the app does not crash, and the user is told once', () => {
    const { store, notify } = loadStore({ failWrites: true });
    expect(() => store.startAttack(2)).not.toThrow();
    store.startAttack(3);
    store.setSetting('haptics', false);
    expect(store.getData().entries.map(e => e.severity)).toEqual([2, 3]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toBe("Couldn't save");
  });

  test('fix: storage that cannot be read opens an empty diary instead of a blank crash', () => {
    let s!: Store;
    expect(() => { s = loadStore({ loadThrows: true }).store; }).not.toThrow();
    expect(s.getData().entries).toEqual([]);
  });

  test('rule 41a: a diary that could not be read is not treated as empty: nothing is saved over it until a read works', () => {
    const { store, db, notify } = loadStore({ loadThrows: true });
    expect(store.savingIsOff()).toBe(true);
    expect(db.put).not.toHaveBeenCalled(); // no starter symptoms written over the unread diary
    store.startAttack(2);
    store.setSetting('haptics', false);
    store.saveMedicine({ name: 'Ibuprofen' });
    expect(db.put).not.toHaveBeenCalled();
    expect(db.putSetting).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toBe('Not saving');
    expect(store.retryRead()).toBe(false); // still unreadable: still off
    expect(store.savingIsOff()).toBe(true);
    db.loadAll.mockImplementation(() => ({ entries: [], medicines: [], doses: [], tags: [{ id: 't1', type: 'symptom', label: 'Nausea', hidden: false, sort: 0 }],
      settings: { onboarded: true, dailyMode: false, haptics: true, reportNotes: '', reportMonths: 3 } }));
    expect(store.retryRead()).toBe(true);
    expect(store.savingIsOff()).toBe(false);
    expect(store.getData().tags.map(t => t.label)).toEqual(['Nausea']);
    expect(store.getData().entries.map(e => e.severity)).toEqual([2]); // queued edits merge over the recovered diary
    store.startAttack(3);
    expect(db.put).toHaveBeenCalledTimes(3); // the queued attack and medicine plus the new attack
  });

  test('rule 41a: restoring a backup is a deliberate replacement, so it is allowed and switches saving back on', () => {
    const { store, db } = loadStore({ loadThrows: true });
    store.replaceAllData({ entries: [], medicines: [], doses: [], tags: [], settings: { onboarded: true, dailyMode: false, haptics: true, reportNotes: '', reportMonths: 3 } });
    expect(db.replaceAll).toHaveBeenCalledTimes(1);
    expect(store.savingIsOff()).toBe(false);
    store.startAttack(1);
    expect(db.put).toHaveBeenCalledTimes(1);
  });

  test('fix: typing a medicine already on the list (other case) reuses it, unhiding it if hidden', () => {
    const { store } = loadStore();
    const a = store.saveMedicine({ name: 'Sumatriptan' });
    store.saveMedicine({ ...a, hidden: true });
    const b = store.saveMedicine({ name: '  sumatriptan ' });
    expect(b.id).toBe(a.id);
    expect(b.hidden).toBe(false);
    expect(store.getData().medicines).toHaveLength(1);
  });

  test('fix: clearing a medicine name keeps the old one, never a blank row', () => {
    const { store, rows } = loadStore();
    const a = store.saveMedicine({ name: 'Ibuprofen' });
    store.saveMedicine({ id: a.id, name: '   ' });
    expect(store.getData().medicines[0].name).toBe('Ibuprofen');
    expect((rows.medicine.get(a.id) as { name: string }).name).toBe('Ibuprofen');
  });

  test('fix: a symptom typed twice is one symptom', () => {
    const { store } = loadStore();
    const n = store.getData().tags.length;
    const t = store.saveTag({ label: 'nausea', type: 'symptom' });
    expect(t.label).toBe('Nausea');
    expect(store.getData().tags).toHaveLength(n);
  });

  test('fix: moving an attack start past its end pulls the end along, so the length is never negative', () => {
    const { store } = loadStore();
    const e = store.startAttack(2, 1_780_300_800_000, 1_780_304_400_000);
    store.updateEntry(e.id, { startAt: 1_780_308_000_000 });
    const after = store.getData().entries[0];
    expect(after.endAt).toBe(after.startAt);
  });

  test('deleting an attack and pressing Undo brings back the attack and its medicine, in storage too', () => {
    const { store, rows } = loadStore();
    const m = store.saveMedicine({ name: 'Rizatriptan' });
    const e = store.startAttack(3, 1_780_300_800_000, 1_780_310_000_000);
    const d = store.addDose(m.id, e.id, 1_780_302_000_000);
    store.removeEntry(e.id);
    expect(store.getData().doses).toEqual([]);
    expect(rows.dose.size).toBe(0);
    store.undoDelete();
    expect(store.getData().entries).toEqual([e]);
    expect(store.getData().doses).toEqual([d]);
    expect(rows.dose.get(d.id)).toEqual(d);
  });
});

// ---------------- Dimroom Plus ----------------
function loadPlus(iap: Record<string, unknown>) {
  const handlers: ((s: string) => void)[] = [];
  let plus!: Plus;
  jest.isolateModules(() => {
    let kept: string | null = null;
    jest.doMock('../db', () => ({ readMeta: () => kept, writeMeta: (_: string, v: string) => { kept = v; } }));
    jest.doMock('expo-iap', () => ({
      ErrorCode: { UserCancelled: 'user-cancelled' },
      purchaseUpdatedListener: jest.fn(), purchaseErrorListener: jest.fn(), finishTransaction: jest.fn(),
      fetchProducts: jest.fn(async () => [{ id: 'app.dimroom.plus.yearly', displayPrice: '£24.99' }, { id: 'app.dimroom.plus.monthly', displayPrice: '£2.99' }]),
      restorePurchases: jest.fn(async () => {}),
      ...iap,
    }));
    jest.doMock('react', () => ({ ...jest.requireActual('react'), useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));
    const rn = require('react-native');
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => { handlers.push(h); return { remove() {} }; }) as never);
    plus = require('../plus.native');
  });
  const foreground = async () => { handlers.forEach(h => h('active')); await new Promise(r => setImmediate(r)); };
  return { plus, foreground };
}
// usePlus is a hook; outside a screen the store hook simply returns its current snapshot (mocked in loadPlus).
const peek = (plus: Plus) => plus.usePlus();

const active = (productId = 'app.dimroom.plus.yearly', isActive = true) => [{ productId, isActive }];

describe('Dimroom Plus on the phone', () => {
  beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }));
  afterEach(() => jest.useRealTimers());

  test('an active subscriber has Plus and sees both prices', async () => {
    const { plus } = loadPlus({ initConnection: jest.fn(async () => true), getActiveSubscriptions: jest.fn(async () => active()) });
    await plus.startPlus();
    const s = peek(plus);
    expect(s.status).toBe('plus');
    expect(s.has).toBe(true);
    expect(s.offers).toEqual([{ id: 'app.dimroom.plus.yearly', price: '£24.99' }, { id: 'app.dimroom.plus.monthly', price: '£2.99' }]);
  });

  test('an expired or refunded subscription (Apple says not active) is free: Plus does not stay on for good', async () => {
    const subs = jest.fn(async () => active());
    const { plus, foreground } = loadPlus({ initConnection: jest.fn(async () => true), getActiveSubscriptions: subs });
    await plus.startPlus();
    expect(peek(plus).status).toBe('plus');
    subs.mockImplementation(async () => active('app.dimroom.plus.yearly', false));
    await foreground();
    expect(peek(plus)).toMatchObject({ status: 'free', has: false });
  });

  test('a subscription for some other product does not unlock Plus', async () => {
    const { plus } = loadPlus({ initConnection: jest.fn(async () => true), getActiveSubscriptions: jest.fn(async () => active('com.other.app')) });
    await plus.startPlus();
    expect(peek(plus).has).toBe(false);
  });

  test('a subscriber whose App Store check fails later keeps Plus (a dropped connection is not an expiry)', async () => {
    const subs = jest.fn(async () => active());
    const { plus, foreground } = loadPlus({ initConnection: jest.fn(async () => true), getActiveSubscriptions: subs });
    await plus.startPlus();
    subs.mockImplementation(async () => { throw new Error('offline'); });
    await foreground();
    expect(peek(plus).status).toBe('plus');
  });

  test('fix: if the App Store cannot be reached at launch, coming back to the app connects again and unlocks a subscriber', async () => {
    const init = jest.fn(async (): Promise<boolean> => { throw new Error('offline'); });
    const { plus, foreground } = loadPlus({ initConnection: init, getActiveSubscriptions: jest.fn(async () => active()) });
    await plus.startPlus();
    expect(peek(plus)).toMatchObject({ status: 'free', error: "Couldn't reach the App Store. Check your connection and try again." });
    init.mockImplementation(async () => true);
    await foreground();
    await new Promise(r => setImmediate(r));
    expect(init).toHaveBeenCalledTimes(2);
    expect(peek(plus)).toMatchObject({ status: 'plus', error: null });
  });

  test('fix: the hourly check also reconnects after a failed launch', async () => {
    const init = jest.fn(async (): Promise<boolean> => { throw new Error('offline'); });
    const { plus } = loadPlus({ initConnection: init, getActiveSubscriptions: jest.fn(async () => active()) });
    await plus.startPlus();
    init.mockImplementation(async () => true);
    jest.advanceTimersByTime(3_600_000);
    await new Promise(r => setImmediate(r));
    await new Promise(r => setImmediate(r));
    expect(peek(plus).status).toBe('plus');
  });

  test('Restore: says "failed" when Apple cannot be reached, "none" only when Apple answered with nothing', async () => {
    const subs = jest.fn(async (): Promise<{ productId: string; isActive: boolean }[]> => { throw new Error('offline'); });
    const { plus } = loadPlus({ initConnection: jest.fn(async () => true), getActiveSubscriptions: subs, restorePurchases: jest.fn(async () => { throw new Error('offline'); }) });
    await plus.startPlus();
    expect(await plus.restorePlus()).toBe('failed');
    subs.mockImplementation(async () => []);
    expect(await plus.restorePlus()).toBe('failed'); // the sync itself failed
  });

  test('Restore finds a subscription: Plus', async () => {
    const subs = jest.fn(async (): Promise<{ productId: string; isActive: boolean }[]> => []);
    const { plus } = loadPlus({ initConnection: jest.fn(async () => true), getActiveSubscriptions: subs });
    await plus.startPlus();
    expect(await plus.restorePlus()).toBe('none');
    subs.mockImplementation(async () => active('app.dimroom.plus.monthly'));
    expect(await plus.restorePlus()).toBe('plus');
  });
});

// ---------------- checklist pass, 7 Nov 2026 ----------------
describe('checklist pass', () => {
  // startPlus and useNow start intervals; fake ones end with the test instead of keeping jest from exiting.
  beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }));
  afterEach(() => jest.useRealTimers());
  test('rule 10: an older "not subscribed" answer that arrives late does not lock a purchase that just went through', async () => {
    let answerOld!: (v: { productId: string; isActive: boolean }[]) => void;
    const subs = jest.fn(async () => active());
    const { plus } = loadPlus({ initConnection: jest.fn(async () => true), getActiveSubscriptions: subs });
    await plus.startPlus();
    subs.mockImplementationOnce(() => new Promise(r => { answerOld = r; })); // slow check, asked before the purchase
    const old = plus.refreshPlus();
    await plus.refreshPlus(); // the check after the purchase: Plus
    answerOld([]);
    await old;
    expect(peek(plus).status).toBe('plus');
  });

  test('rule 41b: an older check that fails late changes nothing while a newer one is still asking', async () => {
    let failOld!: (e: Error) => void;
    let answerNew!: (v: { productId: string; isActive: boolean }[]) => void;
    const subs = jest.fn()
      .mockImplementationOnce(() => new Promise((_, no) => { failOld = no; }))
      .mockImplementationOnce(() => new Promise(r => { answerNew = r; }));
    const { plus } = loadPlus({ initConnection: jest.fn(async () => true), getActiveSubscriptions: subs, fetchProducts: jest.fn(async () => []) });
    const old = plus.refreshPlus();
    const fresh = plus.refreshPlus();
    failOld(new Error('offline'));
    await old;
    expect(peek(plus).status).toBe('checking'); // was 'free': a subscriber briefly shown as locked out
    answerNew(active());
    await fresh;
    expect(peek(plus).status).toBe('plus');
  });

  test('rule 41b: a purchase landing invalidates a check asked before it', async () => {
    let onPurchase!: (p: { productId: string }) => Promise<void>;
    let answerOld!: (v: { productId: string; isActive: boolean }[]) => void;
    let finish!: () => void;
    const subs = jest.fn(async () => active());
    const { plus } = loadPlus({
      initConnection: jest.fn(async () => true), getActiveSubscriptions: subs,
      purchaseUpdatedListener: jest.fn(f => { onPurchase = f; }),
      finishTransaction: jest.fn(() => new Promise<void>(r => { finish = r; })),
    });
    await plus.startPlus();
    subs.mockImplementationOnce(() => new Promise(r => { answerOld = r; }));
    const old = plus.refreshPlus(); // asked before the purchase
    const bought = onPurchase({ productId: 'app.dimroom.plus.yearly' });
    answerOld([]); // "not subscribed", from before the purchase, lands while the purchase is being finished
    await old;
    expect(peek(plus).status).toBe('plus');
    finish();
    await bought;
    expect(peek(plus).status).toBe('plus');
  });

  test('rule 11: "now" is read again the moment the app comes back, not up to a minute later', async () => {
    const handlers: ((s: string) => void)[] = [];
    let store!: Store;
    let rntl!: typeof import('@testing-library/react-native/pure');
    jest.isolateModules(() => {
      jest.doMock('react', () => jest.requireActual('react')); // undo loadPlus's snapshot-only stand-in: this test needs real re-renders
      jest.doMock('../db', () => ({ loadAll: () => ({ entries: [], medicines: [], doses: [], tags: [], settings: {} }), put: jest.fn(), del: jest.fn(), putSetting: jest.fn(), batch: jest.fn(), replaceAll: jest.fn() }));
      jest.doMock('@/components/confirm', () => ({ notify: jest.fn(), confirm: jest.fn() }));
      const rn = require('react-native');
      jest.spyOn(rn.AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => { handlers.push(h); return { remove() {} }; }) as never);
      store = require('../store');
      rntl = require('@testing-library/react-native/pure');
    });
    const spy = jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 10, 7, 23, 59));
    const h = await rntl.renderHook(() => store.useNow(60_000));
    expect(h.result.current).toBe(Date.UTC(2026, 10, 7, 23, 59));
    spy.mockReturnValue(Date.UTC(2026, 10, 8, 7, 30)); // phone unlocked next morning
    await rntl.act(async () => handlers.forEach(f => f('active')));
    expect(h.result.current).toBe(Date.UTC(2026, 10, 8, 7, 30));
    spy.mockRestore();
  });

  test('rule 29: the Undo bar is read as state, so it goes the moment Undo is pressed and comes the moment an entry is deleted', async () => {
    let store!: Store;
    let rntl!: typeof import('@testing-library/react-native/pure');
    jest.isolateModules(() => {
      jest.doMock('react', () => jest.requireActual('react')); // undo loadPlus's snapshot-only stand-in: this test needs real re-renders
      jest.doMock('../db', () => ({ loadAll: () => ({ entries: [], medicines: [], doses: [], tags: [], settings: {} }), put: jest.fn(), del: jest.fn(), putSetting: jest.fn(), batch: jest.fn(), replaceAll: jest.fn() }));
      jest.doMock('@/components/confirm', () => ({ notify: jest.fn(), confirm: jest.fn() }));
      store = require('../store');
      rntl = require('@testing-library/react-native/pure');
    });
    const e = store.startAttack(2, Date.now() - 3_600_000, Date.now() - 60_000);
    const now = Date.now();
    const h = await rntl.renderHook(() => store.useRecentlyDeleted(now));
    expect(h.result.current).toBeNull();
    await rntl.act(async () => store.removeEntry(e.id));
    expect(h.result.current?.entry.id).toBe(e.id);
    await rntl.act(async () => store.undoDelete());
    expect(h.result.current).toBeNull();
  });

  test('renaming a symptom or trigger: trimmed, never blank, never onto another name on the same list', () => {
    const { store, rows } = loadStore();
    const [nausea, light] = store.getData().tags.filter(t => t.type === 'symptom');
    const r = store.saveTag({ ...nausea, label: '  Feeling sick ' });
    expect(r.label).toBe('Feeling sick');
    expect((rows.tag.get(nausea.id) as { label: string }).label).toBe('Feeling sick');
    expect(store.saveTag({ ...light, label: '   ' }).label).toBe(light.label);
    expect(store.saveTag({ ...light, label: 'FEELING SICK' }).label).toBe(light.label);
    expect(store.saveTag({ ...nausea, label: 'feeling sick' }).label).toBe('feeling sick'); // its own name in a new case is fine
    const trigger = store.getData().tags.find(t => t.type === 'trigger')!;
    expect(store.saveTag({ ...trigger, label: 'Feeling sick' }).label).toBe('Feeling sick'); // the other list is separate
  });

  test('renaming a medicine onto another one on the list keeps the old name, so its days never split', () => {
    const { store } = loadStore();
    const a = store.saveMedicine({ name: 'Ibuprofen' });
    const b = store.saveMedicine({ name: 'Paracetamol' });
    expect(store.saveMedicine({ ...b, name: ' ibuprofen' }).name).toBe('Paracetamol');
    expect(store.saveMedicine({ ...a, name: ' Ibuprofen 400 mg ' }).name).toBe('Ibuprofen 400 mg');
  });

  test('rule 40n: only the two real lists open from a link', () => {
    const { isTagType } = require('../model');
    expect(['symptom', 'trigger'].map(isTagType)).toEqual([true, true]);
    expect(['junk', '', undefined, ['symptom'], 'Symptom'].map(isTagType)).toEqual([false, false, false, false, false]);
  });
});

// ---------------- Codex review, 7 Nov 2026: each test fails on the code before that review ----------------
const EMPTY = (): Data => ({ entries: [], medicines: [], doses: [], tags: [], settings: { onboarded: true, dailyMode: false, haptics: true, reportNotes: '', reportMonths: 3 } });

describe('Codex review', () => {
  beforeEach(() => jest.useFakeTimers({ doNotFake: ['setTimeout', 'nextTick', 'setImmediate', 'queueMicrotask'] }));
  afterEach(() => jest.useRealTimers());
  test('1: a storage error while opening the diary turns saving off instead of crashing the app at launch', () => {
    const notify = jest.fn();
    let store!: Store;
    expect(() => jest.isolateModules(() => {
      jest.doMock('expo-sqlite', () => ({ openDatabaseSync: () => { throw new Error('unable to open database file'); } }));
      jest.doMock('../db', () => jest.requireActual('../db.native')); // undo loadStore's stand-in
      jest.doMock('@/components/confirm', () => ({ notify, confirm: jest.fn() }));
      store = require('../store'); // the real phone storage module, over the failing SQLite
    })).not.toThrow();
    expect(store.savingIsOff()).toBe(true);
    store.startAttack(2);
    expect(notify.mock.calls.map(c => c[0])).toEqual(['Not saving']);
  });

  test('2: a restore whose write fails keeps the old diary on screen and reports failure', () => {
    const { store, db } = loadStore();
    store.startAttack(2);
    db.replaceAll.mockImplementation(() => { throw new Error('database or disk is full'); });
    expect(store.replaceAllData(EMPTY())).toBe(false);
    expect(store.getData().entries.map(e => e.severity)).toEqual([2]);
    db.replaceAll.mockImplementation(() => {});
    expect(store.replaceAllData(EMPTY())).toBe(true);
    expect(store.getData().entries).toEqual([]);
  });

  test('3: a save that fails is kept and saved later: on the next change, on return to the app, and by the timed retry', () => {
    jest.useFakeTimers(); // all timers, so the retry can be stepped
    {
      const opts = { failWrites: true };
      const { store, rows, foreground } = loadStore(opts);
      const a = store.startAttack(2);
      expect(rows.entry.has(a.id)).toBe(false);
      opts.failWrites = false;
      store.setSetting('haptics', false); // the next change
      expect(rows.entry.get(a.id)).toMatchObject({ severity: 2 });

      opts.failWrites = true;
      const b = store.startAttack(3);
      opts.failWrites = false;
      foreground(); // back to the app
      expect(rows.entry.has(b.id)).toBe(true);

      opts.failWrites = true;
      const c = store.startAttack(1);
      opts.failWrites = false;
      jest.advanceTimersByTime(30_000); // storage freed while the app stayed open
      expect(rows.entry.has(c.id)).toBe(true);
      expect(jest.getTimerCount()).toBe(0); // nothing left to retry, so the retry stops
    }
  });

  test('4: a failed subscription check is said as such, kept when prices load, and checked again', async () => {
    const subs = jest.fn(async (): Promise<{ productId: string; isActive: boolean }[]> => { throw new Error('offline'); });
    const { plus } = loadPlus({ initConnection: jest.fn(async () => true), getActiveSubscriptions: subs });
    await plus.startPlus();
    expect(peek(plus).offers).toHaveLength(2); // prices loaded...
    expect(peek(plus).checkError).toMatch(/Couldn't check your subscription/); // ...and the failed check is not cleared by them
    subs.mockImplementation(async () => active());
    await plus.checkAgain();
    expect(peek(plus)).toMatchObject({ status: 'plus', checkError: null });
  });

  test('5: an empty price list is a failure with Try again, not "Getting prices" for ever', async () => {
    const products = jest.fn(async () => [] as object[]);
    const { plus } = loadPlus({ initConnection: jest.fn(async () => true), getActiveSubscriptions: jest.fn(async () => []), fetchProducts: products });
    await plus.startPlus();
    expect(peek(plus).error).toMatch(/Couldn't get prices/);
    products.mockImplementation(async () => [{ id: 'app.dimroom.plus.yearly', displayPrice: '£24.99' }]);
    await plus.loadOffers();
    expect(peek(plus)).toMatchObject({ error: null, offers: [{ id: 'app.dimroom.plus.yearly', price: '£24.99' }] });
  });
});

describe('rules 41e-41g', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('41f: an export waits for the pending save, and stops while it fails or the diary could not be read', () => {
    const opts = { failWrites: true };
    const { store, rows, notify } = loadStore(opts);
    const a = store.startAttack(2);
    notify.mockClear();
    expect(store.readyToExport('save a backup')).toBe(false);
    expect(notify.mock.calls[0][0]).toBe("Couldn't save a backup");
    opts.failWrites = false;
    expect(store.readyToExport('save a backup')).toBe(true);
    expect(rows.entry.has(a.id)).toBe(true); // saved first, then exported
    const off = loadStore({ loadThrows: true });
    expect(off.store.readyToExport('export')).toBe(false); // never a file of the empty stand-in
  });

  test('41g: damaged details read back as defaults are counted and said once a screen is up', async () => {
    const notify = jest.fn();
    let store!: Store;
    let rntl!: typeof import('@testing-library/react-native/pure');
    jest.isolateModules(() => {
      jest.doMock('react', () => jest.requireActual('react'));
      jest.doMock('../db', () => ({ loadAll: () => EMPTY(), repairs: () => 3, put: jest.fn(), del: jest.fn(), putSetting: jest.fn(), batch: jest.fn(), replaceAll: jest.fn() }));
      jest.doMock('@/components/confirm', () => ({ notify, confirm: jest.fn() }));
      store = require('../store');
      rntl = require('@testing-library/react-native/pure');
    });
    expect(store.repairsOnLoad()).toBe(3);
    const a = await rntl.renderHook(() => store.useData());
    const b = await rntl.renderHook(() => store.useData());
    jest.runOnlyPendingTimers();
    expect(notify).toHaveBeenCalledTimes(1); // once, not per screen
    expect(notify.mock.calls[0][0]).toBe('Some details were repaired');
    expect(notify.mock.calls[0][1]).toMatch(/^3 details in your diary couldn't be read/);
    a.unmount(); b.unmount();
  });

  test('41g: the phone storage counts each damaged value it reads as a default', () => {
    const { fromRow } = require('../tables') as typeof import('../tables');
    let n = 0;
    fromRow('entry', { id: 'a', tags: '{oops' }, () => n++);
    fromRow('entry', { id: 'b', tags: '"text"' }, () => n++);
    fromRow('entry', { id: 'c', tags: '["s1"]' }, () => n++);
    expect(n).toBe(2);
    const { readBackup } = require('../backup') as typeof import('../backup');
    const file = { format: 'dimroom-backup', version: 1, entries: [{ id: 'e', kind: 'attack', startAt: Date.UTC(2026, 0, 1), severity: 2, tags: [] }],
      medicines: [{ id: 'm', name: 'Ibuprofen' }], doses: [], tags: [], settings: { dailyMode: true, haptics: true, reportNotes: '', reportMonths: 3 } };
    expect(readBackup(JSON.stringify(file)).filled).toBe(5 + 3); // endAt, day, notes, createdAt, updatedAt; limitDays, hidden, sort
  });
});

test('43hs: dismissing the launch warning never silently approves an incomplete export', async () => {
  const { store, notify } = loadStore({ repairs: 2 });
  expect(await store.readyToExport('save a backup')).toBe(false);
  expect(notify.mock.calls.at(-1)?.[1]).toContain('2');
});
