/* eslint-disable @typescript-eslint/no-require-imports -- the phone's share file is loaded fresh, after its fakes */
// Rule 42i: Delete everything tapped while a report PDF is still being made. The PDF finishes after the wipe; it must
// be deleted, not moved into the app's files and not opened in the share sheet with the deleted diary in it.
type Share = typeof import('../share.native');

const mockDisk = new Set<string>();
const mockLocked = new Set<string>(); // files the system still has open: deleting them fails
const mockDirs = new Set<string>(); // folders in the cache (iOS: a File made from a folder's address says it does not exist)
const mockPrints: (() => void)[] = [];
let mockListFails = false;
let mockListWait: Promise<void> | undefined;
let mockNoteRefused = false;
let mockWrite: () => unknown = () => undefined;
let mockMove: (() => Promise<void>) | undefined;
const mockNoteAtDelete: boolean[] = []; // for each cache file deleted: was the clean-up already noted on disk?
const mockShareAsync = jest.fn(async (_uri: string) => {});
const yes = () => true;

jest.mock('expo-print', () => ({
  printToFileAsync: () => new Promise<{ uri: string }>(res => {
    const uri = `cache/Print/${mockPrints.length}.pdf`;
    mockPrints.push(() => { mockDisk.add(uri); res({ uri }); });
  }),
}));
jest.mock('expo-sharing', () => ({ shareAsync: (uri: string) => mockShareAsync(uri) }));
const mockPicker = jest.fn();
jest.mock('expo-document-picker', () => ({ getDocumentAsync: () => mockPicker() }));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(a: string | { uri: string }, name?: string) { this.uri = name ? `${typeof a === 'string' ? a : a.uri}/${name}` : String(a); }
    get exists() { return mockDisk.has(this.uri); }
    delete() {
      if (mockLocked.has(this.uri)) throw new Error('in use');
      if (this.uri.startsWith('cache/')) mockNoteAtDelete.push(mockDisk.has('document/cleanup-owed'));
      mockDisk.delete(this.uri);
    }
    async move(to: File) { if (mockMove) await mockMove(); mockDisk.delete(this.uri); mockDisk.add(to.uri); this.uri = to.uri; }
    create() {
      if (mockNoteRefused && this.uri === 'document/cleanup-owed') throw new Error('full');
      mockDisk.add(this.uri);
    }
    write() { return mockWrite(); }
  }
  class Directory {
    uri: string;
    constructor(uri: string) { this.uri = uri; }
    get exists() { return mockDirs.has(this.uri); }
    delete() { if (mockLocked.has(this.uri)) throw new Error('in use'); mockDirs.delete(this.uri); }
  }
  const inCache = (u: string) => u.startsWith('cache/');
  const cache = { uri: 'cache', list: () => {
    if (mockListFails) throw new Error('busy');
    return [...[...mockDisk].filter(inCache).map(u => new File(u)), ...[...mockDirs].map(u => new Directory(u))];
  } };
  return { File, Directory, Paths: { cache, document: { uri: 'document' }, join: (dir: { uri: string }, name: string) => `${dir.uri}/${name}` } };
});
jest.mock('expo-file-system/legacy', () => ({
  readDirectoryAsync: async () => {
    if (mockListWait) await mockListWait;
    const { Paths } = jest.requireMock('expo-file-system');
    return Paths.cache.list().map((f: { uri: string }) => f.uri.slice('cache/'.length));
  },
  deleteAsync: async (uri: string) => {
    uri = decodeURI(uri);
    const { File, Directory } = jest.requireMock('expo-file-system');
    if (mockDirs.has(uri)) new Directory(uri).delete();
    else new File(uri).delete();
  },
}));

let share!: Share;
let mockRn!: typeof import('react-native');
beforeEach(() => {
  mockDisk.clear();
  mockLocked.clear();
  mockDirs.clear();
  mockNoteAtDelete.length = 0;
  mockPrints.length = 0;
  mockListFails = false;
  mockListWait = undefined;
  mockNoteRefused = false;
  mockWrite = () => undefined;
  mockMove = undefined;
  mockShareAsync.mockClear();
  jest.isolateModules(() => {
    require('react-native').AppState.currentState = 'active'; // the fresh stand-in has none (rule 43l)
    share = require('../share.native');
    mockRn = require('react-native');
  });
});

test('a report finished after Delete everything is deleted and never shared', async () => {
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf', yes);
  await share.clearFiles(); // Delete everything, while the PDF is still being made
  mockPrints[0]();
  await making;
  expect(mockShareAsync).not.toHaveBeenCalled();
  expect([...mockDisk]).toEqual([]);
});

test('a report with no wipe in between is shared as usual', async () => {
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf', yes);
  mockPrints[0]();
  await making;
  expect(mockShareAsync).toHaveBeenCalledTimes(1);
  expect([...mockDisk]).toEqual(['cache/Dimroom report.pdf']);
});

test('an old report finishing after the wipe does not delete the new report made since', async () => {
  const old = share.sharePdf('<p>old diary</p>', 'Dimroom report.pdf', yes);
  await share.clearFiles();
  const fresh = share.sharePdf('<p>new diary</p>', 'Dimroom report.pdf', yes);
  mockPrints[1]();
  await fresh;
  expect(mockShareAsync).toHaveBeenCalledWith('cache/Dimroom report.pdf');
  mockPrints[0]();
  await old;
  expect(mockShareAsync).toHaveBeenCalledTimes(1);
  expect([...mockDisk]).toEqual(['cache/Dimroom report.pdf']); // the new one is still there for the share sheet
});

test('43dp: an old move landing after a wipe cannot replace or delete a newer report at the same path', async () => {
  let finishMove!: () => void;
  const inMove = new Promise<void>(began => {
    mockMove = () => new Promise<void>(yes => { finishMove = yes; mockMove = undefined; began(); });
  });
  const old = share.sharePdf('old', 'same.pdf', yes);
  mockPrints[0]();
  await inMove;
  await share.clearFiles();
  const fresh = share.sharePdf('new', 'same.pdf', yes);
  mockPrints[1]();
  await new Promise(resolve => setImmediate(resolve));
  finishMove();
  await Promise.all([fresh, old]);
  expect(mockShareAsync).toHaveBeenCalledTimes(1);
  expect([...mockDisk]).toEqual(['cache/same.pdf']);
});

test('a report the system still had open when Delete everything ran is deleted on the next try', async () => {
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf', yes);
  mockPrints[0]();
  await making;
  mockLocked.add('cache/Dimroom report.pdf');
  await share.clearFiles();
  expect([...mockDisk]).toEqual(['cache/Dimroom report.pdf', 'document/cleanup-owed']); // could not go yet; noted on disk
  mockLocked.clear();
  await share.shareText('a,b', 'export.csv', 'text/csv'); // the next share tries again
  expect([...mockDisk]).toEqual(['cache/export.csv']);
});

test('a cache that could not be listed during Delete everything is cleared on the next try', async () => {
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf', yes);
  mockPrints[0]();
  await making;
  mockListFails = true;
  await share.clearFiles();
  mockListFails = false;
  await share.shareText('a,b', 'export.csv', 'text/csv');
  expect([...mockDisk]).toEqual(['cache/export.csv']);
});

test('a folder the system still had open during Delete everything is deleted on the next try', async () => {
  mockDirs.add('cache/Print');
  mockLocked.add('cache/Print');
  await share.clearFiles();
  expect([...mockDirs]).toEqual(['cache/Print']);
  mockLocked.clear();
  await share.shareText('a,b', 'export.csv', 'text/csv');
  expect([...mockDirs]).toEqual([]);
});

test('a report owed a deletion, then replaced by a new report at the same name, is not deleted later', async () => {
  const first = share.sharePdf('<p>old diary</p>', 'Dimroom report.pdf', yes);
  mockPrints[0]();
  await first;
  mockLocked.add('cache/Dimroom report.pdf');
  await share.clearFiles(); // could not go: still open
  const fresh = share.sharePdf('<p>new diary</p>', 'Dimroom report.pdf', yes); // still open as this one starts
  mockLocked.clear();
  await new Promise(r => setImmediate(r)); // the failed removal retried before the next print starts
  mockPrints[1]();
  await fresh;
  await share.shareText('a,b', 'export.csv', 'text/csv'); // the next share retries what was owed
  expect([...mockDisk].sort()).toEqual(['cache/Dimroom report.pdf', 'cache/export.csv']);
});

test('a clean-up Delete everything could not finish is finished at the next launch', async () => {
  mockDisk.add('cache/Dimroom report.pdf');
  mockLocked.add('cache/Dimroom report.pdf');
  await share.clearFiles();
  mockLocked.clear();
  jest.isolateModules(() => { share = require('../share.native'); }); // the app is closed and opened again
  await share.finishCleanup();
  expect([...mockDisk]).toEqual([]);
});

test('Codex read of 1.0.1, finding 3: an app closed after the diary was deleted but before its files were still finishes', async () => {
  mockDisk.add('cache/Dimroom report.pdf');
  share.oweCleanup(); // noted, then the diary is deleted, then the app is closed before clearFiles runs
  jest.isolateModules(() => { share = require('../share.native'); });
  await share.finishCleanup();
  expect([...mockDisk]).toEqual([]);
});

test('a Delete everything that could not delete the diary leaves no clean-up owed', async () => {
  mockDisk.add('cache/Dimroom report.pdf');
  share.oweCleanup();
  share.settleCleanup();
  jest.isolateModules(() => { share = require('../share.native'); });
  await share.finishCleanup();
  expect([...mockDisk]).toEqual(['cache/Dimroom report.pdf']);
});

test('an ordinary launch deletes nothing', async () => {
  mockDisk.add('cache/Dimroom report.pdf');
  await share.finishCleanup();
  expect([...mockDisk]).toEqual(['cache/Dimroom report.pdf']);
});

test('43dy: a hung startup sweep stops being awaited and its late finish still removes the old copy', async () => {
  jest.useFakeTimers();
  try {
    let release!: () => void;
    mockListWait = new Promise<void>(yes => { release = yes; });
    mockDisk.add('cache/a.csv');
    mockDisk.add('document/cleanup-owed');
    const starting = share.finishCleanup();
    await jest.advanceTimersByTimeAsync(6100);
    await expect(starting).resolves.toBe(false);
    expect(mockDisk.has('cache/a.csv')).toBe(true);
    release();
    await jest.advanceTimersByTimeAsync(0);
    expect([...mockDisk]).toEqual([]);
  } finally { jest.useRealTimers(); }
});

test('43dz: a failed delete stays owed and Try again works even if the cleanup note could not be saved', async () => {
  mockNoteRefused = true;
  mockDisk.add('cache/a.csv');
  mockLocked.add('cache/a.csv');
  expect(await share.clearFiles()).toBe(false);
  expect(mockDisk.has('document/cleanup-owed')).toBe(false);
  mockLocked.clear();
  expect(await share.finishCleanup()).toBe(true);
  expect([...mockDisk]).toEqual([]);
});

test('43dj / 43dv: Try again queues behind the older sweep without starting a new warning clock', async () => {
  jest.useFakeTimers();
  try {
    let rejectOld!: (err: Error) => void;
    mockListWait = new Promise<void>((_, reject) => { rejectOld = reject; });
    mockDisk.add('cache/a.csv');
    const first = share.clearFiles();
    await jest.advanceTimersByTimeAsync(4000);
    const retry = share.finishCleanup();
    await jest.advanceTimersByTimeAsync(1000);
    await expect(first).resolves.toBe(false);
    await expect(retry).resolves.toBe(false);
    mockListWait = undefined;
    rejectOld(new Error('old failure'));
    await jest.advanceTimersByTimeAsync(0);
    expect([...mockDisk]).toEqual([]);
  } finally { jest.useRealTimers(); }
});

test('Delete everything notes the clean-up on disk before deleting anything, so an app closed halfway still finishes', async () => {
  mockDisk.add('cache/a.csv');
  mockDisk.add('cache/b.json');
  await share.clearFiles();
  expect(mockNoteAtDelete).toEqual([true, true]);
  expect([...mockDisk]).toEqual([]); // and the note goes once all is done
});

test('an old report still stuck does not make every later share wipe the exports made since (Codex read 3)', async () => {
  mockDisk.add('cache/old report.pdf');
  mockLocked.add('cache/old report.pdf');
  await share.clearFiles();
  await share.shareText('a,b', 'fresh.csv', 'text/csv');
  await share.shareText('c,d', 'other.csv', 'text/csv');
  expect([...mockDisk].filter(u => u.startsWith('cache/')).sort()).toEqual(['cache/fresh.csv', 'cache/old report.pdf', 'cache/other.csv']);
});

// Rule 43l (Codex read 2026-11-17): the share sheet is checked again at the moment it would open.
test('a report or export finished after the person left the app is not shown over another app', async () => {
  const replaced = jest.replaceProperty(mockRn.AppState, 'currentState', 'background');
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf', yes);
  mockPrints[0]();
  await making;
  await share.shareText('a,b', 'diary.csv', 'text/csv');
  expect(mockShareAsync).not.toHaveBeenCalled();
  replaced.restore();
  await share.shareText('a,b', 'diary.csv', 'text/csv');
  expect(mockShareAsync).toHaveBeenCalledTimes(1);
});

test('an export finished writing after Delete everything is deleted and never shared', async () => {
  let wrote!: () => void;
  mockWrite = () => new Promise<void>(r => { wrote = r; });
  const exporting = share.shareText('a,b', 'diary.csv', 'text/csv');
  await share.clearFiles();
  mockDisk.add('cache/diary.csv'); // the write lands after the wipe
  wrote();
  await exporting;
  expect(mockShareAsync).not.toHaveBeenCalled();
  expect(mockDisk.has('cache/diary.csv')).toBe(false);
});

test('QA H9: a report that needs Plus is not shared, and not kept, if Plus ended while it was printing', async () => {
  let plus = true;
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf', () => plus);
  plus = false; // the subscription check came back "not subscribed" while the PDF was being made
  mockPrints[0]();
  await making;
  expect(mockShareAsync).not.toHaveBeenCalled();
  expect([...mockDisk]).toEqual([]);
});

test('re-read #5: Plus ended while printing and the person has left the app: the report is deleted, not kept', async () => {
  let plus = true;
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf', () => plus);
  const replaced = jest.replaceProperty(mockRn.AppState, 'currentState', 'background');
  plus = false;
  mockPrints[0]();
  await making;
  replaced.restore();
  expect(mockShareAsync).not.toHaveBeenCalled();
  expect([...mockDisk]).toEqual([]);
});

test('rule 43fc: a report the phone never finishes printing is given up on, and a PDF that turns up later is deleted', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  try {
    const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf', yes);
    const said = expect(making).rejects.toThrow(/too long/);
    await jest.advanceTimersByTimeAsync(61_000);
    await said;
    mockPrints[0](); // the print finishes after all
    await new Promise(r => setImmediate(r));
    expect(mockShareAsync).not.toHaveBeenCalled();
    expect([...mockDisk].filter(u => u.endsWith('.pdf'))).toEqual([]);
  } finally {
    jest.useRealTimers();
  }
});

test('43hk: a late picker result loses its cache copy without reading it', async () => {
  const uri = 'cache/DocumentPicker/late.json';
  mockDisk.add(uri);
  mockPicker.mockResolvedValueOnce({ assets: [{ uri }] });
  expect(await share.pickText(() => false)).toBeNull();
  expect(mockDisk.has(uri)).toBe(false);
});
