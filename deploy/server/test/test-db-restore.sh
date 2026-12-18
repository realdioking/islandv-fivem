#!/usr/bin/env bash
# TESTSERVER 18.12.2026: lädt das NEUESTE Backup des offiziellen Servers (~/fivem/backups/backup_islandv_fivem_*.sql.gz)
# in die Datenbank islandv_test und startet den Testserver neu. Der offizielle Server und seine Datenbank werden dabei
# nur gelesen. Die Dumps enthalten keinen USE-/CREATE-DATABASE-Befehl (geprüft 18.12.2026) – der Import landet sicher
# in islandv_test. Neuere Migrationen des Test-Stands laufen beim Start des Testservers – so werden sie an echten
# Daten geprüft, bevor sie live gehen.
# Läuft als root (systemd, MariaDB-Anmeldung über Unix-Socket). Bricht der Import ab, bleibt der Testserver aus.
set -euo pipefail
LIVE_BACKUPS=/home/ubuntu/fivem/backups
TEST_DB=islandv_test
UPLOADS_LIVE='/home/ubuntu/fivem/data/resources/[islandv-daten]'
UPLOADS_TEST='/home/ubuntu/fivem-test/data/resources/[islandv-daten]'
log() { echo "[islandv-test-restore] $*"; }

dump="$(ls -1t "$LIVE_BACKUPS"/backup_islandv_fivem_*.sql.gz 2>/dev/null | head -n 1 || true)"
[[ -n "$dump" ]] || { log "FEHLER: kein Live-Backup gefunden in $LIVE_BACKUPS"; exit 1; }
gzip -t "$dump" || { log "FEHLER: Backup beschädigt: $(basename "$dump")"; exit 1; }
log "Neuestes Live-Backup: $(basename "$dump")"

systemctl stop fivem-test.service || true
mariadb -e "DROP DATABASE IF EXISTS \`$TEST_DB\`; CREATE DATABASE \`$TEST_DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
zcat "$dump" | mariadb "$TEST_DB"
tables="$(mariadb -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$TEST_DB'")"
if (( tables < 50 )); then log "FEHLER: nur $tables Tabellen importiert – Testserver bleibt aus."; exit 1; fi
log "Import fertig: $tables Tabellen."

# Hochgeladene Bilder (IslaPic) mitnehmen, damit Beiträge auf dem Testserver Bilder zeigen
if [[ -d "$UPLOADS_LIVE" && -d "$UPLOADS_TEST" ]]; then
  rsync -a --delete "$UPLOADS_LIVE/" "$UPLOADS_TEST/"
  chown -R ubuntu:ubuntu "$UPLOADS_TEST"
fi

systemctl start fivem-test.service
log "Testserver mit Stand von $(basename "$dump") gestartet."
