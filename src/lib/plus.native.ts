// Dimroom Plus on the phone: Apple's own purchase sheet (StoreKit 2), checked on the phone. No account, nothing sent to us.
// In Expo Go the purchase module is missing, so everything stays unlocked there; only there (see noStore below).
import type * as IAP from 'expo-iap';
import { AppState, Linking } from 'react-native';
import { useSyncExternalStore } from 'react';

import * as db from './db';
import { purchaseWords } from './error-words';
import { CHECK_FAILED, type PlusState, SKUS } from './plus-common';

export { SKUS, type PlusState } from './plus-common';

let iap: typeof IAP | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  iap = require('expo-iap');
} catch {}

// Without the store module only a development build unlocks everything. A release build that cannot load it stays free
// and says so: it never quietly gives Plus away, and never tells the user it is on (B1 / rule 42a).
const STORE_MISSING = "The App Store can't be reached from this copy of Dimroom. Update or reinstall it from the App Store to get Plus.";
const NO_STORE = "Couldn't reach the App Store. Check your connection and try again.";
/** Rule 43ht: said for every failure that isn't the connection, never Apple's raw text. */
const BUY_FAILED = "The purchase didn't go through. Try again in a moment. If you have already paid, tap Restore purchases.";
const noStore: Partial<PlusState> = __DEV__ ? { status: 'open' } : { status: 'free', error: STORE_MISSING };
let state: PlusState = { status: 'checking', offers: [], loadingOffers: !!iap, busy: false, error: null, checkError: null, ...(iap ? {} : noStore) };
const listeners = new Set<() => void>();

function set(next: Partial<PlusState>) {
  state = { ...state, ...next };
  listeners.forEach(l => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePlus() {
  const s = useSyncExternalStore(subscribe, () => state, () => state);
  return { ...s, has: s.status === 'open' || (s.status === 'plus' && inPeriod()) };
}

/** Whether Plus is on at this moment, for code that must check again after a wait (QA H9: a PDF finishing printing).
 *  Codex read of 1.0.1, finding 4: once the paid period Apple last gave has ended, Plus is off at once, not at the next
 *  check (up to an hour later), and a check is asked for, so a renewal turns it straight back on. */
export function plusNow() {
  if (state.status === 'open') return true;
  if (state.status !== 'plus') return false;
  if (inPeriod()) return true;
  void refreshPlus();
  return false;
}

// QA H6: the last answer Apple gave is kept on the phone (the app's own bookkeeping, never in a backup), with the end of
// the paid period. If the App Store can't be reached at launch, a subscriber whose paid period hasn't ended keeps Plus;
// once it has ended, or the clock has been set back before the answer, they don't.
const KEPT = 'plusUntil';
type Record = { at: number; checkedAt?: number; until: number | null };
type Copy = { read: () => string | null; write: (text: string) => void; saved: boolean; unreadable?: boolean };
const copies: Copy[] = [
  { read: () => db.readMeta(KEPT), write: text => db.writeMeta(KEPT, text), saved: false },
  { read: () => db.readPlusCopy(), write: text => db.writePlusCopy(text), saved: false },
];
let record: Record | null = null;
let until: number | null = null; // the end of the paid period behind the Plus on screen, in memory even if not written down
const inPeriod = (now = Date.now()) => until === null || now < until;
// Codex re-read of 1.0.1: the moment the paid period ends, every screen showing Plus redraws as free and a check is asked
// for, so nothing waits for the next tap or the hourly check. A long period is waited out in steps (timers top out at 24 days).
let ending: ReturnType<typeof setTimeout> | undefined;
function watchEnd() {
  clearTimeout(ending);
  if (until === null) return;
  const ms = until - Date.now();
  ending = setTimeout(() => { if (inPeriod()) return watchEnd(); set({}); void refreshPlus(); }, Math.max(0, Math.min(ms + 1000, 2_000_000_000)));
}
function readCopy(copy: Copy): Record | null | undefined {
  try {
    const v = JSON.parse(copy.read() ?? 'null') as Record | null;
    if (v === null) return null;
    if (Number.isFinite(v.at) && Number.isFinite(v.checkedAt ?? v.at) &&
      (v.until === null || (Number.isFinite(v.until) && v.until > (v.checkedAt ?? v.at)))) return v;
  } catch { /* unreadable: only a fresh store answer can replace this copy */ }
}
function readKept() {
  if (answered) return;
  const values = copies.map(readCopy);
  values.forEach(v => {
    if (v && (!record || v.at > record.at || (v.at === record.at && v.until === null))) record = v;
  });
  copies.forEach((c, i) => {
    c.unreadable = values[i] === undefined;
    c.saved = !!record && values[i]?.at === record.at && values[i]?.until === record.until;
  });
}
function persist() {
  if (!record) return false;
  const text = JSON.stringify(record);
  for (const copy of copies) {
    if (copy.saved || (copy.unreadable && !answered)) continue;
    try { copy.write(text); copy.saved = true; } catch { /* this copy is still owed */ }
  }
  return copies.some(c => c.saved);
}
function keep(subs: { expirationDateIOS?: number | null }[] | null) {
  const now = Date.now();
  const ends = subs?.map(s => s.expirationDateIOS).filter((n): n is number => typeof n === 'number' && n > now);
  until = ends ? (ends.length ? Math.max(...ends) : now + 86_400_000) : null;
  // Keep answers ordered even when two land in the same millisecond or the clock was set back.
  record = { at: Math.max(now, (record?.at ?? now - 1) + 1), checkedAt: now, until };
  for (const copy of copies) copy.saved = false;
  watchEnd();
  return persist();
}

function fallback(): PlusState['status'] {
  if (answered) return state.status === 'plus' && !inPeriod() ? 'free' : state.status;
  readKept();
  if (record && record.until !== null && (record.checkedAt ?? record.at) <= Date.now() && Date.now() < record.until) {
    until = record.until;
    watchEnd();
    return 'plus';
  }
  return 'free';
}

/** Asks Apple which subscriptions are active. Returns this check's own answer, or 'failed' if Apple couldn't be asked
 *  (QA H7: a caller acts on its own answer, never on whatever another check left behind). */
let asked = 0;
let answered = 0;
// Codex read of 1.0.1, finding 5: an App Store call that never answers is given up on after a while and said as a
// failure (with Try again), so prices never load for ever and Restore never waits for good.
const ASK_MS = 30_000;
const RESTORE_MS = 90_000; // Restore may show Apple's sign-in sheet first
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { t = setTimeout(() => no(new Error('The App Store did not answer')), ms); });
  return Promise.race([p, late]).finally(() => clearTimeout(t));
}
type Answer = 'plus' | 'free' | 'failed';
let latest: Promise<Answer> = Promise.resolve('failed');
// 43hu: protect only the period Apple reported, never a previous renewal of the same plan.
let reported: IAP.PurchaseIOS | null = null;
const revoked = new Set<string>();
let syncedNotice: IAP.PurchaseIOS | null = null;
async function takenBack(p: IAP.PurchaseIOS) {
  try {
    const history = await within(iap!.getAvailablePurchases({ onlyIncludeActiveItemsIOS: false }), ASK_MS);
    const match = history.find(t => t.productId === p.productId && t.id === p.id) as IAP.PurchaseIOS | undefined;
    return match ? !!match.revocationDateIOS : 'missing';
  } catch { return false; }
}

export function refreshPlus(): Promise<Answer> {
  const p = check();
  latest = p;
  return p;
}
/** The answer of the newest check, waiting out any that start meanwhile, so what Restore says always matches what the
 *  screen shows (re-read #4). */
async function settled(): Promise<Answer> {
  let p: Promise<Answer>;
  let a: Answer;
  do { p = latest; a = await p; } while (p !== latest);
  return a;
}
async function check(): Promise<Answer> {
  if (!iap) return 'failed';
  const mine = ++asked;
  try {
    const notice = reported;
    const history = notice && takenBack(notice);
    const active = await within(iap.getActiveSubscriptions(SKUS), ASK_MS).catch(() => null);
    const result = await history;
    // A different account is established only for a transaction covered by this sync and absent from both lists.
    const gone = result === true || (result === 'missing' && notice === syncedNotice && active &&
      !active.some(s => s.isActive && s.transactionId === notice?.id));
    if (notice && gone && notice === reported && mine >= answered) {
      if (result === true) revoked.add(notice.id);
      reported = null;
    }
    const subs: { expirationDateIOS?: number | null }[] = (active ?? []).filter(s =>
      s.isActive && SKUS.includes(s.productId) && !revoked.has(s.transactionId));
    if (notice && notice === reported && !gone && (notice.expirationDateIOS ?? 0) > Date.now()) {
      subs.push(notice);
    } else if (!active && !gone) throw new Error('No subscription answer');
    const answer = subs.length ? 'plus' : 'free';
    // Codex 1.0.2 read, finding 1: an older "not subscribed" never counts once a newer check has started (as in 1.0.1),
    // so a newer check that fails offline falls back to the kept paid period instead of a "not subscribed" just written.
    if (mine < answered || (!subs.length && !gone && mine !== asked)) return answer;
    readKept();
    answered = mine;
    // Finding 2 (APP-CHECKLIST 43gm): a kept copy that could not be read may hold the paid period. "Not subscribed" is
    // shown, but not written while one is unread: it would outrank that copy at the next offline launch. A paid period
    // kept that way lasts no longer than its own end date.
    if (!subs.length && copies.some(c => c.unreadable)) {
      until = null;
      watchEnd();
      set({ status: answer, checkError: null });
      return answer;
    }
    if (subs.length && state.waiting) set({ waiting: false });
    keep(subs.length ? subs : null);
    set({ status: answer, checkError: null });
    return answer;
  } catch {
    // A newer check is in flight, so an older failure must not change anything either (rule 41b). A failed check is
    // said as such, never shown as a plain paywall; it is tried again on return to the app, hourly, and on Try again.
    if (mine === asked && mine > answered) {
      const status = fallback();
      set({ status, checkError: status === 'plus' ? null : CHECK_FAILED });
    }
    persist();
    return 'failed';
  }
}

let started = false;
let connected = false;
let listening = false;
let restoring = false; // its own flag: a purchase finishing meanwhile must not let a second Restore start (re-read)

// 43hm: unlabelled listener errors cannot identify a request after two sheets overlap.
let buyRun = 0;
let openBuys = 0;
let crossed = false;
let gaveUp = false;
let timer: ReturnType<typeof setTimeout> | undefined;
function armBuyTimer() {
  clearTimeout(timer);
  const run = buyRun;
  timer = setTimeout(() => {
    if (run !== buyRun || restoring || !state.busy) return;
    gaveUp = true;
    buyRun++;
    buyFailed = true;
    set({ busy: false, error: "The App Store hasn't answered yet." });
    void refreshPlus();
  }, 60_000);
}
function pending(code: unknown) {
  return code != null && (code === iap?.ErrorCode.DeferredPayment || code === iap?.ErrorCode.Pending);
}
function waiting() {
  if (state.status === 'plus' && inPeriod()) return;
  clearTimeout(timer);
  buyRun++;
  buyFailed = false;
  set({ waiting: true, busy: restoring, error: null });
}

export async function startPlus() {
  if (!iap || started) return;
  started = true;
  const kit = iap;
  if (!listening) {
    // The purchase module loads its native half only when first used, so a copy of the app built without it fails here,
    // not at the require above. Treat that like a missing module: never stuck on "checking" (B1, Codex read 1).
    let bought: { remove(): void } | undefined;
    try {
      bought = kit.purchaseUpdatedListener(async p => {
        if (!SKUS.includes(p.productId)) return;
        const ios = p as IAP.PurchaseIOS;
        if (p.purchaseState === 'pending') return waiting();
        const expires = ios.expirationDateIOS;
        if (ios.revocationDateIOS) {
          revoked.add(p.id);
          if (reported?.id === p.id) {
            reported = null;
            answered = ++asked;
            keep(null);
            set({ status: 'free' });
          }
        } else if (!revoked.has(p.id) && (expires == null || expires > Date.now())) {
          readKept();
          answered = ++asked;
          const saved = keep([ios]);
          reported = { ...ios, expirationDateIOS: until };
          clearTimeout(timer);
          buyRun++;
          buyFailed = false;
          set({ status: 'plus', checkError: null, waiting: false, busy: restoring, error: null });
          const checking = refreshPlus();
          if (saved) {
            try { await within(kit.finishTransaction({ purchase: p, isConsumable: false }), ASK_MS); } catch {}
          }
          await checking;
          return;
        }
        await refreshPlus();
      });
      kit.purchaseErrorListener(e => {
        if (pending(e.code)) return waiting();
        if (restoring || crossed || state.waiting || (!state.busy && buyRun > 0)) return;
        clearTimeout(timer);
        buyRun++;
        buyFailed = e.code !== kit.ErrorCode.UserCancelled;
        set({ busy: restoring, error: buyFailed ? purchaseWords(e, NO_STORE, BUY_FAILED) : null });
      });
    } catch {
      // Half registered (the first listener took, the second failed): take the first back, or each retry adds another.
      try { bought?.remove(); } catch {}
      started = false;
      set({ ...(state.status === 'checking' ? noStore : __DEV__ ? {} : { error: STORE_MISSING }), loadingOffers: false });
      return;
    }
    listening = true;
    // A subscription can end, renew or be refunded while the app sits open: check again whenever it comes back, and hourly.
    // If the App Store could not be reached at launch, connect again then, so a subscriber is not left locked out.
    // Prices are fetched again too, so a changed or withdrawn plan is never left on the paywall (QA H8).
    const again = async () => {
      if (!started) return startPlus();
      readKept();
      persist();
      await Promise.all([refreshPlus(), loadOffers()]);
    };
    AppState.addEventListener('change', s => {
      clearTimeout(timer);
      if (s === 'active') {
        if (state.busy && !restoring) armBuyTimer();
        void again();
      }
    });
    setInterval(() => void again(), 3_600_000);
  }
  try {
    await within(kit.initConnection(), ASK_MS);
  } catch {
    started = false; // so Try again can connect later
    set({ status: fallback(), loadingOffers: false, error: NO_STORE });
    return;
  }
  connected = true;
  await Promise.all([refreshPlus(), loadOffers()]);
}

let priced = 0;
let buyFailed = false; // the message on screen is about a purchase, so a price list arriving leaves it there
export async function loadOffers() {
  if (!iap) return;
  if (!started) return startPlus();
  if (!connected) return; // the initial price fetch will run as soon as the connection is ready
  const mine = ++priced; // only the newest price list counts, like the subscription check
  set({ offers: [], loadingOffers: true, error: buyFailed ? state.error : null });
  try {
    const found = ((await within(iap.fetchProducts({ skus: SKUS, type: 'subs' }), ASK_MS)) ?? []) as { id: string; displayPrice: string }[];
    if (mine !== priced) return;
    const offers = SKUS.flatMap(id => found.filter(p => p.id === id).slice(0, 1).map(p => ({ id, price: p.displayPrice })));
    // The App Store's answer replaces the old list (QA H8): a withdrawn plan is no longer offered. No plans back is said
    // as a failure, with Try again, not "Getting prices…" for ever.
    set({ offers, loadingOffers: false, error: offers.length ? (buyFailed ? state.error : null) : "Couldn't get prices from the App Store. Check your connection and try again." });
    if (!offers.length) buyFailed = false;
  } catch {
    if (mine === priced) set({ loadingOffers: false, error: NO_STORE });
  }
}

/** Try again on the Plus screen: checks the subscription again as well as the prices. */
export async function checkAgain() {
  if (!iap) return;
  if (!started) return startPlus();
  persist();
  await Promise.all([refreshPlus(), loadOffers()]);
}

export async function buyPlus(sku: string) {
  // Rule 43l: checked at the moment of the tap. Never a purchase sheet over another app, for someone who already has
  // Plus, or for a plan the App Store no longer offers.
  if (!iap || state.busy || state.waiting || state.loadingOffers || AppState.currentState !== 'active' || plusNow()) return;
  if (!state.offers.length) { await loadOffers(); return; }
  if (!state.offers.some(o => o.id === sku)) return;
  buyFailed = false;
  const run = ++buyRun;
  crossed = gaveUp || openBuys > 0;
  openBuys++;
  armBuyTimer();
  set({ busy: true, error: null });
  try {
    await iap.requestPurchase({ request: { apple: { sku } }, type: 'subs' });
  } catch (e) {
    // Failures and cancels may also arrive through purchaseErrorListener. A sheet that never opened must still say so
    // (QA M3); a cancel stays quiet.
    const code = (e as { code?: unknown } | null)?.code;
    if (pending(code)) return waiting();
    if (run !== buyRun || restoring) return;
    clearTimeout(timer);
    const cancelled = (e as { code?: unknown } | null)?.code === iap.ErrorCode.UserCancelled;
    buyFailed = !cancelled;
    set({ busy: restoring, error: cancelled ? null : "The App Store couldn't start the purchase. Nothing was charged. Try again." });
  } finally { openBuys--; }
}

/** Restore purchases: asks Apple to sync, then checks again. A failed sync or check is reported as failed, never as
 *  "nothing to restore" (APP-CHECKLIST rule 9); a working check that finds Plus wins either way. */
export async function restorePlus(): Promise<'plus' | 'none' | 'failed' | 'busy'> {
  if (!iap) return __DEV__ ? 'plus' : 'failed';
  if (state.busy || restoring) return 'busy'; // finding 5: a second tap while one is out starts nothing
  restoring = true;
  buyRun++;
  set({ busy: true, error: null });
  const before = answered;
  let synced = true;
  let answer: Answer = 'failed';
  const beforeSync = reported;
  try {
    try { await within(iap.restorePurchases(), RESTORE_MS); } catch { synced = false; }
    syncedNotice = synced ? beforeSync : null;
    await refreshPlus();
    answer = await settled();
    if (answered > before) answer = plusNow() ? 'plus' : 'free';
  } finally {
    restoring = false;
    syncedNotice = null;
    set({ busy: false, ...(synced && answer !== 'failed' ? { waiting: false } : {}) });
  }
  // "Nothing to restore" only when Apple both synced and answered, in the newest check, with no subscription.
  if (answer === 'failed') return 'failed';
  if (answer === 'plus') return 'plus';
  return synced ? 'none' : 'failed';
}

/** Apple's own manage sheet inside the app (it also lists TestFlight subscriptions); the web page is the fallback. */
export async function manageSubscription() {
  try {
    if (!iap) throw new Error('no store');
    await iap.showManageSubscriptionsIOS();
  } catch {
    Linking.openURL('https://apps.apple.com/account/subscriptions').catch(() => {});
  }
  await refreshPlus();
}
