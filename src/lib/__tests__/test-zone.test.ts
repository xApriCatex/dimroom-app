// Rule 42h: the test setup must keep the time zone a run asks for. It used to set London every time, so a run "in"
// Kiritimati or St John's quietly tested London again and every zone run passed without testing anything new.
// The zone is set in jest.global-setup.js, in the main jest process: a TZ set inside a test file does not move the clock.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const setup = readFileSync(join(__dirname, '../../../jest.global-setup.js'), 'utf8');
function runSetup(env: Record<string, string | undefined>) {
  const fakeProcess = { env: { ...env } };
  const mod = { exports: {} as unknown };
  new Function('module', 'process', setup)(mod, fakeProcess);
  (mod.exports as () => void)();
  return fakeProcess.env.TZ;
}

test('a run that asks for a zone gets that zone', () => {
  expect(runSetup({ TZ: 'Pacific/Kiritimati' })).toBe('Pacific/Kiritimati');
  expect(runSetup({ TZ: 'America/St_Johns' })).toBe('America/St_Johns');
});

test('a run that asks for nothing is in UK time', () => {
  expect(runSetup({})).toBe('Europe/London');
});

test('this run really is in the zone the run asked for (UK time when it asked for none)', () => {
  // Checked against what the run asked for, recorded before anything could change TZ, not against TZ as it is now:
  // a later setup line that set both TZ and the clock back to London would otherwise pass unnoticed (Codex read 1).
  const asked = process.env.DIMROOM_TZ_ASKED;
  expect(asked).toBeDefined(); // the setup really ran
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(asked || 'Europe/London');
});
