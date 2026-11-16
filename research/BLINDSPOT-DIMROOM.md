# Blind-spot passes: Dimroom (B1-B12 of PLAYBOOK-blindspots.md, rules 42b/42c/42f/42h/42i/42j)

Run 2026-11-16 on the code after 1.0 build 6 (waiting for App Review). Fixes ship in 1.0.1.
Every fix below has a test that was run with the fix taken out again by script (then restored) and failed.

| Pass | Result | Proof |
|---|---|---|
| B1 dev shortcuts in the store build | Fixed: a release build whose purchase module failed to load unlocked Plus for free (the Expo Go testing shortcut was not gated on `__DEV__`), and Restore said "restored". Now a release build shows the free plan with a "store not reachable" message; only development builds unlock | `plus.native.ts`, `release-build.test.ts` ("a release build that cannot load the store module does not unlock Plus" fails without the fix) |
| B2 secrets in public places | Clean: source, built web bundle and full git history of dimroom, dimroom-site and dimroom-store scanned for keys, `.p8`, tokens; `.secrets/` is git-ignored and never committed | history scan 2026-11-16 |
| B3 tests that cannot fail | Stryker (strict config) on model, report, backup, rate and Plus purchase code. First run 71.7% (904 of 1,260). Purchase flows (buy, cancel, Apple errors, Manage, coming back to the app) had no test at all; report, backup and limit maths had wide gaps. 72 tests added; rerun result and per-survivor verdicts below | `mutants.test.ts`, `mutants-plus.test.ts`, `mutants-rate.test.ts`, `reports/mutation/strict.json` |
| B4 / 42c upgrade from the live version | Pass: a diary file written by build 6's own storage code opens in this version with nothing lost | `native-db.test.ts` ("rule 42c: a diary written by build 6 ...") |
| B5 release-only behaviour | Not run: needs the robot run on the compiled app on a phone | |
| B6 purchases as the reviewer sees them | Read-only App Store Connect check: both Plus products in review, priced in 175 territories; app on sale in 148 of 175 (EU left out on purpose, trader status). Subscription localizations still read PREPARE_FOR_SUBMISSION: flagged to the director | GET-only ASC read, 2026-11-16 |
| B7 other countries' phones | Fixed: the medicine monthly-limit field rejected numbers typed with the phone's own digits (Arabic, Persian, Devanagari, Bengali, full-width), so the limit silently stayed empty | `model.ts parseLimit`, `limit-field.test.ts` (fails without the fix) |
| B8 clock and time zone | No fault: clock moved back three days and forward past midnight during a running attack; tests added | `clock-moves.test.ts` |
| B9 / 42j scale | Pass: ten years of a heavy diary on a PC: open 31 ms, calendar 141 ms, report 21 ms, CSV 225 ms, backup 33 ms, one more entry 14 ms | `scale-real.test.ts` |
| B10 what the owner never looks at | Every site and listing link returns 200 except ico.org.uk (403 to scripts; opens in a browser). Support mailbox not read (owner sign-in) | link check 2026-11-16 |
| B11 words vs. code | Privacy page and home page claims traced to code; wording fixed where the page promised more than the code did (deleted entries now really leave the storage file, see 42i) | `dimroom-site/privacy.html`, `dimroom-site/index.html` |
| B12 outside oracle | n/a: Dimroom has no money or tax maths | |
| 42b storage writes really land | Pass: the native storage layer (never run by any test before) now runs against real SQLite; a new phone gets every table and put/putSetting/del change the file | `native-db.test.ts` |
| 42f mutation config | Pass: the strict config runs every test for every mutant (`enableFindRelatedTests: false`, coverage analysis off), so tests that load modules in isolation still count | `stryker.strict.conf.json` |
| 42h other time zones | Fixed: the test setup's time zone never reached the tests (set inside the test sandbox, after the clock library loaded), so every "UK time" test silently ran in the PC's zone. Zone now set before jest starts. Full suite passes in Pacific/Kiritimati, Pacific/Pago_Pago, America/St_Johns and Australia/Lord_Howe (UK-only tests skipped there) | `jest.global-setup.js`, `test-zone.test.ts` ("this run really is in the zone the setup chose" fails without the fix) |
| 42i Delete everything | Fixed, two faults: (1) deleted diary text stayed readable inside the storage file; secure delete and a log checkpoint now wipe it; (2) a PDF report still being made when Delete everything was tapped was then shared, with the deleted diary in it; now deleted unshared. Also held a locked/unfinished launch read across the wipe: the wipe wins | `db.native.ts`, `share.native.ts`, `native-db.test.ts` (both "rule 42i" tests fail without the fix), `share-native.test.ts` ("a report finished after Delete everything is deleted and never shared" fails without the fix) |

B3 rerun: PENDING

Not proven: B5 (robot run on a real phone); secure delete on a real iPhone's SQLite build (proven on node's SQLite only); App Store Connect agreements and the sandbox paywall; subscription localizations still PREPARE_FOR_SUBMISSION; support mailbox unread; ico.org.uk link checked by hand only.
New rule kinds (reported to the director, not written into APP-CHECKLIST.md): a test time zone set where it cannot take effect; a dev-only fallback for a missing native module reaching the store build; deleted user text left readable in a SQLite file; an async export finishing after Delete everything and still being shared; number fields that refuse the phone's own digits; a native storage layer no test runs; purchase flows with no test at all.
Codex reads: PENDING
