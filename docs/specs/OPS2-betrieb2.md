# OPS2 – Betrieb Teil 2 (Betreiberwunsch 14.12.2026)

Status: Code implementiert, Syntax geprüft (tsc Server/Client/Tests), Vitest grün (tests/ops2.test.ts,
tests/support-itemflow.test.ts, tests/ops.test.ts). **Nicht ingame getestet, nicht gegen MariaDB getestet.**
Migration: V090 (`src/server/migrations/v090-ops2.ts`).

## 1. Nächtlicher Konsistenz-Check (`src/server/ops/consistency.ts`)

- Nur lesend, täglich zur Uhrzeit `ops.consistencyHour`/`ops.consistencyMinute` (Standard 04:30, zwischen Neustart 02:00,
  Log-Aufbewahrung 05:00 und Wirtschaftsbericht 06:00), abschaltbar `ops.consistency`. Verpasst = am selben Tag nachgeholt.
- Prüfungen nacheinander mit 2 s Pause, jede Abfrage `NOT EXISTS` über den Primärschlüssel der Elterntabelle und `LIMIT 201`
  (gemeldet werden höchstens 200 Bezüge, „200+“ bei mehr). Fehlende Tabellen werden übersprungen und vermerkt.
- Prüfliste (Nr. = Reihenfolge, in `/konsistenz` angezeigt):
  - Fahrzeug-Nebentabellen ohne `character_vehicles` – aus `VEHICLE_RECORD_TABLES` (vehicles/delete-records.ts) – bereinigbar
  - Schlüssel ohne Objekt/Charakter: `house_key` (Haus, Charakter), `storage_key` (Lager, Charakter), `vehicle_key` (Charakter) – bereinigbar
  - Inventare ohne Besitzer und Inventarzeilen mit Item-ID ohne `item_list`-Eintrag – Tabellen aus `BAG_TABLES` (inventory/bag.ts) – bereinigbar
  - `house_renter` ohne verkauftes Privathaus (wird beim Laden ohnehin ignoriert) bzw. ohne Charakter – bereinigbar (setzt `ownHouse` zurück)
  - nur Bericht: Fahrzeuge gelöschter Firmen / nicht vorhandener Fraktionen / nicht vorhandener Charaktere; negative Kontostände (Charakter Bar/Bank, Fraktions-, Firmenkasse)
- Ergebnis in `consistency_run` (JSON), Zusammenfassung im Wirtschafts-Tagesbericht (Abschnitt „Datenkonsistenz“) und per `/konsistenz`.
- Befehle: `/konsistenz` (letzter Lauf), `/konsistenz neu` (sofort, Admin-Log) – Recht `betrieb.consistency` (Standard ab Rang 6);
  `/konsistenz bereinigen <Nr.>` → Vorschau + 4-stelliger Code, `/konsistenz bestätigen <Code>` (60 s, einmalig) – Recht
  `betrieb.consistencyCleanup` (Standard Rang 8).
- Bereinigung in einer Transaktion: Bezüge ermitteln → Zeilen `FOR UPDATE` lesen → Lauf `cleanup` anlegen → jede Zeile vollständig
  als JSON in `consistency_backup` → genau diese Zeilen löschen (gleiche Bedingung) → bei Abweichung Rollback. Admin-Log und Server-Log.
  Wiederherstellung: Zeilen aus `consistency_backup.row_data` (per Hand). Empfehlung im Bestätigungstext: aktuelle DB-Sicherung, am besten im Wartungsmodus
  (geladene Behälter online Spieler halten unbekannte Items bis zum Neuladen im Speicher).

## 2. Item-Fluss im Support-Laptop und Dupe-Frühwarnung

- `src/server/laptop/support-itemflow.ts`, Reiter „Itemfluss“ in SUPPORT.vue (plus Knopf im Spieler-Adminpanel).
  Spielersuche wie Geldfluss, Zeitraum 1/24/72/168 h, optional eine Item-ID. Quellen: `log_itemsgiven` (Namen!), `log_itemmove`,
  `log_itemdelete` (selbst / durch andere), `log_itemuse`. Shops, Herstellung, Farming, Admin-Vergabe sind im Bestand nicht
  item-genau protokolliert und fehlen (Hinweis in der Oberfläche). Recht `support.itemflow` (Standard ab Rang 3), Admin-Log je Abruf.
- `src/server/ops/item-anomalies.ts`: je Charakter und Item erhaltene Weitergaben bzw. Entnahmen aus anderen Behältern in
  Tasche/Rucksack ab `ops.itemAnomalyAmount` Stück (Standard 500) sowie Charaktere ab `ops.itemAnomalyMoves` Verschiebungen
  (Standard 1000) in 24 h. Im Tagesbericht und als „Größte Zuwächse“ im Laptop.
- Indizes V090: `log_itemmove (charID,time)`, `(time)`; `log_itemsgiven (givenCharacterName,time)`, `(characterName,time)`, `(time)`;
  `log_itemdelete (characterID,time)`, `(iA,time)`; `log_itemuse (characterID,dateTime)`.

## 3. Wartungsmodus (`src/server/ops/maintenance.ts`)

- `/wartung an <Minuten> [Dauer] <Grund>` (Minuten 0–180 Vorlauf, 0 = sofort; Dauer optional 1–1440 Minuten → erwartetes Ende),
  `/wartung aus` (beenden bzw. Ankündigung absagen), `/wartung` (Stand). Recht `betrieb.maintenance` (Standard ab Rang 6 wie /restart).
- Countdown-Meldung an alle bei Start und je Minute. Danach Einstellung `ops.maintenance` = an (auch direkt in /settings schaltbar,
  überlebt Neustarts). Grund/Beginn/Ende in `ops_maintenance`; laufende Ankündigung wird nach Neustart mit Restzeit fortgesetzt.
- Verbinden nur mit Recht `betrieb.maintenanceJoin` (Standard ab Rang 1); Prüfung in `auth/connect.ts` nach Bann/Discord-Prüfung.
  Text: „Der Server ist im Wartungsmodus. Grund: … Voraussichtlich bis HH:MM Uhr (noch ca. N Minuten).“
- Beim Beginn werden verbundene Spieler ohne das Recht getrennt (normaler Verlassen-Ablauf mit Speichern), abschaltbar `ops.maintenanceKick`.
- admin/restart.ts unverändert: dessen Sperre (`world.allowConnect`) wird zuerst geprüft.

## 4. Heartbeat (`src/server/ops/heartbeat.ts`)

- Alle 60 s ausgehend an Convar `islandv_heartbeat_url` (nur secrets.cfg; in secrets.cfg.example auskommentiert), Schalter `ops.heartbeat`.
- Uptime Kuma (`/api/push/`): GET mit `status=up|down`, `msg=Spieler N, DB ok (x ms)`, `ping`. Healthchecks (hc-ping.com, `/ping/…`, UUID-Pfad):
  POST mit Statustext, bei DB-Ausfall `…/fail`. Sonst POST mit Statustext.
- Zeitlimit 10 s (DB-Messung 5 s); im Dienst Intervall/Kulanz ≥ 120 s. Log nur bei Zustandswechsel, URL geschwärzt (nur Schema/Host).
- Kein eingehender Endpunkt (siehe core/monitoring.ts).

## 5. Zentrale Lösch-Routinen – Bewertung

- Fahrzeuge: `vehicles/delete-records.ts` (vorhanden, vom Konsistenz-Check mitbenutzt).
- Firmen: `business/index.ts deleteBusiness` gibt Immobilien frei und löscht Mitglieder, lässt aber `character_vehicles.businessID`
  stehen → Fahrzeuge gelöschter Firmen; die Konsistenzprüfung meldet sie (nur Bericht). Entscheidung offen (Betreiber).
- Charaktere: im Code gibt es kein hartes Löschen (`DELETE FROM characters` kommt nicht vor) → keine zentrale Routine nötig.
  Verwaiste Charakterbezüge entstehen nur durch Hand-Eingriffe in der DB und werden vom Konsistenz-Check gefunden.
