# FEATURE_INVENTORY – Funktionsinventar

> Projekt: IslandV (RageMP → FiveM) · Phase 1 – Analyse · Stand: 11.12.2026  
> Erstellt durch statische Analyse des Quellcodes und des SQL-Dumps. Es wurden **keine Projektdateien verändert**.

Dieses Inventar ist die verbindliche Liste aller im RageMP-Projekt gefundenen Systeme. Jede Quelldatei der drei Teilprojekte ist mindestens einem System zugeordnet (357 C#-, 141 Client-JS- und 115 Vue-Dateien, keine Datei ohne Zuordnung). Dateien können mehreren Systemen dienen.

**Statuswerte:** Analysiert · Migration geplant · In Bearbeitung · Implementiert · Getestet · Abgeschlossen. In Phase 1 stehen alle Einträge auf **Analysiert**.

## 1. Übersicht

| ID | System | Server-Dateien | Client-Dateien | UI-Komponenten | Server-Events | DB-Tabellen | Status |
|---|---|---|---|---|---|---|---|
| UI-01 | NUI-/CEF-Brücke & Fenstermanager | 1 | 13 | 5 | 0 | 0 | Analysiert |
| WRL-07 | Rathaus (Cityhall) | 1 | 0 | 0 | 8 | 0 | Analysiert |
| CORE-01 | Serverstart & Initialisierung | 47 | 0 | 0 | 0 | 72 | Analysiert |
| CORE-02 | Datenbankschicht | 1 | 0 | 0 | 0 | 0 | Analysiert |
| CORE-03 | Timer / Hintergrundprozesse | 2 | 0 | 0 | 0 | 7 | Analysiert |
| CORE-04 | Datenbank-Backup | 1 | 0 | 0 | 0 | 0 | Analysiert |
| AUTH-01 | Verbindung, Bann- & Social-Club-Prüfung | 2 | 1 | 0 | 0 | 1 | Analysiert |
| AUTH-02 | Login & Charakterauswahl | 3 | 2 | 2 | 6 | 4 | Analysiert |
| AUTH-03 | Charaktererstellung & Aussehen | 3 | 1 | 1 | 13 | 11 | Analysiert |
| PLY-01 | Charakter-Kern (CharacterHandler) | 9 | 2 | 0 | 0 | 39 | Analysiert |
| PLY-02 | Tod, Respawn & Krankenhaus | 5 | 1 | 1 | 1 | 0 | Analysiert |
| PLY-03 | Schaden, Waffen & Nahkampf | 9 | 5 | 1 | 6 | 4 | Analysiert |
| PLY-04 | Animationen, Laufstile, Zeigen, Tragen | 5 | 2 | 1 | 5 | 1 | Analysiert |
| PLY-05 | Interaktionsmenü (X-Menü) & Spielermenüs | 4 | 1 | 1 | 38 | 1 | Analysiert |
| PLY-06 | Tastenbelegung (Keypress-Events) | 22 | 1 | 0 | 37 | 4 | Analysiert |
| PLY-07 | Chat & Befehle | 1 | 1 | 2 | 4 | 12 | Analysiert |
| PLY-08 | Benachrichtigungen, HUD & Ansagen | 7 | 7 | 11 | 18 | 3 | Analysiert |
| PLY-09 | Sprachchat & Funk | 2 | 2 | 1 | 24 | 0 | Analysiert |
| PLY-10 | Smartphone | 15 | 18 | 16 | 30 | 5 | Analysiert |
| PLY-11 | Laptop (Fraktions- & Verwaltungs-Apps) | 29 | 23 | 28 | 238 | 15 | Analysiert |
| ECO-01 | Bank, ATM & Geldübergabe | 3 | 2 | 2 | 5 | 1 | Analysiert |
| ECO-02 | Zahlungsauswahl & Payment | 5 | 3 | 3 | 17 | 4 | Analysiert |
| ECO-03 | Inventar & Items | 14 | 1 | 1 | 16 | 1 | Analysiert |
| ECO-04 | Shops, Händler & Ankauf | 16 | 1 | 3 | 95 | 8 | Analysiert |
| ECO-05 | Business-System | 8 | 2 | 3 | 25 | 7 | Analysiert |
| ECO-06 | Jobs, Farming & Fischen | 10 | 1 | 0 | 4 | 6 | Analysiert |
| ECO-07 | Ölpumpen & Tankstellen | 7 | 2 | 2 | 3 | 3 | Analysiert |
| ECO-08 | Casino | 6 | 2 | 2 | 3 | 0 | Analysiert |
| ECO-09 | Redeem-Codes & Geschenke | 1 | 0 | 0 | 0 | 3 | Analysiert |
| VEH-01 | Fahrzeugkern | 9 | 11 | 1 | 5 | 10 | Analysiert |
| VEH-02 | Garagen & Abschleppen | 5 | 1 | 1 | 5 | 5 | Analysiert |
| VEH-03 | Autohaus & Export | 6 | 2 | 2 | 14 | 7 | Analysiert |
| VEH-04 | Tuning, Lackierung, Neon, Scheinwerfer, Kennzeichen, Waschanlage | 13 | 5 | 5 | 17 | 4 | Analysiert |
| VEH-05 | Fahrzeugschlüssel | 2 | 1 | 1 | 2 | 6 | Analysiert |
| VEH-06 | Blitzer | 4 | 1 | 0 | 1 | 0 | Analysiert |
| VEH-07 | Aus Fahrzeug werfen (Eject) | 1 | 1 | 1 | 1 | 0 | Analysiert |
| WRL-01 | Häuser, Interiors & Mieter | 7 | 1 | 2 | 13 | 11 | Analysiert |
| WRL-02 | Lager (Storage) & Spinde | 4 | 1 | 1 | 4 | 7 | Analysiert |
| WRL-03 | Türen, Jumppoints, IPLs, Map-Objekte, Blips, Peds | 9 | 3 | 0 | 0 | 4 | Analysiert |
| WRL-04 | Wetter, Zeit & DEFCON | 1 | 0 | 0 | 0 | 0 | Analysiert |
| WRL-05 | Kleidungsgeschäfte, Umkleiden, Friseur, Tattoo | 13 | 5 | 5 | 22 | 13 | Analysiert |
| WRL-06 | Boombox, Lifeinvader, Hochzeit, Taxi | 8 | 4 | 5 | 10 | 0 | Analysiert |
| FRA-01 | Fraktionen (Kern) | 10 | 1 | 1 | 12 | 14 | Analysiert |
| FRA-02 | Gangwar, Schutzgeld, Labor, Drogen | 8 | 1 | 1 | 4 | 4 | Analysiert |
| FRA-03 | Szenarien (Raubüberfälle) | 3 | 1 | 1 | 0 | 1 | Analysiert |
| FRA-04 | Justiz: Strafen, Zellen, Checkpoint-Gefängnis | 7 | 1 | 0 | 1 | 5 | Analysiert |
| FRA-05 | Polizei-/Heli-Kamera, Leitstelle, Civil Duty | 3 | 4 | 2 | 3 | 0 | Analysiert |
| EVT-01 | Paintball | 4 | 2 | 2 | 6 | 1 | Analysiert |
| EVT-02 | Saison-/Event-Objekte & Training | 4 | 0 | 0 | 0 | 2 | Analysiert |
| ADM-01 | Admin- & Teamwerkzeuge | 16 | 1 | 0 | 1 | 27 | Analysiert |
| ADM-02 | Anticheat & Logging | 4 | 1 | 0 | 2 | 23 | Analysiert |

Die Spalte „Server-Events“ zählt die `[RemoteEvent]`-Registrierungen in den Server-Dateien des Systems; die vollständige Liste steht in `EVENT_MAPPING.md`.

## 2. Systeme im Detail

### UI-01 · NUI-/CEF-Brücke & Fenstermanager

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Ein CEF-Browser (package://browser/index.html) mit Vue-2-App; Client-Fenstermanager (window_show/close/force, hud_show/close) ruft per browser.execute() components.<Name>.show()/dismiss() auf; Vue meldet per mp.trigger() zurück. NativeUI-Menüsystem (Server baut Menüs, Client/Vue zeigt sie), InformationText, Client-Grundereignisse, Attachments, Spieler-Sync.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** RAGE-CEF → FiveM NUI: ui_page + SendNUIMessage (Client→UI) und RegisterNUICallback/fetch (UI→Client). Vue-App weitgehend wiederverwendbar; mp.trigger durch NUI-Adapter ersetzen.

- **Server:** `src/Objects/NativeUI.cs`
- **Client:** `client/index.js`, `client/gulpfile.js`, `client/module/index.js`, `client/module/hud/index.js`, `client/module/window/window.js`, `client/module/window/index.js`, `client/module/window/nativeUI/index.js`, `client/module/attachment/index.js`, `client/module/events/playerSetWaypointEvent.js`, `client/module/events/playerQuitEvent.js`, `client/module/events/index.js`, `client/module/events/playerReadyEvent.js`, `client/module/player/sync.js`
- **UI:** `App.vue`, `components/DesignPreview.vue`, `components/window/InformationText.vue`, `components/window/NativeUI.vue`, `components/window/Window.vue`

### WRL-07 · Rathaus (Cityhall)

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Rathaus-NativeUI: Jobliste, Sozialhilfe (Socialpay), Jobannahme (z.B. Priester, Makler, Taxifahrer) und Kündigung.

- **Server:** `src/RemoteEvent/NativeUI/Cityhall/NativeUICityhallEvent.cs`
- **Server-Events (8):** `nativeUI_getJoblist`, `nativeUI_getSocialpay`, `nativeUI_takeJob_garbageman`, `nativeUI_takeJob_gardener`, `nativeUI_takeJob_makler`, `nativeUI_takeJob_mechanic`, `nativeUI_takeJob_priest`, `nativeUI_takeJob_taxidriver`

### CORE-01 · Serverstart & Initialisierung

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Ressourcenstart, Laden aller Weltdaten aus der DB in In-Memory-Dictionaries (Var.cs), Bereinigung alter Logs, Start aller Timer, Tür-/Jumppoint-Reset.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** onResourceStart; Ladeschicht bleibt serverseitig. Startreihenfolge 1:1 übernehmen.

- **Server:** `Main.cs`, `src/Bridge/Var.cs`, `src/Load/LoadGarages.cs`, `src/Load/LoadDealer.cs`, `src/Load/LoadAtm.cs`, `src/Load/LoadItemseller.cs`, `src/Load/LoadPaintball.cs`, `src/Load/LoadDoor.cs`, `src/Load/LoadOilPump.cs`, `src/Load/LoadTuning.cs`, `src/Load/LoadBlips.cs`, `src/Load/LoadFractionLaboratory.cs`, `src/Load/LoadHospitals.cs`, `src/Load/LoadWeed.cs`, `src/Load/LoadClothChanges.cs`, `src/Load/LoadClothShops.cs`, `src/Load/LoadBarber.cs`, `src/Load/LoadInterior.cs`, `src/Load/LoadFuelstations.cs`, `src/Load/LoadRoulette.cs`, `src/Load/LoadHouse.cs`, `src/Load/LoadJobs.cs`, `src/Load/LoadBusiness.cs`, `src/Load/LoadTraining.cs`, `src/Load/LoadNavigation.cs`, `src/Load/LoadMapobjects.cs`, `src/Load/LoadStorage.cs`, `src/Load/LoadAnimation.cs`, `src/Load/LoadPeds.cs`, `src/Load/LoadVehicleshop.cs`, `src/Load/LoadVehicles.cs`, `src/Load/CheckVariables.cs`, `src/Load/LoadCell.cs`, `src/Load/LoadTattoo.cs`, `src/Load/CheckEntry.cs`, `src/Load/LoadCrime.cs`, `src/Load/LoadFraction.cs`, `src/Load/LoadFarming.cs`, `src/Load/LoadSpeedCamera.cs`, `src/Load/LoadFishingPositions.cs`, `src/Load/MissingTextures.cs`, `src/Load/LoadDeath.cs`, `src/Load/LoadSzenario.cs`, `src/Load/LoadJumppoint.cs`, `src/Load/LoadShop.cs`, `src/Load/LoadEventObjects.cs`, `src/Load/LoadItems.cs`
- **DB-Tabellen:** `Atm`, `animation_list`, `animation_type`, `barbershop`, `blips`, `business`, `character_chats_msg`, `character_vehicles`, `cloth_change`, `clothshop`, `crime_category`, `crime_paragraph`, `dealer`, `deathreason`, `doors`, `event_objects`, `farming_field`, `farming_processor`, `farming_sell`, `fishing_position`, `fraction`, `fraction_bank`, `fraction_enter`, `fraction_interaction`, `fraction_laboratory`, `fuelstation`, `gangwar_location`, `garages`, `hospital_loadingpoint`, `hospital_operating_room`, `house`, `house_interior`, `item_list`, `item_seller`, `jobs`, `jumppoint`, `jumppoint_interrior`, `log_admin`, `log_anticheat`, `log_death`, `log_itemgive`, `log_itemmove`, `log_itemsgiven`, `log_itemuse`, `log_lifeinvader`, `log_login`, `log_money`, `log_service`, `log_support`, `log_tow`, `map_objects`, `navigation`, `oilstation`, `paintball`, `ped`, `prison_cell`, `roulette_position`, `shop`, `slots_position`, `speed_camera`, `storage`, `storage_upgrade`, `szenario`, `tattoo_list`, `tattoo_shop`, `training_positions`, `tuning_category`, `tuning_store`, `vehicleshop`, `vehicleshop_displayvehicle`, `walkingstylelist`, `weed_plant`

### CORE-02 · Datenbankschicht

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** MySQLHandler (Execute, ExecuteAsync, GetQuery, ExecuteInsertReturnId, LSPD-Sync auf zweite DB), Konfiguration über mysql_config.json, Fehlerlog db_errors.log.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Zentrale DB-Schicht mit Parametern statt String-Verkettung; Treiber-Entscheidung in Phase 2 (C#: MySqlConnector/MySql.Data unter Mono prüfen, oder oxmysql).

- **Server:** `src/Objects/MySQLHandler.cs`

### CORE-03 · Timer / Hintergrundprozesse

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** 39 Timer-Methoden in SaveThreads.cs (33 beim Start aufgerufen) (Speichern von Spielern/Fahrzeugen, Farming, Labor, Roulette, Paintball, Öl, DEFCON, Restart, Wetter …) über rekursives NAPI.Task.Run mit Verzögerung, plus eigener AsyncThread für DB-Logs.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Server-Ticks/Delay (C#: Tick/Delay, JS: setInterval). Intervalle 1:1 übernehmen.

- **Server:** `src/Load/SaveThreads.cs`, `src/Handler/Async/AsyncThread.cs`
- **DB-Tabellen:** `character_emails`, `character_vehicles`, `characters`, `log_bullets`, `playerlist`, `server_informations`, `vehicle_tuningtime`

### CORE-04 · Datenbank-Backup

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Automatisches mysqldump beim Start und alle 4 Stunden (DatabaseBackup.cs).

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Unabhängig von FiveM; als externer Job oder in Ressource beibehalten.

- **Server:** `src/Load/DatabaseBackup.cs`

### AUTH-01 · Verbindung, Bann- & Social-Club-Prüfung

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** PlayerConnected: Whitelist/allowConnect, Social-Club-Bindung (Name + ID), Zeit-/Permanentbann, Kick.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** playerConnecting + deferrals; Social Club existiert in FiveM nicht → Identifikation über license/license2/discord (Entscheidung nötig).

- **Server:** `src/ServerEvent/PlayerDisconnect.cs`, `src/ServerEvent/PlayerConnected.cs`
- **Client:** `client/module/events/playerJoinEvent.js`
- **DB-Tabellen:** `account`

### AUTH-02 · Login & Charakterauswahl

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Login-Fenster, Passwortprüfung gegen account.password (SHA1), Charakterliste, Auswahl, Spawn inkl. Gefängnis-/Checkpoint-Zustand.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** NUI-Fenster bleiben; Passwort-Hash-Strategie und Account-Zuordnung (Spielername ist in FiveM nicht verlässlich) entscheiden.

- **Server:** `src/RemoteEvent/Login/LoginEvent.cs`, `src/RemoteEvent/Character/CharacterSelectEvent.cs`, `src/RemoteEvent/Character/CharacterEvent.cs`
- **Client:** `client/module/window/charselect/index.js`, `client/module/window/login/index.js`
- **UI:** `components/window/Login.vue`, `components/window/CharSelect.vue`
- **DB-Tabellen:** `account`, `character_cloth`, `character_skin`, `characters`
- **Server-Events (6):** `character_setskin`, `character_setskin_other`, `charselect_gender`, `login_getUsername`, `login_select`, `login_sendInformation`

### AUTH-03 · Charaktererstellung & Aussehen

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Charakter-Creator (Eltern, Gesichtsmerkmale, Haare, Overlays), Skin-Speicherung, Kleidung des Charakters.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Natives SetPedHeadBlendData, SetPedFaceFeature, SetPedHeadOverlay, SetPedComponentVariation clientseitig; Freemode-Modelle mp_m/mp_f.

- **Server:** `src/Handler/Characters/CharacterCloth.cs`, `src/Handler/Characters/CharacterSkin.cs`, `src/RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs`
- **Client:** `client/module/window/createChar/index.js`
- **UI:** `components/window/CreateChar.vue`
- **DB-Tabellen:** `character_cloth`, `character_decorations`, `character_facefeature`, `character_headoverlay`, `character_properties`, `character_skin`, `cloth_slot`, `faceFeatureID`, `head_index`, `mother`, `prop_slot`
- **Server-Events (13):** `complete_intro`, `createChar_complete`, `createChar_exit`, `createChar_leftCam`, `createChar_requestGender`, `createChar_rightCam`, `createChar_sendNewData`, `createChar_setCloth`, `createChar_setEye`, `createChar_setFace`, `createChar_setHaircolor`, `createChar_setHeadOverlay`, `createChar_setParents`

### PLY-01 · Charakter-Kern (CharacterHandler)

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Zentrale Spielerklasse: Geld (Hand/Bank), Items, Status, Fraktion, Lizenzen, Waffen, Speicherung, Payday, Spawn/Respawn u.v.m. (193 KB, größte Datei).

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Kernklasse zuerst migrieren; Player-Handle → serverseitige Source-ID; Persistenz-Pattern beibehalten.

- **Server:** `src/Objects/Account.cs`, `src/Objects/NewPlayer.cs`, `src/Objects/ProbefahrtState.cs`, `src/Objects/KeyValuePaint.cs`, `src/Objects/Character.cs`, `src/Handler/Characters/CharacterHandler.cs`, `src/Handler/Characters/CharacterChatHandler.cs`, `src/Handler/Characters/CharacterCreatedWeapons.cs`, `src/Handler/Characters/CharacterCrimeHandler.cs`
- **Client:** `client/module/player/index.js`, `client/module/player/player.js`
- **DB-Tabellen:** `account`, `account_permission`, `amount`, `animation_list`, `character_ammo_evidence`, `character_backpack_inventory`, `character_chats`, `character_chats_msg`, `character_christmas_2020`, `character_cloth`, `character_clothoutfit_names`, `character_clothoutfits`, `character_contacts`, `character_crime`, `character_decorations`, `character_easter`, `character_inventory`, `character_lspd_information`, `character_owngoods`, `character_properties`, `character_weapons`, `characters`, `cloth_slot`, `clothitem`, `createammu`, `creategun`, `drawable`, `farming_process_inventory`, `found`, `fraction_clothgoods`, `fraction_laboratory_inventory`, `fraction_payday`, `log_activity`, `log_money`, `log_weaponammunationcreated`, `log_weaponcreated`, `name`, `prop_slot`, `time`

### PLY-02 · Tod, Respawn & Krankenhaus

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** PlayerDeath, Deathscreen, Respawn an Krankenhaus, Lade-/OP-Punkte, Wiederbelebung, Todeslogs.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** gameEventTriggered/baseevents für Tod; Auto-Respawn von FiveM spawnmanager deaktivieren und eigenen Flow nutzen.

- **Server:** `src/ServerEvent/PlayerDeath.cs`, `src/Handler/Death/DeathHandler.cs`, `src/Handler/Hospital/RespawnHandler.cs`, `src/Handler/Hospital/HospitalOperationPointHandler.cs`, `src/Handler/Hospital/HospitalLoadingPointHandler.cs`
- **Client:** `client/module/window/death/index.js`
- **UI:** `components/window/Deathscreen.vue`
- **Server-Events (1):** `death_environmentResult`

### PLY-03 · Schaden, Waffen & Nahkampf

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Outgoing-Damage-Auswertung, Nahkampf, Waffenwechsel, Waffen entfernen, Munitionsspuren (Beweismittel), Schuss-Zählung.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** weaponDamageEvent (serverseitig) statt Client-Meldung; Waffen über GiveWeaponToPed (Server-RPC).

- **Server:** `src/ServerEvent/PlayerSwitchWeapon.cs`, `src/Handler/Elements/AmmunitionDropHandler.cs`, `src/Handler/Characters/CharacterWeapon.cs`, `src/RemoteEvent/AmmunitionEvaluationEvent.cs`, `src/RemoteEvent/Weapon/WeaponEvent.cs`, `src/RemoteEvent/Players/PlayerOutgoingDamageEvents.cs`, `src/RemoteEvent/Players/PlayerCreateWaypoint.cs`, `src/RemoteEvent/Players/PlayerMeleeEvents.cs`, `src/RemoteEvent/Players/PlayerRemoveWeaponEvent.cs`
- **Client:** `client/weapons/index.js`, `client/weapons/damageHandler/settings.js`, `client/weapons/damageHandler/index.js`, `client/module/window/ammoMinigame/index.js`, `client/module/events/playerDamageEvent.js`
- **UI:** `components/window/AmmoMinigame.vue`
- **DB-Tabellen:** `account`, `character_ammo_evidence`, `character_lspd_information`, `log_acp`
- **Server-Events (6):** `ammo_minigame_result`, `dmg_outgoingDamage`, `melee_hit`, `playerCreateWaypointForVehicle`, `player_removeParachute`, `shootBullets`

### PLY-04 · Animationen, Laufstile, Zeigen, Tragen

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Animationsliste (DB), Keybind-Animationen, Walking Styles, Finger-Pointing, Spieler tragen.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** TaskPlayAnim / SetPedMovementClipset clientseitig, Sync über State Bags.

- **Server:** `src/Objects/Animations.cs`, `src/Handler/Anim/AnimationHandler.cs`, `src/RemoteEvent/Menu/MenuAnimation.cs`, `src/RemoteEvent/AnimationList/FingerPointEvent.cs`, `src/RemoteEvent/AnimationList/AnimationEvent.cs`
- **Client:** `client/module/window/animation/index.js`, `client/module/player/carry.js`
- **UI:** `components/window/Animation.vue`
- **DB-Tabellen:** `animation_list`
- **Server-Events (5):** `animation_bindkey`, `animation_playAnim`, `fpsync.update`, `player_animclip_set`, `pointingStop`

### PLY-05 · Interaktionsmenü (X-Menü) & Spielermenüs

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Kontextmenüs für Spieler, Fahrzeuge, im Fahrzeug (Durchsuchen, Fesseln, Tragen, Fenster, Türen usw.).

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** NUI-Menü bleibt; Zielermittlung per Raycast (StartShapeTestRay) clientseitig, Validierung serverseitig.

- **Server:** `src/RemoteEvent/Menu/MenuInVehicleEvent.cs`, `src/RemoteEvent/Menu/MenuEvent.cs`, `src/RemoteEvent/Menu/MenuPlayerEvent.cs`, `src/RemoteEvent/Menu/MenuVehicleEvent.cs`
- **Client:** `client/module/window/x-menu/index.js`
- **UI:** `components/window/XMenu.vue`
- **DB-Tabellen:** `character_vehicles`
- **Server-Events (38):** `carry_forceStop`, `menu_in_veh_ParkIn`, `menu_in_veh_eject`, `menu_in_veh_engineCar`, `menu_in_veh_motor`, `menu_in_veh_openCar`, `menu_in_veh_openTrunk`, `menu_in_veh_openWindow`, `menu_ped_carry`, `menu_ped_cuff`, `menu_ped_giveItem`, `menu_ped_giveKey`, `menu_ped_giveMoney`, `menu_ped_putInHospital`, `menu_ped_putInRTW`, `menu_ped_put_bag_on_head`, `menu_ped_put_in_cell`, `menu_ped_put_in_vehicle`, `menu_ped_revive`, `menu_ped_searchPerson`, `menu_ped_showLicense`, `menu_ped_showPersonalID`, `menu_ped_stabilisate`, `menu_ped_stop_carry`, `menu_ped_stop_carry_key`, `menu_ped_tattoo`, `menu_requestMenu_in_veh`, `menu_requestMenu_ped`, `menu_requestMenu_veh`, `menu_veh_ParkIn`, `menu_veh_deleteInventory`, `menu_veh_fillFuel`, `menu_veh_information`, `menu_veh_openCar`, `menu_veh_openTrunk`, `menu_veh_tow`, `menu_veh_unplate`, `player_updateRagdollStatus`

### PLY-06 · Tastenbelegung (Keypress-Events)

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Client-Keybinds (E, F2–F12, H, I, J, K, L, M, N, O, P, Y, Numpad …) lösen Server-Events press_* aus; PressEEvent.cs (148 KB) enthält die meisten Interaktionen.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** RegisterKeyMapping + RegisterCommand (vom Spieler umbelegbar) statt mp.keys.bind.

- **Server:** `src/RemoteEvent/Keypress/PressF12Event.cs`, `src/RemoteEvent/Keypress/PressF4Event.cs`, `src/RemoteEvent/Keypress/HelicamSpotlightSyncEvent.cs`, `src/RemoteEvent/Keypress/PressF5Event.cs`, `src/RemoteEvent/Keypress/PressNumpad.cs`, `src/RemoteEvent/Keypress/PressF3Event.cs`, `src/RemoteEvent/Keypress/PressPEvent.cs`, `src/RemoteEvent/Keypress/PressLEvent.cs`, `src/RemoteEvent/Keypress/PressYEvent.cs`, `src/RemoteEvent/Keypress/PressSpecialEvent.cs`, `src/RemoteEvent/Keypress/PressJEvent.cs`, `src/RemoteEvent/Keypress/PressHEvent.cs`, `src/RemoteEvent/Keypress/HelicamCharacterDataEvent.cs`, `src/RemoteEvent/Keypress/PressF7Event.cs`, `src/RemoteEvent/Keypress/PressIEvent.cs`, `src/RemoteEvent/Keypress/RequestHelicamEvent.cs`, `src/RemoteEvent/Keypress/PressEEvent.cs`, `src/RemoteEvent/Keypress/PressF2Event.cs`, `src/RemoteEvent/Keypress/PressF10Event.cs`, `src/RemoteEvent/Keypress/PressKEvent.cs`, `src/RemoteEvent/Keypress/PressMEvent.cs`, `src/RemoteEvent/Keypress/PressOEvent.cs`
- **Client:** `client/module/keybind/index.js`
- **DB-Tabellen:** `character_christmas_2020`, `characters`, `house`, `storage`
- **Server-Events (37):** `helicamRequestCharacterData`, `helicamSpotlightSync`, `menu_Anim_Play1`, `menu_Anim_Play2`, `menu_Anim_Play3`, `menu_Anim_Play4`, `menu_Anim_Play5`, `menu_Anim_Play6`, `menu_Anim_Play7`, `menu_Anim_Play8`, `menu_Anim_Play9`, `menu_Anim_StopAnim`, `player_chatOpen`, `press_comma`, `press_dot`, `press_e`, `press_eWeste`, `press_f10`, `press_f12`, `press_f2`, `press_f2_stop`, `press_f3`, `press_f3_stop`, `press_f4`, `press_f4_stop`, `press_f5`, `press_f7`, `press_h`, `press_i`, `press_j`, `press_k`, `press_l`, `press_m`, `press_o`, `press_y`, `refreshPlayerPosition`, `requestHelicam`

### PLY-07 · Chat & Befehle

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Chat-Eingabe chat_send mit 97 Slash-Befehlen (Admin, Team, RP: /ooc, /w, /t …), Support-Chat, Client-Logging.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Eigener NUI-Chat beibehalten (FiveM-Standardchat ersetzen) oder RegisterCommand je Befehl; Rechteprüfung serverseitig beibehalten.

- **Server:** `src/RemoteEvent/Chat/ChatEvent.cs`
- **Client:** `client/module/window/chat/index.js`
- **UI:** `components/hud/Chat.vue`, `components/window/Chat.vue`
- **DB-Tabellen:** `account`, `character_cloth`, `character_properties`, `character_vehicles`, `characters`, `cloth_slot`, `event_objects`, `fishing_position`, `house`, `house_garagespawnpoint`, `job_position`, `prop_slot`
- **Server-Events (4):** `chat_send`, `client_log`, `client_zoneBlipRemove`, `client_zoneBlipRemoveResult`

### PLY-08 · Benachrichtigungen, HUD & Ansagen

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Notification, Announce, Progressbar, Stats-HUD, Sound, YesNo-Dialoge, Lizenzen-/Ausweisanzeige, Blackout.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** SendNUIMessage für HUD-Updates; YesNo-Callbacks als NUI-Callbacks + Netzwerk-Events.

- **Server:** `src/Objects/Announce.cs`, `src/Objects/YesNo.cs`, `src/Objects/PersonalID.cs`, `src/Objects/Notification.cs`, `src/Objects/License.cs`, `src/RemoteEvent/YesNo/YesNoEvent.cs`, `src/RemoteEvent/PersonalID/PersonalIDEvent.cs`
- **Client:** `client/module/hud/sound/index.js`, `client/module/hud/stats/index.js`, `client/module/hud/announce/index.js`, `client/module/hud/notification/index.js`, `client/module/hud/progress/index.js`, `client/module/hud/licenses/index.js`, `client/module/hud/yesno/index.js`
- **UI:** `components/hud/PersonalID.vue`, `components/hud/Notification.vue`, `components/hud/YesNo.vue`, `components/hud/Stats.vue`, `components/hud/Sound.vue`, `components/hud/Blackout.vue`, `components/hud/DutyID.vue`, `components/hud/Announce.vue`, `components/hud/Hud.vue`, `components/hud/Licenses.vue`, `components/hud/Progressbar.vue`
- **DB-Tabellen:** `account`, `character_emails`, `characters`
- **Server-Events (18):** `civilduty_enter`, `personalID_getInformation`, `yesNo_acceptHealthInsurance`, `yesNo_adminJail`, `yesNo_buyWeaponPass`, `yesNo_cancleHealthInsurance`, `yesNo_civildutyLeave`, `yesNo_companyInvite`, `yesNo_deleteBusiness`, `yesNo_enterClinical`, `yesNo_enterPaintball`, `yesNo_exitBusiness`, `yesNo_fractionInvite`, `yesNo_payPolieTicket`, `yesNo_payPolieTicket_paid`, `yesNo_removeTattoo`, `yesNo_weddingRequestFirst`, `yesNo_weddingRequestSecond`

### PLY-09 · Sprachchat & Funk

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** TeamSpeak-Plugin-Anbindung (Client, localhost:15555), YaCA-Voice-Server-Klasse (Server), Funkkanäle, Push-to-Talk, Telefon-Audio.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** FiveM nutzt Mumble (pma-voice o.ä.) oder YaCA-FiveM-Variante → Entscheidung erforderlich.

- **Server:** `src/Bridge/YacaVoiceServer.cs`, `src/RemoteEvent/Funk/FunkEvent.cs`
- **Client:** `client/module/teamspeak/index.js`, `client/module/window/funk/index.js`
- **UI:** `components/window/Funk.vue`
- **Server-Events (24):** `funk_activateFunk`, `funk_changePushToTalk`, `funk_deactivateFunk`, `funk_playAnim`, `funk_requestData`, `funk_setFunkKanal`, `funk_setFunkOffline`, `server:yaca:addPlayer`, `server:yaca:changeActiveRadioChannel`, `server:yaca:changeRadioFrequency`, `server:yaca:changeVoiceRange`, `server:yaca:enableRadio`, `server:yaca:lipsync`, `server:yaca:muteRadioChannel`, `server:yaca:mutetToggle`, `server:yaca:newradiovolume`, `server:yaca:noVoicePlugin`, `server:yaca:phoneSpeakerEmit`, `server:yaca:radioTalking`, `server:yaca:useMegaphone`, `server:yaca:wsReady`, `toggleMute`, `toggleSpeaker`, `yaca:synclips:server`

### PLY-10 · Smartphone

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Apps: Anrufe, SMS, Kontakte, Verlauf, Banking, Navigation, Lifeinvader, Profil, Service/Taxi, Einstellungen, Quizduell, Snake.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** NUI bleibt; Anruf-Audio an neues Voice-System koppeln.

- **Server:** `src/Handler/Characters/CharacterContactHandler.cs`, `src/Handler/Characters/CharacterCallHistoryHandler.cs`, `src/RemoteEvent/Smartphone/SmartphoneNavigationEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneCallHistoryEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneQuizFightEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneServiceEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneTaxiEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneContactEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneCallEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneBankEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneAppEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneLifeinvaderEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneSettingsEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneProfilEvent.cs`, `src/RemoteEvent/Smartphone/SmartphoneSmsEvent.cs`
- **Client:** `client/module/window/smartphone/profil.js`, `client/module/window/smartphone/apps.js`, `client/module/window/smartphone/lifeinvader.js`, `client/module/window/smartphone/navigation.js`, `client/module/window/smartphone/banking.js`, `client/module/window/smartphone/settings.js`, `client/module/window/smartphone/sms.js`, `client/module/window/smartphone/contact.js`, `client/module/window/smartphone/index.js`, `client/module/window/smartphone/taxi.js`, `client/module/window/smartphone/support.js`, `client/module/window/smartphone/service.js`, `client/module/window/smartphone/call.js`, `client/module/window/smartphone/history.js`, `client/module/window/quizfight/index.js`, `client/module/player/phone.js`, `client/module/player/phone/contactData.js`, `client/module/player/phone/contacts.js`
- **UI:** `components/hud/Smartphone.vue`, `components/window/Smartphone.vue`, `components/window/smartphoneApps/messages.vue`, `components/window/smartphoneApps/contact.vue`, `components/window/smartphoneApps/taxi.vue`, `components/window/smartphoneApps/lifeinvader.vue`, `components/window/smartphoneApps/profil.vue`, `components/window/smartphoneApps/phoneCall.vue`, `components/window/smartphoneApps/navigation.vue`, `components/window/smartphoneApps/snake.vue`, `components/window/smartphoneApps/history.vue`, `components/window/smartphoneApps/vehNavigation.vue`, `components/window/smartphoneApps/banking.vue`, `components/window/smartphoneApps/quizDuell.vue`, `components/window/smartphoneApps/settings.vue`, `components/window/smartphoneApps/service.vue`
- **DB-Tabellen:** `business`, `character_chats`, `character_contacts`, `characters`, `fraction`
- **Server-Events (30):** `smartphone_addNewContact`, `smartphone_call`, `smartphone_callAccept`, `smartphone_changeFlightMode`, `smartphone_changeWallpaper`, `smartphone_deleteChat`, `smartphone_deleteContact`, `smartphone_editContact`, `smartphone_getChat`, `smartphone_hangup`, `smartphone_requestApps`, `smartphone_requestBanking`, `smartphone_requestChat`, `smartphone_requestChats`, `smartphone_requestContacts`, `smartphone_requestHistory`, `smartphone_requestNavigation`, `smartphone_requestNews`, `smartphone_requestProfil`, `smartphone_requestSettings`, `smartphone_requestTaxi`, `smartphone_requestTaxiDrivers`, `smartphone_requestVehicleNavigation`, `smartphone_sendHelpRequest`, `smartphone_sendLocationChat`, `smartphone_sendNewSMS`, `smartphone_sendSMS`, `smartphone_sendSMSNavigation`, `smartphone_sendServiceRequest`, `smartphone_toggleFavorite`

### PLY-11 · Laptop (Fraktions- & Verwaltungs-Apps)

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Laptop mit Apps: Akte, LSPD, FIB, LSMC, Army, DOJ/Government, Fahrschule (Driving), Einsatz, Streifen, Rundmeldung, E-Mail, Darknet, Company, Kennzeichen, Gifts/Redeem, Special, Support, LSC, Fahrzeuge; clientseitige Tab-Berechtigungen.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** 239 Server-Events; Rechte zwingend serverseitig prüfen (Client-Tabs sind nur Anzeige).

- **Server:** `src/Objects/LeitstelleBlips.cs`, `src/Objects/LspdDienstblattSync.cs`, `src/Objects/Laptop.cs`, `src/Handler/Laptop/Service/LsmvCallHandler.cs`, `src/Handler/Laptop/Service/SupportCallHandler.cs`, `src/Handler/Laptop/Service/LsmcCallHandler.cs`, `src/Handler/Laptop/Service/GovCallHandler.cs`, `src/Handler/Laptop/Service/LspdCallHandler.cs`, `src/Handler/Laptop/Service/ArmyCallHandler.cs`, `src/Handler/Fraction/EinsatzHandler.cs`, `src/Handler/Fraction/StreifenHandler.cs`, `src/RemoteEvent/Laptop/Apps/LaptopSupportEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopArmyEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopStreifenEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopLSPDEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopDrivingEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopEmailEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopLSMCEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopDojEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopGiftsEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopKennzeichenEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopAkteEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopVehiclesEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopCompanyEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopRundmeldungEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopSpecialEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopEinsatzEvent.cs`, `src/RemoteEvent/Laptop/Apps/LaptopDarknetEvent.cs`
- **Client:** `client/module/window/laptop/laptop.js`, `client/module/window/laptop/index.js`, `client/module/window/laptop/laptopPermissions.js`, `client/module/window/laptop/apps/lsc.js`, `client/module/window/laptop/apps/gifts.js`, `client/module/window/laptop/apps/darknet.js`, `client/module/window/laptop/apps/driving.js`, `client/module/window/laptop/apps/notification.js`, `client/module/window/laptop/apps/email.js`, `client/module/window/laptop/apps/army.js`, `client/module/window/laptop/apps/einsatz.js`, `client/module/window/laptop/apps/index.js`, `client/module/window/laptop/apps/special.js`, `client/module/window/laptop/apps/business.js`, `client/module/window/laptop/apps/fib.js`, `client/module/window/laptop/apps/streifen.js`, `client/module/window/laptop/apps/akte.js`, `client/module/window/laptop/apps/lsmc.js`, `client/module/window/laptop/apps/vehicles.js`, `client/module/window/laptop/apps/kennzeichen.js`, `client/module/window/laptop/apps/rundmeldung.js`, `client/module/window/laptop/apps/goverment.js`, `client/module/window/laptop/apps/lspd.js`
- **UI:** `components/hud/Laptop.vue`, `components/hud/LaptopApps/Calculator.vue`, `components/hud/LaptopApps/Lifeinvader.vue`, `components/hud/LaptopApps/VehicleLocation.vue`, `components/hud/LaptopApps/Settings.vue`, `components/hud/LaptopApps/Browser.vue`, `components/window/Laptop.vue`, `components/window/laptopApps/EMAIL.vue`, `components/window/laptopApps/FIB.vue`, `components/window/laptopApps/RUNDMELDUNG.vue`, `components/window/laptopApps/GIFTS.vue`, `components/window/laptopApps/DARKNET.vue`, `components/window/laptopApps/LSC.vue`, `components/window/laptopApps/LSMC.vue`, `components/window/laptopApps/SPECIAL.vue`, `components/window/laptopApps/LSPD.vue`, `components/window/laptopApps/LIFEINVADER.vue`, `components/window/laptopApps/GOVERMENT.vue`, `components/window/laptopApps/STREIFEN.vue`, `components/window/laptopApps/KENNZEICHEN.vue`, `components/window/laptopApps/AKTE.vue`, `components/window/laptopApps/COMPANY.vue`, `components/window/laptopApps/NOTIFICATION.vue`, `components/window/laptopApps/DRIVING.vue`, `components/window/laptopApps/VEHICLES.vue`, `components/window/laptopApps/EINSATZ.vue`, `components/window/laptopApps/SUPPORT.vue`, `components/window/laptopApps/ARMY.vue`
- **DB-Tabellen:** `account`, `business_member`, `character_crime`, `character_emails`, `character_lspd_information`, `character_vehicles`, `characters`, `crime_paragraph`, `fraction`, `garages`, `password_hash`, `redeem_codes`, `redeem_log`, `users`, `vehicles`
- **Server-Events (238):** `laptop_GOVERMENT_acceptRequest`, `laptop_GOVERMENT_addMember`, `laptop_GOVERMENT_announceZone`, `laptop_GOVERMENT_cancelZone`, `laptop_GOVERMENT_downrank`, `laptop_GOVERMENT_getZones`, `laptop_GOVERMENT_gtf`, `laptop_GOVERMENT_homeActive`, `laptop_GOVERMENT_kick`, `laptop_GOVERMENT_manageActive`, `laptop_GOVERMENT_removeRequest`, `laptop_GOVERMENT_requestVehicleData`, `laptop_GOVERMENT_searchPlayer`, `laptop_GOVERMENT_sendMessage`, `laptop_GOVERMENT_sendNotification`, `laptop_GOVERMENT_servicesActive`, `laptop_GOVERMENT_streifenActive`, `laptop_GOVERMENT_streifen_addMember`, `laptop_GOVERMENT_streifen_anforderung`, `laptop_GOVERMENT_streifen_create`, `laptop_GOVERMENT_streifen_delete`, `laptop_GOVERMENT_streifen_orten`, `laptop_GOVERMENT_streifen_removeMember`, `laptop_GOVERMENT_streifen_setStatus`, `laptop_GOVERMENT_streifen_update`, `laptop_GOVERMENT_uprank`, `laptop_army_acceptRequest`, `laptop_army_addMember`, `laptop_army_announceZone`, `laptop_army_cancelZone`, `laptop_army_downrank`, `laptop_army_getZones`, `laptop_army_gtf`, `laptop_army_homeActive`, `laptop_army_kick`, `laptop_army_manageActive`, `laptop_army_removeRequest`, `laptop_army_requestVehicleData`, `laptop_army_searchPlayer`, `laptop_army_sendMessage`, `laptop_army_sendNotification`, `laptop_army_servicesActive`, `laptop_army_streifenActive`, `laptop_army_streifen_addMember`, `laptop_army_streifen_anforderung`, `laptop_army_streifen_create`, `laptop_army_streifen_delete`, `laptop_army_streifen_orten`, `laptop_army_streifen_removeMember`, `laptop_army_streifen_setStatus`, `laptop_army_streifen_update`, `laptop_army_uprank`, `laptop_company_addMember`, `laptop_company_downrank`, `laptop_company_homeActive`, `laptop_company_kick`, `laptop_company_manageActive`, `laptop_company_uprank`, `laptop_darknet_addMember`, `laptop_darknet_downrank`, `laptop_darknet_fmedic`, `laptop_darknet_homeActive`, `laptop_darknet_kick`, `laptop_darknet_manageActive`, `laptop_darknet_uprank`, `laptop_driving_acceptRequest`, `laptop_driving_addMember`, `laptop_driving_downrank`, `laptop_driving_givelicense`, `laptop_driving_homeActive`, `laptop_driving_kick`, `laptop_driving_manageActive`, `laptop_driving_sendNotification`, `laptop_driving_servicesActive`, `laptop_driving_streifenActive`, `laptop_driving_streifen_addMember`, `laptop_driving_streifen_anforderung`, `laptop_driving_streifen_create`, `laptop_driving_streifen_delete`, `laptop_driving_streifen_orten`, `laptop_driving_streifen_removeMember`, `laptop_driving_streifen_setStatus`, `laptop_driving_streifen_update`, `laptop_driving_uprank`, `laptop_einsatz_bell`, `laptop_einsatz_create`, `laptop_einsatz_delete`, `laptop_einsatz_load`, `laptop_einsatz_loadFor`, `laptop_einsatz_quickRegister`, `laptop_einsatz_register`, `laptop_einsatz_requestMarker`, `laptop_einsatz_unregister`, `laptop_einsatz_update`, `laptop_email_deleteEmail`, `laptop_email_inboxActive`, `laptop_email_markRead`, `laptop_email_payFine`, `laptop_fib_acceptRequest`, `laptop_fib_addMember`, `laptop_fib_announceZone`, `laptop_fib_cancelZone`, `laptop_fib_civilduty`, `laptop_fib_downrank`, `laptop_fib_extendLicenseBan`, `laptop_fib_extra_createcaseActive`, `laptop_fib_extra_detailActive`, `laptop_fib_fibMostWanted`, `laptop_fib_fibhomeActive`, `laptop_fib_fibmanageActive`, `laptop_fib_fmedic`, `laptop_fib_getSuspend`, `laptop_fib_getZones`, `laptop_fib_giveCrime`, `laptop_fib_gtf`, `laptop_fib_kick`, `laptop_fib_locatePlayer`, `laptop_fib_removeCrime`, `laptop_fib_removeLicense`, `laptop_fib_removeRequest`, `laptop_fib_requestParagraph`, `laptop_fib_requestVehicleData`, `laptop_fib_saveDetails`, `laptop_fib_searchPlayer`, `laptop_fib_sendMessage`, `laptop_fib_sendNotification`, `laptop_fib_servicesActive`, `laptop_fib_setSuspend`, `laptop_fib_streifenActive`, `laptop_fib_streifen_addMember`, `laptop_fib_streifen_anforderung`, `laptop_fib_streifen_create`, `laptop_fib_streifen_delete`, `laptop_fib_streifen_orten`, `laptop_fib_streifen_removeMember`, `laptop_fib_streifen_setStatus`, `laptop_fib_streifen_update`, `laptop_fib_uprank`, `laptop_getUserFractionID`, `laptop_gifts_codesActive`, `laptop_gifts_createCode`, `laptop_gifts_load`, `laptop_lsmc_acceptRequest`, `laptop_lsmc_addEHK`, `laptop_lsmc_addMember`, `laptop_lsmc_downrank`, `laptop_lsmc_homeActive`, `laptop_lsmc_kick`, `laptop_lsmc_manageActive`, `laptop_lsmc_removeRequest`, `laptop_lsmc_sendNotification`, `laptop_lsmc_servicesActive`, `laptop_lsmc_streifenActive`, `laptop_lsmc_streifen_addMember`, `laptop_lsmc_streifen_anforderung`, `laptop_lsmc_streifen_create`, `laptop_lsmc_streifen_delete`, `laptop_lsmc_streifen_orten`, `laptop_lsmc_streifen_removeMember`, `laptop_lsmc_streifen_setStatus`, `laptop_lsmc_streifen_update`, `laptop_lsmc_uprank`, `laptop_lsmv_removeRequest`, `laptop_lspd_acceptRequest`, `laptop_lspd_addMember`, `laptop_lspd_announceZone`, `laptop_lspd_cancelZone`, `laptop_lspd_downrank`, `laptop_lspd_extendLicenseBan`, `laptop_lspd_extra_createcaseActive`, `laptop_lspd_extra_detailActive`, `laptop_lspd_fmedic`, `laptop_lspd_getZones`, `laptop_lspd_giveCrime`, `laptop_lspd_gtf`, `laptop_lspd_homeActive`, `laptop_lspd_kick`, `laptop_lspd_manageActive`, `laptop_lspd_prisonActive`, `laptop_lspd_removeCrime`, `laptop_lspd_removeLicense`, `laptop_lspd_removeRequest`, `laptop_lspd_requestParagraph`, `laptop_lspd_requestVehicleData`, `laptop_lspd_saveDetails`, `laptop_lspd_searchActive`, `laptop_lspd_searchPlayer`, `laptop_lspd_sendMessage`, `laptop_lspd_sendNotification`, `laptop_lspd_servicesActive`, `laptop_lspd_streifenActive`, `laptop_lspd_streifen_addMember`, `laptop_lspd_streifen_anforderung`, `laptop_lspd_streifen_create`, `laptop_lspd_streifen_delete`, `laptop_lspd_streifen_orten`, `laptop_lspd_streifen_removeMember`, `laptop_lspd_streifen_setStatus`, `laptop_lspd_streifen_update`, `laptop_lspd_uprank`, `laptop_special_acceptRequest`, `laptop_special_homeActive`, `laptop_special_manageActive`, `laptop_special_removeRequest`, `laptop_special_servicesActive`, `laptop_special_streifenActive`, `laptop_special_streifen_addMember`, `laptop_special_streifen_anforderung`, `laptop_special_streifen_create`, `laptop_special_streifen_delete`, `laptop_special_streifen_orten`, `laptop_special_streifen_removeMember`, `laptop_special_streifen_setStatus`, `laptop_special_streifen_update`, `laptop_streifen_addMember`, `laptop_streifen_anforderung`, `laptop_streifen_create`, `laptop_streifen_delete`, `laptop_streifen_load`, `laptop_streifen_loadFor`, `laptop_streifen_orten`, `laptop_streifen_removeMember`, `laptop_streifen_setStatus`, `laptop_streifen_update`, `laptop_support_acceptTicket`, `laptop_support_ban`, `laptop_support_chat`, `laptop_support_kick`, `laptop_support_removeTicket`, `laptop_support_revive`, `laptop_support_supporthomeActive`, `laptop_support_supportplayerlistActive`, `laptop_support_supportteamActive`, `laptop_support_teleport`, `laptop_support_teleport_player`, `laptop_support_teleport_player_to_me`, `laptop_support_toggle_chat`, `laptop_vehicles_getlist`

### ECO-01 · Bank, ATM & Geldübergabe

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** ATM (Abheben, Einzahlen, Überweisen), Geld geben, Banking-App.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Beträge serverseitig validieren (> 0, endlich, Distanz) – siehe KNOWN_ISSUES.

- **Server:** `src/Handler/Atm/AtmHandler.cs`, `src/RemoteEvent/Atm/AtmEvent.cs`, `src/RemoteEvent/GiveMoney/GiveMoneyEvent.cs`
- **Client:** `client/module/hud/giveMoney/index.js`, `client/module/window/atm/index.js`
- **UI:** `components/hud/GiveMoney.vue`, `components/window/Atm.vue`
- **DB-Tabellen:** `atm`
- **Server-Events (5):** `atm_deposit`, `atm_requestData`, `atm_transfer`, `atm_withdraw`, `giveMoney_sendMoney`

### ECO-02 · Zahlungsauswahl & Payment

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Zentrale Bezahlauswahl (Bar/Karte), Payment-Fenster mit Callback-Events, Amount-Eingabe.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Dynamische Callback-Events serverseitig auf erlaubte Liste beschränken.

- **Server:** `src/Objects/PaymentSelection.cs`, `src/Handler/Payment/PaymentSelectionHandler.cs`, `src/RemoteEvent/Payment/PaymentEvent.cs`, `src/RemoteEvent/Payment/PaymentSelectionEvent.cs`, `src/RemoteEvent/Amount/AmountEvent.cs`
- **Client:** `client/module/window/paymentSelection/index.js`, `client/module/window/amount/index.js`, `client/module/window/payment/index.js`
- **UI:** `components/window/PaymentSelection.vue`, `components/window/Amount.vue`, `components/window/Payment.vue`
- **DB-Tabellen:** `character_vehicles`, `character_vehicles_tuning`, `type`, `vehicle_tuningtime`
- **Server-Events (17):** `carplate_accept`, `carplate_accept_paid`, `carplate_deny`, `paymentSelection_trigger`, `speedcamera_accept`, `speedcamera_deny`, `tuning_accept`, `tuning_accept_paid`, `tuning_deny`, `tuning_light_accept`, `tuning_light_accept_paid`, `tuning_light_deny`, `tuning_neon_accept`, `tuning_neon_accept_paid`, `tuning_neon_deny`, `vehUnplate_accept`, `vehUnplate_accept_paid`

### ECO-03 · Inventar & Items

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Spieler-, Kofferraum-, Fraktions-, Labor-, Haus-, Lager-, Camper-, Handschuhfach-Inventare; Item-Nutzung (Essen, Trinken, Werkzeuge, Ressourcen, Waffen, Munition), Gewicht, Drop/Give.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Größtes Gameplay-System (Event-Datei 204 KB); Transaktionen atomar machen.

- **Server:** `src/Objects/Inventory.cs`, `src/Objects/Items/ItemDrink.cs`, `src/Objects/Items/InventoryItems.cs`, `src/Objects/Items/Item.cs`, `src/Objects/Items/ItemEat.cs`, `src/Objects/Items/ItemAmmunation.cs`, `src/Objects/Items/ItemRessource.cs`, `src/Objects/Items/ItemWeapon.cs`, `src/Objects/Items/ItemConsumable.cs`, `src/Objects/Items/ItemTools.cs`, `src/Handler/Elements/PlacedElementsHandler.cs`, `src/Handler/Item/InventoryItemData.cs`, `src/Handler/Item/ItemHandler.cs`, `src/RemoteEvent/Inventory/InventoryEvent.cs`
- **Client:** `client/module/window/inventory/index.js`
- **UI:** `components/window/Inventory.vue`
- **DB-Tabellen:** `character_ammo_evidence`
- **Server-Events (16):** `inventory_dropItem_other`, `inventory_dropItems`, `inventory_dropgun`, `inventory_giveItem`, `inventory_moveItem`, `inventory_open_clothMenu`, `inventory_open_keymenu`, `inventory_packgun`, `inventory_removeGuns`, `inventory_requestData`, `inventory_requestData_give`, `inventory_requestData_other`, `inventory_showLicense`, `inventory_showPerso`, `inventory_useItem`, `inventory_useItemOnTarget`
- **FiveM-Erweiterung Slot-Inventar (SLOTINV, 15.12.2026, Phasen 1–5 implementiert, ingame nicht getestet):** Slot-Anordnung über den bestehenden Mengen-Tabellen (`inventory_slot_layout`, Migration V101, ADR-042); Raster je Behälter in beiden Designs (`ui/src/components/window/inventory/SlotGrid.vue`); neue Server-Events `inventory_moveSlot`, `inventory_dropSlot`, `inventory_useSlot`, `press_hotbar` (ersetzt `press_dot`/`press_comma`); Slot-Anzahlen je Lagerart in /settings → Inventar; Durchsetzung der Limits per `inventory.slotsEnforced` (aus bis zum Ingame-Test). Spec: `docs/specs/SLOTINV-slot-inventar.md`.

### ECO-04 · Shops, Händler & Ankauf

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** 24/7-Shops, Shop-Überfall (Shoprob), Dealer, Item-Seller, NativeUI-Ankauf (Fisch, Materialien, Waffen), Waffen-Craft (CreateGun), Guns-Shop.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Preise nur serverseitig; NativeUI über NUI-Menü.

- **Server:** `src/Handler/ItemSeller/ItemSellerItemHandler.cs`, `src/Handler/ItemSeller/ItemSellerHandler.cs`, `src/Handler/Shop/ShopItem.cs`, `src/Handler/Shop/ShopFightLocationHandler.cs`, `src/Handler/Shop/ShopFightSpawnLocationHandler.cs`, `src/Handler/Shop/ShopHandler.cs`, `src/Handler/Shop/ShopProtectionMoneyHandler.cs`, `src/Handler/Shop/ShopFightVehicleSpawnLocationHandler.cs`, `src/Handler/Dealers/DealerHandler.cs`, `src/Handler/Dealers/DealerItemHandler.cs`, `src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellMaterialsEvent.cs`, `src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellWeaponEvent.cs`, `src/RemoteEvent/NativeUI/ItemSell/NativeUIItemSellFishEvent.cs`, `src/RemoteEvent/NativeUI/Weapons/NativeUIGunsEvent.cs`, `src/RemoteEvent/NativeUI/Weapons/NativeUICreateGunEvent.cs`, `src/RemoteEvent/Shop/ShopEvent.cs`
- **Client:** `client/module/window/shop/index.js`
- **UI:** `components/window/ClothShop.vue`, `components/window/Shop.vue`, `components/window/Shoprob.vue`
- **DB-Tabellen:** `dealer`, `dealer_items`, `dealer_position`, `gangwar_spawnloc`, `gangwar_vehspawnloc`, `item_seller_items`, `shop`, `shop_item`
- **Server-Events (95):** `nativeUI_create`, `nativeUI_createAmmo`, `nativeUI_createWeapon`, `nativeUI_creategun_advancedrifle`, `nativeUI_creategun_advancedrifle_mag`, `nativeUI_creategun_assaultrifle`, `nativeUI_creategun_assaultrifle_mag`, `nativeUI_creategun_assaultrifle_mk2`, `nativeUI_creategun_assaultrifle_mk2_mag`, `nativeUI_creategun_compactrifle`, `nativeUI_creategun_compactrifle_mag`, `nativeUI_creategun_gusenberg`, `nativeUI_creategun_gusenberg_mag`, `nativeUI_creategun_microsmg`, `nativeUI_creategun_microsmg_mag`, `nativeUI_creategun_minismg`, `nativeUI_creategun_minismg_mag`, `nativeUI_creategun_pdw`, `nativeUI_creategun_pdw_mag`, `nativeUI_creategun_pumpshotgun`, `nativeUI_creategun_pumpshotgun_mag`, `nativeUI_creategun_revolver`, `nativeUI_creategun_revolver_mag`, `nativeUI_get`, `nativeUI_getAmmo_Advancedrifle`, `nativeUI_getAmmo_Assaultrifle`, `nativeUI_getAmmo_Assaultrifle_mk2`, `nativeUI_getAmmo_Combatpdw`, `nativeUI_getAmmo_Compactrifle`, `nativeUI_getAmmo_Gusenberg`, `nativeUI_getAmmo_Microsmg`, `nativeUI_getAmmo_Minismg`, `nativeUI_getAmmo_Pumpshotgun`, `nativeUI_getAmmo_Revolver`, `nativeUI_getAmmo_Sniperrifle`, `nativeUI_getGun_Advancedrifle`, `nativeUI_getGun_Assaultrifle`, `nativeUI_getGun_Assaultrifle_mk2`, `nativeUI_getGun_Combatpdw`, `nativeUI_getGun_Compactrifle`, `nativeUI_getGun_Gusenberg`, `nativeUI_getGun_Microsmg`, `nativeUI_getGun_Minismg`, `nativeUI_getGun_Pumpshotgun`, `nativeUI_getGun_Revolver`, `nativeUI_sell_aal`, `nativeUI_sell_advancedRifle`, `nativeUI_sell_algen`, `nativeUI_sell_assaultRifleMK2`, `nativeUI_sell_assaultSMG`, `nativeUI_sell_assualtRifle`, `nativeUI_sell_blob`, `nativeUI_sell_brassen`, `nativeUI_sell_bullpupRifle`, `nativeUI_sell_bullpupRifleMK2`, `nativeUI_sell_carbineRifle`, `nativeUI_sell_carbineRifleMK2`, `nativeUI_sell_combatPDW`, `nativeUI_sell_compact`, `nativeUI_sell_dolphin`, `nativeUI_sell_eisen`, `nativeUI_sell_forellenbarsch`, `nativeUI_sell_glas`, `nativeUI_sell_gusenberg`, `nativeUI_sell_hecht`, `nativeUI_sell_karpfen`, `nativeUI_sell_kugelfisch`, `nativeUI_sell_lachs`, `nativeUI_sell_lantern`, `nativeUI_sell_marksmanRifle`, `nativeUI_sell_microMG`, `nativeUI_sell_miniSMG`, `nativeUI_sell_oktopus`, `nativeUI_sell_plastik`, `nativeUI_sell_pumpshotgun`, `nativeUI_sell_pumpshotgunMK2`, `nativeUI_sell_revolver`, `nativeUI_sell_rochen`, `nativeUI_sell_schuh`, `nativeUI_sell_schwarzpulver`, `nativeUI_sell_seahorse`, `nativeUI_sell_seeteufel`, `nativeUI_sell_shark`, `nativeUI_sell_smg`, `nativeUI_sell_sniper`, `nativeUI_sell_stahl`, `nativeUI_sell_thunfisch`, `nativeUI_sell_tilapia`, `nativeUI_sell_token`, `nativeUI_sell_turtle`, `shop_buy`, `shop_buy_complete`, `store_addWaretyPackage`, `store_orderWarety`, `store_setWaretyPrice`

### ECO-05 · Business-System

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Unternehmen kaufen/verwalten (Tankstellen, Shops, Tattoo, Tuning, Barber, Ölstationen), Business-Kontrollpanel, Mitglieder, Bestellungen/Warenlieferung, Firmenkasse, Firma gründen.

- **Server:** `src/Objects/BusinessControl.cs`, `src/Handler/Business/BusinessHandler.cs`, `src/Handler/Business/BusinessOrderHandler.cs`, `src/Handler/Business/BusinessMemberHandler.cs`, `src/RemoteEvent/BusinessControl/BusinessControlEvent.cs`, `src/RemoteEvent/NativeUI/Business/NativeUIWaretyEvent.cs`, `src/RemoteEvent/Company/CompanyEvent.cs`, `src/RemoteEvent/Company/CreateCompanyEvent.cs`
- **Client:** `client/module/window/business/index.js`, `client/module/window/businessControl/index.js`
- **UI:** `components/window/BusinessControl.vue`, `components/window/OverviewGoods.vue`, `components/window/CreateCompany.vue`
- **DB-Tabellen:** `amount`, `business`, `business_member`, `business_store_order`, `character_vehicles`, `characters`, `log_business_money`
- **Server-Events (25):** `CreateCompanyEvent_create`, `businessControl_buyBarber`, `businessControl_buyFuelstation`, `businessControl_buyOil`, `businessControl_buyStore`, `businessControl_buyTattoo`, `businessControl_buyTuning`, `businessControl_update`, `businessbank_deposit`, `businessbank_withdraw`, `nativeUI_store_bag1`, `nativeUI_store_bag2`, `nativeUI_store_bag3`, `nativeUI_store_bag4`, `nativeUI_store_cards`, `nativeUI_store_chips`, `nativeUI_store_coin`, `nativeUI_store_cube`, `nativeUI_store_fuel`, `nativeUI_store_heal`, `nativeUI_store_notebook`, `nativeUI_store_radio`, `nativeUI_store_repair`, `nativeUI_store_smartphone`, `nativeUI_store_water`

### ECO-06 · Jobs, Farming & Fischen

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Jobs (NativeUI), Job-Fahrzeuge, Farming-Felder/Verarbeitung/Verkauf, Angeln mit Positionen.

- **Server:** `src/Command/Admin/CreateFarm.cs`, `src/Handler/Jobs/JobsHandler.cs`, `src/Handler/Farming/PlayerFarmingProcessHandler.cs`, `src/Handler/Farming/FarmingHandler.cs`, `src/Handler/Farming/PlayerFarmingHandler.cs`, `src/Handler/Farming/FarmingSellHandler.cs`, `src/Handler/Farming/FarmingProcessHandler.cs`, `src/RemoteEvent/NativeUI/Jobs/NativeUIJobEvent.cs`, `src/RemoteEvent/Jobs/JobEvent.cs`, `src/RemoteEvent/Fishing/FishingEvent.cs`
- **Client:** `client/module/job/job.js`
- **DB-Tabellen:** `farming_field`, `farming_processor`, `farming_sell`, `job_position`, `map_objects`, `speed_camera`
- **Server-Events (4):** `fishing_on_boat_event`, `job_checkPoint`, `nativeUI_startJob`, `nativeUI_stopJob`

### ECO-07 · Ölpumpen & Tankstellen

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Ölförderung, Befüllung von Tankern, Belieferung von Tankstellen, Tanken.

- **Server:** `src/Handler/OilPump/OilpumpFillHandler.cs`, `src/Handler/OilPump/OilPumpHandler.cs`, `src/Handler/OilPump/OilpumpFillFuelstationHandler.cs`, `src/Handler/FuelStation/FuelStationHandler.cs`, `src/Handler/FuelStation/FuelPumpHandler.cs`, `src/RemoteEvent/Fuelstation/FuelstationEvent.cs`, `src/RemoteEvent/Oilpump/OilpumpEvent.cs`
- **Client:** `client/module/window/oilpump/index.js`, `client/module/window/fuelstation/index.js`
- **UI:** `components/window/Oilpump.vue`, `components/window/Fuelstation.vue`
- **DB-Tabellen:** `fuelstation`, `fuelstation_fuelpumps`, `oilstation`
- **Server-Events (3):** `fuelStation_pay`, `fuelstation_request`, `oilpump_fill`

### ECO-08 · Casino

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Roulette (Runden, Countdown) und Slots mit Chips (Item 121).

- **Server:** `src/Objects/Slots.cs`, `src/Objects/Roulette.cs`, `src/Handler/Casino/RouletteHandler.cs`, `src/Handler/Casino/RouletteSetPaymentHandler.cs`, `src/RemoteEvent/Casino/SlotsEvent.cs`, `src/RemoteEvent/Casino/RouletteEvent.cs`
- **Client:** `client/module/window/slots/index.js`, `client/module/window/roulette/index.js`
- **UI:** `components/window/Slots.vue`, `components/window/Roulette.vue`
- **Server-Events (3):** `roulette_close`, `roulette_setBet`, `slots_start`

### ECO-09 · Redeem-Codes & Geschenke

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Einlösbare Codes (Items, Geld, Fahrzeuge), Verwaltung über Laptop-App Gifts.

- **Server:** `src/Handler/Redeem/RedeemHandler.cs`
- **DB-Tabellen:** `character_vehicles`, `redeem_codes`, `redeem_redemptions`

### VEH-01 · Fahrzeugkern

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Fahrzeugobjekte, Spawn aus DB, Motor/Schloss/Kraftstoff/Kilometer, Positionsspeicherung, Kennzeichen, Ein-/Aussteigen, Fahrzeug-HUD, Sync (Blinker, Fenster, Türen, Reifen), Tempolimiter, Sirene.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** CreateVehicleServerSetter + State Bags für Fahrzeugstatus; RAGE-Shared-Data → Entity(veh).state.

- **Server:** `src/Objects/Vehicles.cs`, `src/ServerEvent/PlayerExitVehicle.cs`, `src/ServerEvent/PlayerEnterVehicle.cs`, `src/Load/LoadVehicles.cs`, `src/Handler/ToggleSiren/ToggleSiren.cs`, `src/Handler/Vehicles/VehicleHandler.cs`, `src/RemoteEvent/Vehicles/SpeedCapManager.cs`, `src/RemoteEvent/Vehicles/VehicleGuiEvent.cs`, `src/RemoteEvent/Vehicles/SpeedCapScript.cs`
- **Client:** `client/module/hud/vehicleGui/index.js`, `client/module/events/playerEnterVehicle.js`, `client/module/events/playerLeaveVehicle.js`, `client/module/vehicle/speedcapclient.js`, `client/module/vehicle/enter.js`, `client/module/vehicle/lightControl.js`, `client/module/vehicle/index.js`, `client/module/vehicle/toggleSiren.js`, `client/module/vehicle/speedCamera.js`, `client/module/vehicle/sync.js`, `client/module/vehicle/carLight.js`
- **UI:** `components/hud/VehicleGui.vue`
- **DB-Tabellen:** `amount`, `camper_inv`, `character_vehicles`, `character_vehicles_sync`, `character_vehicles_tuning`, `vehicle_gloveboxinventory`, `vehicle_inventory`, `vehicle_key`, `vehicles`, `wheel0`
- **Server-Events (5):** `toggleSiren`, `vehicleGui_requestVehicleData`, `vehicle_drivenKilometers`, `vehicle_enterCheck`, `vehicle_setDefekt`

### VEH-02 · Garagen & Abschleppen

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Garagen ein-/ausparken, Hausgaragen, Verwahrstelle (abgeschleppt).

- **Server:** `src/Objects/Garage.cs`, `src/Command/Admin/CreateGarage.cs`, `src/Handler/Garages/GarageHandler.cs`, `src/RemoteEvent/Garage/GarageEvent.cs`, `src/RemoteEvent/NativeUI/Garage/NativeUITowedGarageEvent.cs`
- **Client:** `client/module/window/garage/index.js`
- **UI:** `components/window/Garage.vue`
- **DB-Tabellen:** `character_vehicles`, `garages`, `garages_spawnpoint`, `vehicle_key`, `vehicles`
- **Server-Events (5):** `garage_getVehicle`, `garage_parkVehicle`, `garage_requestGarageData`, `nativeUI_freeTowedVehicle`, `nativeUI_getTowedVehicle`

### VEH-03 · Autohaus & Export

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Fahrzeughändler mit Ausstellungsfahrzeugen, Kauf, Broker/Export-Händler.

- **Server:** `src/Objects/Broker.cs`, `src/Command/Admin/CreateVehicleShop.cs`, `src/Handler/VehicleShop/VehicleShopHandler.cs`, `src/Handler/VehicleShop/VehicleShopVehicles.cs`, `src/RemoteEvent/Broker/BrokerEvent.cs`, `src/RemoteEvent/VehicleShops/VehicleShopEvent.cs`
- **Client:** `client/module/window/vehicleshop/index.js`, `client/module/window/broker/index.js`
- **UI:** `components/window/Vehicleshop.vue`, `components/window/Broker.vue`
- **DB-Tabellen:** `character_vehicles`, `characters`, `vehicles`, `vehicleshop`, `vehicleshop_displayvehicle`, `vehicleshop_vehicles`, `vehicleshop_vehicles_rotation`
- **Server-Events (14):** `broker_accept`, `broker_acceptHouseState`, `broker_accept_first`, `broker_accept_second`, `broker_request`, `broker_sellState`, `carshop_buycar`, `carshop_buycarBusiness`, `carshop_buycarFraction`, `carshop_buycar_complete`, `carshop_close`, `carshop_left`, `carshop_right`, `carshop_tryVeh`

### VEH-04 · Tuning, Lackierung, Neon, Scheinwerfer, Kennzeichen, Waschanlage

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Tuning-Shops, Teile, Lackierer, Neon, farbige Scheinwerfer, Wunschkennzeichen, Kennzeichen entfernen, Waschstraße.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** SetVehicleMod, SetVehicleNeonLightEnabled etc. clientseitig durch Fahrzeugbesitzer, Persistenz in DB.

- **Server:** `src/Handler/Carplate/CarplatePayHandler.cs`, `src/Handler/Tuning/TuningLightPayHandler.cs`, `src/Handler/Tuning/TuningNeonPayHandler.cs`, `src/Handler/Tuning/TuningPartHandler.cs`, `src/Handler/Tuning/TuningStoreHandler.cs`, `src/Handler/Tuning/TuningHandler.cs`, `src/Handler/Tuning/TuningPayHandler.cs`, `src/RemoteEvent/ColoredHeadlights/ColoredHeadlightsEvent.cs`, `src/RemoteEvent/NativeUI/CarWash/NativeUICarWashEvent.cs`, `src/RemoteEvent/Neon/NeonEvent.cs`, `src/RemoteEvent/Carpainting/CarpaintingEvent.cs`, `src/RemoteEvent/Tuning/TuningEvent.cs`, `src/RemoteEvent/Carplates/CarplatesEvent.cs`
- **Client:** `client/module/window/carpainting/index.js`, `client/module/window/tuning/index.js`, `client/module/window/neonWindow/index.js`, `client/module/window/colorHeadlights/index.js`, `client/module/window/carplates/index.js`
- **UI:** `components/window/NeonWindow.vue`, `components/window/Carplates.vue`, `components/window/ColoredHeadlights.vue`, `components/window/Carpainting.vue`, `components/window/Tuning.vue`
- **DB-Tabellen:** `character_vehicles_tuning`, `tuning_location`, `tuning_store`, `type`
- **Server-Events (17):** `carplates_changePlate`, `carplates_checkPlate`, `carplates_sendPlateRequest`, `coloredHeadlights_reset`, `coloredHeadlights_set`, `coloredHeadlights_show`, `nativeUI_washVehicle`, `neon_reset`, `neon_set`, `neon_show`, `paintVeh_close`, `paintVeh_setColor`, `paintVeh_setPaint`, `tuning_addParts`, `tuning_removeParts`, `tuning_requestPart`, `tuning_showPart`

### VEH-05 · Fahrzeugschlüssel

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Schlüsselsystem für Fahrzeuge, Häuser, Lager.

- **Server:** `src/Objects/KeySystem.cs`, `src/RemoteEvent/KeySystem/KeySystemEvent.cs`
- **Client:** `client/module/window/keySystem/index.js`
- **UI:** `components/window/KeySystem.vue`
- **DB-Tabellen:** `character_vehicles`, `house_key`, `storage`, `storage_key`, `vehicle_key`, `vehicles`
- **Server-Events (2):** `keySystem_dropKey`, `keySystem_giveKey`

### VEH-06 · Blitzer

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Feste und mobile Blitzer, Bußgeld per Amount-Dialog.

- **Server:** `src/Objects/SpeedCamera.cs`, `src/Handler/SpeedCamera/MobileSpeedCameraHandler.cs`, `src/Handler/SpeedCamera/SpeedCameraHandler.cs`, `src/RemoteEvent/SpeedCamera/SpeedCameraEvent.cs`
- **Client:** `client/module/vehicle/speedCamera.js`
- **Server-Events (1):** `speedCamera_sendShot`

### VEH-07 · Aus Fahrzeug werfen (Eject)

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Insassen aus dem Fahrzeug werfen.

- **Server:** `src/RemoteEvent/Eject/EjectEvent.cs`
- **Client:** `client/module/window/eject/index.js`
- **UI:** `components/window/Eject.vue`
- **Server-Events (1):** `eject_player`

### WRL-01 · Häuser, Interiors & Mieter

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** 999 Häuser, Kauf, Miete, Mieter, Hausinventar/Erweiterung, Interiors, Hotelzimmer-UI.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Interiors per Routing Bucket/IPL; Türen über Door-System (AddDoorToSystem).

- **Server:** `src/Objects/House.cs`, `src/Command/Admin/CreateHouse.cs`, `src/Load/LoadInterior.cs`, `src/Handler/House/RenterHandler.cs`, `src/Handler/House/InteriorHandler.cs`, `src/Handler/House/HouseHandler.cs`, `src/RemoteEvent/House/HouseEvent.cs`
- **Client:** `client/module/window/house/index.js`
- **UI:** `components/window/House.vue`, `components/window/HotelRooms.vue`
- **DB-Tabellen:** `amount`, `character_vehicles`, `characters`, `house`, `house_expansion_inventory`, `house_garagespawnpoint`, `house_inventory`, `house_key`, `house_renter`, `storage`, `vehicles`
- **Server-Events (13):** `basement_enter`, `house_buyBase`, `house_buyHouse`, `house_changelock`, `house_enter`, `house_kickrenter`, `house_rent`, `house_setRent`, `house_showGarage`, `house_takeRent`, `house_unrent`, `house_updateBasement`, `house_updateGarage`

### WRL-02 · Lager (Storage) & Spinde

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Lagerhallen, Charakter- und Fraktionsspinde.

- **Server:** `src/Handler/Storage/StorageHandler.cs`, `src/Handler/Storage/FractionSpindHandler.cs`, `src/Handler/Storage/CharacterSpindHandler.cs`, `src/RemoteEvent/Storage/StorageEvent.cs`
- **Client:** `client/module/window/storage/index.js`
- **UI:** `components/window/Storage.vue`
- **DB-Tabellen:** `amount`, `character_spind`, `fraction_spind`, `storage`, `storage_inventory`, `storage_key`, `storage_upgrade`
- **Server-Events (4):** `storage_buyStorage`, `storage_changelock`, `storage_enter`, `storage_upgradeStorage`

### WRL-03 · Türen, Jumppoints, IPLs, Map-Objekte, Blips, Peds

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Türsystem (439 Türen), Teleportpunkte, IPL-Laden, Kartenobjekte, Blips, NPCs, Lichtsteuerung, Navigation.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Türen: Door-System-Natives; IPLs: RequestIpl clientseitig; Blips clientseitig erzeugen (Server sendet Daten).

- **Server:** `src/Objects/Doors.cs`, `src/Objects/LightControl.cs`, `src/Command/Admin/CreatePed.cs`, `src/Command/Admin/CreateNavi.cs`, `src/Command/Admin/Teleport.cs`, `src/Handler/JumpPoint/JumpPointIPLHandler.cs`, `src/Handler/JumpPoint/JumpPointHandler.cs`, `src/Handler/Peds/PedHandler.cs`, `src/Handler/Door/DoorHandler.cs`
- **Client:** `client/module/doors/index.js`, `client/module/ped/index.js`, `client/module/lightcontrol/index.js`
- **DB-Tabellen:** `doors`, `jumppoint`, `navigation`, `ped`

### WRL-04 · Wetter, Zeit & DEFCON

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Wetterzyklus (Visual-Crossing-Abfrage auskommentiert), DEFCON-Stufe nach Uhrzeit, Restart-Steuerung.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** GlobalState + clientseitiges SetWeatherTypeNowPersist / NetworkOverrideClockTime.

- **Server:** `src/Objects/Weather.cs`

### WRL-05 · Kleidungsgeschäfte, Umkleiden, Friseur, Tattoo

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Kleidungsshops (12.158 Kleidungsstücke), Umkleiden/Outfits, Kleidungsmenü, Barber, Tattoostudio.

- **Server:** `src/Objects/Barber.cs`, `src/Command/Admin/CreateClothShop.cs`, `src/Handler/Barber/HairStyleHandler.cs`, `src/Handler/Barber/BarberHandler.cs`, `src/Handler/Tattoo/TattooItems.cs`, `src/Handler/Tattoo/TattooHandler.cs`, `src/Handler/ClothChange/ClothChangeHandler.cs`, `src/Handler/ClothShop/ClothShopHandler.cs`, `src/RemoteEvent/Barber/BarberEvent.cs`, `src/RemoteEvent/CharacterClothMenu/CharacterClothMenuEvent.cs`, `src/RemoteEvent/Tattoo/TattooEvent.cs`, `src/RemoteEvent/ClothChange/ClothChangeEvent.cs`, `src/RemoteEvent/ClothShop/ClothShopEvent.cs`
- **Client:** `client/module/window/clothChange/index.js`, `client/module/window/tattoo/index.js`, `client/module/window/characterClothMenu/index.js`, `client/module/window/barber/index.js`, `client/module/window/clothShop/index.js`
- **UI:** `components/window/Tattoostudio.vue`, `components/window/Barber.vue`, `components/window/ClothShop.vue`, `components/window/ClothChange.vue`, `components/window/CharacterClothMenu.vue`
- **DB-Tabellen:** `barbershop`, `character_cloth`, `character_owngoods`, `character_properties`, `cloth_change`, `cloth_slot`, `clothgoods`, `clothitem`, `hairstyles`, `prop_slot`, `tattoo_list`, `tattoo_shop`, `tattoo_shop_items`
- **Server-Events (22):** `CharacterClothMenuEvent_Change`, `barber_complete`, `barber_complete_paid`, `barber_setHairColor`, `barber_showHairColor`, `clothChange_requestData`, `clothChange_saveOutfit`, `clothChange_setOutfit`, `clothChange_showCloth`, `clothChange_showClothAccessiore`, `clothChange_wearCloth`, `clothChange_wearClothAccessiore`, `clothShop_buy`, `clothShop_buy_complete`, `clothShop_requestClothItem`, `clothShop_requestData`, `clothShop_requestOutfits`, `clothShop_showAccessoire`, `clothShop_showCloth`, `tattoo_buy`, `tattoo_show`, `tattoo_show_other`

### WRL-06 · Boombox, Lifeinvader, Hochzeit, Taxi

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Boombox (Radio-Streams), Lifeinvader-Anzeigen, Ehe-System, Taxi-Ruf und -Fahrer.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Boombox-Audio: NUI-Audio (z.B. Howler) mit Distanzberechnung oder xsound-ähnliche Lösung.

- **Server:** `src/Handler/Service/TaxiDriverHandler.cs`, `src/Handler/Service/TaxiCallHandler.cs`, `src/Handler/Boombox/BoomboxHandler.cs`, `src/Handler/Lifeinvader/LifeinvaderHandler.cs`, `src/RemoteEvent/Boombox/BoomboxEvent.cs`, `src/RemoteEvent/Wedding/WeddingEvent.cs`, `src/RemoteEvent/Lifeinvader/Lifeinvader.cs`, `src/RemoteEvent/Taxi/TaxiEvent.cs`
- **Client:** `client/module/window/taxi/index.js`, `client/module/window/boombox/index.js`, `client/module/window/lifeinvader/index.js`, `client/module/window/wedding/index.js`
- **UI:** `components/hud/LaptopApps/Lifeinvader.vue`, `components/window/Boombox.vue`, `components/window/Lifeinvader.vue`, `components/window/Taxi.vue`, `components/window/Wedding.vue`
- **Server-Events (10):** `boombox_leftSender`, `boombox_pause`, `boombox_play`, `boombox_rightSender`, `lifeinvader_sendText`, `radio_requestSender`, `taxi_acceptRequest`, `taxi_exitJob`, `taxi_joinJob`, `wedding_send`

### FRA-01 · Fraktionen (Kern)

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** 13 Fraktionen (Staat + Gangs), Ränge, Basis-Zugänge, Interaktionspunkte, Fraktionsbank, Fraktionswaffen, Payday, Caps.

- **Server:** `src/Objects/Fraction.cs`, `src/Command/Admin/SetFraction.cs`, `src/Load/LoadFraction.cs`, `src/Handler/Fraction/FractionWeapons.cs`, `src/Handler/Fraction/FractionInteractionHandler.cs`, `src/Handler/Fraction/FractionCapHandler.cs`, `src/Handler/Fraction/FractionBaseEnterHandler.cs`, `src/Handler/Fraction/FractionHandler.cs`, `src/RemoteEvent/NativeUI/Fraction/NativeUIGeneralEvent.cs`, `src/RemoteEvent/Fractions/FractionBankEvent.cs`
- **Client:** `client/module/window/fractionbank/index.js`
- **UI:** `components/window/Fractionbank.vue`
- **DB-Tabellen:** `amount`, `characters`, `createammu`, `creategun`, `fraction`, `fraction_bank`, `fraction_enter`, `fraction_interaction`, `fraction_inventory`, `fraction_special_cap`, `fraction_weapon`, `log_fraction_money`, `log_guncreate`, `respawn_point`
- **Server-Events (12):** `dealer_sell_item`, `fraction_buy_item`, `fractionbank_deposit`, `fractionbank_withdraw`, `item_seller_sell_item`, `nativeUI_ammo`, `nativeUI_changeDuty`, `nativeUI_changespecialDuty`, `nativeUI_enterGangwar`, `nativeUI_equipment`, `nativeUI_upgradeStorage`, `nativeUI_weapons`

### FRA-02 · Gangwar, Schutzgeld, Labor, Drogen

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Gangwar (gwd), Schutzgeld von Shops/Kokain, Fraktionslabor mit Einbruch, Weed-Anbau, Drogen-NativeUI.

- **Server:** `src/Handler/Drugs/WeedHandler.cs`, `src/Handler/Drugs/CocainProtectionMoneyHandler.cs`, `src/Handler/Shop/ShopFightLocationHandler.cs`, `src/Handler/Shop/ShopFightSpawnLocationHandler.cs`, `src/Handler/Shop/ShopProtectionMoneyHandler.cs`, `src/Handler/Shop/ShopFightVehicleSpawnLocationHandler.cs`, `src/Handler/Fraction/FractionLaboratoryHandler.cs`, `src/RemoteEvent/NativeUI/Drugs/NativeUIDrugs.cs`
- **Client:** `client/module/hud/gangwar/index.js`
- **UI:** `components/hud/Gangwar.vue`
- **DB-Tabellen:** `fraction_laboratory`, `gangwar_spawnloc`, `gangwar_vehspawnloc`, `weed_plant`
- **Server-Events (4):** `nativeUI_sellDrugs`, `nativeUI_sellGold`, `nativeUI_sellJoints`, `nativeUI_sellPapers`

### FRA-03 · Szenarien (Raubüberfälle)

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Konfigurierbare Szenarien (HumanLabs, Staatsbank, Fleeca …) mit Cap-Anzeige.

- **Server:** `src/Load/LoadSzenario.cs`, `src/Handler/Szenario/SzenarioCapUpdate.cs`, `src/Handler/Szenario/SzenarioHandler.cs`
- **Client:** `client/module/hud/szenarioCap/index.js`
- **UI:** `components/hud/SzenarioCap.vue`
- **DB-Tabellen:** `szenario`

### FRA-04 · Justiz: Strafen, Zellen, Checkpoint-Gefängnis

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Strafkatalog (Kategorien/Paragraphen), Gefängniszellen, Checkpoint-Prison (cpjail), Admin-Jail.

- **Server:** `src/Objects/CheckpointPrison.cs`, `src/Command/Admin/CreateCell.cs`, `src/Handler/Cells/CellHandler.cs`, `src/Handler/Characters/CharacterPoliceInformation.cs`, `src/Handler/Crime/CategoryHandler.cs`, `src/Handler/Crime/ParagraphHandler.cs`, `src/RemoteEvent/Cpjail/CpjailEvent.cs`
- **Client:** `client/module/cpjail/index.js`
- **DB-Tabellen:** `account`, `character_lspd_information`, `house`, `prison_cell`, `prison_leave`
- **Server-Events (1):** `cpjail_checkpointReached`

### FRA-05 · Polizei-/Heli-Kamera, Leitstelle, Civil Duty

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Helikopterkamera mit Spotlight-Sync, Leitstellen-Blips, Zivildienst-Anzeige.

- **Server:** `src/RemoteEvent/Keypress/HelicamSpotlightSyncEvent.cs`, `src/RemoteEvent/Keypress/HelicamCharacterDataEvent.cs`, `src/RemoteEvent/Keypress/RequestHelicamEvent.cs`
- **Client:** `client/module/hud/civilduty/index.js`, `client/module/skycam/index.js`, `client/module/cam/index.js`, `client/helicam/index.js`
- **UI:** `components/hud/CivildutyName.vue`, `components/hud/CivildutyLeave.vue`
- **Server-Events (3):** `helicamRequestCharacterData`, `helicamSpotlightSync`, `requestHelicam`

### EVT-01 · Paintball

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Paintball-Lobbys, Arenen, Waffenwahl, Matches, HUD.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Lobby-Dimension → Routing Bucket je Lobby.

- **Server:** `src/Objects/Paintball.cs`, `src/Handler/Paintball/PaintballLobbyHandler.cs`, `src/Handler/Paintball/PaintballHandler.cs`, `src/RemoteEvent/Paintball/PaintballLobbyEvent.cs`
- **Client:** `client/module/hud/paintball/index.js`, `client/module/window/paintballLobby/index.js`
- **UI:** `components/hud/Paintball.vue`, `components/window/PaintballLobbyMenu.vue`
- **DB-Tabellen:** `paintball_respawn`
- **Server-Events (6):** `paintball_lobby_cancelJoin`, `paintball_lobby_create`, `paintball_lobby_getMenu`, `paintball_lobby_join`, `paintball_lobby_joinWithPassword`, `paintball_lobby_menuClosed`

### EVT-02 · Saison-/Event-Objekte & Training

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Sammelobjekte (z.B. Ostern), Zombie-/Toxic-Zone-Event, Trainingspunkte.

- **Server:** `src/Load/LoadTraining.cs`, `src/Load/LoadEventObjects.cs`, `src/Handler/Training/TrainingHandler.cs`, `src/Handler/Event/EventObjectCollectHandler.cs`
- **DB-Tabellen:** `event_objects`, `training_positions`

### ADM-01 · Admin- & Teamwerkzeuge

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Admin-Level 0–8, Team-Befehle im Chat, [Command]-Befehle (43), Noclip, Spectate, Support-Tickets, Admin-Laptop-Support.

- **Server:** `src/Command/Admin/CreateGarage.cs`, `src/Command/Admin/CreateHospital.cs`, `src/Command/Admin/SetFraction.cs`, `src/Command/Admin/CreateClothShop.cs`, `src/Command/Admin/CreateFarm.cs`, `src/Command/Admin/SetAnim.cs`, `src/Command/Admin/CreatePed.cs`, `src/Command/Admin/CreateCell.cs`, `src/Command/Admin/CreateHouse.cs`, `src/Command/Admin/CreateJob.cs`, `src/Command/Admin/CreateShop.cs`, `src/Command/Admin/CreateFuelstation.cs`, `src/Command/Admin/CreateNavi.cs`, `src/Command/Admin/CreateVehicleShop.cs`, `src/Command/Admin/Teleport.cs`, `src/RemoteEvent/Noclip/NoclipEvent.cs`
- **Client:** `client/module/noclip/index.js`
- **DB-Tabellen:** `cloth_change`, `farming_field`, `farming_processor`, `farming_sell`, `fraction`, `fraction_bank`, `fraction_enter`, `fraction_interaction`, `fuelstation`, `fuelstation_fuelpumps`, `garages`, `garages_spawnpoint`, `hospital_operating_room`, `job_position`, `jobs`, `map_objects`, `navigation`, `oilstation`, `ped`, `prison_cell`, `prison_leave`, `respawn_point`, `shop`, `speed_camera`, `storage`, `vehicleshop`, `vehicleshop_displayvehicle`
- **Server-Events (1):** `noclip_switch`

### ADM-02 · Anticheat & Logging

**Status:** Analysiert  
**Funktion (aus dem Code abgeleitet):** Client-Anticheat (Teleport/Flyhack, unerlaubte Waffen), Server-Validator, umfangreiche DB-Logs, Discord-Webhooks.

**FiveM-Ansatz (vorläufig, Entscheidung in Phase 2):** Server-seitige Prüfungen (Position, Waffen, Schaden) statt Client-Meldungen.

- **Server:** `src/Objects/Log.cs`, `src/Objects/Discord.cs`, `src/RemoteEvent/AntiCheat/AntiCheatValidator.cs`, `src/RemoteEvent/AntiCheat/AntiCheatEvent.cs`
- **Client:** `client/module/anticheat/index.js`
- **DB-Tabellen:** `account`, `log_acp`, `log_admin`, `log_anticheat`, `log_breakLock`, `log_damageEvent`, `log_death`, `log_fractionactivity`, `log_funk`, `log_itemdelete`, `log_itemgive`, `log_itemmove`, `log_itemsgiven`, `log_itemuse`, `log_keypresss`, `log_lifeinvader`, `log_login`, `log_lspd_akten`, `log_packgun`, `log_service`, `log_support`, `log_tow`, `log_vehicleEnterExit`
- **Server-Events (2):** `afk_kick`, `anticheat_send`

## 3. Benutzeroberflächen (vollständig)

Alle Komponenten müssen in FiveM optisch und funktional erhalten bleiben.

- **Basis (2):** App, DesignPreview – Status: Analysiert
- **Fenster (52):** AmmoMinigame, Amount, Animation, Atm, Barber, Boombox, Broker, BusinessControl, Carpainting, Carplates, CharSelect, CharacterClothMenu, Chat, ClothChange, ClothShop, ColoredHeadlights, CreateChar, CreateCompany, Deathscreen, Eject, Fractionbank, Fuelstation, Funk, Garage, HotelRooms, House, InformationText, Inventory, KeySystem, Laptop, Lifeinvader, Login, NativeUI, NeonWindow, Oilpump, OverviewGoods, PaintballLobbyMenu, Payment, PaymentSelection, Roulette, Shop, Shoprob, Slots, Smartphone, Storage, Tattoostudio, Taxi, Tuning, Vehicleshop, Wedding, Window, XMenu – Status: Analysiert
- **HUD (21):** Announce, Blackout, Chat, CivildutyLeave, CivildutyName, DutyID, Gangwar, GiveMoney, Hud, Laptop, Licenses, Notification, Paintball, PersonalID, Progressbar, Smartphone, Sound, Stats, SzenarioCap, VehicleGui, YesNo – Status: Analysiert
- **Laptop-Apps (26):** AKTE, ARMY, Browser, COMPANY, Calculator, DARKNET, DRIVING, EINSATZ, EMAIL, FIB, GIFTS, GOVERMENT, KENNZEICHEN, LIFEINVADER, LSC, LSMC, LSPD, Lifeinvader, NOTIFICATION, RUNDMELDUNG, SPECIAL, STREIFEN, SUPPORT, Settings, VEHICLES, VehicleLocation – Status: Analysiert
- **Smartphone-Apps (14):** banking, contact, history, lifeinvader, messages, navigation, phoneCall, profil, quizDuell, service, settings, snake, taxi, vehNavigation – Status: Analysiert

Hinweis: `window/HotelRooms.vue` und `window/Chat.vue` sind vorhanden, werden aber in `Window.vue` nicht registriert (aktiv ist der HUD-Chat `hud/Chat.vue`); sie werden trotzdem als Bestand geführt (siehe KNOWN_ISSUES). Die Laptop-Basis-Apps in `components/hud/LaptopApps` (Browser, Calculator, Lifeinvader, Settings, VehicleLocation) gehören zum HUD-Laptop.

## 4. Chat-Befehle (ChatEvent.cs)

Erkannte Rechteprüfung = erste Admin-Level-Bedingung in den folgenden Zeilen des Befehls (automatisch, ohne Gewähr – „keine erkannt“ heißt nicht automatisch „ohne Rechteprüfung“).

| Befehl | Fundstelle | Rechteprüfung (erkannt) | Fraktionsprüfung (erkannt) | Status |
|---|---|---|---|---|
| /a | ChatEvent.cs:1071 | getAdminLevel(player) >= 5 | – | Analysiert |
| /addfishingspot | ChatEvent.cs:3053 | getAdminLevel(player) >= 7 | – | Analysiert |
| /addjobspot | ChatEvent.cs:3064 | getAdminLevel(player) == 7 | – | Analysiert |
| /aduty | ChatEvent.cs:309 | getAdminLevel(player) < 6 | – | Analysiert |
| /afreeze | ChatEvent.cs:1102 | getAdminLevel(player) >= 4 | – | Analysiert |
| /ai | ChatEvent.cs:1159 | getAdminLevel(player) >= 1 | – | Analysiert |
| /ajail | ChatEvent.cs:688 | getAdminLevel(player) >= 4 | – | Analysiert |
| /announce | ChatEvent.cs:1197 | getAdminLevel(player) >= 4 | – | Analysiert |
| /armor | ChatEvent.cs:3294 | getAdminLevel(player) >= 4 | – | Analysiert |
| /att | ChatEvent.cs:4105 | keine erkannt | – | Analysiert |
| /aveh | ChatEvent.cs:1176 | getAdminLevel(player) >= 1 | – | Analysiert |
| /back | ChatEvent.cs:1254 | getAdminLevel(player) >= 1 | – | Analysiert |
| /ban | ChatEvent.cs:1306 | getAdminLevel(player) >= 4 | – | Analysiert |
| /cc | ChatEvent.cs:3075 | getAdminLevel(player) >= 7 | – | Analysiert |
| /changepw | ChatEvent.cs:3378 | keine erkannt | – | Analysiert |
| /checkweed | ChatEvent.cs:1389 | getAdminLevel(player) >= 4 | – | Analysiert |
| /chief | ChatEvent.cs:3600 | keine erkannt | fractionID == 2 | Analysiert |
| /close | ChatEvent.cs:56 | keine erkannt | – | Analysiert |
| /codename | ChatEvent.cs:3772 | keine erkannt | fractionID == 2 | Analysiert |
| /cp | ChatEvent.cs:3118 | getAdminLevel(player) >= 7 | – | Analysiert |
| /cpjail | ChatEvent.cs:871 | getAdminLevel(player) >= 4 | – | Analysiert |
| /defcon | ChatEvent.cs:1230 | getAdminLevel(player) >= 1 | fractionID == 2 | Analysiert |
| /dienst | ChatEvent.cs:315 | getAdminLevel(player) < 6 | – | Analysiert |
| /dienstnummer | ChatEvent.cs:3505 | keine erkannt | – | Analysiert |
| /dropmoney | ChatEvent.cs:3996 | keine erkannt | – | Analysiert |
| /dv | ChatEvent.cs:2151 | getAdminLevel(player) >= 3 | – | Analysiert |
| /dvm | ChatEvent.cs:2051 | getAdminLevel(player) >= 5 | – | Analysiert |
| /dvr | ChatEvent.cs:2237 | getAdminLevel(player) < 3 | – | Analysiert |
| /event | ChatEvent.cs:1403 | getAdminLevel(player) >= 6 | – | Analysiert |
| /findhint | ChatEvent.cs:3436 | keine erkannt | fractionID != 3 | Analysiert |
| /fixdb | ChatEvent.cs:2981 | getAdminLevel(player) >= 7 | – | Analysiert |
| /fixveh | ChatEvent.cs:1694 | getAdminLevel(player) >= 3 | – | Analysiert |
| /gethere | ChatEvent.cs:1734 | getAdminLevel(player) >= 1 | – | Analysiert |
| /getveh | ChatEvent.cs:1762 | getAdminLevel(player) >= 3 | – | Analysiert |
| /giveall | ChatEvent.cs:1912 | getAdminLevel(player) >= 6 | – | Analysiert |
| /giveitem | ChatEvent.cs:1840 | getAdminLevel(player) >= 5 | – | Analysiert |
| /givepayday | ChatEvent.cs:1949 | getAdminLevel(player) >= 6 | – | Analysiert |
| /goto | ChatEvent.cs:2731 | getAdminLevel(player) >= 1 | – | Analysiert |
| /gotohouse | ChatEvent.cs:2820 | getAdminLevel(player) >= 1 | – | Analysiert |
| /gotopos | ChatEvent.cs:2760 | getAdminLevel(player) >= 1 | – | Analysiert |
| /gotostorage | ChatEvent.cs:2848 | getAdminLevel(player) >= 1 | – | Analysiert |
| /gotoveh | ChatEvent.cs:1961 | getAdminLevel(player) >= 3 | – | Analysiert |
| /gwd | ChatEvent.cs:4094 | keine erkannt | fractionID == 7 | Analysiert |
| /heal | ChatEvent.cs:3240 | getAdminLevel(player) >= 4 | – | Analysiert |
| /healall | ChatEvent.cs:3274 | getAdminLevel(player) >= 6 | – | Analysiert |
| /infect | ChatEvent.cs:1990 | getAdminLevel(player) >= 5 | – | Analysiert |
| /jailtime | ChatEvent.cs:3978 | keine erkannt | – | Analysiert |
| /kick | ChatEvent.cs:1264 | getAdminLevel(player) >= 3 | – | Analysiert |
| /kill | ChatEvent.cs:3218 | getAdminLevel(player) >= 7 | – | Analysiert |
| /leitstelle | ChatEvent.cs:4204 | keine erkannt | – | Analysiert |
| /loc | ChatEvent.cs:3161 | getAdminLevel(player) >= 6 | – | Analysiert |
| /mod | ChatEvent.cs:3347 | getAdminLevel(player) >= 7 | – | Analysiert |
| /mveh | ChatEvent.cs:2020 | getAdminLevel(player) >= 5 | – | Analysiert |
| /note | ChatEvent.cs:4356 | keine erkannt | – | Analysiert |
| /nuke | ChatEvent.cs:3199 | getAdminLevel(player) == 7 | – | Analysiert |
| /ooc | ChatEvent.cs:4065 | keine erkannt | – | Analysiert |
| /quitarena | ChatEvent.cs:4328 | keine erkannt | – | Analysiert |
| /redeem | ChatEvent.cs:4084 | keine erkannt | fractionID == 7 | Analysiert |
| /refreshped | ChatEvent.cs:3989 | keine erkannt | – | Analysiert |
| /refreshveh | ChatEvent.cs:3335 | getAdminLevel(player) == 7 | – | Analysiert |
| /remfs | ChatEvent.cs:639 | myLevel < 7 | – | Analysiert |
| /remnews | ChatEvent.cs:2066 | getAdminLevel(player) >= 3 | – | Analysiert |
| /remobj | ChatEvent.cs:2090 | getAdminLevel(player) >= 6 | – | Analysiert |
| /remped | ChatEvent.cs:2120 | getAdminLevel(player) >= 5 | – | Analysiert |
| /remweed | ChatEvent.cs:2291 | getAdminLevel(player) >= 4 | – | Analysiert |
| /restart | ChatEvent.cs:2307 | getAdminLevel(player) >= 6 | – | Analysiert |
| /revive | ChatEvent.cs:2333 | getAdminLevel(player) >= 4 | – | Analysiert |
| /reviveall | ChatEvent.cs:2404 | getAdminLevel(player) >= 6 | – | Analysiert |
| /rob | ChatEvent.cs:4118 | keine erkannt | fractionID == 3 | Analysiert |
| /rocket | ChatEvent.cs:2459 | getAdminLevel(player) >= 6 | – | Analysiert |
| /rocketall | ChatEvent.cs:2467 | getAdminLevel(player) >= 6 | – | Analysiert |
| /sa | ChatEvent.cs:98 | myLevel >= 7 | – | Analysiert |
| /setdim | ChatEvent.cs:2781 | getAdminLevel(player) >= 1 | – | Analysiert |
| /setfs | ChatEvent.cs:584 | myLevel < 7 | – | Analysiert |
| /setfv | ChatEvent.cs:491 | getAdminLevel(player) >= 7 | – | Analysiert |
| /sethousegarage | ChatEvent.cs:2478 | getAdminLevel(player) >= 6 | – | Analysiert |
| /sethousegarageamount | ChatEvent.cs:2514 | getAdminLevel(player) >= 6 | – | Analysiert |
| /setped | ChatEvent.cs:2548 | getAdminLevel(player) >= 4 | – | Analysiert |
| /settv | ChatEvent.cs:434 | getAdminLevel(player) >= 7 | – | Analysiert |
| /sf | ChatEvent.cs:213 | myLevel < 7 | – | Analysiert |
| /sfv | ChatEvent.cs:3013 | getAdminLevel(player) >= 6 | – | Analysiert |
| /showmsg | ChatEvent.cs:3324 | getAdminLevel(player) == 7 | – | Analysiert |
| /specialdienst | ChatEvent.cs:356 | getAdminLevel(player) < 6 | – | Analysiert |
| /spy | ChatEvent.cs:2595 | getAdminLevel(player) == 4 | – | Analysiert |
| /stp | ChatEvent.cs:2662 | getAdminLevel(player) >= 6 | – | Analysiert |
| /support | ChatEvent.cs:4023 | keine erkannt | – | Analysiert |
| /t | ChatEvent.cs:2690 | getAdminLevel(player) >= 1 | – | Analysiert |
| /togglechat | ChatEvent.cs:2719 | getAdminLevel(player) >= 1 | – | Analysiert |
| /tune | ChatEvent.cs:1800 | getAdminLevel(player) >= 7 | – | Analysiert |
| /uajail | ChatEvent.cs:802 | getAdminLevel(player) >= 4 | – | Analysiert |
| /ucpjail | ChatEvent.cs:1001 | getAdminLevel(player) >= 4 | – | Analysiert |
| /unban | ChatEvent.cs:1355 | getAdminLevel(player) >= 4 | – | Analysiert |
| /uncuff | ChatEvent.cs:1128 | getAdminLevel(player) >= 3 | – | Analysiert |
| /unsuspend | ChatEvent.cs:397 | getAdminLevel(player) < 6 | – | Analysiert |
| /veh | ChatEvent.cs:2876 | getAdminLevel(player) >= 3 | – | Analysiert |
| /w | ChatEvent.cs:2935 | getAdminLevel(player) >= 3 | – | Analysiert |
| /weather | ChatEvent.cs:2962 | getAdminLevel(player) >= 4 | – | Analysiert |

## 5. Admin-Befehle über [Command]

| Befehl | Fundstelle | Parameter | Rechteprüfung (erkannt) | Status |
|---|---|---|---|---|
| createGarage | src/Command/Admin/CreateGarage.cs:13 | Player player, string garageName, int type = 0 | getAdminLevel(player) >= 7 | Analysiert |
| createGSP | src/Command/Admin/CreateGarage.cs:38 | Player player, int garageID | getAdminLevel(player) >= 7 | Analysiert |
| hi | src/Command/Admin/CreateHospital.cs:13 | Player player, String hospitalOperationroom | getAdminLevel(player) >= 7 | Analysiert |
| hs | src/Command/Admin/CreateHospital.cs:37 | Player player | getAdminLevel(player) >= 7 | Analysiert |
| sfs | src/Command/Admin/SetFraction.cs:15 | Player player, int fractionID | getAdminLevel(player) >= 7 | Analysiert |
| sfi | src/Command/Admin/SetFraction.cs:44 | Player player, String name, int fractionID | getAdminLevel(player) >= 8 | Analysiert |
| spawnhos | src/Command/Admin/SetFraction.cs:74 | Player player, bool insurance | getAdminLevel(player) >= 8 | Analysiert |
| sfm | src/Command/Admin/SetFraction.cs:99 | Player player, int fractionID | getAdminLevel(player) >= 8 | Analysiert |
| sfe | src/Command/Admin/SetFraction.cs:128 | Player player, String name, int fractionID, int interiorID | getAdminLevel(player) >= 8 | Analysiert |
| sf | src/Command/Admin/SetFraction.cs:157 | Player player, Player player2, int fractionID, int rank | getAdminLevel(player) >= 7 | Analysiert |
| createCC | src/Command/Admin/CreateClothShop.cs:13 | Player player, string name | getAdminLevel(player) >= 7 | Analysiert |
| createFarming | src/Command/Admin/CreateFarm.cs:14 | Player player, String name, int itemID, int min, int max | getAdminLevel(player) >= 7 | Analysiert |
| createSpeedCam | src/Command/Admin/CreateFarm.cs:45 | Player player, int speed | getAdminLevel(player) >= 7 | Analysiert |
| createCam | src/Command/Admin/CreateFarm.cs:80 | Player player | getAdminLevel(player) >= 7 | Analysiert |
| createFarmingProcess | src/Command/Admin/CreateFarm.cs:112 | Player player, String name, int itemID, int amount, int newItemID, int newAmount, int time | getAdminLevel(player) >= 7 | Analysiert |
| createFarmingSell | src/Command/Admin/CreateFarm.cs:142 | Player player, String name, int itemID, int amount, double price | getAdminLevel(player) >= 7 | Analysiert |
| setAnim | src/Command/Admin/SetAnim.cs:12 | Player player, String Anim, String version, int flag | getAdminLevel(player) >= 8 | Analysiert |
| fx | src/Command/Admin/SetAnim.cs:23 | Player player, String Anim | getAdminLevel(player) >= 8 | Analysiert |
| createPed | src/Command/Admin/CreatePed.cs:13 | Player player, string pedName | getAdminLevel(player) >= 7 | Analysiert |
| spawnped | src/Command/Admin/CreatePed.cs:39 | Player player, string pedName | getAdminLevel(player) >= 7 | Analysiert |
| animped | src/Command/Admin/CreatePed.cs:51 | Player player, string dict, string anim | getAdminLevel(player) >= 7 | Analysiert |
| ci | src/Command/Admin/CreateCell.cs:13 | Player player | getAdminLevel(player) >= 7 | Analysiert |
| co | src/Command/Admin/CreateCell.cs:37 | Player player, int cellID | getAdminLevel(player) >= 7 | Analysiert |
| cl | src/Command/Admin/CreateCell.cs:61 | Player player | getAdminLevel(player) >= 7 | Analysiert |
| tphouse | src/Command/Admin/CreateHouse.cs:14 | Player player, int id | getAdminLevel(player) >= 7 | Analysiert |
| createStorage | src/Command/Admin/CreateHouse.cs:35 | Player player | getAdminLevel(player) >= 7 | Analysiert |
| createJob | src/Command/Admin/CreateJob.cs:13 | Player player, string name | getAdminLevel(player) >= 7 | Analysiert |
| addJobPoint | src/Command/Admin/CreateJob.cs:38 | Player player, int jobID | getAdminLevel(player) >= 7 | Analysiert |
| createShop | src/Command/Admin/CreateShop.cs:14 | Player player, string shopName | getAdminLevel(player) >= 7 | Analysiert |
| createFuel | src/Command/Admin/CreateFuelstation.cs:13 | Player player, string fuelname | getAdminLevel(player) >= 7 | Analysiert |
| createPump | src/Command/Admin/CreateFuelstation.cs:38 | Player player, int fuelstationID | getAdminLevel(player) >= 7 | Analysiert |
| createOil | src/Command/Admin/CreateFuelstation.cs:63 | Player player | getAdminLevel(player) >= 7 | Analysiert |
| createNavi | src/Command/Admin/CreateNavi.cs:13 | Player player, String name, int type | getAdminLevel(player) >= 7 | Analysiert |
| createDV | src/Command/Admin/CreateVehicleShop.cs:15 | Player player | getAdminLevel(player) >= 7 | Analysiert |
| refreshVehicles | src/Command/Admin/CreateVehicleShop.cs:46 | Player player | getAdminLevel(player) >= 7 | Analysiert |
| cvs | src/Command/Admin/CreateVehicleShop.cs:61 | Player player, String vehicleShop | getAdminLevel(player) >= 7 | Analysiert |
| cvsc | src/Command/Admin/CreateVehicleShop.cs:86 | Player player, int vehShopID | getAdminLevel(player) >= 7 | Analysiert |
| cvsv | src/Command/Admin/CreateVehicleShop.cs:111 | Player player, int vehShopID | getAdminLevel(player) >= 7 | Analysiert |
| cvsvs | src/Command/Admin/CreateVehicleShop.cs:136 | Player player, int vehShopID | getAdminLevel(player) >= 7 | Analysiert |
| getteam | src/Command/Admin/Teleport.cs:15 | Player player | getAdminLevel(player) == 7 | Analysiert |
| loc | src/Command/Admin/Teleport.cs:37 | Player player | getAdminLevel(player) >= 7 | Analysiert |
| island | src/Command/Admin/Teleport.cs:46 | Player player | getAdminLevel(player) >= 7 | Analysiert |
| tattoo | src/Command/Admin/Teleport.cs:58 | Player player, String tattooCollection, String tattooOverlay | getAdminLevel(player) >= 7 | Analysiert |

## 6. Tastenbelegungen (Client)

In FiveM über `RegisterKeyMapping` + `RegisterCommand` umsetzen, damit Spieler die Tasten selbst belegen können.

| Taste | Code | Fundstelle | Auslösung | Ausgelöste Events | Status |
|---|---|---|---|---|---|
| S | 0x53 | module/hud/vehicleGui/index.js:95 | gedrückt | (nur Client-Logik) | Analysiert |
| S | 0x53 | module/hud/vehicleGui/index.js:109 | losgelassen | (nur Client-Logik) | Analysiert |
| Leertaste | 0x20 | module/hud/vehicleGui/index.js:123 | gedrückt | (nur Client-Logik) | Analysiert |
| Leertaste | 0x20 | module/hud/vehicleGui/index.js:137 | losgelassen | (nur Client-Logik) | Analysiert |
| U | 0x55 | module/hud/vehicleGui/index.js:152 | gedrückt | (nur Client-Logik) | Analysiert |
| Bild↑ | 0x21 | module/hud/vehicleGui/index.js:186 | gedrückt | (nur Client-Logik) | Analysiert |
| Bild↓ | 0x22 | module/hud/vehicleGui/index.js:198 | gedrückt | (nur Client-Logik) | Analysiert |
| Pfeil links | 0x25 | module/window/funk/index.js:31 | losgelassen | funk_changePushToTalk, funk_playAnim, funk_setFunkOffline | Analysiert |
| Pfeil rechts | 0x27 | module/window/funk/index.js:54 | losgelassen | funk_changePushToTalk, funk_playAnim, funk_setFunkKanal | Analysiert |
| J | 0x4A | module/window/laptop/apps/einsatz.js:111 | losgelassen | laptop_einsatz_quickRegister | Analysiert |
| bindVirtualKeys | bindVirtualKeys | module/noclip/index.js:34 | ? | noclip_switch | Analysiert |
| R | 0x52 | module/anticheat/index.js:8 | gedrückt | (nur Client-Logik) | Analysiert |
| B | 0x42 | module/keybind/index.js:12 | gedrückt | (nur Client-Logik) | Analysiert |
| B | 0x42 | module/keybind/index.js:28 | losgelassen | pointingStop | Analysiert |
| G | 0x47 | module/keybind/index.js:39 | gedrückt | requestHelicam | Analysiert |
| S | 0x53 | module/keybind/index.js:46 | gedrückt | helicamStartScan | Analysiert |
| E | 0x45 | module/keybind/index.js:53 | losgelassen | fishing_on_boat_event, helicamToggleSpotlight, press_e, press_eWeste | Analysiert |
| H | 0x48 | module/keybind/index.js:105 | gedrückt | press_h | Analysiert |
| I | 0x49 | module/keybind/index.js:121 | gedrückt | press_i | Analysiert |
| J | 0x4A | module/keybind/index.js:142 | gedrückt | press_j, toggleSiren | Analysiert |
| K | 0x4B | module/keybind/index.js:161 | losgelassen | press_k | Analysiert |
| L | 0x4C | module/keybind/index.js:176 | losgelassen | press_l | Analysiert |
| M | 0x4D | module/keybind/index.js:191 | losgelassen | press_m | Analysiert |
| Pfeil runter | 0x28 | module/keybind/index.js:207 | gedrückt | funk_activateFunk, server:yaca:radioTalking | Analysiert |
| Pfeil runter | 0x28 | module/keybind/index.js:228 | losgelassen | funk_deactivateFunk, server:yaca:radioTalking | Analysiert |
| O | 0x4F | module/keybind/index.js:244 | losgelassen | press_o | Analysiert |
| P | 0x50 | module/keybind/index.js:261 | losgelassen | refreshPlayerPosition | Analysiert |
| T | 0x54 | module/keybind/index.js:276 | gedrückt | chat_value | Analysiert |
| X | 0x58 | module/keybind/index.js:288 | gedrückt | (nur Client-Logik) | Analysiert |
| X | 0x58 | module/keybind/index.js:341 | losgelassen | (nur Client-Logik) | Analysiert |
| N | 0x4E | module/keybind/index.js:365 | gedrückt | (nur Client-Logik) | Analysiert |
| N | 0x4E | module/keybind/index.js:391 | losgelassen | (nur Client-Logik) | Analysiert |
| Y | 0x59 | module/keybind/index.js:413 | losgelassen | press_y | Analysiert |
| F2 | 0x71 | module/keybind/index.js:423 | gedrückt | press_f2, press_f2_stop | Analysiert |
| F3 | 0x72 | module/keybind/index.js:446 | gedrückt | press_f3, press_f3_stop | Analysiert |
| F4 | 0x73 | module/keybind/index.js:468 | gedrückt | press_f4, press_f4_stop | Analysiert |
| F5 | 0x74 | module/keybind/index.js:491 | gedrückt | press_f5 | Analysiert |
| F6 | 0x75 | module/keybind/index.js:507 | gedrückt | clothShop_showBody, clothShop_unshowBody | Analysiert |
| F7 | 0x76 | module/keybind/index.js:530 | gedrückt | press_f7 | Analysiert |
| F9 | 0x78 | module/keybind/index.js:547 | gedrückt | (nur Client-Logik) | Analysiert |
| F10 | 0x79 | module/keybind/index.js:560 | gedrückt | press_f10 | Analysiert |
| F12 | 0x7B | module/keybind/index.js:575 | gedrückt | press_f12 | Analysiert |
| Numpad 0 | 0x60 | module/keybind/index.js:589 | gedrückt | press_n0 | Analysiert |
| Numpad 1 | 0x61 | module/keybind/index.js:606 | gedrückt | press_n1 | Analysiert |
| Numpad 2 | 0x62 | module/keybind/index.js:623 | gedrückt | press_n2 | Analysiert |
| Numpad 3 | 0x63 | module/keybind/index.js:640 | gedrückt | press_n3 | Analysiert |
| Numpad 4 | 0x64 | module/keybind/index.js:657 | gedrückt | press_n4 | Analysiert |
| Numpad 5 | 0x65 | module/keybind/index.js:674 | gedrückt | press_n5 | Analysiert |
| Numpad 6 | 0x66 | module/keybind/index.js:691 | gedrückt | press_n6 | Analysiert |
| Numpad 7 | 0x67 | module/keybind/index.js:708 | gedrückt | press_n7 | Analysiert |
| Numpad 8 | 0x68 | module/keybind/index.js:725 | gedrückt | press_n8 | Analysiert |
| Numpad 9 | 0x69 | module/keybind/index.js:742 | gedrückt | press_n9 | Analysiert |
| . (Punkt) | 0xBE | module/keybind/index.js:759 | gedrückt | press_dot | Analysiert |
| , (Komma) | 0xBC | module/keybind/index.js:774 | gedrückt | press_comma | Analysiert |
| - (Minus) | 0xBD | module/keybind/index.js:787 | gedrückt | press_n0 | Analysiert |
| W | 0x57 | module/keybind/index.js:803 | gedrückt | (nur Client-Logik) | Analysiert |
| A | 0x41 | module/keybind/index.js:808 | gedrückt | (nur Client-Logik) | Analysiert |
| S | 0x53 | module/keybind/index.js:813 | gedrückt | (nur Client-Logik) | Analysiert |
| D | 0x44 | module/keybind/index.js:818 | gedrückt | (nur Client-Logik) | Analysiert |
| Linke Maustaste | 0x01 | module/keybind/index.js:823 | gedrückt | (nur Client-Logik) | Analysiert |
| Leertaste | 0x20 | module/keybind/index.js:828 | gedrückt | helicamReleaseFocus | Analysiert |
| Shift | 0x10 | module/keybind/index.js:834 | gedrückt | (nur Client-Logik) | Analysiert |
| J | 0x4A | module/vehicle/toggleSiren.js:2 | gedrückt | toggleSiren | Analysiert |

## 7. Wiederkehrende Server-Timer (SaveThreads.cs)

| Methode | Intervall (ms-Ausdruck) | Status |
|---|---|---|
| saveVehicles | 5*1000 | Analysiert |
| checkTestVeh | ereignisgesteuert / variabel | Analysiert |
| refreshPlayers | 1*1000 | Analysiert |
| refreshPaintball | 55*1000 | Analysiert |
| refreshAnticheat | 30*60*1000 | Analysiert |
| showPlayers | 2*60*1000 | Analysiert |
| StartPlayerCountUpdater | 60*1000 | Analysiert |
| refreshEventPlayers | 4*60*1000 | Analysiert |
| toxicZoneTimer | 2*1000 | Analysiert |
| savePlayers | 10*1000 | Analysiert |
| checkTuning | 5*60*1000 | Analysiert |
| pumpOil | 45*60*1000 | Analysiert |
| fillOil | 12*1000 | Analysiert |
| fillOilInFuelstation | 6*1000 | Analysiert |
| changePlayerStates | 60*1000 | Analysiert |
| checkUnreadEmails | 5*60*1000 | Analysiert |
| changePlayerTraining | 60*60000 | Analysiert |
| checkDailyBonus | 60*1000 | Analysiert |
| checkDrunkPlayers | 4*60*1000 | Analysiert |
| checkPaintballLobby | ereignisgesteuert / variabel | Analysiert |
| checkPaintballLobbyStartCooldown | ereignisgesteuert / variabel | Analysiert |
| checkCamperInventory | 2*60*1150 | Analysiert |
| checkPaintballGame | 1*1000 | Analysiert |
| checkWather | 60*1000 | Analysiert |
| checkRestart | 55*1000 | Analysiert |
| saveBullets | 61*60*1000 | Analysiert |
| rouletteCountdown | 35*1000 | Analysiert |
| rouletteAfterSpin | 15*1000 | Analysiert |
| rouletteCooldown | 60*1000 | Analysiert |
| startFisingTimer | 1*1000 | Analysiert |
| startDefconTimer | 60*1000 | Analysiert |
| setWeedTimer | 10*60*1000 | Analysiert |
| startFarmingProcess | ereignisgesteuert / variabel | Analysiert |
| startLaboratoryProcess | ereignisgesteuert / variabel | Analysiert |
| startFarming | 1000 | Analysiert |
| startFractionFight | 180*60*1000 | Analysiert |
| startDealerFight | 3*60*60*1000 | Analysiert |
| updateLeitstelleBlipsTimer | ereignisgesteuert / variabel | Analysiert |
| updateLeitstelleBlips | ereignisgesteuert / variabel | Analysiert |

## 8. Server-Lebenszyklus-Events

| RAGE-Event | Methode | Fundstelle |
|---|---|---|
| ResourceStart | Main.OnResourceStart | Main.cs:16 |
| PlayerDeath | OnPlayerDeath | src/ServerEvent/PlayerDeath.cs:21 |
| PlayerWeaponSwitch | OnPlayerWeaponSwitch | src/ServerEvent/PlayerSwitchWeapon.cs:13 |
| PlayerDisconnected | OnPlayerDisconnected | src/ServerEvent/PlayerDisconnect.cs:15 |
| PlayerExitVehicle | OnPlayerExitVehicle | src/ServerEvent/PlayerExitVehicle.cs:14 |
| PlayerConnected | OnPlayerConnected | src/ServerEvent/PlayerConnected.cs:18 |
| PlayerEnterVehicle | OnPlayerEnterVehicle | src/ServerEvent/PlayerEnterVehicle.cs:15 |
| ResourceStart | OnResourceStart | src/Bridge/YacaVoiceServer.cs:136 |
| PlayerDisconnected | OnPlayerDisconnected | src/Bridge/YacaVoiceServer.cs:188 |
| PlayerEnterVehicle | OnPlayerEnterVehicle | src/RemoteEvent/Vehicles/SpeedCapScript.cs:9 |
| PlayerExitVehicle | OnPlayerExitVehicle | src/RemoteEvent/Vehicles/SpeedCapScript.cs:32 |

## 9. Geprüfte Vollständigkeit

- Alle 357 C#-Dateien, 141 Client-JS-Dateien und 115 Vue-Dateien sind mindestens einem System zugeordnet.
- Alle 716 eindeutigen Server-Eventnamen sind einem System zugeordnet.
- Nicht als eigenes System geführt, aber erfasst: Build-Konfigurationen (`gulpfile.js`, `vue.config.js`, `webpack.config.js`) – siehe `DEPENDENCY_ANALYSIS.md`.
