/* eslint-disable @typescript-eslint/no-require-imports -- the purchase code is loaded fresh, after its fakes */
// Codex read of the 1.0.1 changes, findings 4 and 5: Plus on the phone, with the App Store stood in by a fake and the
// real phone storage (db.native.ts over the SQLite stand-in). Each test failed on the code before its fix.
jest.mock('expo-sqlite', () => require('../../../test-support/fake-expo-sqlite'));

type Plus = typeof import('../plus.native');
const YEAR = 'app.dimroom.plus.yearly';
const BOTH = [{ id: YEAR, displayPrice: '£24.99' }, { id: 'app.dimroom.plus.monthly', displayPrice: '£2.99' }];
const tick = () => new Promise(r => setImmediate(r));
const never = () => new Promise<never>(() => {});

function loadPlus(over: Record<string, unknown>) {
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
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation((() => ({ remove() {} })) as never);
    plus = require('../plus.native');
    kit = require('expo-iap');
  });
  return { plus, kit, peek: () => plus.usePlus() };
}

beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }));
afterEach(() => jest.useRealTimers());

test('finding 4: Plus ends with the paid period, at once, not at the next hourly check', async () => {
  const end = Date.now() + 30 * 60_000;
  const subs = jest.fn(async () => [{ productId: YEAR, isActive: true, expirationDateIOS: end }] as object[]);
  const { plus, peek } = loadPlus({ getActiveSubscriptions: subs });
  await plus.startPlus();
  expect(plus.plusNow()).toBe(true);
  jest.setSystemTime(end + 60_000); // the subscription lapsed while the app sat open; no check has run since
  subs.mockImplementation(async () => []);
  expect(peek().has).toBe(false);
  expect(plus.plusNow()).toBe(false);
  for (let i = 0; i < 5; i++) await tick();
  expect(peek().status).toBe('free'); // and the check it asked for has put the screen right
});

test('finding 4: a renewal found by that check turns Plus straight back on', async () => {
  const end = Date.now() + 30 * 60_000;
  const subs = jest.fn(async () => [{ productId: YEAR, isActive: true, expirationDateIOS: end }] as object[]);
  const { plus } = loadPlus({ getActiveSubscriptions: subs });
  await plus.startPlus();
  jest.setSystemTime(end + 60_000);
  subs.mockImplementation(async () => [{ productId: YEAR, isActive: true, expirationDateIOS: end + 365 * 86_400_000 }]);
  expect(plus.plusNow()).toBe(false);
  for (let i = 0; i < 5; i++) await tick();
  expect(plus.plusNow()).toBe(true);
});

test('finding 5: prices that never come are given up on, with the usual message', async () => {
  const { plus, peek } = loadPlus({ fetchProducts: jest.fn(never) });
  const starting = plus.startPlus();
  for (let i = 0; i < 5; i++) await tick();
  await jest.advanceTimersByTimeAsync(31_000);
  await starting;
  expect(peek().error).toMatch(/Couldn't reach the App Store/);
});

test('finding 5: a Restore Apple never answers ends as failed, and a second tap meanwhile starts nothing', async () => {
  const { plus, kit, peek } = loadPlus({ restorePurchases: jest.fn(never) });
  await plus.startPlus();
  const first = plus.restorePlus();
  await expect(plus.restorePlus()).resolves.toBe('busy');
  expect(kit.restorePurchases).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(91_000);
  await expect(first).resolves.toBe('failed');
  expect(peek().busy).toBe(false);
});
