# ECO-05 – Business / Unternehmen – Portierungs-Spezifikation

Quelle (read-only): `IslandV-Backend/src` (Server, C#/RageMP), `IslandV-Client/module` (Client-JS), `IslandV-Frontend/src/components` (Vue-CEF).
Stand des Ports geprüft in `IslandV-FiveM/src` (Spalte **Port**: „vorhanden“ / „teilweise“ / „fehlt“).

Abkürzungen (Server, relativ zu `IslandV-Backend/src`):

| Kürzel | Datei |
|---|---|
| **BH** | `Handler/Business/BusinessHandler.cs` |
| **BMH** | `Handler/Business/BusinessMemberHandler.cs` |
| **BOH** | `Handler/Business/BusinessOrderHandler.cs` |
| **LB** | `Load/LoadBusiness.cs` |
| **CE** | `RemoteEvent/Company/CompanyEvent.cs` (Businesskonto) |
| **CCE** | `RemoteEvent/Company/CreateCompanyEvent.cs` (Gründung) |
| **BCE** | `RemoteEvent/BusinessControl/BusinessControlEvent.cs` (Immobilien-Kauf, Spritpreise) |
| **BC** | `Objects/BusinessControl.cs` (Daten für Fenster `BusinessControl`) |
| **LCE** | `RemoteEvent/Laptop/Apps/LaptopCompanyEvent.cs` (Laptop-App COMPANY) |
| **YN / YNE** | `Objects/YesNo.cs` / `RemoteEvent/YesNo/YesNoEvent.cs` |
| **PE** | `RemoteEvent/Keypress/PressEEvent.cs` |
| **SE** | `RemoteEvent/Shop/ShopEvent.cs` (Warenbestellung/Preise/Kisten) |
| **NW** | `RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs` (Warenabholung) |
| **NUI** | `Objects/NativeUI.cs` |
| **VSE** | `RemoteEvent/VehicleShops/VehicleShopEvent.cs` |
| **HE** | `RemoteEvent/House/HouseEvent.cs` |
| **CH** | `Handler/Characters/CharacterHandler.cs` |

`Notification.send(player, color, header, text, time = 15)` → Dauer in Sekunden, Default **15 s** (`Objects/Announce.cs:11-15`, sendet `notification_send` mit `time*1000`). Alle Texte unten haben 15 s, sofern nicht anders angegeben.
`MySQLHandler.Execute` verschluckt jede Exception (`Objects/MySQLHandler.cs:40-54`) – fehlgeschlagene SQL-Befehle laufen also still weiter (wichtig für Bug 3).

---

## 0. Überblick / Datenmodell

| Element | Fundstelle | Inhalt |
|---|---|---|
| Laufzeit-Cache | `Bridge/Var.cs:226-227` | `Var.business : Dictionary<int, BusinessHandler>` |
| Laden beim Start | LB:12-42 | `SELECT * FROM business` → `new BusinessHandler(id,name,money,ownHouse)` (LB:23, 36) |
| BusinessHandler | BH:14-23 | `id, name, money, open (immer false, nie benutzt), ownHouse, deleted, vehicleKeys:List<int>, member:Dict<charID,BMH>, orderedItems:Dict<itemID,BOH>` |
| Konstruktor | BH:25-36 | lädt `business_member` (BH:38-65), `character_vehicles` (BH:213-239), `business_store_order` (BH:67-92) |
| Mitglied | BMH:9-12 | `charID, owner, coOwner, bankPermission` |
| Ränge (abgeleitet) | LCE:420-435 | owner → „Besitzer“, coOwner → „Manager“, bankPermission → „Finanzmanager“, sonst „Mitarbeiter“ |
| Charakter | CH:154-155, 661-662 | `inBusiness` (bool), `businessID` (int); an Client via `player_loadData` 4. Arg (CH:747) |

Rechte-Matrix (aus dem Code abgeleitet):

| Aktion | Besitzer | Manager (coOwner) | Finanzmanager (bankPermission) | Mitarbeiter | Fundstelle |
|---|---|---|---|---|---|
| Businesskonto einzahlen | ja | ja | ja | ja | CE:54-83 (keine Rechteprüfung) |
| Businesskonto abheben | ja | ja | ja | nein | CE:29 |
| BusinessControl öffnen / Immobilie kaufen / Spritpreise | ja | ja | nein | nein | PE:2049, BCE:40/70/128/187/246/305, BH:124-142 (Barber) |
| Mitglied einladen / kündigen | ja | ja | nein | nein | LCE:101, 135 |
| Rang ändern | ja | nein | nein | nein | LCE:216, 315 |
| Fahrzeug fürs Business kaufen | ja | ja | nein | nein | VSE:294, PE:1495 |
| Waren bestellen / Preise setzen | ja | ja | nein | nein | SE:205, 251 |
| Waren abholen / Kiste einräumen | ja | ja | ja | ja | NW:22, SE:302 |
| Business-Fahrzeuge fahren/aufschließen | ja | ja | ja | ja | PressLEvent.cs:367-377, PressOEvent.cs:65-73, Objects/Vehicles.cs:244-256 |
| Firmensitz (Haus) kaufen | jedes Mitglied (sogar ohne Mitgliedseintrag, nur `businessID`) | | | | HE:222-243 |
| Firmensitz ausbauen (Keller/Garage) | ja | ja | nein | nein | HE:497, 663 |
| Business schließen | nur über YesNo-Dialog des Besitzers (aber Server prüft nicht, Bug 2) | | | | YN:84-87, YNE:103-139 |
| Notiz `/note` an Business-Fahrzeug | ja | nein | nein | nein | `RemoteEvent/Chat/ChatEvent.cs:4393-4405` |

**Payday / Steuern:** Es gibt **keine** Payday-, Steuer- oder Zins-Effekte auf Businesskonten. Geprüft: alle Zugriffe auf `Var.business` (29 Dateien) – kein Timer/SaveThread darunter. Die Overload `BH.transaction(double amount)` mit Text „Einnahmen“ und `characterID = -99` (BH:282-292) wird nirgends aufgerufen.

---

## 1. Remote-Events

### 1.1 Client → Server (Business-Kern)

| # | Event | Args (C#-Typ) | Sender (Client/UI) | Server-Validierung (in Reihenfolge) | Wirkung | Port |
|---|---|---|---|---|---|---|
| E1 | `CreateCompanyEvent_create` | `name:String` | `CreateCompany.vue:64-74` → `module/window/business/index.js:1-3` | CCE:20 Länge 3–32 · CCE:23 Charakter · CCE:25 `!inBusiness` · CCE:31 `moneyHand-100000 ≥ 0` · CCE:33-40 Name exakt (case-sensitiv) noch nicht vorhanden. **Keine Distanzprüfung** | §2.1 | **fehlt** |
| E2 | `businessbank_withdraw` | `amount:double` | `Fractionbank.vue:155-166` (`fractiondata.business==true`) → `module/window/fractionbank/index.js:11-13` | CE:20 Char · CE:22 `inBusiness` · CE:24 `businessID ≥ 1` · CE:27 Business existiert · CE:29 owner‖coOwner‖bankPermission (Dictionary-Indexer, KeyNotFound möglich) · CE:31 `money-amount ≥ 0`. **Kein Vorzeichen-/Distanzcheck** | §2.2 | **fehlt** |
| E3 | `businessbank_deposit` | `amount:double` | `Fractionbank.vue:167-178` → `fractionbank/index.js:15-17` | CE:58 Char · CE:60 `inBusiness` · CE:62 `businessID ≥ 1` · CE:65 Business existiert · CE:67 `moneyHand-amount ≥ 0`. **Keine Rechte-, Vorzeichen-, Distanzprüfung** | §2.3 | **fehlt** |
| E4 | `businessControl_update` | `id:int, benzin, diesel, electro, kerosin:double` | `BusinessControl.vue:611-617` → `module/window/businessControl/index.js:1-3` | BCE:24-27 jeder Preis 1–20 (sonst stilles return) · BCE:30 Char · BCE:32 inBusiness · BCE:35 Business · BCE:38 Mitgliedseintrag · BCE:40 owner‖coOwner · BCE:43 Tankstelle existiert. **Kein Besitzcheck der Tankstelle** (Bug 5) | `FuelStationHandler.updatePrice` (FuelStationHandler.cs:94-104, rundet auf 2 Stellen, `UPDATE fuelstation SET benzin,diesel,electro,kerosin`); Notif. BCE:46 | **fehlt** |
| E5 | `businessControl_buyFuelstation` | `id:int` | `BusinessControl.vue:587-590` → `businessControl/index.js:5-7` | wie E4 bis Mitglied/owner‖coOwner (BCE:60-70) · BCE:73 existiert · BCE:75-83 Anzahl eigener < **2** · BCE:85 frei (`owningBusinessID ≤ 0`, sonst stilles return) · BCE:89 Businessgeld ≥ Preis. **`sellable` nicht geprüft** | §2.4 | **fehlt** |
| E6 | `businessControl_buyOil` | `id:int` | `BusinessControl.vue:595-598` | BCE:118-128 · BCE:131 · BCE:133-142 Anzahl < **4** · BCE:144 frei · BCE:148 Geld | §2.4 | **fehlt** |
| E7 | `businessControl_buyStore` | `id:int` | `BusinessControl.vue:599-602` | BCE:177-187 · BCE:190 · BCE:192-201 Anzahl < **2** · BCE:203 frei · BCE:207 Geld. **`sellable`/`isGunstore` nicht geprüft** (Bug 6) | §2.4 | **fehlt** |
| E8 | `businessControl_buyTattoo` | `id:int` | `BusinessControl.vue:603-606` | BCE:236-246 · BCE:249 · BCE:251-260 Anzahl == **0** · BCE:262 frei · BCE:266 Geld | §2.4 | **fehlt** |
| E9 | `businessControl_buyTuning` | `id:int` | `BusinessControl.vue:607-610` | BCE:295-305 · BCE:308 · BCE:310-319 Anzahl == **0** · BCE:321 frei · BCE:325 Geld | §2.4 | **fehlt** |
| E10 | `businessControl_buyBarber` | `id:int` | `BusinessControl.vue:591-594` | BCE:354-359 · BCE:361 `hasManagePerm` (BH:124-142) · BCE:363 · BCE:365-374 Anzahl == **0** · BCE:376 frei · BCE:380 Geld | §2.4 | **fehlt** |
| E11 | `laptop_company_homeActive` | – | `COMPANY.vue:170-173` (Tab) und `:227-231` (mounted) → `module/window/laptop/apps/business.js:3-5` | LCE:21 Char; Daten nur wenn `inBusiness` (LCE:26) | sendet `laptop_company_setOverview` (§4.4) | **vorhanden** (`server/laptop/company.ts:77-89, 209`) |
| E12 | `laptop_company_manageActive` | – | `COMPANY.vue:170-173` → `business.js:11-13` | LCE:409 Char · LCE:412 Business (kein `inBusiness`-Check) · Indexer `business.member[...]` (LCE:421, 443) | sendet `laptop_company_setManageActive` | **vorhanden** (`company.ts:184-198, 210-213`) |
| E13 | `laptop_company_addMember` | `playerName:String` | `COMPANY.vue:211-214` → `business.js:23-25` | LCE:94 Char · LCE:96 inBusiness · LCE:99 Business · LCE:101 coOwner‖owner · LCE:103-106 exakter Vollname (case-insensitiv) unter **Online**-Spielern · LCE:108 Ziel `!inBusiness` | Ziel bekommt `hud_show "YesNo"` mit `YN.getData("businessInvite", businessID)` (LCE:110, YN:33-36); Notif. LCE:111 / LCE:115. Name nicht gefunden → keine Meldung | **vorhanden** (`company.ts:97-106`, Einladung serverseitig gemerkt `invites.ts:49-53`) |
| E14 | `laptop_company_kick` | `accountID:int` | `COMPANY.vue:186-188` → `business.js:19-21` | LCE:129-133 · LCE:135 coOwner‖owner sonst Notif. · online (LCE:142): gleiche businessID (LCE:144), Ziel nicht owner/coOwner (LCE:150) · offline (LCE:166): `characters WHERE account_id` (LCE:166-171), businessID gleich (LCE:177), `business_member`-Zeile (LCE:184-189), nicht owner/coOwner (LCE:194) | `removeMember` (BH:161-175) + `UPDATE characters SET inBusiness=0,businessID=0` (LCE:159/202); Notifs §3.5 | **vorhanden** (`company.ts:130-149, 215`) |
| E15 | `laptop_company_uprank` | `accountID:int` | `COMPANY.vue:189-199` → `business.js:27-29` | LCE:309-313 · LCE:315 nur **owner** · Ziel wie E14 (LCE:322-378) · Ziel owner → stilles return (LCE:330/384) | Mitarbeiter→Finanzmanager, Finanzmanager→Manager, **Manager→Mitarbeiter (Bug 11)** (LCE:332-348, 386-400); `updateMember` (BH:258-264) | **vorhanden** mit Fix (`company.ts:174-180`) |
| E16 | `laptop_company_downrank` | `accountID:int` | `COMPANY.vue:200-210` → `business.js:31-33` | analog E15 (LCE:210-304) | Manager→Finanzmanager, Finanzmanager→Mitarbeiter, Mitarbeiter bleibt (LCE:233-249, 287-301) | **vorhanden** (`company.ts:172, 179`) |
| E17 | `yesNo_companyInvite` | `id:int, state:int` | YesNo-HUD → `module/hud/yesno/index.js:3-5` (`callRemote(trigger,id,state)`) | **keine** (nur `state==1`, YNE:528) | §2.6 | **vorhanden** mit Fix (`invites.ts:81-92, 105-110`) |
| E18 | `yesNo_deleteBusiness` | `id:int, state:int` | YesNo-HUD | **keine** Rechteprüfung (YNE:106 nur `state==1`) | §2.7 | **fehlt** |
| E19 | `yesNo_exitBusiness` | `id:int, state:int` | YesNo-HUD | **keine** (YNE:215) | §2.8 | **fehlt** |
| E20 | `store_orderWarety` | `data:String` (JSON `[{id,amount,…}]`) | `OverviewGoods.vue:309` → `module/window/shop/index.js:5-7` | SE:198 Char · SE:200 `businessID>0` · SE:203 Business · SE:205 `hasManagePerm`. **Keine Vorzeichen-/Itemprüfung, kein Shop-Bezug, keine Distanz** (Bug 1) | §2.9 | **fehlt** |
| E21 | `store_setWaretyPrice` | `data:String` (JSON `[{id,name,price,image}]`), `shopID:int` | `OverviewGoods.vue:313` → `shop/index.js:9-11` | SE:242 `businessID>0` · SE:244 Shop · SE:246 Shop gehört eigenem Business · SE:251 `hasManagePerm` · pro Item SE:255-285 Item existiert, im Shop, Preis geändert, **Mindestpreis = Katalogpreis/2** | `shop.setItemPrice` (pro Item); Notif. SE:270/282, Abschluss SE:289 | **fehlt** |
| E22 | `store_addWaretyPackage` | `itemID:int, shopID:int` | `OverviewGoods.vue:317` → `shop/index.js:13-15` | SE:302 `businessID>0` · SE:305 Business · SE:307-324 Mapping itemID→Kisten-Item · SE:327 Shop existiert · SE:330 Item existiert · SE:332/340 Kiste im Inventar/Rucksack. **Kein Shop-Besitz-, Rechte- oder Distanzcheck** (Bug 8) | `shop.addWarety(itemID, 10)`, Kiste −1 (SE:334-344) | **fehlt** |
| E23 | `nativeUI_store_heal` … `nativeUI_store_chips` (15 Events) | – | NativeUI „Warenabholung“ (NUI:167-190), Client sendet `callRemote(cmd)` (`module/window/nativeUI/index.js:27-29`) | NW:20 Char · NW:22 `businessID>0` (sonst `window_force "NativeUI"`, NW:67-70) · NW:25 Business · NW:28 Bestellung vorhanden · NW:30 `amount>0` · Inventar/Rucksack-Platz. **Keine Distanz, keine Rechte** (Bug 9) | Kisten-Item +1, `takeItemOrder(itemID,1)` (§2.10) | **fehlt** |
| E24 | `carshop_buycarBusiness` | `shopID, vehicleID, vehType:int` | `Vehicleshop.vue:100, 161` → `module/window/vehicleshop/index.js:18-19` | VSE:218 Shop · VSE:231-243 Business (Fallback über `hasManagePerm` in allen Businesses) · VSE:252-265 Fahrzeug im Angebot · VSE:269-285 Limit · VSE:288 · VSE:294 `hasManagePerm` · VSE:303 Geld. **Keine Distanz** | §2.11 | **vorhanden** (`server/vehicles/dealer.ts:357-403, 516`) |
| E25 | `house_buyBase` | `houseID:int` | Haus-Fenster | HE:215 Haus · HE:217 nicht verkauft · HE:223 Business existiert · HE:225 `!ownHouse` · HE:230 Bargeld. **Keine Rechte-/Distanzprüfung** | §2.12 | **vorhanden** (`server/housing/houses.ts:385-398`, mit Türdistanz) |

### 1.2 Server → Client

| Event | Args | Wann | Fundstelle | Port |
|---|---|---|---|---|
| `window_show` | `"CreateCompany"` (ohne Daten) + `mouse_set true` | E an Stadthalle, nicht in Business | PE:1307-1308 | fehlt |
| `hud_show` | `"YesNo"`, JSON §4.5 | E an Stadthalle, in Business (Schließen/Verlassen) bzw. Einladung | PE:1303, LCE:110 | Einladung vorhanden (`invites.ts:50-53`), Stadthalle fehlt |
| `window_show` | `"BusinessControl"`, JSON §4.2 + `chat_disable` | E an Control-Punkt, owner‖coOwner | PE:2051-2052 | fehlt |
| `window_show` | `"Fractionbank"`, `{name, money, business:true}` + `mouse_set true` | E an Business-Bank-Punkt | PE:2073-2074 | fehlt (nur Fraktion: `server/fraction/core.ts:494`) |
| `window_show` | `"NativeUI"`, JSON §4.6 | E an Warenabholung, `businessID>0` | PE:1266-1273 | **fehlt – Port öffnet dort fälschlich die Verwahrstelle** (`server/vehicles/garage.ts:44-47, 428-441`) |
| `window_show` | `"OverviewGoods"`, JSON §4.7 + `mouse_set true` | E an Laden-Verwaltungspunkt, eigener Business-Laden | PE:1964-1996 | fehlt |
| `window_close` | `"BusinessControl"` | nach erfolgreichem Immobilienkauf | BCE:94/153/212/271/330/385 | fehlt |
| `window_force` | `"NativeUI"` | `nativeUI_store_*` ohne Business | NW:69 u. a. | fehlt |
| `laptop_company_setOverview` | JSON §4.4 | Antwort auf E11 | LCE:85-86 | vorhanden (Client `src/client/modules/laptop.ts:112`) |
| `laptop_company_setManageActive` | JSON §4.4 | Antwort auf E12 | LCE:451-452 | vorhanden (`laptop.ts:113`) |
| `notification_send` | JSON | alle Meldungen | `Objects/Announce.cs:11-15` | vorhanden (`notify`) |

### 1.3 Chat-Befehle

Es gibt **keinen** Business-spezifischen Chatbefehl (kein `/business`, `/firma`, Umbenennen o. ä.). Einziger Bezug: `/note` prüft bei Business-Fahrzeugen `business.isOwner` (ChatEvent.cs:4393-4405, Text „Nur der Business-Besitzer kann dies!“, `red`, Header „Business“). `/note` ist im Port nicht vorhanden (eigenes Thema).

### 1.4 E-Taste-Punkte (PressEEvent, Reihenfolge im Handler)

| Punkt | Koordinate | Radius | Bedingung → Wirkung | Fundstelle |
|---|---|---|---|---|
| Warenabholung (Paleto, Kommentar fälschlich „Verwahrstelle“) | `-58.05668, 6522.7485, 31.490854` | 2,5 m | `businessID>0` → NativeUI „Ware“; sonst nur `return` | PE:1265-1273 |
| Business gründen/verlassen (Stadthalle) | `-554.41705, -184.8432, 38.221024` | 2 m | `businessID≥1 ‖ inBusiness` → YesNo „Business“; sonst `CreateCompany` | PE:1298-1311 |
| Business-Control (Büro) | MIDDLE `-850.3073,-585.5558,87.002304` · HIGH `-1570.7323,-574.69604,108.52298` · LOW `-291.88455,-811.98035,44.029087` · Maze `-72.57864,-816.0072,243.38574` | 2 m | `inBusiness`, Business, Mitglied, owner‖coOwner → `BusinessControl`; Dimensionsprüfung auskommentiert (PE:2044) | PE:2033-2059 |
| Business-Bank (Büro) | MIDDLE `-849.7623,-587.1163,90.40273` · HIGH `-1555.714,-575.21875,108.52482` · LOW `-290.8164,-805.60077,44.02908` · Maze `-80.42173,-801.7749,243.38573` | 2 m | `inBusiness` → `Fractionbank` (business=true); sonst Notif. §3.2; Dimensionsprüfung auskommentiert (PE:2068) | PE:2060-2083 |
| Laden-Verwaltung | `shop.getManagePosition()` | 2 m | Laden gehört eigenem Business → `OverviewGoods` | PE:1964-1996 |

Die Büros sind die Business-Interiors des Firmensitzes: Interior 44 (< 750.000 $), 10 (750.000–1.500.000 $), 43 (> 1.500.000 $), Dimension = `ownerBusinessID` (HE:83-106). Port: `server/housing/houses.ts:282-292` (vorhanden).

---

## 2. Abläufe mit allen Prüfungen

### 2.1 Gründung (E1, CCE:15-91)

1. `name.Length` 3–32, sonst `red` „Unternehmen“ – „Der Name darf nur zwischen 3 und 32 Zeichen sein!“ (CCE:20, 84). Client prüft nur ≥ 3 und nicht leer (`CreateCompany.vue:65-66`); UI-Text „Kosten: $100.000,00“.
2. Bereits in Business → `red` „Unternehmen“ – „Du bist derzeit in einem Unternehmen!“ (CCE:25-27).
3. Bargeld < 100.000 → `red` „Unternehmen“ – „Du hast nicht genug Geld mit!“ (CCE:31, 77).
4. Name exakt (case-sensitiv, `String.Equals`) vorhanden → **`green`** „Unternehmen“ – „Du kannst das Unternehmen mit dem Namen {name} nicht gründen!“ (CCE:33-40).
5. `INSERT INTO business(name)` (CCE:42, escaped), `SELECT * FROM business WHERE name = …` (CCE:48), je Zeile:
   - `INSERT INTO business_member(businessID, memberCharacterID, owner) VALUES(id, charID, 1)` (CCE:55)
   - `UPDATE characters SET inBusiness=1, businessID=id` (CCE:56)
   - `green` „Unternehmen“ – „Du hast das Unternehmen mit dem Namen {name} gegründet!“ (CCE:58)
   - `handTransaction("Businessgründung", -100000)` (CCE:60)
   - `Var.business.Add(id, new BusinessHandler(id, name, 0.0, false))` + Besitzer in Cache (CCE:63-68).

### 2.2 Abheben (E2, CE:16-52)

Reihenfolge s. E2. Erfolg: `BH.transaction("{Vorname} {Nachname} hat Geld abgehoben", -amount, player)` (CE:33 → BH:266-280: `money += amount`, `INSERT log_business_money(characterID,total,amount,text,businessID)`, `saveMoney`), `handTransaction("Geld vom Businesskonto abgehoben! Business: {id}", amount)` (CE:34), `saveMoney` erneut (CE:35), `green` „Businesskonto“ – „Du hast Geld vom Businesskonto abgehoben!“ (CE:36).
Fehler: `red` „Businesskonto“ – „So viel Geld ist nicht auf dem Businesskonto vorhanden!“ (CE:40); `red` „Businesskonto“ – „Du darfst nicht auf das Konto zugreifen!“ (CE:45).

### 2.3 Einzahlen (E3, CE:54-83)

Erfolg: `transaction("{Vorname} {Nachname} hat Geld eingezahlt", +amount)` (CE:69), `handTransaction("Geld auf das Businesskonto eingezahlt! Business: {id}", -amount)` (CE:70), `green` „Bargeld“ – „Du hast Geld auf das Businesskonto eingezahlt!“ (CE:72).
Fehler: `red` „Bargeld“ – „So viel geld hast du nicht bei dir!“ (CE:76, Kleinschreibung „geld“ im Original).
UI (`Fractionbank.vue:141-178`): Komma → Punkt, Wert > 1.000.000 wird auf 1.000.000 gekappt, nur ≥ 0,01 wird gesendet; Fenster schließt danach. Server hat **keine** Obergrenze/Untergrenze.

### 2.4 Immobilienkauf über BusinessControl (E5–E10)

| Typ | Limit pro Business | Frei-Bedingung | Preisquelle | Buchungstext | Erfolg (Header – Text, `green`) | Limit-Fehler (`red`) | Geld-Fehler (`red`) | DB-Write |
|---|---|---|---|---|---|---|---|---|
| Tankstelle | < 2 (BCE:83) | `owningBusinessID ≤ 0` (BCE:85) | `fuelstation.price` | „Tankstelle {id} gekauft“ (BCE:91) | Tankstelle – „Du hast eine Tankstelle gekauft!“ (BCE:93) | Tankstelle – „Du kannst nicht mehr Tankstellen kaufen!“ (BCE:103) | Tankstelle – „Es ist nicht genug Geld auf dem Konto!“ (BCE:98) | `UPDATE fuelstation SET owningBusinessID` (FuelStationHandler.cs:75-79, **ohne** Frei-Prüfung) |
| Ölpumpe | < 4 (BCE:142) | `owningBusinessID ≤ 0` (BCE:144) | `oilpump.price` | „Ölpumpe {id} gekauft“ (BCE:150) | Ölpumpe – „Du hast eine Ölpumpe gekauft!“ (BCE:152) | Ölpumpe – „Du kannst nicht mehr Ölpumpen kaufen!“ (BCE:162) | Ölpumpe – „Es ist nicht genug Geld auf dem Konto!“ (BCE:157) | `UPDATE oilstation SET ownerBusinessID` (OilPumpHandler.cs:55-62, nur wenn `==0`) |
| Laden | < 2 (BCE:201) | `ownerBusinessID ≤ 0` (BCE:203) | `shop.price` | „Laden {id} gekauft“ (BCE:209) | Laden – „Du hast einen Laden gekauft!“ (BCE:211) | Laden – „Du kannst nicht mehr Läden kaufen!“ (BCE:221) | Laden – „Es ist nicht genug Geld auf dem Konto!“ (BCE:216) | `UPDATE shop SET ownerBusinessID` (ShopHandler.cs:227-233, nur wenn `==0`) |
| Tattoostudio | == 0 (BCE:260) | `ownerBusinessID ≤ 0` (BCE:262) | `tattoo.price` | „Tattoo Shop {id} gekauft“ (BCE:268) | Laden – „Du hast einen Tattoo Shop gekauft!“ (BCE:270) | Laden – „Du kannst nur ein Tattoostudio besitzen!“ (BCE:280) | Laden – „Es ist nicht genug Geld auf dem Konto!“ (BCE:275) | `UPDATE tattoo_shop SET ownerBusinessID` (TattooHandler.cs:76-82) |
| Tuning-Werkstatt | == 0 (BCE:319) | `businessOwnerID ≤ 0` (BCE:321) | `tuning.price` | **„Tattoo Shop {id} gekauft“** (BCE:327, falscher Text) | Laden – „Du hast eine Tuning Werkstatt gekauft!“ (BCE:329) | Laden – „Du kannst nur eine Werkstatt besitzen!“ (BCE:339) | Laden – „Es ist nicht genug Geld auf dem Konto!“ (BCE:334) | `UPDATE tuning_store SET businessOwnerID` (TuningStoreHandler.cs:74-80) |
| Friseur | == 0 (BCE:374) | `ownerBusinessID ≤ 0` (BCE:376) | `barber.price` | **„Tattoo Shop {id} gekauft“** (BCE:382, falscher Text) | Laden – „Du hast einen Friseur Laden gekauft!“ (BCE:384) | Laden – „Du kannst nur einen Friseur besitzen!“ (BCE:394) | Laden – „Es ist nicht genug Geld auf dem Konto!“ (BCE:389) | `UPDATE barbershop SET ownerBusinessID` (BarberHandler.cs:69-75) |

Nach Erfolg jeweils `window_close "BusinessControl"`. Bereits vergeben → stilles `return`. Kein Weiterverkauf/Zurückgeben von Immobilien existiert.

### 2.5 Spritpreise (E4)

Werte je 1–20 (BCE:24-27), sonst stilles return. Erfolg: `yellow` „Tankstelle“ – „Du hast den Preis geändert!“ (BCE:46). Client schließt das Fenster sofort (`BusinessControl.vue:616`).

### 2.6 Einladung annehmen (E17, YNE:525-549)

`state==1`: `inBusiness=true`, `businessID=id` (vom Client!) (YNE:533-534); existiert Business → `addMember` (`INSERT business_member(businessID, memberCharacterID)`, BH:197-211); `UPDATE characters SET inBusiness=1,businessID=id` (YNE:540); `green` „Information“ – „Du bist dem Unternehmen beigetreten!“ (YNE:542). Sonst `red` „Information“ – „Du hast die Anfrage ablehnt!“ (YNE:547, Tippfehler im Original).
YesNo-Text: Titel „Unternehmen“, „Du wurdest in ein Unternehmen eingeladen!“, function `yesNo_companyInvite`, id = businessID (YN:33-36).

### 2.7 Business schließen (E18, YNE:103-139)

Dialog nur für Besitzer angezeigt: Titel „Geschäft“, „Möchtest du deine Firma schließen?“ (YN:84-87). Server bei `state==1`:
1. alle Online-Charaktere mit gleicher businessID (außer Aufrufer): `businessID=0, inBusiness=false` (YNE:111-121)
2. `business.deleted=true`, `BH.delete()`: `UPDATE characters SET inBusiness=0,businessID=0 WHERE businessID=id` (BH:182), `DELETE FROM business_member WHERE businessID` (BH:183), `DELETE FROM business WHERE id` (BH:184); `business_store_order` per FK-CASCADE; `Var.business.Remove` (YNE:124-129)
3. `yellow` „Unternehmen“ – „Du hast das Unternehmen geschlossen!“ (YNE:133).
Nicht aufgeräumt: Businessgeld (verfällt), Tankstellen/Ölpumpen/Läden/Studios/Werkstätten/Friseure (`ownerBusinessID` bleibt), Firmensitz (`house.ownerBusinessID` bleibt), Business-Fahrzeuge (`character_vehicles.businessID` bleibt).

### 2.8 Business verlassen (E19, YNE:212-235)

Dialog für Nicht-Besitzer: Titel „Geschäft“, „Möchtest du die Firma verlassen?“ (YN:88-91). Server: `removeMember` (BH:161-175, `DELETE … WHERE memberCharacterID` **ohne** businessID), `inBusiness=false`, `businessID=0`, `UPDATE characters …` (YNE:223-227), `yellow` „Unternehmen“ – „Du hast das Unternehmen verlassen!“ (YNE:229).

### 2.9 Waren bestellen (E20, SE:193-233)

Preis = Σ `item_list.price × 5 × amount` (SE:207-214). Geld reicht → `transaction("Warenkisten gekauft!", -total)` (SE:217), `green` „Business“ – „Du hast Warenkisten bestellt! Hole diese ab!“ (SE:218), für `amount > 0`: `addItemOrder` (`INSERT … ON DUPLICATE KEY UPDATE amount` in `business_store_order`, BH:94-107). Sonst `red` „Business“ – „Du hast nicht genug Geld auf dem Konto!“ (SE:229).
Eine Kiste ergibt beim Einräumen **10** Stück im Laden (SE:334/342) → effektiver Einkaufspreis 50 % des Katalogpreises je Stück.

### 2.10 Waren abholen (E23, NW)

Zuordnung Event → bestellte itemID → Kisten-Item (= `chestID`) und NativeUI-Titel (NUI:174-188):

| Event | itemID | Kiste | Titel | Zeilen |
|---|---|---|---|---|
| `nativeUI_store_heal` | 1 | 240 | Warenkiste Erste-Hilfe Kasten | NW:14-72 |
| `nativeUI_store_repair` | 2 | 241 | Warenkiste Reparatur Kit | NW:74 |
| `nativeUI_store_notebook` | 3 | 242 | Warenkiste Notebook | NW:134 |
| `nativeUI_store_smartphone` | 4 | 243 | Warenkiste Smartphone | NW:194 |
| `nativeUI_store_radio` | 22 | 244 | Warenkiste Funkgerät | NW:254 |
| `nativeUI_store_bag1` | 23 | 245 | Warenkiste Kleiner Rucksack | NW:314 |
| `nativeUI_store_bag2` | 24 | 246 | Warenkiste Mittlerer Rucksack | NW:374 |
| `nativeUI_store_bag3` | 25 | 247 | Warenkiste Großer Rucksack | NW:434 |
| `nativeUI_store_bag4` | 238 | 248 | Warenkiste Militärtasche | NW:494 |
| `nativeUI_store_fuel` | 62 | 249 | Warenkiste Reservekanister | NW:554 |
| `nativeUI_store_coin` | 73 | 250 | Warenkiste Münze | NW:614 |
| `nativeUI_store_cards` | 74 | 251 | Warenkiste Kartenspiel | NW:674 |
| `nativeUI_store_cube` | 75 | 252 | Warenkiste Würfel | NW:734 |
| `nativeUI_store_water` | 80 | 253 | Warenkiste Wasser | NW:794 |
| `nativeUI_store_chips` | 86 | 254 | Warenkiste Chips | NW:854 |

Ablauf (identisch, Beispiel NW:14-72): Bestellung vorhanden und `amount > 0` → Inventarplatz (`hasInventorySpace(1, chest, 1)`) → `addItem`; sonst Rucksack (`hasInventorySpace(2,…)`) → `addBackpackItem`; jeweils `takeItemOrder(itemID, 1)` (BH:109-122, `INSERT … ON DUPLICATE KEY UPDATE`) und `green` „Business“ – „Du hast eine Kiste abgeholt!“. Kein Platz im Rucksack → **`green`** „Inventar“ – „Du hast nicht genug Platz!“ (NW:50); ohne Rucksack → `red` „Inventar“ – „Du hast nicht genug Platz!“ (NW:55). `amount ≤ 0` → `red` „Business“ – „Du hast keine Kiste bestellt!“ (NW:62). Gar kein Bestelleintrag → keine Meldung.
Einräumen (E22): Kiste → `shop.addWarety(itemID, 10)`, `green` „Laden“ – „Du hast eine Kiste aufgemacht! Gegenstand: {name}“ (SE:334-344); keine Kiste → `red` „Laden“ – „Du hast keine Kiste dafür!“ (SE:348). Preise (E21): `red` „Shop“ – „Mindestpreis nicht eingehalten! Gegenstand: {name}“ (SE:270/282); am Ende immer `green` „Business“ – „Du hast die Preise der Items angepasst!“ (SE:289).

### 2.11 Business-Fahrzeug kaufen (E24, VSE:214-340) – im Port vorhanden

Meldungen (`red` „Fahrzeughandel“): „Dieser Fahrzeughändler existiert nicht!“ (VSE:220), „Du bist in keinem Unternehmen oder hast keine Berechtigung!“ (VSE:247), „Dieses Fahrzeug ist nicht im Angebot!“ (VSE:263), „Es sind alle limitierten Fahrzeuge ausverkauft!“ (VSE:275), „Dein Unternehmen besitzt bereits diesen Wagen!“ (VSE:281, nur limitierte), „Dein Unternehmen wurde nicht gefunden!“ (VSE:290), „Du hast keine Berechtigung Fahrzeuge zu kaufen!“ (VSE:296); `red` „Fahrzeughändler“ – „Dein Unternehmen hat nicht genug Geld!“ (VSE:305). Erfolg: `transaction("Fahrzeug Kauf", -Preis)` (VSE:322), `yellow` „Autohaus“ – „Du hast das Auto für {Preis}$ für dein Unternehmen gekauft!“ (VSE:323), Händler +3 % (VSE:324-325), Garage nach vehType 0→6, 1→7, 2→35, 3→30, 4→29, Fahrzeug-IDs 167/168/169/395/403→57 (VSE:309-320), `INSERT character_vehicles(…ownerCharacterID=-2, fractionID=-1, businessID, inGarage=1…)` (VSE:328), `loadVehicleKeys` (VSE:330).

### 2.12 Firmensitz (E25, HE:211-250) – im Port vorhanden

`red` „Firma“ – „Du hast bereits einen Firmensitz!“ (HE:227); Bargeld fehlt → `red` „Haus“ – „Du hast nicht genügend Geld für das Haus!“ (HE:241); verkauft → `red` „Haus“ – „Das Haus ist schon Verkauft!“ (HE:248). Erfolg: `house.ownerBusinessID`, `handTransaction("Haus {id} für Business gekauft", -Preis)` (Bargeld des Spielers, nicht Businesskonto), `setHouse(true)` (`UPDATE business SET ownHouse`), `green` „Haus“ – „Du hast das Haus gekauft!“ (HE:232-237). Schloss: jedes Mitglied (HE:27-39); Keller-/Garagenausbau: owner‖coOwner, 250.000 $ Bargeld (HE:497-510, 663-671).

### 2.13 Einnahmen fremder Systeme ins Businesskonto (nur Referenz – Port vorhanden)

| Quelle | Betrag | Fundstelle Original | Port |
|---|---|---|---|
| Ladenverkauf | 85 % des Umsatzes („Shopeinnahmen“), Lagerbestand −Menge | SE:171-190 | `economy/shop.ts:250-256` |
| Tanken | 100 % („Tankeinnahmen“), Liter −; Elektro nur 25 % ohne Literabzug | FuelstationEvent.cs:100-112, 155-167 | `vehicles/fuel.ts:234-250` |
| Haarschnitt | 100 % („Haarschnitt“) | BarberEvent.cs:70-76 | `appearance/studios.ts:242-243` |
| Tattoo | 65 % („Tattoo stechen“) | TattooEvent.cs:76-80, 101 | `appearance/studios.ts:292-293` |
| Tuning (Mechaniker-Business) | 45 % bzw. 9,5 %+10 % bzw. 10 % von (Preis−25.000) („Tuningkosten“) | PaymentEvent.cs:91-94, 205-208, 318-321, 428-431 | `vehicles/tuning.ts:405-513` |
| Tuning eines Business-Fahrzeugs | Abzug vom Businesskonto (owner‖coOwner) | PaymentEvent.cs:64-88 | `vehicles/tuning.ts:393-407` |
| Ölpumpe | Förderung 35–83 l alle Tick, max. 4800 (nur Business-Pumpen) | OilPumpHandler.cs:32-45 | `vehicles/fuel.ts:311-314` |

---

## 3. Meldungstexte (vollständig, Business-Kern)

| # | Farbe | Header | Text | Fundstelle |
|---|---|---|---|---|
| 3.1 | red | Unternehmen | Du bist derzeit in einem Unternehmen! | CCE:27 |
| | green (!) | Unternehmen | Du kannst das Unternehmen mit dem Namen {name} nicht gründen! | CCE:37 |
| | green | Unternehmen | Du hast das Unternehmen mit dem Namen {name} gegründet! | CCE:58 |
| | red | Unternehmen | Du hast nicht genug Geld mit! | CCE:77 |
| | red | Unternehmen | Der Name darf nur zwischen 3 und 32 Zeichen sein! | CCE:84 |
| 3.2 | red | Businesskonto | Du kannst nicht auf das Konto zugreifen! | PE:2081 |
| | green | Businesskonto | Du hast Geld vom Businesskonto abgehoben! | CE:36 |
| | red | Businesskonto | So viel Geld ist nicht auf dem Businesskonto vorhanden! | CE:40 |
| | red | Businesskonto | Du darfst nicht auf das Konto zugreifen! | CE:45 |
| | green | Bargeld | Du hast Geld auf das Businesskonto eingezahlt! | CE:72 |
| | red | Bargeld | So viel geld hast du nicht bei dir! | CE:76 |
| 3.3 | yellow | Tankstelle | Du hast den Preis geändert! | BCE:46 |
| | (s. Tabelle §2.4) | | | BCE |
| 3.4 | green | Einladung | Du hast {playerName} eingeladen! | LCE:111 |
| | red | Einladung | Die Person ist bereits in einem Unternehmen! | LCE:115 |
| 3.5 | red | Berechtigung | Du bist dazu nicht berechtigt! | LCE:137, 218, 317 |
| | red | Fehler | Die Person ist nicht in deinem Unternehmen! | LCE:146, 179, 227, 269, 326, 368 |
| | red | Fehler | Du kannst Besitzer oder Manager nicht kündigen! | LCE:152, 196 |
| | red | Kündigung | Du hast {Vorname} {Nachname} gekündigt! | LCE:160, 203 |
| | red | Kündigung | Du wurdest von {Vorname} {Nachname} gekündigt! (an Gekündigten) | LCE:161 |
| | red | Fehler | Spieler nicht gefunden! | LCE:169, 259, 358 |
| | red | Fehler | Mitglied nicht gefunden! | LCE:187, 277, 376 |
| | yellow | Business | Du hast den Rang von {Name} geändert! | LCE:250, 302, 349, 401 |
| | yellow | Business | Dein Rang wurde von {Name} geändert! (an Ziel, nur online) | LCE:251, 350 |
| 3.6 | green | Information | Du bist dem Unternehmen beigetreten! | YNE:542 |
| | red | Information | Du hast die Anfrage ablehnt! | YNE:547 |
| | yellow | Unternehmen | Du hast das Unternehmen geschlossen! | YNE:133 |
| | yellow | Unternehmen | Du hast das Unternehmen verlassen! | YNE:229 |
| 3.7 | green | Business | Du hast Warenkisten bestellt! Hole diese ab! | SE:218 |
| | red | Business | Du hast nicht genug Geld auf dem Konto! | SE:229 |
| | green | Business | Du hast eine Kiste abgeholt! | NW:36 u. a. |
| | green (!) / red | Inventar | Du hast nicht genug Platz! | NW:50 / NW:55 u. a. |
| | red | Business | Du hast keine Kiste bestellt! | NW:62 u. a. |
| | red | Shop | Mindestpreis nicht eingehalten! Gegenstand: {name} | SE:270, 282 |
| | green | Business | Du hast die Preise der Items angepasst! | SE:289 |
| | green | Laden | Du hast eine Kiste aufgemacht! Gegenstand: {name} | SE:335, 343 |
| | red | Laden | Du hast keine Kiste dafür! | SE:348 |

---

## 4. UI-Fenster und Datenformate

### 4.1 `CreateCompany` (`IslandV-Frontend/src/components/window/CreateCompany.vue`)
Daten: keine. Titel „Unternehmen registrieren“, „Trage den Namen des Unternehmens ein“, „Kosten: $100.000,00“. Trigger: `CreateCompanyEvent_create(text)` (Z. 64-74), `mouse_set false` beim Schließen (Z. 60-63).

### 4.2 `BusinessControl` (`BusinessControl.vue`, Daten aus BC:19-111)
```json
{
  "freeFuelstation":  [{"id":1,"name":"…","price":2100000}],
  "boughtFuelstation":[{"id":1,"name":"…","fuelPrice":{"benzin":0,"diesel":0,"electro":0,"kerosin":0,"fuel":0}}],
  "freeOilstation":   [{"id":1,"price":1200000}],
  "boughtOilstation": [{"id":1,"price":1200000}],
  "freeShops":        [{"id":1,"name":"<description>","price":1950000}],
  "boughtShops":      [{"id":1,"name":"<description>"}],
  "freeTattoo":       [{"id":1,"name":"…","price":0}],
  "boughtTattoo":     [{"id":1,"name":"…"}],
  "freeTuning":       [{"id":1,"name":"<displayName>","price":0}],
  "boughtTuning":     [{"id":1,"name":"<displayName>"}],
  "freeBarber":       [{"id":1,"name":"…","price":0}],
  "boughtBarber":     [{"id":1,"name":"…"}]
}
```
Filter (nur Anzeige!): Tankstellen nur `sellable` (BC:39); Läden frei nur `sellable && !isGunstore` (BC:66-68); `fuel` = aktuelle Liter. Tabs: `overviewIMMO`, `cfgIMMO` (Spritpreise), `buyIMMO`, `buyFUEL`, `buyOILPUMP`, `buySTORE`, `buyTATTOO`, `buyBARBER`. Trigger: `businessControl_buyFuelstation|buyBarber|buyOil|buyStore|buyTattoo|buyTuning(id)` (Z. 587-610), `businessControl_update(id, benzin, diesel, electro, kerosin)` (Z. 611-617), `mouse_set true/false` (Z. 619, 624).

### 4.3 `Fractionbank` (`Fractionbank.vue`) – geteilt mit Fraktionsbank
Daten: `{"name":"<Businessname>","money":<double>,"business":true}` (PE:2073, Klasse `fractionBank` in `RemoteEvent/Fractions/FractionBankEvent.cs:82-83`). Anzeige „{name} - Vermögen: {money.toFixed(2)}“. Trigger bei `business==true`: `businessbank_withdraw(withdraw)` / `businessbank_deposit(deposit)` (Z. 155-178; Wert ist nach `check()` ggf. ein **String**).

### 4.4 Laptop-App `COMPANY` (`laptopApps/COMPANY.vue`)
App-Eintrag: `{appName: business.name, page:"COMPANY", icon:"company.png"}` wenn `inBusiness` (`Objects/Laptop.cs:145-153`). Port: `server/laptop/core.ts:53-54, 71-76` (vorhanden).
- `setHomeActiveData(json)`: `{"total":<Anzahl business_member>,"online":<n>,"members":[{"id":charID,"name":"…","phone":<int>,"funkChannel":"Aus"|"<Kanal>"|"N/A"}]}` (LCE:458-478; Admins im Dienst ausgeblendet LCE:30; Funk LCE:35-50).
- `setMemberManageAction(json)`: `{"isOwner":bool,"isCoOwner":bool,"members":[{"name":"…","rank":"Besitzer|Manager|Finanzmanager|Mitarbeiter","id":<laufend>,"number":<Telefon>,"accountID":<int>}]}` (LCE:479-500).
- Trigger: `laptop_company_homeActive|manageActive` (Tabwechsel, Z. 170-173; mounted → homeActive Z. 227-231), `laptop_company_addMember(name)` (Z. 211-214), `laptop_company_kick(accountID)` (Z. 186-188), `laptop_company_uprank/downrank(accountID)` (Z. 189-210, nur wenn `isOwner`, Rangtext wird lokal vorab geändert).
- Port-Client: Weiterleitungen `src/client/modules/laptop-table.ts:18-23`, Rückkanäle `laptop.ts:112-113` (vorhanden).

### 4.5 YesNo-HUD
`hud_show "YesNo"` mit `{"title","text","function","id"}` (YN:35, 86, 90). Antwort: Client `yesno_function(trigger,id,state)` → `callRemote(trigger, id, state)` (`module/hud/yesno/index.js:3-5`). Port: `src/client/modules/hud.ts:40` (vorhanden, generisch – Server muss daher jede `yesNo_*`-Antwort selbst absichern).

### 4.6 NativeUI „Warenabholung“
`{"windowTitle":"Warenabholung","options":[{"id":0,"title":"Exit","description":"Fenster schließen","function":"nativeUI_close"}, {"id":1..15,"title":"Warenkiste …","description":"Warenkiste für den Laden abholen","function":"nativeUI_store_…"}]}` (NUI:167-193, 197-215). Client: `nativeUI_command(cmd)` → `callRemote(cmd)` (`module/window/nativeUI/index.js:12-30`).

### 4.7 `OverviewGoods` (Laden-Verwaltung)
Daten (PE:1974-1992): `{"manager":bool,"storeID":int,"storeName":"<description>","orders":[{"amount":0,"id","name","price":Katalog×5,"image"}],"prices":[{"id","name","price":custom|Katalog,"image"}],"stocks":[{"id","name","image","storage"}],"fills":[{"id","name","image"}]}`. Trigger: `store_orderWarety(JSON.stringify(orders))` (Z. 309), `store_setWaretyPrice(JSON.stringify(prices), storeID)` (Z. 313), `store_addWaretyPackage(itemID, storeID)` (Z. 317).

### 4.8 Port-Client-Weiterleitung
Im Port gehen NUI-`mp.trigger`-Aufrufe nur lokal ein (`src/client/core/nui.ts:37-39` → `callLocal`); Server erreicht nur, was ein Client-Modul explizit weiterleitet (z. B. `economy.ts:8`, `vehicles.ts:308`, `laptop-table.ts`). Für ECO-05 müssen weitergeleitet werden: `CreateCompanyEvent_create`, `businessbank_withdraw`, `businessbank_deposit`, 7× `businessControl_*`, `store_orderWarety`, `store_setWaretyPrice`, `store_addWaretyPackage`. Die `nativeUI_store_*` laufen über den vorhandenen NativeUI-Pfad. **Beobachtung:** auch `fractionbank_withdraw/deposit` werden im Port-Client nirgends weitergeleitet (Server-Handler existiert in `server/fraction/core.ts:541-542`) – vermutlich ein offener Fehler außerhalb ECO-05.

---

## 5. Datenbank (aktueller Stand `islandv_fivem`, nur gelesen)

| Tabelle | Schema | Zeilen |
|---|---|---|
| `business` | `id int unsigned AI PK`, `name varchar(32) NOT NULL UNIQUE` (utf8mb4_general_ci → **case-insensitiv**), `money double(12,2) DEFAULT 0`, `ownHouse tinyint(1) DEFAULT 0` | 0 |
| `business_member` | `businessID int unsigned` (FK → business ON DELETE CASCADE), `memberCharacterID int unsigned` (FK → characters CASCADE), `owner`, `coOwner`, `bankPermission tinyint(1) DEFAULT 0`; UNIQUE(`businessID`,`memberCharacterID`) | 0 |
| `business_store_order` | `businessID int unsigned` (FK CASCADE), `itemID int unsigned` (FK → item_list), `amount int`; UNIQUE(`businessID`,`itemID`) | 0 |
| `log_business_money` | `id bigint AI`, `characterID int`, `total double(12,2)`, `amount double(12,2)`, `text text`, `businessID int`, `dateTime datetime DEFAULT now()` | 0 |
| `log_businessname` | `id`, `businessID`, `oldname`, `newname`, `reason`, `time`, `adminID` – **im Code nirgends benutzt** | 0 |
| `characters` | `inBusiness tinyint(1) DEFAULT 0`, `businessID int unsigned NULL` | 4 Zeilen, keine in einem Business |
| `character_vehicles` | `businessID int unsigned NULL`; `ownerCharacterID`/`fractionID` **unsigned** | 6 Zeilen, keine Business-Fahrzeuge |
| `fuelstation.owningBusinessID` | int unsigned NULL | 24 (20 sellable), Preis 2.100.000, 0 vergeben |
| `oilstation.ownerBusinessID` | int unsigned NULL | 40, Preis 1.200.000, 0 vergeben |
| `shop.ownerBusinessID` | int unsigned NULL | 55: 21 sellable (1.950.000), 11 Gunstores, 23 nicht verkäuflich (davon 1 mit Preis 0), 0 vergeben |
| `tattoo_shop.ownerBusinessID` | int unsigned NULL | 6, Preis 1.800.000 |
| `tuning_store.businessOwnerID` | int unsigned NULL | 6, Preis 3.200.000–6.800.000 |
| `barbershop.ownerBusinessID` | int unsigned NULL | 7, Preis 1.650.000 |
| `house.ownerBusinessID` | int unsigned NULL | 999 Häuser, 0 Firmensitze |

`sql_mode` enthält `STRICT_TRANS_TABLES` → das Original-`INSERT … ownerCharacterID=-2, fractionID=-1` (VSE:328) würde hier scheitern; der Port schreibt `0` (`server/vehicles/dealer.ts:93-113, 400`) – vorhanden und korrekt.

---

## 6. Port-Status (Zusammenfassung)

| Feature | Port |
|---|---|
| `Var.business`-Cache / `LoadBusiness` / `BusinessHandler` (Mitglieder, Bestellungen, Fahrzeugschlüssel im Speicher) | **fehlt** – Port liest `business`/`business_member` direkt aus der DB |
| Buchung aufs Businesskonto inkl. Log | **vorhanden** (`server/business/bank.ts:11-28`, atomar in DB) |
| Gründung (E1) + Stadthallen-Punkt + YesNo „Business“ | **fehlt** |
| Schließen / Verlassen (E18, E19) | **fehlt** |
| Businesskonto (E2, E3) + Bank-Punkte + Client-Weiterleitung | **fehlt** |
| BusinessControl (E4–E10) + Control-Punkte | **fehlt** |
| Laptop COMPANY (E11–E16) | **vorhanden** (`server/laptop/company.ts`), inkl. Fixes |
| Einladung annehmen (E17) | **vorhanden** (`server/laptop/invites.ts:81-110`), inkl. Fix |
| Warenbestellung / Preise / Kiste einräumen (E20–E22) + `OverviewGoods`-Punkt | **fehlt** (Verkauf zieht Lager bereits ab: `economy/shop.ts:204, 255-256`) |
| Warenabholung (E23) + Punkt Paleto | **fehlt**, Punkt im Port falsch als Verwahrstelle belegt (`server/vehicles/garage.ts:44-47`) |
| Business-Fahrzeug kaufen (E24) | **vorhanden** (`server/vehicles/dealer.ts:357-403`) |
| Business-Fahrzeugschlüssel | **vorhanden** (`dealer.ts:99-113`, `vehicles/access.ts:8-13`, `garage.ts:173, 187, 365`) |
| Firmensitz kaufen/betreten/ausbauen | **vorhanden** (`server/housing/houses.ts:189-191, 282-292, 385-398, 479`) |
| Einnahmen (Shop, Sprit, Friseur, Tattoo, Tuning, Ölpumpe) | **vorhanden** (§2.13) |
| Smartphone Profil „Business“ / Navigation „Firma“, „Business Fahrzeuge“ | **vorhanden** (`server/phone/apps.ts:239-242, 277-284, 316-323`) |
| Kennzeichen-App Besitzername | **vorhanden** (`server/laptop/kennzeichen.ts:49-55`) |
| `/note` Business-Fahrzeug | fehlt (eigenes Thema, nicht ECO-05) |

Hinweis zur Cache-Frage: Laptop-App (`company.ts:41-45`, `onBusinessMemberChanged`) und `bank.ts` (Kommentar Z. 4-7) sind bereits so gebaut, dass ECO-05 einen Cache einziehen kann, ohne Aufrufer zu ändern.

---

## 7. Bugs / Exploits im Original

| # | Schwere | Fundstelle | Problem | Port-Behandlung |
|---|---|---|---|---|
| 1 | **kritisch** | SE:207-224 | `store_orderWarety` mit negativem `amount`: `totalPrice` negativ → Geldprüfung besteht, `transaction(-total)` **erhöht** das Businesskonto beliebig; `addItemOrder` wird für `amount ≤ 0` übersprungen. Zusätzlich beliebige itemIDs (auch ohne Kiste) und unbegrenzte Mengen | neu: Menge Ganzzahl 1–N, nur die 15 Kisten-Items bzw. Items des eigenen Ladens |
| 2 | **kritisch** | YNE:103-139 | `yesNo_deleteBusiness` prüft weder Besitzer noch Dialog – jedes Mitglied (bzw. jeder) kann per `callRemote("yesNo_deleteBusiness",0,1)` das eigene Business löschen; Geld und alle Immobilien gehen verloren | Besitzer + offener Dialog serverseitig merken |
| 3 | **kritisch** | CCE:35-68, `business.name` UNIQUE ci | Duplikatprüfung ist case-sensitiv, DB ist case-insensitiv: „firma“ vs. „Firma“ → `INSERT business` scheitert still (MySQLHandler.cs:53), das folgende `SELECT … WHERE name=` findet das **fremde** Business, der Spieler wird dort als `owner=1` eingetragen (CCE:55-56), zahlt 100.000 $; `Var.business.Add` wirft danach (Schlüssel existiert) → nach Neustart ist er Besitzer des fremden Unternehmens | Duplikat case-insensitiv prüfen, ID aus `insertId` |
| 4 | **kritisch** | CE:67-70 | `businessbank_deposit` mit negativem Betrag = Abheben ohne Recht und ohne Kontodeckung (Business kann ins Minus); kein Rechtecheck, keine Distanz | Betrag > 0 erzwingen, Distanz zum Bankpunkt |
| 5 | hoch | BCE:43-46 | `businessControl_update` ändert Preise **jeder** Tankstelle (auch fremder/staatlicher) – kein `owningBusinessID == businessID`-Check | Besitz prüfen |
| 6 | hoch | BCE:85-93, 203-212 | Kauf ignoriert `sellable` (Tankstellen, Läden) und `isGunstore`: per direktem Event sind 4 nicht verkäufliche Tankstellen, 11 Gunstores und 23 nicht verkäufliche Läden kaufbar – einer davon mit Preis 0 (gratis) | `sellable`/`!isGunstore`/Preis > 0 prüfen |
| 7 | hoch | CE:31, CE:29 | `businessbank_withdraw` mit negativem Betrag (mit Bankrecht) → Bargeld negativ; `NaN`/`±Infinity` nicht abgefangen (Deposit mit `-Infinity` besteht `moneyHand - x ≥ 0`) | `Number.isFinite`, > 0, Obergrenze |
| 8 | mittel | SE:296-356 | `store_addWaretyPackage`: kein Besitz-/Distanzcheck auf `shopID`, Item muss nicht im Laden geführt werden (legt fremden Läden/beliebigen Items Bestand an) | Besitz + Item im Sortiment + Distanz |
| 9 | mittel | NW:14-72 (alle 15) | Warenabholung ohne Distanzprüfung zum Abholpunkt (überall per Event abholbar) | Distanz 2,5 m |
| 10 | mittel | alle BCE-, CE-, CCE-Events | keine Distanzprüfung zu Control-/Bank-/Stadthallen-Punkt; Dimensionsprüfung auskommentiert (PE:2044, 2068) | Distanz serverseitig |
| 11 | mittel | LCE:332-348, 386-400 | „Rang +“ auf einen Manager setzt beide Flags false → Manager wird Mitarbeiter | im Port behoben (`company.ts:173-178`) |
| 12 | mittel | YNE:525-549 | `yesNo_companyInvite` nimmt die ID vom Client: Beitritt zu jedem Business ohne Einladung, auch wenn schon Mitglied; nicht existierende ID → `inBusiness=true` ohne Business | im Port behoben (`invites.ts:17-20, 81-110`) |
| 13 | mittel | YNE:212-235, YN:84-91 | Besitzer kann per direktem `yesNo_exitBusiness` austreten → Business ohne Besitzer (niemand kann mehr Ränge vergeben/schließen) | Besitzer blockieren |
| 14 | mittel | BH:178-195, YNE:111-129 | Schließen räumt Immobilien, Firmensitz (`house.ownerBusinessID`, `business.ownHouse`) und Fahrzeuge nicht auf; Geld verfällt. Immobilien bleiben dauerhaft an einer toten ID (nie mehr frei, `BC` zeigt sie weder frei noch eigen) | Betreiberentscheidung (§8) |
| 15 | niedrig | BH:186-189 | `foreach` über `member` mit `Remove` im Loop → InvalidOperationException (gefangen, DB-Teil lief schon) | entfällt |
| 16 | niedrig | BH:161-175 | `removeMember` löscht per `memberCharacterID` ohne `businessID` | im Port behoben (`company.ts:71-75`) |
| 17 | niedrig | BH:249-256 | `setHouse(val)` setzt im Cache immer `true`; nirgends wird `ownHouse` wieder auf 0 gesetzt (z. B. nach Hausverkauf über Makler `server/housing/broker.ts:238-240`) → kein neuer Firmensitz mehr möglich | beim Entfernen des Firmensitzes `ownHouse=0` setzen |
| 18 | niedrig | CE:29, LCE:101/135/150/216/315/421/443 | `business.member[charID]`-Indexer → KeyNotFoundException, wenn `characters.businessID` und `business_member` auseinanderlaufen (z. B. nach Bug 3/12) | im Port für Laptop behoben; für Bank beachten |
| 19 | niedrig | PaymentEvent.cs:71-72 | Tuning-Business-Fahrzeug: Rechteprüfung nutzt `Account.getAccountID(player)` als Schlüssel in `business.member` (Schlüssel ist characterID) → praktisch immer „keine Berechtigung“ | Port nutzt characterId (`vehicles/tuning.ts:393-396`) |
| 20 | niedrig | LCE:66-82 | `conn.OpenAsync()`/`CloseAsync()` ohne `await` vor `ExecuteReader` → sporadische Exception, „total“ fehlt | im Port per `COUNT(*)` |
| 21 | niedrig | BCE:327, 382 | Buchungstext „Tattoo Shop {id} gekauft“ auch für Tuning-Werkstatt und Friseur | korrekter Text |
| 22 | niedrig | CCE:37; NW:50 u. a. | Fehlermeldungen in `green` („… nicht gründen!“, „Du hast nicht genug Platz!“) | `red` (Betreiber bestätigen) |
| 23 | niedrig | BH:275 | `title` unescaped ins SQL (`'…'`), enthält Vor-/Nachnamen → bei Apostroph im Namen bricht das Log-INSERT | parametrisiert (bereits `bank.ts`) |
| 24 | niedrig | VSE:231-243 | Fallback sucht das erste Business, in dem der Spieler owner/coOwner ist, auch wenn `characters.businessID` anders ist (Mehrfach-Mitgliedschaft via Bug 3) | im Port übernommen (`dealer.ts:240-244`) – prüfen |
| 25 | niedrig | BH:109-122 | `takeItemOrder` legt ohne vorhandene Bestellung einen **positiven** Eintrag an (Zweig nur unerreichbar, weil Aufrufer vorher prüfen) | sauber implementieren |
| 26 | info | Port `server/vehicles/garage.ts:44-47` | Port behandelt den Warenabholpunkt (`-58.05668, 6522.7485`) als zweite Verwahrstelle; im Original öffnet dort nur Business-Mitgliedern die „Warenabholung“ und sonst nichts (PE:1265-1273) | Port korrigieren |

---

## 8. Offene Punkte für eine Betreiberentscheidung

1. **Cache oder DB-direkt?** Original hält `money`, Mitglieder, Bestellungen, Fahrzeugschlüssel im Speicher (BH). Port bucht atomar in der DB (`bank.ts`). Empfehlung: DB-direkt beibehalten (keine Lost-Updates), nur Fahrzeugschlüssel cachen (wie jetzt).
2. **Gründung:** 100.000 $ aus Bargeld (nicht Bank) beibehalten? Zulässige Zeichen im Namen (Original: alles, nur 3–32 Zeichen)? Eindeutigkeit case-insensitiv (DB erzwingt das ohnehin)?
3. **Schließen eines Business:** Was passiert mit Restgeld (Original: verfällt), gekauften Immobilien (Original: bleiben an toter ID hängen), Firmensitz, Business-Fahrzeugen, offenen Warenbestellungen? Vorschlag: Immobilien und Firmensitz an den Staat zurück (ohne Erstattung oder mit Quote), Fahrzeuge löschen/an Besitzer, Restgeld an Besitzer.
4. **Besitzerwechsel / Austritt des Besitzers:** Original kennt keinen Besitzerwechsel. Soll es einen geben?
5. **Immobilien:** Verkauf/Rückgabe an den Staat existiert nicht – gewünscht? Limits (2 Tankstellen, 4 Ölpumpen, 2 Läden, je 1 Tattoo/Tuning/Friseur) beibehalten? Gunstores/nicht verkäufliche Objekte ausschließen (empfohlen, s. Bug 6)?
6. **Umbenennen:** Tabelle `log_businessname` (Admin-Umbenennung mit Grund) existiert, Code fehlt im Original – Admin-Befehl gewünscht?
7. **Rechte:** Business-Fahrzeuge für **alle** Mitglieder (Original) oder nur ab Finanzmanager? Firmensitz-Kauf durch **jedes** Mitglied aus eigenem Bargeld (Original, Port übernommen) oder nur Besitzer/Manager vom Businesskonto?
8. **Bankgrenzen:** UI kappt bei 1.000.000 je Vorgang – serverseitig übernehmen? Distanz/Dimension zum Bankpunkt erzwingen (Original-Dimensionscheck auskommentiert)?
9. **Warenkisten:** Nur die 15 Kisten-Items bestellbar (empfohlen) oder alle Items des Ladens (Original-UI bietet alle Ladenitems an, für Items ohne Kiste ist das Geld verloren)? Abholung für alle Mitglieder (Original) beibehalten?
10. **Farben** der Fehlermeldungen, die im Original grün sind (Bug 22): korrigieren oder 1:1 lassen?
11. **Payday/Steuer:** Original hat keine Business-Steuer/Unterhalt. Soll das so bleiben?
