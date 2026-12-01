#!/usr/bin/env bash
set -euo pipefail
log_device_failure() {
  local status=$?
  if [[ "$status" -ne 0 ]]; then
    adb logcat -d -v brief -s 'AndroidRuntime:E' 'chromium:I' 'TestRunner:I' 'ActivityManager:I' | tail -120 || true
  fi
  return "$status"
}
trap log_device_failure EXIT
old_apks=("$RUNNER_TEMP"/previous-apk/Annual-Blood-Volume-Calculator-*-Small.apk)
packages=(dist/*.apk)
apk="${packages[0]}"
name="${apk##*/}"
version="${name#Annual-Blood-Volume-Calculator-}"
version="${version%-Small.apk}"
adb install "$RUNNER_TEMP/release-check.apk"

seed_baseline() {
  adb install "${old_apks[0]}"
  adb shell am instrument -w -e version seed kr.bloodnote.verify/.ReleaseSmokeTest | tee "$RUNNER_TEMP/release-seed.txt"
  grep -F 'seeded=true' "$RUNNER_TEMP/release-seed.txt"
}
smoke() {
  local report="$RUNNER_TEMP/release-$1.txt"
  adb shell am instrument -w -e version "$1" kr.bloodnote.verify/.ReleaseSmokeTest | tee "$report"
  grep -F 'optimizedWebSmokePassed=true' "$report"
}
profile() {
  local report="$RUNNER_TEMP/ram-$1-$2.txt"
  adb shell am instrument -w -e version "$1" -e warmOnly true kr.bloodnote.verify/.ReleaseSmokeTest | tee "$RUNNER_TEMP/warm.txt"
  grep -F 'warmLaunch=true' "$RUNNER_TEMP/warm.txt"
  adb shell am instrument -w -e version "$1" -e profileOnly true kr.bloodnote.verify/.ReleaseSmokeTest | tee "$report"
  grep -F 'optimizedWebSmokePassed=true' "$report"
}
# ABBA order limits drift while testing the same stored records after a real update.
seed_baseline
profile baseline warm
profile baseline 1
adb install -r "$apk"
profile candidate 1
profile candidate 2
adb uninstall kr.bloodnote.app
seed_baseline
profile baseline 2
profile baseline 3
adb install -r "$apk"
profile candidate 3
profile candidate 4
adb uninstall kr.bloodnote.app
seed_baseline
profile baseline 4
adb install -r "$apk"
adb shell dumpsys package kr.bloodnote.app | grep -F "versionName=$version"
smoke candidate
adb shell am start -W -n kr.bloodnote.app/kr.bloodnote.app.MainActivity | tee "$RUNNER_TEMP/launch.txt"
grep -F 'Status: ok' "$RUNNER_TEMP/launch.txt"
adb shell pidof kr.bloodnote.app
python3 tools/compare_release_memory.py "$RUNNER_TEMP"
