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

# Chrome n'a jamais été ouvert sur l'émulateur : on saute son écran de bienvenue.
adb shell 'echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line' || true

adb logcat -c || true
adb shell am start -n "$app/com.google.androidbrowserhelper.trusted.LauncherActivity"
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
if ! grep -E 'm?ResumedActivity' "$sortie/activites.txt" | grep -qE "$app|com.android.chrome"; then
  echo "L'application n'est plus à l'écran." >&2
  exit 1
fi

# La barre d'adresse disparaît quand le site reconnaît la vraie clé de signature (assetlinks.json).
ecran=$(timeout 30 adb exec-out uiautomator dump /dev/tty 2>/dev/null || true)
case $ecran in
  *com.android.chrome:id/url_bar*) echo "Affichage : avec barre d'adresse" ;;
  *com.android.chrome*) echo "Affichage : plein écran" ;;
  *) echo "Affichage : lecture de l'écran impossible" ;;
esac
