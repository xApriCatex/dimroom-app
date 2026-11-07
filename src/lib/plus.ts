// Dimroom Plus in the browser preview: there is no store, so everything is unlocked. The phone uses plus.native.ts.
import type { PlusState } from './plus-common';

export { SKUS, type PlusState } from './plus-common';

// To check the locked screens in the preview, set localStorage 'dimroom.free' to '1' (sample prices are shown).
// tools/dr-personas.js also sets 'dimroom.plusState' to stand in for the phone's other answers: 'plus' (subscribed),
// 'expired' (was subscribed, now free) and 'offline' (the App Store can't be reached). Nothing is ever bought here.
let mode = '';
try { mode = localStorage.getItem('dimroom.plusState') || (localStorage.getItem('dimroom.free') === '1' ? 'expired' : ''); } catch {}

const OFFERS = [{ id: 'app.dimroom.plus.yearly', price: '£24.99' }, { id: 'app.dimroom.plus.monthly', price: '£2.99' }];
const state: PlusState =
  mode === 'plus' ? { status: 'plus', offers: OFFERS, busy: false, error: null }
  : mode === 'expired' ? { status: 'free', offers: OFFERS, busy: false, error: null }
  : mode === 'offline' ? { status: 'free', offers: [], busy: false, error: "Couldn't reach the App Store. Check your connection and try again." }
  : { status: 'open', offers: [], busy: false, error: null };

export function usePlus() {
  return { ...state, has: state.status === 'plus' || state.status === 'open' };
}

export async function refreshPlus() {}
export async function startPlus() {}
export async function loadOffers() {}
export async function buyPlus(_sku: string) {}
export async function restorePlus(): Promise<'plus' | 'none' | 'failed'> {
  return state.status === 'open' || state.status === 'plus' ? 'plus' : mode === 'offline' ? 'failed' : 'none';
}
export async function manageSubscription() {}
