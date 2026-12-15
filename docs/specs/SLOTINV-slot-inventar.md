# SLOTINV – Slot-Inventar mit Schnelltasten (Konzept, 15.12.2026)

Status: **Konzept – nicht implementiert.** Grundlage: Betreiberentscheidungen vom 15.12.2026 (siehe unten). Vor der
Umsetzung braucht es die Freigabe der offenen Punkte in Abschnitt 9.

## 1. Auftrag und Entscheidungen

Betreiberwunsch: Das Inventarsystem wird auf Slots umgestellt. Dazu kommen drei sichtbare Schnelltasten `.` `,` `-`;
liegt dort ein Item, wird es per Taste sofort benutzt (z. B. Verbandskasten, Weste, Reparaturkasten).

Entscheidungen (AskUserQuestion, 15.12.2026):

| Frage | Entscheidung |
|---|---|
| Modell | **Slots + Gewicht** – feste Plätze, das bisherige Gewichtslimit gilt weiter |
| Umfang | **Alle Inventare** – Tasche, Rucksack, Kofferraum, Handschuhfach, Lager, Haus, Spinde usw. |
| Stapel | **Stapeln + teilbar** – gleiche Items stapeln in einem Slot, Teilmengen lassen sich abteilen |

## 2. Bestand (analysiert)

- **Speicherung:** `ItemBag`/`PersistentBag` (`src/server/inventory/bag.ts`) – je Behälter `itemId → Menge`. 13 Tabellen
  (`BAG_TABLES`: `character_inventory`, `character_backpack_inventory`, `fraction_inventory`, `vehicle_inventory`,
  `vehicle_gloveboxinventory`, `camper_inv`, `house_inventory`, `house_expansion_inventory`, `storage_inventory`,
  `character_spind`, `fraction_spind`, `fraction_laboratory_inventory`, `farming_process_inventory`). Ein Datensatz je
  Item. Es gibt keine Position und keine Reihenfolge außer der Einfügereihenfolge.
- **Grenzen:** nur das Gewicht. Tasche 10 kg, Gewichts-Taschen +5 bis +20, Rucksäcke 25/30 kg, die übrigen Lager über
  Einstellungen bzw. Tabellenwerte (`maxWeight` in `ContainerView`).
- **Logik:** Alle Systeme (Shops, Jobs, Farming, Labore, Tausch, Belohnungen …) arbeiten über
  `add/take/amount` bzw. `CharacterInventory` (`canAddItem`, `hasInventorySpace`, `takeFromAnyInventory`).
  Verschieben und Ablegen laufen über das Platz-Register `slots.ts` (ADR-017: accept/release/put/drop).
- **Nicht gespeicherte Sichten:** Labor-Loot (`lootPool`) und Szenario-Lager (`szenario.ts`) sind Maps im Speicher.
- **Sonderfälle:**
  - Beweismittel Munition 375 wird je Stück einzeln mit eigenem Beweistext angezeigt (`view.ts`).
  - Reservierungen für den sicheren Tausch (`reservations.ts`).
  - `simulate()` spielt Tauschbuchungen durch.
  - Rucksäcke schließen sich gegenseitig aus.
  - Waffen haben eigene Bereiche (packen, wegwerfen, zerlegen).
- **Oberfläche:** `ui/src/components/window/Inventory.vue` (2112 Zeilen), Listen je Behälter, Ziehen zwischen Listen.
  Altes und neues Design laufen über die Theme-CSS `ui/src/style/theme/{alt,neu}/inventory.css`.
  Client→Server: `inventory_moveItem(oldInv, newInv, itemId, amount, typeId)`, `inventory_dropItems`,
  `inventory_giveItem`, `inventory_useItem`.
- **Vorhandene Schnelltasten (Bestand):** `.` = Schutzweste, `,` = Verbandskasten (`keypress/special.ts`,
  `quickUse`: eigene Animation, 5 s bzw. 3 s, Fortschrittsbalken). **`-` (MINUS) ist belegt** mit „Animation 0
  (Minus)“, einer Zweitbelegung zu Numpad 0 (Animation abbrechen).

## 3. Architektur: Slot-Anordnung über den bestehenden Behältern

**Empfehlung:** Die Mengen-Tabellen bleiben die einzige Quelle für die Mengen. Darüber liegt je Behälter eine
**Slot-Anordnung** (`SlotLayout`), die festlegt, in welchem Slot welcher Stapel liegt.

Begründung:
- Die Spiellogik ändert sich nicht. Hunderte `add/take`-Aufrufe in allen Systemen bleiben, wie sie sind; das Risiko
  von Item-Verlust oder -Duplikaten durch den Umbau bleibt klein.
- Die Migration ist rein additiv (neue Tabelle). Bestehende Daten werden weder verändert noch gelöscht, ein Rückweg
  ist jederzeit möglich (Abschnitt 6).
- Die Alternative wäre, alle 13 Tabellen auf Slot-Zeilen umzubauen: strukturelle Migration mit Datenumbau,
  Änderungen in jedem System, hohes Risiko. Abgelehnt.

### 3.1 Regeln

1. **Unverletzliche Regel:** Die Summe aller Stapel eines Items im Layout ist gleich der Menge im Behälter.
   `ItemBag.changed()` gleicht das Layout nach jeder Änderung ab.
   - Zugang: zuerst auf einen vorhandenen Stapel desselben Items (niedrigster Slot), sonst in den ersten freien Slot.
   - Abgang: aus dem kleinsten bzw. letzten Stapel; beim gezielten Slot-Vorgang aus genau diesem Slot.
2. **Kapazität:** Ein Item passt, wenn
   - das Gewicht passt (wie bisher), **und**
   - schon ein Stapel dieses Items existiert **oder** ein Slot frei ist.

   Die Prüfung kommt zentral in `canAddItem`/`hasInventorySpace` (Charakter) und in `accept()` der Plätze
   (`slots.ts`). Meldung bei vollen Slots: „Keine freien Plätze mehr“.
3. **Kein Item-Verlust:** Legt ein System ohne Prüfung etwas hinein (z. B. Admin-Befehl, Belohnung), entstehen
   **Überlauf-Slots** hinter dem Limit. Sie werden rot markiert und nehmen nichts Neues an, bis wieder Platz ist.
4. **Stapel:** unbegrenzte Stapelgröße (das Gewicht begrenzt). Derselbe Itemtyp darf durch Teilen in mehreren Slots
   liegen. Wird ein Stapel auf einen gleichen Stapel gezogen, werden beide zusammengeführt.
5. **Nicht stapelbar:** Beweismittel 375 (je Stück ein Slot mit eigenem Beweistext, wie heute je Stück angezeigt).
6. **Nicht gespeicherte Sichten** (Labor-Loot, Szenario-Lager): Slots werden nur angezeigt, ohne gespeicherte
   Anordnung und ohne Slot-Limit (wie heute nur Entnahme).

### 3.2 Slot-Anzahl (Vorschlag, alles als Einstellung in `/settings` änderbar)

| Behälter | Slots |
|---|---|
| Tasche | 25 (+5 je Gewichts-Tasche-Stufe? → Frage 9.2) |
| Rucksack 238 / 202 | 20 / 25 |
| Kofferraum | 30 |
| Handschuhfach | 6 |
| Camper | 30 |
| Fraktionslager | 100 |
| Fraktions-/Charakterspind | 20 |
| Haus / Hauserweiterung | 50 / 50 |
| Lager (`storage`) | 50 |
| Labor-Lager je Charakter | 30 |
| Verarbeiter (Farming) | 10 |

## 4. Datenbank (Migration, additiv)

Neue Tabelle `inventory_slot_layout`:

| Spalte | Typ | Bedeutung |
|---|---|---|
| `bag_kind` | `VARCHAR(24)` | Schlüssel aus `BAG_TABLES` (nur Whitelist) |
| `owner_id` | `INT` | Besitzer wie in der Mengen-Tabelle |
| `sub_id` | `INT NOT NULL DEFAULT 0` | zweiter Schlüssel (Verarbeiter) |
| `slot` | `SMALLINT` | 0-basiert; ab Limit = Überlauf |
| `item_id` | `INT` | Item |
| `amount` | `INT` | Stapelmenge |

- Primärschlüssel `(bag_kind, owner_id, sub_id, slot)`, zusätzlicher Index `(bag_kind, owner_id, sub_id)`.
- Geschrieben wird wie bei `PersistentBag`: eine Warteschlange je Behälter, Änderungen werden zusammengefasst.
- **Ohne Layout-Zeilen** (Bestandsdaten, erste Öffnung nach dem Update) wird das Layout aus der
  Einfügereihenfolge erzeugt und gespeichert.
- **Beim Laden** wird abgeglichen: Weichen Layout und Mengen voneinander ab, gelten die Mengen. Überschüsse im Layout
  werden gekürzt, fehlende Mengen in freie Slots gelegt. Jede Korrektur wird protokolliert.
- Migration über `core/migrations.ts` (neue Version, nur `CREATE TABLE IF NOT EXISTS`). Kein `backupFirst` nötig,
  weil keine Bestandsdaten geändert werden. Das tägliche Backup läuft unabhängig davon.

## 5. Events (neu, serverseitig validiert)

| Event | Argumente | Zweck |
|---|---|---|
| `inventory_moveSlot` | `fromInv, fromSlot, toInv, toSlot, amount, typeId` | Verschieben, Teilen, Zusammenführen, Tauschen von zwei Slots |
| `inventory_useSlot` | `inv, slot` | Benutzen per Doppelklick |
| `inventory_dropSlot` | `inv, slot, amount, typeId` | Wegwerfen aus einem Slot |
| `inventory_hotbarSet` | `hotbarIndex (0–2), pocketSlot \| -1` | Slot als Schnelltaste festlegen bzw. lösen |
| `press_hotbar` | `index (0–2)` | Schnelltaste gedrückt |

- **Prüfungen** (wie heute in `slots.ts` und `inventory_useItem`):
  - Behälter offen und in Reichweite (`findContainers`), Ping, gefesselt, Gefängnis, Fahrzeugregeln, Reservierungen.
  - Slot-Nummer im gültigen Bereich; im Quell-Slot liegt genug.
  - Ziel-Slot leer, gleiches Item (zusammenführen) oder, im selben Behälter, Tausch der beiden Slots.
- Beim Wechsel des Behälters laufen die **bestehenden** Platzregeln `accept/release/put` unverändert. Dazu kommt nur
  die Slot-Prüfung.
- `inventory_moveItem`, `inventory_dropItems` und `inventory_useItem` bleiben als Server-Schnittstelle erhalten
  (Durchsuchen, Geben, ältere Aufrufer). Sie wirken auf das Layout über den Abgleich aus 3.1.

## 6. Schnelltasten `.` `,` `-`

- **Hotbar:** drei feste Zuordnungen auf Slots der **Tasche** (nicht Rucksack), gespeichert je Charakter (neue
  Spalte oder eigene kleine Tabelle `character_hotbar`).
  - Anzeige im Inventar als Leiste mit den Tastenbeschriftungen `.` `,` `-`.
  - Zusätzlich eine kleine HUD-Leiste unten, beide Designs (Abschnitt 7).
- **Belegen:** Item-Slot der Tasche auf ein Hotbar-Feld ziehen. Zulässig sind nur benutzbare Items (`usable`).
  Liegt im Slot nichts mehr, bleibt das Feld leer, merkt sich aber das Item. Kommt dasselbe Item wieder in die
  Tasche, nimmt das Feld den ersten passenden Stapel.
- **Drücken:** Der Server prüft wie bei `inventory_useItem` und benutzt das Item. Für Schutzweste und
  Verbandskasten läuft weiter die bestehende Schnelltasten-Logik (`quickUse`: Animation, 5 s bzw. 3 s,
  Fortschrittsbalken). Das Verhalten der heutigen Tasten `.`/`,` bleibt so erhalten.
- **Startbelegung** (auch für bestehende Charaktere): `.` = Schutzweste, `,` = Verbandskasten, `-` = leer.
  Ohne Umgewöhnung funktionieren damit die bisherigen Tasten weiter.
- **Taste `-`:** Sie ist heute mit „Animation 0 (Minus)“ belegt. Für die Hotbar müsste diese Zweitbelegung
  entfallen; Numpad 0 bricht weiter Animationen ab. Das entfernt eine bestehende Funktion und braucht deine
  Freigabe (Frage 9.1).
- Alle Tasten sind FiveM-Keymappings, jeder Spieler kann sie in den GTA-Einstellungen umlegen.

## 7. Oberfläche (beide Designs)

- **Raster je Behälter:** 5 Spalten, quadratische Slots.
  - Im Slot: Bild, Menge, Gewicht beim Überfahren.
  - Kopf je Behälter: Gewichtsbalken „x / y kg“ und Slot-Anzeige „belegt / gesamt“.
  - Überlauf-Slots rot.
- **Bedienung:**
  - Ziehen: verschieben, zusammenführen, tauschen.
  - Umschalt+Ziehen oder Rechtsklick → „Teilen“ (Mengen-Dialog).
  - Doppelklick: benutzen.
  - Ziehen auf „Wegwerfen“: wegwerfen (mit Mengen-Dialog wie heute).
  - Ziehen auf ein Hotbar-Feld: Schnelltaste belegen.
- **Fremdes Inventar** (Durchsuchen): Raster nur lesend plus die heutigen Regeln (wegwerfen/entziehen). Kein Schlüssel-
  oder Kleidungssymbol (SEARCHUI).
- Waffen-Bereich, Ausweise, Geld und Kleidung bleiben, wie sie sind; nur die Item-Listen werden zu Rastern.
- **Altes Design** = Standard. Das neue Design bekommt das gleiche Raster über die Theme-CSS (Memory: immer
  alt + neu).
- **HUD-Hotbar:** drei kleine Felder mit Tastenbeschriftung, Item-Bild und Menge. Sie erscheint nur, wenn mindestens
  ein Feld belegt ist, und wird ereignisgesteuert aktualisiert (kein Tick).

## 8. Umsetzung in Phasen (jede einzeln getestet und gepusht)

1. **Server-Kern:**
   - `SlotLayout` mit Abgleich, Überlauf und Kapazitätsprüfung in `ItemBag`/`CharacterInventory`/`slots.ts`.
   - Migration der Tabelle `inventory_slot_layout`.
   - Unit-Tests: Abgleich, Teilen, Zusammenführen, Tauschen, Überlauf, 375, Reservierungen, `simulate()`.
2. **Events:** `inventory_moveSlot`/`useSlot`/`dropSlot` mit Validierung, eingebunden in die bestehenden
   Platzregeln. Ablauf-Tests für alle 16 Plätze.
3. **Oberfläche:** Raster in `Inventory.vue`, Theme-CSS alt und neu, UI-Tests (Event-Abdeckung,
   Laufzeit-Abdeckung).
4. **Schnelltasten:**
   - Hotbar-Speicherung und `press_hotbar`.
   - Startbelegung, damit sich die Tasten `.`/`,` nicht ändern.
   - HUD-Leiste.
5. **Lager:**
   - Slot-Anzahlen als Einstellungen.
   - Lese-Sichten (Loot, Szenario).
   - Doku: CHANGELOG, TESTCHECKLISTE, STATUS, FEATURE_INVENTORY, DECISIONS (neue ADR).

Grobe Größe: Server ca. 800–1200 Zeilen inklusive Tests, Oberfläche ein Umbau des Item-Teils von `Inventory.vue`.

## 9. Offene Fragen an den Betreiber

1. **Taste `-`:** Die Zweitbelegung „Animation abbrechen (Minus)“ entfällt zugunsten von Hotbar-Feld 3; Numpad 0
   bleibt. Einverstanden?
2. **Gewichts-Taschen (23–26):** Sollen sie zusätzlich zum Gewicht auch Slots bringen (Vorschlag: +5 Slots je Stufe)?
   Oder bleibt es beim Gewicht?
3. **Slot-Anzahlen:** Passen die Vorschläge aus 3.2 als Startwerte? (Alle sind später in `/settings` änderbar.)
4. **HUD-Hotbar:** dauerhaft sichtbar, solange belegt (Vorschlag), oder nur kurz beim Drücken einer Taste?
