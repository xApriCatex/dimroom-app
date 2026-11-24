/* eslint-disable @typescript-eslint/no-require-imports -- the screen is loaded after its fakes are in place */
// Rule 43p (Codex read 2026-11-17): the medicine limit box keeps what was typed and refuses what it can't read. Before
// the fix, typing "1.5" over a limit of 10 quietly saved "no limit".
import { fireEvent, render } from '@testing-library/react-native';

jest.mock('../db', () => ({
  loadAll: () => ({ entries: [], medicines: [{ id: 'm', name: 'Ibuprofen', limitDays: 10, hidden: false, sort: 0 }], doses: [], tags: [],
    settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 } }),
  put: () => {}, del: () => {}, putSetting: () => {}, batch: () => {}, replaceAll: () => {}, repairs: () => 0,
}));
jest.mock('expo-router', () => ({ Redirect: () => null, router: { push: () => {}, back: () => {} }, useFocusEffect: () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/confirm', () => ({ notify: () => {}, confirm: () => Promise.resolve(false) }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ has: true }) }));

const store = require('../store') as typeof import('../store');
const Medicines = require('../../app/medicines').default as () => React.JSX.Element;
const LABEL = 'Monthly limit in days for Ibuprofen';

test('"1.5" keeps the typed text, says why and leaves the saved limit alone; a number or a blank box saves', async () => {
  const r = await render(<Medicines />);
  expect(r.getByLabelText(LABEL).props.value).toBe('10');
  await fireEvent.changeText(r.getByLabelText(LABEL), '1.5');
  expect(store.getData().medicines[0].limitDays).toBe(10);
  expect(r.getByLabelText(LABEL).props.value).toBe('1.5');
  expect(r.getByText(/isn't a whole number of days from 1 to 31, so it wasn't saved\. The limit is still 10 days\./)).toBeTruthy();
  await fireEvent.changeText(r.getByLabelText(LABEL), '12');
  expect(store.getData().medicines[0].limitDays).toBe(12);
  expect(r.queryByText(/wasn't saved/)).toBeNull();
  await fireEvent.changeText(r.getByLabelText(LABEL), '');
  expect(store.getData().medicines[0].limitDays).toBeNull();
});

test('leaving a box with a readable value shows the saved limit again; an unreadable one stays as typed', async () => {
  const r = await render(<Medicines />);
  await fireEvent.changeText(r.getByLabelText(LABEL), '7 days');
  await fireEvent(r.getByLabelText(LABEL), 'blur');
  expect(r.getByLabelText(LABEL).props.value).toBe('7');
  await fireEvent.changeText(r.getByLabelText(LABEL), 'abc');
  await fireEvent(r.getByLabelText(LABEL), 'blur');
  expect(r.getByLabelText(LABEL).props.value).toBe('abc');
  expect(store.getData().medicines[0].limitDays).toBe(7);
});
