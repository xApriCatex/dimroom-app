// An entry: change the times and severity, add medicine, symptoms, possible triggers and notes. Everything saves as you go.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { confirm, notify } from '@/components/confirm';
import { fmtDay } from '@/components/entry-row';
import { TimeField } from '@/components/time-field';
import { Body, Button, Card, Chip, Chips, Field, H2, HEADING_MAX, Muted, NotFound, Screen } from '@/components/ui';
import { lookedAt, setTimes, stopHeadache } from '@/lib/just-over';
import { dateKey, doseTimeIsGuess, duration, entryDayMs, menuLabels, noonOf, ongoing, RELIEF_NAME, timeIsGuess, type Entry, type Relief } from '@/lib/model';
import {
  addDose, removeDose, removeEntry, saveMedicine, together, toggleTag, updateDose, updateEntry, useData, useNow, useSavingIsOff,
} from '@/lib/store';
import { C, F, SEV, SEV_NAME, SEV_TEXT } from '@/theme';

/** A dose added now goes on the entry's own day: now for a running attack or today's rating, else the attack's start
 *  or the rated day (adding to last Tuesday's rating must not count a medicine day today). Worked out at the tap, not
 *  when the screen last drew (QA C1 class): a dose added just after midnight is not put on yesterday's noon. */
function doseTime(e: Entry, at = Date.now()) {
  if (e.kind !== 'attack') return e.day === dateKey(at) ? at : noonOf(e.day ?? dateKey(e.startAt));
  return e.endAt === null ? at : e.startAt;
}

export default function EntryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const d = useData();
  const off = useSavingIsOff();
  const now = useNow();
  const e = d.entries.find(x => x.id === id);
  const [adding, setAdding] = useState(false);
  const [newMed, setNewMed] = useState('');
  const [guessOnOpen] = useState(() => timeIsGuess(e));
  useEffect(() => { lookedAt(id); }, [id]);

  if (!e) return off ? <Screen>{null}</Screen> : <NotFound message="This entry isn't in your diary. It may have been deleted." />;

  const isAttack = e.kind === 'attack';
  const guess = timeIsGuess(e);
  const doses = d.doses.filter(x => x.entryId === e.id).sort((a, b) => a.takenAt - b.takenAt);
  const meds = d.medicines.filter(m => !m.hidden);
  // Rule 43cx: two medicines or symptoms of the same name (a restored file can hold them) are told apart, "Ibuprofen (2)".
  const medName = menuLabels(d.medicines, m => m.name);
  const tagName = menuLabels(d.tags.filter(t => t.type === 'symptom'), t => t.label), trigName = menuLabels(d.tags.filter(t => t.type === 'trigger'), t => t.label);
  const tagsOf = (type: 'symptom' | 'trigger') => d.tags.filter(t => t.type === type && (!t.hidden || e.tags.includes(t.id)));
  // Only one attack can be running: reopening an old one while another runs would hide it from Today and count every day since.
  const otherRunning = ongoing(d.entries.filter(x => x.id !== e.id));

  const del = async () => {
    if (await confirm('Delete this entry?', 'You can undo this for a few seconds on the Today screen.', 'Delete')) {
      if (removeEntry(e.id, e, doses)) router.back();
      else notify("Couldn't delete this entry", 'The entry changed or a save is still pending. Try again.');
    }
  };

  const addNewMedicine = () => {
    const name = newMed.trim();
    if (!name) return;
    // One group: the new medicine and its first dose are saved together or not at all (re-read #1).
    together(() => { const m = saveMedicine({ name }); addDose(m.id, e.id, doseTime(e)); });
    setNewMed('');
    setAdding(false);
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <View style={st.top}>
        <Text style={st.title} accessibilityRole="header" maxFontSizeMultiplier={HEADING_MAX}>{isAttack ? 'Headache' : `Daily rating, ${fmtDay(entryDayMs(e))}`}</Text>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Done" hitSlop={10} style={st.done}>
          <Text style={st.doneText}>Done</Text>
        </Pressable>
      </View>
      <Muted>Changes save as you make them.</Muted>

      {isAttack && (
        <Card>
          {guess && (
            <>
              <Body style={{ fontWeight: '600' }}>Time not known</Body>
              <Muted>The times below are Dimroom's guess. Set the real ones if you remember them. If you don't, leave them: the day still counts, and your report says the time is not known.</Muted>
            </>
          )}
          <TimeField label="Started" value={e.startAt} max={e.endAt ?? now} onChange={ms => setTimes(e.id, { startAt: Math.min(ms, e.endAt ?? now) }, guessOnOpen)} />
          {e.endAt === null ? (
            <>
              <Muted>Still going · {duration(now - e.startAt)} so far</Muted>
              <Button label="It stopped just now" onPress={() => stopHeadache(e.id)} />
            </>
          ) : (
            <>
              <TimeField label="Ended" value={e.endAt} min={e.startAt} max={Math.max(now, e.endAt)} onChange={ms => setTimes(e.id, { endAt: Math.max(ms, e.startAt) })} />
              {guess ? <Button label="These times are right" kind="quiet" onPress={() => setTimes(e.id, { day: null })} />
                : <Muted>Lasted {duration(e.endAt - e.startAt)}</Muted>}
              {/* Not on a guess: one still going would count from a start nobody gave. Setting the start brings it back. */}
              {!otherRunning && !guess && (
                <Pressable onPress={() => updateEntry(e.id, { endAt: null })} accessibilityRole="button" hitSlop={8}>
                  <Text style={st.link}>It hasn't stopped yet</Text>
                </Pressable>
              )}
            </>
          )}
        </Card>
      )}

      <H2>{isAttack ? 'How bad, at worst' : 'How was the day'}</H2>
      <Chips>
        {(isAttack ? [1, 2, 3] : [0, 1, 2, 3]).map(s => (
          <Chip key={s} flex label={SEV_NAME[s]} on={e.severity === s} bg={SEV[s]} color={SEV_TEXT[s]} onPress={() => updateEntry(e.id, { severity: s })} />
        ))}
      </Chips>

      <H2>Medicine taken</H2>
      {doses.map(x => {
        const med = d.medicines.find(m => m.id === x.medicineId);
        return (
          <Card key={x.id}>
            <View style={st.doseHead}>
              <Body style={{ fontWeight: '600', flexShrink: 1 }}>{med ? medName(med) : 'Medicine'}</Body>
              <Pressable onPress={() => removeDose(x.id, x)} accessibilityRole="button" accessibilityLabel={`Remove ${med ? medName(med) : 'medicine'}`} hitSlop={8}>
                <Text style={st.link}>Remove</Text>
              </Pressable>
            </View>
            <TimeField label="Taken" value={x.takenAt} max={Math.max(now, x.takenAt)} onChange={ms => updateDose(x.id, { takenAt: ms })} />
            {doseTimeIsGuess(x, e) && <Muted>Time not known</Muted>}
            <Chips>
              {(['good', 'partial', 'none'] as Relief[]).map(r => (
                <Chip key={r} flex label={RELIEF_NAME[r!]} on={x.relief === r} onPress={() => updateDose(x.id, { relief: x.relief === r ? null : r })} />
              ))}
            </Chips>
          </Card>
        );
      })}
      {adding ? (
        <Card>
          {meds.length > 0 && (
            <Chips>
              {meds.map(m => <Chip key={m.id} label={medName(m)} on={false} onPress={() => { addDose(m.id, e.id, doseTime(e)); setAdding(false); }} />)}
            </Chips>
          )}
          <Field placeholder={meds.length ? 'Or a new medicine' : 'Medicine name, e.g. Ibuprofen'} value={newMed} onChangeText={setNewMed}
            onSubmitEditing={addNewMedicine} returnKeyType="done" autoFocus={meds.length === 0} />
          {newMed.trim() ? <Button label={`Add ${newMed.trim()}`} onPress={addNewMedicine} /> : <Button label="Cancel" kind="quiet" onPress={() => setAdding(false)} />}
        </Card>
      ) : (
        <Button label={doses.length ? 'Add another medicine' : 'Add medicine taken'} kind="quiet" onPress={() => setAdding(true)} />
      )}

      <H2>Symptoms</H2>
      <Chips>{tagsOf('symptom').map(t => <Chip key={t.id} label={tagName(t)} on={e.tags.includes(t.id)} onPress={() => toggleTag(e.id, t.id)} />)}</Chips>

      <H2>Possible triggers</H2>
      <Chips>{tagsOf('trigger').map(t => <Chip key={t.id} label={trigName(t)} on={e.tags.includes(t.id)} onPress={() => toggleTag(e.id, t.id)} />)}</Chips>

      <H2>Notes</H2>
      <Field testID="entry-notes" multiline placeholder="Anything you want to remember" value={e.notes} onChangeText={notes => updateEntry(e.id, { notes })} />

      <View style={{ marginTop: 12 }}><Button label="Delete entry" kind="danger" onPress={del} /></View>
    </Screen>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 12 },
  title: { fontFamily: F.serif, fontSize: 26, lineHeight: 32, fontWeight: '600', color: C.text, flexShrink: 1 },
  done: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, flexShrink: 0 },
  doneText: { fontFamily: F.sans, fontSize: 17, lineHeight: 22, fontWeight: '600', color: C.text },
  link: { fontFamily: F.sans, fontSize: 16, lineHeight: 21, color: C.muted, textDecorationLine: 'underline', paddingVertical: 6 },
  doseHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
});
