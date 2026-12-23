// Apple's own "enjoying Dimroom?" rating prompt, asked only when the person has just written a headache down as over
// ("My headache has stopped", or a past one added with its end) and is back on Today with none running: at the first
// one, and again at ten. Never mid-attack, never on opening the app, never in Dimroom's own words. iOS itself shows it
// at most 3 times a year and may show nothing.
// Why not hours later (43fx; until 1.0.3 it waited for the third headache to be 6 hours past): a headache diary is mostly
// opened again because the next headache has begun. The one moment the app knows there is none is when it is told so.
import * as StoreReview from 'expo-store-review';
import { AppState } from 'react-native';

import type { Data, Entry } from './model';

export const ASK_AT = [1, 10];

const isOver = (e: Entry | undefined) => e?.kind === 'attack' && typeof e.endAt === 'number';

/** The headache written down as over in this run of the app, until a rating was asked for. Kept in memory only, so
 *  opening the app never brings the prompt by itself. */
let over: string | null = null;
/** Call when the person says a headache has ended, or adds one that already has. */
export function noteOver(id: string): void { over = id; }
/** Call when the next headache has begun, or something could not be saved: the one before is no reason to ask any more. */
export function forgetOver(): void { over = null; }

/** The counts not yet asked at that are due now (empty when a headache is running, or none was just written down as over). */
export function rateDue(d: Data): number[] {
  const attacks = d.entries.filter(e => e.kind === 'attack');
  if (!attacks.every(isOver) || !attacks.some(e => e.id === over)) return [];
  const asked = Array.isArray(d.settings.rateAsked) ? d.settings.rateAsked : [];
  // Asked at a count covers every lower one: someone the older version asked at 3 is not asked again for the first.
  return ASK_AT.filter(n => attacks.length >= n && !asked.some(a => typeof a === 'number' && a >= n));
}

/** Waits for Today to settle, then checks again on fresh data (a headache logged during the wait, or leaving Today,
 *  cancels it; it comes back the next time Today is shown). Marks the due counts as asked before asking (so a failed
 *  or slow prompt is never repeated): a diary restored with 12 headaches is asked once, not twice. `save` returns false
 *  when the mark could not be stored: then nothing is asked, so the prompt can't come back on the next launch. */
export async function askIfCalm(
  get: () => Data,
  save: (asked: number[]) => boolean,
  stillHere: () => boolean = () => true,
): Promise<void> {
  if (!rateDue(get()).length) return;
  try {
    if (!(await StoreReview.isAvailableAsync())) return;
    await new Promise(r => setTimeout(r, 1500)); // let Today settle first
    const d = get();
    const due = rateDue(d);
    // Rule 43l: the person may have left the app during the wait; never prompt in the background.
    if (!due.length || !stillHere() || AppState.currentState !== 'active') return;
    const asked = Array.isArray(d.settings.rateAsked) ? d.settings.rateAsked : [];
    if (!save([...asked, ...due])) return;
    over = null;
    await StoreReview.requestReview();
  } catch {
    // A rating prompt is never worth an error message.
  }
}
