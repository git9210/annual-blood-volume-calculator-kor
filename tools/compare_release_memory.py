"""Compare counterbalanced, identical signed-APK runs per version on one emulator."""
import os
import re
import sys
from pathlib import Path
from statistics import median

folder = Path(sys.argv[1])
samples = {}
for version in ("baseline", "candidate"):
    runs = []
    for number in range(1, 5):
        report = (folder / f"ram-{version}-{number}.txt").read_text()
        runs.append({k: float(v) for k, v in re.findall(r"INSTRUMENTATION_RESULT: (\w+)=([\d.]+)", report)})
    samples[version] = runs

header = "| Screen and metric | Previous | Update | Change |"
lines = ["### Signed APK comparison", "", "Android 35, same WebView, 203 donations. "
         "Medians of four fresh fixtures per version in B-A-A-B-A-B-B-A order after warming both binaries. Combined PSS includes the app and its WebView renderer.", "",
         header, "|---|---:|---:|---:|"]
regressions = []
missing_totals = []
for scene in ("dashboard", "settings", "simulatorIdle", "simulator", "records", "calendarTap", "recordBrowse"):
    timing = scene in ("calendarTap", "recordBrowse")
    for suffix in (("MedianMs",) if timing else ("HostKiB", "RendererKiB", "TotalKiB")):
        key = scene + suffix
        if not all(key in run for runs in samples.values() for run in runs):
            if suffix == "TotalKiB" or timing:
                missing_totals.append(key)
            lines.append(f"| {key} | unavailable | unavailable | — |")
            continue
        divisor = 1 if timing else 1024
        before, after = ([run[key] / divisor for run in samples[ver]] for ver in ("baseline", "candidate"))
        old, new = median(before), median(after)
        unit = "ms" if timing else "MiB"
        lines.append(f"| {key} ({unit}) | {old:.2f} | {new:.2f} | {new-old:+.2f} |")
        # Reject separated samples with a material slowdown or an increase in combined PSS.
        if min(after) > max(before) and ((timing and new > 1.1 * old + 2)
                                          or (suffix == "TotalKiB" and new - old > max(4, old * 0.05))):
            regressions.append(key)
table = "\n".join(lines)
print(table, flush=True)
if "GITHUB_STEP_SUMMARY" in os.environ:
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
        print(table, file=summary)
if missing_totals:
    sys.exit("Missing required measurements: " + ", ".join(missing_totals))
if regressions:
    sys.exit("Investigate before releasing: " + ", ".join(regressions))
