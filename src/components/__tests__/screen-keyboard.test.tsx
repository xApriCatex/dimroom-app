// Robot run 46111219654: on the entry screen the keyboard opened over the Notes box, so the note was typed out of sight
// and the next tap meant for the heading above landed on the keyboard (a stray "T" saved in the note). Every screen
// scrolls what is being typed into view above the keyboard.
import { render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { Screen } from '../ui';

jest.mock('@/lib/store', () => ({ getData: () => ({ settings: { haptics: false } }), useUnsaved: () => new Set(), useSavingIsOff: () => false }));

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
const scrolls = (n: Node | string | null): Node[] => !n || typeof n === 'string' ? []
  : [...(n.type === 'RCTScrollView' ? [n] : []), ...(n.children ?? []).flatMap(scrolls)];

test('robot run: every screen keeps the field being typed in above the keyboard', async () => {
  const view = await render(<Screen><Text>Notes</Text></Screen>);
  const [scroll] = scrolls(view.toJSON() as Node);
  expect(scroll.props.automaticallyAdjustKeyboardInsets).toBe(true);
  expect(scroll.props.keyboardShouldPersistTaps).toBe('handled');
});
