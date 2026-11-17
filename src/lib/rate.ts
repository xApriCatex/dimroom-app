// Apple's own "enjoying Dimroom?" rating prompt, asked only at a calm moment: Today open, no headache running, the
// last one over for at least 6 hours, once the diary holds 3 and then 10 headaches. Never mid-attack, never on first
// launch, never in Dimroom's own words. iOS itself shows it at most 3 times a year and may show nothing.
import * as StoreReview from 'expo-store-review';
import { AppState } from 'react-native';

import type { Data } from './model';

export const ASK_AT = [3, 10];
const CALM_MS = 6 * 60 * 60 * 1000;

/** The counts not yet asked at that are due now (empty when it is not a calm moment). */
export function rateDue(d: Data, now: number): number[] {
  const attacks = d.entries.filter(e => e.kind === 'attack');
  if (attacks.some(e => e.endAt === null || e.endAt === undefined)) return [];
  const lastEnd = Math.max(0, ...attacks.map(e => e.endAt as number));
  if (now - lastEnd < CALM_MS) return [];
  const asked = Array.isArray(d.settings.rateAsked) ? d.settings.rateAsked : [];
  return ASK_AT.filter(n => attacks.length >= n && !asked.includes(n));
}

/** Waits for Today to settle, then checks again on fresh data (a headache logged during the wait, or leaving Today,
 *  cancels it). Marks the due counts as asked before asking (so a failed or slow prompt is never repeated): a diary
 *  restored with 12 headaches is asked once, not twice. `save` returns false when the mark could not be stored: then
 *  nothing is asked, so the prompt can't come back on the next launch. */
export async function askIfCalm(
  get: () => Data,
  save: (asked: number[]) => boolean,
  now: () => number = Date.now,
  stillHere: () => boolean = () => true,
): Promise<void> {
  if (!rateDue(get(), now()).length) return;
  try {
    if (!(await StoreReview.isAvailableAsync())) return;
    await new Promise(r => setTimeout(r, 1500)); // let Today settle first
    const d = get();
    const due = rateDue(d, now());
    // Rule 43l: the person may have left the app during the wait; never prompt in the background.
    if (!due.length || !stillHere() || AppState.currentState !== 'active') return;
    const asked = Array.isArray(d.settings.rateAsked) ? d.settings.rateAsked : [];
    if (!save([...asked, ...due])) return;
    await StoreReview.requestReview();
  } catch {
    // A rating prompt is never worth an error message.
  }
}
