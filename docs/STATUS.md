# STATUS – Migrationsfortschritt je System

> Wird nach jedem migrierten System aktualisiert. Statuswerte: Analysiert · Migration geplant · In Bearbeitung · Implementiert · Getestet · Abgeschlossen.
> „Getestet“ wird erst gesetzt, wenn die Tests auf einem laufenden FiveM-Server bzw. gegen MySQL tatsächlich ausgeführt wurden.

Stand: 11.12.2026 (Phase 3, Welle 1 – Teil 2: AUTH-03)

| ID | System | Welle | Status | Anmerkung |
|---|---|---|---|---|
| UI-01 | NUI-/CEF-Brücke & Fenstermanager | Welle 1 | Implementiert | Vue-App als NUI eingebunden (`ui/`), relative Asset-Pfade, `icons/` (577) und `sounds/` (12) in `ui/public/`. Fenstermanager `client/core/nui.ts` (window.js). NativeUI-Brücke `client/modules/nativeui.ts` (nativeUI_sendData, nativeUI_command inkl. Präfix-Befehle, nativeUI_command_extra, Klick-Log); Menüdaten gehen als Argument statt per String-Verkettung (Hochkomma brach im Bestand das Skript). Die Server-Menüs selbst kommen mit ihren Systemen (Fraktionsshop, Händler, Dealer). Test `nativeui.test.ts`; Darstellung im Spiel nicht ausgeführt. |
| WRL-07 | Rathaus (Cityhall) | Welle 4 | Migration geplant |  |
| CORE-01 | Serverstart & Initialisierung | Welle 1 | In Bearbeitung | Einstieg `src/server/main.ts` (Konfiguration, DB, Migrationen, Spielerregister, Verbindungen erst nach Start). Erweiterungspunkte `core/hooks.ts`, globaler Zustand `core/world.ts`. Lader folgen je System. |
| CORE-02 | Datenbankschicht | Welle 1 | Implementiert | DB-Schicht `src/server/core/db.ts` ersetzt MySQLHandler; Integrationstest gegen MySQL steht aus. LSPD-Sync folgt mit LspdDienstblattSync. |
| CORE-03 | Timer / Hintergrundprozesse | Welle 1 | In Bearbeitung | Timer-Infrastruktur `src/server/core/timers.ts` fertig; die 39 SaveThreads-Methoden folgen mit ihren Systemen. |
| CORE-04 | Datenbank-Backup | Welle 8 | Migration geplant |  |
| AUTH-01 | Verbindung, Bann- & Social-Club-Prüfung | Welle 1 | Implementiert | `src/server/auth/connect.ts`: Deferrals, Neustart-Sperre, Lizenz statt Social Club, Bann/Zeitbann. Bann-Logik getestet; Live-Test auf FXServer nicht ausgeführt. |
| AUTH-02 | Login & Charakterauswahl | Welle 1 | Implementiert | `src/server/auth/login.ts`, Client `modules/login.ts`, `charselect.ts`, `cam.ts`, `bootstrap.ts`; Login.vue mit Benutzernamenfeld. Ablauf mit nachgebildeter Laufzeit getestet; gegen MySQL und FXServer nicht ausgeführt. |
| AUTH-03 | Charaktererstellung & Aussehen | Welle 1 | Implementiert | Server `character/creator.ts` (alle 13 Creator-Events, Intro, Schönheitsklinik `openSurgery`), `character/skin.ts` (Laden/Speichern in Transaktion, `applySkin`), `shared/appearance.ts`; Client `modules/creator.ts`, `modules/skin.ts` (Anwenden inkl. Modellwechsel, Gesichtszug-/Tattoo-Sync per State Bag statt `beautify_player`). Neu: Aussehen nur in einer vom Server geöffneten Bearbeitung änderbar (SEC-16). Offen: Klinik-Einstieg `yesNo_enterClinical` ruft `openSurgery` mit PLY-08/Krankenhaus auf; Friseur (WRL-05) muss `beginAppearanceEdit(p, 'barber')` aufrufen; Fraktionsanteil bucht bis FRA-01 direkt in `fraction.money`. Ablauf mit nachgebildeter Laufzeit getestet; im Spiel nicht ausgeführt. |
| PLY-01 | Charakter-Kern (CharacterHandler) | Welle 1 | In Bearbeitung | Felder, Laden, saveStats (ohne Waffen), Geldbuchungen, 10-s-Speichern, Disconnect fertig (`src/server/character/`). Inventar, Waffen, Kontakte, Kleidung, Crimes, Animationen usw. folgen mit ihren Systemen. |
| PLY-02 | Tod, Respawn & Krankenhaus | Welle 2 | In Bearbeitung | Teil 1 fertig (`src/server/death/`, Client `modules/death.ts`): Client meldet den Tod, Server prüft die Gesundheit selbst und nimmt Täter/Waffe aus dem eigenen Trefferprotokoll (SEC-34); Sonderfälle Halloween (Zombie), Fraktionskampf (Respawn am Fraktionspunkt), SMG-Knockdown (30 s, BUG-42), Einhängepunkt für Paintball/Probefahrt (`interceptDeath`); Standard-Tod mit Deathscreen, Godmode, Todeszeiten aus `deathreason` (sonst 6 min), Notruf an Medics (`death/medic-calls.ts`), Funk aus, Luft/Wasser-Korrektur der Todesposition (SEC-35), Munitionsspur bei jedem Kill in der normalen Welt (OPEN-D1: sichern mit Tüte für alle, ohne Tüte per E vernichten, auswerten nur Staat), log_death; sekündlicher Ablauf verletzt → Koma → Krankenhaus (Versicherung 50 % Bargeld und Essen/Trinken 50 %, sonst Bargeld weg und Essen/Trinken 10 %; Leben voll, Weste 0 (BUG-39); Items und Waffen weg, Handy bleibt mit Versicherung; drei Krankenhäuser nach Lage; Gefängnis/Adminknast); Medics: stabilisieren (CPR 15 s) und behandeln am OP-Platz mit Defibrilator (+300 $ SAMD); Krankenhäuser `death/hospital.ts`. Neue Hooks: characterDied, characterRespawned, leaveInteriors. Offen: RTW-Einladen (`menu_ped_putInRTW`, mit VEH), Interaktionsmenü-Aufrufe (X-Menü), Tragen/Farming/Telefonate/Straftaten/Häuser hängen sich mit ihren Systemen über die Hooks ein, Admin-Revive-Befehle und Revive-Item, Zombie-Client (`player_setZombie`, mit EVT). Im Spiel nicht ausgeführt. |
| PLY-03 | Schaden, Waffen & Nahkampf | Welle 2 | In Bearbeitung | Teil 1 Waffen fertig (`src/server/weapons/`, Client `modules/weapons.ts`): drei Waffensätze (Zivil/Dienst/Spezialdienst) laden und speichern (nur nach Änderungen, in einer Transaktion), Ausrüsten beim Spawn und nach Modellwechsel, Waffenwechsel mit Anti-Cheat (verbotene Waffen, Feuerwerk, nicht besessene Waffen, Munitionsmanipulation; zusätzlich Server-Kontrolle alle 2 s über OneSync), Munitionsstand (sinkt nur durch Client-Meldungen), log_bullets stündlich, Fallschirm, inventory_dropgun/packgun/removeGuns, Waffen- und Munitions-Items (Typ 3/4), Anti-Cheat-Bausteine `admin/anticheat.ts`, Fraktionslager `fraction/storage.ts`. Teil 2 fertig: Schaden Spieler→Spieler über weaponDamageEvent (`weapons/damage.ts`: 35 %, Rüstung zuerst, Stun Gun nativ, Feuerwerk blockiert, Treffer mit nicht besessener Waffe verworfen, letzter Treffer je Opfer für das Todessystem; Server-Auswertung des Bestands war toter Code, BUG-38), Beweismittel-Kette (`weapons/evidence.ts`: Patrone am Boden, Plastiktüte 374, Beweis 375, Auswertungsstellen LSPD/FIB mit Minigame, Fingerabdruck-Kit 373 aus Inventar und inventory_useItemOnTarget), Polizeidaten `police/information.ts` (Fingerabdruck 7 Tage). Offen: Patrone beim Tod ablegen (ruft PLY-02 über `dropAmmunition`), Dienstwechsel-Menü (FRA nutzt `weapons.switchSet()`), Gangwar-Prüfung beim Einpacken (`gangwar.isParticipant`), Zombie-Modus. Im Spiel nicht ausgeführt. |
| PLY-04 | Animationen, Laufstile, Zeigen, Tragen | Welle 2 | Teilweise migriert | Mit PLY-06 vorgezogen: Animationskern (`character/animation.ts`: playAnimation, Loop, stop, stopInstant, mustStop; Client `modules/animation.ts`) und Zeigen (B, `fpsync.update`, `pointingStop`). Offen: Animationsmenü/-liste, Schnelltasten-Belegung (animationKeys), Laufstile, Tragen. |
| PLY-05 | Interaktionsmenü (X-Menü) & Spielermenüs | Welle 2 | In Bearbeitung | Teil 1 fertig: Client `modules/interaction.ts` (X halten → Blick-Raycast 12 m auf eine Person → Menü aus `player.js`, Auswahl per Maus, Senden beim Loslassen; Tragen mit Anhängen und Animationen). Server `src/server/interaction/`: Festnehmen/Entfesseln (nur von hinten, BUG-43; Staat ohne Item, sonst Kabelbinder; am Boden andere Animation; beendet SMG-Knockdown), Personalausweis/Dienstausweis/Lizenzen inkl. Zivildienst-Tarndaten und Rang-/Freigabetabellen (`documents.ts`), Geld geben (SEC-36), Durchsuchen (Waffen-Meldungen + fremdes Inventar), Gegenstand geben, Sack über den Kopf (Item 203), Tattooentfernung an der Klinik (25.000 $, 2.500 $ an SAMD, SEC-37), Tragen (`carry.ts`: Start/Stop, E setzt zuerst ab, Absetzen bei Tod/Koma und beim Verlassen), Ragdoll-Status. Stabilisieren/Versorgen aus PLY-02. Offen mit ihren Systemen: Schlüssel geben (VEH-05), Einladen RTW/Polizeiauto (VEH), Einsperren (FRA-04), Fahrzeug-Menü im/am Fahrzeug (VEH), N-Animationsmenü (Animations-Slots, PLY-07). Im Spiel nicht ausgeführt. |
| PLY-06 | Tastenbelegung (Keypress-Events) | Welle 1 | Teilweise migriert | Client: alle Tasten aus keybind/index.js über RegisterKeyMapping (änderbar unter Einstellungen → Tastenbelegung → FiveM), außer X/N (X-Menü, PLY-05) und den Helicam-Zusätzen. Server: F12, F7, F5, Y, J, H, M, P, E-Abbruch, Zeigen. Offen mit ihren Systemen (Tabelle „PLY-06 Tasten“). Im Spiel noch nicht getestet. |
| PLY-07 | Chat & Befehle | Welle 1 | Teilweise migriert | Chat-Kern (`chat_send`, Support-Chat, `player_chatOpen`, `client_log`, `client_zoneBlipRemove(Result)`), T-Taste + Verlauf (Client `modules/chat.ts`), 46 von 96 Befehlen (dazu `/close` im Support-Chat). Die übrigen 50 hängen an noch nicht migrierten Systemen und werden mit diesen portiert (Tabelle „PLY-07 Befehle“). Im Spiel noch nicht getestet. |
| PLY-08 | Benachrichtigungen, HUD & Ansagen | Welle 1 | In Bearbeitung | Server `core/notify.ts` (Notification/Announce); Client `modules/hud.ts` (alle hud/*-Module außer vehicleGui) und `core/player-state.ts` (player.js ohne Menüdaten). Anzeige im Spiel nicht ausgeführt. Serverseitige Gegenstücke (afk_kick, player_chatOpen, giveMoney, Lizenzen, yesno) folgen mit ihren Systemen. |
| PLY-09 | Sprachchat & Funk | Welle 5 | Migration geplant |  |
| PLY-10 | Smartphone | Welle 5 | Migration geplant |  |
| PLY-11 | Laptop (Fraktions- & Verwaltungs-Apps) | Welle 5 | Migration geplant |  |
| ECO-01 | Bank, ATM & Geldübergabe | Welle 2 | Migriert (ohne Spieltest) | `src/server/economy/atm.ts`: 163 Automaten aus `atm` laden, E öffnet am Automaten (0,5 m) das Fenster mit Kontoauszug (Zeit im Bestandsformat), abheben/einzahlen/überweisen mit Ping-Grenze und `chat_enable`; SEC-01, SEC-38, BUG-44. `atm.money` bleibt unberührt (im Bestand ohne Aufrufer). Geldübergabe von Person zu Person in PLY-05. Fraktions-/Firmenbank (FRA-01/ECO-05) und Smartphone-Bank (PLY-10) folgen mit ihren Systemen. Im Spiel nicht ausgeführt. |
| ECO-02 | Zahlungsauswahl & Payment | Welle 2 | Migriert (ohne Spieltest) | `src/server/economy/payment.ts`: `requestPayment(c, Titel, Beschreibung, Preis, onPaid)` öffnet die Auswahl (Bar/Karte mit Verfügbarkeit), `paymentSelection_trigger` bucht ab und führt die Fortsetzung serverseitig aus (SEC-39), Erstattung bei Fehler. Client-Weiterleitung `modules/economy.ts`. Die Aufrufer (Shop, Kleidung, Friseur, Autohaus, Tuning, Kennzeichen, Strafzettel) nutzen es mit ihren Systemen. Im Spiel nicht ausgeführt. |
| ECO-03 | Inventar & Items | Welle 2 (vorgezogen) | In Bearbeitung | Teil 1 fertig: Item-Katalog `inventory/catalog.ts` (LoadItems, 318 Items, beim Start geladen), Behälter `inventory/bag.ts` (`ItemBag` für alle Lagerarten statt 14 kopierter Dictionaries; `PersistentBag` speichert je Item, nacheinander und zusammengefasst – Bestand schrieb bei jeder Änderung alle Items ohne Reihenfolge, DB-06), Charakter-Inventar `inventory/character-inventory.ts` (alle Item-Methoden aus CharacterHandler: Gewichte, Taschen 23–26, Rucksäcke 238/202, Ablegesperren, takeFromAnyInventory mit Erweiterungsquellen für das Labor), Laden beim Charakterstart. Teil 2 fertig (`inventory/index.ts`, `view.ts`, `containers.ts`, `slots.ts`, `ammo-evidence.ts`, `item-effects.ts`; Client `modules/inventory.ts`): I-Taste/Öffnen mit unverändertem JSON für Inventory.vue, Aktualisieren (requestData, _other, _give), Ablegen, Geben (mit Entfernungsprüfung, SEC-28), Verschieben über Inventar-Plätze statt Kombinationszweigen (ADR-017), Beweismittel zu Item 375, Funk-Abschaltung, Item-/Verschiebe-/Übergabe-Logs. Teil 3 begonnen (`inventory/use/`): Register je Item-Typ/Item mit Abfang-Haken für andere Systeme, gemeinsamer Ablauf mit Fortschrittsbalken (`common.ts`), Essen (Typ 1), Trinken (Typ 2) und Verbrauchsmaterial (Typ 5: Verbandskasten 1/365, Westen 10/201, Joints 57/315, Zigaretten 275) portiert. Offen: Reparaturkasten 2/366 und Kanister 62 (mit VEH), Weed-Samen 6 (mit Drogen), Typen 0 Ressourcen, 6 Werkzeug (Typ 3 Waffen und 4 Munition: mit PLY-03 portiert), useItemOnTarget, showPerso/showLicense, open_keymenu (VEH/HOUSE), open_clothMenu (Kleidung), dropItem_other (Durchsuchen), Handy-Anruf beenden bei Item 4 (Smartphone meldet sich über `onItemLeavesPocket` an) und die Lager-Plätze 2–17 mit ihren Systemen. Im Spiel nicht ausgeführt. |
| ECO-04 | Shops, Händler & Ankauf | Welle 2 | Teilweise migriert | Teil 1 fertig: `src/server/economy/shop.ts` – Läden laden (aktive, Waffenläden mit shop_id = -1), Blips in Fraktionsfarbe, Verkäufer-Peds, E öffnet den Laden (2 m), Kauf über die Zahlungsauswahl mit serverseitiger Übergabe (SEC-39/40), Taschen-Regeln (BUG-47), Gewichtsgrenze, Öffnungszeiten Laden 37 (BUG-46), 15 % an die Schutzgeld-Fraktion, 85 % + Lagerabbau bei Business-Läden (`business/bank.ts` als Übergang bis ECO-05). Offen mit ihren Systemen: Lagerverwaltung/Preise/Warenkisten (store_*, ECO-05), Business-Name im Ladenfenster (ECO-05), Dealer-Ankauf `dealer_sell_item` (FRA-02), Schutzgeld-Kampf und Raub (FRA-02/FRA-03). Im Spiel nicht ausgeführt. |
| ECO-05 | Business-System | Welle 7 | Migration geplant |  |
| ECO-06 | Jobs, Farming & Fischen | Welle 7 | Migration geplant |  |
| ECO-07 | Ölpumpen & Tankstellen | Welle 3 | Migration geplant |  |
| ECO-08 | Casino | Welle 7 | Migration geplant |  |
| ECO-09 | Redeem-Codes & Geschenke | Welle 7 | Migration geplant |  |
| VEH-01 | Fahrzeugkern | Welle 3 | Teilweise migriert | Teil 1 fertig: `src/server/vehicles/` – Fahrzeug-Objekt mit State Bags (Schäden, Motor, Tuning, kugelsichere Reifen), Laden/Ausparken beim Start (86 h/20 h-Regel), Spawn-Typ je Modell (`model-type.ts`, Chimera/Stryder im Spiel prüfen), L (Dispatcher `keypress/press-l.ts`) und O mit allen Zugriffswegen (`access.ts`, OPEN-V1/V2), Ein-/Aussteigen per Server-Abfrage (HUD, Log, Tempolimit `vehicles.speedcap`, Halloween), serverseitige Kilometer/Tank/Motorschaden (SEC-41), Speichern (BUG-48), Kofferraum/Handschuhfach als Lager (Camper-Lager geladen, Zugang mit dem Labor-Camper FRA-02), X-Menü am/im Fahrzeug (SEC-42, BUG-50), Rauswerfen. Client `client/modules/vehicles.ts`: Tacho, Tempomat (U, S/Leertaste, Bild↑/↓), Motor-Durchsetzung, Schadens-/Klappen-Sync, Alarm, Schmutz, Aufsetzen. Offen mit ihren Systemen: Einparken (VEH-02), Tanken (VEH-03), Abschleppen (FRA), Abmelden/Kennzeichen, Job- und Probefahrt-Fahrzeuge (−1002/−1003), Neon/Blinker (K-Taste mit Tuning). Im Spiel nicht ausgeführt. |
| VEH-02 | Garagen & Abschleppen | Welle 3 | Teilweise migriert | `src/server/vehicles/garage.ts`: Garagen laden (63, Stellplätze, Verkäufer-Peds, Blip „Öffentliche Garage“), E öffnet das Fenster mit allen Zugangsregeln (Leader, SWAT/HRT/SF/Secret Service, Querzugriff Staatsfraktionen), Ausparken/Einparken-Listen wie im Bestand (Fraktions-, Tuning-, öffentliche Garagen; Besitzer, Schlüssel, Business), Ausparken auf freien Stellplatz (atomar), Einparken aus Fenster und X-Menü (innen/außen) mit Fraktions- und Typregeln, Abschleppen (25 s, Sender aus, log_tow), Verwahrstelle (2 Orte, NativeUI, Freikaufen 5000 $). SEC-43, BUG-52, BUG-53. Offen: Hausgaragen (ID ≥ 1001) – Schnittstelle `setHouseGarages` steht, Anbindung mit dem Haussystem (WRL); Leitstellen-/Streifen-Bereinigung beim Einparken über `onVehicleRemoved` (FRA). Im Spiel nicht ausgeführt. |
| VEH-03 | Autohaus & Export | Welle 3 | Teilweise migriert | Autohaus fertig: `src/server/vehicles/dealer.ts`. Umfang: 14 Händler mit Ped, Blip nur im Testmodus, Ausstellungsfahrzeuge `vehicleshop_displayvehicle`, Angebot mit Rotation (10–17 Tage, `ignoreReroll`), E öffnet das Fenster (Bestand limitierter Fahrzeuge, Tempolimit), Vorschau im eigenen Routing-Bucket mit Kamera, Kauf privat über die Zahlungsauswahl mit Gutscheinen 116–118 (3 % an den Händler, Neuwagen-Garage nach Typ, Sonderfahrzeuge → 57), Fraktionskauf (Rang 12, +10 %, kein Limit, kein Camper, Discord-Webhook `islandv_webhook_vehicle_request`), Unternehmenskauf (Inhaber/Mitinhaber, Schlüssel neu geladen), Probefahrt (5000 $ Bank, 5 Min., Flughafen, Aussteigen/Tod/Zeit beenden sie, zurück zum Händler). SEC-44, BUG-54, BUG-55. Makler und Export-Händler: `src/server/housing/broker.ts` (Item 96 Vertrag, Job 4; Verkauf von Fahrzeugen, Häusern und Lagern über drei Bestätigungen, 80 % an den Verkäufer und 5 % an den Makler; Haus an den Staat für 50 %; Export-Händler an 3 Punkten für 50 % mit Löschung). SEC-52, BUG-67. Offen: `/CreateVehicleShop`. Im Spiel nicht ausgeführt. |
| VEH-04 | Tuning, Lackierung, Neon, Scheinwerfer, Kennzeichen, Waschanlage | Welle 3 | Migriert | `src/server/vehicles/tuning.ts`. Tuning-Kategorien (47), Werkstätten (6, Blip) und vergebene Kennzeichen werden geladen. Funktionen: F10-Werkstatt (neuer Dispatcher `keypress/press-f10.ts`, Typprüfung je Werkstatt), Vorschau und Verwerfen, Kostenvoranschlag an eine benannte Person in 10 m (Preis vom Server), Annahme privat über die Zahlungsauswahl, für Unternehmen (10/45/45 %) und Fraktionen, Übergabe an den Tuner mit Arbeitszeit (`vehicle_tuningtime`, Freigabe alle 5 Min.), `/tune` für Admins, Neon (Kit 277, Taste K schaltet), farbige Scheinwerfer (317), Lackierung (4 Sprühdosen 76), Kennzeichen (Fraktion 4, Item 211, Wunsch- und generierte Kennzeichen), Abmelden über das X-Menü (Fraktion 4), Waschstraße (OPEN-V4). Client: Vorschau, Teile inkl. RAGE-Sondertypen 50/53/54/55, Neon über State Bag, Payment-Fenster an den Server. SEC-45, BUG-56, BUG-57, OPEN-V3. Im Spiel nicht ausgeführt (Zuordnung der Sondertypen prüfen). |
| VEH-05 | Fahrzeugschlüssel | Welle 3 | Migriert | `src/server/vehicles/keys.ts`: Schlüsselfenster (Personenmenü „Schlüssel geben“ mit eigenen Fahrzeugen, Haus und Lagern; Inventar „Schlüssel“ mit erhaltenen), Übergeben und Wegwerfen für Fahrzeuge, Häuser und Lager über `vehicle_key`/`house_key`/`storage_key`. Ausgeparkte Fahrzeuge werden sofort aktualisiert; WRL hängt seine Haus-/Lager-Speicher über `onKeyChanged` ein. SEC-46, BUG-58. Im Spiel nicht ausgeführt. |
| VEH-06 | Blitzer | Welle 3 | Migriert | `src/server/vehicles/speedcam.ts`: 7 Blitzer aus `speed_camera`, beim Login an den Client. Der Client misst (ab Limit +15), der Server prüft Blitzer, Fahrer und Motorrad und stellt Bußgeld aus (Akte `character_crime` + Mail, Stufen 500/1500/3000/5000 $); Beamte im Dienst werden an LSPD/FIB gemeldet. Minigame-Flag (`world.minigame`) setzt ADM-02. Neu: `records/index.ts` (addCrime, Mails). Mobile Blitzer waren im Bestand nie aktiv. SEC-47, BUG-59, DB-12 (Migration V006). Im Spiel nicht ausgeführt. |
| VEH-07 | Aus Fahrzeug werfen (Eject) | Welle 3 | Migriert | Mit VEH-01 umgesetzt (`vehicles/menu.ts`: `menu_in_veh_eject` → Fenster, `eject_player` nur für den Fahrer, mit erwarteter Antwort; SEC-42). Im Spiel nicht ausgeführt. |
| WRL-01 | Häuser, Interiors & Mieter | Welle 4 | Migriert (Payday-Anteil offen) | `src/server/housing/houses.ts`, Client `modules/housing.ts`: 994 Häuser und 45 Interiors laden. Hausfenster (E), Betreten, Keller und Verlassen mit eigenem Routing-Bucket (200000 + Haus-ID) und IPL. Abschließen per L (innen und außen) und im Fenster. Kaufen (privat und Firmensitz), Mieten, Ausmieten, Miete setzen und abheben, Mieter rauswerfen. Ausbau: Keller Stufe 1–3, Garage, Material aus dem Ausbau-Materiallager. Kellerlager (Platz 10) und Materiallager (Platz 17), Hausgaragen über `setHouseGarages`, Hausschlüssel über `onKeyChanged`. Befehle /sethousegarage, /sethousegarageamount, /gotohouse, /tphouse. Migration V007. SEC-46/48/49/50, BUG-60–63, DB-13. Für ECO bereit: `rentedHouses`/`addRentIncome` für den Payday (Miete, Haussteuer, OPEN-W2). Item 64 Schlosswechsel mit WRL-02. Offen: Makler (Broker, Item 96), HotelRooms (OPEN-W1). Im Spiel nicht ausgeführt. |
| WRL-02 | Lager (Storage) & Spinde | Welle 4 | Migriert (Payday-Anteil offen) | `src/server/housing/storage.ts`: 525 Lagerhallen. Fenster (E), Betreten nach Ausbaustufe (eigener Bucket 300000 + ID, IPL), Verlassen, Tor per L (außen und innen) und im Fenster. Kauf (max. 3), Ausbau Stufe 1→2→3 mit Material aus dem Lager (24/48 h, Abschluss beim Start und alle 5 min). Lager (Platz 8, 350/450/550 kg), Charakterspind (Platz 14, 8 Positionen) und Fraktionsspind (Platz 15, Fraktion 1–10 an `fraction_interaction`), je 200 kg. Item 64 Schlosswechsel (Mechaniker) für Fahrzeuge, Häuser und Lager. /gotostorage, Lagerschlüssel über `onKeyChanged`, `storageAmount` für den Payday. Migration V008, UI-Fix spindInv. SEC-51, BUG-64–66, DB-14. Im Spiel nicht ausgeführt. |
| WRL-03 | Türen, Jumppoints, IPLs, Map-Objekte, Blips, Peds | Welle 4 | Migration geplant |  |
| WRL-04 | Wetter, Zeit & DEFCON | Welle 4 | Migration geplant |  |
| WRL-05 | Kleidungsgeschäfte, Umkleiden, Friseur, Tattoo | Welle 4 | Migration geplant |  |
| WRL-06 | Boombox, Lifeinvader, Hochzeit, Taxi | Welle 7 | Migration geplant |  |
| FRA-01 | Fraktionen (Kern) | Welle 6 | Migration geplant |  |
| FRA-02 | Gangwar, Schutzgeld, Labor, Drogen | Welle 6 | Migration geplant |  |
| FRA-03 | Szenarien (Raubüberfälle) | Welle 6 | Migration geplant |  |
| FRA-04 | Justiz: Strafen, Zellen, Checkpoint-Gefängnis | Welle 6 | Migration geplant |  |
| FRA-05 | Polizei-/Heli-Kamera, Leitstelle, Civil Duty | Welle 6 | Migration geplant |  |
| EVT-01 | Paintball | Welle 7 | Migration geplant |  |
| EVT-02 | Saison-/Event-Objekte & Training | Welle 7 | Migration geplant |  |
| ADM-01 | Admin- & Teamwerkzeuge | Welle 1 | Teilweise migriert | Portiert: /ajail, /uajail, /cpjail, /ucpjail inkl. Checkpoint-Parcours, Sicherheitsbann, Login-Fortsetzung und Sekundenprüfung (`admin/jail.ts`, Client `modules/cpjail.ts`); /afreeze mit Steuerungssperre (`modules/controls.ts`); Noclip (`admin/tools.ts`, Client `modules/noclip.ts`, Standardtaste F11 statt F8 = FiveM-Konsole); Unsichtbarkeit (/spy, Noclip) wirkt jetzt im Client. Bau-/Testserver-Befehle aus `Command/Admin/*.cs` portiert (`admin/commands/build.ts`, 38 Befehle; /loc und /sf deckt der Chat ab: Zellen, Garagen, Krankenhaus, Farming, Blitzer, Tankstellen, Lager, Jobs, Navi, Peds, Shops, Autohaus, Fraktionspunkte, /setanim, /fx, /getteam, /island, /tattoo), parametrisiertes SQL, DB-Fehler werden angezeigt; weltweite Blips/Marker/Objekte/Peds über `core/world-entities.ts` + Client `modules/world.ts`. Offen: /tphouse (braucht HOUSE), /createdv und /refreshvehicles (brauchen VEH/Autohaus) und der Support-Bereich im Admin-Laptop (braucht Laptop/F3). Im Spiel noch nicht getestet. |
| ADM-02 | Anticheat & Logging | Welle 8 | Migration geplant |  |

## PLY-07 Befehle

Rechte werden nur serverseitig geprüft (`core/permissions.ts`, Wert aus `player.data`, nicht aus dem State Bag).

| Status | Befehle |
|---|---|
| Portiert (Team) | /sa, /settv, /setfv, /setfs, /remfs, /aduty, /dienst, /specialdienst, /unsuspend, /a, /t, /togglechat, /ai, /back, /announce, /kick, /ban, /unban, /gethere, /goto, /gotopos, /stp, /setdim, /w, /weather, /nuke, /kill, /heal, /healall, /armor, /showmsg, /loc, /restart, /setped, /spy, /cc, /cp, /fixdb |
| Portiert (Spieler) | /changepw, /jailtime, /refreshped, /dropmoney, /support, /ooc, /gwd, /defcon, /close (Support-Chat) |
| Offen – FRA (Fraktionen/Polizei) | /sf, /dienstnummer, /chief, /codename, /leitstelle, /uncuff |
| Portiert (ADM-01) | /ajail, /uajail, /cpjail, /ucpjail, /afreeze |
| Offen – VEH (Fahrzeuge) | /aveh, /fixveh, /getveh, /tune, /gotoveh, /mveh, /dvm, /dv, /dvr, /veh, /sfv, /refreshveh, /mod, /note |
| Offen – Tod/Revive | /revive, /reviveall |
| Offen – Inventar/Waffen | /giveitem, /giveall, /rocket, /rocketall |
| Migriert – Häuser/Lager | /sethousegarage, /sethousegarageamount, /gotohouse, /tphouse, /gotostorage |
| Offen – weitere Systeme | /checkweed, /remweed (Drogen), /event, /infect (Events), /givepayday (Payday), /remnews (News), /remobj, /remped (Objekte/Peds), /addfishingspot, /addjobspot (Jobs), /findhint (Schatzsuche), /redeem (Gutscheine), /rob (Raub), /quitarena (Paintball), /att (Attachments, Client) |

Hinweise: `/spy` (unsichtbar) und `/afreeze` wirken seit ADM-01 über `client/modules/controls.ts`. `switch_weapon_duty` setzt im Client nur den Zustand; die Waffenlogik folgt mit WEAPON. Für `/support` wird der Discord-Webhook `islandv_webhook_support` aus secrets.cfg verwendet (nicht gesetzt = kein Versand).

## PLY-06 Tasten

| Taste | Server-Event | Status |
|---|---|---|
| F12 | press_f12 | portiert (Admindienst) |
| F7 | press_f7 | portiert (Namen anzeigen, Admin 5+) |
| F5 | press_f5 | portiert (öffnet Animationsfenster; Inhalt mit PLY-04) |
| Y | press_y | portiert (Sprachreichweite; Sprachchat selbst folgt mit VOICE) |
| J | press_j / toggleSiren | zu Fuß portiert (Helm); im Fahrzeug offen – VEH |
| H | press_h | portiert (Hände hoch) |
| M | press_m | portiert (Maske) |
| P | refreshPlayerPosition | portiert |
| E | press_eWeste | portiert (Abbruch von Item-Aktionen) |
| E | press_e, fishing_on_boat_event | offen – Interaktionen aller Systeme, Angeln |
| B | fpsync.update, pointingStop | portiert (Zeigen) |
| I | press_i | portiert (ECO-03, `inventory/index.ts`) |
| K, O, F10 | press_k, press_o, press_f10 | offen – VEH/Tuning |
| L | press_l | offen – VEH/Häuser |
| F2 / F3 / F4 | press_f2(_stop), press_f3(_stop), press_f4(_stop) | offen – Smartphone/Laptop/Funk (brauchen Inventar) |
| , / . | press_comma, press_dot | offen – INV (Verband/Weste) |
| Pfeil runter | funk_activateFunk, server:yaca:radioTalking | offen – VOICE/Funk |
| G | requestHelicam | offen – Helicam (FRA) |
| Num 0–9, Minus | press_n0 … press_n9 | kein Server-Gegenstück im Bestand (BUG-23) |
| X | Personen-Menü | migriert (PLY-05 Teil 1); Fahrzeug-Menü offen mit VEH |
| N | Animationsmenü | offen – mit den Animations-Slots |
| F6, F9, T, W/A/S/D/Maus/Leertaste/Shift | – | portiert (nur Client) |

## Event-Abdeckung

`node scripts/event-coverage.mjs` → Server-Events migriert: 38/716 (Stand Gesamtprüfung).

## Testprotokoll

| Datum | Prüfung | Ergebnis |
|---|---|---|
| 11.12.2026 | Typprüfung Server/Client/Shared/UI-Brücke gegen `@citizenfx`-Typen | bestanden |
| 11.12.2026 | Unit-Tests (Validierung, Ratenlimit, Identifier, Passwort, Migrationen, NUI-Protokoll) | 34/34 bestanden |
| 11.12.2026 | Build (esbuild) Server/Client/Shim | bestanden |
| 11.12.2026 | Rauchtest Server-Bundle ohne DB (erwarteter, sauberer Abbruch) | bestanden |
| 11.12.2026 | AUTH-03: Typprüfung, Build, Rauchtest | bestanden |
| 11.12.2026 | AUTH-03: Unit-Tests `appearance.test.ts` (7) und Ablauftest `creator-flow.test.ts` (12); Gesamtlauf | 82/82 bestanden (lokal Node 20.19; Projektvorgabe Node 22) |
| 11.12.2026 | Erster Start auf lokalem FXServer (Kopie-DB islandv_fivem): Migrationen, Login, Charakterauswahl, Creator, Spawn | bestanden (manuell im Spiel) |
| 11.12.2026 | Intro-Kamerafahrt im Spiel | **Fehler** – Spielkamera statt Intro-Kamera; behoben in cam.ts (Kamera aktiv vor RenderScriptCams), Nachtest offen |
| 11.12.2026 | PLY-07: Typprüfung, Build, Rauchtest, Ablauftest `chat.test.ts` (14); Gesamtlauf | 96/96 bestanden |
| 11.12.2026 | PLY-07: FXServer-Neustart ohne Standard-`chat` (`resources_useSystemChat false`) | gestartet, keine Fehler im Log |
| 11.12.2026 | PLY-06: Typprüfung, Build, Rauchtest, Ablauftest `keypress.test.ts` (9); Gesamtlauf | 105/105 bestanden |
| 11.12.2026 | PLY-06: FXServer-Neustart | gestartet, keine Fehler im Log |
| 11.12.2026 | ADM-01: Typprüfung, Build, Rauchtest, Ablauftest `jail.test.ts` (11); Gesamtlauf | 116/116 bestanden |
| 11.12.2026 | ADM-01: FXServer-Neustart | gestartet, keine Fehler im Log |
| 11.12.2026 | ADM-01 Bau-Befehle: Typprüfung, Build, Rauchtest, `build-commands.test.ts` (9), Spaltentypen der 20 Zieltabellen in islandv_fivem geprüft (passen); Gesamtlauf | 131/131 bestanden |
| 11.12.2026 | Neu: SQL-Prüfung (`npm run test:sql`) – 209 Anweisungen aller Tests gegen Struktur-Kopie von islandv_fivem | 1 Fehler gefunden (BUG-33), behoben → 0 Fehler |
| 11.12.2026 | Lokaler Server auf Testmodus (`islandv_testserver true`, Sicherung txData/server.cfg.bak-vor-testmodus) | gesetzt |
| – | ADM-01 Bau-Befehle im Spiel | **nicht ausgeführt** (kein Spieler-Client verfügbar) |
| 11.12.2026 | ECO-03 Teil 2: `inventory-flow.test.ts` (16), V004-Tests, Gesamtlauf, SQL-Prüfung (262 Anweisungen), Migration V004 auf islandv_fivem (Sicherung vorher), FXServer-Neustart | 164/164 bestanden, SQL 0 Fehler, Server ohne Fehler |
| 11.12.2026 | ECO-03 Teil 3a: Essen/Trinken (5 Tests, Zeitablauf mit Fake-Timern), Gesamtlauf, SQL-Prüfung (271) | 169/169, SQL 0 Fehler |
| – | 11.12.2026 | ECO-03 Teil 3b: Verbrauchsmaterial (5 Tests), Gesamtlauf, SQL-Prüfung (287) | 174/174, SQL 0 Fehler |
| 11.12.2026 | PLY-03 Teil 1: `weapons.test.ts` (19), V005-Tests, Gesamtlauf, SQL-Prüfung (322) | 195/195, SQL 0 Fehler |
| 11.12.2026 | PLY-03 Teil 2: Schaden (4), Beweismittel/Fingerabdruck (2), Gesamtlauf, SQL-Prüfung (331) | 202/202, SQL 0 Fehler |
| 11.12.2026 | PLY-02 Teil 1: `death.test.ts` (15), Munition aufheben (weapons.test.ts), Gesamtlauf, SQL-Prüfung (347) | 218/218, SQL 0 Fehler |
| 11.12.2026 | PLY-05 Teil 1: `interaction.test.ts` (14), Gesamtlauf, SQL-Prüfung (354) | 232/232, SQL 0 Fehler |
| 11.12.2026 | ECO-01: `atm.test.ts` (5), Gesamtlauf, SQL-Prüfung (361) | 237/237, SQL 0 Fehler |
| 11.12.2026 | ECO-02: `payment.test.ts` (3), BUG-45-Korrekturen, Gesamtlauf, SQL-Prüfung (364), UI-Abdeckung 65/482 | 240/240, SQL 0 Fehler |
| 11.12.2026 | ECO-04 Teil 1: `shop.test.ts` (5), Gesamtlauf, SQL-Prüfung (373), Serverstart: 51 Läden | 245/245, SQL 0 Fehler |
| – | ECO-04 im Spiel (Laden öffnen, Warenkorb, bar/Karte zahlen, Items erhalten) | **nicht ausgeführt** |
| 11.12.2026 | VEH-01 Teil 1: `vehicles.test.ts` (18), Gesamtlauf, SQL-Prüfung (390), Serverstart mit Fahrzeugsystem (lokal 0 ausgeparkt) | 263/263, SQL 0 Fehler |
| – | VEH-01 im Spiel (Ausparken, L/O, Tacho/Tempomat, Kofferraum, X-Menü, Rauswerfen, Spawn-Typen) | **nicht ausgeführt** |
| 11.12.2026 | VEH-02: Garagentests (8, in `vehicles.test.ts`), Gesamtlauf, SQL-Prüfung (441, jetzt inkl. Ladeabfragen), Serverstart: 63 Garagen / 153 Stellplätze. Serverstart fand einen Fehler (`ORDER BY id` auf `garages_spawnpoint`), behoben; Testlücke OPS-02 geschlossen | 271/271, SQL 0 Fehler |
| – | VEH-02 im Spiel (Garage öffnen, aus-/einparken, X-Menü-Einparken, Abschleppen, Verwahrstelle) | **nicht ausgeführt** |
| 11.12.2026 | VEH-03 Autohaus: 8 Tests (Rotation, Öffnen/Bestand, SEC-44, Gutschein, BUG-54, Fraktion, Unternehmen, Probefahrt). Gesamtlauf, SQL-Prüfung 472 (fand BUG-55). Serverstart: 14 Autohäuser, 116 Ausstellungsfahrzeuge; Rotation für 9 fällige Händler korrekt in der DB (vorher Sicherung `backup_20261211_vehicleshop_vehicles`, 114 Zeilen) | 279/279, SQL 0 Fehler |
| – | VEH-03 im Spiel (Händler öffnen, Vorschau blättern, Kamera, Kauf bar/Karte, Probefahrt) | **nicht ausgeführt** |
| 11.12.2026 | VEH-04: 10 Tests (Arbeitszeit/BUG-56, F10, SEC-45-Vorschau, Kostenvoranschlag mit Annahme durch den Zahler, Fraktion, Neon inkl. Ablehnen/BUG-57, Neon annehmen + K, Kennzeichen SEC-45, Abmelden, Laden). Gesamtlauf, SQL-Prüfung 509, Serverstart: 47 Kategorien, 6 Werkstätten, 3 Kennzeichen | 289/289, SQL 0 Fehler |
| – | VEH-04 im Spiel (F10-Tuning, Vorschau, Bezahlen, Neon/K, Scheinwerfer, Lackieren, Kennzeichen, Abmelden) | **nicht ausgeführt** |
| 11.12.2026 | VEH-05/06: 6 Tests (Schlüssel SEC-46, Wegwerfen/Fenster, Bußgeldstufen, Blitzer SEC-47, Ausnahmen + Beamtenmeldung, Laden) und 2 Migrationstests (V006). Gesamtlauf, Serverstart mit Migration V006, SQL-Prüfung 524 (fand DB-12) | 297/297, SQL 0 Fehler |
| – | VEH-05/06 im Spiel (Schlüssel geben/wegwerfen, Blitzer auslösen, Mail im Laptop) | **nicht ausgeführt** |
| 11.12.2026 | WRL-01: 19 Tests (Laden, Fenster, Betreten/Verlassen mit Bucket/IPL, L-Abschließen, Kaufen, Firmensitz, Mieten, SEC-48/49/50, Ausbau, Garage, Keller- und Materiallager, Schlüssel, Admin-Befehle) und 2 Migrationstests (V007). Gesamtlauf und SQL-Prüfung 582 | 318/318, SQL 0 Fehler |
| 11.12.2026 | WRL-01 Serverstart: Migration V007 angewendet (Schlüssel house_item in der DB geprüft), „Häuser geladen (994), Interiors (45)“, Start ohne Fehler | OK |
| – | WRL-01 im Spiel (Haus betreten, abschließen, kaufen, mieten, Ausbau, Lager, Garage) | **nicht ausgeführt** |
| 11.12.2026 | WRL-02: 9 Tests (Laden mit Ausbau-Abschluss, Fenster, Betreten/Verlassen mit Bucket/IPL, Tor per L, BUG-64 Kauflimit, Ausbau, Lager SEC-51, Spinde BUG-65, Schlosswechsel) und 2 Migrationstests (V008). Gesamtlauf, SQL-Prüfung 615, UI-Build | 329/329, SQL 0 Fehler |
| 11.12.2026 | WRL-02 Serverstart: Migration V008 angewendet (beide Spind-Schlüssel), „Lagerhallen geladen (525), Ausbauten abgeschlossen (0), Fraktionsspind-Punkte (14)“, Start ohne Fehler | OK |
| – | WRL-02 im Spiel (Lager kaufen, betreten, Tor, Ausbau, Spinde, Schlosswechsel) | **nicht ausgeführt** |
| 11.12.2026 | Makler/Export: 7 Tests (Vertrag nur Job 4 beim Eigentümer, nicht handelbare Fahrzeuge, Hausverkauf mit Mindestpreis und Anteilen, SEC-52 ohne Vertrag, Lager-Limit und Fahrzeug, BUG-67 Staat, Export). Gesamtlauf, SQL-Prüfung 639 | 336/336, SQL 0 Fehler |
| 11.12.2026 | Makler/Export Serverstart ohne Fehler | OK |
| – | Makler/Export im Spiel | **nicht ausgeführt** |
| – | ECO-01 im Spiel (E am Automaten, abheben, einzahlen, überweisen) | **nicht ausgeführt** |
| – | PLY-05 im Spiel (X-Menü öffnen/auswählen, Festnehmen von hinten, Ausweise, Geld geben, Durchsuchen, Tragen/Absetzen, Sack, Tattoo) | **nicht ausgeführt** |
| – | PLY-02 im Spiel (sterben durch Spieler/Sturz/Wasser, Deathscreen-Zeiten, Koma, Krankenhaus-Respawn, stabilisieren, behandeln, SMG-Knockdown) | **nicht ausgeführt** |
| – | PLY-03 Teil 2 im Spiel (Treffer zwischen zwei Spielern, Rüstung zuerst, Stun Gun, Beweis sichern und auswerten) | **nicht ausgeführt** |
| – | PLY-03 im Spiel (Waffe per Item ausrüsten, wechseln, schießen und Munitionsstand nach Relog, einpacken, fallen lassen, beschlagnahmen; verbotene Waffe per Mod → Bann) | **nicht ausgeführt** |
| – | ECO-03 im Spiel (Inventar mit I öffnen, verschieben, ablegen, geben, essen, trinken, Verbandskasten, Weste, Joint, Zigarette) | **nicht ausgeführt** |
| 11.12.2026 | ECO-03 Teil 1: `inventory.test.ts` (12), Gesamtlauf, SQL-Prüfung (231 Anweisungen), FXServer-Neustart | 146/146 bestanden, SQL 0 Fehler, „Items wurden geladen (318)“ |
| 11.12.2026 | UI-01 NativeUI-Brücke: `client/nativeui.test.ts` (2), Gesamtlauf, SQL-Prüfung | 134/134 bestanden, SQL 0 Fehler |
| 11.12.2026 | Gesamtprüfung: unabhängige Fehlersuche (7 Funde, alle behoben), Umbau nach System-Ordnern, Typprüfung, Build, Rauchtest, Gesamtlauf | 122/122 bestanden |
| 11.12.2026 | Migration V003 auf islandv_fivem (Sicherung vorher: db-backups/islandv_fivem-account-vor-V003-*.sql) | angewendet, Server ohne Fehler gestartet |
| 11.12.2026 | ADM-01 im Spiel: /cpjail (vom Nutzer ausgeführt) | **Fehler** im Log: cpjailReason war FLOAT → mit V003 behoben, erneuter Test offen |
| – | ADM-01: Knast, Checkpoint-Parcours, /afreeze, Noclip im Spiel | **nicht vollständig ausgeführt** |
| – | PLY-06: Tasten im Spiel (F12, H, M, J, Y, B, F6, F9) | **nicht ausgeführt** |
| – | PLY-07: Chat und Befehle im Spiel (T-Taste, Verlauf, /aduty, /goto, /heal, /t) | **nicht ausgeführt** |
| – | Schönheitsklinik und Gesichtszug-Sync mit zweitem Spieler | **nicht ausgeführt** |
| – | Migrationen gegen echte MySQL-Kopie | **nicht ausgeführt** |
| – | Start auf FXServer | **nicht ausgeführt** |
