#!/usr/bin/env bash
# TESTSERVER 18.12.2026: richtet den dauerhaften Testserver einmalig ein (wiederholbar, ändert Bestehendes nicht).
#   bash ~/fivem/repo/deploy/server/test/setup.sh
# - ~/fivem-test/data: server.cfg aus der offiziellen server.cfg abgeleitet (Port 30130, Testserver-Schalter an, nicht
#   in der Serverliste, eigener Backup-Ordner, keine Webhooks/Heartbeat), eigene secrets.cfg (nur Lizenzschlüssel,
#   Steam-API, Bot-Token für die Discord-Prüfung und die Test-Datenbank – keine Webhooks)
# - Ressourcen: Verweise auf die des offiziellen Servers, [islandv] = immer neuester Stand (~/fivem/live), eigene Kopie
#   von [islandv-daten] (Bild-Uploads)
# - Datenbank islandv_test mit eigenem Benutzer (nur Rechte auf islandv_test)
# - systemd: fivem-test.service, islandv-test-restore.timer; Firewall: Port 30130 TCP/UDP
# Gibt keine Geheimnisse aus.
set -euo pipefail
LIVE_DATA=/home/ubuntu/fivem/data
T=/home/ubuntu/fivem-test
REPO=/home/ubuntu/fivem/repo/deploy/server/test
PORT=30130
log() { echo "[islandv-test-setup] $*"; }

mkdir -p "$T/data/resources" "$T/backups"

# Ressourcen
for src in "$LIVE_DATA"/resources/*; do
  name="$(basename "$src")"; dst="$T/data/resources/$name"
  [[ -e "$dst" || -L "$dst" ]] && continue
  case "$name" in
    "[islandv]") ln -s "/home/ubuntu/fivem/live/[islandv]" "$dst" ;;
    "[islandv-daten]") cp -a "$src" "$dst" ;;
    *) ln -s "$(readlink -f "$src")" "$dst" ;;
  esac
  log "Ressourcen: $name"
done

# server.cfg (nur beim ersten Mal)
if [[ ! -f "$T/data/server.cfg" ]]; then
  grep -viE 'webhook|heartbeat|islandv_mysql|licenseKey|steam_webApiKey|token|rcon_password|^\s*sv_hostname|^\s*sv_maxclients|islandv_testserver|islandv_quicktest|islandv_debug|islandv_backup_dir|islandv_backup_copy_dir|^\s*exec ' "$LIVE_DATA/server.cfg" \
    | sed -E "s/:30120\"/:$PORT\"/g" > "$T/data/server.cfg.tmp"
  {
    echo "# TESTSERVER – erzeugt von deploy/server/test/setup.sh am $(date '+%d.%m.%Y %H:%M') aus der offiziellen server.cfg"
    echo "sv_hostname \"IslandV Testserver\""
    echo "sv_maxclients 16"
    echo "sv_master1 \"\"                     # nicht in der öffentlichen Serverliste"
    echo "set islandv_testserver true"
    echo "set islandv_quicktest true"
    echo "set islandv_debug true"
    echo "set islandv_backup_dir \"$T/backups\""
    echo "exec secrets.cfg"
    cat "$T/data/server.cfg.tmp"
  } > "$T/data/server.cfg"
  rm -f "$T/data/server.cfg.tmp"
  log "server.cfg angelegt (Port $PORT)."
fi

# Datenbank + secrets.cfg (nur beim ersten Mal)
if [[ ! -f "$T/data/secrets.cfg" ]]; then
  pw="$(openssl rand -hex 24)"
  sudo mariadb -e "CREATE DATABASE IF NOT EXISTS islandv_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
    CREATE USER IF NOT EXISTS 'islandv_test'@'localhost' IDENTIFIED BY '$pw';
    ALTER USER 'islandv_test'@'localhost' IDENTIFIED BY '$pw';
    GRANT ALL PRIVILEGES ON islandv_test.* TO 'islandv_test'@'localhost'; FLUSH PRIVILEGES;"
  umask 077
  {
    echo "# TESTSERVER – nur Lizenz, Steam-API, Bot-Token (Discord-Prüfung beim Verbinden) und Test-Datenbank; keine Webhooks"
    grep -hE '^\s*(sv_licenseKey|set steam_webApiKey|set islandv_discord_bot_token)\b' "$LIVE_DATA/secrets.cfg" "$LIVE_DATA/server.cfg" || true
    echo "set islandv_mysql \"mysql://islandv_test:$pw@127.0.0.1:3306/islandv_test\""
    grep -hE '^\s*set islandv_mysqldump\b' "$LIVE_DATA/secrets.cfg" "$LIVE_DATA/server.cfg" || true
  } > "$T/data/secrets.cfg"
  unset pw
  log "Test-Datenbank und secrets.cfg angelegt (Werte nicht ausgegeben)."
fi

sudo cp "$REPO/fivem-test.service" "$REPO/islandv-test-restore.service" "$REPO/islandv-test-restore.timer" /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable fivem-test.service islandv-test-restore.timer
sudo systemctl start islandv-test-restore.timer
sudo ufw allow "$PORT"/tcp >/dev/null
sudo ufw allow "$PORT"/udp >/dev/null
log "Dienste eingerichtet, Port $PORT offen. Erster Datenbank-Import + Start:"
sudo systemctl start islandv-test-restore.service
log "Fertig. Verbinden: FiveM → F8 → connect <Server-IP>:$PORT   Log: journalctl -u fivem-test -f"
