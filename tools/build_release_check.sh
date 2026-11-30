#!/usr/bin/env bash
set -euo pipefail
workspace="$1"
build_tools="$ANDROID_HOME/build-tools/36.0.0"
android_jar="$ANDROID_HOME/platforms/android-36/android.jar"
mkdir -p "$workspace/classes" "$workspace/dex"
javac --release 8 -classpath "$android_jar" -d "$workspace/classes" tools/releasecheck/ReleaseSmokeTest.java
jar cf "$workspace/check.jar" -C "$workspace/classes" .
"$build_tools/d8" --min-api 26 --lib "$android_jar" --output "$workspace/dex" "$workspace/check.jar"
"$build_tools/aapt2" link -I "$android_jar" --manifest tools/releasecheck/AndroidManifest.xml -o "$workspace/check.apk"
python3 - "$workspace" <<'PY'
from pathlib import Path
import sys
from zipfile import ZipFile
work = Path(sys.argv[1])
with ZipFile(work / "check.apk", "a") as apk:
    apk.write(work / "dex" / "classes.dex", "classes.dex")
PY
"$build_tools/zipalign" -f 4 "$workspace/check.apk" "$workspace/release-check-aligned.apk"
