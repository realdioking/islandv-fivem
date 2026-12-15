# CRIME2 – Schwarzgeld, Geldwäsche und Schmuggel (See/Luft) mit Army-Radar

Stand 13.12.2026 (Betreiberwunsch, freigegeben). Migration **V071** (`src/server/migrations/v071-crime2.ts`).
Code: `src/server/economy/laundering.ts`, `src/server/economy/smuggling.ts`. Tests: `tests/crime2-laundering.test.ts`,
`tests/crime2-smuggling.test.ts`. Linie: kein Hardcore, kein Auto-Bann, Geld kaufmännisch gerundet, alle Zahlen als
Einstellung (`/settings`, Kategorien „Geldwäsche“ und „Schmuggel“), Schnellmodus für lange Zeiten.

## 1. Schwarzgeld (Item)

- Item **710 „Schwarzgeld“** = Bündel à **100 $**, Gewicht **0,01 kg** (= 0,1 kg je 1.000 $; `item_list.weight` hat nur
  zwei Nachkommastellen, deshalb Bündel statt 1 $ je Stück – 1 $-Stücke hätten außerdem den Anti-Cheat-Item-Hinweis
  ausgelöst). Bild `other/dirtymoney.png` (Kopie des vorhandenen Menü-Icons `moneybag.png`). Nicht benutzbar, Preis 0.
- `giveDirtyMoney(c, amount, source?)` (exportiert): Betrag wird **kaufmännisch auf volle 100 $** gerundet und als
  Bündel ins Inventar gelegt (Tasche, sonst Rucksack; passt beides nicht, trotzdem in die Tasche – Belohnungen gehen nie
  verloren). Rückgabe: tatsächlich ausgegebener Betrag in $ (0 = nichts, z. B. < 50 $ oder Item fehlt im Katalog).
  Jeder Zugang/Abgang landet in `log_dirty_money`.
- Bestehende Auszahlungen bleiben **normales Bargeld**. Je Quelle schaltbar (Standard **aus**):
  `laundering.dirtyDealer` (Dealer-Verkäufe), `laundering.dirtyShopRob` (Ladenraub), `laundering.dirtyProtection`
  (Schutzgeld). Umgestellt über `payCrimeMoney(...)`; fällt die Schwarzgeld-Ausgabe aus, wird wie bisher bar gezahlt.
  Szenarien zahlen im Bestand Items (kein Geld) – nichts umzustellen. Farming-Händler sind gemischt legal/illegal
  und bleiben unverändert (offener Punkt).
- Polizei: Schwarzgeld ist ein normales Item → Durchsuchen/Beschlagnahmen über das vorhandene Inventar.
- Bezahlen mit Schwarzgeld: Im Bestand gibt es keine illegalen Händler mit Zahlungsauswahl (`requestPayment` nur in
  legalen Systemen) – **nicht angebunden** (offener Punkt).

## 2. Geldwäsche

Befehl `/waschen <Betrag>` (Vielfaches von 100 $), `/waschen abholen`, `/waschen` (Status).

| Weg | Ort | Voraussetzung | Ergebnis |
|---|---|---|---|
| Firma | Businesskonto-Punkte (`BANK_POINTS`, 2,5 m) | Firma mit Kennzeichen „wäscht“ (`business.launders`, Admin), Mitglied mit Inhaber/Mitinhaber/Kontorecht | nach Dauer automatisch **aufs Firmenkonto** (Buchungstext „Bareinnahmen“) |
| NPC-Wäscher | Wäscher-Punkte (`laundering_point`, 3 m, mit Ped) | keine | nach Dauer **Abholung** mit `/waschen abholen` an einem Wäscher |

- Gebühr (Firma 25 %, NPC 30 %), Mindestbetrag 1.000 $, Tageslimit je Charakter 50.000 $ (beide Wege zusammen) und je
  Firma 150.000 $ (Kalendertag, Serverzeit), Dauer Firma 30 min / NPC 20 min (Schnellmodus 30 s).
- Risiko: Mit 5 % (Firma) bzw. 10 % (NPC) bekommt das FIB im Dienst eine Verdachtsmeldung (Name, Betrag, Firma/Ort).
- Ablauf sicher: Sperre je Charakter/Firma, Bündel werden nach den DB-Prüfungen und **vor** dem Speichern abgezogen;
  scheitert das Speichern, gibt es sie zurück. Gutschrift/Abholung mit bedingtem Statuswechsel (`WHERE status = …`),
  Abholung in einer Transaktion mit `FOR UPDATE`. Existiert die Firma bei Fertigstellung nicht mehr, wird der Auftrag
  zur Bar-Abholung (Wäscher oder Businesskonto-Punkt).
- Tabelle `laundering_order` (Status `pending` → `credited` | `ready` → `collected`) ist zugleich das Protokoll.
- Admin `/waschadmin firma <ID> an|aus|list`, `/waschadmin punkt add <Name>|remove <ID>|list` (Recht
  `laundering.manage`, Standard ab Rang 6). Wäscher-Punkte legen einen Ped an (`ped`, `reloadPeds`). **Ohne gesetzten
  Punkt gibt es keinen NPC-Wäscher** (keine erfundenen Koordinaten).

## 3. Schmuggel

Befehl `/schmuggel` (Status, Wegpunkt zum nächsten Startpunkt), `/schmuggel start`, `/schmuggel abbrechen`.

- Routen (`smuggle_route`): Art `sea` (Boot) oder `air` (Heli/Flugzeug), Start- und Abgabepunkt. Vorbelegt aus
  vorhandenen Garagen-Datenpunkten: Vespucci-Bootsgarage → Bootsgarage Paleto (See), Bootsgarage Chumash → Boot Cayo
  Perico (See), Grapeseed-Flughafen → Island Heli Garage (Luft), Sandy-Flughafen → Heli-Garage LSIA (Luft).
- Start (10 m am Startpunkt, Dimension 0): nur Zivilisten und Fraktionen ab ID 10 (wie Ladenraub), nicht tot/gefesselt,
  Mindestzahl Army im Dienst (1) und Staat (SAPD/FIB/DOJ/Army) im Dienst (4) – Schnellmodus 0, höchstens 3 Aufträge
  gleichzeitig, Abklingzeit je Spieler 60 min und je Fraktion 30 min (Schnellmodus 30 s), Platz für die Kiste.
  Spieler bekommt Item **711 „Schmuggelkiste“** (5 kg) und einen Wegpunkt zum Ziel. Zeitlimit 40 min.
- Serverseitiger Takt **2 s** über die Spielerposition: Fahrzeugart aus dem Fahrzeugregister (`vehicleType` 2 Boot,
  3 Heli, 4 Flugzeug; sonst `GetVehicleType`). Abgabe automatisch im richtigen Fahrzeugtyp im Radius (See 30 m,
  Luft 60 m), wenn mindestens 50 % der Luftlinie Start→Ziel im passenden Fahrzeug zurückgelegt wurden (gegen Abkürzung
  per Auto). Kiste muss in Tasche/Rucksack sein.
- Army-Radar (`smuggle_radar_zone`, Kreise, Art `sea`/`air`/`both`): Ist ein Schmuggler im passenden Fahrzeug in einer
  Zone – Luft nur **über 80 m Höhe** (z über Meeresspiegel; tief fliegen = unsichtbar) –, erhält die Army im Dienst alle
  10 s eine Ortung (blinkender Blip über das vorhandene Client-Event `radar_mark`, 8 s sichtbar, Fahrzeug-ID für
  `/abfangen`). Beim Betreten einer Zone eine Textmeldung. Vorbelegte Zonen: Luftraum Fort Zancudo, Küste Paleto Bay,
  Cayo Perico, Luftraum LSIA (Mittelpunkte aus Datenpunkten).
- Belohnung: See 10.000 $, Luft 15.000 $, als Schwarzgeld (`smuggling.rewardDirty`, Standard an) über `giveDirtyMoney`
  oder als Bargeld.
- Fehlschläge (fair, keine Strafe außer der Abklingzeit): Tod, Verlassen des Servers, Zeitlimit, Abbruch → Kiste
  verschwindet. Kiste weg (z. B. **beschlagnahmt** durch Army/Polizei über Durchsuchen) → Auftrag gescheitert. Kisten
  ohne Auftrag werden beim Einloggen entfernt.
- Protokoll `log_smuggling`. Admin `/schmuggeladmin route add <see|luft> <Name>|ziel <ID>|an <ID>|aus <ID>|list`,
  `/schmuggeladmin zone add <Radius> <see|luft|beide> <Name>|remove <ID>|list` (Recht `smuggling.manage`, ab Rang 6).

## 4. Einstellungen

Geldwäsche: `laundering.feeBusinessPercent`, `laundering.feeNpcPercent`, `laundering.minAmount`,
`laundering.dailyLimitCharacter`, `laundering.dailyLimitBusiness`, `laundering.durationBusiness`,
`laundering.durationNpc`, `laundering.reportChanceBusiness`, `laundering.reportChanceNpc`, `laundering.dirtyDealer`,
`laundering.dirtyShopRob`, `laundering.dirtyProtection`.
Schmuggel: `smuggling.rewardSea`, `smuggling.rewardAir`, `smuggling.rewardDirty`, `smuggling.minArmyOnDuty`,
`smuggling.minStateOnDuty`, `smuggling.maxActive`, `smuggling.playerCooldown`, `smuggling.fractionCooldown`,
`smuggling.timeLimit`, `smuggling.startRadius`, `smuggling.deliveryRadiusSea`, `smuggling.deliveryRadiusAir`,
`smuggling.minCraftSharePercent`, `smuggling.airMinAltitude`, `smuggling.pingIntervalSeconds`,
`smuggling.pingVisibleSeconds`.

## 5. Offene Fragen an den Betreiber

1. Werte (Gebühren, Limits, Dauern, Belohnungen, Risiko) bestätigen.
2. Firmen-Kennzeichen „wäscht“ durch Admin (gewählt) oder durch den Inhaber selbst?
3. Verdachtsmeldung an das FIB mit Namen (gewählt) oder anonym?
4. NPC-Wäscher-Standorte ingame setzen (`/waschadmin punkt add`).
5. Farming-Händler (illegal) und Bezahlung mit Schwarzgeld bei illegalen Händlern: gewünscht? (derzeit nicht angebunden)
6. Item-IDs 710/711 (eigene Spanne, kollisionsfrei zu den parallel vergebenen Items) bestätigen.

## Nachtrag 15.12.2026 – Seerouten auf offener See (V105 SEAROUTE)

Betreiber: „die Boot-Touren müssen mehr auf dem offenen Meer sein und nicht an den Garagen“. Start und Ziel der vier Seerouten liegen jetzt an Übergabepunkten 1–2 km vor der Küste (Vespucci −2700/−1700, Paleto Bay −2400/6900, Chumash −4100/1800, Cayo Perico 4300/−4000), nur wenn der Punkt noch auf der alten Garagen-Koordinate lag. Start auf See vom Boot aus mit `smuggling.startRadiusSea` (40 m); `/schmuggel` setzt den Wegpunkt zum nächsten Startpunkt. Neue Radarzonen (Art See): „Seeweg Pacific Bluffs“ (−3400/50, 1000 m), „Seeweg Paleto-Küste“ (−3250/4350, 1200 m).

**Wann die Army informiert wird:** nur wenn ein Schmuggler mit Kiste im passenden Fahrzeug in einer Radarzone ist (Boot in See-/Beide-Zone; Luftfahrzeug in Luft-/Beide-Zone und über `smuggling.airMinAltitude`). Beim Eintritt in eine Zone einmal eine Meldung „Kontakt in …“ an die Army im Dienst, danach alle `smuggling.pingIntervalSeconds` eine Markierung auf der Karte. Außerhalb der Zonen sieht die Army nichts.

## Nachtrag 15.12.2026 – DIRTYONLY

Betreiber: „es soll nur Schwarzgeld gegeben werden bei illegalen Jobs, was gewaschen werden muss“. Alle illegalen Einnahmen
(Schmuggel, Dealer, Ladenraub, Schutzgeld, Hauseinbruch, Hehler) laufen über `payDirtyMoney`: nur Schwarzgeld-Bündel,
kaufmännisch auf volle 100 $ gerundet (unter 50 $ kein Bündel), kein Bargeld-Rest. Bargeld nur, wenn die Ausgabe technisch
scheitert (Item fehlt, Charakter nicht geladen; mit Fehlerprotokoll). Die Schalter `laundering.dirtyDealer`,
`laundering.dirtyShopRob`, `laundering.dirtyProtection` und `smuggling.rewardDirty` sind entfernt; gespeicherte Werte
werden beim Laden ignoriert. Die Angaben oben zu diesen Schaltern und zum „Rest bar“ gelten nicht mehr.
