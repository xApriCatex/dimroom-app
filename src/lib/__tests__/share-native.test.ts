/* eslint-disable @typescript-eslint/no-require-imports -- the phone's share file is loaded fresh, after its fakes */
// Rule 42i: Delete everything tapped while a report PDF is still being made. The PDF finishes after the wipe; it must
// be deleted, not moved into the app's files and not opened in the share sheet with the deleted diary in it.
type Share = typeof import('../share.native');

const mockDisk = new Set<string>();
let mockFinishPrint!: () => void;
const mockShareAsync = jest.fn(async () => {});

jest.mock('expo-print', () => ({
  printToFileAsync: () => new Promise<{ uri: string }>(res => {
    mockFinishPrint = () => { mockDisk.add('cache/Print/tmp.pdf'); res({ uri: 'cache/Print/tmp.pdf' }); };
  }),
}));
jest.mock('expo-sharing', () => ({ shareAsync: (...a: unknown[]) => (mockShareAsync as (...x: unknown[]) => Promise<void>)(...a) }));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(a: string | { uri: string }, name?: string) { this.uri = name ? `${typeof a === 'string' ? a : a.uri}/${name}` : String(a); }
    get exists() { return mockDisk.has(this.uri); }
    delete() { mockDisk.delete(this.uri); }
    move(to: File) { mockDisk.delete(this.uri); mockDisk.add(to.uri); this.uri = to.uri; }
    create() { mockDisk.add(this.uri); }
    write() {}
  }
  const cache = { uri: 'cache', list: () => [...mockDisk].map(u => new File(u)) };
  return { File, Paths: { cache } };
});

let share!: Share;
beforeEach(() => {
  mockDisk.clear();
  mockShareAsync.mockClear();
  jest.isolateModules(() => { share = require('../share.native'); });
});

test('a report finished after Delete everything is deleted and never shared', async () => {
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf');
  share.clearFiles(); // Delete everything, while the PDF is still being made
  mockFinishPrint();
  await making;
  expect(mockShareAsync).not.toHaveBeenCalled();
  expect([...mockDisk]).toEqual([]);
});

test('a report with no wipe in between is shared as usual', async () => {
  const making = share.sharePdf('<p>diary</p>', 'Dimroom report.pdf');
  mockFinishPrint();
  await making;
  expect(mockShareAsync).toHaveBeenCalledTimes(1);
  expect([...mockDisk]).toEqual(['cache/Dimroom report.pdf']);
});
