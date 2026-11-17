// Dimroom Plus on the phone: Apple's own purchase sheet (StoreKit 2), checked on the phone. No account, nothing sent to us.
// In Expo Go the purchase module is missing, so everything stays unlocked there; only there (see noStore below).
import type * as IAP from 'expo-iap';
import { AppState, Linking } from 'react-native';
import { useSyncExternalStore } from 'react';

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
const noStore: Partial<PlusState> = __DEV__ ? { status: 'open' } : { status: 'free', error: STORE_MISSING };
let state: PlusState = { status: 'checking', offers: [], busy: false, error: null, checkError: null, ...(iap ? {} : noStore) };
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
  return { ...s, has: s.status === 'plus' || s.status === 'open' };
}

/** Asks Apple which subscriptions are active. Returns whether the check itself worked. */
let asked = 0;
export async function refreshPlus(): Promise<boolean> {
  if (!iap) return false;
  // Checks can overlap (coming back to the app, the hourly check, a purchase finishing). Only the newest answer counts,
  // so an older "not subscribed" that arrives late never locks a purchase that just went through.
  const mine = ++asked;
  try {
    const subs = await iap.getActiveSubscriptions(SKUS);
    if (mine !== asked) return true;
    set({ status: subs.some(s => s.isActive && SKUS.includes(s.productId)) ? 'plus' : 'free', checkError: null });
    return true;
  } catch {
    // A newer check is in flight, so an older failure must not change anything either (rule 41b). A failed check is
    // said as such, never shown as a plain paywall; it is tried again on return to the app, hourly, and on Try again.
    if (mine === asked) set({ status: state.status === 'checking' ? 'free' : state.status, checkError: state.status === 'plus' ? null : CHECK_FAILED });
    return false;
  }
}

let started = false;
let listening = false;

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
        asked++; // a purchase just landed: any check asked before it is out of date (rule 41b)
        try { await kit.finishTransaction({ purchase: p, isConsumable: false }); } catch {}
        await refreshPlus();
        set({ busy: false, error: null });
      });
      kit.purchaseErrorListener(e => set({ busy: false, error: e.code === kit.ErrorCode.UserCancelled ? null : e.message }));
    } catch {
      // Half registered (the first listener took, the second failed): take the first back, or each retry adds another.
      try { bought?.remove(); } catch {}
      started = false;
      set(state.status === 'checking' ? noStore : __DEV__ ? {} : { error: STORE_MISSING });
      return;
    }
    listening = true;
    // A subscription can end, renew or be refunded while the app sits open: check again whenever it comes back, and hourly.
    // If the App Store could not be reached at launch, connect again then, so a subscriber is not left locked out.
    const again = () => (started ? refreshPlus() : startPlus());
    AppState.addEventListener('change', s => { if (s === 'active') void again(); });
    setInterval(() => void again(), 3_600_000);
  }
  try {
    await kit.initConnection();
  } catch {
    started = false; // so Try again can connect later
    set({ status: state.status === 'checking' ? 'free' : state.status, error: "Couldn't reach the App Store. Check your connection and try again." });
    return;
  }
  await refreshPlus();
  await loadOffers();
}

export async function loadOffers() {
  if (!iap) return;
  if (!started) return startPlus();
  try {
    const found = ((await iap.fetchProducts({ skus: SKUS, type: 'subs' })) ?? []) as { id: string; displayPrice: string }[];
    const offers = SKUS.flatMap(id => found.filter(p => p.id === id).map(p => ({ id, price: p.displayPrice })));
    // No plans back is a failure too, with Try again, not "Getting prices…" for ever.
    set(offers.length ? { offers, error: null } : { error: "Couldn't get prices from the App Store. Check your connection and try again." });
  } catch {
    set({ error: "Couldn't reach the App Store. Check your connection and try again." });
  }
}

/** Try again on the Plus screen: checks the subscription again as well as the prices. */
export async function checkAgain() {
  if (!iap) return;
  if (!started) return startPlus();
  await refreshPlus();
  await loadOffers();
}

export async function buyPlus(sku: string) {
  // Rule 43l: checked at the moment of the tap. Never a purchase sheet over another app, for someone who already has
  // Plus, or for a plan the App Store no longer offers.
  if (!iap || state.busy || AppState.currentState !== 'active' || state.status === 'plus' || !state.offers.some(o => o.id === sku)) return;
  set({ busy: true, error: null });
  try {
    await iap.requestPurchase({ request: { apple: { sku } }, type: 'subs' });
  } catch {
    // Failures and cancels also arrive through purchaseErrorListener; this only clears the spinner.
    set({ busy: false });
  }
}

/** Restore purchases: asks Apple to sync, then checks again. A failed sync or check is reported as failed, never as
 *  "nothing to restore" (APP-CHECKLIST rule 9); a working check that finds Plus wins either way. */
export async function restorePlus(): Promise<'plus' | 'none' | 'failed'> {
  if (!iap) return __DEV__ ? 'plus' : 'failed';
  set({ busy: true, error: null });
  let synced = true;
  try { await iap.restorePurchases(); } catch { synced = false; }
  const checked = await refreshPlus();
  set({ busy: false });
  // "Nothing to restore" only when Apple both synced and answered with no subscription.
  if (!checked) return 'failed';
  if (state.status === 'plus') return 'plus';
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
