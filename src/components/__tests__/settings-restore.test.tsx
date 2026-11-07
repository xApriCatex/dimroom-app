// Rule 41e / 40a: a restore is a slow job (the file picker, then a question), so a second tap while one is open does
// nothing, and the entry count it asks about is read when the question is asked, not when the screen last drew.
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import Settings from '@/app/settings';

const pickText = jest.fn();
const confirm = jest.fn();
const notify = jest.fn();
const replaceAllData = jest.fn(() => true);
let entries: object[] = [];
const settings = { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 };

jest.mock('expo-constants', () => ({ expoConfig: { version: '1.0.0' } }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ status: 'open', has: true }) }));
jest.mock('@/lib/share', () => ({ pickText: () => pickText(), shareText: jest.fn() }));
jest.mock('@/components/confirm', () => ({ confirm: (...a: unknown[]) => confirm(...a), notify: (...a: unknown[]) => notify(...a) }));
jest.mock('@/lib/store', () => ({
  useData: () => ({ entries, medicines: [], doses: [], tags: [], settings }),
  getData: () => ({ entries, medicines: [], doses: [], tags: [], settings }),
  replaceAllData: (d: unknown) => replaceAllData(d), deleteEverything: jest.fn(), setSetting: jest.fn(), readyToExport: () => true,
}));

const backup = JSON.stringify({ format: 'dimroom-backup', version: 1, entries: [], medicines: [], doses: [], tags: [{ id: 't', type: 'symptom', label: 'Nausea' }], settings: {} });

test('rule 41e: a second Restore tap while the first is still open does nothing', async () => {
  let give!: (t: string) => void;
  pickText.mockImplementation(() => new Promise(r => { give = r; }));
  confirm.mockResolvedValue(true);
  const s = render(<Settings />);
  fireEvent.press(s.getByText('Restore from a backup file'));
  fireEvent.press(s.getByText('Restore from a backup file'));
  expect(pickText).toHaveBeenCalledTimes(1);
  give(backup);
  await waitFor(() => expect(replaceAllData).toHaveBeenCalledTimes(1));
  fireEvent.press(s.getByText('Restore from a backup file')); // finished, so a new restore can start
  expect(pickText).toHaveBeenCalledTimes(2);
});

test('rule 41e and 41g: the question counts the diary as it is now, and says how many details were filled in', async () => {
  pickText.mockResolvedValue(backup);
  confirm.mockResolvedValue(false);
  const s = render(<Settings />);
  entries = [{ id: 'a' }, { id: 'b' }]; // changed after the screen drew
  fireEvent.press(s.getByText('Restore from a backup file'));
  await waitFor(() => expect(confirm).toHaveBeenCalled());
  const msg = confirm.mock.calls.at(-1)[1] as string;
  expect(msg).toContain('(2 entries)');
  expect(msg).toContain("6 missing details are filled in with Dimroom's usual value."); // 2 on the tag, 4 settings
});
