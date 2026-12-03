#!/usr/bin/env bash
set -euo pipefail
adb install "$RUNNER_TEMP/release-check.apk"
run_sample() {
  local ver="$1" number="$2" runner=kr.bloodnote.verify/.ReleaseSmokeTest
  if adb shell pm path kr.bloodnote.app | grep -q '^package:'; then adb uninstall kr.bloodnote.app; fi
  adb install "$RUNNER_TEMP/$ver.apk"
  # Identical clean installation, synthetic user actions and warm launch for each sample.
  adb shell am instrument -w -e version seed "$runner" | tee "$RUNNER_TEMP/seed.txt"
  grep -Fq 'seeded=true' "$RUNNER_TEMP/seed.txt"
  adb shell am instrument -w -e version "$ver" -e warmOnly true "$runner" | tee "$RUNNER_TEMP/warm.txt"
  grep -Fq 'warmLaunch=true' "$RUNNER_TEMP/warm.txt"
  adb shell am instrument -w -e version "$ver" -e profileOnly true "$runner" | tee "$RUNNER_TEMP/ram-$ver-$number.txt"
  grep -Fq 'optimizedWebSmokePassed=true' "$RUNNER_TEMP/ram-$ver-$number.txt"
}
# Warm both APKs; reverse the release run's first measured version to check ordering effects.
run_sample baseline warm
run_sample candidate warm
run_sample candidate 1
run_sample baseline 1
run_sample baseline 2
run_sample candidate 2
run_sample baseline 3
run_sample candidate 3
run_sample candidate 4
run_sample baseline 4
python3 tools/compare_release_memory.py "$RUNNER_TEMP"
