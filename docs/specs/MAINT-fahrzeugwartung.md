# MAINT – Fahrzeugwartung „light“ (Ölwechsel und Reifen)

Stand 13.12.2026 (Betreiberwunsch: „Ölwechsel und Reifen, beides rein, ohne harte Strafe“). Migration V075.
Code: `src/server/vehicles/maintenance.ts` (Zustand, Menü, Aufträge, Hinweise), `src/server/vehicles/maintenance-core.ts`
(reine Logik), Einhängepunkte in `vehicles/index.ts` (Verbrauch, HUD), `vehicles/menu.ts` (Info),
`client/modules/interaction.ts` (X-Menü), `ui/src/components/hud/VehicleGui.vue` (HUD-Hinweis).
Tests: `tests/vehicle-maintenance.test.ts`.

## Bestand (geprüft)

- Kilometerstand gibt es bereits: `character_vehicles.km`, serverseitig gemessen (`vehicles/index.ts` `driveStep`,
  SEC-41): Positionsdifferenz des Fahrzeugs alle 2,5 s, Sprünge > 250 m (Teleport) und < 0,21 m zählen nicht, kein
  Client-Wert. Er wird für die Wartung unverändert genutzt (keine zweite Messung).
- Tank: `fuel`/`fuelKm` je Fahrzeug, Verbrauch in `driveStep` → Mehrverbrauch sauber umsetzbar.
- Zustand: Motor-/Karosserieschaden (`character_vehicles_sync`), Reparaturkasten (Item 2/366) – unabhängig von der
  Wartung, bleibt unverändert.
- Mechaniker: Job 3 (Rathaus), Tuning-Werkstätten (`tuning_store`, im Besitz von Firmen). Keine Öl-/Reifen-Items im
  Bestand (Item 52/212 „Öl“ sind Rohstoffe der Ölpumpe) → Material wird als Kostenanteil abgerechnet, keine neuen Items.
- Kein Fahrzeugschein-Dokument im Bestand; „Info“ im X-Menü (Fahrzeug von außen) ist die Fahrzeuginformation.

## Regeln

1. Je Fahrzeug wird der Kilometerstand der letzten Wartung gespeichert (Öl, Reifen). Fällig, sobald
   `km − letzte Wartung ≥ Intervall` (Standard Öl 2.000 km, Reifen 5.000 km).
2. Betroffen: motorisierte Landfahrzeuge (`vehicleType` 0/1, Tank > 0, nicht Anhänger/Zug). Elektro: nur Reifen.
   Fahrräder, Boote, Helikopter, Flugzeuge: keine Wartung.
3. Überfällig (Linie „kein Hardcore“): Hinweis im Fahrzeug-HUD (rotes Schraubenschlüssel-Feld „Öl“/„Reifen“), einmalige
   Meldung je Fahrer und Stand, leichter Mehrverbrauch (Öl +10 %, Reifen +5 %, je Einstellung, 0 = aus). Nie
   Motorschaden, nie Stillstand, kein Abbremsen.
4. Geschwindigkeits-/Grip-Minderung: **nicht gebaut** – der vorhandene Speed-Cap (`setVehicleSpeedCap`) gilt nur für
   Modelle mit Begrenzung (0 = keine), eine saubere Minderung für alle Fahrzeuge bräuchte Handling-Eingriffe am Client.
   Laut Auftrag nur „wenn sauber umsetzbar“; Standard war ohnehin nur Hinweis + Verbrauch.
5. Startwerte: V075 setzt für alle vorhandenen Fahrzeuge „zuletzt gewartet“ = aktueller Kilometerstand. Später gekaufte
   Fahrzeuge legt der Server beim ersten Zugriff (Fahren, Menü, HUD) mit ihrem Kilometerstand an. Liegt die letzte
   Wartung über dem aktuellen Stand (Admin-Korrektur), zählt der aktuelle Stand.
6. Wartung durch Mechaniker (Auftrag): Mechaniker = Job 3 oder Mitglied einer Firma, der eine Tuning-Werkstatt gehört.
   X auf das Fahrzeug → „Wartung“ → „Ölwechsel/Reifenwechsel durchführen (Auftrag)“. Voraussetzungen beim Start und
   nach dem Fortschrittsbalken: zu Fuß, ≤ 4 m (Abschluss ≤ 6 m), gleiche Dimension, Motor aus, keine zweite Arbeit am
   selben Fahrzeug. Halter = Eigentümer, sonst nächster Berechtigter (Schlüssel, Fraktion, Firmenschlüssel) ≤ 15 m,
   der Mechaniker selbst nur als letzte Wahl; der Halter braucht genug Bar- oder Bankgeld. Ablauf: Arbeit
   (20 s / 30 s) → Zahlungsauswahl beim Halter (bar/Karte, `economy/payment.ts`) → erst nach Zahlung gespeichert.
   Ablehnen: nichts gespeichert, Mechaniker wird informiert. Aufteilung: Mechaniker 40 % (Bank), Firma des Mechanikers
   30 % (Firmenkonto; ohne Firma bekommt der Mechaniker beides), Rest Material (verlässt den Kreislauf).
7. Selbstbedienung: Fahrzeug ≤ 30 m an einer Tankstelle oder Tuning-Werkstatt, Spieler mit Zugang zum Fahrzeug.
   Höherer Preis (Öl 600 $, Reifen 1.500 $), Dauer 30 s / 45 s, danach Zahlungsauswahl. Geld verlässt den Kreislauf.
8. Anzeige: X-Menü „Wartung“ außen (Status + verfügbare Aktionen als NativeUI) und im Fahrzeug (nur Status);
   „Info“ zeigt zusätzlich Kilometerstand und Wartungsstand; HUD-Feld nur bei Überfälligkeit.

## Daten (V075)

- `vehicle_maintenance` (PK `vehicle_id` = `character_vehicles.id`): `oil_km`, `tyres_km`, `oil_at`, `tyres_at`,
  `created_at`. Startwerte per `INSERT IGNORE … SELECT id, km, km FROM character_vehicles`.
- `log_vehicle_maintenance`: jede bezahlte Wartung (Art, Weg `mechanic`/`self`, km, Preis, Zahler, Mechaniker,
  Firma, Zeit), Indizes `(vehicle_id, created_at)`, `(created_at)`.
- Kein Fremdschlüssel (wie die übrigen Zusatztabellen); verwaiste Zeilen gelöschter Fahrzeuge sind harmlos.
- Speichern der Wartung und Protokoll in einer Transaktion; schlägt sie fehl, erstattet die Zahlungsauswahl.

## Events

| Event | Richtung | Prüfung |
|---|---|---|
| `menu_veh_maintenance(vehId)` | Client → Server | Fahrzeug ≤ 15 m, gleiche Dimension |
| `menu_in_veh_maintenance` | Client → Server | Spieler sitzt im Fahrzeug |
| `maintenance_order_oil`, `maintenance_order_tyres` | NativeUI → Server | nur nach Menü (`expectCallback`, 5 min), Menüsitzung, Mechaniker, s. Regel 6 |
| `maintenance_self_oil`, `maintenance_self_tyres` | NativeUI → Server | nur nach Menü, Menüsitzung, Zugang, Servicepunkt, s. Regel 7 |
| `vehicleGui_setVehicleData` | Server → Client | neues Feld `service` ('' oder „Öl“, „Reifen“, „Öl/Reifen“) |

## Einstellungen (Kategorie „Fahrzeugwartung“, live über /settings)

`maintenance.enabled` (an), `maintenance.oilIntervalKm` (2000), `maintenance.tyresIntervalKm` (5000),
`maintenance.oilOverdueFuelPercent` (10), `maintenance.tyresOverdueFuelPercent` (5), `maintenance.mechanicOilPrice`
(300), `maintenance.mechanicTyresPrice` (800), `maintenance.selfOilPrice` (600), `maintenance.selfTyresPrice` (1500),
`maintenance.mechanicSharePercent` (40), `maintenance.businessSharePercent` (30), `maintenance.selfServiceRange` (30 m),
Dauern `maintenance.mechanicOilSeconds` (20), `maintenance.mechanicTyresSeconds` (30), `maintenance.selfOilSeconds`
(30), `maintenance.selfTyresSeconds` (45) – im Testserver-Schnellmodus je 3 s.

## Rechte

Keine Admin-Rechte nötig. Spielerrechte ergeben sich aus Job/Firma (Mechaniker) bzw. Fahrzeugzugang (Selbstbedienung).

## Offene Fragen an den Betreiber

- Werte bestätigen: Intervalle, Preise, Anteile (40/30/30), Mehrverbrauch 10 %/5 %.
- Selbstbedienung: Geld als Senke oder Anteil an die besitzende Tankstellen-/Werkstattfirma?
- Mechaniker offline zwischen Arbeit und Zahlung: Mechanikeranteil verfällt (Firmenanteil wird gebucht) – so lassen?
- Eigene Öl-/Reifen-Items (statt Materialkosten) gewünscht? Bräuchte eine Item-ID-Spanne.
