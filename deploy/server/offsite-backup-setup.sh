#!/usr/bin/env bash
# OFFSITE 18.12.2026: einmalige Einrichtung des Backups außer Haus. Vom Betreiber SELBST im SSH-Terminal ausführen –
# die Zugangsdaten werden hier eingetippt und landen nur in ~/.config/rclone/rclone.conf (Rechte 600), nie im Chat/Repo.
#   bash ~/fivem/repo/deploy/server/offsite-backup-setup.sh
# Vorher im OVH-Kundencenter (Public Cloud → Object Storage): Container/Bucket anlegen (Region NICHT die des VPS,
# z. B. DE für Frankfurt, wenn der VPS in Frankreich steht), S3-Benutzer anlegen, Access Key + Secret Key notieren.
set -euo pipefail
command -v rclone >/dev/null || { echo "rclone fehlt: sudo apt install -y rclone"; exit 1; }
echo "== IslandV – Backup außer Haus einrichten =="
read -r -p "S3-Endpoint (z. B. https://s3.de.io.cloud.ovh.net): " endpoint
read -r -p "Region (z. B. de): " region
read -r -p "Bucket-Name: " bucket
read -r -p "Access Key: " akey
read -r -s -p "Secret Key (wird nicht angezeigt): " skey; echo
[[ -n "$endpoint" && -n "$region" && -n "$bucket" && -n "$akey" && -n "$skey" ]] || { echo "Alle Felder sind Pflicht."; exit 1; }
p1="$(openssl rand -base64 30 | tr -d '/+=' | cut -c1-32)"
p2="$(openssl rand -base64 30 | tr -d '/+=' | cut -c1-32)"
umask 077
mkdir -p "$HOME/.config/rclone"
rclone config create islandv-s3 s3 provider Other env_auth false access_key_id "$akey" secret_access_key "$skey" \
  endpoint "$endpoint" region "$region" acl private --non-interactive >/dev/null
rclone config create islandv-crypt crypt remote "islandv-s3:$bucket/islandv" filename_encryption standard \
  directory_name_encryption true password "$(rclone obscure "$p1")" password2 "$(rclone obscure "$p2")" --non-interactive >/dev/null
chmod 600 "$HOME/.config/rclone/rclone.conf"
rclone lsd "islandv-s3:$bucket" >/dev/null || { echo "FEHLER: Zugriff auf den Bucket klappt nicht – Endpoint/Region/Keys prüfen."; exit 1; }
cat <<MSG

======================================================================
 JETZT IN DEN PASSWORTMANAGER (ohne diese beiden ist das Backup wertlos):
   IslandV Backup Crypt-Passwort 1:  $p1
   IslandV Backup Crypt-Passwort 2:  $p2
 Dazu: Endpoint, Region, Bucket, Access Key, Secret Key.
 Danach dieses Terminal leeren (clear).
======================================================================
MSG
echo "Testlauf …"
ISLANDV_OFFSITE_ASSETS=1 bash "$(dirname "$0")/offsite-backup.sh"
