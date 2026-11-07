// A chip says whether it is chosen in a way every platform reads, the web preview included
// (accessibilityState alone was dropped on the web, so a screen reader there could not tell which severity was picked).
import { chipA11y, stateA11y } from '../ui';

jest.mock('@/lib/store', () => ({ getData: () => ({ settings: { haptics: false } }) }));

test('fix: a chosen chip carries aria-checked, an unchosen one says false', () => {
  expect(chipA11y('Moderate', true)).toMatchObject({ accessibilityRole: 'checkbox', accessibilityLabel: 'Moderate', 'aria-checked': true, accessibilityState: { checked: true } });
  expect(chipA11y('Mild', false)['aria-checked']).toBe(false);
});

test('rule 40v: every announced state is set both ways, so the web preview reads it too', () => {
  expect(stateA11y({ busy: true })).toEqual({ accessibilityState: { busy: true }, 'aria-busy': true });
  expect(stateA11y({ disabled: false, selected: true })).toEqual({ accessibilityState: { disabled: false, selected: true }, 'aria-disabled': false, 'aria-selected': true });
  expect(stateA11y({ expanded: true })['aria-expanded']).toBe(true);
  expect(Object.keys(stateA11y({ selected: false }))).toEqual(['accessibilityState', 'aria-selected']);
});
