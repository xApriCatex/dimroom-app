/* eslint-disable @typescript-eslint/no-require-imports -- the safe-area fake is loaded inside its mock */
// QA sweep 2026-11-24: the findings fixed on the screens. Each test failed before its fix.
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Rule 43co: the screens are imported here, at the top (jest.mock calls are lifted above them), never inside a test's
// time limit, where loading the whole app could time a test out.
import Report from '@/app/(tabs)/report';
import Today from '@/app/(tabs)/index';
import Settings, { restoreBackup } from '@/app/settings';
import type { Data } from '@/lib/model';

const settings = { onboarded: true, dailyMode: true, haptics: false, reportNotes: '', reportMonths: 3 as const };
const mockStore = {
  shown: { entries: [], medicines: [], doses: [], tags: [], settings } as Data, // what the screen last drew
  now: { entries: [], medicines: [], doses: [], tags: [], settings } as Data, // what is saved at the tap
};
const mockSetSetting = jest.fn();
const mockShare = jest.fn(async (..._a: unknown[]) => {});
const mockNotify = jest.fn();
const mockPush = jest.fn();
let mockPick: () => Promise<string | null> = async () => null;
const mockPlus = { has: false, now: false };
const mockSaving = { unsaved: new Set<string>() as ReadonlySet<string> };
const mockRetry = jest.fn(() => false);

jest.mock('expo-constants', () => ({ expoConfig: { version: '1.0.0' } }));
jest.mock('expo-router', () => ({ Redirect: () => null, router: { push: (p: string) => mockPush(p), back: () => {} }, useFocusEffect: () => {} }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: () => {}, selectionAsync: () => {}, notificationAsync: () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@/components/confirm', () => ({ notify: (...a: unknown[]) => mockNotify(...a), confirm: () => Promise.resolve(false) }));
jest.mock('@/lib/plus', () => ({
  usePlus: () => ({ status: mockPlus.has ? 'plus' : 'free', has: mockPlus.has, offers: [] }),
  plusNow: () => mockPlus.now,
}));
jest.mock('@/lib/share', () => ({ sharePdf: (...a: unknown[]) => mockShare(...a), shareText: jest.fn(), clearFiles: jest.fn(), pickText: () => mockPick() }));
jest.mock('@/lib/store', () => ({
  ...jest.requireActual('@/lib/store'),
  useData: () => mockStore.shown,
  getData: () => mockStore.now,
  useNow: () => Date.now(),
  readyToExport: () => true,
  setSetting: (...a: unknown[]) => mockSetSetting(...a),
  useUnsaved: () => mockSaving.unsaved,
  useSavingIsOff: () => false,
  retryPending: () => mockRetry(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.shown = { entries: [], medicines: [], doses: [], tags: [], settings };
  mockStore.now = mockStore.shown;
  mockPlus.has = false;
  mockPlus.now = false;
  mockSaving.unsaved = new Set();
});

const attack = { id: 'a', kind: 'attack' as const, startAt: Date.now() - 2 * 3_600_000, endAt: Date.now() - 3_600_000, severity: 3, day: null,
  notes: 'saved a moment ago', tags: [], createdAt: 0, updatedAt: 0 };

describe('Report', () => {
  test('H3: the PDF is made from the diary as it is at the tap, not as the screen last drew it', async () => {
    mockPlus.has = mockPlus.now = true;
    mockStore.now = { ...mockStore.shown, entries: [attack] }; // saved after the screen last drew
    const r = await render(<Report />);
    await fireEvent.press(r.getByText('Create and share PDF'));
    await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(1));
    expect(mockShare.mock.calls[0][0]).toContain('<td>Severe</td>');
  });

  test('H9: Plus ended since the screen drew: the tap makes no PDF', async () => {
    mockPlus.has = true;
    mockPlus.now = false;
    const r = await render(<Report />);
    await fireEvent.press(r.getByText('Create and share PDF'));
    await new Promise(res => setTimeout(res, 0));
    expect(mockShare).not.toHaveBeenCalled();
  });
});

describe('daily mode without Plus (M1)', () => {
  test('Settings shows daily mode as on, and switching it off saves', async () => {
    const r = await render(<Settings />);
    const sw = r.getByLabelText('Daily mode');
    expect(sw.props.value).toBe(true);
    await fireEvent(sw, 'valueChange', false);
    expect(mockSetSetting).toHaveBeenCalledWith('dailyMode', false);
    expect(mockPush).not.toHaveBeenCalled();
  });

  test('Today offers a way to turn it off', async () => {
    const r = await render(<Today />);
    await fireEvent.press(r.getByText('Turn off daily mode'));
    expect(mockSetSetting).toHaveBeenCalledWith('dailyMode', false);
  });
});

test('L1: an empty backup file is explained, not taken for a cancel', async () => {
  mockPick = async () => '';
  await restoreBackup();
  expect(mockNotify).toHaveBeenCalledWith("Couldn't restore", expect.stringMatching(/isn't a Dimroom backup/));
  mockNotify.mockClear();
  mockPick = async () => null; // a real cancel stays quiet
  await restoreBackup();
  expect(mockNotify).not.toHaveBeenCalled();
});

test("M2: closing the browser's file picker without a file ends the restore, so the next one can start", async () => {
  const { pickText } = jest.requireActual('../../lib/share.ts') as typeof import('../../lib/share');
  const input: Record<string, unknown> = { click: () => {} };
  const doc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = { createElement: () => input };
  try {
    const picking = pickText();
    (input.oncancel as (() => void) | undefined)?.();
    await expect(Promise.race([picking, new Promise(res => setTimeout(() => res('still waiting'), 50))])).resolves.toBeNull();
  } finally {
    (globalThis as { document?: unknown }).document = doc;
  }
});

test('L2: setup does not promise one-tap medicine logging', () => {
  const text = readFileSync(join(__dirname, '../../app/welcome.tsx'), 'utf8');
  expect(text).not.toMatch(/one tap/);
});

test('re-read #7: a chosen file that cannot be read ends the restore with a message, and the next restore starts', async () => {
  const { pickText } = jest.requireActual('../../lib/share.ts') as typeof import('../../lib/share');
  const input: Record<string, unknown> = { click: () => {} };
  const doc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = { createElement: () => input };
  try {
    const picking = pickText();
    input.files = [{ text: () => Promise.reject(new Error('The file could not be read.')) }];
    (input.onchange as () => void)();
    await expect(picking).rejects.toThrow('could not be read');
  } finally {
    (globalThis as { document?: unknown }).document = doc;
  }
  const { AppError } = jest.requireActual('../../lib/error-words') as typeof import('../../lib/error-words');
  mockPick = async () => { throw new AppError('The file could not be read.'); };
  await restoreBackup();
  expect(mockNotify).toHaveBeenCalledWith("Couldn't restore", 'The file could not be read.');
  mockPick = async () => null;
  let asked = false;
  mockPick = async () => { asked = true; return null; };
  await restoreBackup(); // not stuck as "already restoring"
  expect(asked).toBe(true);
});

test('re-read #1: Today offers to try saving again when changes are waiting', async () => {
  mockSaving.unsaved = new Set(['entry:a']);
  const r = await render(<Today />);
  await fireEvent.press(r.getByText('Try saving again'));
  expect(mockRetry).toHaveBeenCalledTimes(1);
});

test('43hk: giving up on a PDF cancels its permission to share and frees the button', async () => {
  mockPlus.has = mockPlus.now = true;
  mockShare.mockImplementationOnce(() => new Promise(() => {}));
  const r = await render(<Report />);
  await fireEvent.press(r.getByText('Create and share PDF'));
  await waitFor(() => expect(mockShare).toHaveBeenCalledTimes(1));
  const allowed = mockShare.mock.calls[0][2] as () => boolean;
  await fireEvent.press(r.getByText('Stop waiting for the PDF')); // the second half of a double tap
  expect(allowed()).toBe(true);
  const later = performance.now() + 2000;
  const clock = jest.spyOn(performance, 'now').mockImplementation(() => later);
  await fireEvent.press(r.getByText('Stop waiting for the PDF'));
  clock.mockRestore();
  expect(allowed()).toBe(false);
  expect(r.getByText('Create and share PDF')).toBeTruthy();
});
