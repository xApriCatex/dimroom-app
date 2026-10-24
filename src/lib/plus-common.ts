// Shared between the phone (plus.native.ts) and the browser preview (plus.ts).

/** Yearly first: it is the plan the paywall leads with. */
export const SITE = 'https://xapricatex.github.io/dimroom/';
export const SKUS =['app.dimroom.plus.yearly', 'app.dimroom.plus.monthly'];

export type PlusState = {
  /** open: no store here (browser preview, Expo Go), so everything is unlocked. */
  status: 'checking' | 'free' | 'plus' | 'open';
  offers: { id: string; price: string }[];
  busy: boolean;
  error: string | null;
};

export const PERIOD: Record<string, string> = { 'app.dimroom.plus.yearly': 'a year', 'app.dimroom.plus.monthly': 'a month' };
