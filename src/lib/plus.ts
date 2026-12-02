// Dimroom Plus in the browser preview: there is no store, so everything is unlocked. The phone uses plus.native.ts.
import { CHECK_FAILED, type PlusState } from './plus-common';

export { SKUS, type PlusState } from './plus-common';

// To check the locked screens in the preview, set localStorage 'dimroom.free' to '1' (sample prices are shown).
// tools/dr-personas.js also sets 'dimroom.plusState' to stand in for the phone's other answers: 'plus' (subscribed),
// 'expired' (was subscribed, now free), 'offline' (the App Store can't be reached) and 'nocheck' (prices came back but
// the subscription check failed). Nothing is ever bought here.
let mode = '';
try { mode = localStorage.getItem('dimroom.plusState') || (localStorage.getItem('dimroom.free') === '1' ? 'expired' : ''); } catch {}

const OFFERS = [{ id: 'app.dimroom.plus.yearly', price: '£24.99' }, { id: 'app.dimroom.plus.monthly', price: '£2.99' }];
const base = { busy: false, error: null, checkError: null, loadingOffers: false };
const state: PlusState =
  mode === 'plus' ? { ...base, status: 'plus', offers: OFFERS }
  : mode === 'expired' ? { ...base, status: 'free', offers: OFFERS }
  : mode === 'offline' ? { ...base, status: 'free', offers: [], error: "Couldn't reach the App Store. Check your connection and try again." }
  : mode === 'nocheck' ? { ...base, status: 'free', offers: OFFERS, checkError: CHECK_FAILED }
  : { ...base, status: 'open', offers: [] };

export function usePlus() {
  return { ...state, has: state.status === 'plus' || state.status === 'open' };
}

/** Whether Plus is on at this moment (the phone's version is checked again after a wait). */
export function plusNow() {
  return state.status === 'plus' || state.status === 'open';
}
export async function refreshPlus(): Promise<'plus' | 'free' | 'failed'> { return state.status === 'free' ? 'free' : 'plus'; }
export async function startPlus() {}
export async function loadOffers() {}
export async function checkAgain() {}
export async function buyPlus(_sku: string) {}
export async function restorePlus(): Promise<'plus' | 'none' | 'failed' | 'busy'> {
  return state.status === 'open' || state.status === 'plus' ? 'plus' : mode === 'offline' ? 'failed' : 'none';
}
export async function manageSubscription() {}
