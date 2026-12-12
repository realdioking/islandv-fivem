# FRA-02d Gangwar – Spezifikation aus dem Bestand (Analyse 12.12.2026)

Quellen: B = IslandV-Backend/src, C = IslandV-Client. Zwei getrennte Kampfarten, beide über F10, keine Admin-Befehle.
- **A. Dealer-Erpressung** (`CocainProtectionMoneyHandler`, `Var.cocainFight`)
- **B. Laden-Schutzgeld** (`ShopProtectionMoneyHandler`, `Var.fractionFight`) – nur B hat Dimension, Teleport, Waffen, Fahrzeuge, `fracFight`.

## Daten
- Fraktion (Speicher): `inGangwar`, `gangwarAttackCooldown`, `gangwarDefendCooldown` (Start false, nie gespeichert). Charakter: `fracFight`.
- Dealer: `allowFight = owningFractionID > 0 && now >= lastFight + 5 Tage` (nur beim Laden). DB `dealer.owningFractionID`, `lastFight`.
- Shop: `fracFightAllowed = now >= lastFight + 3 Tage`, Gunstore → false; nur `disabled=0`. Blipfarbe = `fraction.blipColor` des Besitzers (Nicht-Gunstore), sonst `shop.blipColor`. DB `shop.owningFrac` (NULL bei 0), `lastFight`.
- `gangwar_location` (id,name,x,y,z,distance): 1 Baustelle 110, 2 Vespucci Kanal 110, 3 Schrottplatz 75, 4 Mirror Park 90, 5 Würfelpark 90, 6 Trailerpark 100, 7 Hafen 100, 8 „Leer“ 0/0/0 50.
- `gangwar_spawnloc` (gangwarLocID, first 1=Angreifer/0=Verteidiger, x,y,z,r), `gangwar_vehspawnloc` (id,gangwarLocID,first,x,y,z,r; 58 Zeilen).
- Schutzgeld-Kampf: restTime 1500 s; Dealer-Kampf: 1560 s. Schutzgeld-Kampf merkt sich beim Start die Namen aller online Mitglieder beider Fraktionen (nur die dürfen beitreten).
- Schutzgeld-Kampf erzeugt im Bucket `fightID`: Blip 390, Farbe 59, „Schutzgeld“, scale 1, nicht shortRange; Marker Typ 1 bei (x,y,z-8), scale distance*2, Farbe (206,73,45,255), bobUpDown.

## F10 (PressF10Event.cs) – nach Tuning (Job 3)
Gate: fractionID 11–40 und fracRank >= 10. minPlayers = 1.

### Dealer (erster Dealer mit owner ∉ {-1,0}, Abstand < 2,5) – Header „Erpressung“, rot
1. fractionID >= 31 && dealerId != 6 → still return
2. dealerCountOf(meine) >= 3 → „Du kannst nicht mehr besitzen!“
3. 12:30–12:59 (immer) → „Der Dealer kann derzeit nicht erpresst werden!“
4. Besitzer == ich → „Der Dealer gehört euch bereits!“
5. !allowFight → „Der Dealer kann noch nicht erpresst werden!“
6. Besitzer defendCooldown → „Die Gegenpartei kann derzeit nicht angegriffen werden!“
7. meine attackCooldown → „Ihr könnt gerade nicht angreifen!“
8. memberAmount(Besitzer) < 1 || memberAmount(ich) < 1 → „Nicht genügend Verteidiger vor Ort!“
9. isInGangwar(einer) → „Es wird bereits um den Dealer gekämpft!“
Erfolg: Flags/Cooldowns setzen; Starter gelb „Du hast den Dealer gestartet!“; alle Online-Mitglieder beider: `player_blips(x,y,"Dealer Erpressung",0)` + grün „Der Kampf um den Dealer wurde gestartet!“; allowFight=false; Discord (nicht Test): „ Gangwar: {Angreifer} greift den Dealer von {Besitzer} an“; Tick starten.

### Schutzgeld (erster Shop mit owningFrac != 0, Abstand < 2,5) – Header „Schutzgeld“, rot
1. nicht Testserver und 12:30–12:59 → „Der Ladenbesitzer macht gerade zu!“
2. eigener Laden → „Du kannst bei deinem eigenen Laden kein Schutzgeld einfordern!“
3. !fracFightAllowed → „Du kannst derzeit kein Schutzgeld einfordern!“
4. Besitzerfraktion unbekannt → still
5. Besitzer defendCooldown → „Der Ladenbesitzer der Partei kann nicht angegriffen werden!“
6. meine attackCooldown → „Ihr könnt derzeit keinen Laden angreifen!“
nach 1000 ms: 7. memberAmount < 1 → „Nicht genügend Verteidiger vor Ort!“; 8. isInGangwar → „Es wird derzeit schon Schutzgeld erpresst!“
Erfolg: Flags; Ort zufällig `Next(1, Count)` (8 „Leer“ nie); fightID = Count+1; Starter gelb „Du hast den Kampf um das Schutzgeld gestartet!“; Mitglieder `player_blips(x,y,"Schutzgeld",fightID)` + grün „Der Kampf um das Schutzgeld wurde gestartet!“; fracFightAllowed=false; Discord „ Schutzgeld: {A} greift den Shop von {B} an“; Shop-Blip Farbe 85; Tick.

## Beitritt `nativeUI_enterGangwar` (Fraktions-Menü, fractionID >= 11, Eintrag id 2 „Schutzgeld“ / „Den Schutzgeld Kampf betreten.“)
Name muss in Angreifer-/Verteidigerliste sein, sonst rot „Schutzgeld“ „Du kannst nicht beitreten!“. Teleport zum Spawn der Seite + Heading, Health 100, `player_freeze(false)`, `window_close("NativeUI")`, Dimension fightID, fracFight=true, grün „Schutzgeld!“ „Du verteidigst nun den Laden!“ (auch für Angreifer), alle Waffen weg, Gusenberg/AdvancedRifle/CombatPistol je 9000. Fahrzeuge: je Spawnpunkt der Seite, falls kein Fahrzeug ≤ 3 m im Bucket: Schafter6, Farbe fraction.vehColor, unverschlossen, Motor an.

## Tick (1 s)
- Fahrzeugsweep: Kampffahrzeuge innerhalb distance+5 vom Zentrum werden 5 s später gelöscht.
- restTime >= 1200: nur `gangwar_setpoints(json)` an alle Online-Mitglieder beider Fraktionen.
- 0 < restTime < 1200: zählen (≤ distance, !dead, !aduty; Schutzgeld zusätzlich fracFight). Schutzgeld: 3. Anwesender → +1/s; Dealer: 2. → +1/s. JSON `{"attackerpoint","defenderpoint","restTime"}`.
- Ende: inGangwar=false, Cooldowns nach 180 min frei. Schutzgeld: Teilnehmer (fracFight) → fraction_interaction-Punkt, Dimension 0. Alle Mitglieder: Waffen weg + eigene zurück, `gangwar_invisible`, fracFight=false, `player_destroyblips`, exitHouseAndJumppoint.
  - Schutzgeld-Texte (15 s): Verteidiger grün „Ihr habt den Laden verteidigt!“ / rot „Ihr habt den Laden nicht verteidigen können!“; Angreifer rot „Ihr habt den Laden nicht übernehmen können!!“ / grün „Ihr bekommt nun das Schutzgeld für den Laden!“.
  - Dealer-Texte („Erpressung“): „Ihr habt den Dealer verteidigt!“ / „Ihr habt den Dealer nicht verteidigen können!“ / „Ihr habt den Dealer nicht übernehmen können!!“ / „Ihr bekommt nun das Schutzgeld für den Dealer!“.
  - Besitz: Verteidiger behält bei Gleichstand (`>=`). Shop: Blip in Gewinnerfarbe, `UPDATE shop SET lastFight`, nicht Testserver `owningFrac`. Dealer: `UPDATE dealer SET owningFractionID, lastFight`.
- Belohnung = laufende Anteile (Shop 15 %, Dealer 5 %/1 %/10 %, Waffendealer 5 %) – im Port vorhanden.

## Client
`player_blips(x,y,text,dim)` ein Blip Sprite 119, Farbe 41, shortRange; `player_destroyblips`; `gangwar_setpoints`/`gangwar_invisible` (Port vorhanden).

## fracFight-Ausnahmen (Port weitgehend vorhanden)
Tod → 6 s Respawn am Fraktionspunkt (vorhanden). packgun im Kampf → Anticheat-Log „{Vor Nach}({Name}) hat versucht eine Waffe im Gangwar zu packen!“ (Stub `gangwar.isParticipant` in weapons/index.ts). Heilung/Weste über Komma/Punkt ohne Item (press_comma/press_dot fehlen serverseitig).

## Fehler im Bestand (Auswahl, Behebung im Port)
1. Dealer-Ende setzt Angreifer-`inGangwar` nie zurück. 2. Gleichstand: Besitz `>=`, Texte/Blip `>` widersprüchlich. 3. fightID = Count+1 kollidiert. 4. `Next(1,Count)` schließt höchste ID aus. 5. Blip 85/Tick auch ohne gefundenen Ort. 7. „vor Ort“ zählt serverweit. 8. Überlappende Dealer 3/6 und 1/7. 9. Dealer 1 gehört Fraktion 24 (gibt es nicht). 12. Teilnehmerliste = Snapshot. 13. Beitritt ohne Tot/Fessel/aduty-Prüfung. 14. Ende trifft alle Online-Mitglieder (Waffen-Reset). 15. Endteleport letzter, Respawn erster Punkt. 16. Dealer-Zählung ohne Bucket. 19. Sweep plant Löschung jede Sekunde neu. 21. allowFight/fracFightAllowed erst nach Neustart wieder frei. 27. Webhook hart codiert. 29. HUD 1 s verzögert.
