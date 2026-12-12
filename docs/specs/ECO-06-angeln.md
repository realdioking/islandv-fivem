# ECO-06 – Angeln (Fischen) – Portierungs-Spezifikation

Quelle (read-only): `IslandV-Backend/src` (Server, C#/RageMP) und `IslandV-Client` (Client-JS).
Abkürzungen: **FE** = `RemoteEvent/Fishing/FishingEvent.cs`, **PE** = `RemoteEvent/Keypress/PressEEvent.cs`, **ST** = `Load/SaveThreads.cs`, **SF** = `RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs`, **CH** = `Handler/Characters/CharacterHandler.cs`, **KB** = `IslandV-Client/module/keybind/index.js`.

`Random.Next(a,b)` (C#) liefert **a … b-1** (obere Grenze exklusiv). Alle Wahrscheinlichkeiten unten sind daraus abgeleitet.
`Notification.send(player, color, header, text, time = 15)` → Dauer in Sekunden, Default **15 s** (`Objects/Announce.cs:11`).

---

## 0. Überblick

Zwei unabhängige, fast identisch kopierte Abläufe:

| Modus | Auslöser | Ort-Bedingung | Fangtabelle |
|---|---|---|---|
| **Ufer/Steg** | `press_e` (E) | ≤ 2,5 m an einem `fishing_position`-Punkt (PE:696-698) | Inline in PE:702-957 (= „legal“-Tabelle, aber anderer Müll-Tisch) |
| **Boot** | `fishing_on_boat_event` (E auf einem Boot) | ein `tug` im Umkreis ≤ 15 m (FE:21-31) | `getFish` (FE:125) bzw. `getFishIllegal` (FE:315) je nach X-Koordinate |

Gemeinsamer Zustand: `CharacterHandler.isFishing` (CH:180), `CharacterHandler.foundFish` (CH:181), `Var.fishingPlayer : Dictionary<Player,int>` (Restsekunden bis Biss, `Bridge/Var.cs:199`), `Var.fishingPosition : List<Vector3>` (`Bridge/Var.cs:198`).
Tick: `SaveThreads.startFisingTimer()` (ST:1160), gestartet in `Main.cs:300`; Spots geladen in `Main.cs:184` → `LoadFishingPositions.start()`.

---

## 1. Remote-Events

### 1.1 Client → Server

| Event | Args | Sender (Client) | Server-Validierung | Wirkung |
|---|---|---|---|---|
| `press_e` | – | KB:54-96 (E, Key-Up). Client-Gates: kein `player.dead/cuffed/chat`, keine `keycooldown`, nicht im Textchat, `windows.window == ""`; 500 ms Cooldown (KB:838-909) | siehe §2.1 | Ufer-Angeln start/stop/einholen (PE:695-1023) |
| `fishing_on_boat_event` | – | KB:60-87: nur wenn `isOnVehicle()` **und** `!isInWater()` **und** ein Fahrzeug mit `model == 2194326579` (`tug`) in ≤ 15 m, das `isInWater()` ist. Sonst wird stattdessen `press_e` gesendet | siehe §2.2 | Boot-Angeln start/stop/einholen (FE:13-123) |
| `nativeUI_sell_<x>` (20 Events, §5) | – | NativeUI-Zeile, Funktionsname aus `item_seller_items.function`; Client ruft `mp.events.callRemote(cmd)` (`module/window/nativeUI/index.js:27-29`) | Distanz ≤ 3 m zu einem beliebigen Item-Seller, der das Schlüssel-Item führt | Verkauf aller Größen einer Art (§5) |
| `/addfishingspot` (Chat) | – | Chatbefehl | `Var.testServer` **und** AdminLevel ≥ 7 (ChatEvent.cs:3053-3057) | `INSERT INTO fishing_position(x,y,z)` mit Spielerposition, 5 Nachkommastellen; Notification `yellow`, „Admin“, „Du hast einen Spot zum Fischen hinzugefügt!“ (15 s) (ChatEvent.cs:3059-3060). **Kein** Live-Nachladen in `Var.fishingPosition`. |

### 1.2 Server → Client

| Event | Args | Wann | Client-Wirkung |
|---|---|---|---|
| `player_freeze` | `true`/`false` | Start (PE:1011, FE:110) / Stop (PE:973, FE:74); außerdem `false` nach 3 s durch `playAnimation`-Timer (CH:2802) | setzt `player.freeze` (Tastensperre) (`module/player/index.js:78`) |
| `player_freezePosition` | – | Start (PE:1012, FE:111) | `freezePosition(true)` (`module/player/index.js:123`) |
| `player_unfreezePosition` | – | Stop (PE:974, FE:75) | `freezePosition(false)` (`module/player/index.js:126`) |
| `attatchment_add` | bone=`36029`, model=`1338703913`, offset=`(-0.05, 0.368, 0.22)`, rot=`(0, 30.0, 90)` | Start (PE:1014, FE:113) | erzeugt **lokales** Objekt, nach 200 ms an Ped angehängt (`module/attachment/index.js:5-25`) |
| `attatchment_remove` | – | Stop (PE:975, FE:76) | zerstört das (eine globale) Objekt (`module/attachment/index.js:27-32`) |
| SharedData `anim` | `true`/`false` | Start (PE:1013, FE:112) / Stop (PE:972, FE:73) | Anim-Flag |
| `Client:StopAnim` (+ `Client:SyncStopAnim` an alle) | dict, name | via `stopAnimation()` (CH:2867-2879): bei Stop **und** automatisch nach 3 s (siehe Bug B12) | stoppt Animation |
| `notification_send` | JSON | alle Notifications | – |
| `stats_setMoney` | moneyHand | Verkauf via `handTransaction` (CH:3659-3664) | HUD |
| `window_show` `"NativeUI"` | JSON | E am Item-Seller (PE:1375-1404) | Verkaufsmenü |

Animation: `playAnimation("amb@world_human_stand_fishing@idle_a", "idle_a", 31)` (PE:1010, FE:109) – Defaults: `duration = 3000`, `freeze=false`, `progressbar=false` (CH:2781). Setzt außerdem die Waffe auf `Unarmed` (CH:2781-2790).
Prop: Modell-Hash `1338703913` (laut Name vermutlich `prop_fishing_rod_01` – beim Port verifizieren), Bone `36029` (wird im Client direkt als Bone-Index an `attachTo` gegeben; in FiveM `GetPedBoneIndex(ped, 36029)` verwenden).

---

## 2. Bedingungsprüfungen (in Reihenfolge)

### 2.1 Ufer – `press_e` (PE:60 ff.)

Vor dem Angel-Block laufen alle anderen E-Interaktionen; jede kann vorher `return` auslösen (PE:60-694). Relevant:

1. Charakter existiert (PE:66), sonst nichts.
2. `character.chatOpen` → return (PE:68).
3. `inPaintball || fracFight` → return (PE:71).
4. Trägt jemanden → Tragen beenden, return (PE:80-105).
5. `character.animation || character.itemUse` → generischer Abbruch (`cancelCurrentAction`, Farming/Training/Verkauf/Labor abbrechen), **return** (PE:108-150). ⚠ Fishing-State wird hier NICHT zurückgesetzt (Bug B12).
6. … weitere E-Ziele (Zivildienst, platzierte Objekte, Lifeinvader, Szenario-Safe …).
7. **Fischen** (PE:695): für jeden Spot in `Var.fishingPosition`: `DistanceTo(pos) <= 2.5` (PE:698) → erster Treffer:
   - **a) `isFishing == true`** (PE:700):
     - wenn `foundFish` (PE:702): Fang würfeln (§3.2), Notification `green`, „Angeln“, „Du hast etwas gefangen!“, **5 s** (PE:958); `foundFish=false` (PE:960); `takeItem(107,1)` (Köder) (PE:961); `saveInventory()` (PE:962).
     - immer: aus `Var.fishingPlayer` entfernen (PE:966-969), `isFishing=false` (PE:970), `stopAnimation()` (PE:971), SharedData `anim=false` (PE:972), `player_freeze false` (PE:973), `player_unfreezePosition` (PE:974), `attatchment_remove` (PE:975).
     - ⇒ Einholen beendet **immer** das Angeln; erneutes E startet neu.
   - **b) `isFishing == false`** (PE:977):
     - `hasItem(106) && hasItem(107)` (Angel + Köder, **nur Hauptinventar**) (PE:979); sonst: leerer else-Zweig – **keine Meldung** (PE:1016-1019).
     - Platzprüfung (PE:981-996): wenn `getInventoryWeight() + 1.2 > getMaxInventoryWeight()`:
       - mit Rucksack: wenn `getBackpackWeight() + 1.2 > getBackPackSize()` → `red`, „Inventar“, „Du hast nicht genug Platz!“ (15 s), return.
       - ohne Rucksack → dieselbe Meldung, return.
     - falls nicht schon in `Var.fishingPlayer`: `time = Next(21,41)` (→ 21…40 s), hinzufügen (PE:998-1008).
     - `isFishing=true`, Animation, `player_freeze true`, `player_freezePosition`, `anim=true`, `attatchment_add` (PE:1009-1014).
   - danach `return` (PE:1021) – auch wenn nichts passiert ist (E wird „verbraucht“).

### 2.2 Boot – `fishing_on_boat_event` (FE:13-123)

1. `player.Vehicle != null` → return (FE:16).
2. Charakter existiert (FE:18).
3. Irgendein Fahrzeug mit `Model == GetHashKey("tug")` mit `DistanceTo <= 15` (FE:21-31). Sonst: **nichts** (keine Meldung).
4. **`isFishing == true`** (FE:34):
   - wenn `foundFish` (FE:36): Zone bestimmen (FE:38-58, siehe §3.1) → `getFish` oder `getFishIllegal`; Notification `green`, „Angeln“, „Du hast etwas gefangen!“, **5 s** (FE:59); `foundFish=false` (FE:61); `takeItem(107,1)` (FE:62); `saveInventory()` (FE:63).
   - immer: Cleanup identisch zu Ufer (FE:66-76).
5. **`isFishing == false`** (FE:78):
   - `hasItem(106) && hasItem(107)` (FE:80); sonst leerer else (FE:115-118), keine Meldung.
   - Platzprüfung wie Ufer, aber mit **fest 10.00** statt `getMaxInventoryWeight()` (FE:82): `red`, „Inventar“, „Du hast nicht genug Platz!“ (15 s) (FE:88, FE:94).
   - falls nicht in `Var.fishingPlayer`: `time = Next(15,45)` (→ **15…44 s**) (FE:104-106).
   - Start wie Ufer (FE:108-113).
6. `return` (FE:120).

### 2.3 Tick – `startFisingTimer` (ST:1160-1202), alle **1000 ms** (ST:1201), rekursiv neu geplant (ST:1200)

Für jeden Eintrag `(player, rest)` in `Var.fishingPlayer.ToArray()` (ST:1163):
- wenn `rest - 1 <= 0` (ST:1165):
  - neuer Timer `Next(21,41)` → 21…40 s (ST:1167-1172) (Angeln läuft weiter).
  - wenn Charakter existiert (ST:1177): Notification `"yello"` (sic, Tippfehler), „Angeln“, „Du hast etwas am Haken!“, **7 s** (ST:1179); `foundFish = true` (ST:1180);
  - nach **8000 ms** (ST:1181-1189): wenn `foundFish` noch true → Notification `"yello"`, „Angeln“, „Du warst zu langsam!“, **5 s** (ST:1185), `foundFish=false` (ST:1186). Köder wird dabei **nicht** verbraucht, Angeln läuft weiter.
- sonst `rest - 1` (ST:1196).

⇒ Reaktionsfenster nach Biss: **8 s**, erneut E drücken (am Spot bzw. am Boot).

---

## 3. Fang-Logik, Wahrscheinlichkeiten, Items

### 3.1 Zone (nur Boot) – FE:38-58
Die Y-Bedingung (`Y <= -1209.7784 || Y >= 7094.1196`) hat zwei **identische** Zweige → wirkungslos. Effektiv:
- `X <= 106.548454 || X >= 2057.8` → `getFishIllegal` (FE:315)
- sonst → `getFish` (FE:125)

Keine Strafverfolgung/Wanted o. Ä. bei „illegal“ – es ist nur eine erweiterte Tabelle.

### 3.2 Müll-Wurf (Junk)

| Tabelle | Junk-Chance | Junk-Verteilung |
|---|---|---|
| Ufer (PE:705-731) | `Next(0,5)==2` → 1/5 = 20 % | `Next(0,40)`: 0–24 → **109 Algen** (62,5 %), 25–39 → **110 Schuh** (37,5 %) |
| Boot legal `getFish` (FE:131-156) | `Next(0,5)==2` → 20 % | `Next(0,50)`: 0–24 → **109** (50 %), 25–46 → **110** (44 %), 47–49 → **308 Schrott** (6 %) |
| Boot illegal `getFishIllegal` (FE:321-346) | `Next(0,7)==3` → 1/7 ≈ 14,29 % | wie legal |

### 3.3 Arten-Wurf

Ufer (PE:734) und Boot-legal (FE:160): `Next(0,80)` → 0…79. Boot-illegal (FE:350): `Next(0,171)` → 0…170.

| Wert | Art | klein / normal / groß (Item-ID) | Anteil legal (/80) | Anteil illegal (/171) | Quelle |
|---|---|---|---|---|---|
| 0 | **nichts** (kein Zweig) | – | 1 (1,25 %) | 1 | FE:161, FE:351, PE:735 |
| 1–12 | Aal | 130 / 108 / 136 | 12 | 12 | FE:161-185, 351-375 |
| 13–16 | Lachs | 131 / 111 / 137 | 4 | 4 | FE:186-210 |
| 17–24 | Kugelfisch | 132 / 112 / 138 | 8 | 8 | FE:211-235 |
| 25–44 | Karpfen | 133 / 113 / 139 | 20 | 20 | FE:236-260 |
| 45–64 | Brassen | 134 / 114 / 140 | 20 | 20 | FE:261-285 |
| 65–80 | Hecht | 135 / 115 / 141 | 15 (65–79) | 16 | FE:286-310 |
| 81–87 | Blobfisch | **135**(!) [Check 280] / 279 / **278** | – | 7 | FE:501-525 |
| 88–89 | Delfin | **135**(!) [Check 281] / 282 / 283 | – | 2 | FE:526-550 |
| 90–101 | Forellenbarsch | 284 / 285 / 286 | – | 12 | FE:551-575 |
| 102–109 | Laternenfisch | 287 / 288 / 289 | – | 8 | FE:576-600 |
| 110–123 | Tilapia | 290 / 291 / 292 | – | 14 | FE:601-625 |
| 124–130 | Oktopus | 293 / 294 / 295 | – | 7 | FE:626-650 |
| 131–142 | Rochen | 296 / 297 / 298 | – | 12 | FE:651-675 |
| 143–148 | Seeteufel | 299 / 300 / 301 | – | 6 | FE:676-700 |
| 149–152 | Seepferd | 302 / 303 / 304 | – | 4 | FE:701-725 |
| 153–154 | Hai | 305 / 306 / 307 | – | 2 | FE:726-750 |
| 155–169 | Thunfisch | 309 / 310 / 311 | – | 15 | FE:751-775 |
| 170–171 | Schildkröte | 312 / 313 / 314 | – | 1 (nur 170) | FE:776-800 |

Gesamtwahrscheinlichkeit = (1 − Junk-Chance) × Anteil. Beispiel legal Karpfen: 0,8 × 20/80 = 20 %.

**Größen-Wurf** je Art: `Next(0,6)` → 0…5: `==0` → **klein** (1/6), `2..4` → **normal** (3/6), sonst (1 oder 5) → **groß** (2/6) (z. B. FE:163-184).

### 3.4 Gutschrift / Gewicht

| Pfad | Prüfung | Gutschrift | bei kein Platz |
|---|---|---|---|
| Ufer (PE:711ff.) | `getInventoryWeight()+1.2 <= getMaxInventoryWeight()` → `addItem`; sonst `hasBackpack() && getBackpackWeight()+1.2 <= getBackPackSize()` → `addBackpackItem` | Menge 1 | Item verfällt still, Köder trotzdem weg, Meldung „gefangen“ |
| Boot (FE) | `hasInventoryWeightSelfCheck(id)` (echtes Item-Gewicht + `canPossessItemInMain`) (CH:1675-1686) → `addItemSelfSelect(id,1)` (Haupt-, sonst Rucksack, CH:1688-1706) | Menge 1 | wie oben |

Inventar-Grenzen: Hauptinventar 10.00 + Tasche 23/24/25/26 (+5/+10/+15/+20) (CH:1730-1738); Rucksack 238 → 25.00, 202 → 30.00 (CH:1741-1746).
Verbrauch: Köder 107 ×1 nur bei erfolgreichem Einholen (PE:961, FE:62). Angel 106 wird nie verbraucht.

### 3.5 Items (DB `item_list`, read-only abgefragt)

| ID | Name | Gewicht | item_list.price |
|---|---|---|---|
| 106 | Angel | 1.2 | 1399.99 |
| 107 | Köder | 0.1 | 5.59 |
| 108 / 130 / 136 | Aal / Kleiner Aal / Großer Aal | 0.85 / 0.55 / 1.15 | 70.99 |
| 109 | Algen | 0.85 | 12.99 |
| 110 | Schuh | 0.85 | 23.94 |
| 111 / 131 / 137 | Lachs | 1.2 / 0.9 / 1.5 | 155.99 |
| 112 / 132 / 138 | Kugelfisch | 0.65 / 0.45 / 0.95 | 102.99 |
| 113 / 133 / 139 | Karpfen | 1.0 / 0.7 / 1.25 | 45.99 |
| 114 / 134 / 140 | Brassen | 1.05 / 0.75 / 1.35 | 53.99 |
| 115 / 135 / 141 | Hecht | 1.1 / 0.8 / 1.4 | 58.99 |
| 278 / 279 / 280 | Kleiner / – / Großer Blobfisch | 0.8 / 0.9 / 1.1 | 0 |
| 281 / 282 / 283 | Kleiner / – / Großer Delfin | 1.8 / 2.1 / 2.4 | 0 |
| 284 / 285 / 286 | Forellenbarsch | 1.3 / 1.4 / 1.65 | 0 |
| 287 / 288 / 289 | Laternenfisch | 0.8 / 0.95 / 1.25 | 0 |
| 290 / 291 / 292 | Tilapia | 0.6 / 0.75 / 1.05 | 0 |
| 293 / 294 / 295 | Oktopus | 1.1 / 1.35 / 1.55 | 0 |
| 296 / 297 / 298 | Rochen | 1.05 / 1.15 / 1.25 | 0 |
| 299 / 300 / 301 | Seeteufel | 1.15 / 1.25 / 1.45 | 0 |
| 302 / 303 / 304 | Kleines / – / Großes Seepferd | 0.45 / 0.65 / 0.75 | 0 |
| 305 / 306 / 307 | Hai | 1.65 / 2.15 / 2.35 | 0 |
| 308 | Schrott | 0.35 | 0 |
| 309 / 310 / 311 | Thunfisch | 1.05 / 1.15 / 1.35 | 0 |
| 312 / 313 / 314 | Kleine / – / Große Schildkröte | 1.05 / 1.15 / 1.35 | 0 |

Bezug Angel/Köder: `shop` id 57 „Angelshop“ (-1579.302, -951.54474, 13.01738), Ped `a_m_y_polynesian_01`, `owningFrac` 32, **`invisible` = 1**; `shop_item`: 106 und 107 je `amount 1`, `storage 5`, `customPrice -1.00`.

### 3.6 DB-Zeilen

| Tabelle | Zeilen | Bemerkung |
|---|---|---|
| `fishing_position` (id, x, y, z) | **340** (336 distinkte Koordinaten → 4 Duplikate, z. B. id 46/47, 73/74, 82/83, 264/265) | Cluster: Del-Perro-Pier ≈ 188 (x ≈ -1900…-1782, y ≈ -1270…-1200, z ≈ 8.6 bzw. ≈ 1.6), Chumash-Pier ≈ 152 (x ≈ -3428…-3333, y ≈ 964…983, z ≈ 8.29) |
| `item_seller` | 5 gesamt, davon 2 Fisch: id **1** „Fisch Händler“ (-320.1901, -2767.54, 5.1401, r -1.79868, Ped `ig_chef2`), id **6** „Fisch Händler“ (4987.887, -5197.286, 2.50342, r 36.3775, Ped `s_m_y_factory_01`, Cayo Perico); `fractionID -1` | Name in DB als Latin1-Mojibake („HÃ¤ndler“) |
| `item_seller_items` | 26 gesamt, 17 bei Seller 1, 3 bei Seller 6 | siehe §5 |

---

## 4. Zustands-Lebenszyklus

| Ereignis | `isFishing` | `foundFish` | `Var.fishingPlayer` | Client |
|---|---|---|---|---|
| Start (E am Spot / am Boot) | true | unverändert | add (falls fehlt) mit 21–40 s (Ufer) bzw. 15–44 s (Boot) | freeze, freezePosition, Prop, Anim |
| +3 s (Default-Duration von `playAnimation`, CH:2797-2813) | – | – | – | `player_freeze false`, Animation gestoppt, `anim=false` (freezePosition + Prop bleiben) |
| Biss (Tick) | – | true | Timer neu 21–40 s | „Du hast etwas am Haken!“ |
| +8 s ohne Einholen | – | false | – | „Du warst zu langsam!“ |
| Einholen/Stop (E erneut) | false | false | remove | unfreeze, Prop weg |
| E innerhalb der ersten 3 s (animation=true) | **bleibt true** | – | bleibt | `cancelCurrentAction` (PE:108-150) |
| Tod / Fesseln / Fahrzeug einsteigen / Teleport / Wegbewegen | **keine Behandlung** | – | bleibt | – |
| Disconnect | (Charakter-Objekt weg) | – | **bleibt** (kein Handler) | – |

Nebenwirkungen von `isFishing == true`: F2 (Smartphone), F3 (Laptop), F4 (Funk) gesperrt (PressF2Event.cs:21, PressF3Event.cs:21, PressF4Event.cs:21); Numpad-Animationen gesperrt (PressNumpad.cs:20, 37, 54, 72, 90, 110, 132, 152, 170, 187).

Boot vs. Ufer:
- Boot braucht keinen Spot, nur `tug` ≤ 15 m (Server prüft weder Wasser noch Deck); Client entscheidet per `isOnVehicle()` + `vehicle.isInWater()` (KB:62-71).
- Boot nutzt korrekte Item-Gewichte, Ufer fixe 1.2.
- Boot hat Zone legal/illegal + Schrott, Ufer nur legal-Tabelle mit eigenem Müll-Tisch.
- Startzeit Boot 15–44 s, Ufer 21–40 s; danach beide 21–40 s.
- Die Fangzone wird bei **Einholen** bestimmt, nicht beim Auswerfen.

---

## 5. NativeUI-Verkaufsmenü

Öffnen: E ≤ 3 m an Item-Seller (PE:1333-1404). Für Seller-ID 5 zusätzlich `fractionID >= 31` (PE:1335-1337); Fisch-Seller 1/6 ohne Bedingung.
- Fenstertitel: **„Verkäufer“** (PE:1378)
- Zeile 0: Titel „Exit“, Beschreibung „Fenster schließen“, Funktion `nativeUI_close` (PE:1379)
- Zeile i: Titel = `item_seller_items.text`, Beschreibung = `Item.getItemname(itemID) + " - " + price + "$"`, Funktion = `function` (falls leer: `item_seller_sell_item|sellerID|itemID|price`) (PE:1383-1399). Reihenfolge = DB-Lese-Reihenfolge (kein ORDER BY, `ItemSellerHandler.cs:39`).

Server-Handler (alle in SF, gleiches Muster, Beispiel SF:14-67):
1. Charakter existiert.
2. Für **jeden** Seller in `Var.itemSeller` mit `DistanceTo <= 3`: wenn Seller das Schlüssel-Item führt → Summe bilden, alle Items der Art aus Haupt- **und** Rucksack-Inventar komplett entfernen (`removeItem` + `removeBackpackItem`); `found = true` (auch wenn Schlüssel-Item fehlt).
3. `total == 0` → `red`, „Händler“, „Du hast nichts für mich!“ (15 s); sonst `handTransaction(item.text, total)` (Bargeld + `log_money`) und `green`, „Händler“, „Du hast $<total> bekommen!“ (15 s).
4. `!found` → `red`, „Händler“, „Komm etwas Näher!“ (15 s).

Preis: `price × Menge` (normal), `price × 0.8 × Menge` (klein), `price × 1.2 × Menge` (groß), je Gruppe `Math.Round(…, 2)`. Kein Fortschrittsbalken, kein Cooldown.

| Event | SF-Zeile | Schlüssel-Item (Preisquelle) | normal ×1.0 / klein ×0.8 / groß ×1.2 | Seller (DB) | Preis DB | Status |
|---|---|---|---|---|---|---|
| `nativeUI_sell_aal` | 14 | 108 | 108 / 130 / 136 | 1 | 150.00 | ok |
| `nativeUI_sell_algen` | 70 | 109 | nur 109 | 1 | 12.99 | ok |
| `nativeUI_sell_schuh` | 108 | 110 | nur 110 | 1 | 23.94 | ok |
| `nativeUI_sell_lachs` | 146 | 111 | 111 / 131 / 137 | 1 | 155.99 | ok |
| `nativeUI_sell_kugelfisch` | 203 | 112 | 112 / 132 / 138 | 1 | 102.99 | ok |
| `nativeUI_sell_karpfen` | 260 | 113 | 113 / 133 / 139 | 1 | 45.99 | ok |
| `nativeUI_sell_brassen` | 317 | 114 | 114 / 134 / 140 | 1 | 53.99 | ok |
| `nativeUI_sell_hecht` | 374 | 115 | 115 / 135 / 141 | 1 | 58.99 | ok |
| `nativeUI_sell_blob` | 431 | 279 | 279 / 278 / 280 | 1 | 134.99 | Tippfehler SF:453 (B19) |
| `nativeUI_sell_dolphin` | 488 | **282** | 282 / 281 / 283 | 6 führt **281** | 189.91 | **defekt** (B17) |
| `nativeUI_sell_forellenbarsch` | 545 | 285 | 285 / 284 / 286 | 1 | 65.93 | ok |
| `nativeUI_sell_lantern` | 602 | 288 | 288 / 287 / 289 | 1 | 114.99 | ok |
| `nativeUI_sell_tilapia` | 659 | 291 | 291 / 290 / 292 | 1 | 89.91 | ok |
| `nativeUI_sell_oktopus` | 716 | 294 | 294 / 293 / 295 | 1 | 106.99 | ok |
| `nativeUI_sell_rochen` | 773 | 297 | 297 / 296 / 298 | 1 | 101.99 | ok |
| `nativeUI_sell_seeteufel` | 830 | 300 | 300 / 299 / 301 | 1 | 139.91 | ok |
| `nativeUI_sell_seahorse` | 887 | 303 | 303 / 302 / 304 | 1 | 153.58 | ok |
| `nativeUI_sell_shark` | 944 | 306 | 306 / 305 / 307 | 6 | 191.46 | ok (nur Seller 6) |
| `nativeUI_sell_thunfisch` | 1001 | 310 | 310 / 309 / 311 | 1 | 132.32 | ok |
| `nativeUI_sell_turtle` | 1058 | **310** | **310 / 309 / 311** (Thunfisch!) | 6 führt **313** | 211.68 | **defekt** (B18) |

DB-Texte (`text` / `description`), z. B. „Aal verkaufen“ / „Verkaufe deinen Aal für 150$“ – vollständig in `item_seller_items` (Seller 1: 108–115, 279, 285, 288, 291, 294, 297, 300, 303, 310; Seller 6: 281, 306, 313).
Nicht verkaufbar: **308 Schrott**, alle Delfine, alle Schildkröten.

---

## 6. Bugs / Exploits im Original (für den Port zu beheben)

| # | Ort | Problem |
|---|---|---|
| B1 | FE:21-31 | Boot-Event prüft nur „irgendein `tug` ≤ 15 m“ – nicht Wasser, nicht „steht auf dem Boot“, nicht Besitz. Client-Check (KB:62-71) umgehbar → neben einem geparkten Tug (auch an Land) überall angeln, inkl. „illegaler“ Tabelle. |
| B2 | FE:82 | Startprüfung nutzt fest `10.00` statt `getMaxInventoryWeight()` (Taschen-Bonus ignoriert). |
| B3 | FE:38-58 | Y-Bedingung tot (beide Zweige identisch); Zone faktisch nur über X. |
| B4 | FE:160-161, FE:350-351, PE:734-735 | Wert 0 → kein Fang, trotzdem „Du hast etwas gefangen!“ und Köder verbraucht. |
| B5 | FE:137ff., PE:711ff. | Bei vollem Inventar geht der Fang still verloren, Köder wird verbraucht, Erfolgsmeldung kommt trotzdem. |
| B6 | FE:506-508, FE:531-533 | Kleiner Blobfisch/Delfin: Gewichtscheck für 280/281, gutgeschrieben wird **135 (Kleiner Hecht)**. |
| B7 | FE:501-524 | Blobfisch-Größen vertauscht: „groß“-Wurf gibt 278 (Kleiner Blobfisch), „klein“ prüft 280 (Großer). |
| B8 | FE:171ff. (alle Arten) | Größenverteilung: Wert 1 fällt in den else-Zweig → groß 33 %, klein 17 %, normal 50 % (vermutlich unbeabsichtigt). |
| B9 | FE:776, FE:286 / PE:920 | Obergrenzen `<= 171` bzw. `<= 80` unerreichbar (Schildkröte effektiv 1/171). |
| B10 | PE:711ff. | Ufer-Fang prüft fest 1.2 kg statt Item-Gewicht und ohne `canPossessItemInMain` → bis +0,3 kg Überladung (z. B. 137 = 1.5). |
| B11 | PE:961, FE:62 | Köder wird beim Einholen ohne erneute Prüfung abgezogen (`takeItem` no-op wenn weg). Köder/Angel können während des Angelns weggegeben/eingelagert werden → Angeln ohne Kosten. Nur Hauptinventar zählt (PE:979, FE:80). |
| B12 | PE:1010, FE:109, CH:2781/2797-2813; PE:108-150 | `playAnimation` mit Default-Duration 3000 ms: Angel-Animation und `player_freeze` enden nach 3 s, `freezePosition` + Prop bleiben. E in den ersten 3 s trifft den generischen Abbruch-Block → Animation weg, Fishing-State bleibt aktiv. |
| B13 | ST:1160-1202, kein Disconnect-Handler | `Var.fishingPlayer` (Key = `Player`) wird bei Disconnect nie bereinigt → Leak; Tick läuft auf toten Player-Objekten weiter. `Notification.send` (Announce.cs:11-15) prüft `player.Exists` nicht – eine Exception im Tick-Callback würde das rekursive Neuplanen (ST:1200) verhindern → Angeln für **alle** tot. |
| B14 | – (keine Stelle) | Kein Abbruch bei Tod, Fesseln, Fahrzeug, Teleport, Wegbewegen. `isFishing` bleibt true → F2/F3/F4/Numpad gesperrt bis E am Spot oder Relog; Bisse laufen weiter. |
| B15 | ST:1181-1189 | 8-s-Timeout schließt keinen Biss-Token ein; aktuell harmlos (min. 15 s bis zum nächsten Biss), bei kürzeren Timern löscht ein alter Timeout einen neuen Biss. |
| B16 | `module/attachment/index.js:5-32` | Angel-Prop nur lokal erzeugt (für andere unsichtbar), eine globale `object`-Variable – zweites `attatchment_add` überschreibt, altes Objekt bleibt liegen. |
| B17 | SF:500, SF:505 | Delfin: Schlüssel 282, Seller 6 führt 281 → nie verkaufbar. Zusätzlich `getItemAmount(285)` statt 282 → bei Fix des Schlüssels würden Forellenbarsche (Hauptinventar) als Delfine bezahlt, ohne sie zu entfernen (**Geld-Dupe**). |
| B18 | SF:1070-1092 | Schildkröte nutzt Thunfisch-IDs 310/309/311 → Schildkröten unverkaufbar; an Seller 1 verkauft das Event Thunfisch. |
| B19 | SF:453 | Blob: `hasBackpackItem(135)` statt 278 (harmlos, aber falsch). |
| B20 | SF (alle) | Events ohne Menükontext aufrufbar (nur 3-m-Check), `found=true` auch ohne passendes Item am Seller → stille No-Op. Kein Cooldown. |
| B21 | Announce.cs:11 / ST:1179, ST:1185 | Farbe `"yello"` (Tippfehler) bei Biss-/Zu-langsam-Meldungen. |
| B22 | FE:16 / PE:695ff. | Serverseitig kein `dead`/`cuffed`-Check (nur Client KB:56); Ufer-Block prüft kein Fahrzeug. |
| B23 | ChatEvent.cs:3053-3062 | `/addfishingspot` nur auf Testserver, kein Live-Reload, keine Duplikatprüfung (4 Duplikate in DB). |
| B24 | FE:104-105 vs. PE:1003-1004 | Inkonsistente Startzeiten (Boot 15–44 s, Ufer 21–40 s). |
| B25 | PE:1016-1019, FE:115-118, FE:32 | Fehlende Angel/Köder oder kein Tug → keine Rückmeldung an den Spieler. |
| B26 | CH:3662 | `log_money`-INSERT per String-Konkatenation (`item.text`) – im Port parametrisieren. |

---

## 7. Offene Punkte – Entscheidung Betreiber

1. **Boot-Angeln**: Nur `tug` behalten oder alle Boote? Serverseitig „Spieler steht auf Deck eines Boots im Wasser“ erzwingen (empfohlen)?
2. **„Illegal“-Zone** (X ≤ 106.55 oder X ≥ 2057.8): Nur Tabelle wechseln (wie Original) oder echte Konsequenz (Wanted/Strafe)? Y-Grenzen (−1209.78 / 7094.12) wieder aktivieren?
3. **Bugfixes mit Balance-Auswirkung**: Größenverteilung (B8: 1/6–3/6–2/6 beibehalten oder 1/3 je), „nichts“-Ergebnis (B4), Blob/Delfin-Item-Fehler (B6/B7) – originalgetreu oder korrigiert?
4. **Preise**: Aal im Seller 150.00, in `item_list` 70.99; neue Arten haben `item_list.price = 0`. Welche Quelle ist maßgeblich?
5. **Delfin/Schildkröte/Schrott** verkaufbar machen? An welchem Seller (1 Los Santos, 6 Cayo Perico)?
6. **Animation**: Angel-Anim dauerhaft loopen (Fix B12) – vermutlich gewünscht?
7. **Köder-Verbrauch** auch bei „zu langsam“? Rucksack-Köder/-Angel zulassen?
8. **Angelshop 57** ist `invisible = 1` und `owningFrac = 32` – wie kommen Spieler an Angel/Köder?
9. **Reaktionsmechanik**: Original hat kein Minigame (nur E innerhalb 8 s). Beibehalten oder Minigame/Progressbar (auskommentierte `progress_*`-Aufrufe ST:1173-1174, PE:1006-1007) aktivieren?
10. **Abbruchbedingungen** (B14): Bei Tod/Fesseln/Fahrzeug/Distanz > x m automatisch beenden – Grenzwert?
11. **Spots**: 340 Zeilen inkl. Duplikate 1:1 übernehmen? Admin-Command auch live (nicht nur Testserver)?
