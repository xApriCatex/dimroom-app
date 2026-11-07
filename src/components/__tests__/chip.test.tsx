// A chip says whether it is chosen in a way every platform reads, the web preview included
// (accessibilityState alone was dropped on the web, so a screen reader there could not tell which severity was picked).
import { render } from '@testing-library/react-native';
import { Chip } from '../ui';

jest.mock('@/lib/store', () => ({ useData: () => ({ settings: { haptics: false } }), getData: () => ({ settings: { haptics: false } }) }));

test('fix: a chosen chip carries aria-checked, an unchosen one says false', () => {
  const screen = render(<><Chip label="Moderate" on onPress={() => {}} /><Chip label="Mild" on={false} onPress={() => {}} /></>);
  expect(screen.getByLabelText('Moderate').props['aria-checked']).toBe(true);
  expect(screen.getByLabelText('Mild').props['aria-checked']).toBe(false);
});
