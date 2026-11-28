// Medicines: the user's own list, each with an optional monthly limit they were given. Dimroom only counts against it.
import { useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';

import { Button, Card, Field, Muted, NameField, Screen, SwitchRow, useBigText } from '@/components/ui';
import { readLimit, sameName } from '@/lib/model';
import { usePlus } from '@/lib/plus';
import { saveMedicine, useData } from '@/lib/store';

const refusal = (typed: string, saved: number | null) =>
  `"${typed.trim()}" isn't a whole number of days from 1 to 31, so it wasn't saved. ${saved ? `The limit is still ${saved} days.` : 'There is still no limit.'}`;

export default function Medicines() {
  const { medicines } = useData();
  const plus = usePlus().has;
  const big = useBigText();
  const taken = (id: string) => (name: string) => medicines.some(x => x.id !== id && sameName(x.name, name));
  const [name, setName] = useState('');
  // Limit boxes the person is typing in, by medicine, with the limit saved before they started. Codex read of 1.0.1,
  // finding 8: a refused value puts that limit back, so "32" typed over 10 leaves 10, never the "3" typed on the way.
  const [typed, setTyped] = useState<Record<string, { t: string; before: number | null }>>({});
  const add = () => {
    if (!name.trim()) return;
    saveMedicine({ name: name.trim() });
    setName('');
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Muted>Add the medicines you take for headaches. If your doctor gave you a limit (for example "no more than 10 days a month"), enter it and Dimroom will show how many days you've used this month.{plus ? '' : ' The count on Today is part of Plus.'} Changes save as you type.</Muted>
      {medicines.map(m => (
        <Card key={m.id}>
          <NameField saved={m.name} label="Medicine name" taken={taken(m.id)} save={name => saveMedicine({ ...m, name })} />
          <View style={[st.limit, big && st.stacked]}>
            <Muted style={big ? undefined : { flex: 1 }}>Days a month your doctor said (optional)</Muted>
            {/* Shows exactly what was typed; saves only what readLimit can read (rule 43p). Until the person types, it
                shows the saved limit, so a limit that arrives later (a restore) fills in. */}
            <Field style={{ width: 80, textAlign: 'center' }} keyboardType="number-pad" placeholder="-"
              value={typed[m.id]?.t ?? (m.limitDays ? String(m.limitDays) : '')}
              onChangeText={t => {
                const before = m.id in typed ? typed[m.id].before : m.limitDays; // null (no limit) is a value too (re-read)
                setTyped(x => ({ ...x, [m.id]: { t, before } }));
                const v = readLimit(t);
                const next = v === undefined ? before : v;
                if (next !== m.limitDays) saveMedicine({ ...m, limitDays: next });
              }}
              onBlur={() => {
                const b = typed[m.id];
                if (b === undefined) return;
                if (readLimit(b.t) !== undefined) setTyped(({ [m.id]: _, ...x }) => x);
                else AccessibilityInfo.announceForAccessibility(refusal(b.t, b.before)); // said once on leaving the box, not per key
              }}
              accessibilityLabel={`Monthly limit in days for ${m.name}`} />
          </View>
          {typed[m.id] !== undefined && readLimit(typed[m.id].t) === undefined
            ? <Muted>{refusal(typed[m.id].t, typed[m.id].before)}</Muted>
            : null}
          <SwitchRow label="Show when adding medicine" value={!m.hidden} onChange={v => saveMedicine({ ...m, hidden: !v })}
            hint={m.hidden ? 'Hidden from the list only. Its doses stay in your history, totals, report and export.' : undefined} />
        </Card>
      ))}
      <Card>
        <Field placeholder="Add a medicine, e.g. Ibuprofen 400 mg" value={name} onChangeText={setName} onSubmitEditing={add} returnKeyType="done" />
        {name.trim() ? <Button label={`Add ${name.trim()}`} onPress={add} /> : null}
      </Card>
    </Screen>
  );
}

const st = StyleSheet.create({
  limit: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start' },
});
