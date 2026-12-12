# ECO-08 – Casino – Portierungs-Spezifikation

Quelle (read-only): `IslandV-Backend/src` (Server, C#/RageMP), `IslandV-Client/module` (Client-JS), `IslandV-Frontend/src` (Vue-UI), DB `islandv_fivem` (nur SELECT).

Abkürzungen:
**RE** = `RemoteEvent/Casino/RouletteEvent.cs`, **SE** = `RemoteEvent/Casino/SlotsEvent.cs`, **RO** = `Objects/Roulette.cs`, **SL** = `Objects/Slots.cs`,
**RH** = `Handler/Casino/RouletteHandler.cs`, **RP** = `Handler/Casino/RouletteSetPaymentHandler.cs`, **LR** = `Load/LoadRoulette.cs`, **ST** = `Load/SaveThreads.cs`,
**PE** = `RemoteEvent/Keypress/PressEEvent.cs`, **PD** = `ServerEvent/PlayerDisconnect.cs`, **CH** = `Handler/Characters/CharacterHandler.cs`, **MAIN** = `IslandV-Backend/Main.cs`,
**CR** = `IslandV-Client/module/window/roulette/index.js`, **CS** = `IslandV-Client/module/window/slots/index.js`, **WJ** = `IslandV-Client/module/window/window.js`,
**VR** = `IslandV-Frontend/src/components/window/Roulette.vue`, **VS** = `IslandV-Frontend/src/components/window/Slots.vue`.

`Random.Next(a,b)` (C#) liefert **a … b-1** (obere Grenze exklusiv). Alle Wahrscheinlichkeiten unten sind daraus abgeleitet.
`Notification.send(player, color, header, text, time = 15)` → Dauer in Sekunden, Default **15 s** (`Objects/Announce.cs:11-14`; Klasse heißt dort `Notification`). Alle Casino-Notifications nutzen den Default → **15 s**.

---

## 0. Überblick / Umfang

Im Bestand existieren **nur zwei Spiele**: **Roulette** (globale, serverseitig getaktete Runde) und **Slots** (Einzelspiel). Beide spielen mit **Item 121 „Casino Token“** aus dem Hauptinventar.

| Feature | Bestand | Port-Status |
|---|---|---|
| Casino-Innenraum (IPL `vw_casino_main`, Teleport-Punkt) | DB `jumppoint_interrior` id 1, PE:1663-1683 | **im Port vorhanden** (`src/server/world/places.ts:75,103-112`, Client `src/client/modules/housing.ts:27-29`) |
| Hintertür „Casino“ (abschließbarer Jumppoint) | DB `jumppoint` id 7 | **im Port vorhanden** (`src/server/world/places.ts:74,139-141`) |
| Token kaufen (Shop 58 „Casino Token“) | DB `shop`/`shop_item` | **im Port vorhanden** (`src/server/economy/shop.ts:97-147,249`) |
| Token verkaufen („Casino Kasse“, Item-Seller 4, `nativeUI_sell_token`) | `RemoteEvent/NativeUI/ItemSell/NativeUIItemSellMaterialsEvent.cs:107-108` | **im Port vorhanden** (`src/server/economy/itemseller.ts:81`) |
| Roulette (Server-Logik, Events, Runden-Takt) | RE, RO, RH, RP, ST:1006-1096, PE:1730-1741 | **fehlt** |
| Slots (Server-Logik, Events) | SE, SL, PE:1743-1757 | **fehlt** |
| Roulette-/Slots-Positionen laden | LR, MAIN:187-188 | **fehlt** |
| Client-Bridge (CR, CS) | 2 Dateien | **fehlt** (keine Handler in `src/client`) |
| Vue-Fenster Roulette/Slots | VR, VS | **im Port vorhanden** (`ui/src/components/window/Roulette.vue` identisch; `Slots.vue` nur Bildpfad `icons/slots/` statt `/icons/slots/`, Z. 71) |
| Rundmeldung „casino“ (Sperrzone) | `RemoteEvent/Laptop/Apps/LaptopRundmeldungEvent.cs:297-310` | **im Port vorhanden** (`src/server/laptop/rundmeldung.ts:205`) |
| Intro-Text Casino (InformationText) | `Objects/NewPlayer.cs:30-31` | **im Port vorhanden** (`src/server/character/creator.ts:142`) |
| Halloween-Boxen 97/98 mit Token-Gewinn | `Objects/Items/ItemRessource.cs:401-480` | **fehlt** (gehört zum Item-/Event-System, nicht ECO-08) |
| Blackjack, Glücksrad (Lucky Wheel), Pferderennen, Poker, Casino-Props/Kameras/Animationen | **existieren im Bestand nicht** (grep `blackjack|wheel|horse|vw_prop_casino` in Backend/Client/Frontend: 0 Treffer) | – (nicht portieren / Neuentwicklung = Betreiberentscheidung, §6) |

**Wichtig für den FiveM-Client:** Der Bestand hat **keinerlei Spielwelt-Logik** für das Casino (keine Natives, keine Props, keine Kameras, keine Animationen, keine Ped-Szenen). Der Client ist eine reine Durchreiche UI ↔ Server (CR:1-29, CS:1-10). Zu portieren sind nur die Bridge-Events (§1.3) und das IPL-Laden (bereits vorhanden).

### 0.1 Stammdaten (DB, gelesen)

| Tabelle | Inhalt |
|---|---|
| `item_list` itemID 121 | name `Casino Token`, weight **0**, type_id 6, usable 1, price **1** |
| `shop` id 58 | name `Casino Token`, Pos (1117.18, 219.9785, -49.43512), r 86.9058, ped `a_f_y_femaleagent`, blip 52 / color 69, **invisible 1** (kein Blip), **owningFrac 32 (IRA)**, disabled 0, sellable 0, shoprobAllowed 0 |
| `shop_item` shop 58 | item 121, amount 1, storage 0, customPrice -1.00 (→ Preis = `item_list.price` = **1 $**) |
| `item_seller` id 4 | `Casino Kasse`, Pos (1087.7684, 221.21129, -49.20041), r -178.167, ped `s_m_m_strpreach_01`, fractionID -1 |
| `item_seller_items` seller 4 | item 121, price **1**, text `Token eintauschen`, description `Tausche deine Token für jeweils 1$!`, function `nativeUI_sell_token` |
| `jumppoint_interrior` id 1 | außen (935.9973, 47.10565, 81.0958) ↔ innen (1089.8423, 207.17555, -48.99972), ipl `vw_casino_main` |
| `jumppoint` id 7 | (1085.2249, 214.1059, -49.20027) ↔ (964.8345, 58.70407, 112.55298), fractionID -1, locked 1, reset_locked_on_start 1, description `Casino` |
| `roulette_position` | 8 Zeilen (id, x, y, z): 1 (1142.5118, 265.072, -51.84082), 2 (1148.0074, 270.5136, -51.84082), 3 (1152.7007, 265.92123, -51.84082), 4 (1147.0785, 260.50406, -51.84082), 5 (1147.9896, 250.93085, -51.03578), 6 (1145.2341, 248.14827, -51.03578), 7 (1132.9955, 265.94806, -51.03578), 8 (1130.2577, 263.2687, -51.03578) |
| `slots_position` | 46 Zeilen, **nur** Spalten x, y, z (kein id/PK), Bereich x 1103.87–1139.77, y 228.41–257.67, z -49.82…-51.08 |
| `character_inventory` item 121 | aktuell 0 Zeilen (keine Bestände) |

Laden: `LR.start()` → `SELECT * FROM roulette_position` → `Var.roulette.loc` (LR:12-41); `LR.startSlots()` → `SELECT * FROM slots_position` → `Var.slots` (LR:43-72); Aufruf MAIN:187-188. Runden-Takt gestartet MAIN:293 (`saveThread.rouletteCountdown()`).

---

## 1. Remote-Events

### 1.1 Client → Server

| Event | Args | Sender | Server-Validierung | Wirkung |
|---|---|---|---|---|
| `press_e` | – | Keybind E | Allgemein: Chat offen → return, Paintball/FracFight → return (PE:68-73). Roulette: Distanz ≤ **4 m** zu einem `roulette_position` (PE:1731-1733). Slots: Distanz ≤ **2 m** zu einem `slots_position` (PE:1744-1746) | Roulette: Spieler in `playerList`, Fenster „Roulette“ (§2.1). Slots: Fenster „Slots“ oder Fehlermeldung (§2.2) |
| `roulette_setBet` | `int field`, `int bet` | CR:3-5 (aus VR:391 `mp.trigger("roulette_setBet", field, tokenValue)`) | Charakter geladen (RE:17); `hasItem(121)` = Item-Eintrag existiert im **Hauptinventar** (RE:19, CH:1818-1826); < 2 Wetten dieses `Player` in `Var.roulette.bet` (RE:21-29). **Keine** Prüfung von `bet > 0`, `bet ≤ Bestand`, `bet ≤ 50000`, `field ∈ 0..48`, `allowBet`, Distanz/Tisch, `playerList` | Wette in `Var.roulette.bet` (RE:31), `takeItem(121, bet)` (RE:32), Notification (RE:33) |
| `roulette_close` | – | CR:27-29 (aus VR:320) | – | Entfernt **ein** Vorkommen des Spielers aus `playerList` (RE:45-46) |
| `slots_start` | `int bet` | CS:3-6 (aus VS:91 `mp.trigger("slots_start", betAmount)`); Client schreibt zusätzlich Debug `mp.gui.chat.push("Amount: " + betAmount)` (CS:5) | Nach **5 s** Verzögerung (SE:16,69): Charakter geladen (SE:20), `hasItem(121)` (SE:21). **Keine** Prüfung von Betrag, Min/Max, Bestand, Distanz, offenem Fenster, laufendem Spin | §2.2 |
| `nativeUI_sell_token` | – | NativeUI „Casino Kasse“ | siehe ECO-06/itemseller | **im Port vorhanden** |

### 1.2 Server → Client

| Event | Args | Wann | Client-Wirkung |
|---|---|---|---|
| `window_show` | `"Roulette"`, JSON `{token, maximalToken: 50000, placeBetAllowed}` | E am Roulette-Tisch (PE:1737-1739) | Öffnet VR – **nur wenn kein anderes Fenster offen** (WJ:25 `if (this.window != "") return`) |
| `mouse_set` | `true` | direkt danach (PE:1740) | Cursor an |
| `window_show` | `"Slots"`, String Tokenanzahl | E am Automaten mit ≥ 5000 Token (PE:1748-1750) | Öffnet VS (VS:55 `coinAmount = parseInt(data)`); VS setzt selbst `mouse_set true` (VS:197) |
| `roulette_stopBet` | – | Ende Setzphase, an jeden in `playerList` (ST:1013) | VR `stopBet()` → `placeBetAllowed=false` (CR:7-9, VR:325-327) |
| `roulette_reset` | – | Ergebnis, an jeden in `playerList` (ST:1043) | VR `reset()` → `placeFirstBet=null` (CR:15-17, VR:331-334) |
| `roulette_setResult` | `int WinAmount` | pro Wette nach Ergebnis (ST:1065) | VR `winAmount += value` (Sitzungssumme) (CR:19-21, VR:335-337) |
| `roulette_setCurrentToken` | `int` aktueller Bestand 121 | pro Wette nach Ergebnis (ST:1066) | VR `roulette.token = value` (CR:23-25, VR:338-340) |
| `roulette_allowBet` | – | neue Runde, an jeden in `playerList` (ST:1085) | VR `placeBetAllowed=true` (CR:11-13, VR:328-330) |
| `slots_setresult` | `int n1, int n2, int n3, int win` (win = Multiplikator × bet) | ~6,375 s nach `slots_start` (SE:57) | VS `result()` (CS:8-10, VS:149-187) |
| `notification_send` | via `Notification.send` | §3 | Toast |

### 1.3 Client-Bridge, die im FiveM-Client fehlt (1:1 aus CR/CS)

| NUI-Trigger (`mp.trigger`) | Client-Aktion |
|---|---|
| `roulette_setBet(field, tokenValue)` | `callRemote('roulette_setBet', parseInt(field), parseInt(tokenValue))` (CR:3-5) |
| `roulette_close()` | `callRemote('roulette_close')` (CR:27-29) |
| `slots_start(betAmount)` | `callRemote('slots_start', parseInt(betAmount))` (CS:3-6) – Debug-Chatzeile **nicht** portieren |
| `mouse_set(bool)` | bestehender Cursor-Handler |

| Server-Event | Client → NUI |
|---|---|
| `roulette_stopBet` / `roulette_allowBet` / `roulette_reset` | `components.Roulette.stopBet()/allowBet()/reset()` |
| `roulette_setResult(v)` / `roulette_setCurrentToken(v)` | `components.Roulette.setResult(parseInt(v))` / `setCurrentToken(parseInt(v))` |
| `slots_setresult(a,b,c,win)` | `components.Slots.result(a,b,c,win)` |

---

## 2. Spielregeln

### 2.1 Roulette

**Ein globaler Tisch-Zustand** für alle 8 Positionen (`Var.roulette`, `Bridge/Var.cs:202`): eine gemeinsame Zahl pro Runde, eine gemeinsame Wettliste.

#### Rundentakt (ST:1006-1096, Start MAIN:293)

| Phase | Dauer | Code | Aktionen |
|---|---|---|---|
| Setzphase | **35 s** | ST:1008-1022 | Initial `allowBet = true` (RH:12). Nach 35 s: an jeden in `playerList` `roulette_stopBet` + Notification, `allowBet = false` (**nur innerhalb der Schleife**, ST:1015) → `rouletteAfterSpin()` |
| Kugel rollt | **15 s** | ST:1025-1072 | Sofort Notification „Die Kugel rollt!“ (ST:1031). Nach 15 s: `selectedNumber = new Random(Guid.NewGuid().GetHashCode()).Next(0, 37)` → **0 … 36**, gleichverteilt (ST:1039-1040). An `playerList`: `roulette_reset` + Notification Zahl (ST:1043-1044). Auszahlung je Wette (ST:1046-1068), `bet.Clear()` (ST:1070) → `rouletteCooldown()` |
| Pause | **15 s** | ST:1075-1096 | Nach 15 s: `roulette_allowBet` + Notification an `playerList`, `allowBet = true` → `rouletteCountdown()`. (ST:1078-1079 würfelt eine ungenutzte Zufallszahl.) |

Zyklus = **65 s**. `RH.restTime = 60` (RH:11) ist ungenutzt. Ergebnis wird **ausschließlich serverseitig** bestimmt.

#### Felder und Auszahlung (RO:10-135)

Auszahlungsfaktor `price` = Brutto-Multiplikator **inkl. Einsatz** (der Einsatz wurde bereits beim Setzen abgezogen, RE:32).

| field | Bedeutung (UI-Name VR:356-371) | Treffer-Menge (RO-Zeile) | price | Wahrsch. | RTP |
|---|---|---|---|---|---|
| 0 | Zahl 0 | `rouletteNumber == field` (RO:26-30) | **7** | 1/37 | 18,9 % |
| 1–36 | Einzelzahl | (RO:26-34) | **5** | 1/37 | 13,5 % |
| 37 | „2 To 1“ (Spalte 3,6,…,36) | RO:21,37-44 | 3 | 12/37 | 97,3 % |
| 38 | „2 To 1“ (2,5,…,35) | RO:22,45-52 | 3 | 12/37 | 97,3 % |
| 39 | „2 To 1“ (1,4,…,34) | RO:23,53-60 | 3 | 12/37 | 97,3 % |
| 40 | „1st 12“ (1–12) | RO:18,61-68 | 3 | 12/37 | 97,3 % |
| 41 | „2nd 12“ (13–24) | RO:19,69-76 | 3 | 12/37 | 97,3 % |
| 42 | „3rd 12“ (25–36) | RO:20,77-84 | 3 | 12/37 | 97,3 % |
| 43 | „1 to 18“ | RO:16,85-92 | 2 | 18/37 | 97,3 % |
| 44 | „Even“ | RO:14,93-100 | 2 | 18/37 | 97,3 % |
| 45 | „Black“ (2,4,6,8,10,11,13,15,17,20,22,24,26,28,29,31,33,35) | RO:13,101-108 | 2 | 18/37 | 97,3 % |
| 46 | „Red“ (1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36) | RO:12,109-116 | 2 | 18/37 | 97,3 % |
| 47 | „Odd“ | RO:15,117-124 | 2 | 18/37 | 97,3 % |
| 48 | „19 to 36“ | RO:17,125-132 | 2 | 18/37 | 97,3 % |
| sonst | – | – | 0 | 0 | 0 % (Einsatz verloren) |

Auswertung je Wette (ST:1048-1067):
- `price > 0` → `WinAmount = betPrice × price`; sonst `WinAmount = -betPrice`.
- Charakter des Wett-`Player` online (`Var.character`) → bei `WinAmount ≥ 0` `addItem(121, WinAmount)` (ST:1061-1064); immer `roulette_setResult(WinAmount)` und `roulette_setCurrentToken(Bestand)` (ST:1065-1066).
- Offline → Wette verfällt (keine Gutschrift, kein Log).
- Gezahlt wird über `addItem` (CH:1654-1672) **ohne** Gewichtsprüfung (Token wiegt ohnehin 0).

#### Einsatzlimits

| Limit | Wo | Server? |
|---|---|---|
| max. Einsatz 50000 | JSON `maximalToken = 50000` (PE:1737), UI `add()` deckelt (VR:341-347) | **nein** |
| Einsatz > 0 | VR:380 | **nein** |
| Einsatz ≤ Bestand | VR:382 (lokaler, nach dem Setzen manuell reduzierter Wert VR:392) | **nein** |
| Setzen nur bei `placeBetAllowed` | VR:381 | **nein** (`allowBet` wird serverseitig nie geprüft) |
| Wetten pro Runde | UI: 1 (zweite Wette auskommentiert VR:397-412); Server: **2** pro `Player` (RE:21-29) | ja (2) |
| Chip-Buttons | +10/+100/+1000/+10000, −10/−100/−1000/−10000 (VR:41-63); Eingabefeld disabled (VR:67) | – |

UI: Schließen nur ohne laufende Wette (`placeFirstBet == null`, VR:318-323) → Spieler ist nach dem Setzen bis `roulette_reset` im Fenster gefangen. Die Anzeige „Gewinn“ (VR:32) summiert brutto Gewinne und negative Verluste (VR:335-337).

### 2.2 Slots

Ablauf PE:1743-1757 → VS → SE:13-70.

| Schritt | Code | Detail |
|---|---|---|
| E am Automaten | PE:1744-1746 | ≤ **2 m** zu einem `slots_position` |
| Bestand ≥ 5000 | PE:1748 | `getItemAmount(121) >= 5000` (nur Hauptinventar, CH:1828-1836) → `window_show "Slots"` mit Bestand als String (PE:1750); sonst Notification (PE:1754). In beiden Fällen `return` (PE:1756) |
| UI-Einsatz | VS:32,65-81 | Start 5000; „Raise“ +1000 bis 15000, dann zurück auf 5000; „Max“ = 15000. Nur clientseitig. |
| Start | VS:82-91 | Nur wenn `coinAmount - betAmount ≥ 0` und nicht `roll`; `coinAmount` wird **nie aktualisiert** (VS:55) |
| Server wartet | SE:16,69 | **5000 ms**, dann `hasItem(121)` (SE:21), `takeItem(121, bet)` (SE:23) |
| Walze 1 | SE:35-38 | +125 ms, `new Random().Next(1, 100)` → **1 … 99** |
| Walze 2 | SE:39-42 | +250 ms, `Next(1, 100)` |
| Walze 3 + Symbol | SE:43-50 | +500 ms, `Next(1, 100)`; `Slots.getNumber` je Walze |
| Ergebnis | SE:52-63 | +500 ms: `winAmount = Slots.winAmount(n1,n2,n3)`; `slots_setresult(n1,n2,n3, ToInt32(winAmount × bet))` (SE:57); bei `winAmount > 0` `addItem(121, winAmount × bet)` (SE:59-62) |
| UI-Auflösung | VS:161-183 | Walzen stoppen 3 s / 4 s / 5 s nach Ergebnis; nach 5,5 s Gewinnanzeige, `roll=false` |

Server-Zeit bis Ergebnis: 5000 + 125 + 250 + 500 + 500 = **6375 ms**. Ergebnis **serverseitig** bestimmt.

#### Symbolverteilung je Walze (SL:44-90, Eingabe 1…99; Wert 100 → Kirsche SL:90 ist **unerreichbar**)

| Nr | Symbol (Bild VS:43-54) | Treffer aus 1…99 | p |
|---|---|---|---|
| 0 | diamant | 14 | 14,14 % |
| 1 | jackpot | 1 | 1,01 % |
| 2 | sieben | 2 | 2,02 % |
| 3 | glocke | 3 | 3,03 % |
| 4 | melone | 6 | 6,06 % |
| 5 | pflaume | 8 | 8,08 % |
| 6 | kirsche | 9 | 9,09 % (Kommentar SL:54 sagt 10) |
| 7 | leer | 13 | 13,13 % |
| 8 | orange | 20 | 20,20 % |
| 9 | pfirsich | 23 | 23,23 % |

#### Gewinntabelle (SL:9-42) – Multiplikator brutto auf den Einsatz

| Bedingung (in dieser Reihenfolge) | Mult. | Wahrsch. |
|---|---|---|
| alle drei gleich: 0 Diamant | 3 | 0,283 % |
| alle drei gleich: 1 Jackpot | 50 | 0,0001 % |
| alle drei gleich: 2 Sieben | 40 | 0,0008 % |
| alle drei gleich: 3 Glocke | 30 | 0,0028 % |
| alle drei gleich: 4 Melone | 20 | 0,0223 % |
| alle drei gleich: 5 Pflaume | 15 | 0,0528 % |
| alle drei gleich: 6 Kirsche | 10 | 0,0751 % |
| alle drei gleich: 7/8/9 | 0 | – |
| sonst Walze 2 == Walze 3 == Diamant (Walze 1 ≠ Diamant) | 2 | 1,717 % |
| sonst Walze 2 == Walze 3 (kein Diamant) | 0 | – |
| sonst (Walze 2 ≠ Walze 3) und Walze 3 == Diamant | 1 (Einsatz zurück) | 12,14 % |
| sonst | 0 | 85,70 % |

**RTP ≈ 18,5 %** (Hausvorteil ≈ 81,5 %), P(Mult ≥ 1) ≈ 14,3 %, P(Mult ≥ 2) ≈ 2,15 %. Der Code-Kommentar „56 % Niete 44 % Gewinn“ (SL:56) stimmt nicht. Die Doku-Zeile „1x Diamant = 1x“ (SL:12) gilt nur für Walze 3.

---

## 3. Prüfreihenfolge mit Meldungen (verbatim)

Alle `Notification.send` → Dauer **15 s**.

### 3.1 E am Roulette (PE:1730-1741)

| # | Prüfung | Bei Treffer |
|---|---|---|
| 1 | (vorher) Chat offen / Paintball / FracFight → stumm return (PE:68-73); davor liegen alle anderen E-Handler bis JumppointIPL (PE:1663) und Ölpumpe (PE:1684) | – |
| 2 | Schleife über **alle** `roulette.loc`: Distanz ≤ 4 m | `playerList.Add(player)` (**ohne Duplikat-Prüfung**, PE:1735), `window_show Roulette`, `mouse_set true`. **Kein return** → mehrere nahe Positionen = mehrfach hinzugefügt; Kette läuft weiter zu Slots/Camper (PE:1743ff.) |

### 3.2 `roulette_setBet` (RE:13-40)

| # | Prüfung | Fehlschlag | Erfolg |
|---|---|---|---|
| 1 | Charakter geladen | stumm | – |
| 2 | `hasItem(121)` | stumm | – |
| 3 | < 2 Wetten dieses Players | `red`, „Roulette“, „Du kannst keine Wette mehr platzieren!“ (RE:36) | `yellow`, „Roulette“, „Du hast {bet} Token gesetzt!“ (RE:33) |

### 3.3 Runden-Meldungen (an `playerList`)

| Zeitpunkt | Farbe | Header | Text | Code |
|---|---|---|---|---|
| Setzphase zu | `yellow` | Roulette | „Es können keine Wetten mehr platziert werden!“ | ST:1014 |
| direkt danach | `yellow` | Roulette | „Die Kugel rollt!“ | ST:1031 |
| Ergebnis | `yellow` | Roulette | „Gewonnen hat die Zahl: {selectedNumber}“ | ST:1044 |
| neue Runde | `yellow` | Roulette | „Die neue Runde hat begonnen!“ | ST:1086 |

### 3.4 E am Automaten (PE:1743-1757)

| # | Prüfung | Fehlschlag | Erfolg |
|---|---|---|---|
| 1 | Distanz ≤ 2 m zu einem `slots_position` (erster Treffer) | weiter in der E-Kette | – |
| 2 | Bestand 121 ≥ 5000 | `red`, „Casino“, „Du hast nicht genug Token!“ (PE:1754) | `window_show Slots` |

### 3.5 `slots_start` (SE:13-70)

Keine Meldungen. Fehlschläge (kein Charakter, kein Item) sind stumm – der Client bleibt dann im Zustand `roll = true` hängen (VS:85; kein `slots_setresult`), Fenster nicht schließbar (VS:59-63).

### 3.6 Weitere Casino-Texte

| Text | Code | Port |
|---|---|---|
| Rundmeldung: „Das Casino und die Umgebung sind ab sofort eine Sperrzone. Unbefugtes betreten oder befahren wird mit einer Festnahme geahndet!“ (Farbe `3f5977`, 20 s, Announce an alle) | `LaptopRundmeldungEvent.cs:297-310` | vorhanden |
| Intro: „Solltest du mal zu viel Geld haben, … Fordere das Glück heraus und geh als Sieger vom Tisch.“ | `Objects/NewPlayer.cs:31` | vorhanden |

---

## 4. DB-Schreibzugriffe und Logs

| Aktion | DB | Code |
|---|---|---|
| Einsatz abziehen (Rest > 0) | `INSERT INTO character_inventory (character_id, item_ID, amount) … ON DUPLICATE KEY UPDATE amount` (für **alle** Items des Charakters, async) | `takeItem` CH:1967-1982 → `saveInventory` CH:2012-2021 |
| Einsatz ≥ Bestand | `DELETE FROM character_inventory WHERE item_ID = 121 AND character_id = …` | `removeItem` CH:1957-1965 |
| Gewinn gutschreiben | wie oben (`saveInventory`) | `addItem` CH:1654-1672 |
| Positionen | nur lesend (`roulette_position`, `slots_position`) | LR |

**Logs:** keine. Weder Einsätze, Ergebnisse noch Auszahlungen werden geloggt (kein `Log.*`-Aufruf in RE, SE, ST:1006-1096). Nur der allgemeine Keypress-Log von `press_e` (im Port `logKeypress`, `src/server/keypress/press-e.ts:24`).

**Persistenz Roulette-Wetten:** nur im RAM (`Var.roulette.bet`). Server-Neustart zwischen Setzen und Ergebnis = Einsatz weg.

---

## 5. Bugs / Exploits

Ergebnisse werden in beiden Spielen **serverseitig** bestimmt – das ist korrekt. Alle Exploits kommen aus fehlender Validierung der vom Client gelieferten Beträge.

| # | Ort | Problem | Folge |
|---|---|---|---|
| CAS-01 | RE:19,32 + CH:1972-1980 | `takeItem` entfernt bei `bet ≥ Bestand` einfach **alles**; Server prüft nur `hasItem`. Mit 1 Token `roulette_setBet(46, 1000000000)` senden. | Einsatz 1 Token, Gewinn bis 2·10⁹ Token (= $ über Casino Kasse). **Kritisch** |
| CAS-02 | SE:21-23,57-61 | Dasselbe für Slots: `slots_start(1000000000)` mit 1 Token. | Gewinn `mult × bet` Token für 1 Token Einsatz. **Kritisch** |
| CAS-03 | RE:32 + CH:1972-1975, ST:1055,1061-1063 | Negativer Einsatz: `takeItem(121, -X)` **erhöht** den Bestand um X; bei Verlust wird `WinAmount = -(-X) = +X` nochmals gutgeschrieben. | Garantiert +X (Gewinn) oder +2X (Verlust). **Kritisch** |
| CAS-04 | SE:23,61 | Negativer Einsatz bei Slots: +X sofort; nur bei Mult > 0 (14,3 %) wird `mult × X` wieder abgezogen (`addItem` mit negativem Wert, CH:1664). | Erwartungswert ≈ +0,81·X pro Spin. **Kritisch** |
| CAS-05 | SE:57,61; ST:1052 | `int`-Multiplikation `winAmount * bet` / `betPrice * price` ohne `checked` → Überlauf bei großen Einsätzen (negative/zufällige Beträge). | Folge von CAS-01/02 |
| CAS-06 | RE:13-40 | Kein Check `allowBet`, Distanz, `playerList`, Feld 0…48, Max 50000 (nur UI VR:342). | Wetten von überall, jederzeit, beliebig hoch |
| CAS-07 | SE:13-70 | Kein Check Distanz, offenes Fenster, Mindestbestand 5000, Einsatz 5000–15000 (nur UI VS:65-81), parallele Spins; keine Rate-Limits. | Event-Spam / Spins ohne Automat |
| CAS-08 | PE:1735, RE:45-46, PD:20-21 | `playerList.Add` ohne Duplikatprüfung und ohne `return` (PE:1730-1741). `Remove` entfernt nur ein Vorkommen. | Doppelte Meldungen; nach Disconnect bleibt ein veralteter `Player` in der Liste |
| CAS-09 | ST:1041-1045 | `TriggerEvent`/`Notification` an `playerList` ohne try/catch (anders als ST:1011-1019, 1029-1036). Wirft das an einem veralteten Player (CAS-08), bricht die Task ab → `bet.Clear()` und `rouletteCooldown()` laufen nicht. | Roulette steht bis Neustart; Einsätze dieser Runde verloren (Verhalten von RageMP bei getrenntem Player unklar → §6) |
| CAS-10 | ST:1059 | Auszahlung nur, wenn der Wett-`Player` noch online ist; Einsatz wurde bereits abgezogen. | Disconnect/Relog während des Spins = Einsatz verloren |
| CAS-11 | ST:1015 | `allowBet = false` steht in der Schleife über `playerList` → bleibt `true`, wenn niemand am Tisch steht. | Falscher Status für den nächsten Spieler (nur kosmetisch, da serverseitig ungeprüft) |
| CAS-12 | WJ:25, VR:318-323 | `window_show` wird verworfen, wenn ein anderes Fenster offen ist, der Spieler steht aber trotzdem in `playerList`; nach Schließen durch Deathscreen (WJ:9-11) fehlt `roulette_close`. | Dauernde Roulette-Meldungen ohne Fenster |
| CAS-13 | VS:179-183 | `setInterval` statt `setTimeout`: alle 5,5 s werden `betAmount=5000`, `winAmount` und `roll=false` gesetzt – auch während des nächsten Spins. Intervalle akkumulieren. | Startbutton während laufendem Spin wieder frei → Doppelstarts; Anzeige springt |
| CAS-14 | VS:55,83 | `coinAmount` wird nach Spins nie aktualisiert. | UI-Bestandsprüfung falsch (nur UI) |
| CAS-15 | SE:16,21 | Einsatz erst nach 5 s abgebucht; Spieler kann Token in der Zeit weggeben/verkaufen. Zusammen mit CAS-02: Spin mit 1 Restmünze. | Verstärkt CAS-02 |
| CAS-16 | RO:26-34 | Einzelzahl zahlt 5× (Standard: 36×), Null 7× → RTP 13,5 % / 18,9 %. Außenwetten fair (97,3 %). | Balancing (→ §6) |
| CAS-17 | SL:9-90 | Slots-RTP ≈ 18,5 %; Kommentar verspricht 44 % Gewinnquote; `getNumber(100)` unerreichbar (`Next(1,100)`). | Balancing (→ §6) |
| CAS-18 | RE:19, PE:1748 | Nur Hauptinventar zählt (`hasItem`/`getItemAmount`), Token im Rucksack werden ignoriert. | Verwirrung; Verkauf zählt dagegen Rucksack mit (`NativeUIItemSellMaterialsEvent.cs:37,42`) |
| CAS-19 | CS:5 | Debug-Ausgabe „Amount: …“ in den Chat bei jedem Spin. | Nicht portieren |
| CAS-20 | ST:1065 / VR:335-337 | `roulette_setResult` sendet bei Gewinn brutto (inkl. Einsatz), bei Verlust −Einsatz → „Gewinn“-Anzeige ist inkonsistent. | Nur Anzeige |
| CAS-21 | Shop 58 | Token-Kauf 1 $ bei Shop mit `owningFrac 32` (IRA); Port bucht 15 % Schutzgeld-Anteil (`shop.ts:28,249`) → Fraktion verdient an jedem Token-Kauf, Rückkauf bei Kasse ebenfalls 1 $. | Geldquelle für Fraktion (→ §6) |

### Port-Vorgaben (Fix-Empfehlung, nicht Bestand)
- Einsatz serverseitig: ganzzahlig, `> 0`, `≤ Bestand` (Haupt- oder Haupt+Rucksack, §6), Roulette `≤ 50000`, Slots `5000 … 15000`; Abzug **atomar vor** dem Würfeln, sonst abbrechen.
- Roulette: `allowBet` prüfen, Feld 0…48, Distanz ≤ 4 m zu einer Tischposition, Spieler in `playerList` (Set statt Liste).
- Slots: Distanz ≤ 2 m, kein paralleler Spin pro Spieler, Fenster muss offen sein.
- Wetten an `characterId` statt `Player` binden; bei Disconnect Gutschrift beim nächsten Login oder sofort in DB.
- Log-Tabelle (Einsatz, Feld/Symbole, Ergebnis, Auszahlung).

---

## 6. Offene Punkte (Betreiberentscheidung)

| # | Frage |
|---|---|
| O-1 | Roulette-Quoten übernehmen (Einzelzahl 5×, Null 7×) oder Standard (36×)? Bestand ist extrem unvorteilhaft für Spieler. |
| O-2 | Slots-Quoten (RTP 18,5 %) übernehmen oder neu kalibrieren? |
| O-3 | Roulette: Server erlaubt 2 Wetten/Runde, UI nur 1. Welche Grenze gilt? |
| O-4 | Ein globaler Roulette-Tisch für alle 8 Positionen beibehalten oder pro Tisch (Positionen 1–4 liegen um einen Tisch, 5–8 paarweise) eigene Runden? |
| O-5 | Token im Rucksack mitzählen (wie beim Verkauf) oder nur Hauptinventar (wie Bestand)? |
| O-6 | Mindestbestand 5000 zum Öffnen der Slots beibehalten? |
| O-7 | Shop 58 gehört IRA (owningFrac 32) mit 15 % Anteil an jedem Token-Kauf – so gewollt? |
| O-8 | Blackjack, Glücksrad, Pferderennen, Casino-Props/Animationen existieren im Bestand nicht. Weglassen (1:1-Port) oder als neues Feature planen? |
| O-9 | Logging/Limits (Tages-Verlustgrenze o. ä.) gewünscht? Bestand loggt nichts. |
| O-10 | Verhalten bei Disconnect während Roulette-Spin: Einsatz verfallen lassen (Bestand) oder auszahlen? |
| O-11 | CAS-09: ob RageMP beim `TriggerEvent` auf einen getrennten Player wirft, ist aus dem Code nicht feststellbar; im Port ohnehin über robuste Schleife lösen. |
| O-12 | Halloween-Boxen 97/98 (bis 15000 / 11500 Token) – im Rahmen des Event-Systems portieren? |
