# Dimroom

A calm migraine and headache diary for iPhone (Expo, React Native). It records what the person enters and lays it out
clearly; it never diagnoses. Everything stays on the phone (SQLite); Dimroom Plus is an App Store subscription.

- What the app does and why: [SPEC.md](SPEC.md)
- Checks to run on a real phone before a release: [PHONE-CHECKLIST.md](PHONE-CHECKLIST.md)

## Scripts

```bash
npm install          # install dependencies
npm start            # Expo dev server (expo start)
npm run ios          # open in the iOS simulator
npm run android      # open on Android (not a shipped platform)
npm run web          # browser preview (diary kept in the browser's storage)
npm test             # jest unit and screen tests
npm run typecheck    # tsc --noEmit
npm run lint         # expo lint
```

Store builds go through EAS (`eas.json`: development, preview, production profiles).
