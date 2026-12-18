#!/usr/bin/env bash
# STABLE 18.12.2026: Freigabe für den OFFIZIELLEN Server.
# update.sh baut jeden Push nach ~/fivem/live – das nutzt nur der TESTSERVER (automatisch, mit Neustart).
# Der offizielle Server, der Discord-Bot und die Website laufen aus ~/fivem/stable und bekommen einen neuen Stand erst
# mit diesem Skript – also erst, nachdem er auf dem Testserver lief. Aktiv wird er beim nächsten Neustart in txAdmin.
#
#   bash ~/fivem/repo/deploy/server/promote.sh            aktuellen Testserver-Stand freigeben
#   bash ~/fivem/repo/deploy/server/promote.sh --status   zeigen, was wo läuft
#   bash ~/fivem/repo/deploy/server/promote.sh --rollback auf den vorher freigegebenen Stand zurück
#
# Die Freigabe ist eine Kopie mit harten Links (cp -al, kaum Platz) unter stable/releases – unabhängig davon, dass
# update.sh alte Test-Releases aufräumt. Umschalten atomar per Symlink wie in update.sh.
set -euo pipefail
BASE="${ISLANDV_BASE:-$HOME/fivem}"
LIVE_LINK="$BASE/live/[islandv]"
STABLE="$BASE/stable"
LINK="$STABLE/[islandv]"
RELEASES="$STABLE/releases"
STATE="$STABLE/.deployed-commit"
log() { echo "[islandv-promote] $*"; }
commit_of() { cat "$1/islandv/release-commit.txt" 2>/dev/null | cut -c1-12 || echo "?"; }
# PROMOTECMD 18.12.2026: Hinweis, wenn der Testserver gerade einen neueren Stand baut (freigegeben wird der zuletzt fertige)
building() { [[ "$(systemctl is-active fivem-update.service 2>/dev/null)" =~ ^(active|activating|reloading)$ ]] && log "Hinweis: Der Testserver baut gerade einen neueren Stand – freigegeben wird der zuletzt fertige (siehe oben)." || true; }

mkdir -p "$RELEASES"
current="$(readlink -f "$LINK" 2>/dev/null || true)"

switch_to() {
  local target="$1" tmp="$STABLE/.islandv-link.tmp"
  rm -f "$tmp"
  ln -s "releases/$(basename "$target")" "$tmp"
  mv -T "$tmp" "$LINK"
  commit_of "$target" > "$STATE"
}

case "${1:-}" in
  --status)
    log "Testserver (live):  $(commit_of "$(readlink -f "$LIVE_LINK")")  $(basename "$(readlink -f "$LIVE_LINK")")"
    log "Offiziell (stable): $(if [[ -n "$current" ]]; then echo "$(commit_of "$current")  $(basename "$current")"; else echo "noch nichts freigegeben"; fi)"
    building
    exit 0 ;;
  --rollback)
    prev="$(ls -1 "$RELEASES" | grep -v "^$(basename "${current:-x}")$" | sort | tail -n 1 || true)"
    [[ -n "$prev" ]] || { log "FEHLER: kein vorheriger Stand vorhanden."; exit 1; }
    switch_to "$RELEASES/$prev"
    log "Zurück auf $prev ($(commit_of "$RELEASES/$prev")) – jetzt den offiziellen Server in txAdmin neu starten."
    exit 0 ;;
  "") ;;
  *) echo "Unbekannte Option: $1" >&2; exit 2 ;;
esac

src="$(readlink -f "$LIVE_LINK")"
log "Testserver-Stand: $(commit_of "$src")  $(basename "$src")"
building
[[ -d "$src/islandv" ]] || { log "FEHLER: kein Test-Stand unter $LIVE_LINK."; exit 1; }
name="$(basename "$src")"
if [[ -n "$current" && "$(basename "$current")" == "$name" ]]; then log "Stand $name ist bereits freigegeben."; exit 0; fi
if [[ ! -d "$RELEASES/$name" ]]; then
  rm -rf "$RELEASES/.staging"
  cp -al "$src" "$RELEASES/.staging"
  mv -T "$RELEASES/.staging" "$RELEASES/$name"
fi
switch_to "$RELEASES/$name"
# Aufräumen: aktueller und direkt vorheriger freigegebener Stand bleiben (Rückfall)
keep_prev="$(basename "${current:-x}")"
for d in "$RELEASES"/*; do
  n="$(basename "$d")"; [[ "$n" == "$name" || "$n" == "$keep_prev" ]] && continue
  rm -rf -- "$d"
done
log "Freigegeben: $name ($(commit_of "$RELEASES/$name")). Discord-Bot und Website starten gleich von selbst neu;"
log "den offiziellen Spielserver in txAdmin neu starten, wenn es passt."
