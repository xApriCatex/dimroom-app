// Spreadsheet export: one row per attack or daily rating, then one row per medicine dose. Opens in Excel and Numbers.
import { type Data, RELIEF_NAME } from './model';

const SEV = ['None', 'Mild', 'Moderate', 'Severe'];
const cell = (v: unknown) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // a note starting with = or + would run as a formula in Excel

  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const iso = (ms: number | null) => {
  if (ms === null) return '';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

// 42m: a right-to-left label joined with others in one cell is isolated (first-strong isolate ... pop isolate), so it
// cannot reorder the labels and separators around it. Plain left-to-right text is written as typed.
export const isolateRtl = (s: string) => (/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.test(s) ? `\u2068${s}\u2069` : s);
const joinLabels = (xs: string[]) => (xs.length > 1 ? xs.map(isolateRtl) : xs).join('; ');

export function toCsv(d: Data): string {
  const label = (id: string) => d.tags.find(t => t.id === id);
  const lines = [['Type', 'Start', 'End', 'Severity', 'Symptoms', 'Possible triggers', 'Notes'].join(',')];
  for (const e of [...d.entries].sort((a, b) => a.startAt - b.startAt)) {
    const tags = e.tags.map(label);
    lines.push([
      e.kind === 'attack' ? 'Attack' : 'Daily rating', e.kind === 'day' ? e.day : iso(e.startAt), e.kind === 'day' ? '' : iso(e.endAt),
      SEV[e.severity], joinLabels(tags.filter(t => t?.type === 'symptom').map(t => t!.label)),
      joinLabels(tags.filter(t => t?.type === 'trigger').map(t => t!.label)), e.notes,
    ].map(cell).join(','));
  }
  lines.push('', ['Medicine', 'Taken', 'Relief', 'During attack starting'].join(','));
  for (const x of [...d.doses].sort((a, b) => a.takenAt - b.takenAt)) {
    const attack = d.entries.find(e => e.id === x.entryId);
    lines.push([d.medicines.find(m => m.id === x.medicineId)?.name ?? '', iso(x.takenAt), x.relief ? RELIEF_NAME[x.relief] : '',
      attack ? iso(attack.startAt) : ''].map(cell).join(','));
  }
  return '\ufeff' + lines.join('\r\n'); // byte-order mark so Excel reads £ and accents correctly
}
