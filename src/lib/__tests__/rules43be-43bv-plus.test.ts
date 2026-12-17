/* eslint-disable @typescript-eslint/no-require-imports -- restart the module against the same mocked disk */
const YEAR = 'app.dimroom.plus.yearly';
const DAY = 86_400_000;
const KEY = 'plusUntil';
const products = [{ id: YEAR, displayPrice: '£24.99' }];
const active = () => [{ productId: YEAR, isActive: true, expirationDateIOS: Date.now() + DAY }];
const offline = async (): Promise<never> => { throw new Error('offline'); };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function disk() {
  const primary = new Map<string, string>();
  const backup = new Map<string, string>();
  const write = (target: Map<string, string>) => (key: string, value: string | null) => {
    if (value === null) target.delete(key); else target.set(key, value);
  };
  return { primary, backup, db: {
    readMeta: jest.fn((key: string) => primary.get(key) ?? null), writeMeta: jest.fn(write(primary)),
    readPlusCopy: jest.fn(() => backup.get(KEY) ?? null), writePlusCopy: jest.fn((v: string) => write(backup)(KEY, v)),
  } };
}

function run(storage = disk(), getActiveSubscriptions = jest.fn(async (): Promise<ReturnType<typeof active>> => [])) {
  const fetchProducts = jest.fn(async () => products);
  const finishTransaction = jest.fn(async () => {});
  const requestPurchase = jest.fn(async () => {});
  const initConnection = jest.fn(async () => true);
  const restorePurchases = jest.fn(async () => {});
  let landed!: (p: object) => Promise<void>;
  let foreground!: (s: string) => void;
  let plus!: typeof import('../plus.native');
  jest.isolateModules(() => {
    jest.doMock('../db', () => storage.db);
    jest.doMock('expo-iap', () => ({ getActiveSubscriptions, fetchProducts, finishTransaction, requestPurchase, initConnection, restorePurchases,
      purchaseUpdatedListener: (f: typeof landed) => { landed = f; }, purchaseErrorListener: jest.fn(), ErrorCode: {} }));
    jest.doMock('react', () => ({ useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));
    const { AppState } = require('react-native');
    AppState.currentState = 'active';
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, f: typeof foreground) => { foreground = f; return { remove() {} }; }) as never);
    plus = require('../plus.native');
  });
  return { plus, peek: plus.usePlus, foreground: () => foreground('active'), buyEvent: (over = {}) => landed({ productId: YEAR, expirationDateIOS: Date.now() + DAY, ...over }),
    fetchProducts, finishTransaction, requestPurchase, getActiveSubscriptions, restorePurchases, initConnection };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

test('43be: a refused primary write keeps Plus after an offline restart and is retried on return', async () => {
  const storage = disk();
  const writable = storage.db.writeMeta.getMockImplementation()!;
  storage.db.writeMeta.mockImplementation(() => { throw new Error('busy'); });
  const first = run(storage, jest.fn(async () => active()));
  await first.plus.startPlus();
  expect(storage.primary.has(KEY)).toBe(false);
  const reopened = run(storage, jest.fn(offline));
  await reopened.plus.startPlus();
  expect(reopened.plus.plusNow()).toBe(true);
  storage.db.writeMeta.mockImplementation(writable);
  reopened.getActiveSubscriptions.mockReturnValueOnce(new Promise(() => {}));
  reopened.foreground();
  await jest.advanceTimersByTimeAsync(0);
  expect(storage.primary.has(KEY)).toBe(true);
});

test('43bu: an offline read of one copy never overwrites a newer refund in a temporarily unreadable copy', async () => {
  const storage = disk();
  const at = Date.now() - 1000;
  storage.primary.set(KEY, JSON.stringify({ at, until: at + DAY }));
  const refunded = JSON.stringify({ at: at + 1, until: null });
  storage.backup.set(KEY, refunded);
  storage.db.readPlusCopy.mockImplementationOnce(() => { throw new Error('busy'); });
  const app = run(storage, jest.fn(offline));
  await app.plus.startPlus();
  expect(storage.backup.get(KEY)).toBe(refunded);
  app.foreground();
  await jest.advanceTimersByTimeAsync(0);
  expect(app.plus.plusNow()).toBe(false);
});

test('43dq: Restore can report an owned answer when a later check failed to answer', async () => {
  const app = run();
  await app.plus.startPlus();
  const old = deferred<ReturnType<typeof active>>();
  app.getActiveSubscriptions.mockReturnValueOnce(old.promise).mockImplementationOnce(offline);
  const restoring = app.plus.restorePlus();
  await jest.advanceTimersByTimeAsync(0);
  await app.plus.refreshPlus();
  old.resolve(active());
  await expect(restoring).resolves.toBe('plus');
  expect(app.plus.plusNow()).toBe(true);
});

test.each(['primary', 'backup'] as const)('43bq: a refund wins after a failed %s write and offline restart', async refused => {
  const storage = disk();
  const first = run(storage, jest.fn(async () => active()));
  await first.plus.startPlus();
  const stale = storage[refused].get(KEY);
  expect(stale).toBeDefined();
  const write = refused === 'primary' ? storage.db.writeMeta : storage.db.writePlusCopy;
  write.mockImplementation(() => { throw new Error('busy'); });
  first.getActiveSubscriptions.mockResolvedValue([]);
  await first.plus.refreshPlus();
  expect(storage[refused].get(KEY)).toBe(stale);
  expect((await run(storage, jest.fn(offline)).plus.refreshPlus())).toBe('failed');
  const reopened = run(storage, jest.fn(offline));
  await reopened.plus.startPlus();
  expect(reopened.plus.plusNow()).toBe(false);
});

// 43bu as amended by 43gm (Codex 1.0.2 read): "not subscribed" is never written while a copy that may hold the paid
// period is unread, since it would outrank that copy at the next offline launch. It is shown at once, and written to
// every copy at the first check after the copies read again (the next launch).
test('43bu/43gm: a refund is not written over an unreadable copy, and is written to every copy once they read', async () => {
  const storage = disk();
  const at = Date.now() - 1000;
  storage.primary.set(KEY, JSON.stringify({ at, until: at + DAY }));
  storage.db.readMeta.mockImplementationOnce(() => { throw new Error('locked'); });
  storage.db.writeMeta.mockImplementationOnce(() => { throw new Error('locked'); });
  const first = run(storage);
  await first.plus.startPlus();
  expect(first.plus.plusNow()).toBe(false);
  expect(JSON.parse(storage.primary.get(KEY)!).until).toBe(at + DAY);
  expect(storage.backup.get(KEY)).toBeUndefined();
  const next = run(storage);
  await next.plus.startPlus();
  expect(next.plus.plusNow()).toBe(false);
  // The refused write set up above lands on this launch's first write; it is retried on return to the app.
  next.foreground();
  await jest.advanceTimersByTimeAsync(0);
  expect(JSON.parse(storage.primary.get(KEY)!).until).toBeNull();
  expect(JSON.parse(storage.backup.get(KEY)!).until).toBeNull();
});

test('43bq: a purchase event enables Plus offline but is finished only after at least one durable copy', async () => {
  const storage = disk();
  const first = run(storage, jest.fn(offline));
  await first.plus.startPlus();
  const primaryWrite = storage.db.writeMeta.getMockImplementation()!;
  storage.db.writeMeta.mockImplementation(() => { throw new Error('busy'); });
  storage.db.writePlusCopy.mockImplementation(() => { throw new Error('busy'); });
  await first.buyEvent();
  expect(first.plus.plusNow()).toBe(true);
  expect(first.finishTransaction).not.toHaveBeenCalled();
  storage.db.writeMeta.mockImplementation(primaryWrite);
  first.finishTransaction.mockImplementationOnce(async () => { expect(storage.primary.has(KEY)).toBe(true); });
  await first.buyEvent();
  expect(first.finishTransaction).toHaveBeenCalledTimes(1);
});

test('43be: preserves the paid period produced by the released single-copy format', async () => {
  const storage = disk();
  storage.primary.set(KEY, JSON.stringify({ at: Date.now() - 1000, until: Date.now() + DAY }));
  const app = run(storage, jest.fn(offline));
  await app.plus.startPlus();
  expect(app.plus.plusNow()).toBe(true);
});

test('43di: old owned answers survive newer starts and failures, but never newer StoreKit answers', async () => {
  const app = run();
  await app.plus.startPlus();
  const older = deferred<ReturnType<typeof active>>();
  const late = deferred<ReturnType<typeof active>>();
  app.getActiveSubscriptions.mockReturnValueOnce(older.promise).mockImplementationOnce(offline).mockReturnValueOnce(late.promise);
  const check = app.plus.refreshPlus();
  await app.plus.refreshPlus();
  const hung = app.plus.refreshPlus();
  older.resolve(active());
  await check;
  expect(app.plus.plusNow()).toBe(true);
  await app.plus.refreshPlus(); // a later authoritative refund
  late.resolve(active());
  await hung;
  expect(app.plus.plusNow()).toBe(false);
});

test('43dj: work arriving late cannot downgrade a purchase event or display a failure over a successful check', async () => {
  const app = run();
  await app.plus.startPlus();
  const old = deferred<ReturnType<typeof active>>();
  const failing = deferred<ReturnType<typeof active>>();
  app.getActiveSubscriptions.mockReturnValueOnce(old.promise).mockReturnValueOnce(failing.promise).mockImplementationOnce(offline);
  const outdated = app.plus.refreshPlus();
  const fail = app.plus.refreshPlus();
  await app.buyEvent();
  old.resolve([]);
  failing.reject(new Error('offline'));
  await Promise.all([outdated, fail]);
  expect(app.peek()).toMatchObject({ status: 'plus', checkError: null });
});

test('43bq: a foreground price fetch starts before a hung subscription check, hides prices and only accepts the newest result', async () => {
  const app = run();
  await app.plus.startPlus();
  const old = deferred<typeof products>();
  const fresh = deferred<typeof products>();
  app.getActiveSubscriptions.mockReturnValueOnce(new Promise(() => {}));
  app.fetchProducts.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  app.foreground();
  expect(app.fetchProducts).toHaveBeenCalledTimes(2);
  expect(app.peek()).toMatchObject({ offers: [], loadingOffers: true });
  const reopened = app.plus.loadOffers();
  fresh.resolve([{ ...products[0], displayPrice: '£29.99' }]);
  await reopened;
  old.resolve(products);
  await jest.advanceTimersByTimeAsync(0);
  expect(app.peek()).toMatchObject({ offers: [{ id: YEAR, price: '£29.99' }], loadingOffers: false });
});

test('43bj: opening the paywall before connection does not fetch or make a buy available until StoreKit connects', async () => {
  const app = run();
  const connection = deferred<boolean>();
  app.initConnection.mockReturnValueOnce(connection.promise);
  const starting = app.plus.startPlus();
  await app.plus.loadOffers();
  expect(app.fetchProducts).not.toHaveBeenCalled();
  expect(app.peek()).toMatchObject({ offers: [], loadingOffers: true });
  connection.resolve(true);
  await starting;
  expect(app.fetchProducts).toHaveBeenCalledTimes(1);
  expect(app.peek().offers).toHaveLength(1);
});

test('43bu: a stale buy tap cannot start a purchase while prices load or after they fail, and a failed tap retries prices', async () => {
  const app = run();
  await app.plus.startPlus();
  const loading = deferred<typeof products>();
  app.fetchProducts.mockReturnValueOnce(loading.promise);
  const prices = app.plus.loadOffers();
  await app.plus.buyPlus(YEAR);
  expect(app.requestPurchase).not.toHaveBeenCalled();
  loading.reject(new Error('offline'));
  await prices;
  expect(app.peek()).toMatchObject({ offers: [], loadingOffers: false });
  await app.plus.buyPlus(YEAR);
  expect(app.requestPurchase).not.toHaveBeenCalled();
  expect(app.fetchProducts).toHaveBeenCalledTimes(3);
  await app.plus.buyPlus(YEAR);
  expect(app.requestPurchase).toHaveBeenCalledTimes(1);
});

test('43bq: purchase after a refund in the same millisecond survives restart with one copy available', async () => {
  const storage = disk();
  const first = run(storage);
  await first.plus.startPlus();
  storage.db.writePlusCopy.mockImplementation(() => { throw new Error('busy'); });
  first.getActiveSubscriptions.mockImplementation(offline);
  await first.buyEvent();
  const reopened = run(storage, jest.fn(offline));
  await reopened.plus.startPlus();
  expect(reopened.plus.plusNow()).toBe(true);
});

test('43dq: expired and revoked transactions do not unlock Plus when StoreKit cannot be reached', async () => {
  const app = run(disk(), jest.fn(offline));
  await app.plus.startPlus();
  await app.buyEvent({ expirationDateIOS: Date.now() - 1 });
  await app.buyEvent({ revocationDateIOS: Date.now() - 1 });
  expect(app.plus.plusNow()).toBe(false);
  expect(app.finishTransaction).not.toHaveBeenCalled();
});

test('43di: seeded arrival orders keep a purchase and the latest fetched price independent', async () => {
  let seed = 0x43be;
  for (let round = 0; round < 12; round++) {
    const app = run();
    await app.plus.startPlus();
    const prior = deferred<ReturnType<typeof active>>();
    const oldPrice = deferred<typeof products>();
    const newPrice = deferred<typeof products>();
    app.getActiveSubscriptions.mockReturnValueOnce(prior.promise).mockImplementation(offline);
    app.fetchProducts.mockReturnValueOnce(oldPrice.promise).mockReturnValueOnce(newPrice.promise);
    const old = app.plus.refreshPlus();
    const outdated = app.plus.loadOffers();
    const latest = app.plus.loadOffers();
    const arrivals = [() => prior.resolve([]), () => oldPrice.resolve(products),
      () => newPrice.resolve([{ ...products[0], displayPrice: '£30' }]), () => { void app.buyEvent(); }];
    while (arrivals.length) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      arrivals.splice((seed >>> 8) % arrivals.length, 1)[0]();
      await jest.advanceTimersByTimeAsync(0);
    }
    await Promise.all([old, outdated, latest]);
    expect(app.peek()).toMatchObject({ has: true, offers: [{ price: '£30' }] });
  }
});
