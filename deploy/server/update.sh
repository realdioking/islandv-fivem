#!/usr/bin/env bash
# IslandV – automatisches Update auf dem Linux-Server (läuft per systemd-Timer, siehe README.md).
#
# Ablauf: neuen Stand von GitHub holen -> in ~/fivem/repo bauen und prüfen -> nur bei Erfolg nach ~/fivem/live übernehmen.
# Der laufende Server wird NICHT angefasst; der neue Stand ist nach dem nächsten Neustart in txAdmin aktiv.
# Ein fehlgeschlagener Build oder fehlgeschlagene Tests ändern nichts am Live-Stand.
#
# Gesamtprüfung 13.12.2026: vor dem Kopieren laufen Typprüfung, alle Vitest-Tests, Build und Server-Rauchtest
# (bisher nur Build). Schlägt eine Prüfung fehl, wird der Commit in $BASE/.failed-commit vermerkt und erst ein neuer
# Commit (oder --force) erneut gebaut – sonst würde der Timer denselben kaputten Stand alle 2 Minuten neu bauen.
#   Neuer Versuch desselben Stands:      bash ~/fivem/repo/deploy/server/update.sh --force
#   Notschalter (Tests überspringen):    ISLANDV_SKIP_TESTS=1 bash … --force   oder   touch ~/fivem/.skip-tests
#
# Gesamtprüfung 13.12.2026 (Nachtrag):
# - Vorübergehende Fehler (git fetch/reset, Netzfehler bei npm ci – npm ci lädt auch die sharp-Binärpakete) brachen
#   bisher per `set -e` ohne Kurzdiagnose ab und liefen alle 2 Minuten komplett neu. Jetzt laufen sie über check() mit
#   Protokollauszug und setzen eine Wartezeit ($BASE/.retry-after, Standard 15 min, ISLANDV_BACKOFF_S); sie werden NICHT
#   als .failed-commit vermerkt (der Commit ist nicht schuld). npm-Fehler, die am Commit liegen (package-lock passt nicht,
#   Paket/Version gibt es nicht), werden wie Testfehler als .failed-commit vermerkt. --force übergeht die Wartezeit.
# - Live-Übernahme atomar: bisher `rsync --delete` direkt in den Live-Ordner – ein Abbruch (Platte voll, Dienst-Zeitlimit,
#   Neustart des VPS) konnte einen Mischstand aus alt und neu hinterlassen, den der nächste txAdmin-Neustart geladen
#   hätte. Jetzt: vollständige Kopie in $LIVE/releases/.staging (unveränderte Dateien als Hardlink auf den aktuellen
#   Stand, --link-dest), dann Umbenennen in ein Release-Verzeichnis und Umschalten des Symlinks $LIVE/[islandv] per
#   rename(2) (`mv -T`) – atomar: der Pfad zeigt zu jedem Zeitpunkt vollständig auf den alten oder den neuen Stand.
#   Der vorherige Stand bleibt als Rückfall erhalten (bis zum nächsten erfolgreichen Lauf), ältere werden gelöscht.
set -Eeuo pipefail

# Das Skript liegt selbst im Repository, das gleich per "git reset" aktualisiert wird. Bash liest Skripte
# stückweise, deshalb läuft es aus einer Kopie, damit eine neue Version das laufende Skript nicht verändert.
if [[ -z "${ISLANDV_UPDATE_COPY:-}" ]]; then
  copy="$(mktemp /tmp/islandv-update.XXXXXX.sh)"
  cp "$0" "$copy"
  ISLANDV_UPDATE_COPY="$copy" exec bash "$copy" "$@"
fi
CHECK_LOG=""
STATUS_OPEN=false   # UPDATEHUD: true, solange update-status.txt „building“ meldet (Abbruch ohne Endzustand -> failed)
cleanup() {
  local rc=$?
  if [[ "$STATUS_OPEN" == true && $rc -ne 0 ]]; then set_status failed "Abbruch (Code $rc)" || true; fi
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
RETRY="$BASE/.retry-after"      # Wartezeit nach vorübergehendem Fehler: "<Unix-Zeit> <Grund>"
BACKOFF_S="${ISLANDV_BACKOFF_S:-900}"
SKIP_FILE="$BASE/.skip-tests"   # Notschalter als Datei

RES='resources/[islandv]'
LINK="$LIVE/[islandv]"          # Symlink auf das aktive Release (Ziel von ~/fivem/data/resources/[islandv])
# UPDATEHUD 16.12.2026: Zustand für den HUD-Hinweis des Testservers. Liegt im Ordner der Ressource islandv des aktiven
# Release (über den Symlink), weil die FiveM-Sandbox Node-Lesezugriffe außerhalb von Ressourcen-Ordnern blockiert
# (VPS-Log „Filesystem permission check … no device found“); der Server liest per LoadResourceFile.
STATUS_FILE="$LINK/islandv/update-status.txt"
RELEASE_COMMIT_FILE="release-commit.txt"   # je Release: welcher Commit drinsteckt (Server erkennt seinen geladenen Stand)
RELEASES="$LIVE/releases"
STAGE="$RELEASES/.staging"

log() { echo "[islandv-update] $*"; }

# UPDATEHUD 16.12.2026: Zustand für den HUD-Hinweis (Server devtools/update-notice.ts, Format shared/update-notice.ts).
# Atomar (temporäre Datei + mv), damit der Server nie eine halbe Datei liest. Fehler hier brechen das Update nie ab.
#   set_status <available|building|ready|failed> [Schritt]
STATUS_SINCE=0
set_status() {
  local state="$1" step="${2:-}" subject="" tmp="$STATUS_FILE.tmp"
  [[ -n "${target:-}" ]] || return 0
  [[ "$state" == building && "$STATUS_SINCE" == 0 ]] && STATUS_SINCE="$(date +%s)"
  [[ "$state" == available ]] && STATUS_SINCE="$(date +%s)"
  subject="$(git -C "$REPO" log -1 --format=%s "$target" 2>/dev/null | tr -d '\r\n' | cut -c1-120 || true)"
  {
    echo "state=$state"
    echo "commit=$target"
    echo "since=$STATUS_SINCE"
    echo "step=${step//$'\n'/ }"
    echo "subject=$subject"
  } >"$tmp" 2>/dev/null && mv -f "$tmp" "$STATUS_FILE" 2>/dev/null || true
  if [[ "$state" == building ]]; then STATUS_OPEN=true; else STATUS_OPEN=false; fi
}

# Nie zwei Läufe gleichzeitig (Timer + Handstart).
exec 9>"$BASE/.update.lock"
if ! flock -n 9; then log "Läuft bereits – übersprungen."; exit 0; fi

force=false
[[ "${1:-}" == "--force" ]] && force=true

# Wartezeit nach vorübergehendem Fehler (Netz, git) – still überspringen, damit das Protokoll übersichtlich bleibt
if [[ "$force" == false && -f "$RETRY" ]]; then
  read -r retry_at _ <"$RETRY" || true
  if [[ "${retry_at:-}" =~ ^[0-9]+$ ]] && (( $(date +%s) < retry_at )); then exit 0; fi
fi

mkdir -p "$LIVE" "$RELEASES"
target=""
CHECK_LOG="$(mktemp /tmp/islandv-update-check.XXXXXX.log)"

# Rückfall nach Abbruch genau zwischen den beiden Schritten der einmaligen Umstellung (siehe switch_live): fehlt der
# Live-Pfad ganz, wird das neueste vollständige Release wieder verlinkt.
if [[ ! -e "$LINK" && ! -L "$LINK" ]]; then
  newest="$(ls -1t "$RELEASES" 2>/dev/null | grep -v '^\.' | head -n 1 || true)"
  if [[ -n "$newest" ]]; then
    ln -s "releases/$newest" "$LINK"
    log "WARNUNG: $LINK fehlte – wieder auf releases/$newest gesetzt."
  fi
fi

# Ausgabe eines fehlgeschlagenen Schritts ins Journal: Kurzliste + letzte 40 Zeilen
show_output() {
  # Kurzliste der fehlgeschlagenen Tests/Typfehler – auch wenn die Zusammenfassung von vitest selbst abbricht
  # (vitest 5.1.2 stürzte lokal beim Fehlerbericht mit "reading 'stack'" ab; die ×-Zeilen davor bleiben lesbar).
  if grep -qE '^ *(×|❯ .*failed)|error TS[0-9]+|npm (ERR|error) code' "$CHECK_LOG"; then
    log "Fehlgeschlagen:"
    grep -E '^ *(×|❯ .*failed)|error TS[0-9]+|npm (ERR|error) code' "$CHECK_LOG" | head -n 30 | sed 's/^/[islandv-update]   | /'
  fi
  log "Letzte 40 Zeilen der Ausgabe:"
  tail -n 40 "$CHECK_LOG" | sed 's/^/[islandv-update]   | /'
}

# Fehler, für den der Commit nichts kann: nicht als .failed-commit vermerken, aber erst nach der Wartezeit erneut
fail_transient() {
  local until=$(( $(date +%s) + BACKOFF_S ))
  echo "$until $1" >"$RETRY"
  set_status available "Installation verschoben bis $(date -d "@$until" '+%H:%M' 2>/dev/null || echo später) – $1"
  log "Vorübergehender Fehler ($1) – kein Commit vermerkt. Nächster Versuch frühestens $(date -d "@$until" '+%H:%M' 2>/dev/null || echo "in $((BACKOFF_S / 60)) min") (sofort: update.sh --force)."
  exit 1
}
# Fehler im Commit (Tests, Build, package-lock): erst ein neuer Commit oder --force baut ihn wieder
fail_commit() {
  echo "$target" >"$FAILED"
  set_status failed "${FAIL_STEP:-Prüfung}"
  log "Dieser Commit wird erst bei einem neuen Commit wieder gebaut. Neuer Versuch: update.sh --force"
  exit 1
}

# npm-Fehler, die am Commit liegen (package.json/package-lock.json passen nicht, Paket/Version unbekannt, kaputtes JSON)
npm_commit_fault() { grep -qE 'EUSAGE|ERESOLVE|ETARGET|EJSONPARSE|ELSPROBLEMS|code E404|can only install packages when' "$CHECK_LOG"; }

# Schritt mit gesammelter Ausgabe; bei Fehler: Kurzdiagnose ins Journal, dann je nach Art:
#   commit = Fehler gehört zum Commit (Tests, Build) -> .failed-commit
#   env    = Umgebung/Netz (git fetch, git reset)    -> Wartezeit
#   npm    = npm ci: Fehler am Commit -> .failed-commit, sonst (Netz, Registry, Platte) -> Wartezeit
check() {
  local title="$1" kind="$2" mode="$3"; shift 3
  local start=$SECONDS
  FAIL_STEP="$title"
  [[ -n "${target:-}" ]] && set_status building "$title"
  log "$title …"
  : >"$CHECK_LOG"
  if "$@" >>"$CHECK_LOG" 2>&1; then
    log "  ok ($((SECONDS - start)) s)"
    return 0
  fi
  log "FEHLER: $kind fehlgeschlagen – Live-Stand bleibt unverändert (Schritt: $title${target:+, Commit ${target:0:7}})"
  show_output
  case "$mode" in
    env) fail_transient "$title" ;;
    npm) if npm_commit_fault; then fail_commit; else fail_transient "$title"; fi ;;
    *) fail_commit ;;
  esac
}
# ohne Journalzeile bei Erfolg (git fetch läuft alle 2 Minuten)
quiet_check() {
  : >"$CHECK_LOG"
  if "$@" >>"$CHECK_LOG" 2>&1; then return 0; fi
  log "FEHLER: git fetch fehlgeschlagen – Live-Stand bleibt unverändert"
  show_output
  fail_transient "git fetch"
}

quiet_check git -C "$REPO" fetch --quiet origin "$BRANCH"
target="$(git -C "$REPO" rev-parse "origin/$BRANCH")"
deployed="$(cat "$STATE" 2>/dev/null || true)"
failed="$(cat "$FAILED" 2>/dev/null || true)"

if [[ "$target" == "$deployed" && "$force" == false ]]; then
  rm -f "$RETRY"
  exit 0   # nichts Neues – still beenden, damit das Protokoll übersichtlich bleibt
fi
if [[ "$target" == "$failed" && "$force" == false ]]; then
  rm -f "$RETRY"
  exit 0   # dieser Stand ist bereits fehlgeschlagen (siehe Protokoll) – erst neuer Commit oder --force
fi

log "Neuer Stand: $(git -C "$REPO" log -1 --format='%h %s' "$target")"
set_status available

# Server-Repository ist reine Arbeitskopie (Deploy-Key nur lesend): exakt auf GitHub-Stand setzen.
# Ignorierte Dateien (node_modules, ui/public/icons, ui/public/sounds) bleiben dabei erhalten.
check "Arbeitskopie auf neuen Stand setzen" "git reset" env git -C "$REPO" reset --quiet --hard "$target"

cd "$REPO"
export NO_COLOR=1   # lesbares Journal ohne Farbcodes
check "Abhängigkeiten installieren (Server)" "npm ci" npm npm ci --no-audit --no-fund --loglevel=error
check "Abhängigkeiten installieren (UI)" "npm ci" npm npm --prefix ui ci --no-audit --no-fund --loglevel=error
# WEBHOST 18.12.2026: Website (web/) – Frontend landet in $RES/islandv/web und geht mit dem atomaren Live-Stand live
check "Abhängigkeiten installieren (Website)" "npm ci" npm npm --prefix web ci --no-audit --no-fund --loglevel=error

skip_tests=false
if [[ "${ISLANDV_SKIP_TESTS:-}" == "1" ]]; then skip_tests="Umgebungsvariable ISLANDV_SKIP_TESTS=1"; fi
if [[ -e "$SKIP_FILE" ]]; then skip_tests="Datei $SKIP_FILE"; fi

if [[ "$skip_tests" != false ]]; then
  log "WARNUNG: TESTS ÜBERSPRUNGEN ($skip_tests) – ungeprüfter Stand geht live! Notschalter danach wieder entfernen."
else
  # test:deploy = Typprüfung + alle Vitest-Tests (ohne Watch; Konsolenausgabe nur von fehlgeschlagenen Tests), siehe package.json
  check "Typprüfung und Tests" "Tests" commit npm run --silent test:deploy
fi
check "Bauen" "Build" commit npm run --silent build:ui
check "Website bauen" "Build" commit npm --prefix web run --silent build

# Mindestprüfung, bevor der Live-Stand ersetzt wird.
for f in "$RES/islandv/fxmanifest.lua" "$RES/islandv/dist/server.js" "$RES/islandv/dist/client.js" "$RES/islandv/dist/discord-bot.js" "$RES/islandv/dist/web.js" "$RES/islandv/web/index.html" "$RES/islandv/html/index.html"; do
  [[ -s "$f" ]] || { log "FEHLER: $f fehlt nach dem Build – Live-Stand bleibt unverändert."; FAIL_STEP="Build unvollständig"; fail_commit; }
done

if [[ "$skip_tests" == false ]]; then
  check "Server-Rauchtest" "Tests" commit node scripts/smoke-server.cjs
fi

# ---------- In den Live-Stand übernehmen (atomar, Gesamtprüfung 13.12.2026) ----------
# Symlink $LINK atomar auf releases/<Name> umstellen: neuer Link unter Hilfsnamen, dann rename(2) darüber (`mv -T`).
PREV=""   # Name des vorherigen Stands in releases/ (Rückfall), gesetzt von switch_live
switch_live() {
  local rel="$1" tmp="$LIVE/.islandv-link.tmp"
  PREV="$(basename "$(readlink -f "$LINK" 2>/dev/null || true)")"
  rm -f "$tmp"
  ln -s "releases/$rel" "$tmp"
  if [[ -d "$LINK" && ! -L "$LINK" ]]; then
    # Einmalige Umstellung vom bisherigen echten Ordner: der alte Ordner wird zum Release "vorher-<Zeit>". Zwischen
    # den beiden Umbenennungen fehlt der Pfad für Mikrosekunden; bricht das Skript genau dort ab, stellt der nächste
    # Lauf den Link wieder her (siehe oben). Ein laufender Server ist nicht betroffen (geöffnete Dateien bleiben gültig).
    local legacy
    legacy="vorher-$(date +%Y%m%d-%H%M%S)"
    mv -T "$LINK" "$RELEASES/$legacy"
    PREV="$legacy"
    log "Einmalige Umstellung: bisheriger Live-Ordner liegt jetzt in releases/$legacy (Rückfall)."
  fi
  mv -T "$tmp" "$LINK"
}

mkdir -p "$RELEASES"
current="$(readlink -f "$LINK" 2>/dev/null || true)"   # aktiver Stand (Release-Ordner oder bisheriger echter Ordner)
rm -rf "$STAGE"
link_dest=()
[[ -n "$current" && -d "$current" ]] && link_dest=(--link-dest="$current/")
check "Live-Stand vorbereiten" "Kopieren" env rsync -a --delete --checksum "${link_dest[@]}" "$REPO/$RES/" "$STAGE/"
release="$(date +%Y%m%d-%H%M%S)-${target:0:12}"
echo "$target" >"$STAGE/islandv/$RELEASE_COMMIT_FILE"
mv -T "$STAGE" "$RELEASES/$release"
switch_live "$release"
echo "$target" > "$STATE"
rm -f "$FAILED" "$RETRY"
set_status ready

# Aufräumen: aktiver und direkt vorheriger Stand bleiben, ältere Releases werden gelöscht.
# Ein noch laufender Server stört das nicht: unter Linux bleiben geöffnete Dateien gelöschter Ordner gültig, bis sie
# geschlossen werden; gelesen wird beim nächsten Start ohnehin über $LINK.
for d in "$RELEASES"/*; do
  [[ -d "$d" ]] || continue
  name="$(basename "$d")"
  [[ "$name" == "$release" || "$name" == "$PREV" ]] && continue
  rm -rf -- "$d"
done
log "Vorheriger Stand bleibt als Rückfall: releases/${PREV:-–}"
log "FERTIG: $(git -C "$REPO" log -1 --format='%h %s' "$target") – bereit, in txAdmin neu starten."
