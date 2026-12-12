# EVT-02 – Saison-Events (Halloween/Zombie, Ostern, Weihnachten, Event-Objekte) und Fitness/Training – Portierungs-Spezifikation

Quelle (read-only): `IslandV-Backend` (C#/RageMP), `IslandV-Client`, `IslandV-Frontend`.
Abkürzungen: **CE** = `src/RemoteEvent/Chat/ChatEvent.cs`, **PE** = `src/RemoteEvent/Keypress/PressEEvent.cs`, **ST** = `src/Load/SaveThreads.cs`, **PD** = `src/ServerEvent/PlayerDeath.cs`, **ODE** = `src/RemoteEvent/Players/PlayerOutgoingDamageEvents.cs`, **CH** = `src/Handler/Characters/CharacterHandler.cs`, **VAR** = `src/Bridge/Var.cs`, **MAIN** = `IslandV-Backend/Main.cs`, **IR** = `src/Objects/Items/ItemRessource.cs`, **EOH** = `src/Handler/Event/EventObjectCollectHandler.cs`, **LEO** = `src/Load/LoadEventObjects.cs`, **LT** = `src/Load/LoadTraining.cs`, **TH** = `src/Handler/Training/TrainingHandler.cs`, **PSW** = `src/ServerEvent/PlayerSwitchWeapon.cs`.
Client: **CPI** = `IslandV-Client/module/player/index.js`, **CPP** = `IslandV-Client/module/player/player.js`, **KB** = `IslandV-Client/module/keybind/index.js`. UI: **STATS** = `IslandV-Frontend/src/components/hud/Stats.vue`.

`Random.Next(a,b)` → **a … b-1**; `Random.Next(n)` → **0 … n-1**.
`Notification.send(player, color, header, text, time = 15)` (`src/Objects/Announce.cs:11`, Sekunden). `Announce.sendAll(header, text, color = "#773f3f", time = 5)` (`src/Objects/Notification.cs:55`).

---

## 0. Überblick

| Teil | Auslöser | Zustand | Status im Bestand |
|---|---|---|---|
| Halloween / Zombie / Purge | `/event start halloween` (Admin ≥ 6) | `VAR.eventName = "halloween"` (VAR:260), `VAR.zombie` (Namensliste, VAR:261), `VAR.zombiePos` (21 Punkte, VAR:262), `CH.isZombie/killedAsZombie/killedZombie/toxicTicks` (CH:176-179) | aktiv, nur manuell |
| Minigame-Schalter | `/event start\|stop minigame` | `VAR.minigame` (VAR:236) | aktiv (nur Blitzer-Abschaltung) |
| Event-Objekte (Kürbis/Schnee/Ostereier) | DB `event_objects`, E-Taste | `VAR.eventObject` (VAR:109) | aktiv, aber alle 46 DB-Zeilen `disabled=1` → aktuell nichts geladen |
| Ostern „goldene Eier“ (Schnitzeljagd) | fest 2.–5. April | `CH.foundGoldenEggs` (CH:188), Tabelle `character_easter` | datumsgesteuert |
| Osterei-Item 226 | Event-Objekte mit `giveItemID=226` | – | Itemnutzung aktiv |
| Adventskalender | fest 1.–24. Dezember | `CH.christmas` (CH:185), Tabelle `character_christmas_2020` | datumsgesteuert |
| Fitness/Training | E an `training_positions` | `CH.trainingLevel` (CH:49), `CH.isTraining` (CH:130) | Code aktiv, **Tabelle leer (0 Zeilen)** |

Start (MAIN): `LoadTraining.start()` MAIN:190, `LoadEventObjects.start()` MAIN:236, `refreshEventPlayers()` MAIN:299, `changePlayerTraining()` MAIN:304 (läuft auch auf dem Testserver), Oster-Objekte MAIN:20-33.

---

## 1. DB (live, read-only geprüft)

| Tabelle | Schema | Zeilen |
|---|---|---|
| `event_objects` | `id int unsigned AI PK`, `x/y/z double(10,5)`, `r float DEFAULT 0`, `object int(11)` (Kommentar: `1 = Kürbis \| 2 = Schnee \| 3 = Ostereier`), `giveItemID int`, `collected tinyint(1) DEFAULT 0`, `removeAfterCollect tinyint(1) DEFAULT 1`, `disabled tinyint(1) DEFAULT 1` (AI=768) | **46**, alle `object=2, giveItemID=142, collected=0, removeAfterCollect=0, disabled=1` |
| `character_easter` | `characterID int unsigned`, `found int`, `UNIQUE KEY (characterID, found)` | 0 |
| `character_christmas_2020` | `character_id int`, `day int`, `took tinyint(1)`, `UNIQUE (character_id, day)` | 0 |
| `character_christmas_2021` | (im Code nicht verwendet) | 0 |
| `training_positions` | `id bigint PK`, `x/y/z/r double(10,5)`, `distance double(10,5)`, `type double(10,5)`, `animation varchar(255)`, `animation_dict varchar(255)` | **0** – `distance` und `type` ungenutzt |
| `characters.trainingLevel` | `int(11) NOT NULL DEFAULT 100` | – |

Relevante Items (`item_list`): 10 Weste, 27 Kokain, 28 Stahl, 29 Eisen, 30 Plastik, 31 Glas, 57 Joint, 69 Teddy, 70 Rote Rose, 71 Goldbarren, 72 Wertpapiere, 93 Verlobungsringe, 97 Lucky Halloween Box, 98 Surprise Halloween Box, 100 Hexenbesen, 101 Spinnenweben, 102 Kürbis, 103 Knochen, 105 Gedärme, 116/117/118 Gutschein 10/30/50 %, 119 Portemonnaie, 120 Kleines Portemonnaie, 121 Casino Token, 142 Schneeball (Typ 3 Waffe, `value_one = Snowball`, `value_two = 1`), 191 Geschenk, 192 Waffenteile, 202 Weihnachtstasche, 226 Osterei. Umlaute in `item_list.name` (Kürbis, Gedärme) sind in der DB mojibake gespeichert.

---

## 2. Chat-Befehle

| Befehl | Adminlevel | Ort | Wirkung |
|---|---|---|---|
| `/event <start\|stop\|additem\|location\|zone\|result> <halloween\|xmas\|minigame> [Wert]` | **≥ 6** (CE:1410) | CE:1403-1693 | siehe unten; < 3 Wörter → still (CE:1405) |
| `/infect <Vorname> <Nachname>` | **≥ 5** (CE:1997) | CE:1990-2018 | nur bei `eventName == "halloween"`: erster Charakter mit passendem Namen (case-insensitive) → `isZombie = true`, Skin `2890614022`, Name in `VAR.zombie`. Keine Rückmeldung an Admin/Opfer, kein `player_setZombie`. |

`/event`-Unterbefehle:
| Unterbefehl | Wirkung |
|---|---|
| `start halloween` | Zeitplan §3.1 (keine Sperre gegen Mehrfachstart) |
| `stop halloween` (CE:1550-1575) | `eventName = ""`; an alle `player_setEvent ""`, `player_setZombie false`; `LightControl.setAllLights(false)`; `Announce.sendAll("Ankündigung", "Das Event ist vorbei!", "773f3f", 45)`; alle `isZombie = false` + `Character.setSkin`. **Nicht** zurückgesetzt: `VAR.zombie`, `actualZone`, `minZone`, `toxicLoc`, `toxicTicks`, Wetter `HALLOWEEN`. |
| `start\|stop xmas` | leer (CE:1538-1541, 1576-1579) |
| `start minigame` / `stop minigame` | `VAR.minigame = true/false`; `yellow` `Event` „Du hast ein Minigame gestartet!“ / „Du hast ein Minigame gestoppt!“ (CE:1542-1546, 1580-1584). Einzige Wirkung: Blitzer aus (`src/RemoteEvent/SpeedCamera/SpeedCameraEvent.cs:17`). |
| `additem halloween` (CE:1588-1596) | `yellow` `Event` „Du hast einen Halloween Kürbis gesetzt!“; `INSERT INTO event_objects(x,y,z,object,giveItemID) VALUES(<x>,<y>,<z-1>,2,102)` (**object=2 = Schnee statt 1**, `disabled` bleibt Default 1); `CreateObject(1, …)` (Modell-Hash 1 = ungültig); Testserver: Blip 3/Farbe 44 „Kurbis“. Nicht live in `VAR.eventObject`. |
| `additem xmas` (CE:1597-1602) | `yellow` `Event` „Du hast einen Schneehaufen gesetzt!“; `INSERT … (x,y,z-2.35,r=Rotation.Z,object=2,giveItemID=142,removeAfterCollect=0)`; `CreateObject(739293418, z-2.35)`. `disabled` Default 1 → nach Neustart **nicht** geladen. |
| `location halloween` (CE:1604-1611) | `ST.toxicLoc = Adminposition`; `yellow` `Event` „Du hast die Location geändert“ |
| `zone halloween <m>` (CE:1612-1627) | `ST.minZone = double.Parse`; „Du hast die Zone geändert“ bzw. `red` `Event` „Bitte gib eine Größe ein!“ |
| `result halloween` (CE:1628-1691) | Discord-Webhook `Discord.sendResults` (`src/Objects/Discord.cs:48`, **Webhook-URL inkl. Token im Quelltext hartkodiert**) mit „Lebend“ (online, nicht Zombie), „Tod“ (`VAR.zombie`), „Zombies gekillt“ (`killedZombie`), „Spieler gekillt“ (`killedAsZombie`). Die beiden Zähler werden **nirgends erhöht** → immer leer. |

---

## 3. Halloween / Zombie / Purge

### 3.1 Start-Zeitplan (`/event start halloween`, CE:1414-1536)
Alle Durchsagen `Announce.sendAll("Notfalldurchsage", <Text>, "773f3f", 45)`.

| t | Zeile | Aktion |
|---|---|---|
| 0 | CE:1416 | „Es gibt eine Überspannung des Reaktors! Wir bitten alle Bürger Abstand vom Elektrizitätswerk zu halten!“ |
| 1 min | CE:1418-1421 | „Eine Abschaltung des EMP ist nicht mehr möglich!“ |
| 2 min | CE:1423-1426 | „Der EMP wird jede Sekunde hochgehen!“ |
| 3 min | CE:1428-1471 | „Vorsicht! Der EMP wurde ausgelöst!“; `eventName = "halloween"`; `LightControl.setAllLights(true)`; alle Fahrzeuge `EngineStatus=false` (+`VehicleHandler.engine=false`); laufende Telefonate beenden (`sound_play "piepton",20,true`, `smartphone_destroycall`, `sound_stop`, Funk-SharedData `funkKanal=-1`, `funkStayOnline=false`, `funkPushToTalk=false`, `funk_setdata`, `stats_setFunk false`); an alle `player_setEvent "halloween"` + `vehicle_explosion` |
| 5 min | CE:1473-1480 | an alle `sound_play "halloween",10,false`; „Durch den EMP wurden die Lüftungen und Sicherheitssystem im Labor beschädigt! Bringt euch in Sicherheit!“ |
| 6 min | CE:1482-1490 | `sound_stop`; „Wir bitten alle Bürger sich in der Stadt einzufinden! Aus dem Labor tritt Gift aus!“; `ST.toxicZoneTimer()` |
| 7 min | CE:1492-1504 | Wetter `HALLOWEEN` (`NAPI.World.SetWeather`, `VAR.weather`, an alle `player_weather`); „Zu ihrem Schutz können sie sich im Los Santos in der Innenstadt einfinden!“ |
| 8 min | CE:1506-1509 | „Findet euch bitte in der Nähe des LSPD ein!“ |
| 9 min | CE:1511-1514 | „Waffen können sie bei den zuständigen Behörden beantragen!“ |
| 10 min | CE:1516-1522 | `sound_play "halloween_durchsage",13,false` |
| 10 min 47 s | CE:1524-1530 | `sound_stop` |
| 12 min | CE:1532-1535 | „Vorsicht! Die Giftwolke legt sich um die Stadt!“ |

Client `vehicle_explosion` (`IslandV-Client/module/vehicle/sync.js:22-35`): jedes Fahrzeug ≤ 40 m lokal → `addExplosion(x,y,z-2, Typ 4, 0, hörbar, unsichtbar=true, Kamera 1)`, gestaffelt `i*125 ms` (nur Optik, lokal).

### 3.2 Giftzone `toxicZoneTimer` (ST:171-237), alle **2000 ms**, solange `eventName == "halloween"`
Startwerte: `actualZone = 6000`, `minZone = 950`, `toxicLoc = (189.26236, -943.6417, 30.687023)` (ST:171-173).
Für jeden **Nicht-Zombie**, wenn `Distanz(toxicLoc) > actualZone` **oder** `Z ≥ 100` **oder** im Fahrzeug:
- Schaden 1; wenn `actualZone ≤ minZone` oder `Z ≥ 100`: `toxicTicks++` und Staffel ≥120 → 2, ≥180 → 4, ≥240 → 6, ≥300 → 8, ≥360 → 10, ≥540 → 20 (ST:188-197). `toxicTicks` wird nie zurückgesetzt.
- Armor > 0 → `Armor -= damage` (kann negativ werden, ST:199-202); sonst Health −damage; würde Health ≤ 0 → **Zombie**: `isZombie=true`, Skin `2890614022`, Health 100, Name in `VAR.zombie`, Position `zombiePos[Next(0, Count-1)]` (letzter Punkt nie, ST:223).
- Danach `actualZone -= 11.5`, solange `> minZone` (ST:230-233) → ca. 7,4 min bis Minimum.

### 3.3 Tod während Halloween (PD:30-35, 89-113) – hat Vorrang vor allen anderen Todesarten
Tragen beenden; nach **6000 ms**: Anrufstatus/Funk zurücksetzen, Position `zombiePos[_random.Next(Count)]`, `isZombie = true`, nach 500 ms Skin `2890614022`, Health/Armor 100, `player_setZombie true`. **Nicht** in `VAR.zombie` eingetragen (Bug E-05). `setDeath` ruft während Halloween keinen Medic (CH:1142-1145) – greift nur, falls der Standardtod doch erreicht wird.

Schaden-Multiplikatoren und Gedärme-Belohnung (`HandleHalloween`/`TurnIntoZombie`, ODE:263-308: Zombie-Schaden `/1.65`, Mensch `*2.23`, Killer erhält Item 105) sind **toter Code** (Client sendet `dmg_outgoingDamage` nie).

### 3.4 Zombie-Zustand
| Wirkung | Ort |
|---|---|
| Waffen werden bei jedem Waffenwechsel entfernt, nur Unarmed | PSW:19-25 |
| alle 4 min Health/Armor 100 | `refreshEventPlayers` ST:154-169 |
| Login: Name in `VAR.zombie` → nach 6000 ms `isZombie` + Skin | CH:425-435 |
| aduty-Ende: Zombie-Skin erneut setzen | `src/RemoteEvent/Keypress/PressF12Event.cs:96-104` |
| Client: Sprint ×1.25, bei `false` ×1.0 | CPP:175-182 |
| Client: Nahkampf mit Waffe erlaubt (sonst gesperrt) | CPI:961-973 |
| Purge-Waffe am LSPD für Zombies gesperrt | PE:579 |

### 3.5 Sperren während Halloween
| Funktion | Ort |
|---|---|
| Garage, Fahrzeughändler, Kleidungsladen, Umkleide, Haus, Camper (2×) | PE:593, 1451, 1548, 1562, 1588, 1769, 1791 |
| **Lagerhalle: `return` vor der Distanzprüfung** → jedes E, das bis zur Lager-Schleife kommt, endet dort (alle späteren E-Interaktionen tot) | PE:1650-1652 |
| `press_o` | `src/RemoteEvent/Keypress/PressOEvent.cs:18` |
| Motor/Haube im Fahrzeugmenü | `src/RemoteEvent/Menu/MenuInVehicleEvent.cs:150`, `:174` |
| Anrufen → nur `sound_play "piepton",20,true` | `src/RemoteEvent/Smartphone/SmartphoneCallEvent.cs:20-24` |
| Einsteigen: Motor aus (außer aduty) | `src/ServerEvent/PlayerEnterVehicle.cs:23-30` |
| Client F2/F4 | KB:425, KB:470 |
| Client Uhrzeit fest 23:00 | CPI:69-71 |

### 3.6 Purge-Waffe (PE:574-587)
Nur bei Halloween, E ≤ 1.5 m an `(441.85898, -979.5375, 30.689583)` (LSPD), nicht Zombie: `GiveWeapon(Specialcarbine_mk2, 1200)` + `SetWeaponAmmo(…, 1200)`; `red` `Purge` „Du hast dir eine Special Carbine zum Schutz geholt!“. Kein Cooldown, kein Limit, nicht in `CH.weapons` → PSW:97-101 entfernt sie beim ersten Wechsel darauf (Bug E-03).

### 3.7 Halloween-Händler – auskommentiert
PE:343-413 (`/* … */`): Hexenbesen+Spinnenweben+Knochen → Gutscheine (−1726.6/−192.0), Gedärme-Tausch (−1699.2/−226.2). Nicht portieren (Operator-Frage F-3).

### 3.8 Halloween-Items (Itemnutzung, nur zur Vollständigkeit)
| Item | Ort | Dauer | Ziehung | Ergebnis |
|---|---|---|---|---|
| 102 Kürbis | IR:283-358 | 10 s | `Next(1,201)` = 1…200 | 1-2 → 116; 3…4 leer-Bereiche (`>=3 && <3`, `>=4 && <4` unerreichbar → Wert 3, 4 **nichts**); 5-57 → 119; 58-60 → 93; 61-66 → 27×8 (Frak ≥11 oder <1) sonst 10×3; 67-77 → 71×3; 78-90 → 101; 91-108 → 100; 109-125 → 103; 126-129 → 97; 130-137 → 98; 138-200 → 120 |
| 97 Lucky Box | IR:401-440 | 3 s | `Next(1,90)` | 1-13 → 117; 14-27 → 121×15000; 28-50 → 119; 51-60 → 121×1 + 102; 61-89 → 10×6 |
| 98 Surprise Box | IR:441-480 | 3 s | `Next(1,90)` | 1-13 → 116; 14-27 → 121×11500; 28-50 → 119; 51-60 → 121 + 102; 61-89 → 10×3 |
| 119 Portemonnaie | IR:359-379 | 3 s | `Next(2500,4000)` $ | `handTransaction("Kleines Portemonnaie gefunden", …)` |
| 120 Kl. Portemonnaie | IR:380-400 | 3 s | `Next(1500,2500)` $ | dito |

---

## 4. Event-Objekte (LEO, EOH, PE:247-334)

Laden (LEO:12-55): `SELECT * FROM event_objects`; nur `!disabled && !collected` → `new EventObjectCollectHandler(...)` (LEO:46); auf dem Testserver zusätzlich Blip 3/Farbe 44 „Event“ (LEO:46-47).

Objektmodelle (EOH:34-69):
| `object` | Modell | Rotation |
|---|---|---|
| 1 Kürbis | `-2084538847` | `(0,0,r)` |
| 2 Schnee | `739293418` | `(0,0,r)` |
| 3 Osterei | `342228747`, aber nur wenn Kette trifft: `Next(0,5)==0` (20 %), sonst `Next(0,4)==1`, `==2`, `==3`, `==4` (unmöglich), `==5` (unmöglich) → **33,75 % der Eier ohne Objekt** (unsichtbar, aber einsammelbar) |

E-Interaktion (PE:248-334), Schleife über `VAR.eventObject`; ist `character.allowCollect == false` → `return` (blockiert jedes E):
| giveItemID | Radius | Prüfungen | Wirkung |
|---|---|---|---|
| 102 | ≤ 2 m | `!collected`, Item existiert, Gewicht passt | `collect()`; `green` `Event` „Du hast etwas gefunden!“; zu schwer: `red` `Inventar` „Du kannst so viel nicht tragen!“ |
| 142 | ≤ 5 m | **kein** `collected`-Check, Gewicht | Anim `anim@mp_snowball`/`pickup_snowball` (Flag 15, 2000 ms), `player_working true`, Progress 2 s, `allowCollect=false`; nach 2000 ms `collect()`, `allowCollect=true`; Meldung sofort „Du hast etwas gefunden!“ |
| 226 | ≤ 2 m | wie 102 | wie 102 |

`collect()` (EOH:77-106): `addItem(giveItemID, 1)`; nur bei `removeAfterCollect`: Objekt nach 59 ms löschen, `UPDATE event_objects SET collected=1 WHERE id=…`, `collected = true`. Ohne `removeAfterCollect` → unbegrenzt sammelbar (Schnee: so gewollt).

### 4.1 Osterei Item 226 (IR:664-775)
5 s Animation `amb@medic@standing@kneel@base`/`base`, Abbruch über `Task`; danach `useItem(226)`, `green` `Inventar` „Du hast dein Osterei aufgemacht!“, `Next(1,80)` = 1…79:
| Wert | Anteil | Belohnung |
|---|---|---|
| 1-15 | 15/79 | 10 Weste ×2 |
| 16-21 | 6/79 | 28 Stahl ×3 |
| 22-30 | 9/79 | 29 Eisen ×4 |
| 31-38 | 8/79 | 30 Plastik ×5 |
| 39 | 1/79 | 31 Glas ×4 |
| 40-45 | 6/79 | Frak 0 oder 10…30 → 27 Kokain ×3; 1…9 → 10 ×3; 31…40 → 192 ×2; > 40 → nichts |
| 46 | 1/79 | `Next(1,20)==18` → 116 ×1, sonst 10 ×4 |
| 47-59 | 13/79 | Frak 1…10 → 29 ×4, sonst 57 Joint ×5 |
| 60-61 | 2/79 | 69 + 70 |
| 62-69 | 8/79 | 71 Goldbarren ×2 |
| 70 | 1/79 | **nichts** (Lücke) |
| 71 | 1/79 | 69 + 70 |
| 72-79 | 8/79 | 29 Eisen ×5 |
| (8-10-Zweig IR:753) | – | unerreichbar |

---

## 5. Ostern – goldene Eier (Schnitzeljagd)

Zeitraum fest **2.–5. April** (jedes Jahr, kein Ostertermin): MAIN:20, CH:357, PE:457.
- Serverstart im Zeitraum: 10 Objekte Modell `1579586187` (MAIN:23-32), global, Dimension 0, werden nie entfernt.
- Login im Zeitraum: `loadEaster()` (CH:957-1021) liest `character_easter` (letzte gelesene Zeile gewinnt, kein ORDER BY) und zeigt nach 1500 ms die aktuelle Notiz (60 s, `yellow`, `Ostern`); bei 0 zusätzlich Einleitung „Es wurden 10 goldene Eier versteckt. Jedoch braucht der Osterhase diese wieder. Er hat nurnoch einige Notizen dazu. Bring ihm diese wieder und du wirst belohnt.“ + „1. Notiz: Zur Urlaubszeit gibt großen Andrang, hier war unser aller Anfang.“
- E ≤ **3 m** an Ei *n* und `foundGoldenEggs == n-1` → nächste Notiz (60 s) + `addEasteregg()`; immer `return` in Reichweite (PE:456-549).
- `addEasteregg()` (CH:3930-3937): `foundGoldenEggs++`, `INSERT INTO character_easter(characterID,found) VALUES(id,n) ON DUPLICATE KEY UPDATE found=n` (wegen UNIQUE(characterID,found) entsteht pro Ei eine neue Zeile).

| Ei | Objekt (MAIN) | E-Punkt (PE) | Text nach Fund |
|---|---|---|---|
| 1 | (−1037.454, −2737.43018, 19.46) | gleich (PE:459) | „2. Notiz: Das zweite Ei versteckt, vom Himmel verdeckt, Eisen und Gold vereint, schau nur, wie es scheint.“ |
| 2 | **(1085.8141, −2016.6064, 40.880274)** | **(1082.45374, −1999.2583, 36.49)** – ca. 18 m daneben (Bug E-09) | „3. Notiz: Wer etwas sucht, der findet es hier, schreib einen Text und ich bring es zu dir.“ |
| 3 | (−1122.07, −270.09, 38.15) | gleich | „4. Notiz: Von hier siehst du die Skyline besonders gut, komm zu mir, aber sei auf der Hut.“ |
| 4 | (711.299, 1198.02234, 347.83) | gleich | „5. Notiz: Ein Ei aus purem Gold, von jedem gewollt. Verschlossen hinter Türen, kann keiner berühren. Du willst hier dran, dann braucht du Knarren für jedermann.“ |
| 5 | (266.3347, 222.073334, 101.38) | gleich | „6. Notiz: Abends ist hier Entertainment pur, Tagsüber ist Reinigung die Prozedur.“ |
| 6 | (152.73, 1154.53235, 226.26) | gleich | „7. Notiz: Lange Stangen, lange Beine, das ist was ich meine.“ |
| 7 | (104.250755, −1299.11523, 28.07) | gleich | „8. Notiz: Das Leben ist wie ein auf und ab, hier suchst du nicht vergeben, doch sei vorsichtig, es geht tief hinab.“ |
| 8 | (−1685.201, −1149.33691, 26.08) | gleich | „9. Notiz: Zum shoppen komm ich gerne her, doch laufen mag ich gar nicht mehr.“ |
| 9 | (−2294.12061, 184.652008, 166.91) | gleich | „10. Notiz: Zeichen sind nicht für jedermann, pass gut auf und du kommt voran.“ |
| 10 | (939.301147, 64.04381, 110.54) | gleich | „Du hast alle Ostereier gefunden! Vielen lieben Dank!“ (15 s) |

**Keine Belohnung** nach Ei 10 (trotz Ankündigung). Fortschritt ist jahresübergreifend (Tabelle ohne Jahr).

---

## 6. Adventskalender (PE:550-573)
E ≤ 3 m an `(-2248.3875, 270.03024, 174.60744)`, Monat 12 und Tag 0…24: bereits Eintrag für Tag in `CH.christmas` → `red` `Adventskalender` „Du hast bereits ein Geschenk bekommen!“; sonst `green` `Adventskalender` „Du hast ein Geschenk bekommen!“, `addItem(191,1)` (ohne Gewichtsprüfung), `INSERT INTO character_christmas_2020(character_id, day, took) VALUES(…,day,1)`. Kein `return` → E-Verarbeitung läuft weiter. Laden bei jedem Login (CH:356, CH:933-955). Tabelle ohne Jahr → Vorjahreseinträge blockieren (Bug E-12).
Item 191 Geschenk (IR:481-605): nur ab 24.12. nutzbar (sonst still nichts); 5 s; am 24./25.12. einmal pro Serverlauf mit `Next(1,40)==3` Item 202 (`VAR.xmasPresentSepcial`, VAR:256); danach `Next(1,80)` Tabelle (u. a. 10×5, 28×6, 29×12, 30×14, 31×14, 27×15/10×3/192×20, 116/117, 57×15 bzw. 29×4, 69+70, 71×5, 93, 29×20; Wert 70 = nichts).

---

## 7. Fitness / Training

### 7.1 Daten
`TrainingHandler` (TH:9-36): `x,y,z,r,animation,animationDict`. Laden LT:24 `SELECT * FROM training_positions` → `VAR.trainingPoints.Add(id, …)` (LT:40; `id` bigint per `GetInt32`). Marker auskommentiert (LT:41). `CH.trainingLevel` aus `characters.trainingLevel`, NULL → 100 (CH:608). Bereich praktisch 100 … 125.

### 7.2 Training starten (PE:414-455)
Für **jeden** Punkt ≤ 1.5 m:
| # | Prüfung | Meldung |
|---|---|---|
| 1 | `dead \|\| animation \|\| cuffed` | still `return` |
| 2 | `trainingLevel == 125` | `red` `Training` „Du bist bereits voll Trainiert!“ |
Wirkung: `Task++`; Position = Punkt, Heading = `r`; `playAnimation(dict, anim, 1, 180000, freeze: true)`; `progress_value 180`; `player_training true`; `isTraining = true`. Nach **180 000 ms**, wenn `!dead && !cuffed && Task == currentTask`: `stopAnimation`, `player_freeze false`, SharedData `player_freeze=false`, `player_itemUse false`, `progress_visible false`, `trainingLevel += 5` (max 125), `updatePlayerTraining`, `stats_setTrainingLevel`, `player_training false`, `isTraining = false`, `UPDATE characters SET trainingLevel = … WHERE account_id = …`, `lightblue` `Training` „Dein neues Trainings Level: <n>%“.
Kein `return` nach dem Start → E läuft in Ostern/Weihnachten/Halloween/Garage … weiter (Bug T-03).

### 7.3 Abbruch (PE:108-136)
E während `animation \|\| itemUse`: `Task++`, `ClearPlayerTasks`, `cancelCurrentAction`, `player_training false`; war `isTraining` → `false` + `red` `Training` „Du hast das Training abgebrochen!“. Tod/Fesseln → Timer verfällt still (aber `isTraining` bleibt true, `player_training` bleibt true → Client-Sperren, Bug T-05).

### 7.4 Abbau `changePlayerTraining` (ST:507-531), alle 60 min
Überspringt `inPrison`, `pedID != 0`; nur `!aduty`: `if (trainingLevel == 100) return;` (**beendet die ganze Schleife inkl. Neuplanung**), sonst `−10` ohne Untergrenze, `updatePlayerTraining`, `UPDATE characters SET trainingLevel WHERE account_id`.

### 7.5 Wirkung
| Ort | Wirkung |
|---|---|
| CPI:539-562 `setFitness` | Sprint-Multiplikator `1 + (min(level,125) − 100) × 0.25 / 25` für level > 100, sonst 1.0; max 1.25 (`setRunSprintMultiplierFor`) |
| STATS:161-167 | HUD-Balken: 80 → 0 %, 125 → 100 % linear |
| `src/RemoteEvent/Smartphone/SmartphoneProfilEvent.cs:105` | Profil-App zeigt `trainingLevel` |
| ST:458 | `stats_setTrainingLevel` jede Minute (`changePlayerStates`, nur Live-Server) |
| CH:753, CH:756 | Login: `updatePlayerTraining`, `stats_setTrainingLevel` (1500 ms) |
| Client-Sperren bei `player.training` | KB:210 (Pfeil runter), KB:370 (N), CPI:895/904 (Steuerung gesperrt) |

---

## 8. Remote-Events (Server → Client) dieser Systeme

| Event | Args | Quelle |
|---|---|---|
| `player_setEvent` | `""`/`"halloween"` | CE:1468, 1555 → CPP:184-186 |
| `player_setZombie` | bool | CE:1556, PD:111 → CPP:175-182 |
| `vehicle_explosion` | – | CE:1469 |
| `sound_play` / `sound_stop` | `"halloween",10,false` / `"halloween_durchsage",13,false` / `"piepton",20,true` | CE:1477, 1520, 1451 |
| `player_weather` | `"HALLOWEEN"` | CE:1500 |
| `updatePlayerTraining`, `stats_setTrainingLevel` | int | §7 |
| `player_training` | bool | PE:130, 432, 448 |
| `progress_value` / `progress_visible`, `player_working` | | PE:285-293, 431-443 |

Client → Server: nur `press_e` und Chat (keine eigenen Remote-Events).

---

## 9. Port-Abgleich (`IslandV-FiveM/src`)

| Feature | Status | Fundstelle |
|---|---|---|
| `world.eventName`, `world.minigame` | im Port vorhanden | `src/server/core/world.ts:14-21` |
| Blitzer aus bei Minigame | im Port vorhanden | `src/server/vehicles/speedcam.ts:59` |
| `/event`, `/infect`, Zeitplan, Giftzone, Purge-Waffe, `refreshEventPlayers` | fehlt (`world.eventName`/`minigame` sind daher nicht setzbar) | – |
| Halloween-Tod → Zombie | im Port vorhanden | `src/server/death/index.ts:98`, `:116-130`, Positionen `:46` |
| `Character.isZombie` | im Port vorhanden | `src/server/character/character.ts:141`; **aber** aduty liest `c.ext.get('isZombie')` (`src/server/admin/aduty.ts:77-78`) → Skin-Wiederherstellung greift nie (Port-Bug) |
| Zombie-Liste für Reconnect, Waffenentzug bei Zombies | fehlt | – |
| Halloween-Sperren Server | im Port vorhanden | `appearance/clothes.ts:181,219`, `fraction/camper.ts:86,94`, `housing/houses.ts:261`, `housing/storage.ts:216`, `phone/calls.ts:68`, `vehicles/dealer.ts:496`, `vehicles/garage.ts:421`, `vehicles/index.ts:127,250`, `vehicles/menu.ts:68,149` |
| Client: Zombie/Event-Status, Uhr 23:00, F2/F4-Sperre, Nahkampf | im Port vorhanden | `src/client/core/player-state.ts:132-136`, `client/modules/clock.ts:18`, `client/modules/keybinds.ts:298,327`, `client/modules/controls.ts:36` |
| `vehicle_explosion` (Client) | nicht geprüft/fehlt | – |
| Event-Objekte laden + E-Sammeln | fehlt | – |
| Item-Nutzung 226/102/97/98/119/120/191 | fehlt (keine Handler in `src/server/inventory/use/`) | – |
| Ostern (Objekte, Notizen, `character_easter`) | fehlt | – |
| Adventskalender | fehlt | – |
| `trainingLevel` laden, Login-Events | im Port vorhanden | `character.ts:52`, `:264`; `character/lifecycle.ts:103,106` |
| Trainings-Abbau (BUG-85 behoben, Untergrenze 100, `WHERE id`) | im Port vorhanden | `src/server/character/states.ts:63-82` |
| Profil-App zeigt Training | im Port vorhanden | `src/server/phone/apps.ts:268` |
| HUD `stats_setTrainingLevel` | im Port vorhanden | `src/client/modules/hud.ts:65` |
| Client `player_training` + Sperren | im Port vorhanden | `client/core/player-state.ts:140`, `client/modules/controls.ts:18-21`, `keybinds.ts:236` |
| Client `updatePlayerTraining` → Sprint-Multiplikator | **fehlt** (nur Zombie setzt Sprint, `player-state.ts:97,134`) | – |
| Trainingspunkte laden, E-Training, Abbruch-Meldung, `isTraining` | fehlt | – |

---

## 10. Bugs / Exploits

| # | Ort | Beschreibung | Port-Empfehlung |
|---|---|---|---|
| E-01 | CE:1414 | `/event start halloween` mehrfach → mehrere `toxicZoneTimer` parallel (doppelter Schaden/Schrumpfen), Durchsagen doppelt. | Laufzustand prüfen |
| E-02 | CE:1550-1575 | Stop setzt `VAR.zombie`, Zone, Wetter, `toxicTicks` nicht zurück → nächster Start beginnt verkleinert, Reconnect-Zombies bleiben. | vollständiger Reset |
| E-03 | PE:581-585 / PSW:97-101 | Purge-Waffe nicht im Waffenbesitz → beim Wechsel sofort entfernt; zugleich unbegrenzt abholbar. | in Waffenbesitz (temporär) + Limit |
| E-04 | PE:1650-1652 | Lager-`return` vor Distanzcheck blockiert bei Halloween alle späteren E-Interaktionen. | Distanz zuerst |
| E-05 | PD:89-113 | Halloween-Tod trägt nicht in `VAR.zombie` ein → nach Reconnect wieder Mensch. | Liste pflegen |
| E-06 | PD:31 | Halloween-Tod hat Vorrang vor Fraktionskampf/Probefahrt/Paintball. | Sonderfälle zuerst |
| E-07 | CE:1662-1683 | `killedZombie`/`killedAsZombie` nie erhöht → Discord-Ergebnis leer; Gedärme (105) nur in totem Code. | Zähler in Todeslogik |
| E-08 | `src/Objects/Discord.cs:50` | Discord-Webhook mit Token im Quelltext. | Konfig/Secret, Token rotieren |
| E-09 | MAIN:24 vs. PE:468 | Osterei 2: Objekt ≈ 18 m neben dem Fundpunkt. | Koordinaten vereinheitlichen (F-5) |
| E-10 | CH:3935, `character_easter` UNIQUE(characterID,found) | `ON DUPLICATE` greift nie, Zeile pro Ei; Laden ohne ORDER BY. Kein Jahr, keine Belohnung. | `PRIMARY KEY(characterID, year)` |
| E-11 | ST:223 | `Next(0, Count-1)` lässt letzten Zombie-Spawn aus; Spawn 5/6 doppelt (VAR:262). | |
| E-12 | PE:555-569 | Adventskalender: `day >= 0` sinnlos; Tabelle ohne Jahr (`_2020`) → Vorjahr blockiert; `addItem` ohne Gewichtsprüfung; kein `return`. | Jahr im Schlüssel |
| E-13 | CE:1591-1592 | `additem halloween` schreibt `object=2` und spawnt Modell `1`; alle `additem`-Objekte `disabled=1` → nach Neustart nicht geladen. | object=1, disabled=0 |
| E-14 | EOH:42-68 | Osterei-Modellwahl: 33,75 % unsichtbare Eier, alle Zweige gleiches Modell. | immer Modell setzen |
| E-15 | PE:250, 330-333 | `allowCollect == false` → `return` für jedes E während 2 s Schnee-Sammeln (gewollt als Sperre, aber global). | |
| E-16 | PE:277 | Schnee ohne `collected`-Prüfung und ohne Cooldown → unbegrenzt Schneebälle (Waffe 142). | Cooldown (F-6) |
| E-17 | IR:304-311, IR:764-770 | Kürbis: Werte 3 und 4 ergeben nichts; Osterei: Wert 70 nichts, Zweig 8-10 unerreichbar; Frak > 40 bei 40-45 nichts. | Tabellen bereinigen (F-7) |
| E-18 | ST:199-202 | Armor kann negativ gesetzt werden. | clamp |
| T-01 | ST:520 | `return` bei Level 100 beendet den Stunden-Timer dauerhaft (Default 100 → praktisch nach erster Stunde tot). | im Port behoben |
| T-02 | ST:521 | Abbau ohne Untergrenze (105 → 95 → … negativ). | im Port behoben (min 100) |
| T-03 | PE:415-455 | Kein `return` nach Trainingsstart; mehrere Punkte in Reichweite starten mehrere Timer. | `return` nach erstem Treffer |
| T-04 | PE:450, ST:523 | `UPDATE … WHERE account_id` → betrifft alle Charaktere des Accounts. | `WHERE id` (Port: so umgesetzt im Abbau) |
| T-05 | PE:435-453 | Tod/Fesseln während Training: `isTraining`/`player_training` bleiben true; Disconnect: Timer läuft mit altem Objekt weiter. | Abbruch-Hook bei Tod/Fessel/Disconnect |
| T-06 | `training_positions` | 0 Zeilen → Training im Live-Bestand nicht nutzbar; `distance`/`type` ungenutzt (Radius fest 1.5). | Daten nötig (F-8) |
| T-07 | CPP:175-182 vs. CPI:539-562 | `player_setZombie false` setzt Sprint auf 1.0 und überschreibt Fitness-Bonus bis zum nächsten `updatePlayerTraining`. | nach Zombie-Ende Fitness neu anwenden |
| T-08 | PE:420 | Vergleich `== 125` statt `>= 125`. | `>=` |

---

## 11. Offene Operator-Fragen

| # | Frage |
|---|---|
| F-1 | Halloween-Event komplett portieren (EMP-Zeitplan, Giftzone, Zombies, Purge-Waffe) oder vereinfachen? Mehrfachstart sperren? |
| F-2 | Sollen Zombie-Kills belohnt werden (Gedärme 105 aus totem Code) und die Ergebnis-Zähler funktionieren? Discord-Webhook weiter nutzen (neuer Token)? |
| F-3 | Halloween-Händler (auskommentiert PE:343-413) reaktivieren? |
| F-4 | Event-Objekte: Admin-Werkzeug (`/event additem`) mit `disabled=0` und Live-Spawn? Welche der 46 Schnee-Objekte aktivieren? |
| F-5 | Ostern: festen Zeitraum 2.–5. April beibehalten oder echtes Osterdatum/konfigurierbar? Belohnung nach 10 Eiern? Fortschritt pro Jahr zurücksetzen? Korrekte Koordinate Ei 2? |
| F-6 | Schneebälle unbegrenzt sammelbar lassen? |
| F-7 | Loot-Tabellen (226, 102, 191) 1:1 inkl. „nichts“-Lücken übernehmen oder bereinigen? |
| F-8 | Fitnessstudio-Punkte: Koordinaten/Animationen liefern (Tabelle leer)? +5 pro 3 min, −10 pro Stunde, Bereich 100–125, Sprint bis ×1.25 beibehalten? |
| F-9 | Adventskalender: neue Tabelle mit Jahr, Ort (−2248/270) beibehalten? |
