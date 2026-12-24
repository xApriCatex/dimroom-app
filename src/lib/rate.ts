// Apple's own "enjoying Dimroom?" rating prompt, asked only when the person has just written a headache down as over
// ("My headache has stopped", or a past one whose times they have settled) and is back on Today with none running: at
// the first one, and again at ten. Never mid-attack, never on opening the app, never in Dimroom's own words. iOS itself
// shows it at most 3 times a year and may show nothing.
// Why not hours later (43fx; until 1.0.3 it waited for the third headache to be 6 hours past): a headache diary is mostly
// opened again because the next headache has begun. The one moment the app knows there is none is when it is told so.
import * as StoreReview from 'expo-store-review';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { type Data, type Entry, timeIsGuess } from './model';

export const ASK_AT = [1, 10];
/** Shorter than this is someone trying the buttons, not a headache: nothing is asked, and it counts towards neither ask. */
export const REAL_MS = 5 * 60_000;
/** How long the moment lasts. After this Today is being opened for something else. */
const MOMENT_MS = 10 * 60_000;

const isOver = (e: Entry | undefined) => e?.kind === 'attack' && typeof e.endAt === 'number';
/** A headache that counts: over, long enough to be one, and with times the person has settled. */
const isReal = (e: Entry) => isOver(e) && !timeIsGuess(e) && e.endAt! - e.startAt >= REAL_MS;

/** The headache written down as over in this run of the app, until a rating was asked for. Kept in memory only, so
 *  opening the app never brings the prompt by itself. A screen reads it with useOver(), so it is drawn again on a change. */
let over: string | null = null;
let overAt = 0; // steady clock (43cm), so moving the phone's clock changes nothing
const listeners = new Set<() => void>();
function setOver(id: string | null) {
  overAt = performance.now();
  if (over === id) return;
  over = id;
  listeners.forEach(l => l());
}
/** Call when the person says a headache has ended and that is saved on the phone. */
export function noteOver(id: string): void { setOver(id); }
/** Call when the next headache has begun, or something needs attention: the one before is no reason to ask any more. */
export function forgetOver(): void { setOver(null); }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useOver = () => useSyncExternalStore(subscribe, () => over, () => over);

// Leaving or locking the phone ends the moment: a prompt still waiting is dropped, not kept for an unrelated moment
// hours later. The next headache written down as over earns it again.
AppState.addEventListener?.('change', s => { if (s !== 'active') forgetOver(); });

/** The counts not yet asked at that are due now (empty when a headache is running, or none was just written down as over). */
export function rateDue(d: Data, id: string | null = over): number[] {
  const attacks = d.entries.filter(e => e.kind === 'attack');
  const real = attacks.filter(isReal);
  if (!attacks.every(isOver) || !real.some(e => e.id === id)) return [];
  const asked = Array.isArray(d.settings.rateAsked) ? d.settings.rateAsked : [];
  // Asked at a count covers every lower one: someone the older version asked at 3 is not asked again for the first.
  return ASK_AT.filter(n => real.length >= n && !asked.some(a => typeof a === 'number' && a >= n));
}

/** Waits for Today to settle, then checks again on fresh data (a headache logged during the wait, or leaving Today,
 *  cancels it). Marks the due counts as asked before asking (so a failed or slow prompt is never repeated): a diary
 *  restored with 12 headaches is asked once, not twice. `save` returns false when the mark could not be stored: then
 *  nothing is asked and nothing is remembered as asked, so the next headache's end asks instead. */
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
    const late = performance.now() - overAt > MOMENT_MS;
    const asked = Array.isArray(d.settings.rateAsked) ? d.settings.rateAsked : [];
    forgetOver(); // one ask, or one failed try, per headache
    if (late || !save([...asked, ...due])) return;
    await StoreReview.requestReview();
  } catch {
    // A rating prompt is never worth an error message.
  }
}
