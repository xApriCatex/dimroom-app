#!/bin/bash
# Robot run of the real Dimroom on a simulated iPhone (App Pipeline/PLAYBOOK-qa.md).
#   e2e/run.sh <path to the built .app> [output folder]
# Needs: Xcode, Maestro on PATH, python3 with Pillow.
set -uo pipefail
RUN_STARTED="$(date '+%Y-%m-%d %H:%M:%S')"  # the app log is read from here, however long the run takes
APP="$1"
OUT="${2:-e2e-out}"
HERE="$(cd "$(dirname "$0")" && pwd)"
BUNDLE=app.dimroom
# Nothing from an earlier run may be measured as if it were this one's.
rm -rf "$OUT"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
touch "$OUT/.started"
export MAESTRO_CLI_NO_ANALYTICS=1
export MAESTRO_DISABLE_UPDATE_CHECK=true
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
# The macos-26 runner's first robot start took over 5 minutes (run 46103929106: ready 57 s after the old 4-minute limit).
export MAESTRO_DRIVER_STARTUP_TIMEOUT=600000

# The newest iOS the Mac has, on a large ordinary iPhone.
UDID=$(xcrun simctl list devices available -j | python3 -c '
import json, re, sys
d = json.load(sys.stdin)["devices"]
best = None
for runtime, devs in d.items():
    m = re.search(r"iOS-(\d+)-(\d+)", runtime)
    if not m:
        continue
    ver = (int(m.group(1)), int(m.group(2)))
    for x in devs:
        n = x["name"]
        if not n.startswith("iPhone"):
            continue
        rank = (ver, "Pro Max" in n, "Pro" in n, n)
        if best is None or rank > best[0]:
            best = (rank, x["udid"], n, runtime)
if not best:
    sys.exit("no iPhone simulator on this Mac")
print(best[1])
print(best[2], best[3], file=sys.stderr)
')
test -n "$UDID" || exit 1
echo "Simulator: $UDID"
# The robot's keyboard types exactly what it is told: spell check and autocorrect acted on made-up words typed into
# text already there (Replay, runs 16-19). Set before the phone starts (APP-CHECKLIST 43au).
xcrun simctl shutdown "$UDID" 2>/dev/null || true
# A second try after the simulator itself died starts from a wiped phone, so flow 01 again meets a first run.
if [ "${E2E_ERASE:-0}" = 1 ]; then
  xcrun simctl erase "$UDID" || exit $?
  echo "Simulator wiped for the second try"
fi
PREFS="$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data/Library/Preferences/com.apple.Preferences"
for K in KeyboardAutocorrection KeyboardCheckSpelling KeyboardPrediction KeyboardShowPredictionBar KeyboardInlinePredictions; do
  defaults write "$PREFS" "$K" -bool NO
done
echo "Keyboard corrections off:"; defaults read "$PREFS" | grep -E "Keyboard" || true
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b | tail -2
# Upgrade run (APP-CHECKLIST 43ez, 43gp; added by App Pipeline tools/add_upgrade_run.py): with E2E_OLD_APP set, the
# version live on the store runs the flows before E2E_SWITCH_BEFORE, then the app under test is installed over it with
# its data kept, as an App Store update does; after the first flow on the new build every row the old version saved
# must be unchanged (check_kept_rows.py), and the rest of the flows run on the carried-over data.
OLD_APP="${E2E_OLD_APP:-}"
SWITCH_BEFORE="${E2E_SWITCH_BEFORE:-03-medicine-limit}"
KEPT_IGNORE="${E2E_KEPT_IGNORE:-meta,medicine,entitlement}"  # 03 sets the limit on the medicine (checked by its own row check);
# meta and entitlement each hold a copy of Apple's last answer, stamped with the time of every check: check_plus.py judges both.
UPDATED=0; KEPT_CHECKED=0  # never taken from the caller's environment
plistof() { /usr/libexec/PlistBuddy -c "Print :$2" "$1/Info.plist" 2>/dev/null; }
# Copies every SQLite database of the app (with its journal, then folded in) into $1; fails when there is none.
app_dbs() {
  local DATA F X
  DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2>/dev/null)" || return 1
  rm -rf "$1"; mkdir -p "$1"
  while read -r F; do
    [ -n "$F" ] || continue
    cp "$F" "$1/" || return 1
    for X in -wal -shm; do [ -f "$F$X" ] && cp "$F$X" "$1/"; done
  done < <(find "$DATA" \( -name '*.db' -o -name '*.sqlite' \) -type f 2>/dev/null)
  for F in "$1"/*.db "$1"/*.sqlite; do [ -f "$F" ] && sqlite3 "$F" "pragma wal_checkpoint(TRUNCATE);" >/dev/null 2>&1; done
  find "$1" -maxdepth 1 -type f \( -name '*.db' -o -name '*.sqlite' \) | grep -q .
}
kept_rows() {
  xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
  sleep 2
  app_dbs "$OUT/db-after-update" || { echo "FAILED: the new build's database could not be copied"; return 1; }
  # The answer about Plus must survive the update; only the time it was asked may move (update test 2026-12-22, run 50995637007).
  python3 "$HERE/check_plus.py" "$OUT/db-before-update" "$OUT/db-after-update" || return 1
  python3 "$HERE/check_kept_rows.py" "$OUT/db-before-update" "$OUT/db-after-update" --ignore "$KEPT_IGNORE"
}
if [ -n "$OLD_APP" ]; then
  test -d "$OLD_APP" || { echo "ROBOT RUN FAILED: no old app at $OLD_APP"; exit 1; }
  OLD_V="$(plistof "$OLD_APP" CFBundleShortVersionString)"; NEW_V="$(plistof "$APP" CFBundleShortVersionString)"
  for A in "$OLD_APP" "$APP"; do
    [ "$(plistof "$A" CFBundleIdentifier)" = "$BUNDLE" ] || { echo "ROBOT RUN FAILED: $A is not $BUNDLE"; exit 1; }
  done
  [ -n "$OLD_V" ] && [ -n "$NEW_V" ] && [ "$OLD_V" != "$NEW_V" ] ||
    { echo "ROBOT RUN FAILED: old app version '$OLD_V' and new '$NEW_V' must both be set and differ"; exit 1; }
  # The workflow names the live build's commit: the old app must have been built from exactly that.
  if [ -n "${E2E_OLD_COMMIT:-}" ] && [ "$(head -1 "$(dirname "$OLD_APP")/BUILT-FROM.txt" 2>/dev/null)" != "commit $E2E_OLD_COMMIT" ]; then
    echo "ROBOT RUN FAILED: the old app was not built from the live commit $E2E_OLD_COMMIT"; exit 1
  fi
  echo "UPGRADE RUN: old app $OLD_V ($(head -1 "$(dirname "$OLD_APP")/BUILT-FROM.txt" 2>/dev/null)) runs the flows before $SWITCH_BEFORE, then $NEW_V is installed over it"
  python3 "$HERE/check_kept_rows.py" --selftest || { echo "ROBOT RUN FAILED: check_kept_rows.py misjudged its samples"; exit 1; }
fi
xcrun simctl install "$UDID" "${OLD_APP:-$APP}" || exit 1
if [ -n "$OLD_APP" ]; then
  [ "$(plistof "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" app)" CFBundleShortVersionString)" = "$OLD_V" ] ||
    { echo "ROBOT RUN FAILED: the old version is not the one installed"; exit 1; }
fi
NAME="$(basename "$APP" .app)"

# robot <seconds> <maestro arguments>: Maestro with a deadline. Run 46106855479: after the driver stopped answering,
# Maestro printed its error and then sat for 27 minutes until the job's own limit cancelled everything. A robot still
# running at its deadline is stopped and leaves $OUT/.hung, which counts as the driver dying (below).
robot() {
  local LIMIT="$1" MP WD C
  shift
  rm -f "$OUT/.hung"
  maestro "$@" &
  MP=$!
  ( sleep "$LIMIT"
    if kill -0 "$MP" 2>/dev/null; then
      touch "$OUT/.hung"; pkill -TERM -P "$MP"; kill -TERM "$MP"; sleep 10; pkill -KILL -P "$MP"; kill -KILL "$MP"
    fi ) >/dev/null 2>&1 &
  WD=$!
  wait "$MP"; C=$?
  kill "$WD" 2>/dev/null; wait "$WD" 2>/dev/null
  if [ -f "$OUT/.hung" ]; then echo "The robot was still running after $LIMIT s and was stopped."; fi
  return $C
}
# Up to two warm-up starts of the robot, judged by nothing, so flow 01 meets a settled phone (see e2e/warmup.yaml).
for TRY in 1 2; do
  if robot 900 --device "$UDID" test "$HERE/warmup.yaml" --debug-output="$OUT/warmup-$TRY" --flatten-debug-output >"$OUT/warmup-$TRY.txt" 2>&1; then
    echo "Robot warm-up $TRY: ready"; break
  fi
  echo "Robot warm-up $TRY did not finish cleanly (judged by nothing): $(grep -m1 -E "Exception|rror" "$OUT/warmup-$TRY.txt" | cut -c1-200)"
done
rm -f "$OUT/.hung"

# The app's own database, read directly: the screen saying "saved" is not proof that anything was stored.
db() {
  local DATA
  DATA="$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data 2>/dev/null)" || return 1
  find "$DATA" -name dimroom.db -type f 2>/dev/null | head -1
}
# check_rows <what> <expected output> <sql>
check_rows() {
  local FILE GOT=""
  for _ in $(seq 1 10); do
    FILE="$(db)"
    if [ -n "$FILE" ]; then
      GOT="$(sqlite3 -readonly "$FILE" "$3" 2>&1 | tr '\n' ';')"
      if [ "$GOT" = "$2" ]; then echo "Database: $1 (ok: $GOT)"; return 0; fi
    fi
    sleep 2
  done
  echo "FAILED: the app's database $1: got '${GOT:-no database file}', needed '$2'."
  return 1
}
# The diary itself, every field (APP-CHECKLIST 43aj, 43ao): settings and the app's bookkeeping may change on a launch,
# the diary may not.
DIARY=(--query "select * from entry order by id" --query "select * from dose order by id"
       --query "select * from medicine order by id" --query "select * from tag order by id")

# The checkers judge hand-made samples first, including ones that must fail (APP-CHECKLIST 43ad).
python3 "$HERE/check_same.py" --selftest || { echo "ROBOT RUN FAILED: check_same.py misjudged its samples"; exit 1; }
python3 "$HERE/check_plus.py" --selftest || { echo "ROBOT RUN FAILED: check_plus.py misjudged its samples"; exit 1; }
python3 "$HERE/scan_log.py" --selftest || { echo "ROBOT RUN FAILED: scan_log.py misjudged its samples"; exit 1; }
# So is the rule on running a failed flow again, with cases that must not be repeated.
python3 "$HERE/retry_rule.py" --selftest || { echo "ROBOT RUN FAILED: retry_rule.py misjudged its samples"; exit 1; }

# The Mac closes the app between flows, never the robot's own close, which can take its driver down (43ge): run 51540178232 lost
# the phone that way, 60 seconds into the first step of 02 and of 05. From Stitchgrain, like the helpers below.
close_app() {
  xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
  for _ in $(seq 1 20); do pgrep -f "\.app/$NAME\$" >/dev/null || return 0; sleep 0.5; done
  echo "FAILED: the app was still running 10 s after it was closed"; return 1
}
# Maestro's helper on the phone never answered at all: its log ends still asking whether it is there, no step ever ran.
driver_never_started() {
  local L; L="$(find "$OUT/$F" -name maestro.log 2>/dev/null | head -1)"
  [ -n "$L" ] && tail -3 "$L" | grep -q "XCUITest driver status check"
}
# A crash report written since this run began, or a crash the robot was told of: then the failure is the app's (43gd).
crashed() {
  sleep 5
  [ -n "$(find "$HOME/Library/Logs/DiagnosticReports" -type f -newer "$OUT/.started" -iname "*$NAME*" 2>/dev/null)" ] ||
    grep -rqsi -e "App crashed" -e "crashed or stopped" "$OUT/$F"
}
booted() { xcrun simctl list devices | grep "$UDID" | grep -q "(Booted)"; }
# The robot's driver dying: unreachable, a device question unanswered (run 46106855479), or hung.
driver_died() {
  [ -f "$OUT/.hung" ] || grep -rqs -e "DeviceUnreachableException" -e "Device became unreachable" -e "IOSDriverTimeoutException" \
    -e "iOS driver not ready in time" -e "/deviceInfo failed" "$OUT/$F" "$OUT/$F.console"
}
# The picture of the phone taken at the failure was read and shows more than a plain colour.
content() { python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); import check_shots as c; sys.exit(0 if c.ink(sys.argv[2]) >= c.FLOOR else 1)' "$HERE" "$OUT/$F-at-failure.png" 2>/dev/null; }
yn() { if "$@" >/dev/null; then echo yes; else echo no; fi; }

# The flows, in order (APP-CHECKLIST 43ag): every one must exist and run, and a flow file not in this list fails.
FLOWS="01-first-run 02-log-headache 03-medicine-limit 04-plus-locked 05-after-restart 06-headache-now 07-past-headache 08-time-settled"
FAILED=0
for X in "$HERE"/flows/*.yaml; do
  case " $FLOWS " in *" $(basename "$X" .yaml) "*) ;; *) echo "FAILED: flow $(basename "$X") is not in the list in run.sh"; FAILED=1 ;; esac
done
for F in $FLOWS; do
  # Upgrade run: the first flow on the new build has run; everything the old version saved must still be there.
  if [ "${UPDATED:-0}" = 1 ] && [ "${KEPT_CHECKED:-0}" = 0 ]; then
    kept_rows || { FAILED=1; break; }
    KEPT_CHECKED=1
  fi
  if [ -n "$OLD_APP" ] && [ "$F" = "$SWITCH_BEFORE" ]; then
    echo "==== update: $NEW_V installed over $OLD_V, data kept ===="
    xcrun simctl terminate "$UDID" "$BUNDLE" >/dev/null 2>&1 || true
    sleep 2
    app_dbs "$OUT/db-before-update" || { echo "FAILED: the old version left no database"; FAILED=1; break; }
    xcrun simctl install "$UDID" "$APP" || { echo "FAILED: installing the new build over the old one"; FAILED=1; break; }
    NOW_V="$(plistof "$(xcrun simctl get_app_container "$UDID" "$BUNDLE" app)" CFBundleShortVersionString)"
    [ "$NOW_V" = "$NEW_V" ] || { echo "FAILED: the installed version is '$NOW_V', not the new $NEW_V"; FAILED=1; break; }
    echo "Installed now: $NOW_V"
    UPDATED=1
  fi
  FLOW="$HERE/flows/$F.yaml"
  echo "==== $F ===="
  if [ ! -f "$FLOW" ]; then echo "FAILED: flow $F.yaml is missing"; FAILED=1; continue; fi
  DAY0="$(date +%F)"  # the date when the flow began; DAY1 below, when it ended (the simulator keeps the Mac's clock)
  VERDICT=fail
  for TRY in 1 2; do
    close_app || { CODE=1; VERDICT=fail; break; }
    robot 1200 --device "$UDID" test "$FLOW" \
      --test-output-dir="$OUT/$F" --debug-output="$OUT/$F/debug" --flatten-debug-output \
      --format=JUNIT --output="$OUT/$F.xml" 2>&1 | tee "$OUT/$F.console"
    CODE=${PIPESTATUS[0]}  # the console is kept: a driver that never starts leaves its words only there
    [ $CODE -ne 0 ] || break
    rm -f "$OUT/$F-at-failure.png"  # never an earlier try's picture: no picture proves nothing
    xcrun simctl io "$UDID" screenshot "$OUT/$F-at-failure.png" >/dev/null 2>&1 || true
    # Whose fault: retry_rule.py says "again" (this flow once more), "rerun" (the whole run, from a wiped phone) or "fail".
    VERDICT="$(python3 "$HERE/retry_rule.py" try=$TRY earlier_failure=$FAILED crashed=$(yn crashed) booted=$(yn booted) \
      driver_died=$(yn driver_died) never_started=$(yn driver_never_started) \
      blank=$(yn python3 "$HERE/blank_view.py" "$OUT/$F") content=$(yn content) untouched=$(yn python3 "$HERE/nothing_done.py" "$OUT/$F"))"
    echo "Verdict on $F: $VERDICT"
    [ "$VERDICT" = again ] || break
    echo "ROBOT DRIVER DIED before $F had done anything (the phone is still up): running $F once more; first try kept in $F-driver-died"
    mv "$OUT/$F-at-failure.png" "$OUT/$F-driver-died-at-failure.png" 2>/dev/null
    mv "$OUT/$F" "$OUT/$F-driver-died"; mv "$OUT/$F.xml" "$OUT/$F-driver-died.xml" 2>/dev/null
  done
  DAY1="$(date +%F)"
  if [ $CODE -ne 0 ]; then
    FAILED=1
    echo "FAILED: $F (exit $CODE)."
    # The simulated phone or the robot's driver dying mid-flow is the Mac's fault, not the app's (APP-CHECKLIST 43fl):
    # exit 75 so the workflow may start once more from a wiped phone. Every other failure stays a failure.
    if [ "$VERDICT" = rerun ]; then
      echo "SIMULATOR DIED during $F: the phone or the robot's driver on it stopped answering, so this run proves nothing either way."
      exit 75
    fi
    python3 "$HERE/failure_report.py" "$OUT/$F" "$UDID" || true
    PID="$(pgrep -f "\.app/$NAME\$" | head -1)"
    if [ -n "$PID" ]; then
      sample "$PID" 3 -file "$OUT/$F-where-the-app-stood.txt" 2>&1 | tail -2 || true
    else
      echo "The app was not running when the flow failed (processes with its name: $(pgrep -fl "$NAME" | head -3))."
    fi
    # 01 makes the medicine and 02 the headache every later flow reads: without them nothing else can pass.
    case "$F" in
      01-*|02-*) break ;;
    esac
    continue
  fi
  # What the app really stored after each flow.
  case "$F" in
    01-*)
      check_rows "holds the one medicine added on the welcome screen, no limit, shown" "Sumatriptan 50 mg|1|0;" \
        "select name, limit_days is null, hidden from medicine" || { FAILED=1; break; }
      check_rows "holds no entries and no doses yet" "0|0;" "select (select count(*) from entry), (select count(*) from dose)" || { FAILED=1; break; } ;;
    02-*)
      check_rows "holds exactly one ended, moderate headache with the note" "attack|2|1|1|Quorvane flicker;" \
        "select kind, severity, end_at is not null, end_at >= start_at, notes from entry" || { FAILED=1; break; }
      check_rows "holds one dose of the medicine, on that headache" "1|1;" \
        "select count(*), sum(d.entry_id = e.id) from dose d join medicine m on m.id = d.medicine_id, entry e where m.name = 'Sumatriptan 50 mg'" || { FAILED=1; break; } ;;
    03-*)
      check_rows "holds the limit of 10 days on the medicine" "Sumatriptan 50 mg|10;" "select name, limit_days from medicine" || FAILED=1
      check_rows "kept the headache and its dose" "1|1;" "select (select count(*) from entry), (select count(*) from dose)" || FAILED=1
      python3 "$HERE/check_same.py" dump "$(db)" "$OUT/diary-after-03.json" "${DIARY[@]}" || FAILED=1 ;;
    04-*)
      # Looking at the report and Plus, and asking to restore, changes nothing in the diary.
      python3 "$HERE/check_same.py" same "$(db)" "$OUT/diary-after-03.json" "${DIARY[@]}" || FAILED=1 ;;
    05-*)
      # Closed and opened again: every field of every diary row exactly as before.
      python3 "$HERE/check_same.py" same "$(db)" "$OUT/diary-after-03.json" "${DIARY[@]}" || FAILED=1 ;;
    # 06 and 07 each start from a wiped app, as a new person does; every check on the older diary is done by then. 08 goes on
    # with the headache of 07, after a restart.
    06-*)
      check_rows "holds the one severe headache, ended again after the stop was taken back" "attack|3|1;" \
        "select kind, severity, end_at is not null from entry" || FAILED=1
      check_rows "counts the first run as done" "true;" "select value from setting where key = 'onboarded'" || FAILED=1
      check_rows "asked for no rating after a headache of a few seconds" "0;" "select count(*) from setting where key = 'rateAsked'" || FAILED=1 ;;
    07-*)
      # Yesterday is the day before the flow's own date; only a flow that ran over midnight has two of those.
      check_rows "holds the one mild headache, two hours long, on yesterday, its time marked as a guess for that day" "attack|1|120|1|1;" \
        "select kind, severity, (end_at - start_at) / 60000, date(start_at / 1000, 'unixepoch', 'localtime') in (date('$DAY0', '-1 day'), date('$DAY1', '-1 day')), day = date(start_at / 1000, 'unixepoch', 'localtime') from entry" || FAILED=1
      check_rows "asked for no rating while the time is a guess" "0;" "select count(*) from setting where key = 'rateAsked'" || FAILED=1
      python3 "$HERE/check_same.py" dump "$(db)" "$OUT/times-after-07.json" --query "select id, start_at, end_at, severity from entry" || FAILED=1 ;;
    08-*)
      check_rows "holds that headache with its time settled" "attack|1|1;" "select kind, severity, day is null from entry" || FAILED=1
      python3 "$HERE/check_same.py" same "$(db)" "$OUT/times-after-07.json" --query "select id, start_at, end_at, severity from entry" || FAILED=1
      check_rows "asked for the rating once, at the first headache" "[1];" "select value from setting where key = 'rateAsked'" || FAILED=1 ;;
  esac
done

# APP-CHECKLIST 43ai/43an: the app's own log never holds what the user typed. A log that could not be collected, or is
# empty, proves nothing: it fails.
# Upgrade run: the switch flow was the last one, or the check never ran.
if [ -n "$OLD_APP" ] && [ "${FAILED:-0}" = 0 ]; then
  if [ "${UPDATED:-0}" = 1 ] && [ "${KEPT_CHECKED:-0}" = 0 ]; then kept_rows && KEPT_CHECKED=1 || FAILED=1; fi
  [ "${KEPT_CHECKED:-0}" = 1 ] || { echo "FAILED: the upgrade step never ran or was never checked"; FAILED=1; }
fi
if ! xcrun simctl spawn "$UDID" log show --start "$RUN_STARTED" --style compact \
  --predicate "processImagePath CONTAINS \"$NAME\"" > "$OUT/app.log" 2> "$OUT/app-log-errors.txt"; then
  echo "FAILED: collecting the app's log failed: $(head -c 300 "$OUT/app-log-errors.txt")"; FAILED=1
fi
grep -n -i -E "fatal|exception|crash" "$OUT/app.log" | tail -40 || true
if [ ! -s "$OUT/app.log" ]; then echo "FAILED: the app log could not be read"; FAILED=1
else python3 "$HERE/scan_log.py" "$OUT/app.log" Quorvane Sumatriptan || FAILED=1; fi
# Crash reports written since this run began (they can land a few seconds late).
sleep 5
CRASHES="$(find "$HOME/Library/Logs/DiagnosticReports" -type f -newer "$OUT/.started" -iname "*$NAME*" 2>/dev/null)"
if [ -n "$CRASHES" ]; then
  echo "The app CRASHED during the run:"; echo "$CRASHES"
  FAILED=1
  echo "$CRASHES" | while read -r C; do cp "$C" "$OUT"/ 2>/dev/null || true; done
fi

echo "==== screenshots ===="
python3 "$HERE/check_shots.py" "$OUT" || FAILED=1
xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true
if [ $FAILED -ne 0 ]; then echo "ROBOT RUN FAILED"; exit 1; fi
echo "ROBOT RUN PASSED"
