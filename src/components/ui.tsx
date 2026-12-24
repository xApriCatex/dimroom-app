// Shared building blocks. Text grows with the phone's text size (Dynamic Type); buttons grow with it.
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, type TextInputProps, type TextProps, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { notify } from '@/components/confirm';
import { useCleanupStatus } from '@/lib/cleanup-status';
import { SHAKY_MS } from '@/lib/model';
import { finishCleanup } from '@/lib/share';
import { getData, retryPending, retryRead, useSavingIsOff, useUnsaved } from '@/lib/store';
import { C, F, S } from '@/theme';

/** True at the phone's accessibility text sizes (1 is the default; the largest is past 3). Side-by-side layouts stack when true. */
export function useBigText() {
  const { fontScale } = useWindowDimensions();
  // The browser preview has no text-size setting; tools/bigtext.js sets this key to check these layouts.
  if (Platform.OS === 'web') { try { if (localStorage.getItem('dimroom.bigtext') === '1') return true; } catch {} }
  return fontScale >= 1.35;
}

/** Headings stop growing at this multiple so a word still fits on a line; body text and buttons grow fully. */
export const HEADING_MAX = 1.6;

/** False for a moment after something appears, so the second half of a shaky double tap does not press the button that has
 *  just taken the place of the one tapped. */
export function useSettled() {
  const since = useRef(Infinity);
  useEffect(() => { since.current = performance.now(); }, []);
  return () => performance.now() - since.current >= SHAKY_MS;
}

/** One short, consistent tap on save (switchable in Settings). */
export function tap() {
  if (Platform.OS !== 'web' && getData().settings.haptics) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export function Screen({ children, edges = ['top', 'left', 'right'] }: { children: ReactNode; edges?: ('top' | 'left' | 'right' | 'bottom')[] }) {
  return (
    <SafeAreaView style={st.screen} edges={edges}>
      {/* Robot run 46111219654: without this the keyboard covered the Notes box, so a note was typed out of sight. */}
      <ScrollView contentInsetAdjustmentBehavior="automatic" automaticallyAdjustKeyboardInsets contentContainerStyle={st.scroll} keyboardShouldPersistTaps="handled"><SaveWarning />{children}</ScrollView>
    </SafeAreaView>
  );
}

export function SaveWarning() {
  const count = useUnsaved().size;
  const off = useSavingIsOff();
  const cleanup = useCleanupStatus();
  const failed = count > 0;
  const cleanupMessage = cleanup === 'waiting' ? 'Dimroom is still clearing old copies on this phone.' : "Dimroom couldn't clear all of its old copies on this phone.";
  const showCleanup = !failed && (cleanup === 'failed' || (!off && cleanup === 'waiting'));
  useEffect(() => {
    if (failed && Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility("A change is not saved yet: this phone's storage refused it. Dimroom keeps trying.");
  }, [failed]);
  useEffect(() => {
    if (showCleanup && Platform.OS !== 'android') AccessibilityInfo.announceForAccessibility(cleanupMessage);
  }, [showCleanup, cleanupMessage]);
  if (!failed && !off && cleanup === 'idle') return null;
  const again = () => {
    if (off && !retryRead()) notify("Still couldn't open your diary", "Dimroom still can't read it from this phone's storage. Nothing has been written over it. Close Dimroom and open it again, or restart the phone.");
    else if (retryPending() && cleanup !== 'idle') void finishCleanup();
  };
  return (
    <Card>
      {failed ? (
        // no-announce: the effect speaks the save warning once without reading a count that can change.
        <Muted style={{ color: C.text }} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {count === 1 ? '1 change is' : `${count} changes are`} not saved yet: this phone's storage refused it. Dimroom keeps trying. Freeing some space on the phone helps.
        </Muted>
      ) : showCleanup ? (
        <Muted accessibilityRole="alert" accessibilityLiveRegion="polite">{cleanupMessage}</Muted>
      ) : (
        <>
          <Body accessibilityRole="alert">Couldn't open your diary</Body>
          <Muted>Dimroom couldn't read your diary from this phone's storage, so it isn't saving anything, to keep from writing over it.</Muted>
        </>
      )}
      <Button label={failed ? 'Try saving again' : 'Try again'} kind="quiet" onPress={again} />
    </Card>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={st.title} accessibilityRole="header" maxFontSizeMultiplier={HEADING_MAX}>{children}</Text>;
}

export function H2({ children }: { children: ReactNode }) {
  return <Text style={st.h2} accessibilityRole="header" maxFontSizeMultiplier={HEADING_MAX}>{children}</Text>;
}

export function Body({ style, ...p }: TextProps) {
  return <Text {...p} style={[st.body, style]} />;
}

export function Muted({ style, ...p }: TextProps) {
  return <Text {...p} style={[st.muted, style]} />;
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[st.card, style]}>{children}</View>;
}

type A11yState = { busy?: boolean; disabled?: boolean; selected?: boolean; expanded?: boolean };
/** State a screen reader announces, set both ways: accessibilityState for the phone and the matching aria-* prop,
 *  because the web preview ignores accessibilityState (rule 40v). Only the keys given are set. */
export function stateA11y(s: A11yState) {
  const out: Record<string, unknown> = { accessibilityState: s };
  for (const k of ['busy', 'disabled', 'selected', 'expanded'] as const) if (s[k] !== undefined) out[`aria-${k}`] = s[k];
  return out as { accessibilityState: A11yState } & { [K in keyof A11yState as `aria-${K}`]?: boolean };
}

/** `onPress` returns false for a tap it ignored, such as the second half of a shaky double tap: that one does not buzz. */
type BtnProps = { label: string; onPress: () => void | false | Promise<void>; kind?: 'primary' | 'quiet' | 'danger'; big?: boolean; hint?: string; bg?: string; color?: string; busy?: boolean };

export function Button({ label, onPress, kind = 'primary', big, hint, bg, color, busy }: BtnProps) {
  return (
    <Pressable
      onPress={() => { if (onPress() !== false) tap(); }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      {...(busy !== undefined ? stateA11y({ busy }) : null)}
      style={({ pressed }) => [
        st.btn, big && st.btnBig,
        kind === 'primary' ? st.btnPrimary : st.btnQuiet,
        bg ? { backgroundColor: bg, borderColor: bg } : null,
        pressed && { transform: [{ scale: 0.97 }] },
      ]}>
      <Text style={[st.btnText, big && st.btnTextBig, kind !== 'primary' && { color: kind === 'danger' ? C.danger : C.text }, color ? { color } : null]}>{label}</Text>
    </Pressable>
  );
}

/** What a screen reader hears for a chip. aria-checked as well as accessibilityState: the web drops the latter. */
export const chipA11y = (label: string, on: boolean) =>
  ({ accessibilityRole: 'checkbox', accessibilityState: { checked: on }, 'aria-checked': on, accessibilityLabel: label }) as const;

/** A choice that can be on or off (severity, symptom, trigger, relief). */
// flex: equal widths in one row; the label shrinks a little rather than break a word. At large text sizes the chips wrap to new lines instead.
export function Chip({ label, on, onPress, bg, color, flex }: { label: string; on: boolean; onPress: () => void; bg?: string; color?: string; flex?: boolean }) {
  const big = useBigText();
  return (
    <Pressable
      onPress={() => { tap(); onPress(); }}
      {...chipA11y(label, on)}
      style={({ pressed }) => [st.chip, flex && (big ? { flexGrow: 1 } : st.chipFlex), on && { backgroundColor: bg ?? C.accent, borderColor: bg ?? C.accent }, pressed && { transform: [{ scale: 0.97 }] }]}>
      <Text style={[st.chipText, on && { color: color ?? C.accentText }]} numberOfLines={flex && !big ? 1 : undefined} adjustsFontSizeToFit={flex && !big} minimumFontScale={0.75}>{label}</Text>
    </Pressable>
  );
}

export function Chips({ children }: { children: ReactNode }) {
  return <View style={st.chips}>{children}</View>;
}

/** A row of big numbers with labels (month and report totals). At large text sizes each one gets its own line. */
export function Stats({ items }: { items: [number | string, string][] }) {
  const big = useBigText();
  return (
    <View style={[st.stats, big && { flexDirection: 'column' }]}>
      {items.map(([n, label]) => (
        <Card key={label} style={big ? st.statBig : st.stat}>
          <Text style={st.num} maxFontSizeMultiplier={HEADING_MAX}>{n}</Text>
          <Muted style={{ flexShrink: 1 }}>{label}</Muted>
        </Card>
      ))}
    </View>
  );
}

/** A tappable settings-style row with an optional value on the right. */
export function Row({ label, value, onPress, danger }: { label: string; value?: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label}
      style={({ pressed }) => [st.row, pressed && { backgroundColor: C.cardHigh }]}>
      <Text style={[st.rowText, danger && { color: C.danger }]}>{label}</Text>
      <Text style={st.rowValue}>{value ?? '›'}</Text>
    </Pressable>
  );
}

export function SwitchRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={st.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={st.rowText}>{label}</Text>
        {hint ? <Muted>{hint}</Muted> : null}
      </View>
      <Switch value={value} onValueChange={v => { tap(); onChange(v); }} trackColor={{ true: C.accentOn, false: C.line }} thumbColor={C.text}
        accessibilityLabel={label} />
    </View>
  );
}

export function Field(p: TextInputProps) {
  return <TextInput placeholderTextColor={C.faint} keyboardAppearance="dark" {...p} style={[st.field, p.multiline && { minHeight: 96, textAlignVertical: 'top' }, p.style]} />;
}

/** A rename box. It saves as you type, but a blank name or one already on the list is never saved; leaving the box
 *  shows the saved name again. `taken` says whether another item already has the name. */
export function NameField({ saved, save, taken, label }: { saved: string; save: (name: string) => void; taken: (name: string) => boolean; label: string }) {
  const [text, setText] = useState(saved);
  const clash = !!text.trim() && taken(text);
  return (
    <View style={{ gap: 4 }}>
      <Field value={text} accessibilityLabel={label} onBlur={() => setText(saved)}
        onChangeText={t => { setText(t); if (t.trim() && !taken(t)) save(t.trim()); }} />
      {clash ? <Muted>That name is already on the list, so the old name is kept.</Muted> : null}
    </View>
  );
}

/** What a junk or stale link opens: a plain message and a way back, never a half-working screen. */
export function NotFound({ message }: { message: string }) {
  return (
    <Screen>
      <Muted>{message}</Muted>
      <Button label="Go back" kind="quiet" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
    </Screen>
  );
}

export function Group({ children }: { children: ReactNode }) {
  return <View style={st.group}>{children}</View>;
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  scroll: { padding: S.m, paddingBottom: 140, gap: S.m, maxWidth: 640, width: '100%', alignSelf: 'center' },
  title: { fontFamily: F.serif, fontSize: 32, lineHeight: 40, fontWeight: '600', color: C.text, marginTop: S.s },
  h2: { fontFamily: F.serif, fontSize: 21, lineHeight: 27, fontWeight: '600', color: C.text, marginTop: S.s },
  body: { fontFamily: F.sans, fontSize: 17, lineHeight: 24, color: C.text },
  muted: { fontFamily: F.sans, fontSize: 15, lineHeight: 21, color: C.muted },
  card: { backgroundColor: C.card, borderRadius: 16, padding: S.m, gap: S.s, borderWidth: 1, borderColor: C.line },
  btn: { minHeight: 48, borderRadius: 14, paddingHorizontal: S.m, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  btnBig: { minHeight: 72, borderRadius: 18 },
  btnPrimary: { backgroundColor: C.accent, borderColor: C.accent },
  btnQuiet: { backgroundColor: 'transparent', borderColor: C.line },
  btnText: { fontFamily: F.sans, fontSize: 17, lineHeight: 22, fontWeight: '600', color: C.accentText, textAlign: 'center' },
  btnTextBig: { fontSize: 20, lineHeight: 26 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  chipFlex: { flex: 1, paddingHorizontal: 8 },
  chipText: { fontFamily: F.sans, fontSize: 16, lineHeight: 21, fontWeight: '600', color: C.muted, textAlign: 'center' },
  stats: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, gap: 2, paddingHorizontal: 12 },
  statBig: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  num: { fontFamily: F.serif, fontSize: 32, lineHeight: 40, fontWeight: '600', color: C.text, fontVariant: ['tabular-nums'] },
  group: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: S.m,
    paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  rowText: { fontFamily: F.sans, fontSize: 17, lineHeight: 23, color: C.text, flexShrink: 1 },
  rowValue: { fontFamily: F.sans, fontSize: 16, lineHeight: 21, color: C.muted },
  field: { fontFamily: F.sans, fontSize: 17, lineHeight: 22, color: C.text, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 12,
    paddingHorizontal: 14, paddingVertical: 12 },
});
