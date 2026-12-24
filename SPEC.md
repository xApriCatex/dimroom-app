# Dimroom v1 spec

The product the pilot builds. Written 2026-10-03 from the review mining (`reports/dossier/migraine-tracker-findings.md`,
`headache-diary-findings.md`, `chronic-conditions-findings.md`) and the gap verdict. Build method: `PLAYBOOK-build.md`.
Paid steps (demand test ads, Apple account, domain) are parked until the app proves itself (owner, 2026-10-03).

## What it is
A calm migraine and headache diary for iPhone. It records what the user enters and lays it out clearly. It never diagnoses,
predicts, detects or gives treatment advice.

## Principles (each answers a cluster of 1-2 star reviews)
1. **Usable mid-attack.** Logging is two taps from opening the app; big targets, dim screen, no bright flashes, no clutter.
   (Too complex mid-attack: 13 reviews; tiny text: 4.)
2. **Nothing the user entered is ever locked.** History, calendar and export are free forever. (Paywalled history: 35.)
3. **Entries bend to real headaches.** Add to an ongoing attack, end it later, backdate, edit, span many days, or rate a whole
   day when there is no "attack". (Entry limits: 15; constant symptoms: 6.)
4. **No account, data on the phone, plain export.** (Forced account: 10; data lost: 14.)
5. **Quiet.** No notifications the user did not ask for, no rating nags, no streaks, no "migraine-free for X days".
6. **Small and solid.** Few screens, nothing that can crash. (Crashes and lost entries: 28.)

## v1 scope
In:
- Log an attack: severity in one tap (Mild, Moderate, Severe), start time saved at once.
- Ongoing attack: add details any time, "My headache has stopped" sets the end time, severity can change.
- Details: medicines taken (time, relief: good, partial, none), symptoms, possible triggers, notes. All optional.
- Edit and backdate any entry; delete with undo.
- Daily mode (for chronic and constant headache): rate today in one tap (None, Mild, Moderate, Severe). Works alongside attacks.
- Medicines: the user's list with an optional monthly limit in days, entered by the user ("days a month your doctor said").
  The app shows days used this month against that limit. It never calculates doses or says what is safe.
- Calendar: month grid shaded by worst severity per day, a dot for medicine days; tap a day for its entries; add past entries.
- This month at a glance: headache days, severe days, medicine days against each limit.
- Doctor report: PDF for the last 1, 3 or 6 months, same layout as `landing/site/sample-report.pdf`, with the user's notes
  for the appointment; share or print.
- CSV export of everything (free).
- Settings: medicines, symptom and trigger lists (add, rename, hide), daily mode on/off, haptics on/off, export, backup file
  (save and restore through the share sheet), delete all data, privacy, about.
- First run: "I have a headache now" goes straight to "How bad is it?" and saves it running, with no questions first. Otherwise one
  question ("Do you get attacks, a daily headache, or both?") sets the mode; optional "add your medicines". Skippable.
- An empty Today offers "Add a past headache" (which day, how bad), as does a past day on the Calendar. Its time, 12:00 to 14:00, is
  Dimroom's guess and stays marked as one until the person sets the times or says they are right. Until then every page, list, the PDF and
  the spreadsheet say the time is not known, and no length counts it; the day itself counts. Leaving it is fine: nothing asks again.
- After "My headache has stopped", Today says it is saved and how long it lasted, with one tap to put the time right or take it back.
- Apple's rating prompt, once at the first real headache written down as over and once at the tenth, back on Today with everything saved
  (`src/lib/rate.ts`). Real = five minutes or longer, with times the person gave. Never on opening, mid-headache or after a failed save.
- Days a month only once the diary covers 28 days in the period; before that the Report tab and the PDF show plain counts.

Later (needs a development build or the paid Apple account; see `PLAYBOOK-build.md`):
- Home-screen and Lock Screen widget, Control Center control, app-icon quick action ("Log a headache" without opening the app).
- Dimroom Plus subscription and paywall (report, daily mode, medicine limits, patterns). Until then every feature is unlocked.
- Reminders the user turns on; Apple Health cycle data; Apple Watch; Android.
- Patterns over months (triggers, times of day, cycle).

Out (never): an iCloud sync or iCloud backup feature of Dimroom's own (App Review 5.1.3(ii) may forbid health data in iCloud; the backup file replaces it; the phone's own device backup may still include the diary, as Settings and the privacy page say), weather or pressure forecasts, attack prediction, diagnosis, automatic sleep tracking, community or social features.

## Screens
1. **Today** (home)
   - No attack running: a large **Log a headache** button. In daily mode, above it: "How's today?" with four buttons.
   - Attack running: a card "Headache saved · still going" (start time, how long so far) with **My headache has stopped** and **Add details**. Never "It's over": owners read it as a confirm button (phone test 2026-10-04).
   - Below: this month at a glance, then the last few entries.
2. **Log sheet:** three large buttons (Mild, Moderate, Severe). Tapping one saves and closes, with a light haptic and a quiet
   "Saved. Add details?" line that disappears by itself.
3. **Entry** (add or edit): start, end or "still going", severity, medicines (+ add dose), symptoms and triggers as tappable
   chips, notes, delete. Every field optional; saves as you go.
4. **Calendar:** month grid, swipe between months, tap a day to see or add entries.
5. **Report:** period picker, appointment notes, preview, Share PDF.
6. **Settings:** as listed above.
Navigation: three tabs (Today, Calendar, Report) plus a settings button on Today.

## Data (stored on the phone in SQLite)
- `entry`: id, kind (attack | day), start_at, end_at (empty while ongoing), severity (1-3 for attacks, 0-3 for days),
  day (date: the day a daily rating is for; on a headache, the day the person chose while its times are still Dimroom's guess, empty once
  settled), notes, created_at, updated_at.
- `medicine`: id, name, monthly_limit_days (optional), hidden.
- `dose`: id, entry_id (optional), medicine_id, taken_at, relief (good | partial | none | empty).
- `tag`: id, type (symptom | trigger), label, hidden. Seeded: light, sound, nausea, aura, vomiting, neck pain, dizziness;
  poor sleep, period, missed meal, stress, alcohol, weather, screen time, dehydration.
- `entry_tag`: entry_id, tag_id.
- A headache day = any day an attack touches, or a daily rating above None. Severity of a day = the worst on that day.

## Look and feel
- Dark only (no appearance switch; HIG discourages one, and it suits light-sensitive users): near-black background (#16181c), warm off-white text, one muted blue accent (#33405c), the landing page's
  serif for headings. No pure white areas, no flashes, no bouncy animations; honour Reduce Motion.
- Tap targets at least 56 points for the logging buttons, 44 elsewhere. Dynamic Type supported. VoiceOver labels on every control.
- Copy: short, plain, kind. "Log", "record", "share with your doctor". Never "detect", "predict", "diagnose", "treat".

## Acceptance checks (each becomes a test)
1. From a fresh install, opening the app and tapping Log a headache then Severe saves an attack with the current time: 2 taps.
2. While an attack runs, Today shows it; "My headache has stopped" sets end_at; adding a dose later attaches to that attack.
3. An attack from 22:00 to 03:00 the next day counts as a headache on both days.
4. An entry can be backdated to any past date and edited after saving; delete can be undone.
5. In daily mode, one tap rates today; tapping another rating replaces it.
6. Medicine days this month = distinct days with at least one dose of that medicine; shown against the user's limit, no other judgement.
7. The calendar shades each day by its worst severity and marks medicine days.
8. The PDF report for a period matches the sample's sections and numbers computed from the data.
9. CSV export contains every entry, dose and tag, and opens in Excel.
10. With 3 years of daily data the app opens and scrolls without visible delay.
11. Nothing leaves the phone: no network calls in v1 apart from what Expo needs in development.

## Build order (validate one unit before fanning out)
Slice 1, shown to the owner before anything else: Log an attack, see it on Today, end it, see it on the calendar.
Then: entry details and edit, medicines and limits, daily mode, report, export, settings, first run, polish.
