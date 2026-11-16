// Browser preview version of the date and time picker.
import { StyleSheet, Text, View } from 'react-native';

import { EARLIEST } from '@/lib/model';
import { C, F } from '@/theme';

type Props = { label: string; value: number; onChange: (ms: number) => void; min?: number; max?: number };

const local = (ms: number) => {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};

export function TimeField({ label, value, onChange, min, max }: Props) {
  // 42s: never before the first time a backup keeps. A typed value outside the range is ignored, as the browser only
  // limits its own calendar, not what is typed; the range is compared by the minute, which is all the field shows.
  const lo = Math.max(min ?? EARLIEST, EARLIEST);
  const take = (t: number) => !Number.isNaN(t) && t >= lo - (lo % 60_000) && (max === undefined || t <= max);
  return (
    <View style={st.row}>
      <Text style={st.label}>{label}</Text>
      <input
        type="datetime-local"
        aria-label={label}
        value={local(value)}
        min={local(lo)}
        max={max ? local(max) : undefined}
        onChange={e => { const t = new Date(e.target.value).getTime(); if (take(t)) onChange(t); }}
        style={{ background: C.cardHigh, color: C.text, border: `1px solid ${C.line}`, borderRadius: 10, padding: '8px 10px', fontSize: 16, colorScheme: 'dark', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' }}
      />
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52 },
  label: { fontFamily: F.sans, fontSize: 17, lineHeight: 23, color: C.text },
});
