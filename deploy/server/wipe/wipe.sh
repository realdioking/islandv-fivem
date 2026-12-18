#!/usr/bin/env bash
# WIPE 18.12.2026 (Betreiber: „vor dem offiziellen Release alle Charaktere wipen und deren Besitztümer sowie Fraktion,
# Business und alles andere, was Besitztümer sind“). Accounts bleiben (Teamränge, Bans, Verwarnungen, Discord-Verknüpfung,
# Werbe-Codes, Alpha-Teilnahme). Welt- und Konfigurationsdaten bleiben (Häuser, Garagen, Läden, Items, Fraktionen selbst,
# Ränge, Rechte, Einstellungen). Startpaket und Login-Bonus gibt es danach für alle erneut.
#
#   bash wipe.sh <datenbank>                 Probelauf: zählt nur, was betroffen wäre (ändert nichts)
#   bash wipe.sh <datenbank> --execute       ausführen – nur mit frischem Backup (< 30 min) und Bestätigung
#
# Zuerst IMMER auf der Test-Datenbank ausprobieren:  bash wipe.sh islandv_test --execute
# Auf dem offiziellen Server nur mit ausdrücklichem OK des Betreibers, Server vorher gestoppt (Wartung), danach starten.
#
# Grundlage: Tabellen-Inventar 18.12.2026 (Basis-Schema + Migrationen bis V123). Besonderheiten:
# - house.ownerCharacterID / ownerBusinessID haben ON DELETE CASCADE → Häuser zuerst freigeben, sonst löscht MariaDB
#   die Häuser selbst samt Schlüsseln/Garagenpunkten.
# - characters.id wird NICHT zurückgesetzt (DELETE statt TRUNCATE): Bank-ID und Telefonnummer leiten sich aus der id ab
#   (shared/appearance.ts) und dürfen nicht neu vergeben werden, Logs und Fälle verweisen noch darauf.
# - Alles läuft in EINER Transaktion: bricht etwas ab, bleibt die Datenbank unverändert.
# Entscheidungen (vom Betreiber am 18.12.2026 bestätigt: „Ja, so lassen“): Fraktionsfahrzeuge bleiben (Fuhrpark von SAPD/SAMD …), ihr Kofferraum wird
# geleert; Fraktionskasse auf Spaltenstandard; Belohnungen „Freunde werben“ zählen neu (Werbe-Verknüpfung bleibt);
# eingelöste Gift-Codes bleiben eingelöst; Spieler-Logs werden geleert, Admin-/Anticheat-/ACP-Logs bleiben;
# Hausausbauten (Keller, Garage) bleiben am Haus.
set -euo pipefail
DB="${1:-}"; MODE="${2:-dry}"
[[ "$DB" =~ ^[a-z0-9_]+$ ]] || { echo "Aufruf: bash wipe.sh <datenbank> [--execute]"; exit 2; }
SQL=(sudo mariadb --batch --skip-column-names "$DB")
BACKUPS="${ISLANDV_BACKUP_DIR:-/home/ubuntu/fivem/backups}"
UPLOADS="${ISLANDV_UPLOADS_IMG:-}"
log() { echo "[islandv-wipe] $*"; }
exists() { [[ "$("${SQL[@]}" -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB' AND table_name='$1'")" == 1 ]]; }
col() { [[ "$("${SQL[@]}" -e "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='$DB' AND table_name='$1' AND column_name='$2'")" == 1 ]]; }

# ---------- A) komplett leeren ----------
DELETE_TABLES=(
  # Fahrzeuge (Fraktionsfahrzeuge siehe unten)
  vehicle_inventory vehicle_gloveboxinventory camper_inv character_vehicles_sync character_vehicles_tuning vehicle_key
  vehicle_tuningtime vehicle_maintenance
  # Häuser/Lager-Inhalte
  house_inventory house_expansion_inventory house_key house_renter storage_inventory storage_key storage_upgrade
  # Fraktionen/Firmen: Inhalte und Mitgliedschaften
  fraction_inventory fraction_spind fraction_laboratory_inventory fraction_member_rights farming_process_inventory
  business_member business_store_order business_rental_fleet inventory_slot_layout
  # Charakterdaten
  character_ammo_evidence character_backpack_inventory character_chats_msg character_chats character_christmas
  character_christmas_2020 character_christmas_2021 character_easter character_easter_progress character_cloth
  character_clothoutfits character_clothoutfit_names character_contacts character_crime character_crime_archive
  character_crime_case character_decorations character_emails character_facefeature character_headoverlay
  character_inventory character_lspd_information character_owngoods character_properties character_skin character_spind
  character_weapons character_achievements character_farming_skill character_route_experience character_goals
  character_calendar_settings character_phone_blocks character_phone_settings character_location_shares playerlist
  quizfight_stats duty_session org_activity_session acp_watchlist uploaded_image
  # Handy, Social, Marktplatz, Presse
  phone_group_msg phone_group_member phone_group social_comments social_likes social_follows social_reports
  social_account_log social_account_access social_posts social_profiles market_ads lifeinvader_reports news_articles news_ads
  # Wirtschaft, Freizeit
  loans lottery_tickets lottery_draws race_times race_weekly_prizes competition_catches competition_prizes season_results
  community_goal_contrib
  # Kriminalität, Justiz, Weltzustand
  warrants justice_bails justice_lawyer_licenses justice_mandates justice_search_warrants justice_search_log
  darknet_contract_messages darknet_contract_reports darknet_contract_takers darknet_contracts darknet_aliases
  crime_burglaries laundering_order fence_sale gang_territory crime_heat dealer_raid fence_closure evidence_pool
  evidence_humane weed_plant
  # Einsteiger/Werben: Startpaket + Login-Bonus erneut, Werbe-Belohnungen zählen neu
  account_starter referral_reward
  # Spieler-Logs (Admin-, Anticheat-, ACP-, Login-, Support-Logs bleiben)
  log_activity log_breaklock log_bullets log_business_money log_businessname log_company_money log_damageevent log_death
  log_fraction_money log_fractionactivity log_guncreate log_itemdelete log_itemgive log_itemmove log_itemsgiven log_itemuse
  log_lspd_akten log_money log_namechange log_packgun log_service log_tow log_vehicleenterexit log_weaponammunationcreated
  log_weaponcreated log_door_access log_service_number log_special_unit log_suspension log_license_issue log_license_ban
  log_smuggling log_dirty_money log_vehicle_maintenance log_lifeinvader loan_log faction_service_log szenario_result
  createammu creategun log_funk log_keypresss consistency_backup
  support_ticket_messages support_ticket_context support_tickets
)

# ---------- Statements in fester Reihenfolge ----------
build_sql() {
  echo "SET SESSION innodb_lock_wait_timeout = 120;"
  echo "START TRANSACTION;"
  # B1) Häuser und Lager freigeben (VOR dem Löschen von Charakteren/Firmen – Cascade!)
  exists house && echo "UPDATE house SET ownerCharacterID = NULL, ownerBusinessID = NULL, sold = 0, income = 0, open = 0;"
  exists storage && echo "UPDATE storage SET ownerCharacterID = 0, storageLevel = 1, open = 0, inUpgrade = 0;"
  # B2) Firmenbesitz an Welt-Objekten lösen (wie business/close.ts)
  exists fuelstation && echo "UPDATE fuelstation SET owningBusinessID = NULL;"
  exists oilstation && echo "UPDATE oilstation SET ownerBusinessID = NULL;"
  exists shop && echo "UPDATE shop SET ownerBusinessID = NULL, owningFrac = NULL;"
  exists tattoo_shop && echo "UPDATE tattoo_shop SET ownerBusinessID = NULL;"
  exists barbershop && echo "UPDATE barbershop SET ownerBusinessID = NULL;"
  exists tuning_store && echo "UPDATE tuning_store SET businessOwnerID = NULL;"
  # B3) Fraktionsbesitz an Welt-Objekten lösen (wie fraction/manage.ts archiveFraction)
  exists dealer && echo "UPDATE dealer SET owningFractionID = 0;"
  # B4) Fraktionen: Kasse und gekaufte Lagerstufe auf Spaltenstandard, Labore zu
  exists fraction && echo "UPDATE fraction SET money = DEFAULT(money), storageSize = DEFAULT(storageSize);"
  exists fraction_laboratory && echo "UPDATE fraction_laboratory SET locked = 1, breakable_cooldown_until = NULL;"
  exists evidence_state && echo "UPDATE evidence_state SET boxes_out = 0;"
  exists army_patrol_clearance && echo "UPDATE army_patrol_clearance SET active = 1, source = 'defcon', source_defcon = 3, current_defcon = 3, actor_char_id = NULL, actor_name = NULL, actor_fraction = NULL, actor_rank = NULL WHERE id = 1;"
  # A) Inhalte leeren (Kindtabellen zuerst)
  for t in "${DELETE_TABLES[@]}"; do exists "$t" && echo "DELETE FROM \`$t\`;"; done
  # Fahrzeuge: Fraktionsfahrzeuge bleiben (Fuhrpark), alles andere weg
  if exists character_vehicles; then
    if col character_vehicles fractionID; then
      echo "DELETE FROM character_vehicles WHERE fractionID IS NULL OR fractionID = 0;"
    else
      echo "DELETE FROM character_vehicles;"
    fi
    col character_vehicles businessID && echo "DELETE FROM character_vehicles WHERE businessID IS NOT NULL;"
  fi
  # Charaktere: Selbst-/Firmenverweise lösen, dann löschen (DELETE, id-Zähler bleibt)
  if exists characters; then
    echo "UPDATE characters SET marriedCharacterID = NULL, businessID = NULL;"
    echo "DELETE FROM characters;"
  fi
  exists business && echo "DELETE FROM business;"
  echo "COMMIT;"
}

count_sql() {
  for t in characters character_vehicles business house_inventory character_inventory fraction_inventory account_starter log_money; do
    exists "$t" && echo "SELECT CONCAT('$t: ', COUNT(*)) FROM \`$t\`;"
  done
  exists house && echo "SELECT CONCAT('house mit Besitzer: ', COUNT(*)) FROM house WHERE ownerCharacterID IS NOT NULL OR ownerBusinessID IS NOT NULL;"
  exists character_vehicles && col character_vehicles fractionID && echo "SELECT CONCAT('Fraktionsfahrzeuge (bleiben): ', COUNT(*)) FROM character_vehicles WHERE fractionID > 0;"
  exists house && echo "SELECT CONCAT('Häuser gesamt (bleiben): ', COUNT(*)) FROM house;"
  exists account && echo "SELECT CONCAT('Accounts (bleiben): ', COUNT(*)) FROM account;"
}

log "Datenbank: $DB"
"${SQL[@]}" -e "$(count_sql)"

if [[ "$MODE" != "--execute" ]]; then
  log "PROBELAUF – nichts geändert. Statements, die ausgeführt würden:"
  build_sql | sed 's/^/    /'
  exit 0
fi

# Sicherheitsnetz: frisches Backup Pflicht (der Spielserver legt beim Start und alle 4 h eins an)
if [[ "$DB" != "islandv_test" ]]; then
  newest="$(ls -1t "$BACKUPS"/backup_"$DB"_*.sql.gz 2>/dev/null | head -n 1 || true)"
  [[ -n "$newest" ]] || { log "FEHLER: kein Backup von $DB in $BACKUPS – abgebrochen."; exit 1; }
  age=$(( $(date +%s) - $(stat -c %Y "$newest") ))
  (( age < 1800 )) || { log "FEHLER: neuestes Backup ist $((age / 60)) min alt (max. 30) – erst Backup erstellen, dann wiederholen."; exit 1; }
  log "Backup vorhanden: $(basename "$newest") ($((age / 60)) min alt)"
  read -r -p "Zum Ausführen den Datenbanknamen eintippen ($DB): " answer
  [[ "$answer" == "$DB" ]] || { log "Abgebrochen."; exit 1; }
fi

build_sql | "${SQL[@]}"
log "Wipe ausgeführt. Nachher:"
"${SQL[@]}" -e "$(count_sql)"
if [[ -n "$UPLOADS" && -d "$UPLOADS" ]]; then
  find "$UPLOADS" -type f -name '*.jpg' -delete
  log "Hochgeladene Bilder gelöscht ($UPLOADS)."
fi
log "Fertig. Server starten; Startpaket und Login-Bonus bekommt jeder Account beim ersten Spawn erneut."
