// The headache just written down, for the card Today shows until the phone is put away: that it is saved, how long it
// lasted, and a way to put the time right. This is also the one place that tells the rating request (rate.ts) a headache
// is over, and it does so only once that is really saved and nothing about it still needs a look.
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { pastAttackTimes, SHAKY_MS } from './model';
import { forgetOver, noteOver } from './rate';
import { endAttack, isSaved, startAttack, updateEntry } from './store';

/** stopped: ended a moment ago. guessed: a past headache whose times are Dimroom's guess and have not been looked at yet.
 *  checked: its own page has been opened since, so there is nothing left to point out. */
export type JustOver = { id: string; state: 'stopped' | 'guessed' | 'checked' };

let just: JustOver | null = null;
const listeners = new Set<() => void>();
function set(next: JustOver | null) {
  just = next;
  listeners.forEach(l => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useJustOver = () => useSyncExternalStore(subscribe, () => just, () => just);

// The buttons on Today change places when a headache stops, or is taken back. The second half of a shaky double tap would
// press whatever is now under the finger, so for a moment nothing here answers.
let movedAt = -Infinity; // steady clock (43cm)
export const justMoved = () => performance.now() - movedAt < SHAKY_MS;

// Once the phone is put away the card has done its work: the headache is under Recent.
AppState.addEventListener?.('change', s => { if (s === 'background') { movedAt = -Infinity; set(null); } });

const success = (id: string) => { if (isSaved(`entry:${id}`)) noteOver(id); else forgetOver(); };

/** "My headache has stopped": it ends now. */
export function stopHeadache(id: string) {
  if (justMoved()) return;
  movedAt = performance.now();
  endAttack(id);
  success(id);
  set({ id, state: 'stopped' });
}

/** "It hasn't stopped yet": a stop tapped by mistake is taken back. */
export function notStopped(id: string) {
  if (justMoved()) return;
  movedAt = performance.now();
  forgetOver();
  set(null);
  updateEntry(id, { endAt: null });
}

/** A headache from an earlier day, or earlier today, with a guessed time. No rating is asked while the time still needs a look. */
export function addPastHeadache(severity: number, day: string): string {
  const { id } = startAttack(severity, ...pastAttackTimes(day, Date.now()));
  forgetOver();
  set({ id, state: 'guessed' });
  return id;
}

/** The person is opening this headache's own page, so its times are looked at from here on. */
export function lookedAt(id: string) {
  if (just?.id === id) set({ id, state: 'checked' });
  success(id);
}

/** The next headache has begun. */
export function clearJustOver() { if (just) set(null); }
