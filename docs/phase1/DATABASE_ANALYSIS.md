# DATABASE_ANALYSIS – Datenbankanalyse

> Projekt: IslandV (RageMP → FiveM) · Phase 1 – Analyse · Stand: 11.12.2026  
> Erstellt durch statische Analyse des Quellcodes und des SQL-Dumps. Es wurden **keine Projektdateien verändert**.

## 1. Überblick

| Merkmal | Wert |
|---|---|
| Quelle | `islandv_rageNEW.sql` (HeidiSQL 12.6, Server MySQL 9.7.0, Win64) |
| Schema | `islandv_gameserver` (Standard-Zeichensatz der DB: latin1) |
| Tabellen | 188 |
| Spalten | 1373 |
| Indizes (ohne PK) | 116 |
| Fremdschlüssel | 86 |
| Tabellen ohne Primärschlüssel | 73 |
| Zeichensätze der Tabellen | utf8mb3: 107, utf8mb4: 54, latin1: 27 |
| Engine | InnoDB (alle 188) |
| Trigger / Prozeduren / Views / Events | keine im Dump |
| Datensätze im Dump | ca. 38.560 – überwiegend Stammdaten (Kleidung, Häuser, Fahrzeuge, Türen, Shops); Spielerdaten nur in geringem Umfang (3 Accounts, 3 Charaktere) |
| Zweite Datenbank | `lspd` – wird von `LspdDienstblattSync.cs` über eine eigene Verbindung beschrieben (Tabelle `users`); **nicht im Dump enthalten**. Eine gleichnamige Tabelle `users` existiert im Hauptschema. |

### 1.1 Zugriffsmuster im Code

| Merkmal | Wert |
|---|---|
| Aufrufe MySQLHandler | ExecuteAsync: 329, Execute: 143, GetQuery: 98, ExecuteLspdAsync: 2, ExecuteInsertReturnId: 2, ExecuteQuery: 1 |
| SQL-Strings im Code | 895 |
| davon mit `$"…{x}…"`-Interpolation | 278 |
| davon mit `+`-Verkettung | 515 |
| Parametrisierte Parameter (`Parameters.Add…`) | 25 |
| Aufrufe `MySqlHelper.EscapeString` | 81 |
| Transaktionen | nur eine Stelle mit `BeginTransaction` (CharacterHandler.cs:2939); Geld- und Item-Bewegungen zwischen Spielern/Lagern laufen ohne Transaktion |
| Verbindungsaufbau | neue Verbindung pro Abfrage (Connection-Pool von MySql.Data), teils synchron auf dem Hauptthread (`Execute`, `GetQuery`) |

Größte SQL-Nutzer: `src/RemoteEvent/Chat/ChatEvent.cs` (69), `src/Handler/Characters/CharacterHandler.cs` (48), `src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs` (28), `src/Handler/Vehicles/VehicleHandler.cs` (26), `src/RemoteEvent/Laptop/Apps/LaptopAkteEvent.cs` (23), `src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs` (22), `src/Objects/Log.cs` (21), `src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs` (16), `src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs` (16), `src/Handler/House/HouseHandler.cs` (15)

## 2. Abgleich Code ↔ Schema

Ein älterer Bericht im Projekt (`IslandV-Backend/migration_from_code_report.json`, 175 Tabellen im damaligen Dump) meldete 13 fehlende Tabellen und 91 fehlende Spalten. **Alle 13 Tabellen sind im aktuellen Dump vorhanden**; 87 der 91 Spalten existieren ebenfalls (Unterschiede waren nur Groß-/Kleinschreibung). Die eigene Prüfung ergab folgende **bestätigte** Abweichungen:

| Tabelle | Code erwartet | Dump enthält | Fundstelle | Folge |
|---|---|---|---|---|
| `fraction_laboratory` | id, fraction_id, x/y/z, xx/yy/zz, inv_x/y/z, item_id(2,3), amount(2,3), getitem_id, getamount, locked, breakable_cooldown_until | fraction_id, item_ID, character_id, amount (völlig andere Struktur) | Load/LoadFractionLaboratory.cs, Handler/Fraction/FractionLaboratoryHandler.cs | Laden der Labore schlägt mit diesem Dump fehl |
| `character_weapons` | isDuty, isSpecialDuty | character_id, weaponHash, amount | Handler/Characters/CharacterHandler.cs:2135 | Laden von Dienstwaffen schlägt fehl (der Code-Kommentar fordert die Spalten selbst an) |
| `fraction_enter` | fraction_id | fractionID | Command/Admin/SetFraction.cs:147 | INSERT schlägt fehl |
| `fraction_interaction` | fraction_id | fractionID | Command/Admin/SetFraction.cs:63 | INSERT schlägt fehl |

Daraus folgt: Der Dump entspricht vermutlich **nicht exakt** dem Schema der laufenden Datenbank. Vor jeder Migration muss ein aktueller Struktur-Export der Live-Datenbank (beide Schemata) vorliegen.

Weitere automatisch erkannte Spaltenhinweise (Verdacht, überwiegend Fehlalarme durch Aliase/mehrere Methoden pro Datei) sind im Anhang der Analyse-Skripte nachvollziehbar und werden in Phase 2 je System geprüft.

## 3. Tabellen ohne Code-Verwendung

Diese 26 Tabellen werden im Server-Code nicht angesprochen. Sie können von externen Systemen (Admin-Panel `acp.islandv.de`, Lifeinvader-Website) genutzt werden und dürfen **nicht gelöscht** werden:

`acp_questions`, `acp_watchlist`, `acp_whitelist`, `betakeys`, `character_christmas_2021`, `cp_calendar`, `hospital`, `item_type`, `log_acp_access`, `log_acp_failedlogin`, `log_acp_gamedesign`, `log_acp_general`, `log_acp_whitelist`, `log_breaklock`, `log_businessname`, `log_company_money`, `log_damageevent`, `log_namechange`, `log_socialclubchange`, `log_test`, `log_vehicleenterexit`, `log_voice`, `quizfight_category`, `quizfight_question`, `quizfight_stats`, `vehicles_dumb`

## 4. Strukturelle Befunde

- **73 Tabellen ohne Primärschlüssel**, darunter Kerntabellen wie `character_inventory`, `character_weapons`, `character_cloth`, `character_skin`, `character_contacts`. Ohne PK sind Updates einzelner Zeilen und Replikation erschwert; doppelte Zeilen sind möglich.
- **Gemischte Zeichensätze** (utf8mb3, utf8mb4, latin1) und DB-Standard latin1. Umlaute in latin1-Tabellen können bei der Migration falsch konvertiert werden.
- **`'0000-00-00 00:00:00'`-Defaults** (z.B. `account.timeban`) und Verbindungsoption `Allow Zero Datetime=True` – unter strengem SQL-Modus problematisch.
- **Fremdschlüssel nur teilweise** (86 Stück). Viele Beziehungen (z.B. Inventar → Charakter) sind nur logisch.
- **Personenbezogene Daten:** `account` (E-Mail, Discord-ID, Social Club, Passwort-Hash), `characters`, Logs. Der Dump enthält echte Account-Zeilen inklusive Passwort-Hashes – Dump nur geschützt weitergeben.

### 4.1 Tabellen ohne Primärschlüssel

`account_permission`, `acp_questions`, `business_member`, `business_store_order`, `camper_inv`, `character_backpack_inventory`, `character_christmas_2020`, `character_christmas_2021`, `character_cloth`, `character_clothoutfit_names`, `character_clothoutfits`, `character_contacts`, `character_decorations`, `character_easter`, `character_facefeature`, `character_headoverlay`, `character_inventory`, `character_lspd_information`, `character_owngoods`, `character_properties`, `character_skin`, `character_spind`, `character_vehicles_sync`, `character_vehicles_tuning`, `character_weapons`, `clothgoods`, `cp_calendar`, `dealer_items`, `dealer_position`, `deathreason`, `farming_process_inventory`, `fraction_bank`, `fraction_clothgoods`, `fraction_inventory`, `fraction_laboratory`, `fraction_laboratory_inventory`, `fraction_payday`, `fraction_spind`, `fraction_weapon`, `gangwar_spawnloc`, `garages_spawnpoint`, `hairstyles`, `house_expansion_inventory`, `house_garagespawnpoint`, `house_inventory`, `house_key`, `house_renter`, `item_seller_items`, `log_activity`, `log_bullets`, `log_guncreate`, `log_weaponammunationcreated`, `log_weaponcreated`, `playerlist`, `quizfight_stats`, `redeem_log`, `redeem_redemptions`, `respawn_point`, `server_informations`, `shop_item`, `slots_position`, `storage_inventory`, `storage_key`, `storage_upgrade`, `tattoo_shop_items`, `tuning_location`, `users`, `vehicle_gloveboxinventory`, `vehicle_inventory`, `vehicle_key`, `vehicle_tuningtime`, `vehicleshop_vehicles`, `vehicleshop_vehicles_rotation`

### 4.2 Fremdschlüssel

| Tabelle | Spalten | → Referenz | Optionen |
|---|---|---|---|
| account_permission | accID | account(id) | ON DELETE CASCADE |
| acp_watchlist | adminAccountID | account(id) | – |
| acp_watchlist | accountID | account(id) | – |
| acp_watchlist | characterID | characters(id) | – |
| barbershop | ownerBusinessID | business(id) | ON DELETE SET NULL ON UPDATE CASCADE |
| business_member | businessID | business(id) | ON DELETE CASCADE |
| business_member | memberCharacterID | characters(id) | ON DELETE CASCADE |
| business_store_order | businessID | business(id) | ON DELETE CASCADE |
| business_store_order | itemID | item_list(itemID) | ON DELETE CASCADE |
| camper_inv | vehID | character_vehicles(id) | ON DELETE CASCADE |
| camper_inv | itemID | item_list(itemID) | ON DELETE CASCADE |
| character_backpack_inventory | character_id | characters(id) | ON DELETE CASCADE |
| character_backpack_inventory | item_ID | item_list(itemID) | ON DELETE CASCADE |
| character_cloth | character_id | characters(id) | ON DELETE CASCADE |
| character_clothoutfit_names | characterID | characters(id) | ON DELETE CASCADE |
| character_clothoutfits | characterID | characters(id) | ON DELETE CASCADE |
| character_contacts | characterID | characters(id) | ON DELETE CASCADE |
| character_crime | character_id | characters(id) | – |
| character_decorations | character_id | characters(id) | ON DELETE CASCADE |
| character_facefeature | character_id | characters(id) | ON DELETE CASCADE |
| character_headoverlay | character_id | characters(id) | ON DELETE CASCADE |
| character_inventory | character_id | characters(id) | ON DELETE CASCADE |
| character_inventory | item_ID | item_list(itemID) | ON DELETE CASCADE |
| character_lspd_information | character_id | characters(id) | ON DELETE CASCADE |
| character_owngoods | character_id | characters(id) | ON DELETE CASCADE |
| character_owngoods | cloth_itemid | clothitem(id) | ON DELETE CASCADE |
| character_properties | character_id | characters(id) | ON DELETE CASCADE |
| character_skin | character_id | characters(id) | ON DELETE CASCADE |
| character_vehicles | vehicleID | vehicles(id) | ON DELETE CASCADE |
| character_vehicles | fractionID | fraction(id) | – |
| character_vehicles | businessID | business(id) | – |
| character_vehicles | garageID | garages(id) | – |
| character_vehicles_sync | vehID | character_vehicles(id) | ON DELETE CASCADE |
| character_vehicles_tuning | vehicleID | character_vehicles(id) | ON DELETE CASCADE |
| character_weapons | character_id | characters(id) | ON DELETE CASCADE |
| characters | account_id | account(id) | ON DELETE CASCADE |
| characters | fractionID | fraction(id) | – |
| characters | businessID | business(id) | – |
| characters | marriedCharacterID | characters(id) | – |
| cloth_change | fracID | clothitem(id) | ON DELETE CASCADE ON UPDATE CASCADE |
| creategun | charID | characters(id) | ON DELETE CASCADE |
| fraction | fractionGarage | garages(id) | ON DELETE SET NULL ON UPDATE CASCADE |
| fraction_bank | fractionID | fraction(id) | ON DELETE CASCADE |
| fraction_clothgoods | fractionID | fraction(id) | ON DELETE CASCADE |
| fraction_clothgoods | clothID | clothitem(id) | ON DELETE CASCADE |
| fraction_enter | fractionID | fraction(id) | ON DELETE CASCADE |
| fraction_enter | interiorID | house_interior(id) | – |
| fraction_interaction | fractionID | fraction(id) | ON DELETE CASCADE |
| fraction_inventory | fractionID | fraction(id) | ON DELETE CASCADE |
| fraction_inventory | itemID | item_list(itemID) | ON DELETE CASCADE |
| fraction_payday | fractionID | fraction(id) | ON DELETE CASCADE |
| fraction_weapon | fractionID | fraction(id) | ON DELETE CASCADE |
| fuelstation | owningBusinessID | business(id) | ON DELETE SET NULL ON UPDATE CASCADE |
| gangwar_spawnloc | gangwarLocID | gangwar_location(id) | ON DELETE CASCADE ON UPDATE CASCADE |
| gangwar_vehspawnloc | gangwarLocID | gangwar_location(id) | ON DELETE CASCADE ON UPDATE CASCADE |
| garages | fractionID | fraction(id) | – |
| garages_spawnpoint | garageID | garages(id) | ON DELETE CASCADE |
| house | ownerCharacterID | characters(id) | ON DELETE CASCADE |
| house | ownerBusinessID | business(id) | ON DELETE CASCADE |
| house | interior | house_interior(id) | ON DELETE CASCADE |
| house_garagespawnpoint | houseID | house(id) | ON DELETE CASCADE |
| house_inventory | houseID | house(id) | ON DELETE CASCADE |
| house_inventory | itemID | item_list(itemID) | ON DELETE CASCADE |
| house_key | houseID | house(id) | ON DELETE CASCADE |
| house_key | characterID | characters(id) | ON DELETE CASCADE |
| house_renter | houseID | house(id) | ON DELETE CASCADE |
| house_renter | characterID | characters(id) | ON DELETE CASCADE |
| log_funk | characterID | characters(id) | ON DELETE CASCADE |
| log_keypresss | characterID | characters(id) | ON DELETE CASCADE |
| oilstation | ownerBusinessID | business(id) | ON DELETE SET NULL ON UPDATE CASCADE |
| shop | ownerBusinessID | business(id) | ON DELETE SET NULL ON UPDATE CASCADE |
| shop | owningFrac | fraction(id) | ON DELETE SET NULL ON UPDATE CASCADE |
| tattoo_shop | ownerBusinessID | business(id) | ON DELETE SET NULL ON UPDATE CASCADE |
| tuning_store | businessOwnerID | business(id) | ON DELETE SET NULL ON UPDATE CASCADE |
| vehicle_gloveboxinventory | vehicle_ID | character_vehicles(id) | ON DELETE CASCADE |
| vehicle_gloveboxinventory | item_ID | item_list(itemID) | ON DELETE CASCADE |
| vehicle_inventory | item_ID | item_list(itemID) | ON DELETE CASCADE |
| vehicle_inventory | vehicle_ID | character_vehicles(id) | ON DELETE CASCADE |
| vehicle_key | vehicleID | character_vehicles(id) | ON DELETE CASCADE |
| vehicle_key | characterID | characters(id) | ON DELETE CASCADE |
| vehicleshop_vehicles | vehicleID | vehicles(id) | ON DELETE CASCADE ON UPDATE CASCADE |
| vehicleshop_vehicles | vehicleshopID | vehicleshop(id) | ON DELETE CASCADE ON UPDATE CASCADE |
| vehicleshop_vehicles_rotation | vehicleID | vehicles(id) | ON DELETE CASCADE ON UPDATE CASCADE |
| vehicleshop_vehicles_rotation | vehicleshopID | vehicleshop(id) | ON DELETE CASCADE ON UPDATE CASCADE |
| weed_plant | accID | account(id) | ON DELETE CASCADE |
| weed_plant | characterID | characters(id) | ON DELETE CASCADE |

## 5. Tabellenkatalog

Gruppierung nach Namenspräfix. „Code“ zeigt die erkannten Zugriffe (INSERT/UPDATE/DELETE/REPLACE = schreibend, FROM/JOIN = lesend) und bis zu drei Fundstellen.

### Gruppe `account` (2 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `account` | 35 | id | 0 | 0 | utf8mb4 | 3 | R 18 / W 29 | CharacterHandler.cs, Account.cs, LspdDienstblattSync.cs … |
| `account_permission` | 54 | **kein PK** | 1 | 1 | utf8mb4 | 3 | R 1 / W 0 | CharacterHandler.cs |

### Gruppe `acp` (3 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `acp_questions` | 6 | **kein PK** | 0 | 0 | utf8mb3 | 26 | nicht verwendet |  |
| `acp_watchlist` | 7 | id | 3 | 3 | utf8mb3 | 0 | nicht verwendet |  |
| `acp_whitelist` | 16 | id | 0 | 0 | utf8mb3 | 0 | nicht verwendet |  |

### Gruppe `animation` (2 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `animation_list` | 7 | id | 0 | 0 | utf8mb3 | 269 | R 3 / W 0 | CharacterHandler.cs, LoadAnimation.cs, Animations.cs |
| `animation_type` | 2 | id | 0 | 0 | utf8mb4 | 16 | R 1 / W 0 | LoadAnimation.cs |

### Gruppe `atm` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `atm` | 6 | id | 0 | 0 | utf8mb4 | 163 | R 0 / W 2 | AtmHandler.cs |

### Gruppe `barbershop` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `barbershop` | 7 | id | 1 | 1 | latin1 | 7 | R 1 / W 1 | BarberHandler.cs, LoadBarber.cs |

### Gruppe `betakeys` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `betakeys` | 4 | Key | 1 | 0 | utf8mb4 | 0 | nicht verwendet |  |

### Gruppe `blips` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `blips` | 7 | id | 0 | 0 | utf8mb4 | 11 | R 1 / W 0 | LoadBlips.cs |

### Gruppe `business` (3 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `business` | 4 | id | 1 | 0 | utf8mb4 | 0 | R 3 / W 4 | BusinessHandler.cs, LoadBusiness.cs, CreateCompanyEvent.cs … |
| `business_member` | 5 | **kein PK** | 2 | 2 | utf8mb4 | 0 | R 5 / W 5 | BusinessHandler.cs, CreateCompanyEvent.cs, LaptopCompanyEvent.cs |
| `business_store_order` | 3 | **kein PK** | 2 | 2 | latin1 | 0 | R 1 / W 4 | BusinessHandler.cs |

### Gruppe `camper` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `camper_inv` | 3 | **kein PK** | 2 | 2 | utf8mb4 | 0 | R 1 / W 4 | VehicleHandler.cs |

### Gruppe `character` (26 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `character_ammo_evidence` | 6 | id | 0 | 0 | utf8mb4 | 0 | R 2 / W 5 | CharacterHandler.cs, ItemTools.cs, AmmunitionEvaluationEvent.cs … |
| `character_backpack_inventory` | 3 | **kein PK** | 2 | 2 | latin1 | 0 | R 1 / W 3 | CharacterHandler.cs |
| `character_chats` | 6 | chatID | 0 | 0 | utf8mb4 | 1 | R 3 / W 7 | CharacterChatHandler.cs, CharacterHandler.cs, SmartphoneContactEvent.cs … |
| `character_chats_msg` | 5 | id | 0 | 0 | utf8mb4 | 0 | R 1 / W 2 | CharacterChatHandler.cs, CheckEntry.cs |
| `character_christmas_2020` | 3 | **kein PK** | 1 | 0 | utf8mb3 | 0 | R 1 / W 1 | CharacterHandler.cs, PressEEvent.cs |
| `character_christmas_2021` | 3 | **kein PK** | 1 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `character_cloth` | 4 | **kein PK** | 1 | 1 | utf8mb3 | 33 | R 2 / W 5 | CharacterHandler.cs, CharacterSkin.cs, ChatEvent.cs … |
| `character_clothoutfit_names` | 3 | **kein PK** | 1 | 1 | utf8mb4 | 0 | R 1 / W 1 | CharacterHandler.cs |
| `character_clothoutfits` | 6 | **kein PK** | 1 | 1 | utf8mb3 | 0 | R 1 / W 2 | CharacterHandler.cs |
| `character_contacts` | 5 | **kein PK** | 2 | 1 | utf8mb3 | 1 | R 1 / W 3 | CharacterContactHandler.cs, CharacterHandler.cs |
| `character_crime` | 6 | id | 1 | 1 | utf8mb3 | 12 | R 5 / W 7 | CharacterHandler.cs, LaptopAkteEvent.cs, LaptopEmailEvent.cs |
| `character_decorations` | 3 | **kein PK** | 1 | 1 | utf8mb3 | 2 | R 1 / W 2 | CharacterHandler.cs, CharacterSkin.cs |
| `character_easter` | 2 | **kein PK** | 1 | 0 | utf8mb3 | 0 | R 1 / W 1 | CharacterHandler.cs |
| `character_emails` | 11 | id | 0 | 0 | utf8mb4 | 0 | R 6 / W 6 | SaveThreads.cs, LaptopAkteEvent.cs, LaptopEmailEvent.cs … |
| `character_facefeature` | 3 | **kein PK** | 1 | 1 | utf8mb3 | 60 | R 1 / W 1 | CharacterSkin.cs |
| `character_headoverlay` | 6 | **kein PK** | 1 | 1 | utf8mb4 | 39 | R 1 / W 1 | CharacterSkin.cs |
| `character_inventory` | 3 | **kein PK** | 2 | 2 | latin1 | 14 | R 1 / W 5 | CharacterHandler.cs |
| `character_lspd_information` | 6 | **kein PK** | 1 | 1 | utf8mb4 | 3 | R 6 / W 5 | CharacterHandler.cs, CharacterPoliceInformation.cs, AmmunitionEvaluationEvent.cs … |
| `character_owngoods` | 2 | **kein PK** | 2 | 2 | utf8mb3 | 0 | R 2 / W 1 | CharacterHandler.cs, ClothShopEvent.cs |
| `character_properties` | 4 | **kein PK** | 1 | 1 | utf8mb3 | 15 | R 1 / W 5 | CharacterHandler.cs, CharacterSkin.cs, ChatEvent.cs … |
| `character_skin` | 8 | **kein PK** | 1 | 1 | utf8mb3 | 3 | R 2 / W 1 | CharacterSkin.cs, LoginEvent.cs |
| `character_spind` | 3 | **kein PK** | 0 | 0 | utf8mb4 | 0 | R 1 / W 2 | CharacterSpindHandler.cs |
| `character_vehicles` | 33 | id | 5 | 4 | utf8mb3 | 4 | R 50 / W 53 | BusinessHandler.cs, HouseHandler.cs, RedeemHandler.cs … |
| `character_vehicles_sync` | 15 | **kein PK** | 1 | 1 | utf8mb3 | 4 | R 1 / W 1 | VehicleHandler.cs |
| `character_vehicles_tuning` | 3 | **kein PK** | 1 | 1 | utf8mb3 | 0 | R 1 / W 3 | VehicleHandler.cs, PaymentEvent.cs, TuningEvent.cs |
| `character_weapons` | 3 | **kein PK** | 1 | 1 | utf8mb3 | 0 | R 1 / W 7 | CharacterHandler.cs |

### Gruppe `characters` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `characters` | 111 | id | 4 | 4 | utf8mb4 | 3 | R 89 / W 130 | BusinessHandler.cs, CharacterHandler.cs, FractionCapHandler.cs … |

### Gruppe `cloth` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `cloth_change` | 8 | id | 1 | 1 | utf8mb3 | 57 | R 1 / W 1 | CreateClothShop.cs, LoadClothChanges.cs |

### Gruppe `clothgoods` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `clothgoods` | 2 | **kein PK** | 1 | 0 | utf8mb3 | 12158 | R 1 / W 0 | ClothShopHandler.cs |

### Gruppe `clothitem` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `clothitem` | 9 | id | 0 | 0 | utf8mb3 | 12190 | R 3 / W 0 | CharacterHandler.cs, ClothShopHandler.cs |

### Gruppe `clothshop` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `clothshop` | 9 | id | 0 | 0 | utf8mb3 | 24 | R 1 / W 0 | LoadClothShops.cs |

### Gruppe `cp` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `cp_calendar` | 9 | **kein PK** | 1 | 0 | utf8mb3 | 0 | nicht verwendet |  |

### Gruppe `createammu` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `createammu` | 4 | id | 0 | 0 | utf8mb3 | 0 | R 1 / W 2 | CharacterHandler.cs, Fraction.cs |

### Gruppe `creategun` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `creategun` | 4 | id | 1 | 1 | utf8mb3 | 0 | R 1 / W 2 | CharacterHandler.cs, Fraction.cs |

### Gruppe `crime` (2 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `crime_category` | 2 | id | 0 | 0 | utf8mb3 | 13 | R 2 / W 0 | LoadCrime.cs |
| `crime_paragraph` | 5 | category_id, paragraph_id | 0 | 0 | utf8mb3 | 116 | R 4 / W 0 | LoadCrime.cs, LaptopAkteEvent.cs, LaptopEmailEvent.cs |

### Gruppe `dealer` (3 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `dealer` | 11 | id | 0 | 0 | utf8mb3 | 8 | R 1 / W 2 | DealerHandler.cs, LoadDealer.cs |
| `dealer_items` | 5 | **kein PK** | 1 | 0 | latin1 | 14 | R 1 / W 0 | DealerHandler.cs |
| `dealer_position` | 4 | **kein PK** | 1 | 0 | latin1 | 29 | R 1 / W 0 | DealerHandler.cs |

### Gruppe `deathreason` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `deathreason` | 4 | **kein PK** | 1 | 0 | utf8mb3 | 0 | R 1 / W 0 | LoadDeath.cs |

### Gruppe `doors` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `doors` | 15 | id | 0 | 0 | utf8mb3 | 439 | R 1 / W 1 | LoadDoor.cs, Doors.cs |

### Gruppe `event` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `event_objects` | 10 | id | 0 | 0 | utf8mb3 | 46 | R 1 / W 3 | EventObjectCollectHandler.cs, LoadEventObjects.cs, ChatEvent.cs |

### Gruppe `farming` (4 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `farming_field` | 14 | id | 0 | 0 | utf8mb3 | 175 | R 1 / W 1 | CreateFarm.cs, LoadFarming.cs |
| `farming_process_inventory` | 4 | **kein PK** | 1 | 0 | utf8mb3 | 4 | R 1 / W 2 | CharacterHandler.cs |
| `farming_processor` | 11 | id | 0 | 0 | utf8mb3 | 17 | R 1 / W 1 | CreateFarm.cs, LoadFarming.cs |
| `farming_sell` | 10 | id | 0 | 0 | utf8mb3 | 5 | R 1 / W 1 | CreateFarm.cs, LoadFarming.cs |

### Gruppe `fishing` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `fishing_position` | 4 | id | 0 | 0 | utf8mb3 | 340 | R 1 / W 1 | LoadFishingPositions.cs, ChatEvent.cs |

### Gruppe `fraction` (12 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `fraction` | 10 | id | 1 | 1 | utf8mb3 | 13 | R 4 / W 3 | SetFraction.cs, FractionHandler.cs, LoadFraction.cs … |
| `fraction_bank` | 4 | **kein PK** | 2 | 1 | utf8mb3 | 12 | R 1 / W 1 | SetFraction.cs, LoadFraction.cs |
| `fraction_clothgoods` | 4 | **kein PK** | 2 | 2 | utf8mb3 | 0 | R 1 / W 0 | CharacterHandler.cs |
| `fraction_enter` | 9 | id | 2 | 2 | utf8mb3 | 9 | R 1 / W 1 | SetFraction.cs, LoadFraction.cs |
| `fraction_interaction` | 6 | id | 1 | 1 | utf8mb3 | 20 | R 1 / W 1 | SetFraction.cs, LoadFraction.cs |
| `fraction_inventory` | 3 | **kein PK** | 2 | 2 | utf8mb3 | 36 | R 1 / W 2 | FractionHandler.cs |
| `fraction_laboratory` | 4 | **kein PK** | 1 | 0 | utf8mb3 | 0 | R 1 / W 2 | FractionLaboratoryHandler.cs, LoadFractionLaboratory.cs |
| `fraction_laboratory_inventory` | 3 | **kein PK** | 0 | 0 | utf8mb4 | 0 | R 1 / W 2 | CharacterHandler.cs |
| `fraction_payday` | 3 | **kein PK** | 1 | 1 | utf8mb3 | 72 | R 2 / W 0 | Character.cs |
| `fraction_special_cap` | 1 | id | 0 | 0 | utf8mb4 | 0 | R 2 / W 0 | FractionCapHandler.cs |
| `fraction_spind` | 3 | **kein PK** | 0 | 0 | utf8mb4 | 0 | R 1 / W 2 | FractionSpindHandler.cs |
| `fraction_weapon` | 10 | **kein PK** | 1 | 1 | utf8mb3 | 72 | R 1 / W 0 | FractionHandler.cs |

### Gruppe `fuelstation` (2 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `fuelstation` | 13 | id | 1 | 1 | utf8mb3 | 24 | R 1 / W 4 | CreateFuelstation.cs, FuelStationHandler.cs, LoadFuelstations.cs |
| `fuelstation_fuelpumps` | 6 | id | 0 | 0 | utf8mb3 | 157 | R 1 / W 1 | CreateFuelstation.cs, FuelStationHandler.cs |

### Gruppe `gangwar` (3 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `gangwar_location` | 6 | id | 0 | 0 | utf8mb3 | 8 | R 1 / W 0 | LoadShop.cs |
| `gangwar_spawnloc` | 6 | **kein PK** | 1 | 1 | utf8mb3 | 16 | R 1 / W 0 | ShopFightLocationHandler.cs |
| `gangwar_vehspawnloc` | 7 | id | 1 | 1 | utf8mb3 | 58 | R 1 / W 0 | ShopFightLocationHandler.cs |

### Gruppe `garages` (2 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `garages` | 10 | id | 1 | 1 | utf8mb3 | 63 | R 2 / W 1 | CreateGarage.cs, LoadGarages.cs, LaptopVehiclesEvent.cs |
| `garages_spawnpoint` | 5 | **kein PK** | 1 | 1 | utf8mb3 | 153 | R 1 / W 1 | CreateGarage.cs, GarageHandler.cs |

### Gruppe `hairstyles` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `hairstyles` | 6 | **kein PK** | 1 | 0 | latin1 | 204 | R 1 / W 0 | BarberHandler.cs |

### Gruppe `hospital` (3 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `hospital` | 2 | id | 0 | 0 | latin1 | 3 | nicht verwendet |  |
| `hospital_loadingpoint` | 5 | id | 0 | 0 | utf8mb3 | 5 | R 1 / W 0 | LoadHospitals.cs |
| `hospital_operating_room` | 7 | id | 0 | 0 | utf8mb4 | 14 | R 1 / W 1 | CreateHospital.cs, LoadHospitals.cs |

### Gruppe `house` (7 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `house` | 22 | id | 3 | 3 | utf8mb4 | 999 | R 1 / W 28 | CharacterPoliceInformation.cs, HouseHandler.cs, LoadInterior.cs … |
| `house_expansion_inventory` | 3 | **kein PK** | 0 | 0 | utf8mb4 | 0 | R 1 / W 2 | HouseHandler.cs |
| `house_garagespawnpoint` | 6 | **kein PK** | 1 | 1 | utf8mb4 | 163 | R 2 / W 1 | HouseHandler.cs, House.cs, ChatEvent.cs |
| `house_interior` | 7 | id | 0 | 0 | latin1 | 45 | R 1 / W 0 | LoadHouse.cs |
| `house_inventory` | 3 | **kein PK** | 2 | 2 | utf8mb4 | 0 | R 1 / W 2 | HouseHandler.cs |
| `house_key` | 2 | **kein PK** | 2 | 2 | utf8mb4 | 1 | R 2 / W 3 | HouseHandler.cs, KeySystem.cs, KeySystemEvent.cs |
| `house_renter` | 3 | **kein PK** | 2 | 2 | utf8mb4 | 0 | R 4 / W 3 | HouseHandler.cs, House.cs |

### Gruppe `item` (4 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `item_list` | 11 | itemID | 0 | 0 | utf8mb4 | 318 | R 1 / W 0 | LoadItems.cs |
| `item_seller` | 8 | id | 0 | 0 | utf8mb4 | 5 | R 1 / W 0 | LoadItemseller.cs |
| `item_seller_items` | 6 | **kein PK** | 1 | 0 | utf8mb3 | 26 | R 1 / W 0 | ItemSellerHandler.cs |
| `item_type` | 2 | type_id | 0 | 0 | latin1 | 8 | nicht verwendet |  |

### Gruppe `job` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `job_position` | 5 | id | 0 | 0 | utf8mb3 | 53 | R 1 / W 2 | CreateJob.cs, JobsHandler.cs, ChatEvent.cs |

### Gruppe `jobs` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `jobs` | 13 | jobID | 0 | 0 | utf8mb3 | 2 | R 1 / W 1 | CreateJob.cs, LoadJobs.cs |

### Gruppe `jumppoint` (2 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `jumppoint` | 11 | id | 0 | 0 | utf8mb3 | 21 | R 1 / W 1 | JumpPointHandler.cs, LoadJumppoint.cs |
| `jumppoint_interrior` | 8 | id | 0 | 0 | utf8mb4 | 1 | R 1 / W 0 | LoadJumppoint.cs |

### Gruppe `log` (41 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `log_acp` | 8 | id | 0 | 0 | utf8mb3 | 0 | R 0 / W 4 | AntiCheatEvent.cs, PlayerSwitchWeapon.cs |
| `log_acp_access` | 7 | id | 0 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `log_acp_failedlogin` | 6 | id | 0 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `log_acp_gamedesign` | 7 | id | 0 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `log_acp_general` | 7 | id | 0 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `log_acp_whitelist` | 7 | id | 0 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `log_activity` | 5 | **kein PK** | 1 | 0 | utf8mb3 | 14 | R 1 / W 1 | CharacterHandler.cs |
| `log_admin` | 5 | id | 0 | 0 | utf8mb3 | 1 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_anticheat` | 5 | id | 0 | 0 | utf8mb3 | 0 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_breaklock` | 4 | id | 0 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `log_bullets` | 5 | **kein PK** | 1 | 0 | utf8mb3 | 80 | R 0 / W 1 | SaveThreads.cs |
| `log_business_money` | 7 | id | 0 | 0 | utf8mb3 | 0 | R 0 / W 2 | BusinessHandler.cs |
| `log_businessname` | 7 | id | 0 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `log_company_money` | 6 | id | 2 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `log_damageevent` | 8 | id | 0 | 0 | latin1 | 244 | nicht verwendet |  |
| `log_death` | 5 | id | 0 | 0 | utf8mb3 | 0 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_fraction_money` | 7 | id | 0 | 0 | utf8mb3 | 31 | R 0 / W 2 | FractionHandler.cs |
| `log_fractionactivity` | 5 | id | 0 | 0 | latin1 | 1596 | R 0 / W 1 | Log.cs |
| `log_funk` | 4 | id | 1 | 1 | utf8mb3 | 5 | R 0 / W 1 | Log.cs |
| `log_guncreate` | 3 | **kein PK** | 0 | 0 | utf8mb3 | 0 | R 0 / W 2 | Fraction.cs |
| `log_itemdelete` | 7 | id | 0 | 0 | latin1 | 19 | R 0 / W 1 | Log.cs |
| `log_itemgive` | 6 | id | 0 | 0 | latin1 | 0 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_itemmove` | 8 | id | 0 | 0 | utf8mb3 | 0 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_itemsgiven` | 6 | id | 0 | 0 | utf8mb3 | 0 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_itemuse` | 4 | id | 0 | 0 | utf8mb3 | 0 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_keypresss` | 4 | id | 1 | 1 | utf8mb3 | 2442 | R 0 / W 1 | Log.cs |
| `log_lifeinvader` | 6 | id | 0 | 0 | utf8mb3 | 0 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_login` | 4 | id | 0 | 0 | utf8mb3 | 19 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_lspd_akten` | 7 | id | 0 | 0 | utf8mb3 | 44 | R 0 / W 1 | Log.cs |
| `log_money` | 7 | id | 0 | 0 | utf8mb3 | 7 | R 0 / W 3 | CharacterHandler.cs, CheckEntry.cs |
| `log_namechange` | 7 | id | 0 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `log_packgun` | 4 | id | 0 | 0 | utf8mb3 | 0 | R 0 / W 1 | Log.cs |
| `log_service` | 5 | id | 0 | 0 | utf8mb3 | 0 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_socialclubchange` | 7 | id | 0 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `log_support` | 6 | id | 0 | 0 | utf8mb4 | 0 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_test` | 6 | id | 0 | 0 | utf8mb4 | 0 | nicht verwendet |  |
| `log_tow` | 4 | id | 0 | 0 | utf8mb3 | 0 | R 0 / W 2 | CheckEntry.cs, Log.cs |
| `log_vehicleenterexit` | 5 | id | 0 | 0 | utf8mb3 | 0 | nicht verwendet |  |
| `log_voice` | 5 | id | 0 | 0 | utf8mb4 | 0 | nicht verwendet |  |
| `log_weaponammunationcreated` | 5 | **kein PK** | 0 | 0 | latin1 | 4 | R 1 / W 1 | CharacterHandler.cs |
| `log_weaponcreated` | 5 | **kein PK** | 0 | 0 | latin1 | 0 | R 1 / W 1 | CharacterHandler.cs |

### Gruppe `map` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `map_objects` | 7 | id | 0 | 0 | utf8mb4 | 13 | R 1 / W 1 | CreateFarm.cs, LoadMapobjects.cs |

### Gruppe `navigation` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `navigation` | 5 | id | 0 | 0 | utf8mb4 | 20 | R 1 / W 1 | CreateNavi.cs, LoadNavigation.cs |

### Gruppe `oilstation` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `oilstation` | 7 | id | 1 | 1 | utf8mb3 | 40 | R 1 / W 5 | CreateFuelstation.cs, OilPumpHandler.cs, LoadOilPump.cs |

### Gruppe `paintball` (2 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `paintball` | 2 | id | 0 | 0 | utf8mb4 | 3 | R 1 / W 0 | LoadPaintball.cs |
| `paintball_respawn` | 5 | id | 0 | 0 | utf8mb3 | 71 | R 1 / W 0 | PaintballHandler.cs |

### Gruppe `ped` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `ped` | 8 | id | 0 | 0 | utf8mb4 | 79 | R 1 / W 1 | CreatePed.cs, LoadPeds.cs |

### Gruppe `playerlist` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `playerlist` | 3 | **kein PK** | 1 | 0 | utf8mb4 | 0 | R 0 / W 2 | SaveThreads.cs |

### Gruppe `prison` (2 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `prison_cell` | 8 | cell_ID | 0 | 0 | utf8mb3 | 7 | R 1 / W 2 | CreateCell.cs, LoadCell.cs |
| `prison_leave` | 4 | leave_ID | 0 | 0 | utf8mb3 | 2 | R 1 / W 1 | CreateCell.cs, CellHandler.cs |

### Gruppe `quizfight` (3 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `quizfight_category` | 2 | id | 0 | 0 | latin1 | 0 | nicht verwendet |  |
| `quizfight_question` | 6 | id | 0 | 0 | latin1 | 0 | nicht verwendet |  |
| `quizfight_stats` | 3 | **kein PK** | 1 | 0 | latin1 | 0 | nicht verwendet |  |

### Gruppe `redeem` (3 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `redeem_codes` | 11 | id | 0 | 0 | utf8mb4 | 0 | R 3 / W 2 | RedeemHandler.cs, LaptopGiftsEvent.cs |
| `redeem_log` | 4 | **kein PK** | 0 | 0 | utf8mb4 | 0 | R 0 / W 1 | LaptopGiftsEvent.cs |
| `redeem_redemptions` | 4 | **kein PK** | 0 | 0 | utf8mb4 | 0 | R 1 / W 1 | RedeemHandler.cs |

### Gruppe `respawn` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `respawn_point` | 5 | **kein PK** | 0 | 0 | utf8mb4 | 0 | R 0 / W 2 | CreateHospital.cs, SetFraction.cs |

### Gruppe `roulette` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `roulette_position` | 4 | id | 0 | 0 | utf8mb3 | 8 | R 1 / W 0 | LoadRoulette.cs |

### Gruppe `server` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `server_informations` | 2 | **kein PK** | 0 | 0 | utf8mb4 | 0 | R 0 / W 2 | SaveThreads.cs |

### Gruppe `shop` (2 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `shop` | 22 | id | 2 | 2 | utf8mb4 | 55 | R 1 / W 4 | CreateShop.cs, ShopHandler.cs, LoadShop.cs |
| `shop_item` | 5 | **kein PK** | 1 | 0 | utf8mb3 | 465 | R 2 / W 3 | ShopHandler.cs |

### Gruppe `slots` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `slots_position` | 3 | **kein PK** | 0 | 0 | utf8mb3 | 46 | R 1 / W 0 | LoadRoulette.cs |

### Gruppe `speed` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `speed_camera` | 6 | id | 0 | 0 | utf8mb3 | 7 | R 1 / W 1 | CreateFarm.cs, LoadSpeedCamera.cs |

### Gruppe `storage` (4 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `storage` | 10 | id | 0 | 0 | utf8mb3 | 525 | R 2 / W 12 | CreateHouse.cs, StorageHandler.cs, CheckVariables.cs … |
| `storage_inventory` | 3 | **kein PK** | 1 | 0 | utf8mb3 | 0 | R 1 / W 2 | StorageHandler.cs |
| `storage_key` | 2 | **kein PK** | 1 | 0 | utf8mb3 | 635 | R 2 / W 3 | StorageHandler.cs, KeySystem.cs, KeySystemEvent.cs |
| `storage_upgrade` | 3 | **kein PK** | 1 | 0 | utf8mb3 | 0 | R 1 / W 3 | CheckVariables.cs, StorageEvent.cs |

### Gruppe `szenario` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `szenario` | 25 | id | 0 | 0 | latin1 | 3 | R 2 / W 1 | SzenarioHandler.cs, LoadSzenario.cs |

### Gruppe `tattoo` (3 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `tattoo_list` | 7 | id | 0 | 0 | utf8mb4 | 384 | R 2 / W 0 | TattooHandler.cs, LoadTattoo.cs |
| `tattoo_shop` | 8 | id | 1 | 1 | latin1 | 6 | R 1 / W 1 | TattooHandler.cs, LoadTattoo.cs |
| `tattoo_shop_items` | 2 | **kein PK** | 1 | 0 | latin1 | 440 | R 1 / W 0 | TattooHandler.cs |

### Gruppe `training` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `training_positions` | 9 | id | 0 | 0 | utf8mb4 | 0 | R 1 / W 0 | LoadTraining.cs |

### Gruppe `tuning` (3 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `tuning_category` | 6 | id | 0 | 0 | utf8mb4 | 47 | R 1 / W 0 | LoadTuning.cs |
| `tuning_location` | 5 | **kein PK** | 1 | 0 | latin1 | 18 | R 1 / W 0 | TuningStoreHandler.cs |
| `tuning_store` | 8 | id | 1 | 1 | latin1 | 6 | R 1 / W 1 | TuningStoreHandler.cs, LoadTuning.cs |

### Gruppe `users` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `users` | 12 | **kein PK** | 0 | 0 | utf8mb4 | 0 | R 0 / W 2 | LspdDienstblattSync.cs |

### Gruppe `vehicle` (4 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `vehicle_gloveboxinventory` | 3 | **kein PK** | 2 | 2 | latin1 | 0 | R 1 / W 3 | VehicleHandler.cs |
| `vehicle_inventory` | 3 | **kein PK** | 2 | 2 | latin1 | 0 | R 1 / W 4 | VehicleHandler.cs |
| `vehicle_key` | 2 | **kein PK** | 2 | 2 | latin1 | 1 | R 7 / W 3 | VehicleHandler.cs, Garage.cs, KeySystem.cs … |
| `vehicle_tuningtime` | 2 | **kein PK** | 1 | 0 | utf8mb3 | 0 | R 1 / W 5 | SaveThreads.cs, PaymentEvent.cs |

### Gruppe `vehicles` (2 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `vehicles` | 16 | id | 0 | 0 | utf8mb4 | 765 | R 41 / W 0 | HouseHandler.cs, VehicleShopHandler.cs, VehicleHandler.cs … |
| `vehicles_dumb` | 15 | id | 0 | 0 | utf8mb4 | 812 | nicht verwendet |  |

### Gruppe `vehicleshop` (4 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `vehicleshop` | 23 | id | 0 | 0 | utf8mb4 | 19 | R 1 / W 6 | CreateVehicleShop.cs, VehicleShopHandler.cs, LoadVehicleshop.cs |
| `vehicleshop_displayvehicle` | 10 | id | 0 | 0 | utf8mb4 | 146 | R 1 / W 1 | CreateVehicleShop.cs, LoadVehicleshop.cs |
| `vehicleshop_vehicles` | 3 | **kein PK** | 2 | 2 | utf8mb3 | 114 | R 1 / W 2 | VehicleShopHandler.cs |
| `vehicleshop_vehicles_rotation` | 3 | **kein PK** | 2 | 2 | utf8mb3 | 372 | R 2 / W 0 | VehicleShopHandler.cs |

### Gruppe `walkingstylelist` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `walkingstylelist` | 3 | id | 0 | 0 | utf8mb4 | 37 | R 1 / W 0 | LoadAnimation.cs |

### Gruppe `weed` (1 Tabellen)

| Tabelle | Spalten | PK | Idx | FK | Charset | Zeilen (Dump) | Code | Fundstellen |
|---|---|---|---|---|---|---|---|---|
| `weed_plant` | 9 | id | 2 | 2 | utf8mb3 | 0 | R 1 / W 5 | WeedHandler.cs, LoadWeed.cs |

## 6. Spaltenverzeichnis

Typ, NULL-Zulässigkeit, Standardwert und AUTO_INCREMENT aller Spalten.

<details><summary><code>account</code> – 35 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| username | varchar(32) | nein | – |  |
| password | varchar(128) | nein | – |  |
| discordID | bigint | nein | – |  |
| email | mediumtext | nein | – |  |
| regDate | datetime | nein | CURRENT_TIMESTAMP |  |
| donator | tinyint(1) | nein | '0' |  |
| adminLevel | int | nein | '0' |  |
| isInTeam | tinyint(1) | nein | '0' |  |
| socialclub | varchar(128) | nein | ' ' |  |
| socialclubID | bigint | nein | '0' |  |
| failedLogins | int | nein | '0' |  |
| banned | tinyint(1) | nein | '0' |  |
| warns | int | nein | '0' |  |
| spec | tinyint(1) | nein | '0' |  |
| timeban | datetime | nein | '0000-00-00 00:00:00' |  |
| code | int | nein | '0' |  |
| auth | int | nein | '0' |  |
| error | int | nein | '0' |  |
| birthdate | datetime | nein | '0000-00-00 00:00:00' |  |
| adminjail | varchar(255) | ja | NULL |  |
| adminjailoldx | float | ja | NULL |  |
| adminjailoldy | float | ja | NULL |  |
| adminjailoldz | float | ja | NULL |  |
| adminjailreason | float | ja | NULL |  |
| adminjailtime | datetime | ja | NULL |  |
| cpjail | varchar(255) | ja | NULL |  |
| cpjailcheckpointsdone | varchar(255) | ja | NULL |  |
| cpjailcheckpointstotal | varchar(255) | ja | NULL |  |
| cpjailoldx | float | ja | NULL |  |
| cpjailoldy | float | ja | NULL |  |
| cpjailoldz | float | ja | NULL |  |
| cpjailreason | float | ja | NULL |  |
| frakver | float | ja | NULL |  |
| teamver | float | ja | NULL |  |

</details>

<details><summary><code>account_permission</code> – 54 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| accID | int unsigned | nein | – |  |
| g_team | tinyint(1) | nein | '0' |  |
| g_gamedesign | tinyint(1) | nein | '0' |  |
| g_developer | tinyint(1) | nein | '0' |  |
| g_teamManagement | tinyint(1) | nein | '0' |  |
| g_fractionManagement | tinyint(1) | nein | '0' |  |
| cmd_adminChat | tinyint(1) | nein | '0' |  |
| cmd_adminfreeze | tinyint(1) | nein | '0' |  |
| cmd_adminisland | tinyint(1) | nein | '0' |  |
| cmd_adminvehicle | tinyint(1) | nein | '0' |  |
| cmd_announce | tinyint(1) | nein | '0' |  |
| cmd_back | tinyint(1) | nein | '0' |  |
| cmd_ban | tinyint(1) | nein | '0' |  |
| cmd_checkweed | tinyint(1) | nein | '0' |  |
| cmd_event | tinyint(1) | nein | '0' |  |
| cmd_fixveh | tinyint(1) | nein | '0' |  |
| cmd_gethere | tinyint(1) | nein | '0' |  |
| cmd_getveh | tinyint(1) | nein | '0' |  |
| cmd_giveitem | tinyint(1) | nein | '0' |  |
| cmd_givepayday | tinyint(1) | nein | '0' |  |
| cmd_gotoveh | tinyint(1) | nein | '0' |  |
| cmd_infect | tinyint(1) | nein | '0' |  |
| cmd_kick | tinyint(1) | nein | '0' |  |
| cmd_mveh | tinyint(1) | nein | '0' |  |
| cmd_remmveh | tinyint(1) | nein | '0' |  |
| cmd_remnews | tinyint(1) | nein | '0' |  |
| cmd_remobj | tinyint(1) | nein | '0' |  |
| cmd_remped | tinyint(1) | nein | '0' |  |
| cmd_remveh | tinyint(1) | nein | '0' |  |
| cmd_remweed | tinyint(1) | nein | '0' |  |
| cmd_restart | tinyint(1) | nein | '0' |  |
| cmd_revive | tinyint(1) | nein | '0' |  |
| cmd_rocketall | tinyint(1) | nein | '0' |  |
| cmd_sethousegarage | tinyint(1) | nein | '0' |  |
| cmd_sethousegarageamount | tinyint(1) | nein | '0' |  |
| cmd_setped | tinyint(1) | nein | '0' |  |
| cmd_spy | tinyint(1) | nein | '0' |  |
| cmd_stp | tinyint(1) | nein | '0' |  |
| cmd_supportComputer | tinyint(1) | nein | '0' |  |
| cmd_teamChat | tinyint(1) | nein | '0' |  |
| cmd_togglechat | tinyint(1) | nein | '0' |  |
| cmd_tp | tinyint(1) | nein | '0' |  |
| cmd_tphouse | tinyint(1) | nein | '0' |  |
| cmd_veh | tinyint(1) | nein | '0' |  |
| cmd_w | tinyint(1) | nein | '0' |  |
| cmd_weather | tinyint(1) | nein | '0' |  |
| a_fullaccess | tinyint(1) | nein | '0' |  |
| a_log | tinyint(1) | nein | '0' |  |
| a_tickets | tinyint(1) | nein | '0' |  |
| a_whitelist | tinyint(1) | nein | '0' |  |
| a_pool | tinyint(1) | nein | '0' |  |
| a_spielerlebnis | tinyint(1) | nein | '0' |  |
| a_einreiseamt | tinyint(1) | nein | '0' |  |
| a_carprices | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>acp_questions</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – |  |
| qid | int | ja | '0' |  |
| question | varchar(255) | ja | '0' |  |
| answer | varchar(255) | ja | '0' |  |
| admid | int | ja | '0' |  |
| time | datetime | ja | NULL |  |

</details>

<details><summary><code>acp_watchlist</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – | PK AUTO_INCREMENT |
| accountID | int unsigned | nein | – |  |
| characterID | int unsigned | nein | – |  |
| text | varchar(512) | ja | '0' |  |
| timestamp | datetime | ja | NULL |  |
| adminAccountID | int unsigned | nein | – |  |
| disabled | int | ja | '0' |  |

</details>

<details><summary><code>acp_whitelist</code> – 16 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – | PK AUTO_INCREMENT |
| admID | varchar(255) | ja | '0' |  |
| admID2 | varchar(255) | ja | NULL |  |
| forumID | int | ja | '0' |  |
| forumname | varchar(255) | ja | '0' |  |
| ingamename | varchar(255) | ja | 'Kein Ingame Name' |  |
| time | datetime | ja | NULL |  |
| text | varchar(512) | ja | '0' |  |
| age | int | ja | '0' |  |
| status | varchar(255) | ja | '0' |  |
| social | varchar(255) | ja | '0' |  |
| f1 | varchar(255) | ja | '0' |  |
| f2 | varchar(255) | ja | '0' |  |
| f3 | varchar(255) | ja | '0' |  |
| f4 | varchar(255) | ja | '0' |  |
| f5 | varchar(255) | ja | '0' |  |

</details>

<details><summary><code>animation_list</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| displayName | varchar(128) | nein | – |  |
| animType | int | nein | – |  |
| animDict | varchar(128) | nein | – |  |
| animName | varchar(128) | nein | – |  |
| animFlag | int | nein | – |  |
| isPlayerAnim | tinyint(1) | nein | '1' |  |

</details>

<details><summary><code>animation_type</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| typeName | varchar(64) | nein | – |  |

</details>

<details><summary><code>atm</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| atmname | varchar(64) | nein | 'Geldautomat' |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| money | double(12,2) | nein | '1000000.00' |  |

</details>

<details><summary><code>barbershop</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(128) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| ownerBusinessID | int unsigned | ja | NULL |  |
| price | double(12,2) | nein | '1650000.00' |  |

</details>

<details><summary><code>betakeys</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| Key | varchar(24) | nein | – | PK  |
| created | datetime | nein | CURRENT_TIMESTAMP |  |
| Used | tinyint(1) | nein | '0' |  |
| discordID | bigint unsigned | ja | NULL |  |

</details>

<details><summary><code>blips</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| name | varchar(64) | nein | – |  |
| blipID | int | nein | – |  |
| colorID | int | nein | – |  |

</details>

<details><summary><code>business</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(32) | nein | – |  |
| money | double(12,2) | nein | '0.00' |  |
| ownHouse | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>business_member</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| businessID | int unsigned | nein | – |  |
| memberCharacterID | int unsigned | nein | – |  |
| owner | tinyint(1) | nein | '0' |  |
| coOwner | tinyint(1) | nein | '0' |  |
| bankPermission | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>business_store_order</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| businessID | int unsigned | nein | – |  |
| itemID | int unsigned | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>camper_inv</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| vehID | int unsigned | nein | – |  |
| itemID | int unsigned | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>character_ammo_evidence</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint | nein | – | PK AUTO_INCREMENT |
| character_id | int | ja | NULL |  |
| drop_time | datetime | ja | NULL |  |
| fingerprint | float | ja | NULL |  |
| killer_character_id | int | ja | NULL |  |
| weapon_hash | varchar(255) | ja | NULL |  |

</details>

<details><summary><code>character_backpack_inventory</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int unsigned | nein | – |  |
| item_ID | int unsigned | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>character_chats</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| chatID | int unsigned | nein | – | PK AUTO_INCREMENT |
| firstNumber | int | nein | – |  |
| secondNumber | int | nein | – |  |
| lastChatMsg | datetime | nein | CURRENT_TIMESTAMP |  |
| deletedFirst | tinyint(1) | nein | '0' |  |
| deletedSecond | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>character_chats_msg</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint | nein | – | PK AUTO_INCREMENT |
| chatID | int | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |
| senderNumber | int | nein | – |  |
| text | mediumtext | nein | – |  |

</details>

<details><summary><code>character_christmas_2020</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int | nein | – |  |
| day | int | nein | – |  |
| took | tinyint(1) | nein | – |  |

</details>

<details><summary><code>character_christmas_2021</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int | nein | – |  |
| day | int | nein | – |  |
| took | tinyint(1) | nein | – |  |

</details>

<details><summary><code>character_cloth</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int unsigned | nein | – |  |
| cloth_slot | int | nein | – |  |
| cloth_drawable | int | nein | – |  |
| cloth_texture | int | nein | – |  |

</details>

<details><summary><code>character_clothoutfit_names</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| characterID | int unsigned | nein | – |  |
| outfitID | int | nein | – |  |
| name | varchar(16) | nein | – |  |

</details>

<details><summary><code>character_clothoutfits</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| characterID | int unsigned | nein | – |  |
| outfitID | int | nein | – |  |
| component | int | nein | – |  |
| drawable | int | nein | – |  |
| texture | int | nein | – |  |
| accessoire | tinyint(1) | nein | – |  |

</details>

<details><summary><code>character_contacts</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | AUTO_INCREMENT |
| characterID | int unsigned | nein | – |  |
| number | int | nein | – |  |
| name | varchar(128) | nein | – |  |
| favorite | float | ja | NULL |  |

</details>

<details><summary><code>character_crime</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| character_id | int unsigned | nein | – |  |
| category | int | nein | – |  |
| paragraph | int | nein | – |  |
| givenBy | varchar(128) | nein | 'Staat' |  |
| dateTime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>character_decorations</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int unsigned | nein | – |  |
| tattooCollection | bigint | nein | – |  |
| tattooOverlay | bigint | nein | – |  |

</details>

<details><summary><code>character_easter</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| characterID | int unsigned | nein | – |  |
| found | int | nein | – |  |

</details>

<details><summary><code>character_emails</code> – 11 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – | PK AUTO_INCREMENT |
| body | float | ja | NULL |  |
| character_id | int | ja | NULL |  |
| crime_category | float | ja | NULL |  |
| crime_paragraph | float | ja | NULL |  |
| date | datetime | ja | NULL |  |
| fine | varchar(255) | ja | NULL |  |
| paid | int | ja | NULL |  |
| read | float | ja | NULL |  |
| sender | float | ja | NULL |  |
| subject | varchar(255) | ja | NULL |  |

</details>

<details><summary><code>character_facefeature</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int unsigned | nein | – |  |
| faceFeatureID | int | nein | – |  |
| faceFeatureValue | float | nein | – |  |

</details>

<details><summary><code>character_headoverlay</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int unsigned | nein | – |  |
| id | int | nein | – |  |
| head_index | int | nein | – |  |
| opacity | float | nein | – |  |
| color | int | nein | – |  |
| secondaryColor | int | nein | – |  |

</details>

<details><summary><code>character_inventory</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int unsigned | nein | – |  |
| item_ID | int unsigned | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>character_lspd_information</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int unsigned | nein | – |  |
| house | varchar(64) | nein | – |  |
| belong | varchar(126) | nein | – |  |
| note | mediumtext | nein | – |  |
| fingerprint | float | ja | NULL |  |
| fingerprint_expires_at | float | ja | NULL |  |

</details>

<details><summary><code>character_owngoods</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int unsigned | nein | – |  |
| cloth_itemid | int unsigned | nein | – |  |

</details>

<details><summary><code>character_properties</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int unsigned | nein | – |  |
| prop_slot | int | nein | – |  |
| prop_drawable | int | nein | – |  |
| prop_texture | int | nein | – |  |

</details>

<details><summary><code>character_skin</code> – 8 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int unsigned | nein | – |  |
| mother | int | nein | – |  |
| father | int | nein | – |  |
| shape | float | nein | – |  |
| skin | float | nein | – |  |
| hairPrimary | int | nein | – |  |
| hairSecondary | int | nein | – |  |
| eyeColor | int | nein | – |  |

</details>

<details><summary><code>character_spind</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| amount | int | ja | NULL |  |
| characterid | int | ja | NULL |  |
| itemid | int | ja | NULL |  |

</details>

<details><summary><code>character_vehicles</code> – 33 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| vehicleID | int unsigned | nein | – |  |
| ownerCharacterID | int unsigned | ja | NULL |  |
| numberPlate | varchar(12) | nein | – |  |
| buyTime | datetime | nein | CURRENT_TIMESTAMP |  |
| lastUsed | datetime | nein | CURRENT_TIMESTAMP |  |
| x | double(14,5) | nein | – |  |
| y | double(14,5) | nein | – |  |
| z | double(14,5) | nein | – |  |
| r | float | nein | – |  |
| fuel | double(8,2) | nein | '15.00' |  |
| km | double(12,3) | nein | '0.000' |  |
| door | tinyint(1) | nein | '1' |  |
| engine | tinyint(1) | nein | '0' |  |
| primaryColor | int | nein | '0' |  |
| secondaryColor | int | nein | '0' |  |
| inGarage | tinyint(1) | nein | '1' |  |
| garageID | int unsigned | nein | '6' |  |
| fractionID | int unsigned | ja | NULL |  |
| businessID | int unsigned | ja | NULL |  |
| towed | tinyint(1) | nein | '0' |  |
| alarm | tinyint(1) | nein | '0' |  |
| gps | tinyint(1) | nein | '0' |  |
| tuning | tinyint(1) | nein | '0' |  |
| request | tinyint(1) | nein | '0' |  |
| sender | tinyint(1) | nein | '0' |  |
| hasNeon | tinyint(1) | nein | '0' |  |
| neonRed | int | nein | '0' |  |
| neonGreen | int | nein | '0' |  |
| neonBlue | int | nein | '0' |  |
| colorHeadlights | int | nein | '0' |  |
| nontradeable | tinyint(1) | nein | '0' |  |
| note | text | ja | – |  |

</details>

<details><summary><code>character_vehicles_sync</code> – 15 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| vehID | int unsigned | nein | – |  |
| health | double(12,5) | nein | '1000.00000' |  |
| wheel0 | int | nein | '0' |  |
| wheel1 | int | nein | '0' |  |
| wheel2 | int | nein | '0' |  |
| wheel3 | int | nein | '0' |  |
| dirtLevel | int | nein | '0' |  |
| door0 | int | nein | '1' |  |
| door1 | int | nein | '1' |  |
| door2 | int | nein | '1' |  |
| door3 | int | nein | '1' |  |
| window0 | int | nein | '0' |  |
| window1 | int | nein | '0' |  |
| window2 | int | nein | '0' |  |
| window3 | int | nein | '0' |  |

</details>

<details><summary><code>character_vehicles_tuning</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| vehicleID | int unsigned | nein | – |  |
| type | int | nein | – |  |
| value | int | nein | – |  |

</details>

<details><summary><code>character_weapons</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| character_id | int unsigned | nein | – |  |
| weaponHash | varchar(128) | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>characters</code> – 111 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| account_id | int unsigned | nein | – |  |
| amount | int | nein | '0' |  |
| createdDate | datetime | nein | CURRENT_TIMESTAMP |  |
| lastLogin | datetime | ja | NULL |  |
| birthDate | varchar(64) | nein | '12.12.2000' |  |
| firstname | varchar(64) | nein | – |  |
| lastname | varchar(64) | nein | – |  |
| gender | tinyint(1) | nein | '0' |  |
| created | tinyint(1) | ja | '0' |  |
| ped | bigint | nein | '0' |  |
| x | double(14,5) | nein | '0.00000' |  |
| y | double(14,5) | nein | '0.00000' |  |
| z | double(14,5) | nein | '0.00000' |  |
| health | int | nein | '100' |  |
| armor | int | nein | '0' |  |
| food | int | nein | '100' |  |
| thirst | int | nein | '100' |  |
| level | int | nein | '1' |  |
| exp | int | nein | '0' |  |
| paydayTime | int | nein | '3600' |  |
| moneyHand | double(12,2) | nein | '2500.00' |  |
| moneyBank | double(12,2) | nein | '6500.00' |  |
| bankID | varchar(64) | nein | '  ' |  |
| workedMoney | double(12,2) | nein | '0.00' |  |
| phoneNumber | int | nein | '0' |  |
| flightMode | tinyint(1) | nein | '0' |  |
| background | int | nein | '1' |  |
| car | tinyint(1) | nein | '0' |  |
| truck | tinyint(1) | nein | '0' |  |
| bike | tinyint(1) | nein | '0' |  |
| boat | tinyint(1) | nein | '0' |  |
| planeA | tinyint(1) | nein | '0' |  |
| planeB | tinyint(1) | nein | '0' |  |
| weapon | tinyint(1) | nein | '0' |  |
| firstAid | tinyint(1) | nein | '0' |  |
| transport | tinyint(1) | nein | '0' |  |
| fractionID | int unsigned | ja | NULL |  |
| fracRank | int | nein | '0' |  |
| fracFight | tinyint(1) | nein | '0' |  |
| duty | tinyint(1) | nein | '0' |  |
| specialduty | tinyint(1) | nein | '0' |  |
| inPrison | tinyint(1) | nein | '0' |  |
| prisonTime | int | nein | '0' |  |
| inPrisonX | double(10,5) | nein | '0.00000' |  |
| inPrisonY | double(10,5) | nein | '0.00000' |  |
| inPrisonZ | double(10,5) | nein | '0.00000' |  |
| inPrisonCell | int | nein | '0' |  |
| revived | tinyint(1) | nein | '0' |  |
| dead | tinyint(1) | nein | '0' |  |
| deathTime | int | nein | '0' |  |
| respawnTime | int | nein | '0' |  |
| respawn | tinyint(1) | nein | '0' |  |
| cuffed | tinyint(1) | nein | '0' |  |
| masked | tinyint(1) | nein | '0' |  |
| anim1 | int | nein | '-1' |  |
| anim2 | int | nein | '-1' |  |
| anim3 | int | nein | '-1' |  |
| anim4 | int | nein | '-1' |  |
| anim5 | int | nein | '-1' |  |
| anim6 | int | nein | '-1' |  |
| anim7 | int | nein | '-1' |  |
| anim8 | int | nein | '-1' |  |
| anim9 | int | nein | '-1' |  |
| ownHouse | int | ja | '-1' |  |
| ownStorage | tinyint(1) | nein | '0' |  |
| jobID | int | nein | '0' |  |
| partnerPayday | double(12,2) | nein | '0.00' |  |
| healthInsurance | tinyint(1) | nein | '0' |  |
| inBusiness | tinyint(1) | nein | '0' |  |
| businessID | int unsigned | ja | NULL |  |
| marriedCharacterID | int unsigned | ja | NULL |  |
| drunkLevel | double(6,2) | nein | '0.00' |  |
| dienstnummer | varchar(4) | nein | – |  |
| gtf | tinyint(1) | nein | '0' |  |
| fmedic | tinyint(1) | nein | '0' |  |
| swatchief | tinyint(1) | nein | '0' |  |
| hrtchief | tinyint(1) | nein | '0' |  |
| sfchief | tinyint(1) | nein | '0' |  |
| secrservchief | tinyint(1) | nein | '0' |  |
| swatcn | varchar(50) | nein | – |  |
| hrtcn | varchar(50) | nein | – |  |
| sfcn | varchar(50) | nein | – |  |
| secrservcn | varchar(50) | nein | – |  |
| frakInvite | datetime | ja | NULL |  |
| frakSperre | datetime | ja | NULL |  |
| suspend | datetime | ja | NULL |  |
| licenseSperreCar | datetime | ja | NULL |  |
| licenseSperreTruck | datetime | ja | NULL |  |
| licenseSperreBike | datetime | ja | NULL |  |
| licenseSperreBoat | datetime | ja | NULL |  |
| licenseSperrePlaneA | datetime | ja | NULL |  |
| licenseSperrePlaneB | datetime | ja | NULL |  |
| licenseSperreWeapon | datetime | ja | NULL |  |
| licenseSperreTransport | datetime | ja | NULL |  |
| civilduty | tinyint(1) | nein | '0' |  |
| civilduty_active | tinyint(1) | nein | '0' |  |
| civilduty_firstname | varchar(64) | ja | NULL |  |
| civilduty_lastname | varchar(64) | ja | NULL |  |
| trainingLevel | int | nein | '100' |  |
| dailyBonus | int | nein | '0' |  |
| double_xp_until | datetime | ja | NULL |  |
| double_farming_until | datetime | ja | NULL |  |
| double_payday_until | datetime | ja | NULL |  |
| adminJail | tinyint(1) | nein | '0' |  |
| adminJailTime | datetime | ja | NULL |  |
| adminJailReason | text | ja | – |  |
| adminJailOldX | double(10,5) | nein | '0.00000' |  |
| adminJailOldY | double(10,5) | nein | '0.00000' |  |
| adminJailOldZ | double(10,5) | nein | '0.00000' |  |
| usedDailyBonus | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>cloth_change</code> – 8 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| Name | varchar(64) | nein | – |  |
| distance | double(10,5) | nein | '5.00000' |  |
| fracID | int unsigned | ja | NULL |  |
| invisible | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>clothgoods</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| clothShopID | int | nein | – |  |
| clothItemID | int | nein | – |  |

</details>

<details><summary><code>clothitem</code> – 9 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| clothName | varchar(64) | nein | – |  |
| component | int | nein | – |  |
| drawable | int | nein | – |  |
| texture | int | nein | – |  |
| price | double(12,2) | nein | – |  |
| gender | int | nein | – |  |
| accessoire | tinyint(1) | nein | – |  |
| notiz | varchar(255) | nein | – |  |

</details>

<details><summary><code>clothshop</code> – 9 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| name | varchar(64) | nein | – |  |
| money | double(12,2) | nein | '0.00' |  |
| distance | double(10,5) | nein | '7.00000' |  |
| invisible | tinyint(1) | nein | '0' |  |
| disabled | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>cp_calendar</code> – 9 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| title | varchar(64) | nein | – |  |
| start | date | nein | – |  |
| end | date | nein | – |  |
| allDay | tinyint(1) | nein | – |  |
| url | varchar(128) | nein | – |  |
| backgroundColor | varchar(7) | nein | – |  |
| borderColor | varchar(7) | nein | – |  |
| visibility | int | nein | – |  |
| cancel | int | nein | '0' |  |

</details>

<details><summary><code>createammu</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| gunname | varchar(64) | nein | – |  |
| charID | int | nein | – |  |
| dateTime | datetime | nein | – |  |

</details>

<details><summary><code>creategun</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| gunname | varchar(64) | nein | – |  |
| charID | int unsigned | nein | – |  |
| dateTime | datetime | nein | – |  |

</details>

<details><summary><code>crime_category</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| category | text | nein | – |  |

</details>

<details><summary><code>crime_paragraph</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| paragraph_id | int | nein | – | PK  |
| paragraph_text | varchar(128) | nein | – |  |
| category_id | int | nein | – | PK  |
| price | double(12,2) | nein | – |  |
| jailtime | int | nein | – |  |

</details>

<details><summary><code>dealer</code> – 11 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float | nein | – |  |
| ped | varchar(64) | nein | 'u_m_y_hippie_01' |  |
| owningFractionID | int | nein | '0' |  |
| lastFight | datetime | nein | CURRENT_TIMESTAMP |  |
| nextRotation | datetime | nein | CURRENT_TIMESTAMP |  |
| ignoreRotation | tinyint(1) | nein | '1' |  |
| description | varchar(128) | nein | ' ' |  |

</details>

<details><summary><code>dealer_items</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| dealerID | int | nein | – |  |
| itemID | int | nein | – |  |
| min | double(12,2) | nein | – |  |
| max | double(12,2) | nein | – |  |
| function | varchar(256) | nein | – |  |

</details>

<details><summary><code>dealer_position</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | double(10,5) | nein | – |  |

</details>

<details><summary><code>deathreason</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| deathHash | bigint | nein | – |  |
| deathReason | varchar(128) | nein | – |  |
| deathTime | int | nein | – |  |
| deathOutputText | varchar(128) | nein | ' ' |  |

</details>

<details><summary><code>doors</code> – 15 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(64) | nein | – |  |
| hashID | bigint | nein | '-1' |  |
| objectName | varchar(128) | nein | '' |  |
| locked | tinyint(1) | nein | '1' |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| fraction_id | int | nein | '-1' |  |
| distance | double(10,5) | nein | '1.50000' |  |
| breakable | tinyint(1) | nein | '0' |  |
| breaktime | int | nein | '60' |  |
| itemID | int | nein | '-1' |  |
| isHouseDoor | tinyint(1) | nein | '0' |  |
| houseID | int | nein | '0' |  |

</details>

<details><summary><code>event_objects</code> – 10 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float | nein | '0' |  |
| object | int | nein | – |  |
| giveItemID | int | nein | – |  |
| collected | tinyint(1) | nein | '0' |  |
| removeAfterCollect | tinyint(1) | nein | '1' |  |
| disabled | tinyint(1) | nein | '1' |  |

</details>

<details><summary><code>farming_field</code> – 14 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(128) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| itemID | int | nein | – |  |
| minAmount | int | nein | – |  |
| maxAmount | int | nein | – |  |
| distance | double(10,5) | nein | '5.00000' |  |
| farmingTime | int | nein | '5' |  |
| needItem | int | nein | '-1' |  |
| animDict | varchar(128) | nein | 'anim@mp_snowball' |  |
| animName | varchar(64) | nein | 'pickup_snowball' |  |
| animFlag | int | nein | '15' |  |

</details>

<details><summary><code>farming_process_inventory</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| characterID | int | nein | – |  |
| farmingProcessID | int | nein | – |  |
| itemID | int | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>farming_processor</code> – 11 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(64) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| itemID | int | nein | – |  |
| Amount | int | nein | – |  |
| outgoingItemID | int | nein | – |  |
| outgoingAmount | int | nein | – |  |
| time | int | nein | – |  |
| fractionID | int | nein | '0' |  |

</details>

<details><summary><code>farming_sell</code> – 10 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – | PK AUTO_INCREMENT |
| name | varchar(64) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float | nein | – |  |
| itemID | int | nein | – |  |
| amount | int | nein | – |  |
| price | double(12,2) | nein | – |  |
| fractionID | int | nein | '-1' |  |

</details>

<details><summary><code>fishing_position</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |

</details>

<details><summary><code>fraction</code> – 10 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK  |
| name | varchar(64) | nein | – |  |
| storageX | double(10,5) | nein | '0.00000' |  |
| storageY | double(10,5) | nein | '0.00000' |  |
| storageZ | double(10,5) | nein | '0.00000' |  |
| money | double(12,2) | nein | '150000.00' |  |
| storageSize | double(12,2) | nein | '500.00' |  |
| blipColor | int | nein | '0' |  |
| vehColor | int | nein | '0' |  |
| fractionGarage | int unsigned | ja | '6' |  |

</details>

<details><summary><code>fraction_bank</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| fractionID | int unsigned | nein | – |  |

</details>

<details><summary><code>fraction_clothgoods</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| fractionID | int unsigned | nein | – |  |
| clothID | int unsigned | nein | – |  |
| isgtf | tinyint(1) | nein | '0' |  |
| isfmedic | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>fraction_enter</code> – 9 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(64) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| fractionID | int unsigned | nein | – |  |
| interiorID | int unsigned | nein | '17' |  |
| locked | tinyint(1) | nein | '1' |  |
| breakable | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>fraction_interaction</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(64) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| fractionID | int unsigned | nein | – |  |

</details>

<details><summary><code>fraction_inventory</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| fractionID | int unsigned | nein | – |  |
| itemID | int unsigned | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>fraction_laboratory</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| fraction_id | int | nein | – |  |
| item_ID | int | nein | – |  |
| character_id | int unsigned | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>fraction_laboratory_inventory</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| amount | int | ja | NULL |  |
| characterid | int | ja | NULL |  |
| itemid | int | ja | NULL |  |

</details>

<details><summary><code>fraction_payday</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| fractionID | int unsigned | nein | – |  |
| fractionRank | int | nein | – |  |
| amount | double(12,2) | nein | – |  |

</details>

<details><summary><code>fraction_special_cap</code> – 1 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – | PK AUTO_INCREMENT |

</details>

<details><summary><code>fraction_spind</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| amount | int | ja | NULL |  |
| characterid | int | ja | NULL |  |
| itemid | int | ja | NULL |  |

</details>

<details><summary><code>fraction_weapon</code> – 10 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| fractionID | int unsigned | nein | – |  |
| title | varchar(128) | nein | – |  |
| description | varchar(256) | nein | – |  |
| function | varchar(256) | nein | – |  |
| fractionRank | int | nein | '1' |  |
| isgtf | tinyint(1) | nein | '0' |  |
| isfmedic | tinyint(1) | nein | '0' |  |
| type | tinyint(1) | nein | '0' |  |
| itemID | int | ja | NULL |  |
| price | double(12,2) | nein | '0.00' |  |

</details>

<details><summary><code>fuelstation</code> – 13 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| fuelname | varchar(64) | nein | – |  |
| price | double(12,2) | nein | '4500000.00' |  |
| liters | double(10,2) | nein | '300000.00' |  |
| benzin | double(6,3) | nein | '1.800' |  |
| diesel | double(6,3) | nein | '1.300' |  |
| electro | double(6,3) | nein | '0.590' |  |
| kersoin | double(6,3) | nein | '4.120' |  |
| sellable | tinyint(1) | nein | '1' |  |
| owningBusinessID | int unsigned | ja | NULL |  |

</details>

<details><summary><code>fuelstation_fuelpumps</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| fuelstationID | int | nein | – |  |
| type | int | nein | '3' |  |

</details>

<details><summary><code>gangwar_location</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(128) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| distance | decimal(10,5) | nein | '50.00000' |  |

</details>

<details><summary><code>gangwar_spawnloc</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| gangwarLocID | int unsigned | nein | – |  |
| first | tinyint(1) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float(10,5) | nein | – |  |

</details>

<details><summary><code>gangwar_vehspawnloc</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| gangwarLocID | int unsigned | nein | – |  |
| first | tinyint(1) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float(10,5) | nein | – |  |

</details>

<details><summary><code>garages</code> – 10 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float | nein | – |  |
| garageName | varchar(64) | nein | – |  |
| garageType | int | nein | '0' |  |
| fractionID | int unsigned | ja | NULL |  |
| invisible | tinyint(1) | nein | '0' |  |
| ped | varchar(64) | nein | 's_m_y_airworker' |  |

</details>

<details><summary><code>garages_spawnpoint</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| garageID | int unsigned | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float | nein | – |  |

</details>

<details><summary><code>hairstyles</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – |  |
| name | varchar(128) | nein | – |  |
| type | int | nein | – |  |
| price | double(12,2) | nein | – |  |
| barbershopID | int | nein | – |  |
| gender | int | nein | – |  |

</details>

<details><summary><code>hospital</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(128) | nein | – |  |

</details>

<details><summary><code>hospital_loadingpoint</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| hospitalID | int | nein | – |  |

</details>

<details><summary><code>hospital_operating_room</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(64) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | double(12,5) | nein | – |  |
| hospitalID | int | nein | – |  |

</details>

<details><summary><code>house</code> – 22 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| price | double(12,2) | nein | '1000000.00' |  |
| rent | double(10,2) | nein | '150.00' |  |
| renterLimit | int | nein | '2' |  |
| buildingLevel | int | nein | '1' |  |
| interior | int unsigned | nein | '1' |  |
| ownerCharacterID | int unsigned | ja | NULL |  |
| ownerBusinessID | int unsigned | ja | NULL |  |
| sold | tinyint(1) | nein | '0' |  |
| open | tinyint(1) | nein | '0' |  |
| income | double(12,2) | nein | '0.00' |  |
| disabled | tinyint(1) | nein | '0' |  |
| mlo | tinyint(1) | nein | '0' |  |
| hasGarage | tinyint(1) | nein | '0' |  |
| vehLimit | int | nein | '1' |  |
| allowGarage | tinyint | nein | '0' |  |
| hasBasement | tinyint(1) | nein | '0' |  |
| basementWeight | double(12,2) | nein | '100.00' |  |
| housePay | double(12,2) | nein | '0.00' |  |

</details>

<details><summary><code>house_expansion_inventory</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| amount | int | ja | NULL |  |
| houseid | int | ja | NULL |  |
| itemid | int | ja | NULL |  |

</details>

<details><summary><code>house_garagespawnpoint</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| houseID | int unsigned | nein | – |  |
| slot | int | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float(10,5) | nein | – |  |

</details>

<details><summary><code>house_interior</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(128) | nein | – |  |
| locX | double(8,3) | nein | – |  |
| locY | double(8,3) | nein | – |  |
| locZ | double(8,3) | nein | – |  |
| rotation | double(8,3) | nein | '0.000' |  |
| ipl | varchar(128) | nein | – |  |

</details>

<details><summary><code>house_inventory</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| houseID | int unsigned | nein | – |  |
| itemID | int unsigned | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>house_key</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| houseID | int unsigned | nein | – |  |
| characterID | int unsigned | nein | – |  |

</details>

<details><summary><code>house_renter</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| houseID | int unsigned | nein | – |  |
| characterID | int unsigned | nein | – |  |
| rent | double(6,2) | nein | '199.99' |  |

</details>

<details><summary><code>item_list</code> – 11 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| itemID | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(64) | nein | – |  |
| weight | double(6,2) | nein | – |  |
| type_id | int | nein | – |  |
| image | varchar(128) | nein | – |  |
| usable | tinyint(1) | nein | '0' |  |
| value_one | mediumtext | ja | – |  |
| value_two | mediumtext | ja | – |  |
| value_three | mediumtext | ja | – |  |
| description | mediumtext | ja | – |  |
| price | double | nein | '0' |  |

</details>

<details><summary><code>item_seller</code> – 8 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float | nein | – |  |
| name | varchar(64) | nein | – |  |
| ped | varchar(64) | nein | 'ig_car3guy1' |  |
| fractionID | int | nein | '-1' |  |

</details>

<details><summary><code>item_seller_items</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| item_seller_id | int | nein | – |  |
| itemID | int | nein | – |  |
| price | double(12,2) | nein | – |  |
| text | varchar(64) | nein | – |  |
| description | varchar(128) | nein | – |  |
| function | varchar(128) | nein | – |  |

</details>

<details><summary><code>item_type</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| type_id | int | nein | – | PK  |
| type_name | varchar(64) | nein | – |  |

</details>

<details><summary><code>job_position</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| jobID | int | nein | – |  |

</details>

<details><summary><code>jobs</code> – 13 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float | nein | – |  |
| jobID | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(64) | nein | – |  |
| ped | varchar(128) | nein | 'cs_dreyfuss' |  |
| animDict | varchar(128) | nein | 'special_ped@andy_moon@base' |  |
| animName | varchar(128) | nein | 'base' |  |
| money | double(12,2) | nein | '13.53' |  |
| needVeh | tinyint(1) | nein | '0' |  |
| vehID | int | nein | '-1' |  |
| workTime | int | nein | '3' |  |

</details>

<details><summary><code>jumppoint</code> – 11 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| xx | double(10,5) | nein | – |  |
| yy | double(10,5) | nein | – |  |
| zz | double(10,5) | nein | – |  |
| fractionID | int | nein | '-1' |  |
| locked | tinyint(1) | nein | – |  |
| reset_locked_on_start | tinyint(1) | nein | '1' |  |
| description | text | ja | – |  |

</details>

<details><summary><code>jumppoint_interrior</code> – 8 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| ipl | varchar(128) | nein | – |  |
| xx | double(10,5) | nein | – |  |
| yy | double(10,5) | nein | – |  |
| zz | double(10,5) | nein | – |  |

</details>

<details><summary><code>log_acp</code> – 8 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| accountID | int | nein | – |  |
| sanktion | int | nein | – |  |
| count | varchar(64) | nein | – |  |
| reason | varchar(512) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |
| adminID | varchar(255) | nein | – |  |
| disabled | int | nein | '0' |  |

</details>

<details><summary><code>log_acp_access</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| adminID | int | ja | NULL |  |
| accountID | int | nein | – |  |
| characterID | int | nein | – |  |
| titel | varchar(64) | nein | – |  |
| text | varchar(512) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_acp_failedlogin</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| count | varchar(255) | nein | – |  |
| text | varchar(255) | nein | – |  |
| ip | varchar(255) | nein | – |  |
| name | varchar(255) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_acp_gamedesign</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| adminID | int | ja | NULL |  |
| accountID | int | nein | – |  |
| characterID | int | nein | – |  |
| titel | varchar(64) | nein | – |  |
| text | varchar(512) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_acp_general</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| adminID | int | ja | NULL |  |
| accountID | int | nein | – |  |
| characterID | int | nein | – |  |
| titel | varchar(64) | nein | – |  |
| text | varchar(512) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_acp_whitelist</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| adminID | int | ja | NULL |  |
| accountID | int | nein | – |  |
| characterID | int | nein | – |  |
| titel | int | nein | – |  |
| text | varchar(512) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_activity</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| characterID | bigint | nein | – |  |
| day | int | nein | – |  |
| month | int | nein | – |  |
| year | int | nein | – |  |
| time | int | nein | – |  |

</details>

<details><summary><code>log_admin</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| accID | int | nein | – |  |
| type | varchar(64) | nein | – |  |
| text | text | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_anticheat</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| accID | int | nein | – |  |
| charID | int | nein | – |  |
| text | text | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_breaklock</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| vehID | int | nein | – |  |
| dateTime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_bullets</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| day | int | nein | – |  |
| month | int | nein | – |  |
| year | int | nein | – |  |
| hour | int | nein | – |  |
| bullets | int | nein | – |  |

</details>

<details><summary><code>log_business_money</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| total | double(12,2) | nein | – |  |
| amount | double(12,2) | nein | – |  |
| text | text | nein | – |  |
| businessID | int | nein | – |  |
| dateTime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_businessname</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| businessID | int | nein | – |  |
| oldname | varchar(255) | nein | – |  |
| newname | varchar(255) | nein | – |  |
| reason | varchar(255) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |
| adminID | varchar(255) | nein | – |  |

</details>

<details><summary><code>log_company_money</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| companyID | int unsigned | nein | – |  |
| characterID | int unsigned | ja | NULL |  |
| reason | text | nein | – |  |
| amount | double(12,2) | nein | – |  |
| total | double(12,2) | nein | – |  |

</details>

<details><summary><code>log_damageevent</code> – 8 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| damagedCharacterID | int | nein | – |  |
| damage | int | nein | – |  |
| damageFromCharacterID | int | nein | – |  |
| health | int | nein | '0' |  |
| cevlar | int | nein | '0' |  |
| world | int | nein | '0' |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_death</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| otherID | int | nein | – |  |
| text | text | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_fraction_money</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| total | double(12,2) | nein | – |  |
| date | datetime | nein | CURRENT_TIMESTAMP |  |
| amount | double(12,2) | nein | – |  |
| text | text | nein | – |  |
| fractionID | int | nein | – |  |

</details>

<details><summary><code>log_fractionactivity</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| invite | tinyint(1) | nein | – |  |
| fractionID | int | nein | – |  |
| dateTime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_funk</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int unsigned | nein | – |  |
| funk | int | nein | – |  |
| dateTime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_guncreate</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| gunname | varchar(128) | nein | – |  |
| charID | int | nein | – |  |
| dateTime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_itemdelete</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| itemID | int | nein | – |  |
| amount | int | nein | – |  |
| iA | int | nein | – |  |
| isPlayer | tinyint(1) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_itemgive</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| itemID | int | nein | – |  |
| amount | int | nein | – |  |
| givenCharacterID | int | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_itemmove</code> – 8 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| charID | bigint | nein | – |  |
| fromInventory | int | nein | – |  |
| toInventory | int | nein | – |  |
| iaID | int | nein | – |  |
| itemID | int | nein | – |  |
| amount | int | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_itemsgiven</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint | nein | – | PK AUTO_INCREMENT |
| characterName | varchar(128) | nein | – |  |
| itemID | int | nein | – |  |
| amount | int | nein | – |  |
| givenCharacterName | varchar(128) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_itemuse</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| itemID | int | nein | – |  |
| dateTime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_keypresss</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int unsigned | nein | – |  |
| pressedKey | varchar(64) | nein | – |  |
| dateTime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_lifeinvader</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| accID | int | nein | – |  |
| charID | int | nein | – |  |
| msgID | int | nein | – |  |
| text | text | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_login</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(128) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |
| loggedIn | tinyint(1) | nein | '1' |  |

</details>

<details><summary><code>log_lspd_akten</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| category | int | nein | – |  |
| paragraph | int | nein | – |  |
| lspdCharacterID | int | nein | – |  |
| added | tinyint(1) | nein | '1' |  |
| dateTime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_money</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| total | double(16,2) | nein | – |  |
| date | datetime | nein | CURRENT_TIMESTAMP |  |
| amount | double(12,2) | nein | – |  |
| text | text | nein | – |  |
| isBankTransaction | tinyint(1) | nein | – |  |

</details>

<details><summary><code>log_namechange</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| oldname | varchar(255) | nein | – |  |
| newname | varchar(255) | nein | – |  |
| reason | varchar(255) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |
| adminID | varchar(255) | nein | – |  |

</details>

<details><summary><code>log_packgun</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| weapon | varchar(32) | nein | – |  |
| dateTime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_service</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| charID | int | nein | – |  |
| type | varchar(32) | nein | – |  |
| text | text | nein | – |  |
| dateTime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_socialclubchange</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| accountID | int | nein | – |  |
| oldname | varchar(255) | nein | – |  |
| newname | varchar(255) | nein | – |  |
| reason | varchar(255) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |
| adminID | varchar(255) | nein | – |  |

</details>

<details><summary><code>log_support</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| accID | int | nein | – |  |
| charID | int | nein | – |  |
| type | varchar(64) | nein | – |  |
| text | mediumtext | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_test</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| accountID | int | nein | – |  |
| count | varchar(64) | nein | – |  |
| reason | varchar(256) | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |
| adminID | varchar(255) | nein | – |  |

</details>

<details><summary><code>log_tow</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| vehID | int | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_vehicleenterexit</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| characterID | int | nein | – |  |
| vehicleID | int | nein | – |  |
| enter | int | nein | – |  |
| datetime | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_voice</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint unsigned | nein | – | PK AUTO_INCREMENT |
| accID | int | nein | – |  |
| type | varchar(64) | nein | – |  |
| text | mediumtext | nein | – |  |
| time | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>log_weaponammunationcreated</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| characterID | bigint | nein | – |  |
| day | int | nein | – |  |
| month | int | nein | – |  |
| year | int | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>log_weaponcreated</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| characterID | bigint | nein | – |  |
| day | int | nein | – |  |
| month | int | nein | – |  |
| year | int | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>map_objects</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float(10,5) | nein | – |  |
| object | bigint | nein | – |  |
| description | mediumtext | ja | – |  |

</details>

<details><summary><code>navigation</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(64) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| type | int | nein | – |  |

</details>

<details><summary><code>oilstation</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| amount | int | nein | '0' |  |
| price | double(12,2) | nein | '3500000.00' |  |
| ownerBusinessID | int unsigned | ja | NULL |  |

</details>

<details><summary><code>paintball</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK  |
| name | varchar(128) | nein | – |  |

</details>

<details><summary><code>paintball_respawn</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| arenaID | int | nein | – |  |

</details>

<details><summary><code>ped</code> – 8 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float | nein | – |  |
| pedName | varchar(128) | nein | – |  |
| description | mediumtext | ja | – |  |
| disabled | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>playerlist</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| charID | int | nein | '0' |  |
| name | varchar(64) | nein | – |  |
| tsHash | varchar(64) | nein | ' ' |  |

</details>

<details><summary><code>prison_cell</code> – 8 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| cell_ID | int unsigned | nein | – | PK AUTO_INCREMENT |
| inX | double(10,5) | nein | – |  |
| inY | double(10,5) | nein | – |  |
| inZ | double(10,5) | nein | – |  |
| outX | double(10,5) | nein | '0.00000' |  |
| outY | double(10,5) | nein | '0.00000' |  |
| outZ | double(10,5) | nein | '0.00000' |  |
| leaveID | int | nein | '1' |  |

</details>

<details><summary><code>prison_leave</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| leave_ID | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |

</details>

<details><summary><code>quizfight_category</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – | PK AUTO_INCREMENT |
| categoryName | varchar(64) | nein | – |  |

</details>

<details><summary><code>quizfight_question</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – | PK AUTO_INCREMENT |
| category | int | nein | – |  |
| correct | text | nein | – |  |
| wrongOne | text | nein | – |  |
| wrongTwo | text | nein | – |  |
| wrongThree | text | nein | – |  |

</details>

<details><summary><code>quizfight_stats</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| characterID | int | nein | – |  |
| wins | int | nein | – |  |
| lose | int | nein | – |  |

</details>

<details><summary><code>redeem_codes</code> – 11 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| code | varchar(255) | ja | NULL |  |
| created_by_account_id | int | ja | NULL |  |
| created_by_name | datetime | ja | NULL |  |
| current_redeems | float | ja | NULL |  |
| id | int | nein | – | PK AUTO_INCREMENT |
| items_json | text | ja | – |  |
| max_redeems | float | ja | NULL |  |
| money_bank | float | ja | NULL |  |
| money_hand | float | ja | NULL |  |
| vehicles_json | text | ja | – |  |
| created_at | datetime | nein | CURRENT_TIMESTAMP |  |

</details>

<details><summary><code>redeem_log</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| account_id | int | ja | NULL |  |
| account_name | varchar(255) | ja | NULL |  |
| code | varchar(255) | ja | NULL |  |
| code_id | int | ja | NULL |  |

</details>

<details><summary><code>redeem_redemptions</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| account_id | int | ja | NULL |  |
| character_id | int | ja | NULL |  |
| character_name | float | ja | NULL |  |
| code_id | int | ja | NULL |  |

</details>

<details><summary><code>respawn_point</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| insurance | float | ja | NULL |  |
| r | float | ja | NULL |  |
| x | float | ja | NULL |  |
| y | float | ja | NULL |  |
| z | float | ja | NULL |  |

</details>

<details><summary><code>roulette_position</code> – 4 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |

</details>

<details><summary><code>server_informations</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| players | float | ja | NULL |  |
| id | int | ja | NULL |  |

</details>

<details><summary><code>shop</code> – 22 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(64) | nein | – |  |
| description | varchar(64) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float | nein | – |  |
| fillX | double(10,5) | nein | '0.00000' |  |
| fillY | double(10,5) | nein | '0.00000' |  |
| fillZ | double(10,5) | nein | '0.00000' |  |
| price | double(10,2) | nein | '0.00' |  |
| blip | int | nein | '52' |  |
| blipColor | int | nein | '69' |  |
| ped | varchar(64) | nein | 'mp_m_shopkeep_01' |  |
| owningFrac | int unsigned | ja | NULL |  |
| ownerBusinessID | int unsigned | ja | NULL |  |
| lastFight | datetime | nein | CURRENT_TIMESTAMP |  |
| shoprobAllowed | tinyint(1) | nein | '1' |  |
| isGunstore | tinyint(1) | nein | '0' |  |
| invisible | tinyint(1) | nein | '0' |  |
| disabled | tinyint(1) | nein | '0' |  |
| sellable | tinyint(1) | nein | '1' |  |

</details>

<details><summary><code>shop_item</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| shop_id | int | nein | – |  |
| item_id | int | nein | – |  |
| amount | int | nein | '1' |  |
| storage | int | nein | '350' |  |
| customPrice | decimal(12,2) | nein | '-1.00' |  |

</details>

<details><summary><code>slots_position</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |

</details>

<details><summary><code>speed_camera</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | double(10,5) | nein | – |  |
| y | float(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| kmh | double(12,2) | nein | – |  |
| distance | decimal(10,5) | nein | '20.00000' |  |

</details>

<details><summary><code>storage</code> – 10 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| x | decimal(10,5) | nein | – |  |
| y | decimal(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| price | double(12,2) | nein | '500000.00' |  |
| tax | double(12,2) | nein | '350.00' |  |
| storageLevel | int | nein | '1' |  |
| open | tinyint(1) | nein | '0' |  |
| inUpgrade | tinyint(1) | nein | '0' |  |
| ownerCharacterID | int | nein | '0' |  |

</details>

<details><summary><code>storage_inventory</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| storageID | int | nein | – |  |
| itemID | int | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>storage_key</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| storageID | int | nein | – |  |
| characterID | int | nein | – |  |

</details>

<details><summary><code>storage_upgrade</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| storageID | int | nein | – |  |
| dateTime | datetime | nein | – |  |
| upgradeTo | int | nein | – |  |

</details>

<details><summary><code>szenario</code> – 25 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| lastDone | datetime | nein | CURRENT_TIMESTAMP |  |
| description | varchar(64) | ja | NULL |  |
| name | varchar(128) | ja | NULL |  |
| cooldown_hours | int | nein | '8' |  |
| cooldown_reset_minutes | int | nein | '90' |  |
| trigger_item_id | int | nein | '66' |  |
| isBadfrak | tinyint(1) | nein | '0' |  |
| isZivi | tinyint(1) | nein | '0' |  |
| min_online_json | text | ja | – |  |
| storage_items_json | text | ja | – |  |
| progress_phase_seconds | int | nein | '90' |  |
| progress_phase1_seconds | int | nein | '90' |  |
| progress_phase2_seconds | int | nein | '0' |  |
| notify_fraction_ids | text | ja | – |  |
| notify_message | text | ja | – |  |
| storage_open_minutes | int | nein | '30' |  |
| has_safe | tinyint(1) | nein | '0' |  |
| safe_position_json | text | ja | – |  |
| safe_trigger_item_id | int | nein | '0' |  |
| safe_progress_seconds | int | nein | '180' |  |
| safe_open_minutes | int | nein | '180' |  |
| locations_json | text | ja | – |  |
| grid_config_json | text | ja | – |  |
| safe_teleport_positions_json | text | ja | – |  |

</details>

<details><summary><code>tattoo_list</code> – 7 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – | PK AUTO_INCREMENT |
| tattooCollection | bigint | nein | – |  |
| tattooOverlay | bigint | nein | – |  |
| tattooName | varchar(128) | nein | – |  |
| tattooType | int | nein | – |  |
| tattooPrice | double(12,2) | nein | '0.00' |  |
| tattooGender | tinyint(1) | nein | '1' |  |

</details>

<details><summary><code>tattoo_shop</code> – 8 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(128) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float | nein | – |  |
| price | double(12,2) | nein | '0.00' |  |
| ownerBusinessID | int unsigned | ja | NULL |  |

</details>

<details><summary><code>tattoo_shop_items</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| shopID | int | nein | – |  |
| tattooID | int | nein | – |  |

</details>

<details><summary><code>training_positions</code> – 9 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | bigint | nein | – | PK  |
| x | double(10,5) | nein | '0.00000' |  |
| y | double(10,5) | nein | '0.00000' |  |
| z | double(10,5) | nein | '0.00000' |  |
| r | double(10,5) | nein | '0.00000' |  |
| distance | double(10,5) | nein | '0.00000' |  |
| type | double(10,5) | nein | '0.00000' |  |
| animation | varchar(255) | nein | '0.00000' |  |
| animation_dict | varchar(255) | nein | '0.00000' |  |

</details>

<details><summary><code>tuning_category</code> – 6 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(64) | nein | – |  |
| image | varchar(64) | nein | – |  |
| text | mediumtext | nein | – |  |
| min | int | nein | '0' |  |
| max | int | nein | '0' |  |

</details>

<details><summary><code>tuning_location</code> – 5 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| tuningStoreID | int | nein | – |  |
| amount | int | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |

</details>

<details><summary><code>tuning_store</code> – 8 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(128) | nein | – |  |
| price | double(12,2) | nein | '1800000.00' |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| distance | double(12,2) | nein | '5.00' |  |
| businessOwnerID | int unsigned | ja | NULL |  |

</details>

<details><summary><code>users</code> – 12 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| created_at | datetime | ja | NULL |  |
| discord_id | int | ja | NULL |  |
| display_name | float | ja | NULL |  |
| first_name | float | ja | NULL |  |
| last_name | varchar(255) | ja | NULL |  |
| password_hash | float | ja | NULL |  |
| phone | varchar(255) | ja | NULL |  |
| profile_id | int | ja | NULL |  |
| rank | float | ja | NULL |  |
| rank_updated_at | datetime | ja | NULL |  |
| role | float | ja | NULL |  |
| username | float | ja | NULL |  |

</details>

<details><summary><code>vehicle_gloveboxinventory</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| vehicle_ID | int unsigned | nein | – |  |
| item_ID | int unsigned | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>vehicle_inventory</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| vehicle_ID | int unsigned | nein | – |  |
| item_ID | int unsigned | nein | – |  |
| amount | int | nein | – |  |

</details>

<details><summary><code>vehicle_key</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| vehicleID | int unsigned | nein | – |  |
| characterID | int unsigned | nein | – |  |

</details>

<details><summary><code>vehicle_tuningtime</code> – 2 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| vehicleID | int | nein | – |  |
| dateTime | datetime | nein | – |  |

</details>

<details><summary><code>vehicles</code> – 16 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| vehicleName | varchar(255) | nein | – |  |
| vehicleHash | varchar(255) | nein | – |  |
| displayName | varchar(255) | nein | – |  |
| price | double(12,2) | nein | – |  |
| fuelMax | double(8,2) | nein | – |  |
| fuelKm | double(8,6) | nein | – |  |
| fuelType | int | nein | – |  |
| vehicleType | int | nein | – |  |
| vehiclePayment | double(12,2) | nein | – |  |
| maxWeight | double(12,2) | ja | '100.00' |  |
| engineMultiplier | float | nein | '1' |  |
| isImport | tinyint(1) | nein | '0' |  |
| alternative | varchar(32) | nein | 'brioso2' |  |
| deactivated | tinyint(1) | nein | '0' |  |
| speedcap | int | ja | NULL |  |

</details>

<details><summary><code>vehicles_dumb</code> – 15 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – | PK AUTO_INCREMENT |
| vehicleName | varchar(255) | nein | – |  |
| vehicleHash | varchar(255) | nein | – |  |
| displayName | varchar(255) | nein | – |  |
| price | double(12,2) | nein | – |  |
| fuelMax | double(8,2) | nein | – |  |
| fuelKm | double(8,6) | nein | – |  |
| fuelType | int | nein | – |  |
| vehicleType | int | nein | – |  |
| vehiclePayment | double(12,2) | nein | – |  |
| maxWeight | double(12,2) | ja | '100.00' |  |
| engineMultiplier | float | nein | '1' |  |
| isImport | tinyint(1) | nein | '0' |  |
| alternative | varchar(32) | nein | 'brioso2' |  |
| deactivated | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>vehicleshop</code> – 23 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| name | varchar(128) | nein | – |  |
| ped | varchar(128) | nein | 'a_f_y_business_04' |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | decimal(10,5) | nein | – |  |
| r | float | nein | – |  |
| money | double(12,2) | nein | '0.00' |  |
| camX | double(10,5) | nein | '0.00000' |  |
| camY | double(10,5) | nein | '0.00000' |  |
| camZ | double(10,5) | nein | '0.00000' |  |
| vehX | double(10,5) | nein | '0.00000' |  |
| vehY | double(10,5) | nein | '0.00000' |  |
| vehZ | double(10,5) | nein | '0.00000' |  |
| vehR | float | nein | '0' |  |
| vehBuyX | double(10,5) | nein | '0.00000' |  |
| vehBuyY | double(10,5) | nein | '0.00000' |  |
| vehBuyZ | double(10,5) | nein | '0.00000' |  |
| vehBuyR | float | nein | '0' |  |
| nextRotate | datetime | nein | CURRENT_TIMESTAMP |  |
| maxVehicles | int | nein | '6' |  |
| ignoreReroll | tinyint(1) | nein | '0' |  |
| disabled | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>vehicleshop_displayvehicle</code> – 10 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| model | varchar(128) | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| r | float | nein | – |  |
| primaryColor | int | nein | '111' |  |
| secondaryColor | int | nein | '111' |  |
| description | mediumtext | ja | – |  |
| disabled | tinyint(1) | nein | '0' |  |

</details>

<details><summary><code>vehicleshop_vehicles</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| vehicleshopID | int unsigned | nein | – |  |
| vehicleID | int unsigned | nein | – |  |
| amount | int | nein | '-1' |  |

</details>

<details><summary><code>vehicleshop_vehicles_rotation</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| vehicleshopID | int unsigned | nein | – |  |
| vehicleID | int unsigned | nein | – |  |
| amount | int | nein | '-1' |  |

</details>

<details><summary><code>walkingstylelist</code> – 3 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int | nein | – | PK AUTO_INCREMENT |
| displayName | varchar(128) | nein | – |  |
| movementClipset | varchar(256) | nein | – |  |

</details>

<details><summary><code>weed_plant</code> – 9 Spalten</summary>

| Spalte | Typ | NULL | Default | Extra |
|---|---|---|---|---|
| id | int unsigned | nein | – | PK AUTO_INCREMENT |
| accID | int unsigned | nein | – |  |
| characterID | int unsigned | nein | – |  |
| x | double(10,5) | nein | – |  |
| y | double(10,5) | nein | – |  |
| z | double(10,5) | nein | – |  |
| restTime | int | nein | – |  |
| maxTime | int | nein | – |  |
| destroyTime | int | nein | '100800' |  |

</details>

## 7. Konsequenzen für die Migration

1. **Kein Datenverlust:** Die bestehende Datenbank wird beibehalten und nur über versionierte, rückwärtskompatible Migrationsskripte erweitert (z.B. neue Spalten für FiveM-Identifier). Vor jedem Skript: vollständiges Backup (das vorhandene `DatabaseBackup` kann weiterlaufen).
2. **Identifier-Spalten:** Für die FiveM-Anmeldung werden voraussichtlich Spalten wie `license`, `license2`, `discord` am Account benötigt – Entscheidung in Phase 2, kein Eingriff in Phase 1.
3. **Schema-Abweichungen (Abschnitt 2)** zuerst mit dem Live-Schema klären.
4. **Primärschlüssel** für Tabellen ohne PK erst nach Duplikatprüfung ergänzen.
5. **Zeichensätze** vereinheitlichen (Ziel utf8mb4) – nur mit Konvertierungstest auf einer Kopie.
6. **SQL-Zugriffe** in der neuen Codebasis ausschließlich parametrisiert, Geld/Items in Transaktionen.
