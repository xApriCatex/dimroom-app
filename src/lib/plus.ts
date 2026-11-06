// Dimroom Plus in the browser preview: there is no store, so everything is unlocked. The phone uses plus.native.ts.
import type { PlusState } from './plus-common';

export { SKUS, type PlusState } from './plus-common';

// To check the locked screens in the preview, set localStorage 'dimroom.free' to '1' (sample prices are shown).
let free = false;
try { free = localStorage.getItem('dimroom.free') === '1'; } catch {}

const state: PlusState = free
  ? { status: 'free', offers: [{ id: 'app.dimroom.plus.yearly', price: '£24.99' }, { id: 'app.dimroom.plus.monthly', price: '£2.99' }], busy: false, error: null }
  : { status: 'open', offers: [], busy: false, error: null };

export function usePlus() {
  return { ...state, has: !free };
}

export async function refreshPlus() {}
export async function startPlus() {}
export async function loadOffers() {}
export async function buyPlus(_sku: string) {}
export async function restorePlus(): Promise<'plus' | 'none' | 'failed'> { return 'plus'; }
export async function manageSubscription() {}
