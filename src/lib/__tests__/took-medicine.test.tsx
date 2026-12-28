// One tap for a medicine taken during a headache (audit of 28 Dec 2026).
/* eslint-disable @typescript-eslint/no-require-imports -- a fake's own parts are loaded inside it */
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import Today from '../../app/(tabs)/index';
import { offered } from '../../components/took-medicine';
import { type Dose, type Entry, type Medicine } from '../model';
import * as store from '../store';

jest.mock('../db', () => ({
  loadAll: () => ({ entries: [], medicines: [], doses: [], tags: [], settings: {} }),
  put: () => {}, del: () => {}, putSetting: () => {}, replaceAll: () => true, repairs: () => 0, batch: () => {},
}));
jest.mock('expo-router', () => ({ Redirect: () => null, useFocusEffect: () => {}, router: { push: () => {} } }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => {}, selectionAsync: () => {}, notificationAsync: () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ has: false }), plusNow: () => false }));

const NOW = new Date(2026, 11, 28, 14, 5).getTime(), HOUR = 3_600_000;
const med = (id: string, o: Partial<Medicine> = {}): Medicine => ({ id, name: id, limitDays: null, hidden: false, sort: 0, ...o });
const live: Entry = { id: 'a', kind: 'attack', startAt: NOW - HOUR, endAt: null, severity: 2, day: null, notes: '', tags: [], createdAt: 0, updatedAt: 0 };
const dose = (medicineId: string, takenAt: number, entryId: string | null = 'old'): Dose => ({ id: `${medicineId}${takenAt}`, entryId, medicineId, takenAt, relief: null });
const open = async (medicines: Medicine[], entries = [live]) => {
  expect(store.replaceAllData({ entries, medicines, doses: [], tags: [], settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 } })).toBe(true);
  await render(<Today />);
};
const later = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
beforeEach(() => { jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'], now: NOW }); });
afterEach(() => { jest.useRealTimers(); });

test('one tap writes the medicine down with the running headache at this minute, and Undo takes it back', async () => {
  await open([med('Ibuprofen'), med('Old one', { hidden: true })]);
  await later(600);
  expect(screen.queryByRole('button', { name: /Old one/ })).toBeNull();
  const press = () => fireEvent.press(screen.getByRole('button', { name: 'Ibuprofen, taken now' }));
  await press();
  await press(); // a shaky double tap is one tablet
  const doses = store.getData().doses;
  expect(doses).toHaveLength(1);
  expect(doses[0]).toMatchObject({ entryId: 'a', medicineId: 'Ibuprofen', relief: null });
  expect(Math.abs(doses[0].takenAt - NOW)).toBeLessThan(60_000);
  expect(screen.getByText(/^Ibuprofen at /)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Undo Ibuprofen' }));
  expect(store.getData().doses).toHaveLength(0);
  await later(600);
  await press();
  await later(600);
  await press(); // a second tablet later is a second one
  expect(store.getData().doses).toHaveLength(2);
});

test('an Undo the phone could not save says so and stays; the second half of a double Undo presses nothing', async () => {
  await open([med('Ibuprofen')]);
  await later(10_000); // the test's clock starts again at nought: past the last test's Undo
  await fireEvent.press(screen.getByRole('button', { name: 'Ibuprofen, taken now' }));
  const remove = jest.spyOn(store, 'removeDose').mockReturnValueOnce(false);
  await fireEvent.press(screen.getByRole('button', { name: 'Undo Ibuprofen' }));
  expect(screen.getByText(/could not be undone/)).toBeTruthy();
  expect(store.getData().doses).toHaveLength(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Undo Ibuprofen' }));
  expect(remove).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/could not be undone/)).toBeNull();
  expect(store.getData().doses).toHaveLength(0);
  await fireEvent.press(screen.getByRole('button', { name: 'My headache has stopped' }));
  expect(store.getData().entries[0].endAt).toBeNull();
  await later(600);
  await fireEvent.press(screen.getByRole('button', { name: 'My headache has stopped' }));
  expect(store.getData().entries[0].endAt).not.toBeNull();
});

test('a tap that lands as the card appears is not a medicine', async () => {
  await open([med('Ibuprofen')]);
  await fireEvent.press(screen.getByRole('button', { name: 'Ibuprofen, taken now' }));
  expect(store.getData().doses).toHaveLength(0);
});

test.each([['without a running headache', [med('Ibuprofen')], NOW - 1000], ['before any medicine is on the list', [], null]] as const)('nothing is offered %s', async (_, medicines, endAt) => {
  await open([...medicines], [{ ...live, endAt }]);
  expect(screen.queryByText(/Taken something/)).toBeNull();
});

test('the four taken most recently are offered, and a tap never moves them', () => {
  const list = ['a', 'b', 'c', 'd', 'e'].map(x => med(x)), before = [dose('d', 5), dose('b', 9), dose('d', 7)];
  expect(offered(list, before, live).map(m => m.id)).toEqual(['b', 'd', 'a', 'c']);
  expect(offered(list, [...before, dose('c', 99, 'a')], live).map(m => m.id)).toEqual(['b', 'd', 'a', 'c']);
});
