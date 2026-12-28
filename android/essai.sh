#!/usr/bin/env bash
# Installe l'APK sur l'émulateur ouvert, lance l'application et vérifie qu'elle reste ouverte.
# Usage : essai.sh nouvel.apk dossier-captures [version-déjà-publiée.apk]
set -euo pipefail
apk=$1; sortie=$2; ancien=${3:-}
app=com.lumistok.app
mkdir -p "$sortie"

adb shell getprop ro.build.version.release
adb uninstall "$app" >/dev/null 2>&1 || true
[ -z "$ancien" ] || adb install "$ancien"
adb install -r "$apk"
adb shell dumpsys package "$app" | grep -E 'versionName|versionCode'

adb logcat -c || true
adb shell am start -W -n "$app/com.google.androidbrowserhelper.trusted.LauncherActivity"
sleep 25
adb exec-out screencap -p > "$sortie/ecran.png"
adb logcat -d > "$sortie/journal.txt"
adb shell dumpsys activity activities > "$sortie/activites.txt"
grep -E 'ResumedActivity|mFocusedApp' "$sortie/activites.txt" | head -5

if grep -A3 'FATAL EXCEPTION' "$sortie/journal.txt" | grep -q "$app"; then
  echo "L'application s'est arrêtée." >&2
  grep -A25 'FATAL EXCEPTION' "$sortie/journal.txt" >&2
  exit 1
fi
