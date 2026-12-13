#!/usr/bin/env bash
# IslandV – automatisches Update auf dem Linux-Server (läuft per systemd-Timer, siehe README.md).
#
# Ablauf: neuen Stand von GitHub holen -> in ~/fivem/repo bauen -> nur bei Erfolg nach ~/fivem/live kopieren.
# Der laufende Server wird NICHT angefasst; der neue Stand ist nach dem nächsten Neustart in txAdmin aktiv.
# Ein fehlgeschlagener Build ändert nichts am Live-Stand.
set -Eeuo pipefail

# Das Skript liegt selbst im Repository, das gleich per "git reset" aktualisiert wird. Bash liest Skripte
# stückweise, deshalb läuft es aus einer Kopie, damit eine neue Version das laufende Skript nicht verändert.
if [[ -z "${ISLANDV_UPDATE_COPY:-}" ]]; then
  copy="$(mktemp /tmp/islandv-update.XXXXXX.sh)"
  cp "$0" "$copy"
  ISLANDV_UPDATE_COPY="$copy" exec bash "$copy" "$@"
fi
trap 'rm -f "$ISLANDV_UPDATE_COPY"' EXIT

BASE="${ISLANDV_BASE:-$HOME/fivem}"
REPO="$BASE/repo"
LIVE="$BASE/live"
BRANCH="${ISLANDV_BRANCH:-main}"
STATE="$LIVE/.deployed-commit"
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

if [[ "$target" == "$deployed" && "$force" == false ]]; then
  exit 0   # nichts Neues – still beenden, damit das Protokoll übersichtlich bleibt
fi

log "Neuer Stand: $(git -C "$REPO" log -1 --format='%h %s' "$target")"

# Server-Repository ist reine Arbeitskopie (Deploy-Key nur lesend): exakt auf GitHub-Stand setzen.
# Ignorierte Dateien (node_modules, ui/public/icons, ui/public/sounds) bleiben dabei erhalten.
git -C "$REPO" reset --quiet --hard "$target"

cd "$REPO"
log "Abhängigkeiten installieren …"
npm ci --no-audit --no-fund --loglevel=error
npm --prefix ui ci --no-audit --no-fund --loglevel=error
log "Bauen …"
npm run --silent build:ui

# Mindestprüfung, bevor der Live-Stand ersetzt wird.
for f in "$RES/islandv/fxmanifest.lua" "$RES/islandv/dist/server.js" "$RES/islandv/dist/client.js" "$RES/islandv/html/index.html"; do
  [[ -s "$f" ]] || { log "FEHLER: $f fehlt nach dem Build – Live-Stand bleibt unverändert."; exit 1; }
done

# In den Live-Ordner übernehmen. Der laufende Server nutzt bis zum Neustart seinen Cache weiter.
mkdir -p "$LIVE/[islandv]"
rsync -a --delete --checksum "$REPO/$RES/" "$LIVE/[islandv]/"
echo "$target" > "$STATE"
log "FERTIG: $(git -C "$REPO" log -1 --format='%h %s' "$target") – bereit, in txAdmin neu starten."
