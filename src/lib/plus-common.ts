// Shared between the phone (plus.native.ts) and the browser preview (plus.ts).

/** Yearly first: it is the plan the paywall leads with. */
export const SITE = 'https://xapricatex.github.io/dimroom/';
export const SKUS =['app.dimroom.plus.yearly', 'app.dimroom.plus.monthly'];

export type PlusState = {
  /** open: no store here (browser preview, Expo Go), so everything is unlocked. */
  status: 'checking' | 'free' | 'plus' | 'open';
  offers: { id: string; price: string }[];
  loadingOffers: boolean;
  busy: boolean;
  waiting?: boolean;
  /** Prices or a purchase could not get through. */
  error: string | null;
  /** The subscription itself could not be checked, kept apart from price errors so loading prices never clears it. */
  checkError: string | null;
};

export const CHECK_FAILED = "Couldn't check your subscription with the App Store. If you already subscribe, Plus comes back once it can be checked.";

export const PERIOD: Record<string, string> = { 'app.dimroom.plus.yearly': 'a year', 'app.dimroom.plus.monthly': 'a month' };
