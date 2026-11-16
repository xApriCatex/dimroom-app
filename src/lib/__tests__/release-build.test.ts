/* eslint-disable @typescript-eslint/no-require-imports -- the purchase file is loaded fresh with its store module missing */
// B1 / rule 42a: a shortcut meant for development must not reach the release build. Without the store module, only a
// development build unlocks everything; a release build stays free, says why, and Restore never says "Plus is on".
type Plus = typeof import('../plus.native');
const g = globalThis as { __DEV__?: boolean };
const devWas = g.__DEV__;
afterEach(() => { g.__DEV__ = devWas; });

function loadWithoutStore(dev: boolean): Plus {
  g.__DEV__ = dev;
  let plus!: Plus;
  jest.isolateModules(() => {
    jest.doMock('expo-iap', () => { throw new Error('Native module ExpoIap is not available'); });
    jest.doMock('react', () => ({ ...jest.requireActual('react'), useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));
    plus = require('../plus.native');
  });
  return plus;
}

test('a release build that cannot load the store module does not unlock Plus', async () => {
  const plus = loadWithoutStore(false);
  const s = plus.usePlus();
  expect(s.has).toBe(false);
  expect(s.status).toBe('free');
  expect(s.error).toMatch(/App Store/);
  expect(await plus.restorePlus()).toBe('failed');
});

test('a development build (Expo Go) with no store module still unlocks everything for testing', async () => {
  const plus = loadWithoutStore(true);
  expect(plus.usePlus()).toMatchObject({ status: 'open', has: true });
  expect(await plus.restorePlus()).toBe('plus');
});

// Codex read 1: expo-iap 6.2 loads its native half only when first used, so a copy built without it imports fine and
// fails at the first call. Before the fix that left Plus on "checking" for ever and could never start again.
function loadWithLazyFailure(dev: boolean): Plus {
  g.__DEV__ = dev;
  let plus!: Plus;
  const fail = () => { throw new Error("Cannot find native module 'ExpoIap'"); };
  jest.isolateModules(() => {
    jest.doMock('expo-iap', () => ({
      ErrorCode: { UserCancelled: 'user-cancelled' },
      purchaseUpdatedListener: fail, purchaseErrorListener: fail, initConnection: fail, getActiveSubscriptions: fail,
      fetchProducts: fail, restorePurchases: fail, requestPurchase: fail, finishTransaction: fail, showManageSubscriptionsIOS: fail,
    }));
    jest.doMock('react', () => ({ ...jest.requireActual('react'), useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));
    plus = require('../plus.native');
  });
  return plus;
}

test('a release build whose store module fails on first use shows the free plan and why, not "checking" for ever', async () => {
  const plus = loadWithLazyFailure(false);
  await plus.startPlus();
  expect(plus.usePlus()).toMatchObject({ status: 'free', has: false, error: expect.stringMatching(/App Store/) });
  await plus.checkAgain(); // Try again does not throw or unlock either
  expect(plus.usePlus()).toMatchObject({ status: 'free', has: false });
  expect(await plus.restorePlus()).toBe('failed');
});

test('a development build whose store module fails on first use still unlocks for testing', async () => {
  const plus = loadWithLazyFailure(true);
  await plus.startPlus();
  expect(plus.usePlus()).toMatchObject({ status: 'open', has: true });
});

test('a store module that takes the purchase listener but fails on the next one does not pile up listeners on each retry', async () => {
  g.__DEV__ = false;
  const live = new Set<number>();
  let n = 0;
  let plus!: Plus;
  jest.isolateModules(() => {
    jest.doMock('expo-iap', () => ({
      ErrorCode: { UserCancelled: 'user-cancelled' },
      purchaseUpdatedListener: () => { const id = n++; live.add(id); return { remove: () => live.delete(id) }; },
      purchaseErrorListener: () => { throw new Error("Cannot find native module 'ExpoIap'"); },
    }));
    jest.doMock('react', () => ({ ...jest.requireActual('react'), useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));
    plus = require('../plus.native');
  });
  await plus.startPlus();
  await plus.checkAgain();
  await plus.checkAgain();
  expect(n).toBe(3); // really tried three times
  expect(live.size).toBe(0); // and left none behind
  expect(plus.usePlus()).toMatchObject({ status: 'free', has: false });
});

// Mutation run 2026-11-16: Restore clears the message; Try again must put the reason back, not leave a bare paywall.
test('after a failed Restore, Try again still says why Plus cannot be bought', async () => {
  const plus = loadWithLazyFailure(false);
  await plus.startPlus();
  expect(await plus.restorePlus()).toBe('failed');
  await plus.checkAgain();
  expect(plus.usePlus()).toMatchObject({ status: 'free', has: false, error: expect.stringMatching(/App Store/) });
});
