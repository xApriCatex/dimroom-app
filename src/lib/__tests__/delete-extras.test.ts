/* eslint-disable @typescript-eslint/no-require-imports -- a fresh store per test, after its fakes */
// Delete-one and delete-all on attacks that hold everything an attack can hold (APP-CHECKLIST 43ap): notes, symptoms
// and triggers, and doses of two medicines with relief. One attack deleted leaves its neighbours' doses, tags and notes
// whole, in memory and in the phone's storage, and takes only its own doses; Delete everything leaves no attack, day,
// dose, medicine or own symptom anywhere, and no Undo that could bring one back.
import type { Data } from '../model';
import type { WriteOp } from '../tables';

type Store = typeof import('../store');

function start() {
  const rows: Record<string, Map<string, object>> = { entry: new Map(), medicine: new Map(), dose: new Map(), tag: new Map() };
  const db = {
    loadAll: (): Data => ({ entries: [], medicines: [], doses: [], tags: [], settings: { onboarded: true, dailyMode: false, haptics: true, reportNotes: '', reportMonths: 3 } }),
    put: (t: string, o: { id: string }) => void rows[t].set(o.id, o),
    del: (t: string, id: string) => void rows[t].delete(id),
    putSetting: (_k: string, _v: unknown) => {},
    batch: (ops: WriteOp[]) => ops.forEach(op => (op.kind === 'put' ? db.put(op.t, op.obj) : op.kind === 'del' ? db.del(op.t, op.id) : db.putSetting(op.key, op.value))),
    replaceAll: (next: Data) => {
      Object.values(rows).forEach(m => m.clear());
      next.entries.forEach(o => rows.entry.set(o.id, o));
      next.medicines.forEach(o => rows.medicine.set(o.id, o));
      next.doses.forEach(o => rows.dose.set(o.id, o));
      next.tags.forEach(o => rows.tag.set(o.id, o));
      return true;
    },
    repairs: () => 0,
  };
  let store!: Store;
  jest.isolateModules(() => {
    jest.doMock('../db', () => db);
    jest.doMock('@/components/confirm', () => ({ notify: jest.fn(), confirm: jest.fn() }));
    store = require('../store');
  });
  return { store, rows };
}

const H = 3_600_000;
const T0 = 1_780_300_800_000;

function fullDiary(store: Store) {
  const triptan = store.saveMedicine({ name: 'Rizatriptan', limitDays: 10 });
  const ibu = store.saveMedicine({ name: 'Ibuprofen' });
  const aura = store.saveTag({ type: 'symptom', label: 'Aura' });
  const wine = store.saveTag({ type: 'trigger', label: 'Red wine' });
  const attacks = [0, 1, 2].map(i => {
    const e = store.startAttack(i + 1, T0 + i * 24 * H, T0 + i * 24 * H + 5 * H);
    store.updateEntry(e.id, { notes: `note ${i}` });
    store.toggleTag(e.id, aura.id);
    store.toggleTag(e.id, wine.id);
    const d1 = store.addDose(triptan.id, e.id, T0 + i * 24 * H + H);
    store.updateDose(d1.id, { relief: 'good' });
    store.addDose(ibu.id, e.id, T0 + i * 24 * H + 2 * H);
    return e.id;
  });
  store.rateDay('2026-11-10', 2);
  return { attacks, triptan, aura };
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

test('one attack deleted: the others keep every note, tag and dose, on screen and in storage; only its doses go', () => {
  const { store, rows } = start();
  const { attacks } = fullDiary(store);
  const before = clone(store.getData());
  expect(before.doses).toHaveLength(6);
  store.removeEntry(attacks[1]);
  const now = store.getData();
  const keep = (l: { id: string }[], ids: string[]) => l.filter(x => ids.includes(x.id));
  const keptIds = before.entries.filter(e => e.id !== attacks[1]).map(e => e.id);
  expect(now.entries).toEqual(keep(before.entries, keptIds));
  expect(now.doses).toEqual(before.doses.filter(d => d.entryId !== attacks[1]));
  expect(now.doses).toHaveLength(4);
  expect(now.medicines).toEqual(before.medicines);
  expect(now.tags).toEqual(before.tags);
  // The phone's storage holds exactly what the screen does.
  expect([...rows.entry.values()].sort((a, b) => (a as { id: string }).id.localeCompare((b as { id: string }).id)))
    .toEqual([...now.entries].sort((a, b) => a.id.localeCompare(b.id)));
  expect(new Set(rows.dose.keys())).toEqual(new Set(now.doses.map(d => d.id)));
  for (const d of now.doses) expect(rows.dose.get(d.id)).toEqual(d);
});

test('Delete everything: no attack, day, dose, medicine or own symptom is left anywhere, and Undo brings none back', () => {
  const { store, rows } = start();
  const { attacks } = fullDiary(store);
  store.removeEntry(attacks[0]); // an Undo still on offer must not survive the wipe
  expect(store.deleteEverything()).toBe(true);
  store.undoDelete();
  const now = store.getData();
  expect(now.entries).toEqual([]);
  expect(now.doses).toEqual([]);
  expect(now.medicines).toEqual([]);
  expect(now.tags.map(t => t.label)).not.toContain('Red wine');
  expect(rows.entry.size + rows.dose.size + rows.medicine.size).toBe(0);
  expect([...rows.tag.values()].map(t => (t as { label: string }).label)).not.toContain('Red wine');
});

test('43hx: the app does not start afresh for a new time zone while Undo of a deleted headache is on offer', () => {
  const { store } = start();
  const { attacks } = fullDiary(store);
  expect(store.settled()).toBe(true);
  store.removeEntry(attacks[0]);
  expect(store.settled()).toBe(false);
  store.undoDelete();
  expect(store.settled()).toBe(true);
});
