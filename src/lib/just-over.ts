// The headache just written down, for the card Today shows until the phone is put away: that it is saved, how long it
// lasted, and a way to put the time right. This is also the one place that tells the rating request (rate.ts) a headache
// is over, and it does so only once that is really saved and nothing about it still needs a look.
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { dateKey, type Entry, pastAttackTimes, SHAKY_MS, timeIsGuess } from './model';
import { forgetOver, noteOver } from './rate';
import { endAttack, getData, isSaved, startAttack, together, updateDose, updateEntry } from './store';

/** stopped: ended a moment ago, so the tap may have been a mistake or late. checked: a past headache, or one whose own page
 *  has been opened since. Whether its times are still a guess is read from the headache itself (timeIsGuess), so the card
 *  is right however they were settled. */
export type JustOver = { id: string; state: 'stopped' | 'checked' };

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
/** Something on Today was taken away, and what was below it is now under the finger. */
export const moved = () => { movedAt = performance.now(); };

// Once the phone is put away the card has done its work: the headache is under Recent.
AppState.addEventListener?.('change', s => { if (s === 'background') { movedAt = -Infinity; set(null); } });

const success = (id: string) => { if (isSaved(`entry:${id}`)) noteOver(id); else forgetOver(); };

/** "My headache has stopped": it ends now. False for a tap that was ignored. */
export function stopHeadache(id: string): void | false {
  if (justMoved()) return false;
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

/** A headache from an earlier day, or earlier today, from Today or the Calendar. Its times are a guess, marked as one until
 *  the person settles them (setTimes), and no rating is asked before that. Nothing is saved, and null returned, for a day
 *  that has not come yet: the phone's date can have moved back since the day was shown. */
export function addPastHeadache(severity: number, day: string): string | null {
  const now = Date.now();
  if (day > dateKey(now)) return null;
  const { id } = startAttack(severity, ...pastAttackTimes(day, now), day);
  forgetOver();
  set({ id, state: 'checked' });
  return id;
}

/** The headache's own page is open, from the card, Recent or the Calendar: nothing is left for the card to point out. */
export function lookedAt(id: string) { if (just?.id === id && just.state === 'stopped') set({ id, state: 'checked' }); }

/** The times as the person sets them on the headache's own page; `{ day: null }` is "These times are right". Settling a
 *  guess is the moment a past headache is written down as over; opening the page or setting the times again is not.
 *  `movesDoses`: the times were a guess when the page opened, and so was the time of a medicine added on the guessed start:
 *  it goes along to the real one. */
export function setTimes(id: string, changes: Partial<Pick<Entry, 'startAt' | 'endAt' | 'day'>>, movesDoses = false) {
  const find = () => getData().entries.find(e => e.id === id);
  const old = find();
  if (!old) return;
  together(() => {
    updateEntry(id, changes);
    const startAt = find()!.startAt;
    if (movesDoses && startAt !== old.startAt) {
      getData().doses.filter(x => x.entryId === id && x.takenAt === old.startAt).forEach(x => updateDose(x.id, { takenAt: startAt }));
    }
  });
  if (timeIsGuess(old) && !timeIsGuess(find())) success(id);
}

/** The next headache has begun. */
export function clearJustOver() { if (just) set(null); }
