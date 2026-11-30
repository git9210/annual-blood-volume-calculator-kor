#!/usr/bin/env bash
set -euo pipefail

log_device_failure() {
  local status=$?
  if [[ "$status" -ne 0 ]]; then
    adb logcat -d -v brief -s 'AndroidRuntime:E' 'chromium:I' 'ActivityManager:I' | tail -100 || true
  fi
  return "$status"
}
trap log_device_failure EXIT

verify_release() {
  local mode="$1"
  local report="$RUNNER_TEMP/release-${mode}.txt"
  adb shell am instrument -w -e version "$mode" kr.bloodnote.verify/.ReleaseSmokeTest | tee "$report"
  grep -F 'optimizedWebSmokePassed=true' "$report"
}

adb install "$RUNNER_TEMP"/previous-apk/Annual-Blood-Volume-Calculator-*-Small.apk
adb install "$RUNNER_TEMP/release-check.apk"
verify_release baseline
adb install -r dist/Annual-Blood-Volume-Calculator-*-Small.apk
verify_release candidate
