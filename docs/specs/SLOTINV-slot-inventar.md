# SLOTINV – Slot-Inventar mit Schnelltasten (Konzept, 15.12.2026)

Status: **Phase 1 implementiert (15.12.2026)** – Server-Kern (`inventory/slot-layout.ts`, `slot-store.ts`, `slot-config.ts`), Migration V101, Anbindung an `ItemBag`/`CharacterInventory`/Tasche/Rucksack/Geben, Tests `tests/slot-inventory.test.ts`. Limits erst mit `inventory.slotsEnforced` (aus bis Phase 3). **Phase 2 implementiert (15.12.2026):** `inventory/slot-events.ts` (inventory_moveSlot/dropSlot/useSlot über die bestehenden Wege mit Slot-Hinweisen `SlotLayout.setHints`), Slot-Anordnung im Inventar-JSON (`slotLayouts`), Client-Weiterleitung, Tests in `tests/inventory-flow.test.ts`. **Phase 3 implementiert (15.12.2026):** Raster `ui/src/components/window/inventory/SlotGrid.vue` in `Inventory.vue` für Tasche, Rucksack, Kofferraum, Fraktionslager, Camper, Lager/Spind, Werkbank/Labor, Haus, Ausbau-Lager und Handschuhfach; CSS alt `style/inventory_slots.css`, neu `theme/windows/inventory_slots.css`; Tests `tests/ui-slotgrid.test.ts`. `inventory.slotsEnforced` bleibt bis zum Ingame-Test aus (Betreiber schaltet in /settings ein). **Phase 4 implementiert (15.12.2026):** `press_hotbar` (`keypress/special.ts`), Tasten . , - (`client/modules/keybinds.ts`), Minus-Zweitbelegung entfernt; Tests in `tests/inventory-flow.test.ts`. **Phase 5 implementiert (15.12.2026):** Slot-Anzahlen aller 13 Lagerarten in /settings geprüft, Raster für Lager ohne Anordnung, Abschluss-Doku. **Alle Phasen implementiert; ingame nicht getestet.** Entscheidung: ADR-042.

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
| Tasche | 25, mit Gewichts-Tasche 23/24/25/26: 30/35/40/45 (+5 je Stufe) |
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
| `press_hotbar` | `index (0–2)` | Schnelltaste gedrückt |

- **Prüfungen** (wie heute in `slots.ts` und `inventory_useItem`):
  - Behälter offen und in Reichweite (`findContainers`), Ping, gefesselt, Gefängnis, Fahrzeugregeln, Reservierungen.
  - Slot-Nummer im gültigen Bereich; im Quell-Slot liegt genug.
  - Ziel-Slot leer, gleiches Item (zusammenführen) oder, im selben Behälter, Tausch der beiden Slots.
- Beim Wechsel des Behälters laufen die **bestehenden** Platzregeln `accept/release/put` unverändert. Dazu kommt nur
  die Slot-Prüfung.
- `inventory_moveItem`, `inventory_dropItems` und `inventory_useItem` bleiben als Server-Schnittstelle erhalten
  (Durchsuchen, Geben, ältere Aufrufer). Sie wirken auf das Layout über den Abgleich aus 3.1.

## 6. Schnelltasten `.` `,` `-` (Betreiberentscheidung 15.12.2026)

- **Die ersten drei Slots der Tasche sind die Schnelltasten-Slots.** Slot 1 = `.`, Slot 2 = `,`, Slot 3 = `-`.
  **Geändert 17.12.2026 (HOTROW, Betreiber):** Schnelltasten in **Reihe 2**: Slot 5 = `.`, 6 = `,`, 7 = `-` (0-basiert 4–6,
  `slot-config.ts` QUICK_SLOT_FIRST). Neue Items belegen sie nur, wenn sonst nichts frei ist (`SlotLayout` Option
  `reserved`). V115 tauscht gespeicherte Taschen-Anordnungen 0–2 ↔ 4–6 (Backup vorher), damit jede Taste ihre Belegung behält.
  Inventar-JSON: `quickFrom` (erster Schnelltasten-Slot) und `columns` (4).
  Im Inventar trägt jeder dieser Slots die Tastenbeschriftung, damit sichtbar ist, welche Taste ihn auslöst.
  Es gibt **keine HUD-Leiste** und keine eigene Hotbar-Speicherung: Belegt wird, indem man ein Item in einen dieser
  Slots zieht.
- **Drücken:** `press_hotbar(index)`. Der Server nimmt das Item aus Tasche-Slot `index`, prüft wie bei
  `inventory_useItem` (benutzbar, Ping, Fahrzeug, gefesselt, Gefängnis, Reservierung) und benutzt es. Für
  Schutzweste und Verbandskasten läuft weiter die bestehende Logik `quickUse` (Animation, 5 s bzw. 3 s,
  Fortschrittsbalken). Ein leerer Slot oder ein nicht benutzbares Item löst nichts aus (kurze Meldung).
- **Übergang für Bestandsspieler:** Beim ersten Erzeugen des Layouts kommt eine vorhandene Schutzweste in Slot 1
  (`.`) und ein Verbandskasten in Slot 2 (`,`). So funktionieren die bisherigen Tasten `.`/`,` ohne
  Umgewöhnung weiter.
- **Neue Items** füllen zuerst Slot 4 und folgende. Die Schnelltasten-Slots werden nur belegt, wenn sonst kein Platz
  ist oder der Spieler das Item selbst hineinzieht. So landet nicht zufällig etwas auf einer Taste.
- **Taste `-`:** Die Zweitbelegung „Animation 0 (Minus)“ entfällt (freigegeben 15.12.2026); Numpad 0 bricht weiter
  Animationen ab.
- Alle Tasten sind FiveM-Keymappings, jeder Spieler kann sie in den GTA-Einstellungen umlegen.

## 7. Oberfläche (beide Designs)

- **Raster je Behälter:** 5 Spalten, quadratische Slots. **Geändert 17.12.2026 (HOTROW): 4 Spalten** (inventory_slots.css,
  Listen-Raster ohne Anordnung ebenfalls 4 je Reihe).
  - Im Slot: Bild, Menge, Gewicht beim Überfahren.
  - Kopf je Behälter: Gewichtsbalken „x / y kg“ und Slot-Anzeige „belegt / gesamt“.
  - Überlauf-Slots rot.
- **Bedienung:**
  - Die ersten drei Tasche-Slots tragen die Beschriftung `.` `,` `-` (Schnelltasten-Slots).
  - Ziehen: verschieben, zusammenführen, tauschen.
  - Umschalt+Ziehen oder Rechtsklick → „Teilen“ (Mengen-Dialog).
  - Doppelklick: benutzen.
  - Ziehen auf „Wegwerfen“: wegwerfen (mit Mengen-Dialog wie heute).
- **Fremdes Inventar** (Durchsuchen): Raster nur lesend plus die heutigen Regeln (wegwerfen/entziehen). Kein Schlüssel-
  oder Kleidungssymbol (SEARCHUI).
- Waffen-Bereich, Ausweise, Geld und Kleidung bleiben, wie sie sind; nur die Item-Listen werden zu Rastern.
- **Altes Design** = Standard. Das neue Design bekommt das gleiche Raster über die Theme-CSS (Memory: immer
  alt + neu).

## 8. Umsetzung in Phasen (jede einzeln getestet und gepusht)

1. **Server-Kern:**
   - `SlotLayout` mit Abgleich, Überlauf und Kapazitätsprüfung in `ItemBag`/`CharacterInventory`/`slots.ts`.
   - Migration der Tabelle `inventory_slot_layout`.
   - Unit-Tests: Abgleich, Teilen, Zusammenführen, Tauschen, Überlauf, 375, Reservierungen, `simulate()`.
2. **Events:** `inventory_moveSlot`/`useSlot`/`dropSlot` mit Validierung, eingebunden in die bestehenden
   Platzregeln. Ablauf-Tests für alle 16 Plätze.
3. **Oberfläche:** Raster in `Inventory.vue`, Theme-CSS alt und neu, UI-Tests (Event-Abdeckung,
   Laufzeit-Abdeckung).
4. **Schnelltasten:** `press_hotbar` auf die Tasche-Slots 1–3, Tasten `.` `,` `-`, Startbelegung
   Weste/Verband, Minus-Zweitbelegung entfernen.
5. **Lager:**
   - Slot-Anzahlen als Einstellungen.
   - Lese-Sichten (Loot, Szenario).
   - Doku: CHANGELOG, TESTCHECKLISTE, STATUS, FEATURE_INVENTORY, DECISIONS (neue ADR).

Grobe Größe: Server ca. 800–1200 Zeilen inklusive Tests, Oberfläche ein Umbau des Item-Teils von `Inventory.vue`.

## 9. Entscheidungen zu den offenen Fragen (15.12.2026)

1. **Taste `-`:** wird Schnelltaste 3; „Animation abbrechen“ nur noch mit Numpad 0.
2. **Gewichts-Taschen:** zusätzlich +5 Slots je Stufe.
3. **Slot-Anzahlen:** Startwerte wie in 3.2.
4. **Anzeige:** keine HUD-Leiste; die Schnelltasten-Slots sind die ersten drei Tasche-Slots mit Tastenbeschriftung
   im Inventar.

Status: Phasen 1–5 umgesetzt (ingame nicht getestet).

## 10. Umsetzung Phase 2 (15.12.2026)

- **Slot-Hinweise statt eigener Buchungswege:** Die Slot-Events rufen moveItem/dropItem/useItemFromPocket auf, also dieselben Prüfungen wie bisher. Vorher setzen sie in der Anordnung einen Hinweis, aus welchem Slot genommen und in welchen gelegt wird (`SlotLayout.setHints`); danach werden die Hinweise immer gelöscht. So gibt es keinen zweiten Buchungsweg, und die Mengen-Regel bleibt unverletzlich.
- **Item und Menge nur vom Server:** Der Client nennt nur Behälter, Slot und Menge; das Item kommt aus der Anordnung des Servers, die Menge ist auf den Stapel begrenzt.
- **Tausch über Behältergrenzen gibt es nicht:** Ein belegter Ziel-Slot mit anderem Item wird abgelehnt („Der Platz ist belegt!“). Im selben Behälter werden ganze Stapel getauscht.
- **Lager:** Nur gerade offene Lager mit Behälter (findContainers); Lagerhalle und Spinde werden über spind unterschieden. Anzeige-Lager (Labor-Loot, Szenario) haben keine Anordnung.
- **Benutzen:** Nur aus der Tasche (wie inventory_useItem). Benutzungen mit Fortschrittsbalken nehmen das Item erst später; dann vom höchsten Stapel desselben Items (Menge stimmt).
- **Daten für die Oberfläche:** `slotLayouts` im Inventar-JSON: je Behälter `{ limit, quick, stacks: [[Slot, Item, Menge]] }`; Slots ≥ limit sind Überlauf.

## 11. Umsetzung Phase 3 (15.12.2026)

- **Raster nur mit Server-Anordnung:** Ein Behälter wird als Raster gezeigt, sobald `slotLayouts` ihn enthält; sonst bleibt die bisherige Liste (Labor-Loot, Humanlabor, Staatsbank, Szenario-Lager, Flecca). Ziehen zwischen Liste und Raster läuft über den bisherigen Weg (inventory_moveItem).
- **Zellen:** Slots 0 … limit−1 plus Überlauf-Slots dahinter (rot). Bild, Menge, Tooltip mit Name, Menge, Gewicht, Schnelltaste bzw. Beweistext (375 je Feld).
- **Bedienung:** Ziehen (gleicher Behälter sofort, anderer Behälter mit Mengen-Dialog, Vorschlag nach freiem Gewicht), Umschalt+Ziehen oder Rechtsklick → Teilen (Hälfte vorgeschlagen; Ziel ist das erste freie Feld, Schnelltasten-Felder zuletzt), Doppelklick bzw. Menü → Benutzen (nur Tasche), Ziehen auf „Wegwerfen“ bzw. Menü → Wegwerfen (inventory_dropSlot), im Geben-Modus Menü → Geben.
- **Ziel beim Loslassen:** aus dem Element unter dem Mauszeiger (`data-panel`/`data-slot`), Hover nur als Rückfall – schnelle Bewegungen verlieren das Ziel nicht. Das Zieh-Bild hat `pointer-events: none`.
- **Fremdes Inventar / Geben-Modus:** Raster nur lesend; Wegwerfen beim Durchsuchen über inventory_dropItem_other wie bisher.
- **Server-Inventarnummern:** Lager-Panel 8 → Spind 14/15 (spindInv), Werkbank-Panel 9 → Labor 11 – gleiche Umrechnung wie moveitem.
- **Design-Vorschau:** `ui/src/preview/fixtures.json` enthält eine Tasche mit Slot-Anordnung (localhost `?design=1&w=Inventory`).

## 12. Umsetzung Phase 4 (15.12.2026)

- **press_hotbar(index 0–2)** ersetzt press_dot/press_comma. Server prüft Index, Ping, tot, gefesselt (beide Arten), Gefängnis, laufende Benutzung.
- **Weste (10/201) bzw. Erste-Hilfe-Kasten (1/365) im Feld:** bestehende quickUse-Logik (Animation, 5 s bzw. 3 s, Fortschritt), verbraucht genau dieses Item; der Abgang geht über den Slot-Hinweis aus dem gedrückten Feld.
- **Anderes Item:** wie Benutzen aus dem Slot (useSlot → useItemFromPocket, alle Prüfungen einschließlich Tausch-Reservierung). Nicht benutzbar (Katalog `usable`) → kurze Meldung.
- **Leeres Feld:** `.`/`,` verhalten sich wie bisher (Weste bzw. Verband aus Tasche oder Rucksack, Dienst-/Zivilvariante) – so geht die bisherige Funktion „Weste/Verband aus dem Rucksack“ nicht verloren. `-` meldet „nicht belegt“.
- **Paintball/Fraktionskampf:** `.`/`,` geben Weste/Heilung ohne Item wie im Bestand, unabhängig von der Belegung.
- **Client:** Bindungsnamen `press_dot`/`press_comma` bleiben (Umbelegungen der Spieler bleiben erhalten), neu `hotbar_3` auf MINUS; Bedingungen wie bisher (nicht gesperrt, kein Fenster offen, zu Fuß frei), 500-ms-Sperre je Taste.
- **Startbelegung** Weste → `.`, Verband → `,` gibt es seit Phase 1 (`arrangeQuickSlots` beim ersten Aufbau der Anordnung).

## 13. Umsetzung Phase 5 (15.12.2026)

- **Slot-Anzahlen:** Alle 13 Lagerarten aus `BAG_TABLES` haben eine Einstellung unter /settings → Inventar (`inventory.slots.*`, Startwerte wie 3.2); keine Lagerart fällt auf den festen Rückfallwert.
- **Lese-/Sonderlager als Raster:** Labor (Panel 4), Humanlabor (5), Staatsbank (6), Flecca (11) und Labor-Loot/Szenario-Lager (16) haben keine gespeicherte Anordnung. Die Oberfläche zeigt sie als Raster in Listenreihenfolge (`listGridLayout`, Kennzeichen `list: true`, Kopf „n Gegenstände“, kein Überlauf). Ziehen aus diesen Rastern und in sie hinein läuft über inventory_moveItem (Mengen-Dialog wie bisher), Wegwerfen nur in Labor/Humanlabor/Staatsbank wie bisher; kein Teilen, kein Benutzen.
- **Slot-Ziehen auf ein Panel ohne Feld** (Rand, Kopf, Listen-Raster): bisheriger Weg inventory_moveItem in dieses Panel.
- **Behoben:** Die Listen unter den Rastern wurden nicht ausgeblendet (`v-show` unterliegt Bootstraps `.d-flex { display: flex !important }`); jetzt Klasse `slot_list_hidden`. Der Platzhalter beim Ziehen erscheint nur noch in Listen, nicht in Rastern.
