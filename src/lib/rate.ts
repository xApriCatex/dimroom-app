// Apple's own "enjoying Dimroom?" rating prompt, asked only at a calm moment: Today open, no headache running, the
// last one over for at least 6 hours, once the diary holds 3 and then 10 headaches. Never mid-attack, never on first
// launch, never in Dimroom's own words. iOS itself shows it at most 3 times a year and may show nothing.
import * as StoreReview from 'expo-store-review';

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

/** Marks the due counts as asked first (so a failed or slow prompt is never repeated), then asks iOS. A diary restored
 *  with 12 headaches is asked once, not twice. `save` returns false when the mark could not be stored: then nothing is
 *  asked, so the prompt can't come back on the next launch. */
export async function askIfCalm(d: Data, now: number, save: (asked: number[]) => boolean): Promise<void> {
  const due = rateDue(d, now);
  if (!due.length) return;
  const asked = Array.isArray(d.settings.rateAsked) ? d.settings.rateAsked : [];
  if (!save([...asked, ...due])) return;
  try {
    if (!(await StoreReview.isAvailableAsync())) return;
    await new Promise(r => setTimeout(r, 1500)); // let Today settle first
    await StoreReview.requestReview();
  } catch {
    // A rating prompt is never worth an error message.
  }
}
