// Codex read 2026-11-29: a daily rating whose time stamp falls on the day before its stored date (a time-zone change)
// must not start the report's monthly figures a day early.
import { DEFAULT_SETTINGS, type Data, type Entry } from '../model';
import { reportData } from '../report';

const data = (p: Partial<Data>): Data => ({ entries: [], medicines: [], doses: [], tags: [], settings: { ...DEFAULT_SETTINGS }, ...p });
const rating = (day: string, at: number): Entry => ({
  id: 'r', kind: 'day', startAt: at, endAt: at, severity: 2, day, notes: '', tags: [], createdAt: at, updatedAt: at,
} as Entry);

describe('report start for daily ratings', () => {
  const now = new Date(2026, 10, 29, 12).getTime();
  it('counts from the rating\'s own date, not its time stamp', () => {
    const r = reportData(data({ entries: [rating('2026-11-10', new Date(2026, 10, 9, 23, 30).getTime())] }), 3, now);
    expect(r.rateFrom).toBe(new Date(2026, 10, 10).getTime());
    expect(r.rateDays).toBe(20);
  });
  it('still counts from an attack\'s own day', () => {
    const at = new Date(2026, 10, 9, 23, 30).getTime();
    const r = reportData(data({ entries: [{ ...rating('', at), kind: 'attack', day: null } as Entry] }), 3, now);
    expect(r.rateFrom).toBe(new Date(2026, 10, 9).getTime());
  });
  it('a damaged time stamp falls back to the whole period', () => {
    const r = reportData(data({ entries: [{ ...rating('', NaN), kind: 'attack', day: null } as Entry] }), 3, now);
    expect(r.rateFrom).toBe(r.from);
  });
});
