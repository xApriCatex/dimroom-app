// The time zone is set in jest.global-setup.js (rule 42h).
// Apple's rating prompt is native: in tests it is never available, so nothing is asked unless a test mocks it.
jest.mock('expo-store-review', () => ({ isAvailableAsync: async () => false, requestReview: async () => {} }));
