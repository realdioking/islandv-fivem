# EVT-01 – Paintball – Portierungs-Spezifikation

Quelle (read-only): `IslandV-Backend` (C#/RageMP), `IslandV-Client` (Client-JS), `IslandV-Frontend` (Vue).
Abkürzungen: **PLE** = `src/RemoteEvent/Paintball/PaintballLobbyEvent.cs`, **PLH** = `src/Handler/Paintball/PaintballLobbyHandler.cs`, **PH** = `src/Handler/Paintball/PaintballHandler.cs`, **LP** = `src/Load/LoadPaintball.cs`, **OP** = `src/Objects/Paintball.cs`, **ST** = `src/Load/SaveThreads.cs`, **PD** = `src/ServerEvent/PlayerDeath.cs`, **ODE** = `src/RemoteEvent/Players/PlayerOutgoingDamageEvents.cs`, **PE** = `src/RemoteEvent/Keypress/PressEEvent.cs`, **CE** = `src/RemoteEvent/Chat/ChatEvent.cs`, **YN** = `src/RemoteEvent/YesNo/YesNoEvent.cs`, **CH** = `src/Handler/Characters/CharacterHandler.cs`, **VAR** = `src/Bridge/Var.cs`, **MAIN** = `IslandV-Backend/Main.cs`, **PSW** = `src/ServerEvent/PlayerSwitchWeapon.cs`, **PSE** = `src/RemoteEvent/Keypress/PressSpecialEvent.cs`.
Client: **CPL** = `IslandV-Client/module/window/paintballLobby/index.js`, **CHP** = `IslandV-Client/module/hud/paintball/index.js`. UI: **LM** = `IslandV-Frontend/src/components/window/PaintballLobbyMenu.vue`, **HUD** = `IslandV-Frontend/src/components/hud/Paintball.vue`.

`Random.Next(a,b)` liefert **a … b-1**; `Random.Next(n)` liefert **0 … n-1**.
`Notification.send(player, color, header, text, time = 15)` → Dauer in Sekunden, Default **15 s** (`src/Objects/Announce.cs:11`). Alle Paintball-Meldungen nutzen den Default.
RageMP-Health: 0–100 (FiveM-Ped: 100–200 → beim Port umrechnen).

---

## 0. Überblick

Es existieren **zwei** Paintball-Systeme nebeneinander, die sich Zustand teilen (`CH.inPaintball`, `CH.paintballKills`, `VAR.runningPaintballMatch`, `VAR.paintballWeapon`, `VAR.paintballArenaID`):

| System | Einstieg | Status im Bestand |
|---|---|---|
| **Alt: automatische Runde** (ST:662-939, YN:551-590) | RemoteEvent `yesNo_enterPaintball` (350 $) | **Faktisch tot**: (a) Das YesNo-Fenster `"Paintball"` (`src/Objects/YesNo.cs:57-63`) wird nirgends geöffnet (kein `YesNo.getData("Paintball", …)`-Aufruf). (b) `checkPaintballLobby()` plant sich nur neu, wenn `oldSystemPlayers > 0` (ST:686-746) → der Timer stirbt 30 s nach Serverstart, wenn niemand im Altsystem ist (immer). Nur ein manipulierter Client kann `yesNo_enterPaintball` direkt auslösen (Bug P-03). |
| **Neu: Lobby-System** (PLE, PLH) | E am Paintball-Punkt → Menü `PaintballLobbyMenu` | **Aktiv** |

Empfehlung Port: Altsystem **nicht** portieren (nur dokumentiert, §8), Lobby-System portieren und die Bugs §10 beheben.

Laden/Timer (MAIN):
| Zeile | Aufruf |
|---|---|
| MAIN:230 | `LoadPaintball.loadSpawn()` – Arenen + Spawns |
| MAIN:295 | `saveThread.checkPaintballLobby()` – Altsystem-Lobbycheck |
| MAIN:296 | `saveThread.refreshPaintball()` – Altsystem-HUD alle 55 s |
| PLE:15-19 | Konstruktor der Script-Klasse startet `checkLobbies()` (5-s-Schleife) |

---

## 1. Daten

### 1.1 DB (live, read-only geprüft)

| Tabelle | Schema | Zeilen |
|---|---|---|
| `paintball` | `id int(10) unsigned PK`, `name varchar(128) NOT NULL` (utf8mb4) | **3**: 1 `Schlachtschiff`, 2 `Würfelpark` (in DB mojibake gespeichert: `W� rfelpark` → beim Import reparieren), 3 `Baustelle` |
| `paintball_respawn` | `id int unsigned AI PK`, `x/y/z double(10,5)`, `arenaID int(11)` (utf8mb3, AUTO_INCREMENT=72) | **71**: Arena 1 = 17 Spawns (x 3017.5…3116.9, y −4825.7…−4584.0, z 2.0…30.3), Arena 2 = 26 (x 135.6…258.0, y −1015.1…−846.1, z 24.1…34.7), Arena 3 = 28 (x 933.6…1152.4, y 2147.4…2462.6, z 44.9…76.1) |
| `blips` | Zeile id 5: `(1197.0332, -3253.6548, 7.09519)`, name `Paintball`, blipID 160, colorID 37 | – |

Laden: LP:22 `SELECT * FROM paintball` → `VAR.paintball.Add(id, new PaintballHandler(id,name))` (LP:33); PH:32 `SELECT * FROM paintball_respawn WHERE arenaID = <id>` → `spawnLocation` (Liste Vector3, PH:16). Keine Rotation, kein Dimension-Feld.

**DB-Schreibzugriffe des Systems: keine** außer indirekt `handTransaction` → `INSERT INTO log_money(characterID,total,amount,text,isBankTransaction)` (CH:3659-3664) mit Texten `"Paintball Lobby Eintritt"` (PLE:479), `"Paintball Gewonnen"` (PLE:685, ST:895), `"Betreten der Paintball Arena"` (YN:571). `moneyHand` wird erst über `saveStats` persistiert.

### 1.2 Laufzeit-Zustand

| Ort | Feld | Bedeutung |
|---|---|---|
| CH:150 | `inPaintball` (bool) | Spieler in Paintball (Alt oder Lobby) |
| CH:151 | `paintballKills` (int) | Kills der laufenden Runde |
| CH:152 | `paintballLobbyID` (int, 0 = keine / Altsystem) | |
| CH:153 | `pendingPaintballLobbyID` (int) | Lobby, für die das Passwort erwartet wird |
| VAR:209 | `runningPaintballMatch` (bool, **global**) | |
| VAR:210 | `paintballWeapon` (Default `Assaultrifle`) | Altsystem-Waffe; Lobby-Start überschreibt sie (PLE:569) |
| VAR:211 | `paintballArenaID` (Default 0) | |
| VAR:212 | `paintball` Dictionary<int,PaintballHandler> | Arenen |
| VAR:213 | `moneyForMatch` (double) | Altsystem-Pot |
| VAR:214 | `maxTime = 15 * 60` | Altsystem-Rundenlänge (s) |
| VAR:215 | `currentTime` | Altsystem-Sekundenzähler |
| VAR:216 | `paintballLobbies` Dictionary<int,PaintballLobbyHandler> | |
| VAR:217 | `nextLobbyID = 1` | wächst monoton, nie zurückgesetzt |
| VAR:218 | `playersWithPaintballMenuOpen` List<Player> | Live-Listen-Updates |

Lobby-Objekt (PLH:12-26): `lobbyID, creatorCharacterID, creatorName, arenaID, password, maxPlayers, primaryWeapon, secondaryWeapon (WeaponHash), pot (double), gameTimeMinutes, dimension, isRunning=false, players (List<int> charIDs), createdTime, gameStartTime`. Konstruktor (PLH:28-43): `dimension = 1000 + lobbyID` (PLH:40), Ersteller wird sofort in `players` eingetragen (PLH:42). `isFull()` = `players.Count >= maxPlayers` (PLH:55). `getPlayerList()` (PLH:81-108) sucht Charaktere linear per `characterID` (offline-Spieler werden übersprungen, bleiben aber in `players`).

---

## 2. Remote-Events

### 2.1 Client → Server

| Event | Args | Auslöser Client | Server-Validierung | Wirkung |
|---|---|---|---|---|
| `press_e` | – | E | PE:68-74: Chat offen → return; `inPaintball`/`fracFight` → return (E in der Arena gesperrt). PE:1434: Distanz ≤ **4** m zu `(1197.0332, -3253.6548, 7.095191)` | `new PaintballLobbyEvent().paintball_lobby_getMenu(player)` (PE:1442-1443) – **neue Script-Instanz pro E** (Bug P-10) |
| `paintball_lobby_getMenu` | – | (nur intern über E; als RemoteEvent aber **direkt aufrufbar**, keine Distanzprüfung) | Charakter geladen (PLE:59) | sendet `window_show "PaintballLobbyMenu"` (PLE:122) und trägt Spieler in `playersWithPaintballMenuOpen` ein (PLE:125-128) |
| `paintball_lobby_menuClosed` | – | LM:258 (close) und LM:356 (beforeDestroy) über CPL:9-11 | keine | entfernt aus `playersWithPaintballMenuOpen` (PLE:135-138) |
| `paintball_lobby_create` | `int arenaID, string password, int maxPlayers, string primaryWeaponStr, string secondaryWeaponStr, double pot, int gameTimeMinutes` | LM:290-339 → CPL:25-63 (Client prüft nur auf NaN/leer) | §3.1 | Lobby erstellen + sofort starten |
| `paintball_lobby_join` | `int lobbyID` | LM:261-276 → CPL:1-3 | §3.2 | Beitritt bzw. Passwortanfrage vormerken |
| `paintball_lobby_joinWithPassword` | `string password` | LM:277-284 → CPL:5-7 | §3.3 | Beitritt mit Passwort |
| `paintball_lobby_cancelJoin` | `string value` (ungenutzt) | **wird vom UI nie gesendet** (LM:285-289 setzt nur lokale Felder) | Charakter geladen | `pendingPaintballLobbyID = 0` (PLE:459-467) |
| `yesNo_enterPaintball` | `int id, int state` | (kein regulärer Auslöser, siehe §0) | keine Distanz-/Zustandsprüfung | Altsystem-Beitritt (§8.1) |
| Chat `/quitarena` | – | Chat | kein Adminlevel | Verlassen (§3.6) |

### 2.2 Server → Client

| Event | Args | Wann | Client |
|---|---|---|---|
| `window_show` | `"PaintballLobbyMenu"`, JSON `{lobbies:[LobbyData], arenas:[{id,name}]}` | getMenu (PLE:122) | Fenster LM |
| `paintball_lobby_updateList` | JSON `[LobbyData]` | nach create/join/leave an alle in `playersWithPaintballMenuOpen` (PLE:186-196); getrennte Spieler werden dabei entfernt (PLE:188-192) | CPL:13-23 → `components.PaintballLobbyMenu.updateLobbies(json)` (escaped `'`) |
| `hud_show` | `"Paintball"`, JSON `paintballData` | Rundenstart pro Spieler (PLE:606), Beitritt in laufende Runde (PLE:534), Altsystem-Start (ST:781) | HUD-Komponente |
| `paintball_update` | JSON `paintballData` | jede Sekunde pro Lobby (PLE:648 → 207-236), sofort nach Kill (PD:197), nach Join/Leave; Altsystem alle 55 s (ST:93) | CHP:3-5 → `components.Paintball.setData('<json>')` (**nicht escaped**) |
| `hud_close` | `"Paintball"` | leaveLobby (PLE:760), Altsystem-Ende (ST:916), /quitarena Alt (CE:4347) | |
| `switch_weapon` | `true` beim Betreten (PLE:331, 492; YN:576; ODE:236/249) / `false` beim Verlassen (PLE:753; ST:923; CE:4343) | | Waffenmodus |
| `player_syncHealth` | `100, 100` | an Killer nach Kill (PD:194 → ODE:141-149) | |
| `player_paintball` | – | **wird nie gesendet**; Client-Handler `module/player/index.js:134-140` ist toter Code | |

Datenformen:
- `LobbyData` (PLH:118-128, Feldnamen exakt so serialisiert): `lobbyID, creatorName, arenaName, hasPassword, currentPlayers, maxPlayers, pot, isRunning`. `arenaName` = Arenaname oder `"Unbekannt"` (PLE:98/175). **Passwort wird nicht mitgeschickt.**
- Sichtbarkeit einer Lobby in der Liste (PLE:71-90 und identisch 150-167): nicht laufend **oder** (laufend **und** nicht leer **und** Restzeit > 0).
- `paintballData` (OP:35-43): `{ownKills:int, time:int (Restsekunden), member:[{name, kills}]}`; `member` = nur Spieler derselben Lobby (online), Name `firstname + " " + lastname`.

---

## 3. Abläufe (Prüfreihenfolge, Texte wörtlich)

### 3.1 `paintball_lobby_create` (PLE:238-375)
Alles in try/catch → bei Exception: `red`, `Fehler`, „Fehler beim Erstellen der Lobby!“ (PLE:373).

| # | Prüfung | Meldung |
|---|---|---|
| 1 | Charakter geladen (PLE:244) | still |
| 2 | `inPaintball \|\| paintballLobbyID > 0` (PLE:250) | `red` `Fehler` „Du bist bereits in einer Lobby!“ |
| 3 | Arena existiert in `VAR.paintball` (PLE:257) | `red` `Fehler` „Ungültige Arena!“ |
| 4 | `maxPlayers` 2…12 (PLE:264) | `red` `Fehler` „Spieleranzahl muss zwischen 2 und 12 liegen!“ |
| 5 | `gameTimeMinutes` 5…30 (PLE:271) | `red` `Fehler` „Spielzeit muss zwischen 5 und 30 Minuten liegen!“ |
| 6 | `pot > 0 && (pot < 500 \|\| pot > 10000)` (PLE:278) | `red` `Fehler` „Pot muss zwischen 500$ und 10000$ liegen!“ (pot ≤ 0 passiert ungeprüft) |
| 7 | `Enum.Parse(WeaponHash, primary/secondary)` (PLE:289-298) – **beliebiger** WeaponHash-Name oder Zahl, keine Whitelist | `red` `Fehler` „Ungültige Waffe!“ |
| 8 | `pot > 0 && moneyHand < pot` (PLE:301) | `red` `Fehler` „Du hast nicht genug Geld für den Pot! Benötigt: $<pot>“ |

Wirkung (PLE:308-369): `lobbyID = nextLobbyID++`; Lobby anlegen; `paintballLobbyID = lobbyID`, `inPaintball = true`, `paintballKills = 0`; `Dimension = 1000+lobbyID`; `exitHouseAndJumppoint()`; `RemoveAllWeapons()`; `switch_weapon true`; Position = zufälliger Spawn (`rand.Next(0, Count)`) oder Fallback `(-2090.25, -1016.39746, 8.971186)` (PLE:343); `GiveWeapon(primary, 9000)`, `GiveWeapon(secondary, 9000)` falls ≠ Unarmed; Health 100 / Armor 100 (Server+Charakter); **`startLobby(lobby)` sofort** (PLE:366) → Runde läuft ab Erstellung; danach `updateLobbyListForAllPlayers()`.
**Der Ersteller zahlt den Pot NICHT** (nur Prüfung in #8) → Bug P-01.

### 3.2 `paintball_lobby_join` (PLE:377-423)
| # | Prüfung | Meldung |
|---|---|---|
| 1 | Charakter geladen | still |
| 2 | `inPaintball \|\| paintballLobbyID > 0` (PLE:387) | `red` `Fehler` „Du bist bereits in einer Lobby!“ |
| 3 | Lobby existiert (PLE:395) | `red` `Fehler` „Lobby nicht gefunden!“ |
| 4 | `isFull()` (PLE:402) | `red` `Fehler` „Die Lobby ist voll!“ |
| 5 | Passwort gesetzt (PLE:412) | still: `pendingPaintballLobbyID = lobbyID`, return (UI zeigt eigenen Passwortdialog) |
| – | sonst | `joinLobbyInternal` |

Laufende Lobbys dürfen betreten werden (PLE:408-409). Keine Distanz-, Tod-, Fessel-, Haft-, Fahrzeug-, aduty-, Fraktionskampf- oder Probefahrt-Prüfung (Bug P-04).

### 3.3 `paintball_lobby_joinWithPassword` (PLE:425-457)
| # | Prüfung | Meldung |
|---|---|---|
| 1 | `pendingPaintballLobbyID == 0` | `red` `Fehler` „Keine ausstehende Lobby-Anfrage!“ |
| 2 | Lobby existiert | `pending=0`; `red` `Fehler` „Lobby nicht gefunden!“ |
| 3 | `lobby.password != password` (exakter Vergleich, Klartext) | `pending=0`; `red` `Fehler` „Falsches Passwort!“ |
| – | ok | `pending=0`; `joinLobbyInternal` – **ohne** erneute Prüfung von `isFull`/`inPaintball` (Bug P-06) |

### 3.4 `joinLobbyInternal` (PLE:469-556)
1. `pot > 0`: `moneyHand < pot` → `red` `Fehler` „Du hast nicht genug Geld! Benötigt: $<pot>“, return; sonst `handTransaction("Paintball Lobby Eintritt", -pot)` (PLE:472-480).
2. `addPlayer`, Flags setzen, `paintballKills = 0`, Dimension, `exitHouseAndJumppoint`, `RemoveAllWeapons`, `switch_weapon true`, zufälliger Spawn/Fallback, Waffen à 9000, Health/Armor 100 (PLE:483-516).
3. `green` `Paintball` „Du bist der Lobby beigetreten!“ (PLE:518).
4. Läuft die Lobby: `hud_show "Paintball"` mit `ownKills 0` und Restzeit (PLE:521-538), dann HUD-Update für alle.
5. An **alle** Lobbyspieler (inkl. sich selbst): `yellow` `Paintball` „<Vorname> <Nachname> ist der Lobby beigetreten! (<n>/<max>)“ (PLE:545-552).
6. Listen-Update an offene Menüs.

### 3.5 Rundenstart / Timer / Ende
- `startLobby` (PLE:558-615): nur wenn `!isRunning`; `isRunning = true`; **global** `runningPaintballMatch = true`, `paintballWeapon = primary`, `paintballArenaID = arenaID`; `gameStartTime = now`. Für jeden Lobbyspieler: neuer Zufallsspawn, Waffen à 9000, Health/Armor 100, `paintballKills = 0`, `hud_show "Paintball"` (`time = gameTimeMinutes*60`), `green` `Paintball` „Das Spiel beginnt!“.
- `startLobbyGame` (PLE:617-652): rekursiv alle **1000 ms**: Lobby weg → Ende; leer → Lobby entfernen, `runningPaintballMatch = false`; `remaining = gameTimeMinutes*60 - (int)elapsed`; `≤ 0` → `endLobbyGame`, sonst `updateHUDForLobby` (`paintball_update`) und neu planen.
- `endLobbyGame` (PLE:654-705):
  1. Sieger = erster Online-Spieler der Lobby mit höchsten Kills (`>`-Vergleich → Gleichstand: der früher Beigetretene; auch 0 Kills gewinnt) (PLE:660-674).
  2. `pot > 0`: `totalPot = pot * lobby.players.Count` (zählt **aktuelle** Liste inkl. Offline-Geister, Ersteller, ohne Ausgetretene) → `yellow` `Paintball` „Du hast <totalPot>$ gewonnen!“ + `handTransaction("Paintball Gewonnen", totalPot)` (PLE:680-686).
  3. Alle Lobbyspieler: `leaveLobby(player, character, notify:false)` (PLE:689-699).
  4. Lobby entfernen, `runningPaintballMatch = false`, `currentTime = 0` (PLE:702-704).
- `checkLobbies` (PLE:34-54): alle **5000 ms** leere Lobbys entfernen (und bei laufender `runningPaintballMatch = false`).

### 3.6 Verlassen
`/quitarena` (CE:4328-4354), kein Adminlevel:
| Fall | Wirkung |
|---|---|
| `inPaintball && paintballLobbyID > 0` | `leaveLobby(player, character, true)` |
| `inPaintball` (Altsystem) | Flags zurück, `RemoveAllWeapons`, `giveWeapons()`, `GiveWeapon(Unarmed,1)`, `switch_weapon false`, `exitHouseAndJumppoint`, Pos `(1197.0332, -3253.6548, 7.095191)`, Dim 0, `hud_close`, `yellow` `Paintball` „Du hast die Arena verlassen!“ (CE:4335-4349) |
| sonst | `red` `Fehler` „Du bist in keiner Paintball Arena!“ (CE:4352) |

`leaveLobby` (PLE:707-761): nichts, wenn `paintballLobbyID == 0`. Lobby vorhanden → `removePlayer`; bei `notify` `yellow` `Paintball` „Du hast die Arena verlassen!“; HUD-Update für Rest; leer → Lobby entfernen (+`runningPaintballMatch=false` falls lief); Listen-Update. Danach immer: Flags zurück, `RemoveAllWeapons`, `giveWeapons()` (aus `CH.weapons`), `GiveWeapon(Unarmed,1)`, `switch_weapon false`, `exitHouseAndJumppoint`, Position `(1197.0332, -3253.6548, 7.095191)`, Dimension 0, `hud_close "Paintball"`. **Kein** Pot-Rückerstatten, **keine** Wiederherstellung von Health/Armor (Bug P-07).

Es gibt keinen weiteren Austrittsweg (kein Leave-Button im UI, kein Disconnect-Handling, §6).

---

## 4. Waffen

| Quelle | Liste |
|---|---|
| UI Primär (LM:213-228) | `Sniperrifle, Assaultrifle, Gusenberg, Minismg, Bullpuprifle, Advancedrifle, Carbinerifle, Specialcarbine, Combatpdw, Pumpshotgun, Sawedoffshotgun, Assaultshotgun, Compactrifle, Mg, Combatmg` (Default `Assaultrifle`) |
| UI Sekundär (LM:230-242) | `NavyRevolver, Pistol, Combatpistol, Appistol, Snspistol, Heavypistol, Vintagepistol, Marksmanpistol, Revolver, Doubleaction, Pericopistol, Ceramicpistol` (Default `Pistol`) |
| Server | **keine Whitelist**, jeder `WeaponHash`-Enumname (PLE:291-292) |
| Altsystem (ST:696-728) | `Next(0,8)`: 0 Sniperrifle, 1 Assaultrifle, 2 Gusenberg, 3 Minismg, 4 Bullpuprifle, 5 Advancedrifle, 6 NavyRevolver, 7 Bullpuprifle (Bullpup 25 %, Rest 12,5 %) |

Munition immer 9000. Waffen werden nicht in `CH.weapons` eingetragen; Schutzmechanismen:
- PSW:78 `if (inPaintball) return;` (Besitzprüfung übersprungen) – **aber erst nach** dem Bann-Check PSW:28-53 (Bug P-02).
- `shootBullets` zählt keine Munition (`src/RemoteEvent/Weapon/WeaponEvent.cs:19`).
- `inventory_packgun` gesperrt (`src/RemoteEvent/Inventory/InventoryEvent.cs:128-131`).
- `syncWeaponsFromPlayer` übersprungen (CH:2229), `saveStats` synchronisiert keine Waffen (CH:2982-2985) und schreibt **keine** Position/Status-Spalten (CH:3009-3011) solange `inPaintball`.
- Heilen/Weste: `press_comma` / `press_dot` ohne Itemprüfung und ohne Itemverbrauch in Paintball (PSE:20, 29, 79, 112): `,` → nach 3000 ms Health 100; `.` → nach 5000 ms Armor 100.

---

## 5. Kills / Tod / Schaden

### 5.1 `PlayerDeath` (PD:21-74) – der wirksame Pfad
Reihenfolge: `character.dead` → return (PD:27); **Halloween** (PD:31, hat Vorrang auch für Paintballspieler!); Fraktionskampf (PD:38); Probefahrt (PD:45); **Paintball** (PD:53-57); SMG; Standard.

`HandlePaintballRespawn` (PD:175-228):
1. Tragen beenden (PD:178-180).
2. Killer ≠ Opfer, Killer `inPaintball` (keine Lobby-Gleichheitsprüfung): `paintballKills++`, Health/Armor 100, `player_syncHealth 100,100`, sofortiges HUD-Update der Killer-Lobby (PD:183-199).
3. Nach **6000 ms**: Health 100, Armor 100, `RemoveAllWeapons`; Lobby vorhanden → Dimension der Lobby, Primär-/Sekundärwaffe à 9000, Zufallsspawn `_random.Next(Count)` (PD:208-218); sonst Altsystem-Fallback: Dimension 2, `VAR.paintballWeapon`, Spawn aus `VAR.paintball[VAR.paintballArenaID]` (PD:219-226; bei ArenaID 0 → KeyNotFoundException, Spieler bleibt liegen, Bug P-11).
`character.dead` wird nicht gesetzt; kein Todesbildschirm, keine Medic-Meldung. RageMP-AutoRespawn ist an (MAIN:38).

### 5.2 `dmg_outgoingDamage` (ODE:17-96, 155-257) – **toter Code**
Der Client sendet `dmg_outgoingDamage` nirgends (weder `module/` noch `dist/client.js`; siehe auch Port-Kommentar `src/server/weapons/damage.ts:9-13`, BUG-38). Inhalt nur zur Info: Ziel `inPaintball` → `HandlePaintball` (ODE:77-81): bei tödlichem Treffer Killer sofort 100/100; ist `runningPaintballMatch == false` → Opfer nach (-2090.25,-1016.39746,8.971186) Dim 2 ohne Waffen (ODE:188-207); sonst sofortiger Respawn ohne Kill-Zählung (ODE:209-257). **Nicht portieren.**

### 5.3 Port-Schaden
Im Port läuft Schaden über `weaponDamageEvent` mit 35 % (`src/server/weapons/damage.ts`), Besitzprüfung ist für `inPaintball` ausgenommen (damage.ts:72). Kills im Port über `interceptDeath` (`src/server/death/index.ts:68-80`), Killer über `lastHitOf`.

---

## 6. Lebenszyklus & Aufräumen

| Ereignis | Bestand | Folge |
|---|---|---|
| Disconnect | `src/ServerEvent/PlayerDisconnect.cs:15-58`: **kein** Paintball-Cleanup; `saveStats` + `Var.character.Remove` | charID bleibt in `lobby.players` → Lobby nie leer, zählt für `isFull` und `totalPot`; Spieler bleibt in `playersWithPaintballMenuOpen` bis zum nächsten Listen-Update. DB-Position = letzte vor Paintball (CH:3009). |
| Reconnect | Flags Default (`inPaintball=false`) | kann erneut beitreten, zahlt erneut; `addPlayer` dedupliziert die charID (PLH:60-66) |
| Tod | §5.1 | Respawn nach 6 s in der Arena |
| Rundenende | §3.5 | Rückkehr zum Eingang (1197.0332, -3253.6548, 7.095191), Dim 0 |
| Serverneustart | alles im RAM | eingezahlte Pots verloren |
| E-Taste | PE:71 blockiert | |

---

## 7. UI

| Komponente | Daten | Verhalten |
|---|---|---|
| LM (`PaintballLobbyMenu`, Fenster) | Prop `data` = `{lobbies, arenas}` | Tabs „Lobby Übersicht“ / „Lobby Erstellen“; Join-Button disabled bei `currentPlayers >= maxPlayers` (LM:78); Erstellen-Formular Defaults (LM:244-252): `arenaID = arenas[0].id \|\| 1`, `password ""`, `maxPlayers 8`, `gameTimeMinutes 15`, `Assaultrifle`/`Pistol`, `pot 0`; Client-Validierung identisch zum Server (LM:290-327); nach Erstellen `close()` (LM:338); Beitritt schließt das Fenster **nicht** (LM:261-276). Passwortdialog „Passwort eingeben“ / „Bestätigen“ / „Abbrechen“ (LM:178-187). `mouse_set true/false` (LM:353/257). Methode `updateLobbies(json)` (LM:340). |
| HUD (`Paintball`) | `paintballData` | „Topliste:“ (Rang. Name, „<k> Treffer“, Bubble-Sort absteigend in `setData`), „Statistik:“ „Treffer:“ / „Restliche Zeit:“ `parseInt(time/60)` + „ Minute(n)“ (HUD:1-36). `:key="members.kills"` (HUD:13) → doppelte Keys bei gleichen Kills (Bug P-15). Nach `hud_show` bleibt die Topliste bis zum ersten `setData` leer. |

---

## 8. Altsystem (nur Dokumentation)

### 8.1 `yesNo_enterPaintball` (YN:551-590)
`state == 1`: `runningPaintballMatch` → `red` `Information` „Es läuft derzeit eine Runde!“; sonst `moneyHand - 350 >= 0` → `inPaintball = true`, `RemoveAllWeapons`, **Dimension 2**, Pos `(-2090.25, -1016.39746, 8.971186)`, Heading −110.16791, `handTransaction("Betreten der Paintball Arena", -350)`, `exitHouseAndJumppoint`, `moneyForMatch += 350`, Kills 0, `switch_weapon true`, `green` `Information` „Du hast die Paintballhalle beigetreten!“; zu wenig Geld → `red` `Information` „Du hast nicht genug Geld mit!“. `state != 1` → `red` `Information` „Du hast die Paintballhalle nicht betreten!“. YesNo-Text (YesNo.cs:62): Titel „Paintball“, „Möchtest du eine Runde Paintball spielen gehen. Preis: 350$“.

### 8.2 Timer (ST)
| Methode | Intervall | Inhalt |
|---|---|---|
| `checkPaintballLobby` (ST:662-752) | 30 s (Test: 5 s) | zählt Altsystem-Spieler; ≥ `minPlayers = 2` (ST:660): „Die Runde beginnt in 1 Minute!“ (`yellow` `Paintball`), Waffe zufällig (§4), Arena `Next(1, Count+1)` (setzt IDs 1…n voraus) → `checkPaintballLobbyStartCooldown`; sonst „Nicht genug Spieler! Es fehlen: <n>“ und neu planen; **0 Spieler → kein Neuplanen** |
| `checkPaintballLobbyStartCooldown` (ST:754-791) | 60 s (Test: 15 s) | für **alle** `inPaintball` (auch Lobby-Spieler!): „Das Spiel beginnt!“, `runningPaintballMatch = true`, Spawn in Alt-Arena, Waffe, 100/100, `hud_show` (`time = 900`) → `checkPaintballGame` |
| `checkPaintballGame` (ST:853-939) | 1 s | `currentTime++`; bei ≥ 900: Sieger über **alle** `inPaintball` (auch Lobby-Spieler, deren Kills/Waffen werden genullt), `handTransaction("Paintball Gewonnen", moneyForMatch)` + „Du hast <x>$ gewonnen!“; Altsystem-Spieler zurück nach (1197.0332,-3253.6548,7.095191) Dim 0, „Die Zeit ist vorbei!“, `hud_close`; `currentTime = 0` → `checkPaintballLobby` |
| `refreshPaintball` (ST:80-99) | 55 s | nur wenn `runningPaintballMatch && paintballLobbies.Count == 0`: `paintball_update` an Altsystem-Spieler, Member = `OP.getInformation()` (alle `inPaintball`) |

---

## 9. Port-Abgleich (`IslandV-FiveM/src`)

| Feature | Status | Fundstelle |
|---|---|---|
| `Character.inPaintball` | im Port vorhanden | `src/server/character/character.ts:210` |
| `paintballKills`, `paintballLobbyID`, `pendingPaintballLobbyID` | fehlt | – |
| saveStats-Guards (keine Waffen-/Positionsspeicherung) | im Port vorhanden | `character.ts:408`, `:476` |
| E in Paintball gesperrt | im Port vorhanden | `src/server/keypress/press-e.ts:23` |
| Waffen-Guards (Munition, packgun, Besitzprüfung) | im Port vorhanden | `src/server/weapons/character-weapons.ts:128`, `weapons/index.ts:66`, `:114`, `weapons/damage.ts:72` |
| Tod-Hook für Paintball | im Port vorhanden (nur Schnittstelle, kein Handler registriert) | `src/server/death/index.ts:68-80`, Aufruf `:100` |
| Arenen/Spawns laden, Lobby-Events, Timer, `/quitarena`, E-Punkt (1197/-3253) | fehlt | – |
| `press_comma`/`press_dot` (Gratis-Heilung in Paintball) | fehlt (serverseitig gar nicht portiert; Client sendet sie, `src/client/modules/keybinds.ts:419-420`) | – |
| Client-Relays `paintball_lobby_*` (UI → Server, `updateList` → UI) | fehlt | – |
| Client `paintball_update` → HUD | im Port vorhanden | `src/client/modules/hud.ts:30` |
| Client `player_paintball` | im Port vorhanden (wie Bestand toter Code) | `src/client/core/player-state.ts:151` |
| UI-Komponenten `Paintball.vue`, `PaintballLobbyMenu.vue`, `paintball.css` | im Port vorhanden (kopiert) | `ui/src/components/hud/Paintball.vue`, `ui/src/components/window/PaintballLobbyMenu.vue` |
| Altsystem (`yesNo_enterPaintball`, ST-Timer) | fehlt (Empfehlung: nicht portieren) | – |

---

## 10. Bugs / Exploits

| # | Ort | Beschreibung | Port-Empfehlung |
|---|---|---|---|
| P-01 | PLE:301 vs. PLE:683 | **Geld-Dupe**: Ersteller zahlt keinen Pot, `totalPot = pot * players.Count` zählt ihn mit. Solo-Lobby mit Pot 10 000 $, 5 min warten → +10 000 $ ohne Einsatz (Ersteller ist einziger Spieler = Sieger mit 0 Kills). | Ersteller zahlt beim Erstellen; Pot als tatsächlich eingezahlte Summe führen |
| P-02 | LM:227-228, PLE:291, PSW:28-53 vs. PSW:78 | UI bietet `Mg`/`Combatmg`; PlayerSwitchWeapon bannt beim Wechsel auf Mg/Combatmg (und Minigun, Rpg, Railgun, Launcher …) **vor** dem Paintball-Check → alle Lobbyspieler (Adminlevel ≠ 7/8) werden permanent gebannt (`account.banned=1`, `log_acp`). Server akzeptiert jeden WeaponHash (auch Sprengwaffen wie `Stickybomb`, `Grenade`, die nicht im Bann-Check stehen). | Server-Whitelist = UI-Listen ohne Mg/Combatmg (Operator-Frage F-2) |
| P-03 | YN:551-590 | `yesNo_enterPaintball` ohne Ursprungsprüfung: Client kann es jederzeit senden → Teleport nach Dim 2 von überall (auch aus Haft/gefesselt/tot); Altsystem-Timer läuft nicht mehr → Spieler hängt bis `/quitarena` → Teleport zum Eingang. | nicht portieren |
| P-04 | PLE:238-423 | create/join ohne Distanzprüfung (nur das Menü wird per E geöffnet) und ohne Zustandsprüfung (tot, gefesselt, `inPrison`, `adminJail`, Fahrzeug, `fracFight`, `inVehicleTest`, getragen/tragend, aduty) → **Haft-/Fessel-Ausbruch** per Join + `/quitarena`. | Distanz ≤ 4 m zum Eingang + Zustandsprüfung |
| P-05 | PLE:301/474 | Join zahlt Pot; Austritt erstattet nichts; Ausgetretene fehlen in `totalPot` → Geld verschwindet. | Pot-Logik definieren (F-3) |
| P-06 | PLE:425-457 | Passwort-Join prüft `isFull` und `inPaintball` nicht erneut → Lobby überfüllbar; zwischen `join` und `joinWithPassword` eigene Lobby erstellen → Spieler in zwei Lobbys (alte behält Geist-Eintrag). Passwort unbegrenzt rate-bar, Klartext. | Neuprüfung + Rate-Limit |
| P-07 | PLE:707-761, PSE:79-109 | Gratis-Heilung/Weste: Beitritt setzt 100/100 (Pot 0 möglich), `.` gibt Weste ohne Item; Verlassen stellt Health/Armor nicht zurück → kostenlose volle Weste außerhalb. | Health/Armor vor Eintritt speichern und beim Verlassen zurücksetzen |
| P-08 | PlayerDisconnect.cs | Kein Cleanup → Geisterspieler belegen Plätze, blähen `totalPot` auf (Auszahlung > Einzahlung möglich, wenn Disconnectete gezahlt hatten = korrekt, aber auch Ersteller-Geist), Lobby nie leer. | `leaveLobby` beim Disconnect (ohne Teleport) |
| P-09 | VAR:209, PLE:568/630/703/738 | `runningPaintballMatch` global für alle Lobbys; Ende von Lobby A setzt false, während B läuft. Wirkt im Bestand nur auf toten Code/Altsystem. | pro Lobby |
| P-10 | PE:1442 | `new PaintballLobbyEvent()` bei jedem E startet über den Konstruktor (PLE:15-19) eine **weitere** 5-s-`checkLobbies`-Schleife → Timer-Leak pro Tastendruck. | Einmal-Timer |
| P-11 | PD:219-226, ODE:245-253 | Altsystem-Fallback mit `paintballArenaID == 0` → KeyNotFoundException im Task; Spieler bleibt tot. Ebenso wenn `paintballLobbyID > 0`, die Lobby aber nicht mehr existiert. | Fallback: verlassen statt Alt-Arena |
| P-12 | PD:183-185 | Kill zählt, wenn Killer irgendein `inPaintball` ist (keine Lobby-Gleichheit); Selbstmord/Umwelttod kein Malus. | Lobby-Gleichheit prüfen |
| P-13 | PLE:667, ST:868-879 | Gleichstand → früherer Spieler gewinnt; 0 Kills gewinnt. | F-4 |
| P-14 | ST:764, ST:866-882 | Altsystem-Start/-Ende erfasst auch Lobby-Spieler (Teleport, Kills/Waffen genullt). | entfällt |
| P-15 | HUD:13 | `:key="members.kills"` → doppelte Vue-Keys. | Key = Name/Index |
| P-16 | CHP:3-5 | `paintball_update`-JSON ungeescaped in `execute('…')` → Namen mit `'` brechen das HUD (Injection-Fläche im CEF). | NUI-Message statt String-Execute |
| P-17 | PD:31 | Während Halloween greift der Halloween-Tod vor Paintball → Paintballspieler werden zu Zombies auf der Stadtkarte (Dimension bleibt 1000+x). | Paintball vor Halloween prüfen |
| P-18 | VAR:217, PLH:40 | Dimension `1000+lobbyID` ohne Kollisionsprüfung mit anderen Systemen; ID wächst bis Neustart. | Dimensionspool |
| P-19 | ST:686-746 | Altsystem-Timer stirbt beim ersten Tick ohne Spieler. | entfällt |
| P-20 | LM:285-289 | `paintball_lobby_cancelJoin` wird nie gesendet → `pending…ID` bleibt stehen (harmlos, aber Zustand). | UI ruft cancel |
| P-21 | PLE:478-480 | Pot als `double` ohne Rundung; negative Pots passieren die Validierung (PLE:278), sind aber wirkungslos. | int, ≥ 0 |
| P-22 | ST:729 | Altsystem-Arena `Next(1, Count+1)` setzt lückenlose IDs voraus. | entfällt |

---

## 11. Offene Operator-Fragen

| # | Frage |
|---|---|
| F-1 | Altsystem (automatische 350-$-Runde, Dimension 2, Treffpunkt −2090/−1016) endgültig streichen? |
| F-2 | Erlaubte Waffen: UI-Listen übernehmen, MG/Combat MG streichen (Bann-Liste) oder Bann-Check für Paintball ausnehmen? |
| F-3 | Pot-Regeln: zahlt Ersteller? Rückerstattung bei Austritt vor Rundenende/Disconnect? Hausanteil? |
| F-4 | Sieger bei Gleichstand / 0 Kills: Pot teilen, zurückzahlen? |
| F-5 | Soll eine Lobby weiter sofort beim Erstellen starten (Bestand) oder auf Mindestspieler/Start-Button warten? |
| F-6 | Rückkehrpunkt nach Austritt: immer Eingang (Bestand) oder ursprüngliche Position? Health/Armor zurücksetzen? |
| F-7 | Heilen/Weste per `,`/`.` in der Arena weiter gratis und ohne Cooldown? |
| F-8 | Arena 2 „Würfelpark“ liegt in der Stadt (Legion Square, Dimension-isoliert) – so gewollt? |
