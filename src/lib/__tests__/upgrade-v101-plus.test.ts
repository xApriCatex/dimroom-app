/* eslint-disable @typescript-eslint/no-require-imports -- each version is loaded fresh against the same mocked disk */
// Upgrade proof for a subscriber (APP-CHECKLIST 43ez, 43gp; brief app-pipeline-update-all 2026-12-17): someone with Plus
// on the live 1.0.1 (build 7) must still have Plus the first time the new version opens, also offline. The saved
// record is written by the real 1.0.1 code (fixtures/v1.0.1 is `git show 479a5e56:src/lib/{plus.native,plus-common}.ts`,
// unchanged) against a fake database; the new code then opens the same database.
const YEAR = 'app.dimroom.plus.yearly';
const DAY = 86_400_000;
const KEY = 'plusUntil';
const products = [{ id: YEAR, displayPrice: '£24.99' }];
const active = () => [{ productId: YEAR, isActive: true, expirationDateIOS: Date.now() + 30 * DAY }];
const offline = async (): Promise<never> => { throw new Error('offline'); };

function disk() {
  const primary = new Map<string, string>();
  const backup = new Map<string, string>();
  const diary = { broken: false }; // the diary database refusing reads and writes
  const refuse = () => { if (diary.broken) throw new Error('SQLITE_IOERR'); };
  return { primary, backup, diary, db: {
    readMeta: jest.fn((key: string) => { refuse(); return primary.get(key) ?? null; }),
    writeMeta: jest.fn((key: string, value: string | null) => { refuse(); if (value === null) primary.delete(key); else primary.set(key, value); }),
    readPlusCopy: jest.fn(() => backup.get(KEY) ?? null),
    writePlusCopy: jest.fn((v: string) => { backup.set(KEY, v); }),
  } };
}

type Store = { getActiveSubscriptions: () => Promise<unknown> };
function load(path: string, storage: ReturnType<typeof disk>, store: Store) {
  let plus!: { startPlus: () => Promise<void>; plusNow: () => boolean; refreshPlus: () => Promise<unknown> };
  jest.isolateModules(() => {
    jest.doMock('../db', () => storage.db);
    jest.doMock('expo-iap', () => ({
      getActiveSubscriptions: store.getActiveSubscriptions, fetchProducts: jest.fn(async () => products),
      finishTransaction: jest.fn(async () => {}), requestPurchase: jest.fn(async () => {}), initConnection: jest.fn(async () => true),
      restorePurchases: jest.fn(async () => {}), purchaseUpdatedListener: jest.fn(), purchaseErrorListener: jest.fn(), ErrorCode: {},
    }));
    jest.doMock('react', () => ({ useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));
    const { AppState } = require('react-native');
    AppState.currentState = 'active';
    jest.spyOn(AppState, 'addEventListener').mockImplementation((() => ({ remove() {} })) as never);
    plus = require(path);
  });
  return plus;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

async function subscriberOn101() {
  const storage = disk();
  const old = load('./fixtures/v1.0.1/plus.native', storage, { getActiveSubscriptions: jest.fn(async () => active()) });
  await old.startPlus();
  expect(old.plusNow()).toBe(true);
  return storage;
}

test('1.0.1 wrote the subscription record the new version reads', async () => {
  const storage = await subscriberOn101();
  const saved = JSON.parse(storage.primary.get(KEY)!);
  expect(typeof saved.at).toBe('number');
  expect(saved.until).toBeGreaterThan(Date.now());
});

test.each([
  ['the App Store says subscribed', jest.fn(async () => active())],
  ['offline', jest.fn(offline)],
  ['the App Store never answers', jest.fn(() => new Promise<never>(() => {}))],
])('a 1.0.1 subscriber keeps Plus after updating: %s', async (_, getActiveSubscriptions) => {
  const storage = await subscriberOn101();
  const app = load('../plus.native', storage, { getActiveSubscriptions });
  const started = app.startPlus();
  await jest.advanceTimersByTimeAsync(31_000); // past the 30 s limit on an App Store call
  await started;
  expect(app.plusNow()).toBe(true);
});

test('after the update the record is saved again in a form the next version reads offline', async () => {
  const storage = await subscriberOn101();
  const app = load('../plus.native', storage, { getActiveSubscriptions: jest.fn(async () => active()) });
  await app.startPlus();
  expect(storage.backup.get(KEY)).toBeDefined();
  storage.primary.delete(KEY); // only the new second copy left
  const again = load('../plus.native', storage, { getActiveSubscriptions: jest.fn(offline) });
  await again.startPlus();
  expect(again.plusNow()).toBe(true);
});

test('a 1.0.1 user who never subscribed stays free offline (no Plus given away)', async () => {
  const storage = disk();
  const old = load('./fixtures/v1.0.1/plus.native', storage, { getActiveSubscriptions: jest.fn(async () => []) });
  await old.startPlus();
  const app = load('../plus.native', storage, { getActiveSubscriptions: jest.fn(offline) });
  await app.startPlus();
  expect(app.plusNow()).toBe(false);
});

// Codex 1.0.2 read, finding 1: two checks overlap after the update; the older gets "not subscribed" late, the newer fails
// offline. 1.0.1 ignored the older answer; 1.0.2 must too, or the subscriber is locked out and stays so offline.
test('an older "not subscribed" landing after a newer check started never switches a subscriber off', async () => {
  const storage = await subscriberOn101();
  let older!: (v: unknown) => void;
  const answers = [new Promise(r => { older = r; }), Promise.reject(new Error('offline'))];
  answers[1].catch(() => {});
  const app = load('../plus.native', storage, { getActiveSubscriptions: jest.fn(() => answers.shift() ?? offline()) });
  const started = app.startPlus();
  await jest.advanceTimersByTimeAsync(10);
  await app.refreshPlus();
  older([]);
  await jest.advanceTimersByTimeAsync(31_000);
  await started;
  expect(app.plusNow()).toBe(true);
  const again = load('../plus.native', storage, { getActiveSubscriptions: jest.fn(offline) });
  await again.startPlus();
  expect(again.plusNow()).toBe(true);
});

// Finding 2 (APP-CHECKLIST 43gm): at the first launch after the update the diary database (holding 1.0.1's record) can't
// be read, and the App Store says "not subscribed". That answer must not be written to the new second copy, where it
// would outrank the paid record at the next offline launch.
test('a "not subscribed" answer while the 1.0.1 record is unreadable is not written over it', async () => {
  const storage = await subscriberOn101();
  storage.diary.broken = true;
  const app = load('../plus.native', storage, { getActiveSubscriptions: jest.fn(async () => []) });
  await app.startPlus();
  expect(app.plusNow()).toBe(false);
  expect(storage.backup.get(KEY)).toBeUndefined();
  storage.diary.broken = false;
  const again = load('../plus.native', storage, { getActiveSubscriptions: jest.fn(offline) });
  await again.startPlus();
  expect(again.plusNow()).toBe(true);
});
