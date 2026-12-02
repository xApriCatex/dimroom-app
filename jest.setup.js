// The time zone is set in jest.global-setup.js (rule 42h).
// Apple's rating prompt is native: in tests it is never available, so nothing is asked unless a test mocks it.
jest.mock('expo-store-review', () => ({ isAvailableAsync: async () => false, requestReview: async () => {} }));
// React Native's test stand-in has no app state; on a phone the app is in front while a test's taps happen (rule 43l).
// A test that needs the app in the background replaces this with jest.replaceProperty.
require('react-native').AppState.currentState = 'active';
// Tests that use the browser diary get real write/refusal semantics without touching the browser or the phone.
if (!globalThis.localStorage) {
  const values = new Map();
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); },
    clear: () => values.clear(),
  };
}
