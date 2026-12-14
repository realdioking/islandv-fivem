# ECO2 – Kontoauszug, Firma sauber schließen, sicherer Tausch, Hehler-Rückfall (14.12.2026)

Status: Code implementiert, Syntax/Typen geprüft, Vitest-Tests erfolgreich. **Nicht ingame getestet.**
Betreiber-Rahmen: kein Hardcore-RP, keine Rechnungen/Invoices.

## 1. Kontoauszug (economy/bank-statement.ts)

- Bisher zeigten Handy-Banking und Geldautomat nur `c.atmHistory` (Buchungen der laufenden Sitzung, nur im Speicher).
  Diese Liste bleibt unverändert („Diese Sitzung“); neu ist der Reiter „Kontoauszug“.
- Quelle: `log_money`, nur Zeilen des eigenen Charakters (die Charakter-ID setzt der Server, der Client sendet nur
  Quelle, Richtung, Art, Cursor).
- Zeitraum: 30 Tage, höchstens so lange wie `log_money` aufbewahrt wird (log-retention.ts, Kategorie „support“,
  Einstellung `logs.supportDays`, Standard 30, Minimum 7). Hinweis: Die Aufbewahrung ist 30 Tage, nicht 90.
- Filter: Richtung (Alle / Eingänge / Ausgänge), Art (Konto / Bargeld / Beides; Standard Konto).
- Seiten: Keyset über (`date`, `id`), 25 Zeilen je Seite, Index `idx_lm_char_date` (V047). Kein OFFSET.
- Ort: `phone` = Handy im Inventar; `atm` = dieselbe Prüfung wie Abheben/Einzahlen (`atAtm`: am Automaten, nicht tot/
  gefesselt, Ping).
- Texte: eigener Vorsatz „Vorname Nachname(Account)“ entfernt, fremde Accountnamen „Name(acc)“ ausgeblendet.
- Events: `bank_statement(source, dir, kind, cursor)` (Ratenlimit-Gewicht 3) → `bank_statementResult(source, json)`
  → Client ruft `banking.setStatement` bzw. `Atm.setStatement`.
- UI: `smartphoneApps/bankStatement.vue` (Alt- und Neu-Design), eingebunden in `banking.vue` (beide Designs) und
  `Atm.vue` (Ansicht „Kontobewegung“, Umschalter oben – keine fünfte Schaltfläche, damit das Layout bleibt).

## 2. Firma sauber schließen (business/close.ts, business/index.ts deleteBusiness)

- Dialog nennt Kassenstand und Zahl der Firmenfahrzeuge.
- Ablauf: Mietflotte aus dem Speicher (kein neues Angebot) → laufende Firmenmieten beenden (Fahrzeug eingeparkt, Mieter
  erhält volle Kaution, vehicles/rental.ts `endBusinessRentals`) → ausgeparkte Firmenfahrzeuge speichern (bleiben
  ausgeparkt, Fahrer werden nicht herausgesetzt) → **eine Transaktion** `deleteBusinessRecords`:
  Kasse → Bankkonto des Inhabers (`creditBankInTx`, Eintrag in `log_business_money`), Firmenfahrzeuge →
  `ownerCharacterID = Inhaber`, `businessID = NULL`, Mitarbeiter `businessID = NULL`, Mietflotte/Mitglieder/
  Warenbestellungen gelöscht, Immobilien frei, Firma gelöscht → Speicher nachziehen (Konto, Mitarbeiter, Immobilien,
  Fahrzeug-Besitz, Firmenschlüssel).
- `characters.businessID` wird jetzt NULL statt 0 (Fremdschlüssel auf `business.id` im Basisschema).
- Tabellenlisten und Schemaabgleich: tests/business-close.test.ts.

## 3. Sicherer Tausch (economy/trade.ts, inventory/reservations.ts, ui Trade.vue)

- Start: `/tausch <ID | Vorname Nachname>` oder X-Menü „Tauschen“ (`menu_ped_trade`); Gegenüber bestätigt per
  Ja/Nein-Dialog (30 s). Anfragen höchstens alle 10 s je Spieler.
- Fenster „Trade“: eigene Tasche, eigenes Angebot (Items + Bargeld), Angebot des Gegenübers; „Bereit“ und
  „Tausch bestätigen“. Jede Änderung setzt Bereit/Bestätigt beider Seiten zurück.
- Abschluss bei der zweiten Bestätigung: alle Prüfungen erneut (Nähe ≤ 3 m, Dimension, nicht tot/gefesselt/im
  Fahrzeug, kein itemUse, Standard-Ped, kein Knast, Besitz, Taschenregeln, Platz nach `receivePlacement` auf Kopien
  beider Inventare, Bargeld) und synchrone Buchung – alles oder nichts.
- Reservierung: angebotene Stück nicht benutzen/ablegen/geben/verschieben. Andere Entnahmewege fängt die
  Schlussprüfung ab.
- Abbruch: Disconnect, Tod, > 5 m Entfernung/andere Dimension, 5 min Zeitlimit, Abbrechen/Fenster schließen.
- Protokoll: `log_itemsgiven` je Item (mit „Tausch <Nr>“), `log_money` für Bargeld, Serverlog.
- Nicht tauschbar: Item 212; Item 227 nur für das FIB (wie inventory_moveItem). Nur Tasche, nicht Rucksack.

## 4. Hehler-Rückfall (crime/fence.ts creditUnloaded)

- Schwarzgeld ist Item 710 (Tabelle `character_inventory`, eindeutiger Schlüssel `character_id, item_ID`).
  Der Rückfall bucht volle 100-$-Bündel jetzt per DB als Schwarzgeld (Zuschlag auf die vorhandene Menge), Rest unter
  100 $ aufs Bankkonto – in einer Transaktion mit `fence_sale` und `log_dirty_money`.

## Migrationen

V086/V087 zugewiesen, **nicht benötigt** (Index `idx_lm_char_date` aus V047 reicht; keine Schemaänderung nötig).
