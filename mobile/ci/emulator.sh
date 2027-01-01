#!/usr/bin/env bash
# Installs the debug build on the running emulator, starts it and runs the end-to-end check.
set -u
mkdir -p out
adb install -r out/glowcut-debug.apk
adb shell am start -n info.lewetech.glowcut/.MainActivity
sleep 20
python3 mobile/ci/android_e2e.py out
code=$?
adb logcat -d -t 400 > out/android-logcat.txt 2>/dev/null || true
grep -iE "chromium|Capacitor|AndroidRuntime|glowcut" out/android-logcat.txt | tail -n 150 > out/android-log.txt || true
rm -f out/android-logcat.txt
exit $code
