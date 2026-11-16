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
