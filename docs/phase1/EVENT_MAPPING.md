# EVENT_MAPPING – Events und Netzwerkkommunikation

> Projekt: IslandV (RageMP → FiveM) · Phase 1 – Analyse · Stand: 11.12.2026  
> Erstellt durch statische Analyse des Quellcodes und des SQL-Dumps. Es wurden **keine Projektdateien verändert**.

## 1. Abbildung der Mechanismen RAGE MP → FiveM

| RAGE MP (Bestand) | FiveM (Ziel) | Hinweis |
|---|---|---|
| Server: `[RemoteEvent("name")]` (C#) | `RegisterNetEvent` + Handler (C#: `EventHandlers["name"] += …` mit `[FromSource] Player`, JS: `onNet`) | Quelle (`source`) ist der aufrufende Spieler; jede Eingabe serverseitig prüfen. |
| Server → Client: `player.TriggerEvent("name", …)` | `TriggerClientEvent("name", playerId, …)` | An alle: Ziel `-1`. |
| Server → alle: `NAPI.ClientEvent.TriggerClientEventForAll` | `TriggerClientEvent("name", -1, …)` |  |
| `TriggerClientEventInRange` / `…InDimension` / `…ToPlayers` | Schleife über Spieler mit Distanz-/Bucket-Filter | Kein direktes Gegenstück. |
| Client: `mp.events.add("name")` | `RegisterNetEvent` + `AddEventHandler` (Lua/C#) bzw. `onNet` (JS) | Lokale Events: `AddEventHandler`/`on` ohne Net-Registrierung. |
| Client → Server: `mp.events.callRemote("name", …)` | `TriggerServerEvent("name", …)` |  |
| Client lokal: `mp.events.call` | `TriggerEvent` |  |
| UI → Client: `mp.trigger("name", …)` im CEF | `fetch(\`https://${GetParentResourceName()}/name\`, {method:'POST', body: JSON})` + `RegisterNUICallback("name")` | Adapter im Frontend kann `mp.trigger` 1:1 nachbilden. |
| Client → UI: `browser.execute("components.X.show(…)")` | `SendNUIMessage({ action, name, data })` + `window.addEventListener('message')` im Frontend | Kein Ausführen von JavaScript-Strings mehr nötig (sicherer). |
| `mp.browsers.new('package://browser/index.html')` | `ui_page 'html/index.html'` + `files {…}` im `fxmanifest.lua` | Ein NUI-Frame pro Ressource. |
| `mp.gui.cursor.show(a,b)` | `SetNuiFocus(hasFocus, hasCursor)` |  |
| Shared Data: `SetSharedData` / `getVariable` / `addDataHandler` | State Bags: `Player(src).state`, `Entity(ent).state`, `AddStateBagChangeHandler` | Siehe Abschnitt 9. |
| `mp.keys.bind(code, down, fn)` | `RegisterKeyMapping` + `RegisterCommand('+cmd'/'-cmd')` | Spieler können Tasten in den GTA-Einstellungen ändern. |
| `mp.events.add('render', …)` | `CreateThread` mit `Wait(0)` bzw. `setTick` | Nur wo wirklich jedes Frame nötig ist. |
| RAGE-Lebenszyklus (`PlayerConnected`, `PlayerDeath`, `PlayerDisconnected`, `PlayerEnterVehicle`, …) | `playerConnecting` (mit deferrals), `playerJoining`, `playerDropped`, Tod/Fahrzeug über `gameEventTriggered`/baseevents oder eigene Client-Erkennung | Siehe Abschnitt 7. |

Die genannten Mechanismen sind in der Cfx.re-Dokumentation beschrieben (Events, NUI, State Bags, Key Mapping). Konkrete Natives werden in Phase 3 bei der Implementierung je Aufruf gegen https://docs.fivem.net/natives/ geprüft.

### 1.1 Namenskonvention (Vorschlag)

Die bestehenden Eventnamen werden **unverändert übernommen**. Das vermeidet Fehler beim gleichzeitigen Umbau von Server, Client und UI und hält dieses Mapping als 1:1-Prüfliste nutzbar. Eine Umbenennung (z.B. Präfix `islandv:`) ist erst sinnvoll, wenn alle Systeme migriert und getestet sind.

### 1.2 Dynamische Events (Sicherheitsrelevant)

Mehrere Client-Module senden Eventnamen, die der Server zuvor geschickt hat: `nativeUI` (`callRemote(cmd)`), `yesno` (`callRemote(trigger, id, state)`), `amount` (`callRemote(value, amount)`), `payment` (`callRemote(cmd, val)`) und das X-Menü (`player.menuCommand`). Ein manipulierter Client kann damit **jedes** Server-Event aufrufen. In FiveM sollte der Server sich den erwarteten Callback pro Spieler merken und nur diesen akzeptieren.

## 2. Kennzahlen

| Kategorie | Aufrufe/Registrierungen | Eindeutige Namen |
|---|---|---|
| Server-Events (`[RemoteEvent]`) | 717 | 716 |
| Server → Client | 1259 | 254 |
| Client-Handler (`mp.events.add`) | 737 (vor Template-Auflösung) | 695 |
| Client → Server (`callRemote`) | 503 (vor Template-Auflösung) | 452 |
| UI → Client (`mp.trigger`) | 685 (vor Template-Auflösung) | 482 |
| Client lokal (`mp.events.call`) | 17 | 14 |
| Client → UI (`browser.execute`) | 180 | – |

Template-Namen wie `laptop_${prefix}_giveCrime` wurden mit den im jeweiligen Modul definierten Präfixlisten aufgelöst (`lspd`, `fib`, `GOVERMENT`, `army`, `driving`, `lsmc`, `special`). Dadurch können Kombinationen entstehen, die im Spiel nie vorkommen – Abweichungen aus Templates sind deshalb als **Verdacht** markiert.

## 3. Status der Server-Events

| Aufrufer-Status | Anzahl |
|---|---|
| client callRemote | 443 |
| KEIN Aufrufer gefunden | 116 |
| dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | 114 |
| dynamisch (Name als String im Client/CEF) | 43 |

„KEIN Aufrufer gefunden“ heißt: weder ein `callRemote` mit diesem Namen noch der Name als String an anderer Stelle. Diese Events sind vermutlich tot oder werden über zusammengesetzte Namen aufgerufen – sie werden trotzdem migriert, bis du entscheidest, ob sie entfallen.

## 4. Server-Events (Client → Server) – vollständige Liste

| Event | System | Handler | Parameter | Aufgerufen von | Status |
|---|---|---|---|---|---|
| `noclip_switch` | ADM-01 | src/RemoteEvent/Noclip/NoclipEvent.cs:13 | Player | noclip/index.js | Analysiert |
| `afk_kick` | ADM-02 | src/RemoteEvent/AntiCheat/AntiCheatEvent.cs:74 | Player | player/player.js | Analysiert |
| `anticheat_send` | ADM-02 | src/RemoteEvent/AntiCheat/AntiCheatEvent.cs:16 | Player, String reason | anticheat/index.js | Analysiert |
| `character_setskin` | AUTH-02 | src/RemoteEvent/Character/CharacterEvent.cs:13 | Player | window/createChar/index.js | Analysiert |
| `character_setskin_other` | AUTH-02 | src/RemoteEvent/Character/CharacterEvent.cs:19 | Player, int accID | window/tattoo/index.js | Analysiert |
| `charselect_gender` | AUTH-02 | src/RemoteEvent/Character/CharacterSelectEvent.cs:10 | Player, bool gender | window/charselect/index.js | Analysiert |
| `login_getUsername` | AUTH-02 | src/RemoteEvent/Login/LoginEvent.cs:20 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert – **entfernt 12.12.2026 (tot)** |
| `login_select` | AUTH-02 | src/RemoteEvent/Login/LoginEvent.cs:26 | Player, int charID | window/login/index.js | Analysiert |
| `login_sendInformation` | AUTH-02 | src/RemoteEvent/Login/LoginEvent.cs:131 | Player, String password | window/login/index.js | Analysiert |
| `complete_intro` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:145 | Player | cam/index.js | Analysiert |
| `createChar_complete` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:162 | Player | window/createChar/index.js | Analysiert |
| `createChar_exit` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:21 | Player sender | window/createChar/index.js | Analysiert |
| `createChar_leftCam` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:29 | Player sender | window/createChar/index.js | Analysiert |
| `createChar_requestGender` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:35 | Player sender | window/createChar/index.js | Analysiert |
| `createChar_rightCam` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:15 | Player sender | window/createChar/index.js | Analysiert |
| `createChar_sendNewData` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:184 | Player, String appearance, String face, String parents, String marks, String makeup, String age | window/createChar/index.js | Analysiert |
| `createChar_setCloth` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:122 | Player, int id, int clothID, int texture = 0 | window/createChar/index.js | Analysiert |
| `createChar_setEye` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:58 | Player, int eye | window/createChar/index.js | Analysiert |
| `createChar_setFace` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:70 | Player, int id, float value | window/createChar/index.js | Analysiert |
| `createChar_setHaircolor` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:80 | Player, int primary, int secondary | window/createChar/index.js | Analysiert |
| `createChar_setHeadOverlay` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:93 | Player, int id, int index, float transparency, int primary, int secondary | window/createChar/index.js | Analysiert |
| `createChar_setParents` | AUTH-03 | src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs:45 | Player, int m, int f, float r, float s | window/createChar/index.js | Analysiert |
| `atm_deposit` | ECO-01 | src/RemoteEvent/Atm/AtmEvent.cs:56 | Player, double amount | window/atm/index.js | Analysiert |
| `atm_requestData` | ECO-01 | src/RemoteEvent/Atm/AtmEvent.cs:15 | Player | KEIN Aufrufer gefunden | Analysiert – **entfernt 12.12.2026 (tot)** |
| `atm_transfer` | ECO-01 | src/RemoteEvent/Atm/AtmEvent.cs:77 | Player, String bankID, double amount | window/atm/index.js | Analysiert |
| `atm_withdraw` | ECO-01 | src/RemoteEvent/Atm/AtmEvent.cs:35 | Player, double amount | window/atm/index.js | Analysiert |
| `giveMoney_sendMoney` | ECO-01 | src/RemoteEvent/GiveMoney/GiveMoneyEvent.cs:13 | Player, double money, int accountID | hud/giveMoney/index.js | Analysiert |
| `carplate_accept` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:500 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `carplate_accept_paid` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:525 | Player, string callbackDataJson, string paymentType | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `carplate_deny` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:559 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `paymentSelection_trigger` | ECO-02 | src/RemoteEvent/Payment/PaymentSelectionEvent.cs:13 | Player, string paymentType, int transactionId | window/paymentSelection/index.js | Analysiert |
| `speedcamera_accept` | ECO-02 | src/RemoteEvent/Amount/AmountEvent.cs:14 | Player, int value | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `speedcamera_deny` | ECO-02 | src/RemoteEvent/Amount/AmountEvent.cs:24 | Player, int value | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `tuning_accept` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:20 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `tuning_accept_paid` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:148 | Player, string callbackDataJson, string paymentType | window/paymentSelection/index.js | Analysiert |
| `tuning_deny` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:215 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `tuning_light_accept` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:347 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `tuning_light_accept_paid` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:380 | Player, string callbackDataJson, string paymentType | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `tuning_light_deny` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:437 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `tuning_neon_accept` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:238 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `tuning_neon_accept_paid` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:271 | Player, string callbackDataJson, string paymentType | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `tuning_neon_deny` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:327 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `vehUnplate_accept` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:457 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `vehUnplate_accept_paid` | ECO-02 | src/RemoteEvent/Payment/PaymentEvent.cs:475 | Player, string callbackDataJson, string paymentType | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `inventory_dropItem_other` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:1071 | Player, int ItemID, int invID, int accID | window/inventory/index.js | Analysiert |
| `inventory_dropItems` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:809 | Player, int ItemID, int amount, int invID, int type | window/inventory/index.js | Analysiert |
| `inventory_dropgun` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:87 | Player | window/inventory/index.js | Analysiert |
| `inventory_giveItem` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:1345 | Player, int itemID, int itemAmount, int accID | window/inventory/index.js | Analysiert |
| `inventory_moveItem` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:1489 | Player, int oldInv, int newInv, int itemID, int itemAmount, int typeID | window/inventory/index.js | Analysiert |
| `inventory_moveSlot` | ECO-03 (SLOTINV, neu 15.12.2026) | src/server/inventory/slot-events.ts | int fromInv, int fromSlot, int toInv, int toSlot, int amount, int typeId | src/client/modules/inventory.ts | Implementiert (Phase 2) |
| `inventory_dropSlot` | ECO-03 (SLOTINV, neu 15.12.2026) | src/server/inventory/slot-events.ts | int inv, int slot, int amount, int typeId | src/client/modules/inventory.ts | Implementiert (Phase 2) |
| `inventory_useSlot` | ECO-03 (SLOTINV, neu 15.12.2026) | src/server/inventory/slot-events.ts | int inv, int slot | src/client/modules/inventory.ts | Implementiert (Phase 2) |
| `inventory_open_clothMenu` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:72 | Player | window/inventory/index.js | Analysiert |
| `inventory_open_keymenu` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:64 | Player | window/inventory/index.js | Analysiert |
| `inventory_packgun` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:120 | Player | window/inventory/index.js | Analysiert |
| `inventory_removeGuns` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:681 | Player, int accID | window/inventory/index.js | Analysiert |
| `inventory_requestData` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:36 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `inventory_requestData_give` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:57 | Player, int accID | KEIN Aufrufer gefunden | Analysiert |
| `inventory_requestData_other` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:50 | Player, int accID | KEIN Aufrufer gefunden | Analysiert |
| `inventory_showLicense` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:787 | Player, int accID | window/inventory/index.js | Analysiert |
| `inventory_showPerso` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:741 | Player, int accID | window/inventory/index.js | Analysiert |
| `inventory_useItem` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:1191 | Player, int ItemID | window/inventory/index.js | Analysiert |
| `inventory_useItemOnTarget` | ECO-03 | src/RemoteEvent/Inventory/InventoryEvent.cs:1324 | Player, int itemID, int targetAccID | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_create` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:15 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_createAmmo` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:115 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_createWeapon` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:37 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_advancedrifle` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:43 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_advancedrifle_mag` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:462 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_assaultrifle` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:14 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_assaultrifle_mag` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:492 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_assaultrifle_mk2` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:246 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_assaultrifle_mk2_mag` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:342 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_compactrifle` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:283 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_compactrifle_mag` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:312 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_gusenberg` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:72 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_gusenberg_mag` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:432 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_microsmg` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:217 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_microsmg_mag` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:582 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_minismg` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:188 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_minismg_mag` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:552 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_pdw` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:101 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_pdw_mag` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:402 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_pumpshotgun` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:130 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_pumpshotgun_mag` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:372 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_revolver` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:159 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_creategun_revolver_mag` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs:522 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_get` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:187 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_getAmmo_Advancedrifle` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:567 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getAmmo_Assaultrifle` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:596 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getAmmo_Assaultrifle_mk2` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:857 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getAmmo_Combatpdw` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:654 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getAmmo_Compactrifle` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:828 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getAmmo_Gusenberg` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:625 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getAmmo_Microsmg` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:799 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getAmmo_Minismg` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:741 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getAmmo_Pumpshotgun` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:683 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getAmmo_Revolver` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:712 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getAmmo_Sniperrifle` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:770 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getGun_Advancedrifle` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:237 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getGun_Assaultrifle` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:303 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getGun_Assaultrifle_mk2` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:501 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getGun_Combatpdw` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:336 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getGun_Compactrifle` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:534 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getGun_Gusenberg` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:369 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getGun_Microsmg` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:468 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getGun_Minismg` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:435 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getGun_Pumpshotgun` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:270 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_getGun_Revolver` | ECO-04 | src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs:402 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_aal` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:14 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_advancedRifle` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:119 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_algen` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:70 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_assaultRifleMK2` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:161 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_assaultSMG` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:209 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_assualtRifle` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:107 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_blob` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:431 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_brassen` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:317 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_bullpupRifle` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:179 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_bullpupRifleMK2` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:167 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_carbineRifle` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:185 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_carbineRifleMK2` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:191 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_combatPDW` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:125 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_compact` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:173 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_dolphin` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:488 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_eisen` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellMaterialsEvent.cs:95 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_forellenbarsch` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:545 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_glas` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellMaterialsEvent.cs:101 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_gusenberg` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:131 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_hecht` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:374 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_karpfen` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:260 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_kugelfisch` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:203 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_lachs` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:146 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_lantern` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:602 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_marksmanRifle` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:215 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_microMG` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:155 | ID 196 | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_miniSMG` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:143 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_oktopus` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:716 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_plastik` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellMaterialsEvent.cs:98 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_pumpshotgun` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:113 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_pumpshotgunMK2` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:197 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_revolver` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:137 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_rochen` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:773 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_schuh` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:108 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_schwarzpulver` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellMaterialsEvent.cs:104 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_seahorse` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:887 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_seeteufel` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:830 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_shark` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:944 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_smg` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:203 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_sniper` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs:149 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_stahl` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellMaterialsEvent.cs:92 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_thunfisch` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:1001 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_tilapia` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:659 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_token` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellMaterialsEvent.cs:107 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sell_turtle` | ECO-04 | src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs:1058 | Player | KEIN Aufrufer gefunden | Analysiert |
| `shop_buy` | ECO-04 | src/RemoteEvent/Shop/ShopEvent.cs:19 | Player, String data, int shopID | window/shop/index.js | Analysiert |
| `shop_buy_complete` | ECO-04 | src/RemoteEvent/Shop/ShopEvent.cs:102 | Player, String callbackDataJson, string paymentType | window/paymentSelection/index.js | Analysiert |
| `store_addWaretyPackage` | ECO-04 | src/RemoteEvent/Shop/ShopEvent.cs:296 | Player, int itemID, int shopID | window/shop/index.js | Analysiert |
| `store_orderWarety` | ECO-04 | src/RemoteEvent/Shop/ShopEvent.cs:193 | Player, String data | window/shop/index.js | Analysiert |
| `store_setWaretyPrice` | ECO-04 | src/RemoteEvent/Shop/ShopEvent.cs:235 | Player, String data, int shopID | window/shop/index.js | Analysiert |
| `CreateCompanyEvent_create` | ECO-05 | src/RemoteEvent/Company/CreateCompanyEvent.cs:15 | Player, String name | window/business/index.js | Analysiert |
| `businessControl_buyBarber` | ECO-05 | src/RemoteEvent/BusinessControl/BusinessControlEvent.cs:350 | Player, int id | window/businessControl/index.js | Analysiert |
| `businessControl_buyFuelstation` | ECO-05 | src/RemoteEvent/BusinessControl/BusinessControlEvent.cs:56 | Player, int id | window/businessControl/index.js | Analysiert |
| `businessControl_buyOil` | ECO-05 | src/RemoteEvent/BusinessControl/BusinessControlEvent.cs:114 | Player, int id | window/businessControl/index.js | Analysiert |
| `businessControl_buyStore` | ECO-05 | src/RemoteEvent/BusinessControl/BusinessControlEvent.cs:173 | Player, int id | window/businessControl/index.js | Analysiert |
| `businessControl_buyTattoo` | ECO-05 | src/RemoteEvent/BusinessControl/BusinessControlEvent.cs:232 | Player, int id | window/businessControl/index.js | Analysiert |
| `businessControl_buyTuning` | ECO-05 | src/RemoteEvent/BusinessControl/BusinessControlEvent.cs:291 | Player, int id | window/businessControl/index.js | Analysiert |
| `businessControl_update` | ECO-05 | src/RemoteEvent/BusinessControl/BusinessControlEvent.cs:21 | Player, int id, double benzin, double diesel, double electro, double kerosin | window/businessControl/index.js | Analysiert |
| `businessbank_deposit` | ECO-05 | src/RemoteEvent/Company/CompanyEvent.cs:54 | Player, double amount | window/fractionbank/index.js | Analysiert |
| `businessbank_withdraw` | ECO-05 | src/RemoteEvent/Company/CompanyEvent.cs:16 | Player, double amount | window/fractionbank/index.js | Analysiert |
| `nativeUI_store_bag1` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:314 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_bag2` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:374 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_bag3` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:434 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_bag4` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:494 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_cards` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:674 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_chips` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:854 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_coin` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:614 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_cube` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:734 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_fuel` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:554 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_heal` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:14 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_notebook` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:134 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_radio` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:254 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_repair` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:74 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_smartphone` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:194 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_store_water` | ECO-05 | src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs:794 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `fishing_on_boat_event` | ECO-06 | src/RemoteEvent/Fishing/FishingEvent.cs:13 | Player | keybind/index.js | Analysiert |
| `job_checkPoint` | ECO-06 | src/RemoteEvent/Jobs/JobEvent.cs:14 | Player | job/job.js | Analysiert |
| `nativeUI_startJob` | ECO-06 | src/RemoteEvent/NativeUI/Jobs/NativeUIJobEvent.cs:75 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_stopJob` | ECO-06 | src/RemoteEvent/NativeUI/Jobs/NativeUIJobEvent.cs:132 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `fuelStation_pay` | ECO-07 | src/RemoteEvent/Fuelstation/FuelstationEvent.cs:56 | Player, double fuel, int vehID, int stationID, String type | window/fuelstation/index.js | Analysiert |
| `fuelstation_request` | ECO-07 | src/RemoteEvent/Fuelstation/FuelstationEvent.cs:18 | Player, String information | window/fuelstation/index.js | Analysiert – **entfernt 12.12.2026 (tot)** |
| `oilpump_fill` | ECO-07 | src/RemoteEvent/Oilpump/OilpumpEvent.cs:14 | Player, int vehID | window/oilpump/index.js | Analysiert |
| `roulette_close` | ECO-08 | src/RemoteEvent/Casino/RouletteEvent.cs:42 | Player | window/roulette/index.js | Analysiert |
| `roulette_setBet` | ECO-08 | src/RemoteEvent/Casino/RouletteEvent.cs:13 | Player, int field, int bet | window/roulette/index.js | Analysiert |
| `slots_start` | ECO-08 | src/RemoteEvent/Casino/SlotsEvent.cs:13 | Player, int bet | window/slots/index.js | Analysiert |
| `paintball_lobby_cancelJoin` | EVT-01 | src/RemoteEvent/Paintball/PaintballLobbyEvent.cs:459 | Player, string value | KEIN Aufrufer gefunden | Analysiert |
| `paintball_lobby_create` | EVT-01 | src/RemoteEvent/Paintball/PaintballLobbyEvent.cs:238 | Player, int arenaID, string password, int maxPlayers, string primaryWeaponStr, string secondaryWeaponStr, double pot, int gameTimeMinutes | window/paintballLobby/index.js | Analysiert |
| `paintball_lobby_getMenu` | EVT-01 | src/RemoteEvent/Paintball/PaintballLobbyEvent.cs:55 | Player | KEIN Aufrufer gefunden | Analysiert |
| `paintball_lobby_join` | EVT-01 | src/RemoteEvent/Paintball/PaintballLobbyEvent.cs:377 | Player, int lobbyID | window/paintballLobby/index.js | Analysiert |
| `paintball_lobby_joinWithPassword` | EVT-01 | src/RemoteEvent/Paintball/PaintballLobbyEvent.cs:425 | Player, string password | window/paintballLobby/index.js | Analysiert |
| `paintball_lobby_menuClosed` | EVT-01 | src/RemoteEvent/Paintball/PaintballLobbyEvent.cs:131 | Player | window/paintballLobby/index.js | Analysiert |
| `dealer_sell_item` | FRA-01 | src/RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs:725 | Player, string data | window/nativeUI/index.js | Analysiert |
| `fraction_buy_item` | FRA-01 | src/RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs:514 | Player, string data | window/nativeUI/index.js | Analysiert |
| `fractionbank_deposit` | FRA-01 | src/RemoteEvent/Fractions/FractionBankEvent.cs:44 | Player, double amount | window/fractionbank/index.js | Analysiert |
| `fractionbank_withdraw` | FRA-01 | src/RemoteEvent/Fractions/FractionBankEvent.cs:13 | Player, double amount | window/fractionbank/index.js | Analysiert |
| `item_seller_sell_item` | FRA-01 | src/RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs:617 | Player, string data | window/nativeUI/index.js | Analysiert |
| `nativeUI_ammo` | FRA-01 | src/RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs:188 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_changeDuty` | FRA-01 | src/RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs:315 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_changespecialDuty` | FRA-01 | src/RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs:416 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_enterGangwar` | FRA-01 | src/RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs:837 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_equipment` | FRA-01 | src/RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs:22 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_upgradeStorage` | FRA-01 | src/RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs:261 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_weapons` | FRA-01 | src/RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs:114 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_sellDrugs` | FRA-02 | src/RemoteEvent/NativeUI/Drugs/NativeUIDrugs.cs:132 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sellGold` | FRA-02 | src/RemoteEvent/NativeUI/Drugs/NativeUIDrugs.cs:138 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sellJoints` | FRA-02 | src/RemoteEvent/NativeUI/Drugs/NativeUIDrugs.cs:135 | Player | KEIN Aufrufer gefunden | Analysiert |
| `nativeUI_sellPapers` | FRA-02 | src/RemoteEvent/NativeUI/Drugs/NativeUIDrugs.cs:141 | Player | KEIN Aufrufer gefunden | Analysiert |
| `cpjail_checkpointReached` | FRA-04 | src/RemoteEvent/Cpjail/CpjailEvent.cs:13 | Player, int checkpointIndex | cpjail/index.js | Analysiert |
| `death_environmentResult` | PLY-02 | src/ServerEvent/PlayerDeath.cs:77 | Player, float x, float y, float z | player/index.js | Analysiert |
| `ammo_minigame_result` | PLY-03 | src/RemoteEvent/AmmunitionEvaluationEvent.cs:42 | Player, bool success | window/ammoMinigame/index.js | Analysiert |
| `dmg_outgoingDamage` | PLY-03 | src/RemoteEvent/Players/PlayerOutgoingDamageEvents.cs:17 | Player attacker, object weaponHashObj, object boneIndexObj, object distanceObj, object targetRemoteIdObj | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `melee_hit` | PLY-03 | src/RemoteEvent/Players/PlayerMeleeEvents.cs:12 | Player attacker, object targetRemoteIdObj, object weaponHashObj, object damageObj | KEIN Aufrufer gefunden | Analysiert |
| `playerCreateWaypointForVehicle` | PLY-03 | src/RemoteEvent/Players/PlayerCreateWaypoint.cs:10 | Player, int posX, int posY | events/playerSetWaypointEvent.js | Analysiert |
| `player_removeParachute` | PLY-03 | src/RemoteEvent/Players/PlayerRemoveWeaponEvent.cs:14 | GTANetworkAPI.Player | player/player.js | Analysiert |
| `shootBullets` | PLY-03 | src/RemoteEvent/Weapon/WeaponEvent.cs:13 | Player | player/index.js | Analysiert |
| `animation_bindkey` | PLY-04 | src/RemoteEvent/AnimationList/AnimationEvent.cs:29 | Player, int key, int animID | window/animation/index.js | Analysiert |
| `animation_playAnim` | PLY-04 | src/RemoteEvent/AnimationList/AnimationEvent.cs:14 | Player, String dict, String name, int flag | window/animation/index.js | Analysiert |
| `fpsync.update` | PLY-04 | src/RemoteEvent/AnimationList/FingerPointEvent.cs:15 | Player, float camPitch, float camHeading | keybind/index.js | Analysiert |
| `player_animclip_set` | PLY-04 | src/RemoteEvent/AnimationList/AnimationEvent.cs:39 | Player, string val | player/player.js | Analysiert |
| `pointingStop` | PLY-04 | src/RemoteEvent/AnimationList/FingerPointEvent.cs:26 | Player | keybind/index.js | Analysiert |
| `carry_forceStop` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:880 | Player | events/playerEnterVehicle.js | Analysiert |
| `menu_in_veh_ParkIn` | PLY-05 | src/RemoteEvent/Menu/MenuInVehicleEvent.cs:382 | Player | dynamisch (Name als String im Client/CEF) | Analysiert |
| `menu_in_veh_eject` | PLY-05 | src/RemoteEvent/Menu/MenuInVehicleEvent.cs:134 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_in_veh_engineCar` | PLY-05 | src/RemoteEvent/Menu/MenuInVehicleEvent.cs:171 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_in_veh_motor` | PLY-05 | src/RemoteEvent/Menu/MenuInVehicleEvent.cs:147 | Player | dynamisch (Name als String im Client/CEF) | Analysiert |
| `menu_in_veh_openCar` | PLY-05 | src/RemoteEvent/Menu/MenuInVehicleEvent.cs:22 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_in_veh_openTrunk` | PLY-05 | src/RemoteEvent/Menu/MenuInVehicleEvent.cs:279 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_in_veh_openWindow` | PLY-05 | src/RemoteEvent/Menu/MenuInVehicleEvent.cs:265 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_ped_carry` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:730 | Player, object interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_cuff` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:33 | Player, int interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_giveItem` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:265 | Player, int interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_giveKey` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:206 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_giveMoney` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:230 | Player, int interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_putInHospital` | PLY-05 | src/RemoteEvent/Menu/MenuInVehicleEvent.cs:539 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_putInRTW` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:474 | Player, int interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_put_bag_on_head` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:279 | Player, int interactionAccID | dynamisch (Name als String im Client/CEF) | Analysiert |
| `menu_ped_put_in_cell` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:624 | Player, int interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_put_in_vehicle` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:569 | Player, int interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_revive` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:398 | Player, int interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_searchPerson` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:244 | Player, int interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_showLicense` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:213 | Player, int interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_showPersonalID` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:177 | Player, int interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_stabilisate` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:331 | Player, int interactionAccID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_ped_stop_carry` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:886 | Player, int interactionAccID | KEIN Aufrufer gefunden | Analysiert |
| `menu_ped_stop_carry_key` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:835 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_ped_tattoo` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:311 | Player, int interactionAccID | dynamisch (Name als String im Client/CEF) | Analysiert |
| `menu_requestMenu_in_veh` | PLY-05 | src/RemoteEvent/Menu/MenuEvent.cs:47 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_requestMenu_ped` | PLY-05 | src/RemoteEvent/Menu/MenuEvent.cs:76 | Player, int accID | KEIN Aufrufer gefunden | Analysiert |
| `menu_requestMenu_veh` | PLY-05 | src/RemoteEvent/Menu/MenuEvent.cs:17 | Player, int vehID | KEIN Aufrufer gefunden | Analysiert |
| `menu_veh_ParkIn` | PLY-05 | src/RemoteEvent/Menu/MenuVehicleEvent.cs:50 | Player, int vehID | dynamisch (Name als String im Client/CEF) | Analysiert |
| `menu_veh_deleteInventory` | PLY-05 | src/RemoteEvent/Menu/MenuInVehicleEvent.cs:330 | Player | dynamisch (Name als String im Client/CEF) | Analysiert |
| `menu_veh_fillFuel` | PLY-05 | src/RemoteEvent/Menu/MenuVehicleEvent.cs:424 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_veh_information` | PLY-05 | src/RemoteEvent/Menu/MenuVehicleEvent.cs:22 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_veh_openCar` | PLY-05 | src/RemoteEvent/Menu/MenuVehicleEvent.cs:180 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_veh_openTrunk` | PLY-05 | src/RemoteEvent/Menu/MenuVehicleEvent.cs:327 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `menu_veh_tow` | PLY-05 | src/RemoteEvent/Menu/MenuVehicleEvent.cs:366 | Player, int vehID | dynamisch (Name als String im Client/CEF) | Analysiert |
| `menu_veh_unplate` | PLY-05 | src/RemoteEvent/Menu/MenuVehicleEvent.cs:264 | Player, int vehID | dynamisch (Name als String im Client/CEF) | Analysiert |
| `player_updateRagdollStatus` | PLY-05 | src/RemoteEvent/Menu/MenuPlayerEvent.cs:22 | Player, bool isRagdoll | player/index.js | Analysiert |
| `helicamRequestCharacterData` | PLY-06 | src/RemoteEvent/Keypress/HelicamCharacterDataEvent.cs:12 | Player, int targetPlayerId | client/helicam/index.js | Analysiert |
| `helicamSpotlightSync` | PLY-06 | src/RemoteEvent/Keypress/HelicamSpotlightSyncEvent.cs:11 | Player, float posX, float posY, float posZ, float dirX, float dirY, float dirZ | client/helicam/index.js | Analysiert |
| `menu_Anim_Play1` | PLY-06 | src/RemoteEvent/Keypress/PressNumpad.cs:29 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_Anim_Play2` | PLY-06 | src/RemoteEvent/Keypress/PressNumpad.cs:46 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_Anim_Play3` | PLY-06 | src/RemoteEvent/Keypress/PressNumpad.cs:64 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_Anim_Play4` | PLY-06 | src/RemoteEvent/Keypress/PressNumpad.cs:82 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_Anim_Play5` | PLY-06 | src/RemoteEvent/Keypress/PressNumpad.cs:102 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_Anim_Play6` | PLY-06 | src/RemoteEvent/Keypress/PressNumpad.cs:124 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_Anim_Play7` | PLY-06 | src/RemoteEvent/Keypress/PressNumpad.cs:144 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_Anim_Play8` | PLY-06 | src/RemoteEvent/Keypress/PressNumpad.cs:162 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_Anim_Play9` | PLY-06 | src/RemoteEvent/Keypress/PressNumpad.cs:179 | Player | KEIN Aufrufer gefunden | Analysiert |
| `menu_Anim_StopAnim` | PLY-06 | src/RemoteEvent/Keypress/PressNumpad.cs:14 | Player | dynamisch (Name als String im Client/CEF) | Analysiert |
| `player_chatOpen` | PLY-06 | src/RemoteEvent/Keypress/PressEEvent.cs:53 | Player, bool open | player/player.js | Analysiert |
| `press_comma` | PLY-06 | src/RemoteEvent/Keypress/PressSpecialEvent.cs:13 | Player | keybind/index.js | Ersetzt durch press_hotbar (SLOTINV Phase 4, 15.12.2026) |
| `press_dot` | PLY-06 | src/RemoteEvent/Keypress/PressSpecialEvent.cs:72 | Player | keybind/index.js | Ersetzt durch press_hotbar (SLOTINV Phase 4, 15.12.2026) |
| `press_hotbar` | PLY-06/ECO-03 (SLOTINV, neu 15.12.2026) | src/server/keypress/special.ts | int index (0–2) | src/client/modules/keybinds.ts | Implementiert (Phase 4) |
| `press_e` | PLY-06 | src/RemoteEvent/Keypress/PressEEvent.cs:60 | Player | keybind/index.js | Analysiert |
| `press_eWeste` | PLY-06 | src/RemoteEvent/Keypress/PressSpecialEvent.cs:138 | Player | keybind/index.js | Analysiert |
| `press_f10` | PLY-06 | src/RemoteEvent/Keypress/PressF10Event.cs:21 | Player | keybind/index.js | Analysiert |
| `press_f12` | PLY-06 | src/RemoteEvent/Keypress/PressF12Event.cs:132 | Player | keybind/index.js | Analysiert |
| `press_f2` | PLY-06 | src/RemoteEvent/Keypress/PressF2Event.cs:13 | Player | keybind/index.js | Analysiert |
| `press_f2_stop` | PLY-06 | src/RemoteEvent/Keypress/PressF2Event.cs:45 | Player | keybind/index.js | Analysiert |
| `press_f3` | PLY-06 | src/RemoteEvent/Keypress/PressF3Event.cs:13 | Player | keybind/index.js | Analysiert |
| `press_f3_stop` | PLY-06 | src/RemoteEvent/Keypress/PressF3Event.cs:48 | Player | keybind/index.js | Analysiert |
| `press_f4` | PLY-06 | src/RemoteEvent/Keypress/PressF4Event.cs:13 | Player | keybind/index.js | Analysiert |
| `press_f4_stop` | PLY-06 | src/RemoteEvent/Keypress/PressF4Event.cs:34 | Player | keybind/index.js | Analysiert |
| `press_f5` | PLY-06 | src/RemoteEvent/Keypress/PressF5Event.cs:13 | Player | keybind/index.js | Analysiert |
| `press_f7` | PLY-06 | src/RemoteEvent/Keypress/PressF7Event.cs:13 | Player | keybind/index.js | Analysiert |
| `press_h` | PLY-06 | src/RemoteEvent/Keypress/PressHEvent.cs:13 | Player | keybind/index.js | Analysiert |
| `press_i` | PLY-06 | src/RemoteEvent/Keypress/PressIEvent.cs:13 | Player | keybind/index.js | Analysiert |
| `press_j` | PLY-06 | src/RemoteEvent/Keypress/PressJEvent.cs:13 | Player | keybind/index.js | Analysiert |
| `press_k` | PLY-06 | src/RemoteEvent/Keypress/PressKEvent.cs:18 | Player | keybind/index.js | Analysiert |
| `press_l` | PLY-06 | src/RemoteEvent/Keypress/PressLEvent.cs:21 | Player | keybind/index.js | Analysiert |
| `press_m` | PLY-06 | src/RemoteEvent/Keypress/PressMEvent.cs:10 | Player | keybind/index.js | Analysiert |
| `press_o` | PLY-06 | src/RemoteEvent/Keypress/PressOEvent.cs:15 | Player | keybind/index.js | Analysiert |
| `press_y` | PLY-06 | src/RemoteEvent/Keypress/PressYEvent.cs:13 | Player | keybind/index.js | Analysiert |
| `refreshPlayerPosition` | PLY-06 | src/RemoteEvent/Keypress/PressPEvent.cs:21 | Player | keybind/index.js | Analysiert |
| `requestHelicam` | PLY-06 | src/RemoteEvent/Keypress/RequestHelicamEvent.cs:11 | Player | keybind/index.js | Analysiert |
| `chat_send` | PLY-07 | src/RemoteEvent/Chat/ChatEvent.cs:41 | Player, String message | window/chat/index.js | Analysiert |
| `client_log` | PLY-07 | src/RemoteEvent/Chat/ChatEvent.cs:4600 | Player, string message | player/index.js, window/laptop/apps/rundmeldung.js | Analysiert |
| `client_zoneBlipRemove` | PLY-07 | src/RemoteEvent/Chat/ChatEvent.cs:4625 | Player, int zoneId | KEIN Aufrufer gefunden | Analysiert |
| `client_zoneBlipRemoveResult` | PLY-07 | src/RemoteEvent/Chat/ChatEvent.cs:4637 | Player, int zoneId, bool success, string message | KEIN Aufrufer gefunden | Analysiert |
| `civilduty_enter` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:255 | Player, string firstname, string lastname | hud/civilduty/index.js | Analysiert |
| `personalID_getInformation` | PLY-08 | src/RemoteEvent/PersonalID/PersonalIDEvent.cs:14 | Player, int characterID | KEIN Aufrufer gefunden | Analysiert |
| `yesNo_acceptHealthInsurance` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:474 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_adminJail` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:592 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_buyWeaponPass` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:173 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_cancleHealthInsurance` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:379 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_civildutyLeave` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:237 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_companyInvite` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:525 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_deleteBusiness` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:103 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_enterClinical` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:286 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_enterPaintball` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:551 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_exitBusiness` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:212 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_fractionInvite` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:493 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_payPolieTicket` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:20 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_payPolieTicket_paid` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:55 | Player, string paymentType | window/paymentSelection/index.js | Analysiert |
| `yesNo_removeTattoo` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:141 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_weddingRequestFirst` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:398 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `yesNo_weddingRequestSecond` | PLY-08 | src/RemoteEvent/YesNo/YesNoEvent.cs:423 | Player, int id, int state | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `funk_activateFunk` | PLY-09 | src/RemoteEvent/Funk/FunkEvent.cs:133 | Player | keybind/index.js | Analysiert |
| `funk_changePushToTalk` | PLY-09 | src/RemoteEvent/Funk/FunkEvent.cs:202 | Player | window/funk/index.js | Analysiert |
| `funk_deactivateFunk` | PLY-09 | src/RemoteEvent/Funk/FunkEvent.cs:179 | Player | keybind/index.js | Analysiert |
| `funk_playAnim` | PLY-09 | src/RemoteEvent/Funk/FunkEvent.cs:113 | Player | window/funk/index.js | Analysiert |
| `funk_requestData` | PLY-09 | src/RemoteEvent/Funk/FunkEvent.cs:107 | Player | window/funk/index.js | Analysiert |
| `funk_setFunkKanal` | PLY-09 | src/RemoteEvent/Funk/FunkEvent.cs:14 | Player, int funkCanal, bool pushToTalk | window/funk/index.js | Analysiert |
| `funk_setFunkOffline` | PLY-09 | src/RemoteEvent/Funk/FunkEvent.cs:95 | Player | window/funk/index.js | Analysiert |
| `server:yaca:addPlayer` | PLY-09 | src/Bridge/YacaVoiceServer.cs:299 | Player sender, string TeamspeakClientId | KEIN Aufrufer gefunden | Analysiert |
| `server:yaca:changeActiveRadioChannel` | PLY-09 | src/Bridge/YacaVoiceServer.cs:630 | Player sender, int Channel | KEIN Aufrufer gefunden | Analysiert |
| `server:yaca:changeRadioFrequency` | PLY-09 | src/Bridge/YacaVoiceServer.cs:447 | Player sender, int Channel, string Frequenz | KEIN Aufrufer gefunden | Analysiert |
| `server:yaca:changeVoiceRange` | PLY-09 | src/Bridge/YacaVoiceServer.cs:240 | Player sender, int range | hud/stats/index.js | Analysiert |
| `server:yaca:enableRadio` | PLY-09 | src/Bridge/YacaVoiceServer.cs:437 | Player sender, bool state | KEIN Aufrufer gefunden | Analysiert |
| `server:yaca:lipsync` | PLY-09 | src/Bridge/YacaVoiceServer.cs:293 | Player sender, bool state | KEIN Aufrufer gefunden | Analysiert |
| `server:yaca:muteRadioChannel` | PLY-09 | src/Bridge/YacaVoiceServer.cs:536 | Player sender, int channel | KEIN Aufrufer gefunden | Analysiert |
| `server:yaca:mutetToggle` | PLY-09 | src/Bridge/YacaVoiceServer.cs:261 | Player sender, bool state | KEIN Aufrufer gefunden | Analysiert |
| `server:yaca:newradiovolume` | PLY-09 | src/Bridge/YacaVoiceServer.cs:669 | Player sender, string Volume | KEIN Aufrufer gefunden | Analysiert |
| `server:yaca:noVoicePlugin` | PLY-09 | src/Bridge/YacaVoiceServer.cs:383 | Player sender | KEIN Aufrufer gefunden | Analysiert |
| `server:yaca:phoneSpeakerEmit` | PLY-09 | src/Bridge/YacaVoiceServer.cs:640 | Player sender, int[] enableForTargets, int[] disableForTargets | KEIN Aufrufer gefunden | Analysiert |
| `server:yaca:radioTalking` | PLY-09 | src/Bridge/YacaVoiceServer.cs:552 | Player sender, bool state | keybind/index.js, window/funk/index.js | Analysiert |
| `server:yaca:useMegaphone` | PLY-09 | src/Bridge/YacaVoiceServer.cs:360 | Player sender, bool state | KEIN Aufrufer gefunden | Analysiert |
| `server:yaca:wsReady` | PLY-09 | src/Bridge/YacaVoiceServer.cs:395 | Player sender, bool isFirstConnect | KEIN Aufrufer gefunden | Analysiert |
| `toggleMute` | PLY-09 | src/Bridge/YacaVoiceServer.cs:743 | Player sender, bool state, bool onCallStop = false | KEIN Aufrufer gefunden | Analysiert |
| `toggleSpeaker` | PLY-09 | src/Bridge/YacaVoiceServer.cs:757 | Player sender, bool state | KEIN Aufrufer gefunden | Analysiert |
| `yaca:synclips:server` | PLY-09 | src/Bridge/YacaVoiceServer.cs:624 | Player sender, bool state | KEIN Aufrufer gefunden | Analysiert |
| `smartphone_addNewContact` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneContactEvent.cs:85 | Player, String name, int number | window/smartphone/contact.js | Analysiert |
| `smartphone_call` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneCallEvent.cs:15 | Player, int number | window/smartphone/call.js | Analysiert |
| `smartphone_callAccept` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneCallEvent.cs:287 | Player, object number | window/smartphone/call.js | Analysiert |
| `smartphone_changeFlightMode` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneSettingsEvent.cs:20 | Player, bool state | window/smartphone/settings.js | Analysiert |
| `smartphone_changeWallpaper` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneSettingsEvent.cs:10 | Player, int wallpaperId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `smartphone_deleteChat` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneSmsEvent.cs:46 | Player, int chatID | window/smartphone/sms.js | Analysiert |
| `smartphone_deleteContact` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneContactEvent.cs:50 | Player, int contactID | window/smartphone/contact.js | Analysiert |
| `smartphone_editContact` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneContactEvent.cs:67 | Player, int contactID, String name, int number | window/smartphone/contact.js | Analysiert |
| `smartphone_getChat` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneContactEvent.cs:96 | Player, int number | window/smartphone/contact.js | Analysiert |
| `smartphone_hangup` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneCallEvent.cs:233 | Player, object number | window/smartphone/call.js | Analysiert |
| `smartphone_requestApps` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneAppEvent.cs:14 | Player | window/smartphone/apps.js | Analysiert |
| `smartphone_requestBanking` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneBankEvent.cs:14 | Player | window/smartphone/banking.js | Analysiert |
| `smartphone_requestChat` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneSmsEvent.cs:69 | Player, int chatID | window/smartphone/sms.js | Analysiert |
| `smartphone_requestChats` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneSmsEvent.cs:14 | Player | window/smartphone/sms.js | Analysiert |
| `smartphone_requestContacts` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneContactEvent.cs:14 | Player | window/smartphone/contact.js | Analysiert |
| `smartphone_requestHistory` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneCallHistoryEvent.cs:14 | Player | window/smartphone/history.js | Analysiert |
| `smartphone_requestNavigation` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneNavigationEvent.cs:17 | Player | window/smartphone/navigation.js | Analysiert |
| `smartphone_requestNews` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneLifeinvaderEvent.cs:13 | Player | window/smartphone/lifeinvader.js | Analysiert |
| `smartphone_requestProfil` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneProfilEvent.cs:15 | Player | window/smartphone/profil.js | Analysiert |
| `smartphone_requestSettings` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneSettingsEvent.cs:35 | Player | window/smartphone/settings.js | Analysiert |
| `smartphone_requestTaxi` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneTaxiEvent.cs:15 | Player | window/smartphone/taxi.js | Analysiert |
| `smartphone_requestTaxiDrivers` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneServiceEvent.cs:313 | Player | window/smartphone/service.js | Analysiert |
| `smartphone_requestVehicleNavigation` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneNavigationEvent.cs:57 | Player | window/smartphone/navigation.js | Analysiert |
| `smartphone_sendHelpRequest` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneServiceEvent.cs:18 | Player, int type, bool sendNumber, String input | window/smartphone/service.js | Analysiert |
| `smartphone_sendLocationChat` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneContactEvent.cs:122 | Player, int phonenumber | window/smartphone/contact.js | Analysiert |
| `smartphone_sendNewSMS` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneSmsEvent.cs:188 | Player, int phonenumber, String text | window/smartphone/sms.js | Analysiert |
| `smartphone_sendSMS` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneSmsEvent.cs:93 | Player, int chatID, int phonenumber, String text | window/smartphone/sms.js | Analysiert |
| `smartphone_sendSMSNavigation` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneSmsEvent.cs:140 | Player, int chatID, int phonenumber | window/smartphone/sms.js | Analysiert |
| `smartphone_sendServiceRequest` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneServiceEvent.cs:331 | Player, int characterID, int type, bool sendNumber, String input | window/smartphone/service.js | Analysiert |
| `smartphone_toggleFavorite` | PLY-10 | src/RemoteEvent/Smartphone/SmartphoneContactEvent.cs:186 | Player, int contactID, bool state | KEIN Aufrufer gefunden | Analysiert |
| `laptop_GOVERMENT_acceptRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:646 | Player, int requestID | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:110 | Player, string playerName | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_announceZone` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:594 | Player, string zoneName, int radius | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_GOVERMENT_cancelZone` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:600 | Player, int zoneId = 0 | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_GOVERMENT_downrank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:286 | Player, int accountID | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_getZones` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:606 | Player | window/laptop/apps/goverment.js, window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_GOVERMENT_gtf` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:478 | Player, int accountID | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_homeActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:17 | Player | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_kick` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:149 | Player, int accountID | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_manageActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:438 | Player | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_removeRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:720 | Player, int requestID, String name | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_requestVehicleData` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:570 | Player, string value | window/laptop/apps/goverment.js, window/laptop/apps/kennzeichen.js (Template) | Analysiert |
| `laptop_GOVERMENT_searchPlayer` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:561 | Player, string searchText | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_GOVERMENT_sendMessage` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:579 | Player, string type | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_sendNotification` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:588 | Player, string text | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_GOVERMENT_servicesActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:612 | Player | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_streifenActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:790 | Player | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_GOVERMENT_streifen_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:814 | Player, int streifenId, string targetName | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_GOVERMENT_streifen_anforderung` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:832 | Player, int streifenId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_GOVERMENT_streifen_create` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:796 | Player, string name, int vehicleId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_GOVERMENT_streifen_delete` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:808 | Player, int streifenId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_GOVERMENT_streifen_orten` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:826 | Player, int streifenId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_GOVERMENT_streifen_removeMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:820 | Player, int streifenId, string memberName | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_GOVERMENT_streifen_setStatus` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:838 | Player, int streifenId, string status | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_GOVERMENT_streifen_update` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:802 | Player, int streifenId, string name, int vehicleId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_GOVERMENT_uprank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs:365 | Player, int accountID | window/laptop/apps/goverment.js | Analysiert |
| `laptop_army_acceptRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:643 | Player, int requestID | window/laptop/apps/army.js | Analysiert |
| `laptop_army_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:102 | Player, string playerName | window/laptop/apps/army.js | Analysiert |
| `laptop_army_announceZone` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:591 | Player, string zoneName, int radius | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_army_cancelZone` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:597 | Player, int zoneId = 0 | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_army_downrank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:278 | Player, int accountID | window/laptop/apps/army.js | Analysiert |
| `laptop_army_getZones` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:603 | Player | window/laptop/apps/army.js, window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_army_gtf` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:470 | Player, int accountID | window/laptop/apps/army.js | Analysiert |
| `laptop_army_homeActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:17 | Player | window/laptop/apps/army.js | Analysiert |
| `laptop_army_kick` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:141 | Player, int accountID | window/laptop/apps/army.js | Analysiert |
| `laptop_army_manageActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:430 | Player | window/laptop/apps/army.js | Analysiert |
| `laptop_army_removeRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:717 | Player, int requestID, String name | window/laptop/apps/army.js | Analysiert |
| `laptop_army_requestVehicleData` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:567 | Player, string value | window/laptop/apps/army.js, window/laptop/apps/kennzeichen.js (Template) | Analysiert |
| `laptop_army_searchPlayer` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:558 | Player, string searchText | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_army_sendMessage` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:576 | Player, string type | window/laptop/apps/army.js | Analysiert |
| `laptop_army_sendNotification` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:585 | Player, string text | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_army_servicesActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:609 | Player | window/laptop/apps/army.js | Analysiert |
| `laptop_army_streifenActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:787 | Player | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_army_streifen_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:811 | Player, int streifenId, string targetName | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_army_streifen_anforderung` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:829 | Player, int streifenId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_army_streifen_create` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:793 | Player, string name, int vehicleId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_army_streifen_delete` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:805 | Player, int streifenId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_army_streifen_orten` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:823 | Player, int streifenId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_army_streifen_removeMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:817 | Player, int streifenId, string memberName | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_army_streifen_setStatus` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:835 | Player, int streifenId, string status | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_army_streifen_update` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:799 | Player, int streifenId, string name, int vehicleId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_army_uprank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs:357 | Player, int accountID | window/laptop/apps/army.js | Analysiert |
| `laptop_company_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopCompanyEvent.cs:90 | Player, String playerName | window/laptop/apps/business.js | Analysiert |
| `laptop_company_downrank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopCompanyEvent.cs:207 | Player, int accountID | window/laptop/apps/business.js | Analysiert |
| `laptop_company_homeActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopCompanyEvent.cs:17 | Player | window/laptop/apps/business.js | Analysiert |
| `laptop_company_kick` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopCompanyEvent.cs:126 | Player, int accountID | window/laptop/apps/business.js | Analysiert |
| `laptop_company_manageActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopCompanyEvent.cs:405 | Player | window/laptop/apps/business.js | Analysiert |
| `laptop_company_uprank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopCompanyEvent.cs:306 | Player, int accountID | window/laptop/apps/business.js | Analysiert |
| `laptop_darknet_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDarknetEvent.cs:148 | Player, string playerName | window/laptop/apps/darknet.js | Analysiert |
| `laptop_darknet_downrank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDarknetEvent.cs:254 | Player, int accountID | window/laptop/apps/darknet.js | Analysiert |
| `laptop_darknet_fmedic` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDarknetEvent.cs:395 | Player, int accountID | window/laptop/apps/darknet.js | Analysiert |
| `laptop_darknet_homeActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDarknetEvent.cs:17 | Player | window/laptop/apps/darknet.js | Analysiert |
| `laptop_darknet_kick` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDarknetEvent.cs:187 | Player, int accountID | window/laptop/apps/darknet.js | Analysiert |
| `laptop_darknet_manageActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDarknetEvent.cs:329 | Player | window/laptop/apps/darknet.js | Analysiert |
| `laptop_darknet_uprank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDarknetEvent.cs:297 | Player, int accountID | window/laptop/apps/darknet.js | Analysiert |
| `laptop_driving_acceptRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:242 | Player, int requestID | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:108 | Player, string playerName | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_downrank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:345 | Player, int accountID | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_givelicense` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:490 | Player, String playerName, int license | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_homeActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:18 | Player | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_kick` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:147 | Player, int accountID | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_manageActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:415 | Player | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_sendNotification` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:698 | Player, string text | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_driving_servicesActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:456 | Player | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_streifenActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:641 | Player | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_streifen_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:665 | Player, int streifenId, string targetName | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_streifen_anforderung` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:683 | Player, int streifenId | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_streifen_create` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:647 | Player, string name, int vehicleId | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_streifen_delete` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:659 | Player, int streifenId | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_streifen_orten` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:677 | Player, int streifenId | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_streifen_removeMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:671 | Player, int streifenId, string memberName | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_streifen_setStatus` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:689 | Player, int streifenId, string status | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_streifen_update` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:653 | Player, int streifenId, string name, int vehicleId | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_uprank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:382 | Player, int accountID | window/laptop/apps/driving.js | Analysiert |
| `laptop_einsatz_bell` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs:256 | Player | window/laptop/apps/einsatz.js | Analysiert |
| `laptop_einsatz_create` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs:220 | Player, string name, int cap, bool isFactionInternal, bool notifyForces | window/laptop/apps/einsatz.js | Analysiert |
| `laptop_einsatz_delete` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs:319 | Player, int einsatzId | window/laptop/apps/einsatz.js | Analysiert |
| `laptop_einsatz_load` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs:172 | Player | KEIN Aufrufer gefunden | Analysiert |
| `laptop_einsatz_loadFor` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs:181 | Player, string prefix | window/laptop/apps/einsatz.js, window/laptop/apps/special.js | Analysiert |
| `laptop_einsatz_quickRegister` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs:507 | Player | window/laptop/apps/einsatz.js | Analysiert |
| `laptop_einsatz_register` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs:342 | Player, int einsatzId | window/laptop/apps/einsatz.js | Analysiert |
| `laptop_einsatz_requestMarker` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs:463 | Player, int einsatzId | window/laptop/apps/einsatz.js | Analysiert |
| `laptop_einsatz_unregister` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs:435 | Player, int einsatzId, int streifenId | window/laptop/apps/einsatz.js | Analysiert |
| `laptop_einsatz_update` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs:277 | Player, int einsatzId, string name, int cap | window/laptop/apps/einsatz.js | Analysiert |
| `laptop_email_deleteEmail` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEmailEvent.cs:94 | Player, int emailId | window/laptop/apps/email.js | Analysiert |
| `laptop_email_inboxActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEmailEvent.cs:25 | Player | window/laptop/apps/email.js | Analysiert |
| `laptop_email_markRead` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEmailEvent.cs:78 | Player, int emailId | window/laptop/apps/email.js | Analysiert |
| `laptop_email_payFine` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopEmailEvent.cs:141 | Player, int emailId | window/laptop/apps/email.js | Analysiert |
| `laptop_fib_acceptRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1463 | Player, int requestID, string fractionTag | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:428 | Player, string playerName | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_announceZone` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1188 | Player, string zoneName, int radius | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_fib_cancelZone` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1194 | Player, int zoneId = 0 | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_fib_civilduty` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:784 | Player, int accountID | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_downrank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:286 | Player, int accountID | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_extendLicenseBan` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1096 | Player, int characterId, int licenseId | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_fib_extra_createcaseActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1060 | Player, int characterId | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_fib_extra_detailActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1054 | Player, int characterId | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_fib_fibMostWanted` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:638 | Player | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_fibhomeActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:40 | Player | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_fibmanageActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:516 | Player | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_fibmanageActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:546 | Player | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_fmedic` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:852 | Player, int accountID | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_getSuspend` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:936 | Player, int characterId | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_getZones` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1200 | Player | window/laptop/apps/fib.js, window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_fib_giveCrime` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1072 | Player, int characterId, string crimeData | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_fib_gtf` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:684 | Player, int accountID | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_kick` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:139 | Player, int accountID | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_locatePlayer` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:468 | Player, string playerName | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_removeCrime` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1084 | Player, int characterId, int paragraphId, int reasonId | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_fib_removeLicense` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1090 | Player, int characterId, int licenseId | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_fib_removeRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1545 | Player, int requestID, string name, string fractionTag | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_requestParagraph` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1066 | Player, int category | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_fib_requestVehicleData` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1105 | Player, string value | window/laptop/apps/fib.js, window/laptop/apps/kennzeichen.js (Template) | Analysiert |
| `laptop_fib_saveDetails` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1078 | Player, int characterId, string house, string belong, string note | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_fib_searchPlayer` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1044 | Player, string searchText | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_fib_sendMessage` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1114 | Player, string type | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_sendNotification` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1182 | Player, string text | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_fib_servicesActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1209 | Player | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_setSuspend` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:966 | Player, int characterId, string suspendDateTimeStr, int refreshFractionId = 3 | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_streifenActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1125 | Player | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_streifen_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1149 | Player, int streifenId, string targetName | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_streifen_anforderung` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1167 | Player, int streifenId | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_streifen_create` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1131 | Player, string name, int vehicleId | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_streifen_delete` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1143 | Player, int streifenId | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_streifen_orten` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1161 | Player, int streifenId | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_streifen_removeMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1155 | Player, int streifenId, string memberName | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_streifen_setStatus` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1173 | Player, int streifenId, string status | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_streifen_update` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:1137 | Player, int streifenId, string name, int vehicleId | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_uprank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:364 | Player, int accountID | window/laptop/apps/fib.js | Analysiert |
| `laptop_getUserFractionID` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs:23 | Player | window/laptop/laptop.js | Analysiert |
| `laptop_gifts_codesActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopGiftsEvent.cs:161 | Player | window/laptop/apps/gifts.js | Analysiert |
| `laptop_gifts_createCode` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopGiftsEvent.cs:171 | Player, string code, int maxRedemptions, string itemsJson, double moneyHand, double moneyBank, string vehiclesJson | window/laptop/apps/gifts.js | Analysiert |
| `laptop_gifts_load` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopGiftsEvent.cs:20 | Player | window/laptop/apps/gifts.js | Analysiert |
| `laptop_lsmc_acceptRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:142 | Player, int requestID | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_addEHK` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:329 | Player, String playerName | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:290 | Player, string playerName | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_downrank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:525 | Player, int accountID | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_homeActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:17 | Player | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_kick` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:417 | Player, int accountID | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_manageActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:360 | Player | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_removeRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:218 | Player, int requestID, String name | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_sendNotification` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:715 | Player, string text | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_lsmc_servicesActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:104 | Player | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_streifenActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:658 | Player | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_streifen_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:682 | Player, int streifenId, string targetName | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_streifen_anforderung` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:700 | Player, int streifenId | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_streifen_create` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:664 | Player, string name, int vehicleId | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_streifen_delete` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:676 | Player, int streifenId | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_streifen_orten` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:694 | Player, int streifenId | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_streifen_removeMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:688 | Player, int streifenId, string memberName | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_streifen_setStatus` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:706 | Player, int streifenId, string status | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_streifen_update` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:670 | Player, int streifenId, string name, int vehicleId | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_uprank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs:592 | Player, int accountID | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmv_removeRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs:316 | Player, int requestID, String name | window/laptop/apps/driving.js | Analysiert |
| `laptop_lspd_acceptRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:367 | Player, int requestID | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:520 | Player, string playerName | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_announceZone` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:223 | Player, string zoneName, int radius | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_lspd_cancelZone` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:229 | Player, int zoneId = 0 | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_lspd_downrank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:762 | Player, int accountID | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_extendLicenseBan` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:359 | Player, int accID, int id | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_lspd_extra_createcaseActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1067 | Player, int accID | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_lspd_extra_detailActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1059 | Player, int AccountID | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_lspd_fmedic` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:917 | Player, int accountID | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_getZones` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:235 | Player | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_lspd_giveCrime` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1079 | Player, int accID, string crimeData | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_lspd_gtf` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:828 | Player, int accountID | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_homeActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:29 | Player | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_kick` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:638 | Player, int accountID | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_manageActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:559 | Player | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_prisonActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1085 | Player | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_removeCrime` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:344 | Player, int accID, int reason_id, int paragraph_id | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_lspd_removeLicense` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:351 | Player, int accID, int id | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_lspd_removeRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:444 | Player, int requestID, String name | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_requestParagraph` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1073 | Player, int category | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_lspd_requestVehicleData` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:163 | Player, String value | window/laptop/apps/kennzeichen.js (Template), window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_saveDetails` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:248 | Player, int accID, string house, string belong, string note | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_lspd_searchActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:200 | Player, string searchText = "" | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_searchPlayer` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:206 | Player, string searchText = "" | window/laptop/apps/akte.js (Template) | Analysiert |
| `laptop_lspd_sendMessage` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:242 | Player, string text | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_sendNotification` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:217 | Player, string text | window/laptop/apps/rundmeldung.js (Template) | Analysiert |
| `laptop_lspd_servicesActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:123 | Player | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_streifenActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1118 | Player | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_lspd_streifen_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1144 | Player, int streifenId, string targetName | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_lspd_streifen_anforderung` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1162 | Player, int streifenId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_lspd_streifen_create` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1126 | Player, string name, int vehicleId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_lspd_streifen_delete` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1138 | Player, int streifenId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_lspd_streifen_orten` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1156 | Player, int streifenId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_lspd_streifen_removeMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1150 | Player, int streifenId, string memberName | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_lspd_streifen_setStatus` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1168 | Player, int streifenId, string status | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_lspd_streifen_update` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:1132 | Player, int streifenId, string name, int vehicleId | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_lspd_uprank` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs:998 | Player, int accountID | window/laptop/apps/lspd.js | Analysiert |
| `laptop_special_acceptRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:385 | Player, int requestID | window/laptop/apps/special.js | Analysiert |
| `laptop_special_homeActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:18 | Player | window/laptop/apps/special.js | Analysiert |
| `laptop_special_manageActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:118 | Player | window/laptop/apps/special.js | Analysiert |
| `laptop_special_removeRequest` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:461 | Player, int requestID, String name | window/laptop/apps/special.js | Analysiert |
| `laptop_special_servicesActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:312 | Player | window/laptop/apps/special.js | Analysiert |
| `laptop_special_streifenActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:255 | Player | window/laptop/apps/special.js | Analysiert |
| `laptop_special_streifen_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:279 | Player, int streifenId, string targetName | window/laptop/apps/special.js | Analysiert |
| `laptop_special_streifen_anforderung` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:297 | Player, int streifenId | window/laptop/apps/special.js | Analysiert |
| `laptop_special_streifen_create` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:261 | Player, string name, int vehicleId | window/laptop/apps/special.js | Analysiert |
| `laptop_special_streifen_delete` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:273 | Player, int streifenId | window/laptop/apps/special.js | Analysiert |
| `laptop_special_streifen_orten` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:291 | Player, int streifenId | window/laptop/apps/special.js | Analysiert |
| `laptop_special_streifen_removeMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:285 | Player, int streifenId, string memberName | window/laptop/apps/special.js | Analysiert |
| `laptop_special_streifen_setStatus` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:303 | Player, int streifenId, string status | window/laptop/apps/special.js | Analysiert |
| `laptop_special_streifen_update` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs:267 | Player, int streifenId, string name, int vehicleId | window/laptop/apps/special.js | Analysiert |
| `laptop_streifen_addMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs:540 | Player, int streifenId, string targetName | window/laptop/apps/streifen.js | Analysiert |
| `laptop_streifen_anforderung` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs:678 | Player, int streifenId | window/laptop/apps/streifen.js | Analysiert |
| `laptop_streifen_create` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs:401 | Player, string name, int vehicleId, string appPrefix = "" | window/laptop/apps/streifen.js | Analysiert |
| `laptop_streifen_delete` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs:841 | Player, int streifenId | window/laptop/apps/streifen.js | Analysiert |
| `laptop_streifen_load` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs:204 | Player | KEIN Aufrufer gefunden | Analysiert |
| `laptop_streifen_loadFor` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs:226 | Player, string prefix | window/laptop/apps/streifen.js | Analysiert |
| `laptop_streifen_orten` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs:653 | Player, int streifenId | window/laptop/apps/streifen.js | Analysiert |
| `laptop_streifen_removeMember` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs:577 | Player, int streifenId, string memberName | window/laptop/apps/streifen.js | Analysiert |
| `laptop_streifen_setStatus` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs:789 | Player, int streifenId, string status | window/laptop/apps/streifen.js | Analysiert |
| `laptop_streifen_update` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs:713 | Player, int streifenId, string name, int vehicleId | window/laptop/apps/streifen.js | Analysiert |
| `laptop_support_acceptTicket` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:21 | Player, int ticketID | window/smartphone/support.js | Analysiert |
| `laptop_support_ban` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:266 | Player, String acc, String reason | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_support_chat` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:61 | Player, int ticketID | window/smartphone/support.js | Analysiert |
| `laptop_support_kick` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:217 | Player, String acc, String reason | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_support_removeTicket` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:370 | Player, int ticketID | window/smartphone/support.js | Analysiert |
| `laptop_support_revive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:323 | Player, String acc | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_support_supporthomeActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:433 | Player | window/smartphone/support.js | Analysiert |
| `laptop_support_supportplayerlistActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:448 | Player | window/smartphone/support.js | Analysiert |
| `laptop_support_supportteamActive` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:463 | Player | window/smartphone/support.js | Analysiert |
| `laptop_support_teleport` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:93 | Player, int ticketID | window/smartphone/support.js | Analysiert |
| `laptop_support_teleport_player` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:109 | Player, String acc | window/smartphone/support.js | Analysiert |
| `laptop_support_teleport_player_to_me` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:137 | Player, String acc | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_support_toggle_chat` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs:167 | Player, String acc | dynamisch (Name als String im Client/CEF) | Analysiert |
| `laptop_vehicles_getlist` | PLY-11 | src/RemoteEvent/Laptop/Apps/LaptopVehiclesEvent.cs:15 | Player | window/laptop/apps/vehicles.js | Analysiert |
| `toggleSiren` | VEH-01 | src/Handler/ToggleSiren/ToggleSiren.cs:5 | Player | keybind/index.js, vehicle/toggleSiren.js | Analysiert |
| `vehicleGui_requestVehicleData` | VEH-01 | src/RemoteEvent/Vehicles/VehicleGuiEvent.cs:15 | Player | hud/vehicleGui/index.js | Analysiert |
| `vehicle_drivenKilometers` | VEH-01 | src/RemoteEvent/Vehicles/VehicleGuiEvent.cs:73 | Player, double km, double speed, double health, int door0, int door1, int door2, int door3, int window0, int window1, int window2, int window3 | hud/vehicleGui/index.js | Analysiert |
| `vehicle_enterCheck` | VEH-01 | src/RemoteEvent/Vehicles/VehicleGuiEvent.cs:34 | Player | events/playerEnterVehicle.js, hud/vehicleGui/index.js | Analysiert |
| `vehicle_setDefekt` | VEH-01 | src/RemoteEvent/Vehicles/VehicleGuiEvent.cs:48 | Player | KEIN Aufrufer gefunden | Analysiert |
| `garage_getVehicle` | VEH-02 | src/RemoteEvent/Garage/GarageEvent.cs:450 | Player, int garageID, int vehID | window/garage/index.js | Analysiert |
| `garage_parkVehicle` | VEH-02 | src/RemoteEvent/Garage/GarageEvent.cs:591 | Player, int garageID, int vehID | window/garage/index.js | Analysiert |
| `garage_requestGarageData` | VEH-02 | src/RemoteEvent/Garage/GarageEvent.cs:20 | Player, int garageID, String window | window/garage/index.js | Analysiert |
| `nativeUI_freeTowedVehicle` | VEH-02 | src/RemoteEvent/NativeUI/Garage/NativeUITowedGarageEvent.cs:16 | Player, int vehID | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_getTowedVehicle` | VEH-02 | src/RemoteEvent/NativeUI/Garage/NativeUITowedGarageEvent.cs:73 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `broker_accept` | VEH-03 | src/RemoteEvent/Broker/BrokerEvent.cs:17 | Player, bool isStorage, bool isHouse, int id, String name, double price | window/broker/index.js | Analysiert |
| `broker_acceptHouseState` | VEH-03 | src/RemoteEvent/Broker/BrokerEvent.cs:120 | Player, int id | window/broker/index.js | Analysiert |
| `broker_accept_first` | VEH-03 | src/RemoteEvent/Broker/BrokerEvent.cs:137 | Player, bool isStorage, bool isHouse, int id, String owner, String name, double price, String requestFrom | window/broker/index.js | Analysiert |
| `broker_accept_second` | VEH-03 | src/RemoteEvent/Broker/BrokerEvent.cs:155 | Player, bool isStorage, bool isHouse, int id, String owner, String name, double price, String requestFrom | window/broker/index.js | Analysiert |
| `broker_request` | VEH-03 | src/RemoteEvent/Broker/BrokerEvent.cs:41 | Player, bool isStorage, bool isHouse, int id, String owner, String name, double price | window/broker/index.js | Analysiert |
| `broker_sellState` | VEH-03 | src/RemoteEvent/Broker/BrokerEvent.cs:97 | Player, int id | window/broker/index.js | Analysiert |
| `carshop_buycar` | VEH-03 | src/RemoteEvent/VehicleShops/VehicleShopEvent.cs:38 | Player, int shopID, int vehicleID, int vehType | window/vehicleshop/index.js | Analysiert |
| `carshop_buycarBusiness` | VEH-03 | src/RemoteEvent/VehicleShops/VehicleShopEvent.cs:214 | Player, int shopID, int vehicleID, int vehType | window/vehicleshop/index.js | Analysiert |
| `carshop_buycarFraction` | VEH-03 | src/RemoteEvent/VehicleShops/VehicleShopEvent.cs:151 | Player, int shopID, int vehicleID, int vehType | window/vehicleshop/index.js | Analysiert |
| `carshop_buycar_complete` | VEH-03 | src/RemoteEvent/VehicleShops/VehicleShopEvent.cs:96 | Player, string callbackDataJson, string paymentType | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `carshop_close` | VEH-03 | src/RemoteEvent/VehicleShops/VehicleShopEvent.cs:22 | Player, int shopID | window/vehicleshop/index.js | Analysiert |
| `carshop_left` | VEH-03 | src/RemoteEvent/VehicleShops/VehicleShopEvent.cs:370 | Player, int shopID, String vehicleName | window/vehicleshop/index.js | Analysiert |
| `carshop_right` | VEH-03 | src/RemoteEvent/VehicleShops/VehicleShopEvent.cs:345 | Player, int shopID, String vehicleName | window/vehicleshop/index.js | Analysiert |
| `carshop_tryVeh` | VEH-03 | src/RemoteEvent/VehicleShops/VehicleShopEvent.cs:402 | Player, object vehicleIDParam | window/vehicleshop/index.js | Analysiert |
| `carplates_changePlate` | VEH-04 | src/RemoteEvent/Carplates/CarplatesEvent.cs:106 | Player, string plate, bool generated | window/carplates/index.js | Analysiert |
| `carplates_checkPlate` | VEH-04 | src/RemoteEvent/Carplates/CarplatesEvent.cs:19 | Player, string plate | window/carplates/index.js | Analysiert |
| `carplates_sendPlateRequest` | VEH-04 | src/RemoteEvent/Carplates/CarplatesEvent.cs:52 | Player | window/carplates/index.js | Analysiert |
| `coloredHeadlights_reset` | VEH-04 | src/RemoteEvent/ColoredHeadlights/ColoredHeadlightsEvent.cs:47 | Player | window/colorHeadlights/index.js | Analysiert |
| `coloredHeadlights_set` | VEH-04 | src/RemoteEvent/ColoredHeadlights/ColoredHeadlightsEvent.cs:70 | Player, int colorID, String payPerson | window/colorHeadlights/index.js | Analysiert |
| `coloredHeadlights_show` | VEH-04 | src/RemoteEvent/ColoredHeadlights/ColoredHeadlightsEvent.cs:17 | Player, int colorID | window/colorHeadlights/index.js | Analysiert |
| `nativeUI_washVehicle` | VEH-04 | src/RemoteEvent/NativeUI/CarWash/NativeUICarWashEvent.cs:14 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `neon_reset` | VEH-04 | src/RemoteEvent/Neon/NeonEvent.cs:41 | Player | window/neonWindow/index.js | Analysiert |
| `neon_set` | VEH-04 | src/RemoteEvent/Neon/NeonEvent.cs:65 | Player, int r, int g, int b, String payPerson | window/neonWindow/index.js | Analysiert |
| `neon_show` | VEH-04 | src/RemoteEvent/Neon/NeonEvent.cs:17 | Player, int r, int g, int b | window/neonWindow/index.js | Analysiert |
| `paintVeh_close` | VEH-04 | src/RemoteEvent/Carpainting/CarpaintingEvent.cs:35 | Player | window/carpainting/index.js | Analysiert |
| `paintVeh_setColor` | VEH-04 | src/RemoteEvent/Carpainting/CarpaintingEvent.cs:14 | Player, int primary, int secondary | window/carpainting/index.js | Analysiert |
| `paintVeh_setPaint` | VEH-04 | src/RemoteEvent/Carpainting/CarpaintingEvent.cs:56 | Player, int primary, int secondary | window/carpainting/index.js | Analysiert |
| `tuning_addParts` | VEH-04 | src/RemoteEvent/Tuning/TuningEvent.cs:203 | Player, string data, String payPerson, double addPrice | window/tuning/index.js | Analysiert |
| `tuning_removeParts` | VEH-04 | src/RemoteEvent/Tuning/TuningEvent.cs:112 | Player | window/tuning/index.js | Analysiert |
| `tuning_requestPart` | VEH-04 | src/RemoteEvent/Tuning/TuningEvent.cs:161 | Player, int partID | window/tuning/index.js | Analysiert |
| `tuning_showPart` | VEH-04 | src/RemoteEvent/Tuning/TuningEvent.cs:16 | Player, int category, int part | window/tuning/index.js | Analysiert |
| `keySystem_dropKey` | VEH-05 | src/RemoteEvent/KeySystem/KeySystemEvent.cs:21 | Player, int window, int id | window/keySystem/index.js | Analysiert |
| `keySystem_giveKey` | VEH-05 | src/RemoteEvent/KeySystem/KeySystemEvent.cs:60 | Player, int accID, int window, int id | window/keySystem/index.js | Analysiert |
| `speedCamera_sendShot` | VEH-06 | src/RemoteEvent/SpeedCamera/SpeedCameraEvent.cs:14 | Player, double allowed, double speed, bool isBike | vehicle/speedCamera.js | Analysiert |
| `eject_player` | VEH-07 | src/RemoteEvent/Eject/EjectEvent.cs:11 | Player, int seat | window/eject/index.js | Analysiert |
| `basement_enter` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:137 | Player, int houseID | window/house/index.js | Analysiert |
| `house_buyBase` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:211 | Player, int houseID | window/house/index.js | Analysiert |
| `house_buyHouse` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:170 | Player, int houseID | window/house/index.js | Analysiert |
| `house_changelock` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:18 | Player, int houseID | window/house/index.js | Analysiert |
| `house_enter` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:75 | Player, int houseID | window/house/index.js | Analysiert |
| `house_kickrenter` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:433 | Player, int houseID, int charID | window/house/index.js | Analysiert |
| `house_rent` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:253 | Player, int houseID | window/house/index.js | Analysiert |
| `house_setRent` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:350 | Player, int houseID, double rent | window/house/index.js | Analysiert |
| `house_showGarage` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:379 | Player, int houseID | window/house/index.js | Analysiert |
| `house_takeRent` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:409 | Player, int houseID | window/house/index.js | Analysiert |
| `house_unrent` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:314 | Player, int houseID | window/house/index.js | Analysiert |
| `house_updateBasement` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:483 | Player, int houseID | window/house/index.js | Analysiert |
| `house_updateGarage` | WRL-01 | src/RemoteEvent/House/HouseEvent.cs:649 | Player, int houseID | window/house/index.js | Analysiert |
| `storage_buyStorage` | WRL-02 | src/RemoteEvent/Storage/StorageEvent.cs:173 | Player, int storageID | window/storage/index.js | Analysiert |
| `storage_changelock` | WRL-02 | src/RemoteEvent/Storage/StorageEvent.cs:16 | Player, int storageID | window/storage/index.js | Analysiert |
| `storage_enter` | WRL-02 | src/RemoteEvent/Storage/StorageEvent.cs:62 | Player, int storageID | window/storage/index.js | Analysiert |
| `storage_upgradeStorage` | WRL-02 | src/RemoteEvent/Storage/StorageEvent.cs:105 | Player, int storageID | window/storage/index.js | Analysiert |
| `CharacterClothMenuEvent_Change` | WRL-05 | src/RemoteEvent/CharacterClothMenu/CharacterClothMenuEvent.cs:10 | Player, int bodyPart | window/characterClothMenu/index.js | Analysiert |
| `barber_complete` | WRL-05 | src/RemoteEvent/Barber/BarberEvent.cs:38 | Player, double price | window/barber/index.js | Analysiert |
| `barber_complete_paid` | WRL-05 | src/RemoteEvent/Barber/BarberEvent.cs:51 | Player, string callbackDataJson, string paymentType | window/paymentSelection/index.js | Analysiert |
| `barber_setHairColor` | WRL-05 | src/RemoteEvent/Barber/BarberEvent.cs:27 | Player, int primary, int secondary | window/barber/index.js | Analysiert |
| `barber_showHairColor` | WRL-05 | src/RemoteEvent/Barber/BarberEvent.cs:17 | Player, int primary, int secondary | dynamisch (Name als String im Client/CEF) | Analysiert |
| `clothChange_requestData` | WRL-05 | src/RemoteEvent/ClothChange/ClothChangeEvent.cs:17 | Player, int component, bool accessoire | window/clothChange/index.js | Analysiert |
| `clothChange_saveOutfit` | WRL-05 | src/RemoteEvent/ClothChange/ClothChangeEvent.cs:64 | Player, int outfitID, String name | window/clothChange/index.js | Analysiert |
| `clothChange_setOutfit` | WRL-05 | src/RemoteEvent/ClothChange/ClothChangeEvent.cs:75 | Player, int outfitID | window/clothChange/index.js | Analysiert |
| `clothChange_showCloth` | WRL-05 | src/RemoteEvent/ClothChange/ClothChangeEvent.cs:37 | Player, int component, int drawable, int texture | window/clothChange/index.js | Analysiert |
| `clothChange_showClothAccessiore` | WRL-05 | src/RemoteEvent/ClothChange/ClothChangeEvent.cs:85 | Player, int component, int drawable, int texture | window/clothChange/index.js | Analysiert |
| `clothChange_wearCloth` | WRL-05 | src/RemoteEvent/ClothChange/ClothChangeEvent.cs:91 | Player, int component, int drawable, int texture | window/clothChange/index.js | Analysiert |
| `clothChange_wearClothAccessiore` | WRL-05 | src/RemoteEvent/ClothChange/ClothChangeEvent.cs:104 | Player, int component, int drawable, int texture | window/clothChange/index.js | Analysiert |
| `clothShop_buy` | WRL-05 | src/RemoteEvent/ClothShop/ClothShopEvent.cs:96 | Player, string data | window/clothShop/index.js | Analysiert |
| `clothShop_buy_complete` | WRL-05 | src/RemoteEvent/ClothShop/ClothShopEvent.cs:154 | Player, string callbackDataJson, string paymentType | window/paymentSelection/index.js | Analysiert |
| `clothShop_requestClothItem` | WRL-05 | src/RemoteEvent/ClothShop/ClothShopEvent.cs:41 | Player, int clothShopID, int category, bool accessiore | window/clothShop/index.js | Analysiert |
| `clothShop_requestData` | WRL-05 | src/RemoteEvent/ClothShop/ClothShopEvent.cs:18 | Player, int clothShopID | KEIN Aufrufer gefunden | Analysiert – **entfernt 12.12.2026 (tot)** |
| `clothShop_requestOutfits` | WRL-05 | src/RemoteEvent/ClothChange/ClothChangeEvent.cs:43 | Player | window/clothChange/index.js | Analysiert |
| `clothShop_showAccessoire` | WRL-05 | src/RemoteEvent/ClothShop/ClothShopEvent.cs:90 | Player, int component, int drawable, int texture | window/clothShop/index.js | Analysiert |
| `clothShop_showCloth` | WRL-05 | src/RemoteEvent/ClothShop/ClothShopEvent.cs:84 | Player, int component, int drawable, int texture | window/clothShop/index.js | Analysiert |
| `tattoo_buy` | WRL-05 | src/RemoteEvent/Tattoo/TattooEvent.cs:55 | Player, int tattooID | window/tattoo/index.js | Analysiert |
| `tattoo_show` | WRL-05 | src/RemoteEvent/Tattoo/TattooEvent.cs:19 | Player, uint tattooCollection, uint tattooOverlay | window/tattoo/index.js | Analysiert |
| `tattoo_show_other` | WRL-05 | src/RemoteEvent/Tattoo/TattooEvent.cs:37 | Player, uint tattooCollection, uint tattooOverlay, int accID | window/tattoo/index.js | Analysiert |
| `boombox_leftSender` | WRL-06 | src/RemoteEvent/Boombox/BoomboxEvent.cs:43 | Player | window/boombox/index.js | Analysiert |
| `boombox_pause` | WRL-06 | src/RemoteEvent/Boombox/BoomboxEvent.cs:73 | Player | window/boombox/index.js | Analysiert |
| `boombox_play` | WRL-06 | src/RemoteEvent/Boombox/BoomboxEvent.cs:93 | Player | window/boombox/index.js | Analysiert |
| `boombox_rightSender` | WRL-06 | src/RemoteEvent/Boombox/BoomboxEvent.cs:14 | Player | window/boombox/index.js | Analysiert |
| `lifeinvader_sendText` | WRL-06 | src/RemoteEvent/Lifeinvader/Lifeinvader.cs:14 | Player, String text | window/lifeinvader/index.js | Analysiert |
| `radio_requestSender` | WRL-06 | src/RemoteEvent/Boombox/BoomboxEvent.cs:112 | Player | teamspeak/index.js | Analysiert |
| `taxi_acceptRequest` | WRL-06 | src/RemoteEvent/Taxi/TaxiEvent.cs:63 | Player, int callID | window/smartphone/taxi.js | Analysiert |
| `taxi_exitJob` | WRL-06 | src/RemoteEvent/Taxi/TaxiEvent.cs:44 | Player | window/taxi/index.js | Analysiert |
| `taxi_joinJob` | WRL-06 | src/RemoteEvent/Taxi/TaxiEvent.cs:15 | Player, double driveTo, double perKM | window/taxi/index.js | Analysiert |
| `wedding_send` | WRL-06 | src/RemoteEvent/Wedding/WeddingEvent.cs:13 | Player, String firstName, String secondName | window/wedding/index.js | Analysiert |
| `nativeUI_getJoblist` | WRL-07 | src/RemoteEvent/NativeUI/Cityhall/NativeUICityhallEvent.cs:14 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_getSocialpay` | WRL-07 | src/RemoteEvent/NativeUI/Cityhall/NativeUICityhallEvent.cs:34 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_takeJob_garbageman` | WRL-07 | src/RemoteEvent/NativeUI/Cityhall/NativeUICityhallEvent.cs:128 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_takeJob_gardener` | WRL-07 | src/RemoteEvent/NativeUI/Cityhall/NativeUICityhallEvent.cs:108 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_takeJob_makler` | WRL-07 | src/RemoteEvent/NativeUI/Cityhall/NativeUICityhallEvent.cs:68 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_takeJob_mechanic` | WRL-07 | src/RemoteEvent/NativeUI/Cityhall/NativeUICityhallEvent.cs:156 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_takeJob_priest` | WRL-07 | src/RemoteEvent/NativeUI/Cityhall/NativeUICityhallEvent.cs:48 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |
| `nativeUI_takeJob_taxidriver` | WRL-07 | src/RemoteEvent/NativeUI/Cityhall/NativeUICityhallEvent.cs:88 | Player | dynamisch (Name als String im Server, z.B. NativeUI/YesNo/Payment-Callback) | Analysiert |

## 5. Server → Client – vollständige Liste

| Event | Aufrufe | ausgelöst in | Client-Handler | Status |
|---|---|---|---|---|
| `CharacterClothMenuEvent_set` | 16 | CharacterClothMenuEvent.cs | window/characterClothMenu/index.js | Analysiert |
| `Client:LeitstelleBlips:Remove` | 1 | LeitstelleBlips.cs | player/index.js | Analysiert |
| `Client:LeitstelleBlips:Update` | 3 | LeitstelleBlips.cs | player/index.js | Analysiert |
| `Client:StopAnim` | 1 | CharacterHandler.cs | player/index.js | Analysiert |
| `Client:StopAnimInstant` | 4 | CharacterHandler.cs | player/index.js | Analysiert |
| `Client:SyncStopAnim` | 1 | CharacterHandler.cs | player/index.js | Analysiert |
| `Client:SyncStopAnimInstant` | 2 | CharacterHandler.cs | player/index.js | Analysiert |
| `SaltyChat_PlayerDied` | 1 | PlayerDeath.cs | **kein Client-Handler** | Analysiert – **entfernt 12.12.2026 (tot)** |
| `SetPlayerLeitstelleBlip` | 2 | ChatEvent.cs | **kein Client-Handler** | Analysiert |
| `Smartphone_sendInformationData` | 1 | CharacterHandler.cs | window/smartphone/contact.js | Analysiert |
| `ammo_evaluation_start` | 1 | AmmunitionEvaluationEvent.cs | window/ammoMinigame/index.js | Analysiert |
| `animation_sendData` | 1 | CharacterHandler.cs | window/animation/index.js | Analysiert |
| `animation_updateKeybinds` | 1 | CharacterHandler.cs | window/animation/index.js | Analysiert |
| `announce_send` | 3 | Notification.cs, LaptopRundmeldungEvent.cs | hud/announce/index.js | Analysiert |
| `atm_responseData` | 1 | AtmEvent.cs | **kein Client-Handler** | Analysiert – **entfernt 12.12.2026 (tot)** |
| `attatchment_add` | 2 | FishingEvent.cs, PressEEvent.cs | attachment/index.js | Analysiert |
| `attatchment_add_CMD` | 1 | ChatEvent.cs | attachment/index.js | Analysiert |
| `attatchment_remove` | 2 | FishingEvent.cs, PressEEvent.cs | attachment/index.js | Analysiert |
| `beautify_player` | 1 | Character.cs | player/sync.js | Analysiert |
| `boombox_sendData` | 11 | BoomboxEvent.cs, PressEEvent.cs | window/boombox/index.js | Analysiert |
| `cam_setpos` | 3 | NewPlayer.cs, PlayerConnected.cs, LoginEvent.cs | cam/index.js | Analysiert |
| `cam_stop` | 2 | LoginEvent.cs, CharacterCreatorEvent.cs | cam/index.js | Analysiert |
| `carplates_setPlate` | 1 | CarplatesEvent.cs | window/carplates/index.js | Analysiert |
| `carplates_setPlateChecked` | 1 | CarplatesEvent.cs | window/carplates/index.js | Analysiert |
| `carshop_destroy` | 2 | VehicleShopEvent.cs | **kein Client-Handler** | Analysiert |
| `carshop_removeCam` | 2 | NativeUICarWashEvent.cs, VehicleShopEvent.cs | window/vehicleshop/index.js | Analysiert |
| `carshop_setCam` | 2 | NativeUICarWashEvent.cs, PressEEvent.cs | window/vehicleshop/index.js | Analysiert |
| `chat_disable` | 5 | PressEEvent.cs | **kein Client-Handler** | Analysiert |
| `chat_enable` | 7 | AtmEvent.cs, CharacterHandler.cs, LoginEvent.cs … | **kein Client-Handler** | Analysiert |
| `client:createZoneBlip` | 1 | LaptopRundmeldungEvent.cs | player/index.js | Analysiert |
| `client:removeZoneBlip` | 1 | LaptopRundmeldungEvent.cs | player/index.js | Analysiert |
| `client:yaca:addPlayers` | 3 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:changeActiveRadioChannel` | 1 | FunkEvent.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:changeRadioChannelStereo` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:changeRadioChannelVolume` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:changeVoiceRange` | 2 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:disconnect` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:enableRadio` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:init` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:leaveRadioChannel` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:muteTarget` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:phone` | 6 | SmartphoneCallEvent.cs, YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:phoneMute` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:phoneOld` | 2 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:playersToPhoneSpeakerEmit` | 2 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:radioTalking` | 3 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:setMaxVoiceRange` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:setRadioFreq` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `client:yaca:setRadioMuteState` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `clothChange_responseData` | 1 | ClothChangeEvent.cs | window/clothChange/index.js | Analysiert |
| `clothChange_setOutfits` | 1 | ClothChangeEvent.cs | window/clothChange/index.js | Analysiert |
| `clothShop_responseData` | 2 | ClothShopEvent.cs | **kein Client-Handler** | Analysiert – **entfernt 12.12.2026 (tot)** |
| `clothShop_setClothItem` | 2 | ClothShopEvent.cs | window/clothShop/index.js | Analysiert |
| `cpjail_nextCheckpoint` | 2 | LoginEvent.cs, CpjailEvent.cs | cpjail/index.js | Analysiert |
| `cpjail_start` | 2 | LoginEvent.cs, ChatEvent.cs | cpjail/index.js | Analysiert |
| `cpjail_stop` | 3 | CpjailEvent.cs, ChatEvent.cs | cpjail/index.js | Analysiert |
| `createChar_setGender` | 1 | CharacterCreatorEvent.cs | window/createChar/index.js | Analysiert |
| `createChar_setLoadedData` | 1 | YesNoEvent.cs | window/createChar/index.js | Analysiert |
| `death_clearBlood` | 2 | CharacterHandler.cs | player/index.js | Analysiert |
| `death_godmode` | 8 | CharacterHandler.cs, ChatEvent.cs, ItemTools.cs … | player/index.js | Analysiert |
| `death_requestEnvironmentCheck` | 1 | PlayerDeath.cs | player/index.js | Analysiert |
| `death_setText` | 2 | CharacterHandler.cs | window/death/index.js | Analysiert |
| `death_setTime` | 2 | CharacterHandler.cs | window/death/index.js | Analysiert |
| `door_changedata` | 2 | Doors.cs | doors/index.js | Analysiert |
| `door_setdata` | 1 | Doors.cs | doors/index.js | Analysiert |
| `enablehelicam` | 1 | RequestHelicamEvent.cs | client/helicam/index.js | Analysiert |
| `exitVoice` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |
| `fpsync.update` | 1 | FingerPointEvent.cs | keybind/index.js | Analysiert |
| `freeze_set` | 4 | PlayerConnected.cs, LoginEvent.cs, BarberEvent.cs … | **kein Client-Handler** | Analysiert |
| `fuelstation_responseData` | 1 | FuelstationEvent.cs | window/fuelstation/index.js | Analysiert – **entfernt 12.12.2026 (tot)** |
| `funk_setdata` | 13 | FunkEvent.cs, InventoryEvent.cs, PlayerDeath.cs … | window/funk/index.js | Analysiert |
| `gangwar_invisible` | 4 | SaveThreads.cs | hud/gangwar/index.js | Analysiert |
| `gangwar_setpoints` | 8 | SaveThreads.cs | hud/gangwar/index.js | Analysiert |
| `garage_responseGarageData` | 3 | GarageEvent.cs | window/garage/index.js | Analysiert |
| `headlightColor` | 2 | VehicleHandler.cs, ColoredHeadlightsEvent.cs | vehicle/carLight.js | Analysiert |
| `helicamCharacterData` | 1 | HelicamCharacterDataEvent.cs | client/helicam/index.js | Analysiert |
| `helicamSpotlightAt` | 1 | HelicamSpotlightSyncEvent.cs | client/helicam/index.js | Analysiert |
| `house_setIPL` | 9 | StorageEvent.cs, HouseEvent.cs, PressEEvent.cs | window/house/index.js | Analysiert |
| `hud_close` | 5 | PlayerExitVehicle.cs, SaveThreads.cs, MenuPlayerEvent.cs … | window/window.js | Analysiert |
| `hud_setFunk` | 2 | InventoryEvent.cs | **kein Client-Handler** | Analysiert |
| `hud_show` | 38 | InventoryEvent.cs, MenuPlayerEvent.cs, PressEEvent.cs … | window/window.js | Analysiert |
| `inventory_setData` | 1 | InventoryEvent.cs | window/inventory/index.js | Analysiert |
| `job_next` | 3 | JobEvent.cs | job/job.js | Analysiert |
| `job_start` | 1 | NativeUIJobEvent.cs | job/job.js | Analysiert |
| `job_stop` | 1 | NativeUIJobEvent.cs | job/job.js | Analysiert |
| `laptop_GOVERMENT_setHomeActiveData` | 1 | LaptopDojEvent.cs | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_setManageActive` | 1 | LaptopDojEvent.cs | window/laptop/apps/goverment.js | Analysiert |
| `laptop_GOVERMENT_setServiceActive` | 1 | LaptopDojEvent.cs | window/laptop/apps/goverment.js | Analysiert |
| `laptop_army_setHomeActiveData` | 1 | LaptopArmyEvent.cs | window/laptop/apps/army.js | Analysiert |
| `laptop_army_setManageActive` | 1 | LaptopArmyEvent.cs | window/laptop/apps/army.js | Analysiert |
| `laptop_army_setServiceActive` | 1 | LaptopArmyEvent.cs | window/laptop/apps/army.js | Analysiert |
| `laptop_company_setManageActive` | 1 | LaptopCompanyEvent.cs | window/laptop/apps/business.js | Analysiert |
| `laptop_company_setOverview` | 1 | LaptopCompanyEvent.cs | window/laptop/apps/business.js | Analysiert |
| `laptop_darknet_setManageActive` | 1 | LaptopDarknetEvent.cs | window/laptop/apps/darknet.js | Analysiert |
| `laptop_darknet_setOverview` | 1 | LaptopDarknetEvent.cs | window/laptop/apps/darknet.js | Analysiert |
| `laptop_driving_setHomeActive` | 1 | LaptopDrivingEvent.cs | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_setManageActive` | 1 | LaptopDrivingEvent.cs | window/laptop/apps/driving.js | Analysiert |
| `laptop_driving_setServiceActive` | 1 | LaptopDrivingEvent.cs | window/laptop/apps/driving.js | Analysiert |
| `laptop_einsatz_setData` | 4 | LaptopEinsatzEvent.cs | window/laptop/apps/einsatz.js | Analysiert |
| `laptop_email_newEmail` | 1 | LaptopEmailEvent.cs | window/laptop/apps/email.js | Analysiert |
| `laptop_email_setData` | 1 | LaptopEmailEvent.cs | window/laptop/apps/email.js | Analysiert |
| `laptop_fib_navigate` | 1 | LaptopFIBEvent.cs | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_setHomeActiveData` | 1 | LaptopFIBEvent.cs | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_setLocateReason` | 5 | LaptopFIBEvent.cs | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_setManageActive` | 2 | LaptopFIBEvent.cs | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_setServiceActive` | 2 | LaptopFIBEvent.cs | window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_setSuspendData` | 1 | LaptopFIBEvent.cs | window/laptop/apps/army.js, window/laptop/apps/driving.js, window/laptop/apps/fib.js | Analysiert |
| `laptop_fib_setfibMostWanted` | 1 | LaptopFIBEvent.cs | window/laptop/apps/fib.js | Analysiert |
| `laptop_gifts_codeCreated` | 1 | LaptopGiftsEvent.cs | window/laptop/apps/gifts.js | Analysiert |
| `laptop_gifts_setData` | 1 | LaptopGiftsEvent.cs | window/laptop/apps/gifts.js | Analysiert |
| `laptop_lsmc_setHomeActiveData` | 1 | LaptopLSMCEvent.cs | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_setManageActive` | 1 | LaptopLSMCEvent.cs | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lsmc_setServiceActive` | 1 | LaptopLSMCEvent.cs | window/laptop/apps/lsmc.js | Analysiert |
| `laptop_lspd_prisonActive` | 1 | LaptopLSPDEvent.cs | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_setLSPDOverview` | 1 | LaptopLSPDEvent.cs | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_setLSPDServiceActive` | 1 | LaptopLSPDEvent.cs | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_setManageActive` | 1 | LaptopLSPDEvent.cs | window/laptop/apps/lspd.js | Analysiert |
| `laptop_lspd_setSearchActive` | 1 | LaptopLSPDEvent.cs | window/laptop/apps/akte.js, window/laptop/apps/lspd.js | Analysiert |
| `laptop_setUserFractionID` | 1 | LaptopFIBEvent.cs | window/laptop/laptop.js | Analysiert |
| `laptop_special_setManageActive` | 1 | LaptopSpecialEvent.cs | window/laptop/apps/special.js | Analysiert |
| `laptop_special_setSPECIALOverview` | 1 | LaptopSpecialEvent.cs | window/laptop/apps/special.js | Analysiert |
| `laptop_special_setServiceActive` | 3 | LaptopSpecialEvent.cs | window/laptop/apps/special.js | Analysiert |
| `laptop_special_setStreifen` | 1 | LaptopStreifenEvent.cs | window/laptop/apps/special.js | Analysiert |
| `laptop_streifen_closeCreateModal` | 2 | LaptopStreifenEvent.cs | window/laptop/apps/streifen.js | Analysiert |
| `laptop_streifen_setData` | 8 | LaptopStreifenEvent.cs | window/laptop/apps/streifen.js | Analysiert |
| `laptop_support_setData` | 4 | LaptopSupportEvent.cs | window/smartphone/support.js | Analysiert |
| `laptop_vehicles_setlist` | 1 | LaptopVehiclesEvent.cs | window/laptop/apps/vehicles.js | Analysiert |
| `light_setAllLights` | 1 | LightControl.cs | lightcontrol/index.js | Analysiert |
| `light_setAllLightsDelayed` | 1 | LightControl.cs | lightcontrol/index.js | Analysiert |
| `light_setAllLightsForPlayer` | 1 | LightControl.cs | lightcontrol/index.js | Analysiert |
| `light_setSpecialLight` | 1 | LightControl.cs | lightcontrol/index.js | Analysiert |
| `login_failed` | 1 | LoginEvent.cs | window/login/index.js | Analysiert |
| `login_getUsername` | 1 | LoginEvent.cs | **kein Client-Handler** | Analysiert – **entfernt 12.12.2026 (tot)** |
| `menu_sendCommands` | 3 | MenuEvent.cs | **kein Client-Handler** | Analysiert |
| `minimap_set` | 2 | NewPlayer.cs, CharacterCreatorEvent.cs | cam/index.js | Analysiert |
| `mouse_disable` | 5 | CharacterHandler.cs, LoginEvent.cs, BarberEvent.cs … | **kein Client-Handler** | Analysiert |
| `mouse_enable` | 3 | YesNoEvent.cs, AtmEvent.cs, PersonalIDEvent.cs | **kein Client-Handler** | Analysiert |
| `mouse_set` | 66 | PressEEvent.cs, ItemTools.cs, MenuPlayerEvent.cs … | window/window.js | Analysiert |
| `moveSkyCamera` | 4 | LoginEvent.cs, CharacterCreatorEvent.cs | skycam/index.js | Analysiert |
| `nativeUI_sendData` | 9 | NativeUIGunsEvent.cs, NativeUIGeneralEvent.cs, NativeUITowedGarageEvent.cs … | window/nativeUI/index.js, window/quizfight/index.js | Analysiert |
| `notification_send` | 1 | Announce.cs | hud/notification/index.js | Analysiert |
| `paintball_lobby_updateList` | 1 | PaintballLobbyEvent.cs | window/paintballLobby/index.js | Analysiert |
| `paintball_update` | 2 | SaveThreads.cs, PaintballLobbyEvent.cs | hud/paintball/index.js | Analysiert |
| `ped_show` | 1 | PlayerConnected.cs | ped/index.js | Analysiert |
| `player_aShow` | 2 | PressF12Event.cs, PressF7Event.cs | player/player.js | Analysiert |
| `player_aduty` | 1 | PressF12Event.cs | keybind/index.js, player/index.js | Analysiert |
| `player_afreeze` | 1 | ChatEvent.cs | player/index.js | Analysiert |
| `player_blips` | 4 | PressF10Event.cs | player/index.js | Analysiert |
| `player_carried_start` | 1 | MenuPlayerEvent.cs | player/carry.js | Analysiert |
| `player_carried_stop` | 5 | PlayerDeath.cs, MenuPlayerEvent.cs, PressEEvent.cs | player/carry.js | Analysiert |
| `player_carry_start` | 1 | MenuPlayerEvent.cs | **kein Client-Handler** | Analysiert – **entfernt 12.12.2026 (tot)** |
| `player_carry_stop` | 5 | PlayerDeath.cs, MenuPlayerEvent.cs, PressEEvent.cs | **kein Client-Handler** | Analysiert |
| `player_destroyblips` | 4 | SaveThreads.cs | player/index.js | Analysiert |
| `player_drunk` | 2 | ItemDrink.cs, CharacterHandler.cs | player/player.js | Analysiert |
| `player_freeze` | 58 | ItemTools.cs, CharacterHandler.cs, NativeUIGeneralEvent.cs … | player/index.js | Analysiert |
| `player_freezePosition` | 4 | CharacterHandler.cs, FishingEvent.cs, PressEEvent.cs | player/index.js | Analysiert |
| `player_itemUse` | 31 | CharacterHandler.cs, NativeUIGeneralEvent.cs, ItemTools.cs … | player/player.js | Analysiert |
| `player_jobfreeze` | 4 | NativeUICarWashEvent.cs, JobEvent.cs | player/index.js | Analysiert |
| `player_actionLock` | – (neu 15.12.2026, DEALERSELL/ACTIONLOCK) | drug-dealer.ts, character/animation.ts (freeze), itemseller.ts, laboratory.ts, housing/storage.ts, vehicle-items.ts; gelöst auch bei E-Abbruch, Behandlung, Admin-Revive/Entfesseln, Charakter geladen | src/client/core/player-state.ts | Implementiert |
| `theft:findRoadside` | – (neu 15.12.2026, THEFTSPAWN) | src/server/vehicles/theft-spawns.ts (Anfrage Straßenrandpunkt, minDist/maxDist) | src/client/modules/theft-roadside.ts | Implementiert |
| `yesNo_evidence` | – (neu 15.12.2026, CRASH, Client→Server über yesno_function) | src/server/crime/evidence-transport.ts (Bestätigung Asservaten leeren/einlagern/Abgabe Humane Labs; expectCallback, Neuprüfung) | ui hud/YesNo.vue → client modules/hud.ts | Implementiert |
| `settings_tool` | – (neu 15.12.2026, SETTOOLS, Client→Server) | src/server/admin/settings-panel.ts (Werkzeug-Aktion → Admin-Befehl über handleChat, Werte serverseitig geprüft) | ui SettingsPanel.vue → client modules/settings-panel.ts | Implementiert |
| `settings_ranks_load` | – (neu 15.12.2026, RANKNAMES, Client→Server) | src/server/admin/settings-panel.ts (Ränge 0–12 einer Fraktion mit aktueller/eingebauter Bezeichnung → `settings_setRanks`; Recht /settings) | ui SettingsPanel.vue → client modules/settings-panel.ts | Implementiert |
| `settings_ranks_save` | – (neu 15.12.2026, RANKNAMES, Client→Server) | src/server/admin/settings-panel.ts → fraction/rank-names.ts saveRankNames (Rang, Länge, Zeichen geprüft; Transaktion; Admin-Log vorher/nachher) | ui SettingsPanel.vue → client modules/settings-panel.ts | Implementiert |
| `settings_setRanks` | – (neu 15.12.2026, RANKNAMES, Server→Client) | src/server/admin/settings-panel.ts | client modules/settings-panel.ts → SettingsPanel.setRanks | Implementiert |
| `player_loadData` | 1 | CharacterHandler.cs | player/player.js | Analysiert |
| `player_meleeHit` | 1 | PlayerMeleeEvents.cs | **kein Client-Handler** | Analysiert |
| `player_refresh` | 1 | PressPEvent.cs | player/index.js | Analysiert |
| `player_setCuffed` | 4 | MenuPlayerEvent.cs, ItemTools.cs, CharacterHandler.cs | player/index.js | Analysiert |
| `player_setDeath` | 8 | CharacterHandler.cs, ChatEvent.cs, ItemTools.cs … | player/index.js | Analysiert |
| `player_setEvent` | 2 | ChatEvent.cs | player/player.js | Analysiert |
| `player_setFraction` | 2 | SetFraction.cs, ChatEvent.cs | player/player.js | Analysiert |
| `player_setSmgKnockdown` | 5 | PlayerDeath.cs, PlayerOutgoingDamageEvents.cs, MenuPlayerEvent.cs | player/index.js | Analysiert |
| `player_setZombie` | 3 | PlayerDeath.cs, ChatEvent.cs, PlayerOutgoingDamageEvents.cs | player/player.js | Analysiert |
| `player_setwaypoint` | 5 | LaptopStreifenEvent.cs, ChatEvent.cs, LaptopEinsatzEvent.cs … | events/playerSetWaypointEvent.js | Analysiert |
| `player_startEffect` | 8 | ItemDrink.cs, CharacterHandler.cs, ItemRessource.cs … | player/player.js | Analysiert |
| `player_stopEffect` | 7 | ItemTools.cs, SaveThreads.cs, ItemRessource.cs | player/player.js | Analysiert |
| `player_syncHealth` | 1 | PlayerOutgoingDamageEvents.cs | **kein Client-Handler** | Analysiert |
| `player_training` | 3 | PressEEvent.cs | player/index.js | Analysiert |
| `player_uncuff` | 1 | ChatEvent.cs | **kein Client-Handler** | Analysiert |
| `player_undrunk` | 3 | ItemTools.cs, SaveThreads.cs, CharacterHandler.cs | player/player.js | Analysiert |
| `player_unfreezePosition` | 4 | CharacterHandler.cs, FishingEvent.cs, PressEEvent.cs | player/index.js | Analysiert |
| `player_weather` | 4 | ChatEvent.cs, PlayerConnected.cs, SaveThreads.cs | player/index.js | Analysiert |
| `player_working` | 26 | InventoryEvent.cs, PressEEvent.cs, SaveThreads.cs … | player/index.js | Analysiert |
| `progress_value` | 81 | ItemTools.cs, ItemRessource.cs, ItemConsumable.cs … | hud/progress/index.js | Analysiert |
| `progress_visible` | 146 | ItemTools.cs, ItemRessource.cs, ItemConsumable.cs … | hud/progress/index.js | Analysiert |
| `radar_disable` | 3 | LoginEvent.cs, YesNoEvent.cs | **kein Client-Handler** | Analysiert |
| `radar_enable` | 3 | LoginEvent.cs, BarberEvent.cs, CharacterCreatorEvent.cs | **kein Client-Handler** | Analysiert |
| `radio_setRadioName` | 1 | BoomboxEvent.cs | teamspeak/index.js | Analysiert |
| `roulette_allowBet` | 1 | SaveThreads.cs | window/roulette/index.js | Analysiert |
| `roulette_reset` | 1 | SaveThreads.cs | window/roulette/index.js | Analysiert |
| `roulette_setCurrentToken` | 1 | SaveThreads.cs | window/roulette/index.js | Analysiert |
| `roulette_setResult` | 1 | SaveThreads.cs | window/roulette/index.js | Analysiert |
| `roulette_stopBet` | 1 | SaveThreads.cs | window/roulette/index.js | Analysiert |
| `setVehicleSpeedCap` | 2 | SpeedCapScript.cs | vehicle/speedcapclient.js | Analysiert |
| `sirenStateChanged` | 1 | ToggleSiren.cs | vehicle/toggleSiren.js | Analysiert |
| `slots_setresult` | 1 | SlotsEvent.cs | window/slots/index.js | Analysiert |
| `smartphone_callAccepted` | 2 | SmartphoneCallEvent.cs | window/smartphone/call.js | Analysiert |
| `smartphone_callData` | 2 | SmartphoneCallEvent.cs | window/smartphone/call.js | Analysiert |
| `smartphone_createChat` | 1 | SmartphoneContactEvent.cs | window/smartphone/contact.js | Analysiert |
| `smartphone_destroycall` | 22 | InventoryEvent.cs, SmartphoneCallEvent.cs, CharacterHandler.cs … | window/smartphone/call.js | Analysiert |
| `smartphone_insertNewText` | 2 | SmartphoneSmsEvent.cs | window/smartphone/sms.js | Analysiert |
| `smartphone_noCall` | 3 | SmartphoneCallEvent.cs | window/smartphone/call.js | Analysiert |
| `smartphone_responseBankData` | 1 | SmartphoneBankEvent.cs | window/smartphone/banking.js | Analysiert |
| `smartphone_sendCallHistoryData` | 1 | SmartphoneCallHistoryEvent.cs | window/smartphone/history.js | Analysiert |
| `smartphone_sendNavigation` | 1 | SmartphoneNavigationEvent.cs | window/smartphone/navigation.js | Analysiert |
| `smartphone_sendVehicleNavigation` | 1 | SmartphoneNavigationEvent.cs | window/smartphone/navigation.js | Analysiert |
| `smartphone_setApps` | 1 | SmartphoneAppEvent.cs | window/smartphone/apps.js | Analysiert |
| `smartphone_setCalledPhonePerson` | 4 | SmartphoneCallEvent.cs | window/smartphone/call.js | Analysiert |
| `smartphone_setChat` | 1 | SmartphoneContactEvent.cs | window/smartphone/contact.js | Analysiert |
| `smartphone_setContacts` | 1 | SmartphoneContactEvent.cs | window/smartphone/contact.js | Analysiert |
| `smartphone_setNewsData` | 1 | SmartphoneLifeinvaderEvent.cs | window/smartphone/lifeinvader.js | Analysiert |
| `smartphone_setProfil` | 1 | SmartphoneProfilEvent.cs | window/smartphone/profil.js | Analysiert |
| `smartphone_setSMSData` | 2 | SmartphoneSmsEvent.cs | window/smartphone/sms.js | Analysiert |
| `smartphone_setSMSMenuData` | 1 | SmartphoneSmsEvent.cs | window/smartphone/sms.js | Analysiert |
| `smartphone_setSettings` | 2 | SmartphoneSettingsEvent.cs | window/smartphone/settings.js | Analysiert |
| `smartphone_setTaxiData` | 1 | SmartphoneTaxiEvent.cs | window/smartphone/taxi.js | Analysiert |
| `smartphone_setTaxiDriverData` | 1 | SmartphoneServiceEvent.cs | window/smartphone/service.js | Analysiert |
| `smartphone_setWallpaper` | 1 | SmartphoneSettingsEvent.cs | window/smartphone/settings.js | Analysiert |
| `smartphone_startCallMenu` | 2 | SmartphoneCallEvent.cs | window/smartphone/call.js | Analysiert |
| `sound_play` | 36 | SmartphoneCallEvent.cs, SmartphoneServiceEvent.cs, ChatEvent.cs … | hud/sound/index.js | Analysiert |
| `sound_stop` | 16 | SmartphoneCallEvent.cs, InventoryEvent.cs, ChatEvent.cs … | hud/sound/index.js | Analysiert |
| `speedCamera_setCameraData` | 1 | SpeedCamera.cs | vehicle/speedCamera.js | Analysiert |
| `speedCamera_setFlash` | 1 | SpeedCameraEvent.cs | vehicle/speedCamera.js | Analysiert |
| `stats_setDailyTime` | 1 | CharacterHandler.cs | hud/stats/index.js | Analysiert |
| `stats_setFunk` | 16 | FunkEvent.cs, InventoryEvent.cs, PlayerDeath.cs … | hud/stats/index.js | Analysiert |
| `stats_setHealthLevel` | 4 | ItemDrink.cs, ItemEat.cs, SaveThreads.cs … | hud/stats/index.js | Analysiert |
| `stats_setMoney` | 2 | CharacterHandler.cs | hud/stats/index.js | Analysiert |
| `stats_setTrainingLevel` | 3 | SaveThreads.cs, CharacterHandler.cs, PressEEvent.cs | hud/stats/index.js | Analysiert |
| `stats_setVisible` | 3 | YesNoEvent.cs, LoginEvent.cs, CharacterCreatorEvent.cs | hud/stats/index.js | Analysiert |
| `stats_voiceRange` | 6 | PressYEvent.cs, MenuPlayerEvent.cs | hud/stats/index.js | Analysiert |
| `switch_noclip_state` | 2 | NoclipEvent.cs | noclip/index.js | Analysiert |
| `switch_weapon` | 10 | PaintballLobbyEvent.cs, PlayerSwitchWeapon.cs, PlayerOutgoingDamageEvents.cs … | player/index.js | Analysiert |
| `switch_weapon_duty` | 3 | ChatEvent.cs, NativeUIGeneralEvent.cs | player/index.js | Analysiert |
| `switch_weapon_specialduty` | 1 | NativeUIGeneralEvent.cs | player/index.js | Analysiert |
| `szenario_cap_hide` | 2 | SzenarioCapUpdate.cs | hud/szenarioCap/index.js | Analysiert |
| `szenario_cap_update` | 1 | SzenarioCapUpdate.cs | hud/szenarioCap/index.js | Analysiert |
| `tuning_close` | 2 | TuningEvent.cs | window/tuning/index.js | Analysiert |
| `tuning_setPart` | 2 | TuningEvent.cs | window/tuning/index.js | Analysiert |
| `updatePlayerTraining` | 3 | SaveThreads.cs, CharacterHandler.cs, PressEEvent.cs | player/index.js | Analysiert |
| `vehEject_fix` | 1 | EjectEvent.cs | window/eject/index.js | Analysiert |
| `veh_fix` | 2 | ItemConsumable.cs | vehicle/sync.js | Analysiert |
| `veh_setDoor` | 8 | MenuInVehicleEvent.cs, MenuVehicleEvent.cs | vehicle/sync.js | Analysiert |
| `veh_stopAlarm` | 1 | ItemTools.cs | vehicle/sync.js | Analysiert |
| `veh_sync_set_windowState` | 1 | MenuInVehicleEvent.cs | **kein Client-Handler** | Analysiert |
| `vehicleGui_changeDoor` | 8 | MenuInVehicleEvent.cs, PressLEvent.cs, MenuVehicleEvent.cs | hud/vehicleGui/index.js | Analysiert |
| `vehicleGui_changeMotor` | 4 | MenuInVehicleEvent.cs, VehicleGuiEvent.cs, VehicleShopEvent.cs … | hud/vehicleGui/index.js | Analysiert |
| `vehicleGui_enterVehicle` | 1 | PlayerEnterVehicle.cs | hud/vehicleGui/index.js | Analysiert |
| `vehicleGui_exitVehicle` | 1 | PlayerExitVehicle.cs | hud/vehicleGui/index.js | Analysiert |
| `vehicleGui_setVehicleData` | 1 | VehicleGuiEvent.cs | hud/vehicleGui/index.js | Analysiert |
| `vehicle_explosion` | 1 | ChatEvent.cs | vehicle/sync.js | Analysiert |
| `vehsync_clean` | 1 | NativeUICarWashEvent.cs | **kein Client-Handler** | Analysiert |
| `vehsync_tryfreeze` | 1 | PlayerExitVehicle.cs | vehicle/sync.js | Analysiert |
| `vehsync_unfreeze` | 1 | PlayerEnterVehicle.cs | vehicle/sync.js | Analysiert |
| `window_close` | 77 | NativeUIGunsEvent.cs, NativeUICreateGunEvent.cs, NativeUICityhallEvent.cs … | window/window.js | Analysiert |
| `window_force` | 25 | NativeUIWaretyEvent.cs, CharacterHandler.cs, LoginEvent.cs … | window/window.js | Analysiert |
| `window_open` | 1 | LoginEvent.cs | **kein Client-Handler** | Analysiert |
| `window_show` | 82 | PressEEvent.cs, ItemRessource.cs, ItemTools.cs … | window/window.js | Analysiert |
| `window_showExtra` | 1 | PressEEvent.cs | window/window.js | Analysiert |
| `yaca:setAlive` | 2 | CharacterHandler.cs | **kein Client-Handler** | Analysiert – **entfernt 12.12.2026 (tot)** |
| `yaca:synclips` | 1 | YacaVoiceServer.cs | **kein Client-Handler** | Analysiert |

## 6. UI → Client (mp.trigger) – vollständige Liste

| Trigger | UI-Komponente(n) | Client-Handler | FiveM-Ziel | Status |
|---|---|---|---|---|
| `CharacterClothMenuEvent_Change` | CharacterClothMenu.vue | window/characterClothMenu/index.js | RegisterNUICallback | Analysiert |
| `CreateCompanyEvent_create` | CreateCompany.vue | window/business/index.js | RegisterNUICallback | Analysiert |
| `ammo_minigame_result` | AmmoMinigame.vue | window/ammoMinigame/index.js | RegisterNUICallback | Analysiert |
| `amount_triggerEvent` | Amount.vue | window/amount/index.js | RegisterNUICallback | Analysiert |
| `animation_bindkey` | Animation.vue | window/animation/index.js | RegisterNUICallback | Analysiert |
| `animation_playAnim` | Animation.vue | window/animation/index.js | RegisterNUICallback | Analysiert |
| `animation_request` | Animation.vue | window/animation/index.js | RegisterNUICallback | Analysiert |
| `atm_deposit` | Atm.vue | window/atm/index.js | RegisterNUICallback | Analysiert |
| `atm_transfer` | Atm.vue | window/atm/index.js | RegisterNUICallback | Analysiert |
| `atm_withdraw` | Atm.vue | window/atm/index.js | RegisterNUICallback | Analysiert |
| `barber_complete` | Barber.vue | window/barber/index.js | RegisterNUICallback | Analysiert |
| `barber_setHairColor` | Barber.vue | window/barber/index.js | RegisterNUICallback | Analysiert |
| `barber_showHair` | Barber.vue | window/barber/index.js | RegisterNUICallback | Analysiert |
| `barber_showHairColor` | Barber.vue | window/barber/index.js | RegisterNUICallback | Analysiert |
| `barber_showHeadOverlay` | Barber.vue | window/barber/index.js | RegisterNUICallback | Analysiert |
| `basement_enter` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `boombox_leftSender` | Boombox.vue | window/boombox/index.js | RegisterNUICallback | Analysiert |
| `boombox_pause` | Boombox.vue | window/boombox/index.js | RegisterNUICallback | Analysiert |
| `boombox_play` | Boombox.vue | window/boombox/index.js | RegisterNUICallback | Analysiert |
| `boombox_rightSender` | Boombox.vue | window/boombox/index.js | RegisterNUICallback | Analysiert |
| `broker_accept` | Broker.vue | window/broker/index.js | RegisterNUICallback | Analysiert |
| `broker_acceptHouseState` | Broker.vue | window/broker/index.js | RegisterNUICallback | Analysiert |
| `broker_accept_first` | Broker.vue | window/broker/index.js | RegisterNUICallback | Analysiert |
| `broker_accept_second` | Broker.vue | window/broker/index.js | RegisterNUICallback | Analysiert |
| `broker_request` | Broker.vue | window/broker/index.js | RegisterNUICallback | Analysiert |
| `broker_sellState` | Broker.vue | window/broker/index.js | RegisterNUICallback | Analysiert |
| `businessControl_buyBarber` | BusinessControl.vue | window/businessControl/index.js | RegisterNUICallback | Analysiert |
| `businessControl_buyFuelstation` | BusinessControl.vue | window/businessControl/index.js | RegisterNUICallback | Analysiert |
| `businessControl_buyOil` | BusinessControl.vue | window/businessControl/index.js | RegisterNUICallback | Analysiert |
| `businessControl_buyStore` | BusinessControl.vue | window/businessControl/index.js | RegisterNUICallback | Analysiert |
| `businessControl_buyTattoo` | BusinessControl.vue | window/businessControl/index.js | RegisterNUICallback | Analysiert |
| `businessControl_buyTuning` | BusinessControl.vue | window/businessControl/index.js | RegisterNUICallback | Analysiert |
| `businessControl_update` | BusinessControl.vue | window/businessControl/index.js | RegisterNUICallback | Analysiert |
| `businessbank_deposit` | Fractionbank.vue | window/fractionbank/index.js | RegisterNUICallback | Analysiert |
| `businessbank_withdraw` | Fractionbank.vue | window/fractionbank/index.js | RegisterNUICallback | Analysiert |
| `cam_setpos` | InformationText.vue | cam/index.js | RegisterNUICallback | Analysiert |
| `carplates_changePlate` | Carplates.vue | window/carplates/index.js | RegisterNUICallback | Analysiert |
| `carplates_checkPlate` | Carplates.vue | window/carplates/index.js | RegisterNUICallback | Analysiert |
| `carplates_sendPlateRequest` | Carplates.vue | window/carplates/index.js | RegisterNUICallback | Analysiert |
| `carshop_buycar` | Vehicleshop.vue | window/vehicleshop/index.js | RegisterNUICallback | Analysiert |
| `carshop_buycarBusiness` | Vehicleshop.vue | window/vehicleshop/index.js | RegisterNUICallback | Analysiert |
| `carshop_buycarFraction` | Vehicleshop.vue | window/vehicleshop/index.js | RegisterNUICallback | Analysiert |
| `carshop_close` | Vehicleshop.vue | window/vehicleshop/index.js | RegisterNUICallback | Analysiert |
| `carshop_left` | Vehicleshop.vue | window/vehicleshop/index.js | RegisterNUICallback | Analysiert |
| `carshop_right` | Vehicleshop.vue | window/vehicleshop/index.js | RegisterNUICallback | Analysiert |
| `carshop_tryVeh` | Vehicleshop.vue | window/vehicleshop/index.js | RegisterNUICallback | Analysiert |
| `character_setskin` | Barber.vue, ClothChange.vue, ClothShop.vue … | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `character_setskin_other` | Tattoostudio.vue | window/tattoo/index.js | RegisterNUICallback | Analysiert |
| `charselect_gender` | CharSelect.vue | window/charselect/index.js | RegisterNUICallback | Analysiert |
| `charselect_setcloth` | CharSelect.vue | window/charselect/index.js | RegisterNUICallback | Analysiert |
| `charselect_skin` | CharSelect.vue | window/charselect/index.js | RegisterNUICallback | Analysiert |
| `chat_historyNext` | Chat.vue | window/chat/index.js | RegisterNUICallback | Analysiert |
| `chat_historyPrev` | Chat.vue | window/chat/index.js | RegisterNUICallback | Analysiert |
| `chat_sendText` | CharacterClothMenu.vue, Chat.vue | window/chat/index.js | RegisterNUICallback | Analysiert |
| `chat_value` | Hud.vue | player/player.js | RegisterNUICallback | Analysiert |
| `civilduty_submit` | CivildutyName.vue | hud/civilduty/index.js | RegisterNUICallback | Analysiert |
| `cloth` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `clothChange_requestData` | ClothChange.vue | window/clothChange/index.js | RegisterNUICallback | Analysiert |
| `clothChange_saveOutfit` | ClothChange.vue | window/clothChange/index.js | RegisterNUICallback | Analysiert |
| `clothChange_setOutfit` | ClothChange.vue | window/clothChange/index.js | RegisterNUICallback | Analysiert |
| `clothChange_showCloth` | ClothChange.vue | window/clothChange/index.js | RegisterNUICallback | Analysiert |
| `clothChange_showClothAccessiore` | ClothChange.vue | window/clothChange/index.js | RegisterNUICallback | Analysiert |
| `clothChange_wearCloth` | ClothChange.vue | window/clothChange/index.js | RegisterNUICallback | Analysiert |
| `clothChange_wearClothAccessiore` | ClothChange.vue | window/clothChange/index.js | RegisterNUICallback | Analysiert |
| `clothShop_buy` | ClothShop.vue | window/clothShop/index.js | RegisterNUICallback | Analysiert |
| `clothShop_requestClothItem` | ClothShop.vue | window/clothShop/index.js | RegisterNUICallback | Analysiert |
| `clothShop_requestOutfits` | ClothChange.vue | window/clothChange/index.js | RegisterNUICallback | Analysiert |
| `clothShop_showAccessoire` | ClothShop.vue | window/clothShop/index.js | RegisterNUICallback | Analysiert |
| `clothShop_showBody` | ClothChange.vue, ClothShop.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `clothShop_showCloth` | ClothShop.vue | window/clothShop/index.js | RegisterNUICallback | Analysiert |
| `clothShop_unshowBody` | ClothChange.vue, ClothShop.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `coloredHeadlights_set` | ColoredHeadlights.vue | window/colorHeadlights/index.js | RegisterNUICallback | Analysiert |
| `coloredHeadlights_show` | ColoredHeadlights.vue | window/colorHeadlights/index.js | RegisterNUICallback | Analysiert |
| `complete_intro` | InformationText.vue | cam/index.js | RegisterNUICallback | Analysiert |
| `createChar_complete` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `createChar_exit` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `createChar_leftCam` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `createChar_requestGender` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `createChar_rightCam` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `createChar_sendNewData` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `createChar_setCloth` | Barber.vue, index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `createChar_setEye` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `createChar_setFace` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `createChar_setHaircolor` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `createChar_setHeadOverlay` | Barber.vue, index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `createChar_setParents` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `eject_player` | Eject.vue | window/eject/index.js | RegisterNUICallback | Analysiert |
| `eject_requestVehType` | Eject.vue | window/eject/index.js | RegisterNUICallback | Analysiert |
| `face` | index.js | window/createChar/index.js | RegisterNUICallback | Analysiert |
| `fractionbank_deposit` | Fractionbank.vue | window/fractionbank/index.js | RegisterNUICallback | Analysiert |
| `fractionbank_withdraw` | Fractionbank.vue | window/fractionbank/index.js | RegisterNUICallback | Analysiert |
| `fuelstation_pay` | Fuelstation.vue | window/fuelstation/index.js | RegisterNUICallback | Analysiert |
| `funk_changePushToTalk` | Funk.vue | window/funk/index.js | RegisterNUICallback | Analysiert |
| `funk_requestData` | Funk.vue | window/funk/index.js | RegisterNUICallback | Analysiert |
| `funk_setFunkKanal` | Funk.vue | window/funk/index.js | RegisterNUICallback | Analysiert |
| `funk_setFunkOffline` | Funk.vue | window/funk/index.js | RegisterNUICallback | Analysiert |
| `garage_getVehicle` | Garage.vue | window/garage/index.js | RegisterNUICallback | Analysiert |
| `garage_parkVehicle` | Garage.vue | window/garage/index.js | RegisterNUICallback | Analysiert |
| `garage_requestGarageData` | Garage.vue | window/garage/index.js | RegisterNUICallback | Analysiert |
| `giveMoney_sendMoney` | GiveMoney.vue | hud/giveMoney/index.js | RegisterNUICallback | Analysiert |
| `house_buyBase` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `house_buyHouse` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `house_changelock` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `house_enter` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `house_kickrenter` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `house_rent` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `house_setRent` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `house_showGarage` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `house_takeRent` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `house_unrent` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `house_updateBasement` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `house_updateGarage` | House.vue | window/house/index.js | RegisterNUICallback | Analysiert |
| `hud_allow_windows` | Progressbar.vue | window/window.js | RegisterNUICallback | Analysiert |
| `hud_close` | Chat.vue, CivildutyLeave.vue, CivildutyName.vue … | window/window.js | RegisterNUICallback | Analysiert |
| `hud_disallow_windows` | Progressbar.vue | window/window.js | RegisterNUICallback | Analysiert |
| `inventory_dropItem` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `inventory_dropItem_other` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `inventory_dropgun` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `inventory_giveItem` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `inventory_moveItem` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `inventory_open_clothMenu` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `inventory_open_keymenu` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `inventory_packgun` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `inventory_removeGuns` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `inventory_showLicense` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `inventory_showPerso` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `inventory_useItem` | Inventory.vue | window/inventory/index.js | RegisterNUICallback | Analysiert |
| `keySystem_dropKey` | KeySystem.vue | window/keySystem/index.js | RegisterNUICallback | Analysiert |
| `keySystem_giveKey` | KeySystem.vue | window/keySystem/index.js | RegisterNUICallback | Analysiert |
| `laptop_${this.eventPrefix}_einsatzActive` | EINSATZ.vue | (Template) | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_` | GOVERMENT.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_acceptRequest` | GOVERMENT.vue | window/laptop/apps/goverment.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_addMember` | GOVERMENT.vue | window/laptop/apps/goverment.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_announceZone` | GOVERMENT.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_cancelZone` | GOVERMENT.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_downrank` | GOVERMENT.vue | window/laptop/apps/goverment.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_extendLicenseBan` | GOVERMENT.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_extra_` | GOVERMENT.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_getZones` | GOVERMENT.vue | window/laptop/apps/goverment.js, window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_giveCrime` | GOVERMENT.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_gtf` | GOVERMENT.vue | window/laptop/apps/goverment.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_homeActive` | GOVERMENT.vue | window/laptop/apps/goverment.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_kick` | GOVERMENT.vue | window/laptop/apps/goverment.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_manageActive` | GOVERMENT.vue | window/laptop/apps/goverment.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_removeCrime` | GOVERMENT.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_removeLicense` | GOVERMENT.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_removeRequest` | GOVERMENT.vue | window/laptop/apps/goverment.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_requestParagraph` | GOVERMENT.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_requestVehicleData` | GOVERMENT.vue | window/laptop/apps/goverment.js, window/laptop/apps/kennzeichen.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_saveDetails` | GOVERMENT.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_searchPlayer` | GOVERMENT.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_sendMessage` | GOVERMENT.vue | window/laptop/apps/goverment.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_sendNotification` | GOVERMENT.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_streifenActive` | GOVERMENT.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_streifen_addMember` | GOVERMENT.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_streifen_anforderung` | GOVERMENT.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_streifen_create` | GOVERMENT.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_streifen_delete` | GOVERMENT.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_streifen_orten` | GOVERMENT.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_streifen_removeMember` | GOVERMENT.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_streifen_setStatus` | GOVERMENT.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_streifen_update` | GOVERMENT.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_GOVERMENT_uprank` | GOVERMENT.vue | window/laptop/apps/goverment.js | RegisterNUICallback | Analysiert |
| `laptop_army_` | ARMY.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_army_acceptRequest` | ARMY.vue | window/laptop/apps/army.js | RegisterNUICallback | Analysiert |
| `laptop_army_addMember` | ARMY.vue | window/laptop/apps/army.js | RegisterNUICallback | Analysiert |
| `laptop_army_announceZone` | ARMY.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_army_cancelZone` | ARMY.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_army_downrank` | ARMY.vue | window/laptop/apps/army.js | RegisterNUICallback | Analysiert |
| `laptop_army_extendLicenseBan` | ARMY.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_army_extra_` | ARMY.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_army_getZones` | ARMY.vue | window/laptop/apps/army.js, window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_army_giveCrime` | ARMY.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_army_gtf` | ARMY.vue | window/laptop/apps/army.js | RegisterNUICallback | Analysiert |
| `laptop_army_homeActive` | ARMY.vue | window/laptop/apps/army.js | RegisterNUICallback | Analysiert |
| `laptop_army_kick` | ARMY.vue | window/laptop/apps/army.js | RegisterNUICallback | Analysiert |
| `laptop_army_manageActive` | ARMY.vue | window/laptop/apps/army.js | RegisterNUICallback | Analysiert |
| `laptop_army_removeCrime` | ARMY.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_army_removeLicense` | ARMY.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_army_removeRequest` | ARMY.vue | window/laptop/apps/army.js | RegisterNUICallback | Analysiert |
| `laptop_army_requestParagraph` | ARMY.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_army_requestVehicleData` | ARMY.vue | window/laptop/apps/army.js, window/laptop/apps/kennzeichen.js | RegisterNUICallback | Analysiert |
| `laptop_army_saveDetails` | ARMY.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_army_searchPlayer` | ARMY.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_army_sendMessage` | ARMY.vue | window/laptop/apps/army.js | RegisterNUICallback | Analysiert |
| `laptop_army_sendNotification` | ARMY.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_army_streifenActive` | ARMY.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_army_streifen_addMember` | ARMY.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_army_streifen_anforderung` | ARMY.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_army_streifen_create` | ARMY.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_army_streifen_delete` | ARMY.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_army_streifen_orten` | ARMY.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_army_streifen_removeMember` | ARMY.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_army_streifen_setStatus` | ARMY.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_army_streifen_update` | ARMY.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_army_uprank` | ARMY.vue | window/laptop/apps/army.js | RegisterNUICallback | Analysiert |
| `laptop_company_` | COMPANY.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_company_addMember` | COMPANY.vue | window/laptop/apps/business.js | RegisterNUICallback | Analysiert |
| `laptop_company_downrank` | COMPANY.vue | window/laptop/apps/business.js | RegisterNUICallback | Analysiert |
| `laptop_company_homeActive` | COMPANY.vue | window/laptop/apps/business.js | RegisterNUICallback | Analysiert |
| `laptop_company_kick` | COMPANY.vue | window/laptop/apps/business.js | RegisterNUICallback | Analysiert |
| `laptop_company_uprank` | COMPANY.vue | window/laptop/apps/business.js | RegisterNUICallback | Analysiert |
| `laptop_darknet_` | DARKNET.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_darknet_addMember` | DARKNET.vue | window/laptop/apps/darknet.js | RegisterNUICallback | Analysiert |
| `laptop_darknet_downrank` | DARKNET.vue | window/laptop/apps/darknet.js | RegisterNUICallback | Analysiert |
| `laptop_darknet_fmedic` | DARKNET.vue | window/laptop/apps/darknet.js | RegisterNUICallback | Analysiert |
| `laptop_darknet_homeActive` | DARKNET.vue | window/laptop/apps/darknet.js | RegisterNUICallback | Analysiert |
| `laptop_darknet_kick` | DARKNET.vue | window/laptop/apps/darknet.js | RegisterNUICallback | Analysiert |
| `laptop_darknet_uprank` | DARKNET.vue | window/laptop/apps/darknet.js | RegisterNUICallback | Analysiert |
| `laptop_driving_` | DRIVING.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_driving_acceptRequest` | DRIVING.vue | window/laptop/apps/driving.js | RegisterNUICallback | Analysiert |
| `laptop_driving_addMember` | DRIVING.vue | window/laptop/apps/driving.js | RegisterNUICallback | Analysiert |
| `laptop_driving_downrank` | DRIVING.vue | window/laptop/apps/driving.js | RegisterNUICallback | Analysiert |
| `laptop_driving_givelicense` | DRIVING.vue | window/laptop/apps/driving.js | RegisterNUICallback | Analysiert |
| `laptop_driving_homeActive` | DRIVING.vue | window/laptop/apps/driving.js | RegisterNUICallback | Analysiert |
| `laptop_driving_kick` | DRIVING.vue | window/laptop/apps/driving.js | RegisterNUICallback | Analysiert |
| `laptop_driving_manageActive` | DRIVING.vue | window/laptop/apps/driving.js | RegisterNUICallback | Analysiert |
| `laptop_driving_sendNotification` | DRIVING.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_driving_streifenActive` | DRIVING.vue | window/laptop/apps/driving.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_driving_streifen_addMember` | DRIVING.vue | window/laptop/apps/driving.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_driving_streifen_anforderung` | DRIVING.vue | window/laptop/apps/driving.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_driving_streifen_create` | DRIVING.vue | window/laptop/apps/driving.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_driving_streifen_delete` | DRIVING.vue | window/laptop/apps/driving.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_driving_streifen_orten` | DRIVING.vue | window/laptop/apps/driving.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_driving_streifen_removeMember` | DRIVING.vue | window/laptop/apps/driving.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_driving_streifen_setStatus` | DRIVING.vue | window/laptop/apps/driving.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_driving_streifen_update` | DRIVING.vue | window/laptop/apps/driving.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_driving_uprank` | DRIVING.vue | window/laptop/apps/driving.js | RegisterNUICallback | Analysiert |
| `laptop_email_` | EMAIL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_email_deleteEmail` | EMAIL.vue | window/laptop/apps/email.js | RegisterNUICallback | Analysiert |
| `laptop_email_markRead` | EMAIL.vue | window/laptop/apps/email.js | RegisterNUICallback | Analysiert |
| `laptop_email_payFine` | EMAIL.vue | window/laptop/apps/email.js | RegisterNUICallback | Analysiert |
| `laptop_fib_` | FIB.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_fib_acceptRequest` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_addMember` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_announceZone` | FIB.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_fib_cancelZone` | FIB.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_fib_civilduty` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_downrank` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_extendLicenseBan` | FIB.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_fib_extra_` | FIB.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_fib_fibhomeActive` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_fmedic` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_getSuspend` | ARMY.vue, DRIVING.vue, FIB.vue … | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_getZones` | FIB.vue | window/laptop/apps/fib.js, window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_fib_giveCrime` | FIB.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_fib_gtf` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_kick` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_locatePlayer` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_removeCrime` | FIB.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_fib_removeLicense` | FIB.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_fib_removeRequest` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_requestParagraph` | FIB.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_fib_requestVehicleData` | FIB.vue | window/laptop/apps/fib.js, window/laptop/apps/kennzeichen.js | RegisterNUICallback | Analysiert |
| `laptop_fib_saveDetails` | FIB.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_fib_searchPlayer` | FIB.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_fib_sendNotification` | FIB.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_fib_servicesActive` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_setSuspend` | ARMY.vue, DRIVING.vue, FIB.vue … | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_fib_streifenActive` | FIB.vue | window/laptop/apps/fib.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_fib_streifen_addMember` | FIB.vue | window/laptop/apps/fib.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_fib_streifen_anforderung` | FIB.vue | window/laptop/apps/fib.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_fib_streifen_create` | FIB.vue | window/laptop/apps/fib.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_fib_streifen_delete` | FIB.vue | window/laptop/apps/fib.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_fib_streifen_orten` | FIB.vue | window/laptop/apps/fib.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_fib_streifen_removeMember` | FIB.vue | window/laptop/apps/fib.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_fib_streifen_setStatus` | FIB.vue | window/laptop/apps/fib.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_fib_streifen_update` | FIB.vue | window/laptop/apps/fib.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_fib_uprank` | FIB.vue | window/laptop/apps/fib.js | RegisterNUICallback | Analysiert |
| `laptop_getUserFractionID` | ARMY.vue, DRIVING.vue, FIB.vue … | window/laptop/laptop.js | RegisterNUICallback | Analysiert |
| `laptop_gifts_` | GIFTS.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_gifts_createCode` | GIFTS.vue | window/laptop/apps/gifts.js | RegisterNUICallback | Analysiert |
| `laptop_gifts_load` | GIFTS.vue | window/laptop/apps/gifts.js | RegisterNUICallback | Analysiert |
| `laptop_lsc_` | LSC.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_lsc_addMember` | LSC.vue | window/laptop/apps/lsc.js | RegisterNUICallback | Analysiert |
| `laptop_lsc_downrank` | LSC.vue | window/laptop/apps/lsc.js | RegisterNUICallback | Analysiert |
| `laptop_lsc_homeActive` | LSC.vue | window/laptop/apps/lsc.js | RegisterNUICallback | Analysiert |
| `laptop_lsc_kick` | LSC.vue | window/laptop/apps/lsc.js | RegisterNUICallback | Analysiert |
| `laptop_lsc_removeRequest` | LSC.vue | window/laptop/apps/lsc.js | RegisterNUICallback | Analysiert |
| `laptop_lsc_uprank` | LSC.vue | window/laptop/apps/lsc.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_` | LSMC.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_lsmc_acceptRequest` | LSMC.vue | window/laptop/apps/lsmc.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_addEHK` | LSMC.vue | window/laptop/apps/lsmc.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_addMember` | LSMC.vue | window/laptop/apps/lsmc.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_downrank` | LSMC.vue | window/laptop/apps/lsmc.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_homeActive` | LSMC.vue | window/laptop/apps/lsmc.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_kick` | LSMC.vue | window/laptop/apps/lsmc.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_manageActive` | LSMC.vue | window/laptop/apps/lsmc.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_removeRequest` | LSMC.vue | window/laptop/apps/lsmc.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_sendNotification` | LSMC.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_streifenActive` | LSMC.vue | window/laptop/apps/lsmc.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_streifen_addMember` | LSMC.vue | window/laptop/apps/lsmc.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_streifen_anforderung` | LSMC.vue | window/laptop/apps/lsmc.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_streifen_create` | LSMC.vue | window/laptop/apps/lsmc.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_streifen_delete` | LSMC.vue | window/laptop/apps/lsmc.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_streifen_orten` | LSMC.vue | window/laptop/apps/lsmc.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_streifen_removeMember` | LSMC.vue | window/laptop/apps/lsmc.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_streifen_setStatus` | LSMC.vue | window/laptop/apps/lsmc.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_streifen_update` | LSMC.vue | window/laptop/apps/lsmc.js, window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lsmc_uprank` | LSMC.vue | window/laptop/apps/lsmc.js | RegisterNUICallback | Analysiert |
| `laptop_lsmv_removeRequest` | DRIVING.vue | window/laptop/apps/driving.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_` | LSPD.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_lspd_acceptRequest` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_addMember` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_announceZone` | LSPD.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_cancelZone` | LSPD.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_downrank` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_extendLicenseBan` | LSPD.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_extra_` | LSPD.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_lspd_fmedic` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_getZones` | LSPD.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_giveCrime` | LSPD.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_gtf` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_homeActive` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_kick` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_manageActive` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_navigate` | FIB.vue, LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_removeCrime` | LSPD.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_removeLicense` | LSPD.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_removeRequest` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_requestParagraph` | LSPD.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_requestVehicleData` | LSPD.vue | window/laptop/apps/kennzeichen.js, window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_saveDetails` | LSPD.vue | window/laptop/apps/akte.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_searchActive` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_sendMessage` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_sendNotification` | LSPD.vue | window/laptop/apps/rundmeldung.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_streifenActive` | LSPD.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_streifen_addMember` | LSPD.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_streifen_anforderung` | LSPD.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_streifen_create` | LSPD.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_streifen_delete` | LSPD.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_streifen_orten` | LSPD.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_streifen_removeMember` | LSPD.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_streifen_setStatus` | LSPD.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_streifen_update` | LSPD.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_lspd_uprank` | LSPD.vue | window/laptop/apps/lspd.js | RegisterNUICallback | Analysiert |
| `laptop_navigate` | ARMY.vue, DRIVING.vue, GOVERMENT.vue … | window/laptop/laptop.js | RegisterNUICallback | Analysiert |
| `laptop_special_` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_acceptRequest` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_addMember` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_downrank` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_einsatzActive` | SPECIAL.vue | window/laptop/apps/einsatz.js, window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_extra_` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_fmedic` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_giveCrime` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_gtf` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_homeActive` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_kick` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_navigate` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_removeCrime` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_removeLicense` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_removeRequest` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_requestParagraph` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_requestVehicleData` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_saveDetails` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_sendMessage` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_sendNotification` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_special_servicesActive` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_streifenActive` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_streifen_addMember` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_streifen_anforderung` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_streifen_create` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_streifen_delete` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_streifen_orten` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_streifen_removeMember` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_streifen_setStatus` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_streifen_update` | SPECIAL.vue | window/laptop/apps/special.js | RegisterNUICallback | Analysiert |
| `laptop_special_uprank` | SPECIAL.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_streifen_addMember` | STREIFEN.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_streifen_anforderung` | STREIFEN.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_streifen_create` | STREIFEN.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_streifen_delete` | STREIFEN.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_streifen_homeActive` | STREIFEN.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_streifen_orten` | STREIFEN.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_streifen_removeMember` | STREIFEN.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_streifen_setStatus` | STREIFEN.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_streifen_update` | STREIFEN.vue | window/laptop/apps/streifen.js | RegisterNUICallback | Analysiert |
| `laptop_support_` | SUPPORT.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_support_acceptTicket` | SUPPORT.vue | window/smartphone/support.js | RegisterNUICallback | Analysiert |
| `laptop_support_ban` | SUPPORT.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_support_chat` | SUPPORT.vue | window/smartphone/support.js | RegisterNUICallback | Analysiert |
| `laptop_support_kick` | SUPPORT.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_support_removeTicket` | SUPPORT.vue | window/smartphone/support.js | RegisterNUICallback | Analysiert |
| `laptop_support_revive` | SUPPORT.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_support_teleport` | SUPPORT.vue | window/smartphone/support.js | RegisterNUICallback | Analysiert |
| `laptop_support_teleport_player` | SUPPORT.vue | window/smartphone/support.js | RegisterNUICallback | Analysiert |
| `laptop_support_teleport_player_to_me` | SUPPORT.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_support_toggle_chat` | SUPPORT.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `laptop_vehicles_getlist` | VEHICLES.vue | window/laptop/apps/vehicles.js | RegisterNUICallback | Analysiert |
| `lifeinvader_sendText` | Lifeinvader.vue | window/lifeinvader/index.js | RegisterNUICallback | Analysiert |
| `login_kick` | Login.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `login_select` | CharSelect.vue | window/login/index.js | RegisterNUICallback | Analysiert |
| `login_sendInformation` | Login.vue | window/login/index.js | RegisterNUICallback | Analysiert |
| `menu_sendCMD` | XMenu.vue | window/x-menu/index.js | RegisterNUICallback | Analysiert |
| `mouse_set` | Amount.vue, Animation.vue, Atm.vue … | window/window.js | RegisterNUICallback | Analysiert |
| `nativeUI_command` | NativeUI.vue | window/nativeUI/index.js | RegisterNUICallback | Analysiert |
| `nativeUI_command_extra` | NativeUI.vue | window/nativeUI/index.js | RegisterNUICallback | Analysiert |
| `nativeUI_debug_click` | NativeUI.vue | window/nativeUI/index.js | RegisterNUICallback | Analysiert |
| `neon_reset` | NeonWindow.vue | window/neonWindow/index.js | RegisterNUICallback | Analysiert |
| `neon_set` | NeonWindow.vue | window/neonWindow/index.js | RegisterNUICallback | Analysiert |
| `neon_show` | NeonWindow.vue | window/neonWindow/index.js | RegisterNUICallback | Analysiert |
| `notification_send` | Carplates.vue | hud/notification/index.js | RegisterNUICallback | Analysiert |
| `notification_show` | FIB.vue, GIFTS.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `oilpump_fill` | Oilpump.vue | window/oilpump/index.js | RegisterNUICallback | Analysiert |
| `paintVeh_close` | Carpainting.vue | window/carpainting/index.js | RegisterNUICallback | Analysiert |
| `paintVeh_setColor` | Carpainting.vue | window/carpainting/index.js | RegisterNUICallback | Analysiert |
| `paintVeh_setPaint` | Carpainting.vue | window/carpainting/index.js | RegisterNUICallback | Analysiert |
| `paintball_lobby_create` | PaintballLobbyMenu.vue | window/paintballLobby/index.js | RegisterNUICallback | Analysiert |
| `paintball_lobby_join` | PaintballLobbyMenu.vue | window/paintballLobby/index.js | RegisterNUICallback | Analysiert |
| `paintball_lobby_joinWithPassword` | PaintballLobbyMenu.vue | window/paintballLobby/index.js | RegisterNUICallback | Analysiert |
| `paintball_lobby_menuClosed` | PaintballLobbyMenu.vue | window/paintballLobby/index.js | RegisterNUICallback | Analysiert |
| `paymentSelection_trigger` | PaymentSelection.vue | window/paymentSelection/index.js | RegisterNUICallback | Analysiert |
| `payment_trigger` | Payment.vue | window/payment/index.js | RegisterNUICallback | Analysiert |
| `payment_trigger_extra` | Payment.vue | window/payment/index.js | RegisterNUICallback | Analysiert |
| `player_animclip_remove` | Animation.vue | player/player.js | RegisterNUICallback | Analysiert |
| `player_animclip_set` | Animation.vue | player/player.js | RegisterNUICallback | Analysiert |
| `player_chat` | Deathscreen.vue | player/index.js | RegisterNUICallback | Analysiert |
| `player_freeze` | NativeUI.vue, Window.vue, windows.js | player/index.js | RegisterNUICallback | Analysiert |
| `quizfight_requestMainscreen` | quizDuell.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `quizfight_requestToplist` | quizDuell.vue | window/quizfight/index.js | RegisterNUICallback | Analysiert |
| `roulette_close` | Roulette.vue | window/roulette/index.js | RegisterNUICallback | Analysiert |
| `roulette_setBet` | Roulette.vue | window/roulette/index.js | RegisterNUICallback | Analysiert |
| `shop_buy` | Shop.vue | window/shop/index.js | RegisterNUICallback | Analysiert |
| `shoprob_sendText` | Shoprob.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `slots_start` | Slots.vue | window/slots/index.js | RegisterNUICallback | Analysiert |
| `smartphone_addNewContact` | contact.vue | window/smartphone/contact.js | RegisterNUICallback | Analysiert |
| `smartphone_call` | phoneCall.vue | window/smartphone/call.js | RegisterNUICallback | Analysiert |
| `smartphone_callAccept` | phoneCall.vue | window/smartphone/call.js | RegisterNUICallback | Analysiert |
| `smartphone_callContact` | contact.vue, history.vue, messages.vue | window/smartphone/contact.js | RegisterNUICallback | Analysiert |
| `smartphone_changeFlightMode` | settings.vue | window/smartphone/settings.js | RegisterNUICallback | Analysiert |
| `smartphone_changeWallpaper` | settings.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `smartphone_deleteChat` | messages.vue | window/smartphone/sms.js | RegisterNUICallback | Analysiert |
| `smartphone_deleteContact` | contact.vue | window/smartphone/contact.js | RegisterNUICallback | Analysiert |
| `smartphone_editContact` | contact.vue | window/smartphone/contact.js | RegisterNUICallback | Analysiert |
| `smartphone_getChat` | contact.vue | window/smartphone/contact.js | RegisterNUICallback | Analysiert |
| `smartphone_hangup` | phoneCall.vue | window/smartphone/call.js | RegisterNUICallback | Analysiert |
| `smartphone_locate` | messages.vue, navigation.vue, vehNavigation.vue | window/smartphone/navigation.js | RegisterNUICallback | Analysiert |
| `smartphone_requestApps` | Smartphone.vue, settings.vue | window/smartphone/apps.js | RegisterNUICallback | Analysiert |
| `smartphone_requestBanking` | banking.vue | window/smartphone/banking.js | RegisterNUICallback | Analysiert |
| `smartphone_requestCalls` | phoneCall.vue | window/smartphone/call.js | RegisterNUICallback | Analysiert |
| `smartphone_requestChat` | messages.vue | window/smartphone/sms.js | RegisterNUICallback | Analysiert |
| `smartphone_requestChats` | messages.vue | window/smartphone/sms.js | RegisterNUICallback | Analysiert |
| `smartphone_requestContacts` | contact.vue | window/smartphone/contact.js | RegisterNUICallback | Analysiert |
| `smartphone_requestHistory` | history.vue | window/smartphone/history.js | RegisterNUICallback | Analysiert |
| `smartphone_requestNavigation` | navigation.vue | window/smartphone/navigation.js | RegisterNUICallback | Analysiert |
| `smartphone_requestNavigationSMS` | messages.vue | window/smartphone/sms.js | RegisterNUICallback | Analysiert |
| `smartphone_requestNews` | lifeinvader.vue | window/smartphone/lifeinvader.js | RegisterNUICallback | Analysiert |
| `smartphone_requestNumber` | service.vue | **kein Client-Handler** | RegisterNUICallback | Analysiert |
| `smartphone_requestProfil` | profil.vue | window/smartphone/profil.js | RegisterNUICallback | Analysiert |
| `smartphone_requestSettings` | Smartphone.vue, settings.vue | window/smartphone/settings.js | RegisterNUICallback | Analysiert |
| `smartphone_requestTaxi` | taxi.vue | window/smartphone/taxi.js | RegisterNUICallback | Analysiert |
| `smartphone_requestTaxiDrivers` | service.vue | window/smartphone/service.js | RegisterNUICallback | Analysiert |
| `smartphone_requestVehicleNavigation` | vehNavigation.vue | window/smartphone/navigation.js | RegisterNUICallback | Analysiert |
| `smartphone_sendHelpRequest` | service.vue | window/smartphone/service.js | RegisterNUICallback | Analysiert |
| `smartphone_sendLocationChat` | contact.vue | window/smartphone/contact.js | RegisterNUICallback | Analysiert |
| `smartphone_sendNewSMS` | messages.vue | window/smartphone/sms.js | RegisterNUICallback | Analysiert |
| `smartphone_sendSMS` | messages.vue | window/smartphone/sms.js | RegisterNUICallback | Analysiert |
| `smartphone_sendSMSNavigation` | messages.vue | window/smartphone/sms.js | RegisterNUICallback | Analysiert |
| `smartphone_sendServiceRequest` | service.vue | window/smartphone/service.js | RegisterNUICallback | Analysiert |
| `storage_buyStorage` | Storage.vue | window/storage/index.js | RegisterNUICallback | Analysiert |
| `storage_changelock` | Storage.vue | window/storage/index.js | RegisterNUICallback | Analysiert |
| `storage_enter` | Storage.vue | window/storage/index.js | RegisterNUICallback | Analysiert |
| `storage_upgradeStorage` | Storage.vue | window/storage/index.js | RegisterNUICallback | Analysiert |
| `store_addWaretyPackage` | OverviewGoods.vue | window/shop/index.js | RegisterNUICallback | Analysiert |
| `store_orderWarety` | OverviewGoods.vue | window/shop/index.js | RegisterNUICallback | Analysiert |
| `store_setWaretyPrice` | OverviewGoods.vue | window/shop/index.js | RegisterNUICallback | Analysiert |
| `tattoo_buy` | Tattoostudio.vue | window/tattoo/index.js | RegisterNUICallback | Analysiert |
| `tattoo_rem` | Tattoostudio.vue | window/tattoo/index.js | RegisterNUICallback | Analysiert |
| `tattoo_show` | Tattoostudio.vue | window/tattoo/index.js | RegisterNUICallback | Analysiert |
| `tattoo_show_other` | Tattoostudio.vue | window/tattoo/index.js | RegisterNUICallback | Analysiert |
| `taxi_acceptRequest` | taxi.vue | window/smartphone/taxi.js | RegisterNUICallback | Analysiert |
| `taxi_exitJob` | Taxi.vue | window/taxi/index.js | RegisterNUICallback | Analysiert |
| `taxi_joinJob` | Taxi.vue | window/taxi/index.js | RegisterNUICallback | Analysiert |
| `tuning_addParts` | Tuning.vue | window/tuning/index.js | RegisterNUICallback | Analysiert |
| `tuning_removeParts` | Tuning.vue | window/tuning/index.js | RegisterNUICallback | Analysiert |
| `tuning_requestPart` | Tuning.vue | window/tuning/index.js | RegisterNUICallback | Analysiert |
| `tuning_showPart` | Tuning.vue | window/tuning/index.js | RegisterNUICallback | Analysiert |
| `vehicleGui_requestVehicleData` | VehicleGui.vue | hud/vehicleGui/index.js | RegisterNUICallback | Analysiert |
| `vehicleGui_setMaxSpeed` | VehicleGui.vue | hud/vehicleGui/index.js | RegisterNUICallback | Analysiert |
| `wedding_send` | Wedding.vue | window/wedding/index.js | RegisterNUICallback | Analysiert |
| `window_close` | windows.js | window/window.js | RegisterNUICallback | Analysiert |
| `yesno_function` | CivildutyLeave.vue, YesNo.vue | hud/yesno/index.js | RegisterNUICallback | Analysiert |

## 7. RAGE-Standardevents im Client und Server

| RAGE-Event | Verwendung (Bestand) | FiveM-Gegenstück (Vorschlag) |
|---|---|---|
| `playerReady` (Client) | events/playerReadyEvent.js | Client-Ressourcenstart bzw. `playerSpawned`/eigenes Ready-Event an Server |
| `playerJoin` / `playerQuit` (Client) | events/*.js | `onClientResourceStart` / Spieler-Pools per `GetActivePlayers` |
| `entityStreamIn/Out` (Client) | teamspeak/index.js, vehicle/sync.js u.a. | Scope-Prüfung über `GetActivePlayers`/Distanz oder serverseitig `playerEnteredScope`/`playerLeftScope` |
| `incomingDamage` / `outgoingDamage` / `playerWeaponShot` (Client) | weapons/damageHandler, events/playerDamageEvent.js | Serverseitig `weaponDamageEvent`; clientseitig `gameEventTriggered` (CEventNetworkEntityDamage) |
| `playerEnterVehicle` / `playerLeaveVehicle` (Client) | events/*.js | Polling `GetVehiclePedIsIn` bzw. baseevents |
| `playerCreateWaypoint` / `playerEnterCheckpoint` (Client) | events/playerSetWaypointEvent.js, job.js | `IsWaypointActive`/`GetBlipInfoIdCoord`; Checkpoints über eigene Distanzprüfung |
| `render` (Client, 14×) | siehe FEATURE_INVENTORY | Ticks/Threads |
| `PlayerConnected` (Server) | AUTH-01 | `playerConnecting` mit `deferrals` |
| `PlayerDisconnected` (Server, 2×) | Speichern, YaCA | `playerDropped` |
| `PlayerDeath` (Server) | PLY-02 | Client meldet Tod (mit Validierung) oder baseevents `onPlayerDied/onPlayerKilled` |
| `PlayerEnterVehicle` / `PlayerExitVehicle` (Server, je 2×) | VEH-01, Tempolimiter | baseevents `enteredVehicle`/`leftVehicle` oder eigenes Client-Event |
| `PlayerWeaponSwitch` (Server) | PLY-03 | Client meldet Waffenwechsel; Server prüft gegen Inventar |
| `ResourceStart` (Server, 2×) | Main.cs, YacaVoiceServer.cs | `onResourceStart` / `onServerResourceStart` |

## 8. Abweichungen zwischen den Schichten

### 8.1 Client ruft Server-Event auf, das nicht existiert (bestätigt, wörtliche Namen)

| Event | Client-Fundstelle | Folge |
|---|---|---|
| `laptop_GOVERMENT_fmedic` | window/laptop/apps/goverment.js:27 | Aufruf bleibt wirkungslos |
| `laptop_GOVERMENT_prisonActive` | window/laptop/apps/goverment.js:71 | Aufruf bleibt wirkungslos |
| `laptop_army_fmedic` | window/laptop/apps/army.js:27 | Aufruf bleibt wirkungslos |
| `laptop_army_prisonActive` | window/laptop/apps/army.js:71 | Aufruf bleibt wirkungslos |
| `laptop_fib_prisonActive` | window/laptop/apps/fib.js:100 | Aufruf bleibt wirkungslos |
| `laptop_lsc_addMember` | window/laptop/apps/lsc.js:24 | Aufruf bleibt wirkungslos |
| `laptop_lsc_downrank` | window/laptop/apps/lsc.js:36 | Aufruf bleibt wirkungslos |
| `laptop_lsc_homeActive` | window/laptop/apps/lsc.js:4 | Aufruf bleibt wirkungslos |
| `laptop_lsc_kick` | window/laptop/apps/lsc.js:44 | Aufruf bleibt wirkungslos |
| `laptop_lsc_manageActive` | window/laptop/apps/lsc.js:28 | Aufruf bleibt wirkungslos |
| `laptop_lsc_removeRequest` | window/laptop/apps/lsc.js:20 | Aufruf bleibt wirkungslos |
| `laptop_lsc_servicesActive` | window/laptop/apps/lsc.js:12 | Aufruf bleibt wirkungslos |
| `laptop_lsc_uprank` | window/laptop/apps/lsc.js:40 | Aufruf bleibt wirkungslos |
| `license_getInformation` | hud/licenses/index.js:5 | Aufruf bleibt wirkungslos |
| `logClientError` | player/index.js:527 | Aufruf bleibt wirkungslos |
| `press_n0` | keybind/index.js:597 | Aufruf bleibt wirkungslos |
| `press_n0` | keybind/index.js:795 | Aufruf bleibt wirkungslos |
| `press_n1` | keybind/index.js:614 | Aufruf bleibt wirkungslos |
| `press_n2` | keybind/index.js:631 | Aufruf bleibt wirkungslos |
| `press_n3` | keybind/index.js:648 | Aufruf bleibt wirkungslos |
| `press_n4` | keybind/index.js:665 | Aufruf bleibt wirkungslos |
| `press_n5` | keybind/index.js:682 | Aufruf bleibt wirkungslos |
| `press_n6` | keybind/index.js:699 | Aufruf bleibt wirkungslos |
| `press_n7` | keybind/index.js:716 | Aufruf bleibt wirkungslos |
| `press_n8` | keybind/index.js:733 | Aufruf bleibt wirkungslos |
| `press_n9` | keybind/index.js:750 | Aufruf bleibt wirkungslos |
| `quizfight_requestToplist` | window/quizfight/index.js:4 | Aufruf bleibt wirkungslos |
| `smartphone_addContact` | player/phone/contacts.js:23 | Aufruf bleibt wirkungslos |
| `smartphone_removeContact` | player/phone/contacts.js:28 | Aufruf bleibt wirkungslos |
| `smartphone_updateContact` | player/phone/contacts.js:16 | Aufruf bleibt wirkungslos |
| `tattoo_rem` | window/tattoo/index.js:10 | Aufruf bleibt wirkungslos |

**Verdacht (aus Templates):** `laptop_GOVERMENT_extendLicenseBan`, `laptop_GOVERMENT_extra_createcaseActive`, `laptop_GOVERMENT_extra_detailActive`, `laptop_GOVERMENT_giveCrime`, `laptop_GOVERMENT_removeCrime`, `laptop_GOVERMENT_removeLicense`, `laptop_GOVERMENT_requestParagraph`, `laptop_GOVERMENT_saveDetails`, `laptop_army_extendLicenseBan`, `laptop_army_extra_createcaseActive`, `laptop_army_extra_detailActive`, `laptop_army_giveCrime`, `laptop_army_removeCrime`, `laptop_army_removeLicense`, `laptop_army_requestParagraph`, `laptop_army_saveDetails`, `laptop_driving_announceZone`, `laptop_driving_cancelZone`, `laptop_driving_getZones`, `laptop_lsmc_announceZone`, `laptop_lsmc_cancelZone`, `laptop_lsmc_getZones`

### 8.2 Server sendet Event ohne Client-Handler

`SaltyChat_PlayerDied`, `SetPlayerLeitstelleBlip`, `atm_responseData`, `carshop_destroy`, `chat_disable`, `chat_enable`, `client:yaca:addPlayers`, `client:yaca:changeActiveRadioChannel`, `client:yaca:changeRadioChannelStereo`, `client:yaca:changeRadioChannelVolume`, `client:yaca:changeVoiceRange`, `client:yaca:disconnect`, `client:yaca:enableRadio`, `client:yaca:init`, `client:yaca:leaveRadioChannel`, `client:yaca:muteTarget`, `client:yaca:phone`, `client:yaca:phoneMute`, `client:yaca:phoneOld`, `client:yaca:playersToPhoneSpeakerEmit`, `client:yaca:radioTalking`, `client:yaca:setMaxVoiceRange`, `client:yaca:setRadioFreq`, `client:yaca:setRadioMuteState`, `clothShop_responseData`, `exitVoice`, `freeze_set`, `hud_setFunk`, `login_getUsername`, `menu_sendCommands`, `mouse_disable`, `mouse_enable`, `player_carry_start`, `player_carry_stop`, `player_meleeHit`, `player_syncHealth`, `player_uncuff`, `radar_disable`, `radar_enable`, `veh_sync_set_windowState`, `vehsync_clean`, `window_open`, `yaca:setAlive`, `yaca:synclips`

Die `client:yaca:*`-Events gehören zur YaCA-Voice-Integration, deren Client-Teil im Repository fehlt. Die übrigen (z.B. `chat_enable`, `mouse_enable`, `freeze_set`, `radar_enable`) sind vermutlich Altlasten aus früheren Client-Versionen.

**Port (entfernt 12.12.2026, tot):** `SaltyChat_PlayerDied`, `atm_responseData`, `clothShop_responseData`, `fuelstation_responseData`, `login_getUsername`, `player_carry_start`, `yaca:setAlive` sendet der FiveM-Port nicht mehr (Betreiberfreigabe; kein Empfänger in Client/UI).

### 8.3 UI ruft Client-Event auf, das nicht existiert (wörtliche Namen)

| Trigger | Anmerkung |
|---|---|
| `clothShop_showBody` | weder Client- noch Server-Handler |
| `clothShop_unshowBody` | weder Client- noch Server-Handler |
| `laptop_special_addMember` | weder Client- noch Server-Handler |
| `laptop_special_downrank` | weder Client- noch Server-Handler |
| `laptop_special_fmedic` | weder Client- noch Server-Handler |
| `laptop_special_giveCrime` | weder Client- noch Server-Handler |
| `laptop_special_gtf` | weder Client- noch Server-Handler |
| `laptop_special_kick` | weder Client- noch Server-Handler |
| `laptop_special_navigate` | weder Client- noch Server-Handler |
| `laptop_special_removeCrime` | weder Client- noch Server-Handler |
| `laptop_special_removeLicense` | weder Client- noch Server-Handler |
| `laptop_special_requestParagraph` | weder Client- noch Server-Handler |
| `laptop_special_requestVehicleData` | weder Client- noch Server-Handler |
| `laptop_special_saveDetails` | weder Client- noch Server-Handler |
| `laptop_special_sendMessage` | weder Client- noch Server-Handler |
| `laptop_special_sendNotification` | weder Client- noch Server-Handler |
| `laptop_special_uprank` | weder Client- noch Server-Handler |
| `laptop_support_ban` | Server-Event gleichen Namens existiert – der Client leitet es aber nicht weiter |
| `laptop_support_kick` | Server-Event gleichen Namens existiert – der Client leitet es aber nicht weiter |
| `laptop_support_revive` | Server-Event gleichen Namens existiert – der Client leitet es aber nicht weiter |
| `laptop_support_teleport_player_to_me` | Server-Event gleichen Namens existiert – der Client leitet es aber nicht weiter |
| `laptop_support_toggle_chat` | Server-Event gleichen Namens existiert – der Client leitet es aber nicht weiter |
| `login_kick` | weder Client- noch Server-Handler |
| `notification_show` | weder Client- noch Server-Handler |
| `quizfight_requestMainscreen` | weder Client- noch Server-Handler |
| `shoprob_sendText` | weder Client- noch Server-Handler |
| `smartphone_changeWallpaper` | Server-Event gleichen Namens existiert – der Client leitet es aber nicht weiter |
| `smartphone_requestNumber` | weder Client- noch Server-Handler |

### 8.4 Server-Events ohne erkennbaren Aufrufer

`atm_requestData`, `client_zoneBlipRemove`, `client_zoneBlipRemoveResult`, `clothShop_requestData`, `inventory_requestData_give`, `inventory_requestData_other`, `inventory_useItemOnTarget`, `laptop_einsatz_load`, `laptop_streifen_load`, `melee_hit`, `menu_Anim_Play1`, `menu_Anim_Play2`, `menu_Anim_Play3`, `menu_Anim_Play4`, `menu_Anim_Play5`, `menu_Anim_Play6`, `menu_Anim_Play7`, `menu_Anim_Play8`, `menu_Anim_Play9`, `menu_in_veh_openTrunk`, `menu_in_veh_openWindow`, `menu_ped_stop_carry`, `menu_ped_stop_carry_key`, `menu_requestMenu_in_veh`, `menu_requestMenu_ped`, `menu_requestMenu_veh`, `nativeUI_getAmmo_Advancedrifle`, `nativeUI_getAmmo_Assaultrifle`, `nativeUI_getAmmo_Assaultrifle_mk2`, `nativeUI_getAmmo_Combatpdw`, `nativeUI_getAmmo_Compactrifle`, `nativeUI_getAmmo_Gusenberg`, `nativeUI_getAmmo_Microsmg`, `nativeUI_getAmmo_Minismg`, `nativeUI_getAmmo_Pumpshotgun`, `nativeUI_getAmmo_Revolver`, `nativeUI_getAmmo_Sniperrifle`, `nativeUI_getGun_Advancedrifle`, `nativeUI_getGun_Assaultrifle`, `nativeUI_getGun_Assaultrifle_mk2`, `nativeUI_getGun_Combatpdw`, `nativeUI_getGun_Compactrifle`, `nativeUI_getGun_Gusenberg`, `nativeUI_getGun_Microsmg`, `nativeUI_getGun_Minismg`, `nativeUI_getGun_Pumpshotgun`, `nativeUI_getGun_Revolver`, `nativeUI_sellDrugs`, `nativeUI_sellGold`, `nativeUI_sellJoints`, `nativeUI_sellPapers`, `nativeUI_sell_aal`, `nativeUI_sell_advancedRifle`, `nativeUI_sell_algen`, `nativeUI_sell_assaultRifleMK2`, `nativeUI_sell_assaultSMG`, `nativeUI_sell_assualtRifle`, `nativeUI_sell_blob`, `nativeUI_sell_brassen`, `nativeUI_sell_bullpupRifle`, `nativeUI_sell_bullpupRifleMK2`, `nativeUI_sell_carbineRifle`, `nativeUI_sell_carbineRifleMK2`, `nativeUI_sell_combatPDW`, `nativeUI_sell_compact`, `nativeUI_sell_dolphin`, `nativeUI_sell_eisen`, `nativeUI_sell_forellenbarsch`, `nativeUI_sell_glas`, `nativeUI_sell_gusenberg`, `nativeUI_sell_hecht`, `nativeUI_sell_karpfen`, `nativeUI_sell_kugelfisch`, `nativeUI_sell_lachs`, `nativeUI_sell_lantern`, `nativeUI_sell_marksmanRifle`, `nativeUI_sell_microMG`, `nativeUI_sell_miniSMG`, `nativeUI_sell_oktopus`, `nativeUI_sell_plastik`, `nativeUI_sell_pumpshotgun`, `nativeUI_sell_pumpshotgunMK2`, `nativeUI_sell_revolver`, `nativeUI_sell_rochen`, `nativeUI_sell_schuh`, `nativeUI_sell_schwarzpulver`, `nativeUI_sell_seahorse`, `nativeUI_sell_seeteufel`, `nativeUI_sell_shark`, `nativeUI_sell_smg`, `nativeUI_sell_sniper`, `nativeUI_sell_stahl`, `nativeUI_sell_thunfisch`, `nativeUI_sell_tilapia`, `nativeUI_sell_token`, `nativeUI_sell_turtle`, `paintball_lobby_cancelJoin`, `paintball_lobby_getMenu`, `personalID_getInformation`, `server:yaca:addPlayer`, `server:yaca:changeActiveRadioChannel`, `server:yaca:changeRadioFrequency`, `server:yaca:enableRadio`, `server:yaca:lipsync`, `server:yaca:muteRadioChannel`, `server:yaca:mutetToggle`, `server:yaca:newradiovolume`, `server:yaca:noVoicePlugin`, `server:yaca:phoneSpeakerEmit`, `server:yaca:useMegaphone`, `server:yaca:wsReady`, `smartphone_toggleFavorite`, `toggleMute`, `toggleSpeaker`, `vehicle_setDefekt`, `yaca:synclips:server`

**Port (entfernt 12.12.2026, tot):** `atm_requestData`, `clothShop_requestData` und zusätzlich `fuelstation_request`, `login_getUsername` haben im FiveM-Port keinen Server-Handler mehr (Betreiberfreigabe; Abdeckung: tests/server-registration.test.ts REPLACED_EVENTS).

### 8.5 Doppelt registriert

- `laptop_fib_fibmanageActive` ist zweimal mit `[RemoteEvent]` registriert (LaptopFIBEvent.cs). Unter RAGE wird nur ein Handler wirksam; welcher, ist nicht garantiert.

## 9. Shared Data → State Bags

Diese 55 Schlüssel werden mit `SetSharedData` gesetzt und im Client gelesen. In FiveM werden sie zu replizierten State-Bag-Werten (`Player(src).state.<key>` bzw. `Entity(veh).state.<key>`). Werte, die nur der Server ändern darf, dürfen nicht vom Client gesetzt werden.

| Schlüssel | Träger (vermutet) | FiveM |
|---|---|---|
| `IndicatorLeft` | Fahrzeug | `Entity(veh).state.IndicatorLeft` |
| `IndicatorRight` | Fahrzeug | `Entity(veh).state.IndicatorRight` |
| `RadioVolume` | Spieler | `Player(src).state.RadioVolume` |
| `VOICE_RANGE` | Spieler | `Player(src).state.VOICE_RANGE` |
| `aShowName` | Spieler | `Player(src).state.aShowName` |
| `accID` | Spieler | `Player(src).state.accID` |
| `adminRank` | Spieler | `Player(src).state.adminRank` |
| `aduty` | Spieler | `Player(src).state.aduty` |
| `anim` | Spieler | `Player(src).state.anim` |
| `beingCarried` | Spieler | `Player(src).state.beingCarried` |
| `carry` | Spieler | `Player(src).state.carry` |
| `charID` | Spieler | `Player(src).state.charID` |
| `colorHeadlights` | Fahrzeug | `Entity(veh).state.colorHeadlights` |
| `dead` | Spieler | `Player(src).state.dead` |
| `displayName` | Spieler | `Player(src).state.displayName` |
| `door0` | Fahrzeug | `Entity(veh).state.door0` |
| `door1` | Fahrzeug | `Entity(veh).state.door1` |
| `door2` | Fahrzeug | `Entity(veh).state.door2` |
| `door3` | Fahrzeug | `Entity(veh).state.door3` |
| `drunk` | Spieler | `Player(src).state.drunk` |
| `faceFeature` | Spieler | `Player(src).state.faceFeature` |
| `finger_id` | Spieler | `Player(src).state.finger_id` |
| `fingerpoint` | Spieler | `Player(src).state.fingerpoint` |
| `frakVer` | Spieler | `Player(src).state.frakVer` |
| `funkKanal` | Spieler | `Player(src).state.funkKanal` |
| `funkPressPushToTalk` | Spieler | `Player(src).state.funkPressPushToTalk` |
| `funkPushToTalk` | Spieler | `Player(src).state.funkPushToTalk` |
| `funkStayOnline` | Spieler | `Player(src).state.funkStayOnline` |
| `funk_setdata` | Spieler | `Player(src).state.funk_setdata` |
| `health` | Spieler | `Player(src).state.health` |
| `hud_setFunk` | Spieler | `Player(src).state.hud_setFunk` |
| `id` | Spieler | `Player(src).state.id` |
| `invisible` | Spieler | `Player(src).state.invisible` |
| `isCarrying` | Spieler | `Player(src).state.isCarrying` |
| `isPlayer` | Spieler | `Player(src).state.isPlayer` |
| `isTakingRadioNow` | Spieler | `Player(src).state.isTakingRadioNow` |
| `name` | Spieler | `Player(src).state.name` |
| `player_freeze` | Spieler | `Player(src).state.player_freeze` |
| `shopVeh` | Fahrzeug | `Entity(veh).state.shopVeh` |
| `sirenMuted` | Fahrzeug | `Entity(veh).state.sirenMuted` |
| `spy` | Spieler | `Player(src).state.spy` |
| `stabilisiert` | Spieler | `Player(src).state.stabilisiert` |
| `teamVer` | Spieler | `Player(src).state.teamVer` |
| `vehicleType` | Fahrzeug | `Entity(veh).state.vehicleType` |
| `voiceRange` | Spieler | `Player(src).state.voiceRange` |
| `walkingStyle` | Spieler | `Player(src).state.walkingStyle` |
| `washedCar` | Fahrzeug | `Entity(veh).state.washedCar` |
| `wheel0` | Fahrzeug | `Entity(veh).state.wheel0` |
| `wheel1` | Fahrzeug | `Entity(veh).state.wheel1` |
| `wheel2` | Fahrzeug | `Entity(veh).state.wheel2` |
| `wheel3` | Fahrzeug | `Entity(veh).state.wheel3` |
| `window0` | Fahrzeug | `Entity(veh).state.window0` |
| `window1` | Fahrzeug | `Entity(veh).state.window1` |
| `window2` | Fahrzeug | `Entity(veh).state.window2` |
| `window3` | Fahrzeug | `Entity(veh).state.window3` |
