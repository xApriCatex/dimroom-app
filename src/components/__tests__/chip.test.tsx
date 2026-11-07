// A chip says whether it is chosen in a way every platform reads, the web preview included
// (accessibilityState alone was dropped on the web, so a screen reader there could not tell which severity was picked).
import { chipA11y } from '../ui';

jest.mock('@/lib/store', () => ({ getData: () => ({ settings: { haptics: false } }) }));

test('fix: a chosen chip carries aria-checked, an unchosen one says false', () => {
  expect(chipA11y('Moderate', true)).toMatchObject({ accessibilityRole: 'checkbox', accessibilityLabel: 'Moderate', 'aria-checked': true, accessibilityState: { checked: true } });
  expect(chipA11y('Mild', false)['aria-checked']).toBe(false);
});
