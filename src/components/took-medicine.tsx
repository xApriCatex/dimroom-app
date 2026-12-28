// On the running headache: one tap writes down a medicine taken now. Someone with a headache should not have to open a page,
// find a button and choose from a list to do it. The headache's own page still has the time, how well it worked and the rest.
import { useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { fmtDay, fmtTime } from '@/components/entry-row';
import { Chips, Muted, tap, useSettled } from '@/components/ui';
import { justMoved, moved } from '@/lib/just-over';
import { dateKey, type Dose, type Entry, type Medicine, menuLabels, SHAKY_MS } from '@/lib/model';
import { addDose, removeDose } from '@/lib/store';
import { C, F } from '@/theme';

const steady = () => performance.now(); // a clock that never jumps (43cm)
/** More than this is a list to read, which is what the headache's page is for. */
const MOST = 4;
const STAYS = 'That could not be undone: the phone is not saving just now. Try again in a moment.';

/** The medicines to offer: the ones taken last come first, in the order they had before this headache, so no button moves
 *  under a finger once one is tapped. Hidden ones stay out. */
export function offered(medicines: readonly Medicine[], doses: readonly Dose[], entry: Entry): Medicine[] {
  const last = new Map<string, number>();
  for (const x of doses) if (x.entryId !== entry.id) last.set(x.medicineId, Math.max(last.get(x.medicineId) ?? -Infinity, x.takenAt));
  return medicines.filter(m => !m.hidden).map((m, i) => ({ m, i, at: last.get(m.id) ?? -Infinity }))
    .sort((a, b) => (a.at === b.at ? a.i - b.i : b.at - a.at)).slice(0, MOST).map(x => x.m);
}

export function TookMedicine({ entry, medicines, doses, today }: { entry: Entry; medicines: Medicine[]; doses: Dose[]; today: string }) {
  const [stays, setStays] = useState(false); // the last Undo could not be saved
  const settled = useSettled(); // the second half of a shaky double tap on the button that was here before
  const tapped = useRef(-Infinity);
  const [mine, setMine] = useState<string | null>(null);
  const name = menuLabels(medicines, m => m.name); // two of the same name are told apart (rule 43cx)
  const list = offered(medicines, doses, entry);
  const taken = doses.filter(x => x.entryId === entry.id).sort((a, b) => a.takenAt - b.takenAt);
  if (!list.length && !taken.length) return null;

  const take = (m: Medicine) => {
    if (!settled() || justMoved() || steady() - tapped.current < SHAKY_MS) return;
    tapped.current = steady();
    tap();
    const x = addDose(m.id, entry.id);
    setMine(x.id);
    if (Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility(`${name(m)} written down at ${fmtTime(x.takenAt)}`);
  };
  const undo = (x: Dose) => {
    if (justMoved()) return;
    const gone = removeDose(x.id, x);
    setStays(!gone);
    if (Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility(gone ? 'Taken back' : STAYS);
    if (!gone) return;
    moved(); // the line goes, and the button below comes up under the finger
    setMine(null);
  };
  return (
    <View style={{ gap: 8 }}>
      {list.length > 0 && <>
        <Muted>Taken something? One tap writes it down, at this time.</Muted>
        <Chips>
          {list.map(m => (
            <Pressable key={m.id} onPress={() => take(m)} accessibilityRole="button" accessibilityLabel={`${name(m)}, taken now`} accessibilityHint="Writes it down with this headache"
              style={({ pressed }) => [st.med, pressed && { backgroundColor: C.cardHigh }]}>
              <Text style={st.medText}>{name(m)}</Text>
            </Pressable>
          ))}
        </Chips>
      </>}
      {/* Below the buttons, so they stay where they are when a line is added. */}
      {taken.map(x => {
        const m = medicines.find(y => y.id === x.medicineId), what = m ? name(m) : 'Medicine';
        return (
          <View key={x.id} style={st.taken}>
            <Muted style={{ flexShrink: 1 }}>{`${what} at ${dateKey(x.takenAt) === today ? '' : `${fmtDay(x.takenAt)}, `}${fmtTime(x.takenAt)}`}</Muted>
            {x.id === mine && (
              <Pressable onPress={() => undo(x)} accessibilityRole="button" accessibilityLabel={`Undo ${what}`} hitSlop={10}>
                <Text style={st.undo}>Undo</Text>
              </Pressable>
            )}
          </View>
        );
      })}
      {stays && mine !== null && <Muted accessibilityLiveRegion="polite">{STAYS}</Muted>}
    </View>
  );
}

const st = StyleSheet.create({
  med: { maxWidth: '100%', minHeight: 48, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  medText: { fontFamily: F.sans, fontSize: 17, lineHeight: 22, fontWeight: '600', color: C.text, textAlign: 'center' },
  taken: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 32 },
  undo: { fontFamily: F.sans, fontSize: 16, lineHeight: 21, color: C.text, textDecorationLine: 'underline', paddingVertical: 6 },
});
