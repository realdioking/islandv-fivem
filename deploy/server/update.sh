#!/usr/bin/env bash
# IslandV – automatisches Update auf dem Linux-Server (läuft per systemd-Timer, siehe README.md).
#
# Ablauf: neuen Stand von GitHub holen -> in ~/fivem/repo bauen und prüfen -> nur bei Erfolg nach ~/fivem/live kopieren.
# Der laufende Server wird NICHT angefasst; der neue Stand ist nach dem nächsten Neustart in txAdmin aktiv.
# Ein fehlgeschlagener Build oder fehlgeschlagene Tests ändern nichts am Live-Stand.
#
# Gesamtprüfung 13.12.2026: vor dem Kopieren laufen Typprüfung, alle Vitest-Tests, Build und Server-Rauchtest
# (bisher nur Build). Schlägt eine Prüfung fehl, wird der Commit in $BASE/.failed-commit vermerkt und erst ein neuer
# Commit (oder --force) erneut gebaut – sonst würde der Timer denselben kaputten Stand alle 2 Minuten neu bauen.
#   Neuer Versuch desselben Stands:      bash ~/fivem/repo/deploy/server/update.sh --force
#   Notschalter (Tests überspringen):    ISLANDV_SKIP_TESTS=1 bash … --force   oder   touch ~/fivem/.skip-tests
set -Eeuo pipefail

# Das Skript liegt selbst im Repository, das gleich per "git reset" aktualisiert wird. Bash liest Skripte
# stückweise, deshalb läuft es aus einer Kopie, damit eine neue Version das laufende Skript nicht verändert.
if [[ -z "${ISLANDV_UPDATE_COPY:-}" ]]; then
  copy="$(mktemp /tmp/islandv-update.XXXXXX.sh)"
  cp "$0" "$copy"
  ISLANDV_UPDATE_COPY="$copy" exec bash "$copy" "$@"
fi
CHECK_LOG=""
cleanup() {
  rm -f "$ISLANDV_UPDATE_COPY"
  if [[ -n "$CHECK_LOG" ]]; then rm -f "$CHECK_LOG"; fi
}
trap cleanup EXIT

BASE="${ISLANDV_BASE:-$HOME/fivem}"
REPO="$BASE/repo"
LIVE="$BASE/live"
BRANCH="${ISLANDV_BRANCH:-main}"
STATE="$LIVE/.deployed-commit"
FAILED="$BASE/.failed-commit"   # zuletzt fehlgeschlagener Commit (Build/Tests) – wird nicht automatisch wiederholt
SKIP_FILE="$BASE/.skip-tests"   # Notschalter als Datei
RES='resources/[islandv]'

log() { echo "[islandv-update] $*"; }

# Nie zwei Läufe gleichzeitig (Timer + Handstart).
exec 9>"$BASE/.update.lock"
if ! flock -n 9; then log "Läuft bereits – übersprungen."; exit 0; fi

force=false
[[ "${1:-}" == "--force" ]] && force=true

mkdir -p "$LIVE"
git -C "$REPO" fetch --quiet origin "$BRANCH"
target="$(git -C "$REPO" rev-parse "origin/$BRANCH")"
deployed="$(cat "$STATE" 2>/dev/null || true)"
failed="$(cat "$FAILED" 2>/dev/null || true)"

if [[ "$target" == "$deployed" && "$force" == false ]]; then
  exit 0   # nichts Neues – still beenden, damit das Protokoll übersichtlich bleibt
fi
if [[ "$target" == "$failed" && "$force" == false ]]; then
  exit 0   # dieser Stand ist bereits fehlgeschlagen (siehe Protokoll) – erst neuer Commit oder --force
fi

log "Neuer Stand: $(git -C "$REPO" log -1 --format='%h %s' "$target")"

# Server-Repository ist reine Arbeitskopie (Deploy-Key nur lesend): exakt auf GitHub-Stand setzen.
# Ignorierte Dateien (node_modules, ui/public/icons, ui/public/sounds) bleiben dabei erhalten.
git -C "$REPO" reset --quiet --hard "$target"

cd "$REPO"
export NO_COLOR=1   # lesbares Journal ohne Farbcodes
log "Abhängigkeiten installieren …"
npm ci --no-audit --no-fund --loglevel=error
npm --prefix ui ci --no-audit --no-fund --loglevel=error

skip_tests=false
if [[ "${ISLANDV_SKIP_TESTS:-}" == "1" ]]; then skip_tests="Umgebungsvariable ISLANDV_SKIP_TESTS=1"; fi
if [[ -e "$SKIP_FILE" ]]; then skip_tests="Datei $SKIP_FILE"; fi

# Schritt mit gesammelter Ausgabe; bei Fehler: letzte 40 Zeilen ins Journal, Commit als fehlgeschlagen merken, Abbruch.
CHECK_LOG="$(mktemp /tmp/islandv-update-check.XXXXXX.log)"
check() {
  local title="$1" kind="$2"; shift 2
  local start=$SECONDS
  log "$title …"
  : >"$CHECK_LOG"
  if "$@" >>"$CHECK_LOG" 2>&1; then
    log "  ok ($((SECONDS - start)) s)"
    return 0
  fi
  log "FEHLER: $kind fehlgeschlagen – Live-Stand bleibt unverändert (Schritt: $title, Commit ${target:0:7})"
  # Kurzliste der fehlgeschlagenen Tests/Typfehler – auch wenn die Zusammenfassung von vitest selbst abbricht
  # (vitest 5.1.2 stürzte lokal beim Fehlerbericht mit "reading 'stack'" ab; die ×-Zeilen davor bleiben lesbar).
  if grep -qE '^ *(×|❯ .*failed)|error TS[0-9]+' "$CHECK_LOG"; then
    log "Fehlgeschlagen:"
    grep -E '^ *(×|❯ .*failed)|error TS[0-9]+' "$CHECK_LOG" | head -n 30 | sed 's/^/[islandv-update]   | /'
  fi
  log "Letzte 40 Zeilen der Ausgabe:"
  tail -n 40 "$CHECK_LOG" | sed 's/^/[islandv-update]   | /'
  echo "$target" > "$FAILED"
  log "Dieser Commit wird erst bei einem neuen Commit wieder gebaut. Neuer Versuch: update.sh --force"
  exit 1
}

if [[ "$skip_tests" != false ]]; then
  log "WARNUNG: TESTS ÜBERSPRUNGEN ($skip_tests) – ungeprüfter Stand geht live! Notschalter danach wieder entfernen."
else
  # test:deploy = Typprüfung + alle Vitest-Tests (ohne Watch; Konsolenausgabe nur von fehlgeschlagenen Tests), siehe package.json
  check "Typprüfung und Tests" "Tests" npm run --silent test:deploy
fi
check "Bauen" "Build" npm run --silent build:ui

# Mindestprüfung, bevor der Live-Stand ersetzt wird.
for f in "$RES/islandv/fxmanifest.lua" "$RES/islandv/dist/server.js" "$RES/islandv/dist/client.js" "$RES/islandv/html/index.html"; do
  [[ -s "$f" ]] || { log "FEHLER: $f fehlt nach dem Build – Live-Stand bleibt unverändert."; echo "$target" > "$FAILED"; exit 1; }
done

if [[ "$skip_tests" == false ]]; then
  check "Server-Rauchtest" "Tests" node scripts/smoke-server.cjs
fi

# In den Live-Ordner übernehmen. Der laufende Server nutzt bis zum Neustart seinen Cache weiter.
mkdir -p "$LIVE/[islandv]"
rsync -a --delete --checksum "$REPO/$RES/" "$LIVE/[islandv]/"
echo "$target" > "$STATE"
rm -f "$FAILED"
log "FERTIG: $(git -C "$REPO" log -1 --format='%h %s' "$target") – bereit, in txAdmin neu starten."
