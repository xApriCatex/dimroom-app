// Rule 41e / 40a: a restore is a slow job (the file picker, then a question), so a second tap while one is open does
// nothing, and the entry count it asks about is read when the question is asked, not when the screen last drew.
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import Settings, { restoreBackup } from '@/app/settings';

const mockPick = jest.fn();
const mockConfirm = jest.fn();
const mockReplace = jest.fn((_: unknown) => true);
const mockDiary = {
  entries: [] as object[], medicines: [], doses: [], tags: [],
  settings: { onboarded: true, dailyMode: false, haptics: false, reportNotes: '', reportMonths: 3 },
};

jest.mock('expo-constants', () => ({ expoConfig: { version: '1.0.0' } }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/plus', () => ({ usePlus: () => ({ status: 'open', has: true }) }));
jest.mock('@/lib/share', () => ({ pickText: () => mockPick(), shareText: jest.fn() }));
jest.mock('@/components/confirm', () => ({ confirm: (...a: unknown[]) => mockConfirm(...a), notify: jest.fn() }));
jest.mock('@/lib/store', () => ({
  useData: () => ({ ...mockDiary }),
  useUnsaved: () => new Set(), useSavingIsOff: () => false,
  getData: () => mockDiary,
  replaceAllData: (d: unknown) => mockReplace(d), deleteEverything: jest.fn(), setSetting: jest.fn(), readyToExport: () => true, readyToReplace: () => true,
}));

const backup = JSON.stringify({ format: 'dimroom-backup', version: 1, entries: [], medicines: [], doses: [], tags: [{ id: 't', type: 'symptom', label: 'Nausea' }], settings: {} });

test('rule 41e: a second Restore tap while the first is still open does nothing', async () => {
  let give!: (t: string) => void;
  mockPick.mockImplementation(() => new Promise(r => { give = r; }));
  mockConfirm.mockResolvedValue(true);
  const first = restoreBackup();
  void restoreBackup(); // a second tap while the picker is open
  expect(mockPick).toHaveBeenCalledTimes(1);
  give(backup);
  await first;
  expect(mockReplace).toHaveBeenCalledTimes(1);
  mockPick.mockResolvedValue(null);
  await restoreBackup(); // finished, so a new restore can start
  expect(mockPick).toHaveBeenCalledTimes(2);
});

test('rule 41e and 41g: the question counts the diary as it is now, and says how many details were filled in', async () => {
  mockPick.mockReset().mockResolvedValue(backup);
  mockConfirm.mockReset().mockResolvedValue(false);
  const s = await render(<Settings />);
  mockDiary.entries = [{ id: 'a' }, { id: 'b' }]; // changed after the screen drew
  await fireEvent.press(s.getByText('Restore from a backup file'));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
  const msg = mockConfirm.mock.calls[0][1] as string;
  expect(msg).toContain('(2 entries)');
  expect(msg).toContain("6 missing details are filled in with Dimroom's usual value."); // hidden and sort on the tag, 4 settings
});

test('43hk: stop waiting, pick again and ignore the old file', async () => {
  let finish!: (s: string) => void;
  mockPick.mockReset().mockImplementationOnce(() => new Promise(r => { finish = r; })).mockResolvedValue(null);
  mockConfirm.mockClear();
  const s = await render(<Settings />);
  await fireEvent.press(s.getByText('Restore from a backup file'));
  await fireEvent.press(s.getByText('Stop waiting for the backup file')); // the second half of a double tap
  const later = performance.now() + 2000;
  const clock = jest.spyOn(performance, 'now').mockImplementation(() => later);
  await fireEvent.press(s.getByText('Stop waiting for the backup file'));
  clock.mockRestore();
  await fireEvent.press(s.getByText('Restore from a backup file'));
  expect(mockPick).toHaveBeenCalledTimes(2);
  finish(backup);
  await Promise.resolve();
  expect(mockConfirm).not.toHaveBeenCalled();
});
