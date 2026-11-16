/* eslint-disable @typescript-eslint/no-require-imports -- the phone's share file is loaded fresh, after its fakes */
// Rule 42i: Delete everything tapped while a report PDF is still being made. The PDF finishes after the wipe; it must
// be deleted, not moved into the app's files and not opened in the share sheet with the deleted diary in it.
type Share = typeof import('../share.native');

const mockDisk = new Set<string>();
const mockLocked = new Set<string>(); // files the system still has open: deleting them fails
const mockPrints: (() => void)[] = [];
let mockListFails = false;
const mockShareAsync = jest.fn(async (_uri: string) => {});

jest.mock('expo-print', () => ({
  printToFileAsync: () => new Promise<{ uri: string }>(res => {
    const uri = `cache/Print/${mockPrints.length}.pdf`;
    mockPrints.push(() => { mockDisk.add(uri); res({ uri }); });
  }),
}));
jest.mock('expo-sharing', () => ({ shareAsync: (uri: string) => mockShareAsync(uri) }));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(a: string | { uri: string }, name?: string) { this.uri = name ? `${typeof a === 'string' ? a : a.uri}/${name}` : String(a); }
    get exists() { return mockDisk.has(this.uri); }
    delete() { if (mockLocked.has(this.uri)) throw new Error('in use'); mockDisk.delete(this.uri); }
    move(to: File) { mockDisk.delete(this.uri); mockDisk.add(to.uri); this.uri = to.uri; }
    create() { mockDisk.add(this.uri); }
    write() {}
  }
  const cache = { uri: 'cache', list: () => { if (mockListFails) throw new Error('busy'); return [...mockDisk].map(u => new File(u)); } };
  return { File, Paths: { cache } };
});

let share!: Share;
beforeEach(() => {
  mockDisk.clear();
  mockLocked.clear();
  mockPrints.length = 0;
  mockListFails = false;
  mockShareAsync.mockClear();
  jest.isolateModules(() => { share = require('../share.native'); });
});

test('a report finished after Delete everything is deleted and never shared', async () => {
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf');
  share.clearFiles(); // Delete everything, while the PDF is still being made
  mockPrints[0]();
  await making;
  expect(mockShareAsync).not.toHaveBeenCalled();
  expect([...mockDisk]).toEqual([]);
});

test('a report with no wipe in between is shared as usual', async () => {
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf');
  mockPrints[0]();
  await making;
  expect(mockShareAsync).toHaveBeenCalledTimes(1);
  expect([...mockDisk]).toEqual(['cache/Dimroom report.pdf']);
});

test('an old report finishing after the wipe does not delete the new report made since', async () => {
  const old = share.sharePdf('<p>old diary</p>', 'Dimroom report.pdf');
  share.clearFiles();
  const fresh = share.sharePdf('<p>new diary</p>', 'Dimroom report.pdf');
  mockPrints[1]();
  await fresh;
  expect(mockShareAsync).toHaveBeenCalledWith('cache/Dimroom report.pdf');
  mockPrints[0]();
  await old;
  expect(mockShareAsync).toHaveBeenCalledTimes(1);
  expect([...mockDisk]).toEqual(['cache/Dimroom report.pdf']); // the new one is still there for the share sheet
});

test('a report the system still had open when Delete everything ran is deleted on the next try', async () => {
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf');
  mockPrints[0]();
  await making;
  mockLocked.add('cache/Dimroom report.pdf');
  share.clearFiles();
  expect([...mockDisk]).toEqual(['cache/Dimroom report.pdf']); // could not go yet
  mockLocked.clear();
  await share.shareText('a,b', 'export.csv', 'text/csv'); // the next share tries again
  expect([...mockDisk]).toEqual(['cache/export.csv']);
});

test('a cache that could not be listed during Delete everything is cleared on the next try', async () => {
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf');
  mockPrints[0]();
  await making;
  mockListFails = true;
  share.clearFiles();
  mockListFails = false;
  await share.shareText('a,b', 'export.csv', 'text/csv');
  expect([...mockDisk]).toEqual(['cache/export.csv']);
});
