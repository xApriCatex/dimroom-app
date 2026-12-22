// B3 (mutation testing): Plus purchase flows no other test drove (buying, cancelling, Apple's errors, Manage, the screen
// being told of changes). Apple's purchase module is a stand-in; everything after it is the real plus.native.ts.
import { CHECK_FAILED } from '../plus-common';

type Plus = typeof import('../plus.native');
/* eslint-disable @typescript-eslint/no-require-imports -- the purchase code is loaded fresh, after its fakes */
type Kit = Record<string, jest.Mock> & { ErrorCode: { UserCancelled: string } };

const YEAR = 'app.dimroom.plus.yearly', MONTH = 'app.dimroom.plus.monthly';
const active = [{ productId: YEAR, isActive: true }];
const tick = () => new Promise(r => setImmediate(r));

function load(over: Record<string, unknown> | null) {
  const handlers: ((s: string) => void)[] = [];
  const screen: { subscribe?: (l: () => void) => () => void } = {};
  let plus!: Plus, kit!: Kit, openURL!: jest.Mock;
  jest.isolateModules(() => {
    let kept: string | null = null;
    jest.doMock('../db', () => ({ readMeta: () => kept, writeMeta: (_: string, v: string) => { kept = v; } }));
    if (over) {
      jest.doMock('expo-iap', () => ({
        ErrorCode: { UserCancelled: 'user-cancelled' },
        purchaseUpdatedListener: jest.fn(), purchaseErrorListener: jest.fn(), finishTransaction: jest.fn(async () => {}),
        initConnection: jest.fn(async () => true), getActiveSubscriptions: jest.fn(async () => []),
        fetchProducts: jest.fn(async () => [{ id: YEAR, displayPrice: '£24.99' }, { id: MONTH, displayPrice: '£2.99' }]),
        restorePurchases: jest.fn(async () => {}), requestPurchase: jest.fn(async () => {}), showManageSubscriptionsIOS: jest.fn(async () => {}),
        ...over,
      }));
    } else {
      jest.doMock('expo-iap', () => { throw new Error('The purchase module is not in this build'); });
    }
    // The screen's hook: keep the subscribe function the screen would be handed, and read the current state.
    jest.doMock('react', () => ({ ...jest.requireActual('react'),
      useSyncExternalStore: (sub: (l: () => void) => () => void, get: () => unknown) => { screen.subscribe = sub; return get(); } }));
    const url = jest.fn(() => Promise.resolve(true));
    openURL = url;
    jest.doMock('react-native/Libraries/Linking/Linking', () => ({ __esModule: true, default: { openURL: url } }));
    const rn = require('react-native');
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => { handlers.push(h); return { remove() {} }; }) as never);
    plus = require('../plus.native');
    require('react-native').Linking.openURL = url; // the index may hand out an earlier copy of Linking: cover both
    if (over) kit = require('expo-iap');
  });
  const appState = async (s: string) => { handlers.forEach(h => h(s)); await tick(); };
  const peek = () => plus.usePlus();
  return { plus, kit, openURL, appState, peek, screen };
}

beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }));
afterEach(() => jest.useRealTimers());

test('before the App Store answers: checking, no prices, nothing busy', () => {
  const { peek } = load({});
  expect(peek()).toEqual({ status: 'checking', offers: [], loadingOffers: true, busy: false, error: null, checkError: null, has: false });
});

test("buying asks Apple's sheet for that plan as a subscription, clears an old error, and a second tap while it is open does nothing", async () => {
  const { plus, kit, peek } = load({});
  await plus.startPlus();
  kit.purchaseErrorListener.mock.calls[0][0]({ code: 'network', message: 'Old failure' });
  expect(peek().error).toMatch(/^The purchase didn't go through/);
  let open!: () => void;
  kit.requestPurchase.mockImplementation(() => new Promise<void>(r => { open = r; }));
  const buying = plus.buyPlus(MONTH);
  expect(peek()).toMatchObject({ busy: true, error: null });
  await plus.buyPlus(YEAR);
  expect(kit.requestPurchase).toHaveBeenCalledTimes(1);
  expect(kit.requestPurchase).toHaveBeenCalledWith({ request: { apple: { sku: MONTH } }, type: 'subs' });
  open(); await buying;
});

test('a purchase sheet that fails to open clears the spinner', async () => {
  const { plus, kit, peek } = load({ requestPurchase: jest.fn(async () => { throw new Error('sheet failed'); }) });
  await plus.startPlus();
  await plus.buyPlus(YEAR);
  expect(kit.requestPurchase).toHaveBeenCalled();
  expect(peek().busy).toBe(false);
});

test('a purchase that lands is finished with Apple as a subscription (not used up), unlocks Plus and clears the spinner', async () => {
  const { plus, kit, peek } = load({});
  await plus.startPlus();
  kit.requestPurchase.mockImplementation(() => new Promise(() => {}));
  void plus.buyPlus(YEAR);
  kit.getActiveSubscriptions.mockResolvedValue(active);
  const p = { productId: YEAR, id: 't1' };
  await kit.purchaseUpdatedListener.mock.calls[0][0](p);
  expect(kit.finishTransaction).toHaveBeenCalledWith({ purchase: p, isConsumable: false });
  expect(peek()).toMatchObject({ status: 'plus', busy: false, error: null });
});

test("a purchase for some other app's product is left alone", async () => {
  const { plus, kit } = load({});
  await plus.startPlus();
  const asked = kit.getActiveSubscriptions.mock.calls.length;
  await kit.purchaseUpdatedListener.mock.calls[0][0]({ productId: 'other.app.coins', id: 't2' });
  expect(kit.finishTransaction).not.toHaveBeenCalled();
  expect(kit.getActiveSubscriptions.mock.calls.length).toBe(asked);
});

test("cancelling Apple's sheet is silent; a real failure is shown; both clear the spinner", async () => {
  const { plus, kit, peek } = load({});
  await plus.startPlus();
  const failed = kit.purchaseErrorListener.mock.calls[0][0];
  await plus.buyPlus(YEAR);
  failed({ code: 'user-cancelled', message: 'The user cancelled' });
  expect(peek()).toMatchObject({ busy: false, error: null });
  void plus.buyPlus(YEAR);
  failed({ code: 'network', message: 'Payment could not be completed' });
  expect(peek().busy).toBe(false);
  expect(peek().error).toMatch(/^The purchase didn't go through/); // 43ht: never Apple's own text
});

test('coming back to the app checks again; going to the background does not', async () => {
  const { plus, kit, appState } = load({});
  await plus.startPlus();
  const n = kit.getActiveSubscriptions.mock.calls.length;
  await appState('background');
  expect(kit.getActiveSubscriptions.mock.calls.length).toBe(n);
  await appState('active');
  expect(kit.getActiveSubscriptions.mock.calls.length).toBe(n + 1);
});

test('connecting twice connects once; reconnecting after a failed launch does not add the purchase listeners again', async () => {
  const { plus, kit } = load({ initConnection: jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(true) });
  await plus.startPlus();
  await plus.startPlus();
  await plus.startPlus();
  expect(kit.initConnection).toHaveBeenCalledTimes(2);
  expect(kit.purchaseUpdatedListener).toHaveBeenCalledTimes(1);
  expect(kit.purchaseErrorListener).toHaveBeenCalledTimes(1);
});

test('a first check that fails says so and shows the free plan, never "checking" for ever; a subscriber whose check fails keeps Plus without the warning', async () => {
  const { plus, kit, peek } = load({ getActiveSubscriptions: jest.fn(async () => { throw new Error('offline'); }) });
  await plus.startPlus();
  expect(peek()).toMatchObject({ status: 'free', checkError: CHECK_FAILED });
  kit.getActiveSubscriptions.mockResolvedValueOnce(active);
  await plus.checkAgain();
  expect(peek()).toMatchObject({ status: 'plus', checkError: null });
  await plus.checkAgain();
  expect(peek()).toMatchObject({ status: 'plus', checkError: null });
});

test('Restore shows the spinner while Apple syncs; a sync that works with a check that fails is "failed", not "nothing to restore"', async () => {
  let synced!: () => void;
  const { plus, kit, peek } = load({ restorePurchases: jest.fn(() => new Promise<void>(r => { synced = r; })) });
  await plus.startPlus();
  kit.getActiveSubscriptions.mockRejectedValue(new Error('offline'));
  const restoring = plus.restorePlus();
  expect(peek().busy).toBe(true);
  synced();
  expect(await restoring).toBe('failed');
  expect(peek().busy).toBe(false);
});

test('prices that cannot be reached say so', async () => {
  const { plus, peek } = load({ fetchProducts: jest.fn(async () => { throw new Error('offline'); }) });
  await plus.startPlus();
  expect(peek().error).toBe("Couldn't reach the App Store. Check your connection and try again.");
});

test('asking for prices, or Try again, before the first connection connects first', async () => {
  const a = load({});
  await a.plus.loadOffers();
  expect(a.kit.initConnection).toHaveBeenCalledTimes(1);
  const b = load({});
  await b.plus.checkAgain();
  expect(b.kit.initConnection).toHaveBeenCalledTimes(1);
});

test("Manage subscription opens Apple's own sheet; if that fails, Apple's web page", async () => {
  const { plus, kit, openURL } = load({});
  await plus.manageSubscription();
  expect(kit.showManageSubscriptionsIOS).toHaveBeenCalled();
  expect(openURL).not.toHaveBeenCalled();
  kit.showManageSubscriptionsIOS.mockRejectedValueOnce(new Error('no sheet'));
  await plus.manageSubscription();
  expect(openURL).toHaveBeenCalledWith('https://apps.apple.com/account/subscriptions');
});

test('a build without the purchase module: Manage opens the web page and no failed-check warning appears', async () => {
  const { plus, openURL, peek } = load(null);
  await plus.manageSubscription();
  expect(openURL).toHaveBeenCalledWith('https://apps.apple.com/account/subscriptions');
  expect(peek().checkError).toBeNull();
});

test('the Plus screen is told about every change, and stops being told once it has gone', async () => {
  const { plus, peek, screen } = load({});
  peek();
  const told = jest.fn();
  const leave = screen.subscribe!(told);
  await plus.startPlus();
  expect(told).toHaveBeenCalled();
  const n = told.mock.calls.length;
  leave();
  await plus.checkAgain();
  expect(told.mock.calls.length).toBe(n);
});

// Mutation run 2026-11-16 (rule 41b): the order in which checks answer.
test('a check asked before a purchase that answers last, after the purchase\'s own check, does not lock Plus again', async () => {
  const { plus, kit, peek } = load({});
  await plus.startPlus();
  let answerOld!: (v: unknown) => void, answerNew!: (v: unknown) => void;
  kit.getActiveSubscriptions
    .mockImplementationOnce(() => new Promise(r => { answerOld = r; }))
    .mockImplementationOnce(() => new Promise(r => { answerNew = r; }));
  const old = plus.refreshPlus(); // asked before the purchase
  const bought = kit.purchaseUpdatedListener.mock.calls[0][0]({ productId: YEAR, id: 't3' });
  await tick(); // the purchase is finished with Apple and its own check is asking
  answerNew(active);
  await bought;
  expect(peek().status).toBe('plus');
  answerOld([]); // the older "not subscribed" lands last
  await old;
  expect(peek().status).toBe('plus');
});

test('Restore says "plus", not "failed", when a newer check overtook its own and found Plus', async () => {
  const { plus, kit, appState } = load({});
  await plus.startPlus();
  let answerRestore!: (v: unknown) => void;
  kit.getActiveSubscriptions.mockImplementationOnce(() => new Promise(r => { answerRestore = r; })).mockResolvedValueOnce(active);
  const restoring = plus.restorePlus();
  await tick(); // Apple has synced; Restore's own check is asking
  await appState('active'); // coming back to the app asks again and finds Plus
  answerRestore(active);
  expect(await restoring).toBe('plus');
});

test('a subscriber whose Restore worked keeps Plus when a later reconnect fails (offline again)', async () => {
  const { plus, kit, appState, peek } = load({ initConnection: jest.fn(async () => { throw new Error('offline'); }) });
  await plus.startPlus(); // offline at launch: free, not connected
  kit.getActiveSubscriptions.mockResolvedValue(active);
  expect(await plus.restorePlus()).toBe('plus');
  await appState('active'); // back to the app, the reconnect fails again
  expect(peek()).toMatchObject({ status: 'plus', has: true });
});

// Rule 43fj: every spy (the AppState stand-ins above) is taken back after each test.
afterEach(() => jest.restoreAllMocks());

const paid = { productId: YEAR, id: 'paid', purchaseState: 'purchased' };
test('43hi: pending stays visible across an empty foreground check and blocks only Buy', async () => {
  const { plus, kit, peek, appState } = load({});
  await plus.startPlus();
  await plus.buyPlus(YEAR);
  await kit.purchaseUpdatedListener.mock.calls[0][0]({ ...paid, purchaseState: 'pending' });
  await appState('active');
  expect(peek()).toMatchObject({ waiting: true, busy: false, has: false });
  expect(kit.finishTransaction).not.toHaveBeenCalled();
  await plus.buyPlus(MONTH);
  expect(kit.requestPurchase).toHaveBeenCalledTimes(1);
  expect(await plus.restorePlus()).toBe('none');
  expect(peek().waiting).toBe(false);
});

test('43hm: timeout waits for foreground, stale errors and a pending notice cannot release Restore', async () => {
  const { plus, kit, peek, appState } = load({ ErrorCode: { Pending: 'pending' } });
  await plus.startPlus();
  await plus.buyPlus(YEAR);
  await appState('background');
  await jest.advanceTimersByTimeAsync(61000);
  expect(peek().busy).toBe(true);
  await appState('active');
  const checks = kit.getActiveSubscriptions.mock.calls.length;
  await jest.advanceTimersByTimeAsync(60001);
  expect(peek().busy).toBe(false);
  expect(kit.getActiveSubscriptions.mock.calls.length).toBeGreaterThan(checks);
  await plus.buyPlus(MONTH);
  const fail = kit.purchaseErrorListener.mock.calls[0][0];
  fail({ code: 'network' });
  expect(peek().busy).toBe(true);
  await jest.advanceTimersByTimeAsync(60001);
  let sync!: () => void;
  kit.restorePurchases.mockImplementation(() => new Promise<void>(r => { sync = r; }));
  const restore = plus.restorePlus();
  fail({ code: 'network' });
  fail({ code: 'pending' });
  expect(peek()).toMatchObject({ busy: true, waiting: true, error: null });
  sync();
  expect(await restore).toBe('none');
});

test('43hu: delayed lists keep the paid period until this transaction is refunded', async () => {
  const history = jest.fn().mockResolvedValue([]);
  const { plus, kit, peek } = load({ getAvailablePurchases: history });
  await plus.startPlus();
  const notice = kit.purchaseUpdatedListener.mock.calls[0][0]({ ...paid, expirationDateIOS: Date.now() + 90000 });
  expect(peek().has).toBe(true);
  await notice;
  expect(peek().has).toBe(true);
  expect(history).toHaveBeenCalledWith({ onlyIncludeActiveItemsIOS: false });
  history.mockRejectedValueOnce(new Error('offline'));
  await plus.refreshPlus();
  expect(peek().has).toBe(true);
  history.mockResolvedValue([{ ...paid, revocationDateIOS: 1 }]);
  await plus.refreshPlus();
  expect(peek().has).toBe(false);
});

test('43hu: missing history ends access only after sync, and a refund notice overrides stale lists', async () => {
  const { plus, kit, peek } = load({ getAvailablePurchases: jest.fn(async () => []) });
  await plus.startPlus();
  const notice = kit.purchaseUpdatedListener.mock.calls[0][0];
  await notice(paid);
  expect(peek().has).toBe(true);
  expect(await plus.restorePlus()).toBe('none');
  kit.getActiveSubscriptions.mockResolvedValue([{ ...active[0], transactionId: paid.id }]);
  await notice(paid);
  await notice({ ...paid, revocationDateIOS: 1 });
  expect(peek().has).toBe(false);
});

test('43hu: a synced Restore still has a trace if the active list has this transaction', async () => {
  const { plus, kit, peek } = load({ getAvailablePurchases: jest.fn(async () => []) });
  await plus.startPlus();
  await kit.purchaseUpdatedListener.mock.calls[0][0](paid);
  kit.getActiveSubscriptions.mockResolvedValue([{ ...active[0], transactionId: paid.id }]);
  expect(await plus.restorePlus()).toBe('plus');
  expect(peek().has).toBe(true);
});

test('43hu: a notice during Restore was never part of the earlier sync', async () => {
  const { plus, kit, peek } = load({ getAvailablePurchases: jest.fn(async () => []) });
  await plus.startPlus();
  let answer!: (v: object[]) => void;
  kit.getActiveSubscriptions.mockImplementationOnce(() => new Promise(r => { answer = r; }));
  const restoring = plus.restorePlus();
  await tick();
  await kit.purchaseUpdatedListener.mock.calls[0][0](paid);
  answer([]);
  expect(await restoring).toBe('plus');
  expect(peek().has).toBe(true);
});
