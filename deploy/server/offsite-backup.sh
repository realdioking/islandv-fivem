#!/usr/bin/env bash
# OFFSITE 18.12.2026 (Notfallplan „Backups außer Haus“, Betreiber-Go 18.12.2026): kopiert jede Nacht verschlüsselt
# außer Haus (OVH Object Storage, S3, anderes Rechenzentrum als der VPS) über rclone:
#   db/daily/    neuester Datenbank-Dump des offiziellen Servers (30 Tage aufbewahrt)
#   db/monthly/  am 1. des Monats zusätzlich (400 Tage)
#   config/      server.cfg, secrets.cfg, txAdmin-Daten, Testserver-cfg, Caddyfile als .tar.gz (90 Tage)
#   assets/      sonntags Abgleich von [assets] und [islandv-daten] (Fahrzeuge, Kleidung, Maps, Bild-Uploads)
# Verschlüsselung: rclone crypt (Remote „islandv-crypt“) – OVH sieht nur verschlüsselte Dateien und Namen. Die beiden
# Crypt-Passwörter stehen NUR in ~/.config/rclone/rclone.conf und im Passwortmanager des Betreibers (ohne sie ist das
# Backup wertlos!). Einrichtung: offsite-backup-setup.sh. Ist noch nichts eingerichtet, endet das Skript ohne Fehler.
set -euo pipefail
REMOTE="${ISLANDV_OFFSITE_REMOTE:-islandv-crypt:}"
BASE=/home/ubuntu/fivem
STATUS="$BASE/.offsite-status"
log() { echo "[islandv-offsite] $*"; }
fail() { log "FEHLER: $*"; echo "fehler $(date '+%F %T') $*" > "$STATUS"; exit 1; }

if ! command -v rclone >/dev/null || ! rclone listremotes 2>/dev/null | grep -qx "${REMOTE%%:*}:"; then
  log "Noch nicht eingerichtet (rclone-Remote ${REMOTE%%:*} fehlt) – übersprungen. Siehe deploy/server/README.md → Backups außer Haus."
  echo "nicht-eingerichtet $(date '+%F %T')" > "$STATUS"
  exit 0
fi
RC=(rclone --config "$HOME/.config/rclone/rclone.conf" --retries 5 --low-level-retries 10 --stats-one-line --stats 0)

# 1) Datenbank
dump="$(ls -1t "$BASE"/backups/backup_islandv_fivem_*.sql.gz 2>/dev/null | head -n 1 || true)"
[[ -n "$dump" ]] || fail "kein Datenbank-Backup in $BASE/backups"
age_h=$(( ($(date +%s) - $(stat -c %Y "$dump")) / 3600 ))
(( age_h <= 26 )) || fail "neuester Dump ist ${age_h} h alt – läuft der Spielserver bzw. die automatische Sicherung?"
gzip -t "$dump" || fail "Dump beschädigt: $(basename "$dump")"
"${RC[@]}" copyto "$dump" "${REMOTE}db/daily/$(basename "$dump")" || fail "Upload Datenbank"
if [[ "$(date +%d)" == 01 ]]; then "${RC[@]}" copyto "$dump" "${REMOTE}db/monthly/$(basename "$dump")" || fail "Upload Monatskopie"; fi
log "Datenbank: $(basename "$dump") ($(du -h "$dump" | cut -f1))"

# 2) Konfiguration (enthält Geheimnisse → nur verschlüsselt hochladen, lokal sofort wieder löschen)
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
cfg="$tmp/config_$(date +%F_%H-%M).tar.gz"
paths=("$BASE/data/server.cfg" "$BASE/data/secrets.cfg" "$BASE/txData")
for p in /home/ubuntu/fivem-test/data/server.cfg /home/ubuntu/fivem-test/data/secrets.cfg /etc/caddy/Caddyfile /etc/systemd/system/fivem.service; do [[ -e "$p" ]] && paths+=("$p"); done
tar czf "$cfg" --exclude='*/logs/*' --exclude='*/cache/*' "${paths[@]}" 2>/dev/null || fail "Konfiguration packen"
"${RC[@]}" copyto "$cfg" "${REMOTE}config/$(basename "$cfg")" || fail "Upload Konfiguration"
log "Konfiguration: $(basename "$cfg")"

# 3) Assets (sonntags; nur Änderungen werden übertragen)
if [[ "$(date +%u)" == 7 || "${ISLANDV_OFFSITE_ASSETS:-}" == 1 ]]; then
  "${RC[@]}" sync "$BASE/data/resources/[assets]/" "${REMOTE}assets/assets/" --copy-links || fail "Abgleich [assets]"
  "${RC[@]}" sync "$BASE/data/resources/[islandv-daten]/" "${REMOTE}assets/islandv-daten/" --copy-links || fail "Abgleich [islandv-daten]"
  log "Assets abgeglichen."
fi

# 4) Aufbewahrung
"${RC[@]}" delete --min-age 30d "${REMOTE}db/daily/" || fail "Aufräumen db/daily"
"${RC[@]}" delete --min-age 400d "${REMOTE}db/monthly/" || fail "Aufräumen db/monthly"
"${RC[@]}" delete --min-age 90d "${REMOTE}config/" || fail "Aufräumen config"

echo "ok $(date '+%F %T') $(basename "$dump")" > "$STATUS"
log "Fertig."
