# Blind-spot passes: Dimroom (B1-B12 of PLAYBOOK-blindspots.md, rules 42b/42c/42f/42h/42i/42j)

Run 2026-11-16 on the code after 1.0 build 6 (waiting for App Review). Fixes ship in 1.0.1.
Every fix below has a test that was run with the fix taken out again by script (then restored) and failed.

| Pass | Result | Proof |
|---|---|---|
| B1 dev shortcuts in the store build | Fixed, two faults: (1) a release build whose purchase module failed to load unlocked Plus for free (the Expo Go shortcut was not gated on `__DEV__`) and Restore said "restored"; now a release build shows the free plan with "store not reachable", only development builds unlock. (2) a store module that accepted the first purchase listener but failed on the second left the first one registered, so every retry piled up another listener; the half-registered listener is now removed | `plus.native.ts`, `release-build.test.ts` ("a release build that cannot load the store module does not unlock Plus" and "a store module that takes the purchase listener but fails on the next one does not pile up listeners on each retry" both fail without the fixes) |
| B2 secrets in public places | Clean: source, built web bundle and full git history of dimroom, dimroom-site and dimroom-store scanned for keys, `.p8`, tokens; `.secrets/` is git-ignored and never committed | history scan 2026-11-16 |
| B3 tests that cannot fail | Stryker (strict config) on model, report, backup, rate and Plus purchase code. Run 1: 71.7% (904 of 1,260; 356 survivors). Purchase flows (buy, cancel, Apple errors, Manage, coming back to the app) had no test at all; report, backup and limit maths had wide gaps. 72 tests added against those survivors. Post-fix score: pending rerun (the first strict rerun hung with no progress and was stopped by the director; a rerun with per-test coverage is the director's). Per-survivor verdicts wait on that rerun | `mutants.test.ts`, `mutants-plus.test.ts`, `mutants-rate.test.ts`, `reports/mutation/strict.json` (run 1) |
| B4 / 42c upgrade from the live version | Pass: a diary file written by build 6's own storage code opens in this version with nothing lost (now through the third migration step, the `meta` table) | `native-db.test.ts` ("rule 42c: a diary written by build 6 ...") |
| B5 release-only behaviour | Not run: needs the robot run on the compiled app on a phone | |
| B6 purchases as the reviewer sees them | Read-only App Store Connect check: both Plus products in review, priced in 175 territories; app on sale in 148 of 175 (EU left out on purpose, trader status). Subscription localizations still read PREPARE_FOR_SUBMISSION: flagged to the director | GET-only ASC read, 2026-11-16 |
| B7 other countries' phones | Fixed, two faults in the medicine monthly-limit field: (1) numbers typed with the phone's own digits were refused (only some digit sets were known; now every Unicode 16 decimal digit set, including on the no-Unicode-regex fallback path: Tamil, Kannada, Khmer, Mongolian ...), so the limit silently stayed empty; (2) junk after the number ("10 /", "10 days/x", "10 %", "10 [emoji]") was accepted; now only a number, optionally followed by one word in any script | `model.ts parseLimit`, `limit-field.test.ts` ("Tamil, Kannada, Khmer and Mongolian digits count too", "a number followed by a word in any script counts; followed by symbols or slashes it does not", "... every digit set still works" all fail without the fixes) |
| B8 clock and time zone | No fault: clock moved back three days and forward past midnight during a running attack; tests added | `clock-moves.test.ts` |
| B9 / 42j scale | Pass: ten years of a heavy diary on a PC: open 31 ms, calendar 141 ms, report 21 ms, CSV 225 ms, backup 33 ms, one more entry 14 ms | `scale-real.test.ts` |
| B10 what the owner never looks at | Every site and listing link returns 200 except ico.org.uk (403 to scripts; opens in a browser). Support mailbox not read (owner sign-in) | link check 2026-11-16 |
| B11 words vs. code | Privacy page and home page claims traced to code; wording fixed where the page promised more than the code did (deleted entries now really leave the storage file, see 42i) | `dimroom-site/privacy.html`, `dimroom-site/index.html` |
| B12 outside oracle | n/a: Dimroom has no money or tax maths | |
| 42b storage writes really land | Pass: the native storage layer (never run by any test before) now runs against real SQLite; a new phone gets every table and put/putSetting/del change the file | `native-db.test.ts` |
| 42f mutation config | Pass: the strict config runs every test for every mutant (`enableFindRelatedTests: false`, coverage analysis off), so tests that load modules in isolation still count | `stryker.strict.conf.json` |
| 42h other time zones | Fixed: the test setup's time zone never reached the tests (set inside the test sandbox, after the clock library loaded), so every "UK time" test silently ran in the PC's zone. Zone now set before jest starts. Full suite (289 tests) passes in UK time and in Pacific/Kiritimati, Pacific/Pago_Pago, America/St_Johns and Australia/Lord_Howe (3 UK-only tests skipped there) | `jest.global-setup.js`, `test-zone.test.ts` ("this run really is in the zone the run asked for" fails without the fix) |
| 42i Delete everything | Fixed, several faults: (1) deleted diary text stayed readable inside the storage file; secure delete plus a VACUUM on every wipe, and once at the first 1.0.1 launch (remnants 1.0 left behind, including gaps inside pages still in use, which the free-page count misses); (2) a PDF report still being made when Delete everything was tapped was then shared, with the deleted diary in it; now deleted unshared; (3) shared files that could not be deleted (still open) were never retried and the duty was lost on restart; now retried, folders kept as folders, with a note on disk written before deleting, and finished at the next launch; (4) a stale retry could delete a newer report saved under the same name; (5) one old stuck report made every later share wipe fresh exports. A locked/unfinished launch read across the wipe: the wipe wins | `db.native.ts`, `share.native.ts`, `_layout.tsx`, `native-db.test.ts` ("rule 42i" tests and "a short note deleted under 1.0, in a page still in use, is gone once 1.0.1 opens the file"), `share-native.test.ts` ("a report finished after Delete everything is deleted and never shared", "a folder still open is deleted on the next try", "a report owed a deletion, then replaced at the same name, is not deleted later", "an unfinished clean-up is finished at the next launch", "Delete everything notes the clean-up before deleting", "an old stuck report doesn't make later shares wipe new exports"; each fails without its fix) |
| Rate prompt timing | Fixed while killing survivors: a test now pins that nothing is saved or asked before Today has settled (1.5 s) | `mutants-rate.test.ts` ("nothing is marked or asked until Today has had its moment to settle" fails without the delay) |

Narrowed claims (what the fixes do not promise): the WAL checkpoint is only a guard (the file uses the default rollback journal); the report-timing guard covers the HTML-to-PDF step only; exports from an earlier run are wiped at the next launch only when a clean-up was still owed.

Final checks (2026-11-16, after all fixes): tsc 0 errors; eslint 0 errors, 0 warnings; jest 23/23 suites, 289/289 tests in UK time; in each of Pacific/Kiritimati, Pacific/Pago_Pago, America/St_Johns and Australia/Lord_Howe 23/23 suites, 286 passed, 3 skipped (UK-only), 0 failed.

Not proven: B3 post-fix mutation score and per-survivor verdicts (pending rerun; 72 tests were written against run 1's survivors but not re-scored); B5 (robot run on a real phone); VACUUM and secure delete on a real iPhone's SQLite build (proven on node's SQLite only); the no-Unicode-regex fallback paths are tested by forcing them, but Hermes is not expected to take them; App Store Connect agreements and the sandbox paywall; subscription localizations still PREPARE_FOR_SUBMISSION; support mailbox unread; ico.org.uk link checked by hand only.

New checklist rules (new fault kinds, reported to the director, not written into APP-CHECKLIST.md):
- a test time zone set where it cannot take effect;
- a dev-only fallback for a missing native module reaching the store build, and a native module loaded lazily so its absence shows only at the first call;
- deleted user text left readable in a SQLite file, including free pages and in-page gaps left by an older build that a newly turned-on secure delete never scrubs;
- an async export finishing after Delete everything and still being shared;
- async clean-up with no retry and no record that survives a restart;
- half-registered listeners that pile up on each retry;
- number fields that refuse the phone's own digits, or accept junk after the number;
- a native storage layer no test runs; purchase flows with no test at all.

Codex reads:
- Round 1: 15 findings, all handled (fixed and proven, or answered); the tests tied to purchase-code internals in `mutants-plus.test.ts` were kept because their exact counts kill specific mutants.
- Round 2 (run 20261116-034931): 7 faults: VACUUM skipped when no free pages, directory retries, retries lost across a restart, a stale path deleting a newer file, the listener leak, junk after the number, an incomplete fallback digit table. All fixed and proven.
- Round 3 (run 20261116-040439): database and listener fixes judged complete; 3 remaining faults (the clean-up note written only after deleting, any note re-wiping fresh exports, the fallback accepting any non-ASCII character), all fixed and proven.

## Rules 41w-41z, 42b-42v (helper pass)

Proof script: 19 swaps, each fix taken out and the named test seen to fail, then the original copied back and checked byte for byte (`proofs_dimroom.py`, in the helper's scratchpad). New tests: `src/lib/__tests__/rules41w-42v.test.tsx`, rewritten `announce.test.tsx` and `calendar-pin.test.ts`, and `scan-jsx.ts` copied from quarterbook.

| Rule | Result | Proof |
|---|---|---|
| 41w restore and exports | Pass: restore checks the whole file before replacing anything, in one step; report and exports work on a snapshot; a wipe during a report is handled | existing tests |
| 41x / 41y / 42s date range | Fixed: the pickers, the calendar and the store could save a time before 1990, which the backup loader refuses, so every later restore of that diary failed. The browser field also took typed dates outside its range, future ones included. Now nothing before 2 January 1990 (the first local day after the loader's floor in every time zone) can be saved, the calendar stops paging at January 1990, and the browser field ignores typed dates outside its range | 10 proofs |
| 41z / 42u scan checks | Fixed: the live-region check judged whole files and the date-format check single lines, neither with a catch-and-pass test. Both now read each element or call whole (scan-jsx), with both-ways cases; the Today screen's not-saved notice got its own reason. `csv.ts` held a real invisible byte-order mark; now written as its escape, and a scan over all app and test code holds the line | 3 proofs |
| 42b storage writes land | Pass (earlier today, `native-db.test.ts`); native mocks use getters and assert the native call | - |
| 42c older data | Pass (build6 fixture in `native-db.test.ts`); `backup-older.json` is an older-shape backup by design | - |
| 42f mutation config | Pass: no related-test shortcut, slow and scan tests left out on purpose | - |
| 42j speed | Pass (B9) | - |
| 42k money | n/a: no money in the app | - |
| 42m right-to-left text | Fixed: medicine names, symptoms, daily-rating lists in the PDF are isolated (`<bdi>`), the notes take their own direction; joined labels in the spreadsheet are isolated, a lone label is left as typed | 6 proofs |
| 42n tax export | n/a: no tax export | - |
| 42o clock put back | Fixed: the Undo bar stayed until the clock caught up when the clock was put back after a delete; now it ends 8 s either side | 1 proof |
| 42q test paths | Pass: every test path stays inside the app | - |
| 42r save and reopen | Pass, now with a round-trip test (every row and setting back, nothing filled in). Unknown settings keys in a backup are carried through unchecked: harmless | test only |
| 42t double taps | Pass: restore, report and rating prompt are guarded | - |
| 42v proof hygiene | Pass: phone and browser pickers tested separately; originals kept on disk during each swap | - |

New fault kinds (for the director): a timed notice that never ends when the clock is put back; pickers or calendar reaching dates the backup loader refuses; a browser date field taking typed dates outside its range; scan checks judging whole files or single lines; a literal invisible character in app code; the autosave hook committing a proof's swapped-out file mid-run (the working copy was restored; the next autosave corrects the commit).

Also changed: the printed-report snapshot in `mutants.test.ts` and one expected line in `report.test.ts` now include the `<bdi>` marks and `dir="auto"` (intended); `package.json` keeps `scan-jsx.ts` out of the test run, as quarterbook does (jest ran it as an empty suite and failed). One more fault kind: a shared helper copied into `__tests__` without the matching jest ignore line.

## Mutation run 2026-11-16

Stryker (`stryker.strict.conf.json`, report `reports/mutation/strict.json`) over backup, model, plus.native, rate and report: 95.2%, 1225 killed, 23 timeouts, 63 survived. Every survivor now has a verdict:

| Verdict | Count | Notes |
|---|---|---|
| Real gap | 23 | 20 new tests; 3 (Plus check on return to the app, a dose with no relief in the log, commas between log symptoms) were already killed by tests added since the run started |
| Equivalent | 37 | same behaviour, or differs only where real data cannot reach (exact-millisecond range edges, a `day` on an attack, orphan doses, `undefined` ends, the purchase module half-present) |
| Cosmetic | 3 | `newId` length, the unseen "no store" error text, the severity word "None" (attacks are never severity 0) |

Real gaps covered: backup refused limits of 1 and 31 days and files with no settings, and accepted a row with no id, an entry of an unknown kind, and a 10^30 date read as "check your phone's clock"; parseLimit's fallback lost every non-Western 9, and two spaces lost the limit; Plus could relock after a purchase when checks answered out of order, Restore said "failed" when overtaken by a newer check, a restored subscriber lost Plus on a failed reconnect, and Try again after a failed Restore dropped the reason; the report counted headaches after "now", listed more than six symptoms, ran daily-rating lists together, said "1 rated days", and left the no-limit cell blank. No app code bug: each was a missing test on correct code.

Proof: 20 swaps (`dr_prove.py` with `tools/parking.py`, in the helper's scratchpad), each mutant seen to fail its test file, original put back byte for byte. Tests: 387 pass (was 372); tsc and eslint clean.
