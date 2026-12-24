/// <reference types="node" />
// The robot run's own checks prove what they say (outside read of 1.1.0, 2026-12-24): they are taken from e2e/run.sh as it
// stands and judged on samples here, including ones that must fail, before a Mac spends half an hour on them.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const { DatabaseSync } = jest.requireActual('node:sqlite') as { DatabaseSync: new (file: string) => {
  exec(sql: string): void; prepare(sql: string): { all(...p: unknown[]): Record<string, unknown>[]; run(...p: unknown[]): void }; close(): void } };

const e2e = join(__dirname, '..', '..', '..', 'e2e');
const run = readFileSync(join(e2e, 'run.sh'), 'utf8').replace(/\r/g, '');

/** One check_rows call of a flow: what it expects and its SQL, with the flow's dates filled in as the shell does. */
function check(flow: string, name: string, day0: string, day1: string) {
  const part = run.split(`\n    ${flow}-*)\n`)[1].split(';;')[0];
  const m = new RegExp(`check_rows "${name}[^"]*" "([^"]*)"[\\s\\\\]*"([^"]*)"`).exec(part);
  if (!m) throw new Error(`no check "${name}" after flow ${flow}`);
  return { expected: m[1], sql: m[2].replace(/\$DAY0/g, day0).replace(/\$DAY1/g, day1) };
}
/** What sqlite3 prints for it, on a diary holding one headache that began at noon on `day`. */
function printed(sql: string, day: string, mark: string | null, hours = 2) {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('create table entry (id text, kind text, start_at integer, end_at integer, severity integer, day text)');
    const [y, m, d] = day.split('-').map(Number);
    const noon = new Date(y, m - 1, d, 12).getTime();
    db.prepare('insert into entry values (?, ?, ?, ?, ?, ?)').run('a', 'attack', noon, noon + hours * 3_600_000, 1, mark);
    return db.prepare(sql).all().map(r => Object.values(r).map(v => v ?? '').join('|') + ';').join('');
  } finally { db.close(); }
}

describe('flow 07: "yesterday" is yesterday', () => {
  const at = (day0: string, day1 = day0) => check('07', 'holds the one mild headache', day0, day1);

  test('the day before passes; two days before, the day itself and a longer headache do not', () => {
    const { expected, sql } = at('2026-12-24');
    expect(printed(sql, '2026-12-23', '2026-12-23')).toBe(expected);
    expect(printed(sql, '2026-12-22', '2026-12-22')).not.toBe(expected);
    expect(printed(sql, '2026-12-24', '2026-12-24')).not.toBe(expected);
    expect(printed(sql, '2026-12-23', '2026-12-23', 3)).not.toBe(expected);
  });

  test('over a new year too, and a flow that ran over midnight may have shown either date', () => {
    expect(printed(at('2027-01-01').sql, '2026-12-31', '2026-12-31')).toBe(at('2027-01-01').expected);
    const night = at('2026-12-24', '2026-12-25');
    expect(printed(night.sql, '2026-12-23', '2026-12-23')).toBe(night.expected);
    expect(printed(night.sql, '2026-12-24', '2026-12-24')).toBe(night.expected);
    expect(printed(night.sql, '2026-12-22', '2026-12-22')).not.toBe(night.expected);
  });

  test('a time not marked as a guess, or marked for another day, does not pass; flow 08 wants the mark gone', () => {
    const { expected, sql } = at('2026-12-24');
    expect(printed(sql, '2026-12-23', null)).not.toBe(expected);
    expect(printed(sql, '2026-12-23', '2026-12-22')).not.toBe(expected);
    const settled = check('08', 'holds that headache', '', '');
    expect(printed(settled.sql, '2026-12-23', null)).toBe(settled.expected);
    expect(printed(settled.sql, '2026-12-23', '2026-12-23')).not.toBe(settled.expected);
  });
});

test('Plus after an update: both copies the app reads are compared, and a fault in either fails', () => {
  expect(run).toMatch(/python3 "\$HERE\/check_plus\.py" "\$OUT\/db-before-update" "\$OUT\/db-after-update" \|\| return 1/);
  expect(run).toMatch(/check_plus\.py" --selftest \|\|/);
  const python = process.platform === 'win32' ? 'python' : 'python3';
  expect(execFileSync(python, [join(e2e, 'check_plus.py'), '--selftest'], { encoding: 'utf8' })).toMatch(/11 samples judged right/);
  // The app's own two places, so a third one added there is not forgotten here.
  const app = readFileSync(join(__dirname, '..', 'plus.native.ts'), 'utf8');
  expect(app.match(/read: \(\) => db\.\w+\(/g)).toEqual(['read: () => db.readMeta(', 'read: () => db.readPlusCopy(']);
  expect(app).toContain("const KEPT = 'plusUntil';");
});

test('43ag: every flow is in the list, in order, and has a check of what was stored', () => {
  const flows = readdirSync(join(e2e, 'flows')).map(f => f.replace(/\.yaml$/, '')).sort();
  expect(/\nFLOWS="([^"]*)"/.exec(run)![1].split(' ')).toEqual(flows);
  for (const f of flows) expect(run).toContain(`\n    ${f.slice(0, 2)}-*)\n`);
});
