# KNOWN_ISSUES – Bekannte Fehler, Risiken und Unklarheiten

> Projekt: IslandV (RageMP → FiveM) · Phase 1 – Analyse · Stand: 11.12.2026  
> Erstellt durch statische Analyse des Quellcodes und des SQL-Dumps. Es wurden **keine Projektdateien verändert**.

Schweregrade: **Kritisch** (Ausnutzung führt zu Geld-/Item-Duplizierung, Datenverlust oder Kontoübernahme) · **Hoch** · **Mittel** · **Niedrig**.
Nachweis: **bestätigt** = im Code nachgelesen · **Verdacht** = automatisch erkannt, Prüfung in Phase 2/3.

Diese Punkte werden bei der Migration **nicht stillschweigend geändert**. Sicherheitskorrekturen, die das Verhalten für ehrliche Spieler nicht verändern (z.B. „Betrag muss größer als 0 sein“), werden in der FiveM-Version eingebaut und im Bericht des jeweiligen Systems dokumentiert. Alles, was Spielverhalten ändert, stimmen wir vorher ab.

## 1. Sicherheit

| ID | Schwere | Nachweis | Beschreibung | Fundstelle |
|---|---|---|---|---|
| SEC-01 | Kritisch | bestätigt | `atm_transfer` akzeptiert negative Beträge: Bei `amount < 0` ist `moneyBank - amount >= 0` immer erfüllt, der Absender **erhält** Geld und der Empfänger verliert es. Damit kann von jedem bekannten Konto abgebucht werden. | RemoteEvent/Atm/AtmEvent.cs:77 |
| SEC-02 | Kritisch | bestätigt | `giveMoney_sendMoney` akzeptiert negative Beträge: Der Geber erhält Geld, der Spieler in der Nähe verliert es. | RemoteEvent/GiveMoney/GiveMoneyEvent.cs:13 |
| SEC-03 | Kritisch | bestätigt | `fractionbank_deposit` (ab Rang 1) und `businessbank_deposit` (jedes Mitglied) akzeptieren negative Beträge → Auszahlung aus der Fraktions-/Firmenkasse ohne Leiterrechte. | RemoteEvent/Fractions/FractionBankEvent.cs:44, RemoteEvent/Company/CompanyEvent.cs:54 |
| SEC-04 | Kritisch | bestätigt | `slots_start(bet)`: Einsatz kommt vom Client und wird nicht auf > 0 geprüft; `takeItem(121, negativ)` erhöht den Chipbestand. | RemoteEvent/Casino/SlotsEvent.cs:13, CharacterHandler.cs:1967 |
| SEC-05 | Hoch | bestätigt | `barber_complete(price)`: Der Preis für den Haarschnitt kommt vom Client. | RemoteEvent/Barber/BarberEvent.cs:38 |
| SEC-06 | Hoch | bestätigt | `atm_withdraw`/`atm_deposit`/`fractionbank_withdraw`/`businessbank_withdraw` prüfen das Vorzeichen nicht (führt zu negativen Kontoständen); keine ATM-Distanzprüfung – ATM-Funktionen sind von überall aufrufbar. | AtmEvent.cs, FractionBankEvent.cs, CompanyEvent.cs |
| SEC-07 | Hoch | Verdacht | Weitere Events mit Betrags-/Preisparametern ohne erkennbare Vorzeichenprüfung: `roulette_setBet`, `broker_accept`, `broker_request`, `broker_accept_first`, `broker_accept_second`, `laptop_gifts_createCode` (moneyHand/moneyBank), `speedcamera_accept/deny`. | siehe EVENT_MAPPING |
| SEC-08 | Kritisch | bestätigt | Zugangsdaten im Quellcode: Standard-DB-Passwort in `MySqlConnectionInformation`, Discord-Webhook-Tokens (4 Webhooks), RapidAPI-Schlüssel im Frontend (wird an jeden Client ausgeliefert), TeamSpeak-Channel-Passwort in `meta.xml`. Alle sind in den Git-Repositories enthalten. | Objects/MySQLHandler.cs, Objects/Discord.cs, ui/hud/LaptopApps/Browser.vue, meta.xml |
| SEC-09 | Hoch | bestätigt | Passwörter werden als **ungesalzener SHA1-Hash** gespeichert und verglichen; zusätzlich gibt es eine MD5-Hilfsfunktion. | RemoteEvent/Login/LoginEvent.cs:303 |
| SEC-10 | Mittel | bestätigt | Account-Suche mit `WHERE username LIKE @username` und dem Spielernamen: `_` und `%` wirken als Platzhalter; mehrere Treffer werden in einer Schleife durchlaufen. | LoginEvent.cs:143 |
| SEC-11 | Hoch | bestätigt | Anticheat ist clientseitig (Client meldet sich selbst per `anticheat_send`); Schaden wird über Client-Events (`PlayerOutgoingDamageEvents`) gemeldet. Manipulierte Clients können beides umgehen oder fälschen. | client/module/anticheat, RemoteEvent/Players/PlayerOutgoingDamageEvents.cs |
| SEC-12 | Hoch | Verdacht | Dynamische Callback-Events (NativeUI, YesNo, Amount, Payment, X-Menü): Der Client sendet einen vom Server vorgegebenen Eventnamen zurück. Handler, die sich darauf verlassen, „nur aus dem Menü“ aufgerufen zu werden, prüfen Vorbedingungen ggf. nicht erneut. | siehe EVENT_MAPPING 1.2 |
| SEC-13 | Mittel | Verdacht | Laptop-Rechte werden im Client berechnet; 89 Laptop-Events zeigen in den ersten Zeilen keine Fraktions-/Admin-Prüfung (viele delegieren an zentrale Handler, die teils prüfen – Stichprobe `laptop_lspd_streifenActive` prüft korrekt). | RemoteEvent/Laptop/Apps/* |
| SEC-14 | Mittel | bestätigt | SQL wird per String-Verkettung gebaut (793 dynamische SQL-Strings, 25 Parameter). Freitext wird meist mit `MySqlHelper.EscapeString` behandelt (81 Stellen); die automatische Prüfung fand keinen direkten unescaped String-Parameter aus einem RemoteEvent. Das Muster bleibt fehleranfällig. | überall |
| SEC-15 | Mittel | bestätigt | Der SQL-Dump enthält echte Accountdaten (E-Mail, Discord-ID, Passwort-Hashes). Weitergabe nur geschützt. | islandv_rageNEW.sql |

## 2. Funktionale Fehler

| ID | Schwere | Nachweis | Beschreibung | Fundstelle |
|---|---|---|---|---|
| BUG-01 | Hoch | bestätigt | Das Laptop-Clientmodul der Army (`module/window/laptop/apps/army.js`) wird nirgends importiert und ist nicht im Bundle `dist/client.js`. Aktionen der ARMY-Laptop-App (UI) erreichen den Server daher nicht. | client/module/window/laptop/apps/index.js |
| BUG-02 | Hoch | bestätigt | Numpad 0–9 senden `press_n0`…`press_n9`, auf dem Server existiert kein Handler (vorhanden sind `menu_Anim_Play1–9`). Die Numpad-Schnellanimationen sind wirkungslos. | client/module/keybind/index.js:589ff, RemoteEvent/Keypress/PressNumpad.cs |
| BUG-03 | Mittel | bestätigt | LSC-Laptop: `laptop_lsc_homeActive`, `servicesActive`, `manageActive`, `addMember`, `removeRequest`, `uprank`, `downrank`, `kick` haben keinen Server-Handler. | client/module/window/laptop/apps/lsc.js |
| BUG-04 | Mittel | bestätigt | Weitere Client→Server-Aufrufe ohne Handler: `smartphone_addContact/updateContact/removeContact` (player/phone/contacts.js), `tattoo_rem`, `license_getInformation`, `logClientError`, `quizfight_requestToplist`, `laptop_fib_prisonActive`, `laptop_army_prisonActive`, `laptop_GOVERMENT_prisonActive`, `laptop_army_fmedic`, `laptop_GOVERMENT_fmedic`. | siehe EVENT_MAPPING 8.1 |
| BUG-05 | Mittel | bestätigt | UI-Aktionen ohne Client-Handler: Special-Laptop (`laptop_special_addMember`, `…_kick`, `…_uprank`, `…_giveCrime` u.a. – 15 Stück), Support-Laptop (`laptop_support_ban`, `…_kick`, `…_revive`, `…_teleport_player_to_me`, `…_toggle_chat` – Server-Handler existieren, aber der Client leitet nicht weiter), `clothShop_showBody/unshowBody`, `login_kick`, `shoprob_sendText`, `smartphone_requestNumber`, `quizfight_requestMainscreen`, `notification_show`. | siehe EVENT_MAPPING 8.3 |
| BUG-06 | Mittel | bestätigt | `laptop_fib_fibmanageActive` ist doppelt als RemoteEvent registriert. | RemoteEvent/Laptop/Apps/LaptopFIBEvent.cs |
| BUG-07 | Mittel | bestätigt | `Main.cs`: Kommentar sagt „Aus: sonst teleportiert RAGE MP den Spieler…“, der Code setzt `SetAutoRespawnAfterDeath(true)`. | Main.cs:36–38 |
| BUG-08 | Mittel | bestätigt | An 17 Stellen brechen Events bei `player.Ping > 120` ohne Rückmeldung (u.a. ATM) ab. Spieler mit hohem Ping können diese Funktionen nicht nutzen. | u.a. AtmEvent.cs |
| BUG-09 | Niedrig | bestätigt | Server sendet Events ohne Client-Handler (z.B. `chat_enable`, `chat_disable`, `mouse_enable/disable`, `radar_enable/disable`, `freeze_set`, `player_uncuff`, `player_carry_start/stop`, `veh_sync_set_windowState`, `login_getUsername`, `menu_sendCommands`, `SaltyChat_PlayerDied`). | siehe EVENT_MAPPING 8.2 |
| BUG-10 | Niedrig | bestätigt | 116 Server-Events haben keinen erkennbaren Aufrufer (tot oder dynamisch zusammengesetzt). | siehe EVENT_MAPPING 8.4 |
| BUG-11 | Niedrig | bestätigt | Nicht eingebundene Dateien: `window/HotelRooms.vue`, `window/Chat.vue` (nicht in Window.vue), `module/window/laptop/laptopPermissions.js` (nicht importiert), leeres Projekt `IslandV-Frontend/smartphone-app`, Reste des entfernten Probefahrt-Systems (`ProbefahrtState`, leere `checkTestVeh`). |  |
| BUG-12 | Niedrig | bestätigt | `Browser.vue` nutzt `require('request')` (Node-Modul) im Browser-Kontext. | ui/hud/LaptopApps/Browser.vue |

## 3. Datenbank

| ID | Schwere | Nachweis | Beschreibung | Fundstelle |
|---|---|---|---|---|
| DB-01 | Hoch | bestätigt | `fraction_laboratory` hat im Dump eine völlig andere Struktur als der Code erwartet (Positionen, Rezepte, `locked`, `breakable_cooldown_until`). | DATABASE_ANALYSIS Abschnitt 2 |
| DB-02 | Hoch | bestätigt | `character_weapons` ohne `isDuty`/`isSpecialDuty`, die der Code beim Laden und atomaren Speichern der Waffen-Sets verwendet. | CharacterHandler.cs:2135, 2939 |
| DB-03 | Mittel | bestätigt | `SetFraction.cs` schreibt `fraction_id` in `fraction_enter`/`fraction_interaction`, die Spalte heißt `fractionID`. | Command/Admin/SetFraction.cs:63,147 |
| DB-04 | Mittel | bestätigt | Zweite Datenbank `lspd` (Dienstblatt-Sync) ist nicht im Dump. | Objects/LspdDienstblattSync.cs |
| DB-05 | Mittel | bestätigt | 73 Tabellen ohne Primärschlüssel; gemischte Zeichensätze (latin1/utf8mb3/utf8mb4); `0000-00-00`-Datumswerte. | DATABASE_ANALYSIS Abschnitt 4 |
| DB-06 | Mittel | bestätigt | Geld-/Item-Bewegungen ohne Transaktionen; `ExecuteAsync` ist `async void` (Reihenfolge und Fehler werden nicht abgewartet). | MySQLHandler.cs |
| DB-07 | Niedrig | bestätigt | 26 Tabellen werden vom Server-Code nicht verwendet (vermutlich ACP/Website). | DATABASE_ANALYSIS Abschnitt 3 |
| DB-08 | Mittel | bestätigt (im Spiel aufgefallen) | `account.adminjailreason` und `account.cpjailreason` sind FLOAT, der Code schreibt Text. MariaDB (strikt) lehnt das UPDATE komplett ab; im Bestand still verschluckt, Knast/Checkpoint-Prison wurde dadurch nicht gespeichert. | Dump, ChatEvent.cs | **behoben**: Migration V003 (FLOAT → TEXT, verlustfrei, vorher gesichert). |

## 4. Performance und Stabilität

| ID | Schwere | Nachweis | Beschreibung | Fundstelle |
|---|---|---|---|---|
| PERF-01 | Mittel | bestätigt | Synchrone DB-Zugriffe auf dem Hauptthread (`Execute` 143×, `GetQuery` 98×, viele eigene `MySqlConnection` in 110 Dateien) blockieren den Server-Tick. |  |
| PERF-02 | Mittel | bestätigt | Zeitgesteuerte Vollspeicherungen: alle Spieler alle 10 s, gefahrene Fahrzeuge alle 5 s, `refreshPlayers` jede Sekunde. | Load/SaveThreads.cs |
| PERF-03 | Mittel | bestätigt | 14 Render-Handler (jedes Frame) im Client, Voice-Sync alle 400 ms über alle Spieler. | client/module/* |
| PERF-04 | Niedrig | bestätigt | Sehr große Dateien erschweren Wartung: ChatEvent.cs (264 KB), InventoryEvent.cs (204 KB), CharacterHandler.cs (193 KB), PressEEvent.cs (148 KB), Inventory.vue (115 KB). |  |

## 5. Unklarheiten (Klärung durch dich nötig)

| ID | Frage |
|---|---|
| OPEN-01 | Voice: Client nutzt ein TeamSpeak-Plugin (`localhost:15555`), Server enthält aktive YaCA-Logik (registriert eigene Events), YaCA-Client fehlt. Welches System ist live, und welches soll in FiveM laufen? |
| OPEN-02 | Ist der SQL-Dump der aktuelle Live-Stand? (Siehe DB-01 bis DB-04.) |
| OPEN-03 | `Main.cs`, `meta.xml` und `dist/client.js` wurden am 11.12.2026 geändert, der Rest deutlich früher – sind alle Änderungen in Git committet? |
| OPEN-04 | Fehlt `Bootstrapper.dll` aus `..\..\islandv-serverside\` im Projekt, oder ist das nur die RAGE-Server-Installation? |
| OPEN-05 | Sollen die toten Events/Dateien (BUG-09 bis BUG-11) mitmigriert oder entfernt werden? Standard laut Auftrag: mitmigrieren und kennzeichnen. |
| OPEN-06 | Sollen die funktionalen Fehler BUG-01 bis BUG-05 in FiveM behoben werden (Funktion wie vermutlich beabsichtigt) oder 1:1 wie heute (wirkungslos) übernommen werden? |
| OPEN-08 | `teamVer`/`frakVer` stehen in der Tabelle `account`, werden beim Login aber nie geladen. Die Rechte gelten nur bis zum nächsten Reconnect. Übernommen wie bisher. Sollen sie beim Login geladen werden? |
| OPEN-09 | Sollen die Log-Ausnahmen für „Rykon“, „MKI“ und „IVToni“ (SEC-19) bleiben? |
| OPEN-07 | `CreateChar.vue` (`setGender`) setzt `this.gender` immer auf 0. Weibliche Charaktere bekommen im Creator die Kleidungs-/Frisurenlisten für männliche Charaktere (BUG-15). Beheben oder so lassen? |

## 6. Während der Migration gefunden (Phase 3)

| ID | Schwere | Nachweis | Beschreibung | Fundstelle | Umgang in FiveM |
|---|---|---|---|---|---|
| SEC-16 | Hoch | bestätigt | Alle `createChar_*`-Events sind jederzeit aufrufbar. Damit kann man sein Aussehen kostenlos ändern (es wird beim nächsten Speichern übernommen), `createChar_complete` erneut auslösen (Skin speichern, Telefonnummer neu setzen) und mit `complete_intro` von überall an den Flughafen teleportieren. | RemoteEvent/CharacterCreator/CharacterCreatorEvent.cs | **behoben**: Änderungen nur in einer vom Server geöffneten Bearbeitung (Creator, Klinik, Friseur). `createChar_complete` nur für nicht erstellte Charaktere, `complete_intro` nur nach dem Intro. |
| SEC-17 | Hoch | bestätigt | Schönheitsklinik: `yesNo_enterClinical(id, state)` übernimmt den Preis aus `id` vom Client. `createChar_sendNewData` bucht danach ohne erneute Kontoprüfung ab. | YesNoEvent.cs:286, CharacterCreatorEvent.cs:184 | **behoben**: `openSurgery` berechnet den Preis auf dem Server. Beim Abschluss wird das Guthaben erneut geprüft. |
| SEC-18 | Niedrig | bestätigt | `character_setskin_other(accID)` setzt den Skin jedes beliebigen Spielers zurück. | RemoteEvent/Character/CharacterEvent.cs | **eingeschränkt**: nur für Spieler in derselben Dimension innerhalb von 15 m (Tattoostudio). |
| BUG-13 | Mittel | bestätigt | Klinik-Ladedaten rechnen `(int)wert * 100`. Dadurch werden fast alle Werte 0, und die Operation setzt nicht geänderte Gesichtszüge zurück. Außerdem sind `browHeight` und `browDepth` gegenüber dem Speichern vertauscht. | YesNoEvent.cs:330ff | **behoben** (`toCreatorData`, Rundlauf getestet). |
| BUG-14 | Niedrig | bestätigt | Nach der Klinik werden Stats-HUD und Minimap nicht wieder eingeblendet. | CharacterCreatorEvent.cs | **behoben** (`restoreHud`). |
| SEC-19 | Mittel | bestätigt | `Log.logAdmin` protokolliert für die Accounts „MKI“ und „IVToni“ gar nichts, für „Rykon“ keine Teleports. Admin-Handlungen bleiben dadurch unsichtbar. | Objects/Log.cs:17ff | **unverändert übernommen**, siehe OPEN-09. |
| SEC-20 | Hoch | bestätigt | `/a`, `/t`, `/kick` und `/ban` prüfen das Level des **Absenders** statt das des Empfängers. Weil `toggleChat` standardmäßig an ist, sah jeder Spieler Admin- und Teamchat. | ChatEvent.cs:1071, 2690, 1264, 1306 | **behoben**: Empfänger brauchen Level ≥ 1 (Kick-Meldung ≥ 3). Die Schwellen entsprechen dem Bestandscode mit dem Empfänger statt des Absenders. |
| SEC-21 | Mittel | bestätigt | Adminlevel, TeamVer und FrakVer wurden aus SharedData gelesen, also aus einem Wert, der beim Client liegt. | Objects/Account.cs | **behoben**: maßgeblich ist die serverseitige Kopie; der State Bag dient nur der Anzeige. |
| SEC-22 | Niedrig | bestätigt | `/fixdb` setzt Tabellen- und Spaltennamen aus dem Chat direkt ins SQL ein (`EscapeString` schützt Bezeichner nicht). | ChatEvent.cs:2981 | **behoben**: Bezeichner müssen dem Muster `[a-z0-9_]` entsprechen; die Werte werden parametrisiert. |
| BUG-15 | Niedrig | bestätigt | `setGender` in CreateChar.vue setzt `gender` immer auf 0. | ui/src/components/window/index.js:939ff | **unverändert übernommen**, siehe OPEN-07. |
| BUG-17 | Niedrig | bestätigt | `/kick` und `/ban` rufen `Announce.sendAll` einmal pro Spieler auf. Jeder sieht die Ansage dadurch N-mal. | ChatEvent.cs:1290, 1340 | **behoben**: Die Ansage erfolgt einmal. |
| BUG-18 | Niedrig | bestätigt | Jeder `/restart` startet eine weitere Countdown-Kette. | ChatEvent.restartTime | **behoben**: Ein neuer Aufruf ersetzt den laufenden Countdown. |
| BUG-19 | Mittel | bestätigt | `/changepw` nutzt die kleingeschriebene Nachricht. Passwörter mit Großbuchstaben passen danach beim Login nicht mehr. | ChatEvent.cs:3394 | **behoben**: Die Schreibweise bleibt erhalten. Gespeichert werden Altformat und Neuformat (`password_v2`). |
| BUG-20 | Hoch | bestätigt (Port) | Der FiveM-Port setzte RAGE-Lebenswerte (0–100) direkt als GTA-Pedgesundheit (100–200 lebendig). Damit war 100 praktisch tot. | src/server/core/player.ts, src/client/main.ts | **behoben**: Der Client rechnet auf 100 + Wert um, 0 tötet. |
| SEC-23 | Niedrig | bestätigt | `press_y` las die Sprachreichweite aus SharedData. Ein manipulierter Client hätte sich „Megafon“ setzen können. | PressYEvent.cs | **behoben**: Der Server führt eine eigene Kopie. |
| BUG-21 | Niedrig | bestätigt | `press_h` prüft `!dead \|\| !cuffed \|\| !policeCuffed`. Das ist praktisch immer wahr, also gehen Hände hoch auch tot oder gefesselt. Gemeint war vermutlich `&&`. | PressHEvent.cs | **unverändert übernommen** (Spielverhalten). |
| BUG-22 | Niedrig | bestätigt | `cooldown(key)` setzte das Tastenflag nicht zurück, wenn gerade eine andere Taste gesperrt war. Die Taste blieb dann bis zum Neuverbinden tot (z. B. F7). | keybind/index.js:838 | **behoben**: Das Flag wird immer nach 500 ms zurückgesetzt. |
| BUG-23 | Niedrig | bestätigt | Der Client sendet `press_n0` … `press_n9` (Nummernblock), der Server hat dafür keinen Handler. Die Animations-Schnelltasten laufen stattdessen über `menu_Anim_Play1–9`. | keybind/index.js:589ff | Client 1:1 übernommen. Die Schnelltasten werden mit PLY-04 angebunden. |
| BUG-24 | Niedrig | bestätigt | Noclip im Livebetrieb setzte `character.invisible`, aber nicht SharedData. Andere Spieler sahen den Admin weiter. | NoclipEvent.cs | **behoben**: State Bag `invisible` wird mitgesetzt. |
| BUG-25 | Niedrig | bestätigt | `yesNo_adminJail` (Ja/Nein-Dialog „Admin Knast“) wird nirgends ausgelöst. Kein Aufrufer von `YesNo.send(…, "adminJail")`. | YesNoEvent.cs:592 | Nach ADR-013 mitportiert (`admin/jail.ts`), als ohne Aufrufer gekennzeichnet. |
| SEC-24 | Mittel | bestätigt | Checkpoint-Prison: Der Server prüfte nur Reihenfolge und Mindestzeit, nicht die Position. Ein manipulierter Client hätte alle Checkpoints im Stehen abhaken können (ca. 45 s). | CpjailEvent.cs | **behoben**: Position und Dimension werden serverseitig geprüft. |
| SEC-25 | Hoch | bestätigt (Port) | FiveM übernimmt Client-Schreibzugriffe auf den eigenen Player-State-Bag. Ein manipulierter Client hätte `invisible`, `faceFeature`, `decorations` u. a. für alle setzen können. In RAGE konnte nur der Server SharedData schreiben. | core/player.ts | **behoben**: `core/statebag-guard.ts` setzt Client-Änderungen an Serverwerten zurück. |
| BUG-27 | Niedrig | bestätigt (Port) | Events, die nach `playerDropped` ankamen, legten über `players.get` einen neuen Spieler-Eintrag an, der nie entfernt wurde. | core/events.ts | **behoben**: `players.find`, unbekannte Spieler werden verworfen. |
| BUG-28 | Mittel | bestätigt (Port) | Der Server-Native `SetPlayerModel` erzeugt den Ped neu. Charaktere mit festem Ped verloren 5 s nach dem Spawn Gesundheit und Rüstung, der Teleport in den Creator-Raum konnte verloren gehen. | lifecycle.ts, creator.ts, login.ts | **behoben**: Modellwechsel nur im Client, in fester Reihenfolge mit Kleidung und Teleport. |
| BUG-29 | Mittel | bestätigt (Port) | Zwei schnelle `login_select` konnten zwei Charaktere gleichzeitig laden (Sperre erst nach dem `await`). | auth/login.ts | **behoben**: Sperre vor dem `await`. |
| BUG-30 | Niedrig | bestätigt (Port) | Trennte ein Spieler die Verbindung während des Ladens, blieb ein verwaister Charakter im Speicher (wurde weiter gespeichert und von Befehlen gefunden). | character/lifecycle.ts | **behoben**: nach dem Laden wird geprüft, ob der Spieler noch verbunden ist. |
| BUG-32 | Niedrig | bestätigt | Die 43 [Command]-Befehle aus Command/Admin/*.cs waren im Bestand nicht nutzbar: der RAGE-Chat war ausgeblendet und deaktiviert (playerJoinEvent.js), Eingaben liefen nur über chat_send. | Command/Admin/*.cs | **verbessert**: über den eigenen Chat nutzbar, weiter nur auf dem Testserver. Namensgleich mit Chatbefehlen: /loc und /sf – die Chatvariante (Obermenge) gilt. |
| DB-09 | Mittel | bestätigt (Schemaprüfung) | Fingerabdruck-Spalten sind FLOAT, der Code schreibt einen 8-stelligen Text bzw. ein Datum: `character_ammo_evidence.fingerprint`, `character_lspd_information.fingerprint` und `.fingerprint_expires_at`. Jeder Schreibversuch wäre im strikten Modus gescheitert. | Dump, CharacterPoliceInformation.cs | **behoben**: Migration V004 (nur leere Spalten, sonst Freigabe nötig; vorher gesichert). |
| SEC-27 | Hoch | bestätigt | inventory_dropItems löscht Items aus Kofferraum (invID 2) bzw. Fraktionslager (3) jeder per typeID angegebenen ID – ohne Nähe- oder Zugriffsprüfung. Ein manipulierter Client konnte fremde Kofferräume leeren. | InventoryEvent.cs | **behoben (Aufbau)**: Plätze anderer Lager werden nur über offene Lager (findContainers) aufgelöst; Kofferraum/Fraktion folgen mit ihren Systemen. |
| DB-10 | Hoch | bestätigt (Schemaprüfung) | `character_weapons` hat UNIQUE (character_id, weaponHash), SaveWeaponsToDatabase legt dieselbe Waffe aber je Satz (Zivil/Dienst/Spezialdienst) an. Liegt eine Waffe in zwei Sätzen, scheitert die ganze Transaktion – kein Munitionsstand wird mehr gespeichert. | Dump, CharacterHandler.cs | **behoben**: Migration V005 erweitert den Schlüssel um isDuty/isSpecialDuty (keine Daten verändert). |
| DB-11 | Mittel | offen, **Export nötig** | `item_list` im Dump endet bei ID 321; der Code verwendet Items bis 376 (Staatswaffen 322–363, Beamten-Verbandskasten 365, Beamten-Reparaturkasten 366, 371–376 u. a. Beweismittel 375). Ohne diese Zeilen sind die Items im Inventar unsichtbar, und Fraktionslager-Einträge scheitern am Fremdschlüssel. | Dump vs. Code | Betreiber bestätigt (11.12.2026): die Items bis 376 gibt es live. Weder islandv_gameserver noch islandv_rageNEW.sql enthalten sie → Export der `item_list` vom Live-Server einspielen (vor dem Einspielen sichern). |
| SEC-29 | Hoch | bestätigt | inventory_packgun: Zivil- und Staatsversion derselben Waffe (Carbine Rifle, Pumpshotgun, Sniper, SMG, Assault SMG, Bullpup, Carbine MK2, Heavy Pistol, Taschenlampe) stehen als aufeinanderfolgende if-Blöcke ohne else. Da `CurrentWeapon` erst mit dem nächsten Sync wechselt, konnte ein Einpacken beide Items samt Magazinen erzeugen (Dupe). | InventoryEvent.cs | **behoben**: eine Zuordnung je Waffe; im Dienst Staatsversion, sonst zivil. Munition kommt vom Server-Stand statt vom Client. |
| SEC-30 | Mittel | bestätigt | inventory_removeGuns prüft keine Entfernung: Waffen ließen sich von jeder gefesselten Person auf der Karte beschlagnahmen. | InventoryEvent.cs | **behoben**: höchstens 3 m. |
| SEC-31 | Mittel | bestätigt | Munition: PlayerSwitchWeapon übernahm den Client-Wert bis 50 Schuss über dem Server-Stand – je Wechsel bis zu 50 Schuss gratis. | PlayerSwitchWeapon.cs | **behoben**: Client-Meldungen können den Stand nur senken; Bann bei mehr als +50 bleibt. |
| BUG-36 | Niedrig | bestätigt | Pumpshotgun einpacken: Prüfung „Munition / 8“, Menge aber „/ 30“ – aus 16–29 Schuss wurden 0 Magazine. | InventoryEvent.cs | **behoben**: Magazin = 8 (wie Item 36). |
| BUG-37 | Niedrig | bestätigt | Einpacken prüfte „Bullpup_mk2“ – diesen Waffennamen gibt es nicht, die Staatsversion (Item 327) wurde nie erzeugt. | InventoryEvent.cs | **behoben**: Bullpuprifle_mk2. |
| OPEN-W1 | – | entschieden | Combat MG ist eine verbotene Waffe (Bann außer Adminlevel 7/8), hat aber ein Staats-Einpack-Item (336). Übernommen wie im Bestand. | PlayerSwitchWeapon.cs, InventoryEvent.cs | **Entscheidung Betreiber (11.12.2026):** für Beamte im Dienst (Fraktion 1–10) erlaubt, sonst weiter Bann. Umgesetzt (`isOfficerOnDuty`). |
| BUG-38 | Info | bestätigt | Die Server-Schadensauswertung (PlayerOutgoingDamageEvents dmg_outgoingDamage, PlayerMeleeEvents melee_hit, WeaponDamage-Tabelle, Paintball-/Halloween-/SMG-Knockdown-Zweige, ~750 Zeilen) wird von keinem Client aufgerufen – toter Code. Wirksam war nur der Client-Handler (35 % jedes Spielertreffers, Rüstung zuerst, Stun Gun nativ, Feuerwerk blockiert). | PlayerOutgoingDamageEvents.cs, PlayerMeleeEvents.cs, weapons/damageHandler | **Portiert wurde das wirksame Verhalten** (`weapons/damage.ts`, Server-Event weaponDamageEvent). Paintball-, Zombie- und SMG-Knockdown-Abläufe werden mit ihren Systemen (PLY-02 Tod, Events) über `lastHitOf` angebunden, nicht aus dem toten Code. global.adminGodMode wurde nie gesetzt – nicht übernommen. |
| SEC-32 | Mittel | bestätigt | Schaden wurde vollständig vom Angreifer-Client bestimmt; Treffer mit beliebigen (auch nie erhaltenen) Waffen zählten. | weapons/damageHandler | **behoben**: Server bricht jeden Spielertreffer ab, verwirft Treffer mit nicht besessener Waffe (Anticheat-Log) und schickt dem Opfer 35 % des Wertes. |
| SEC-33 | Niedrig | bestätigt | ammo_minigame_result(true) war jederzeit aufrufbar – Auswertung ohne Minigame und ohne Auswertungsstelle. | AmmunitionEvaluationEvent.cs | **behoben**: Ergebnis wird nur nach einem vom Server gestarteten Minigame angenommen (requireExpectation, 10 min). |
| SEC-34 | Mittel | bestätigt | Tod: RAGE meldete PlayerDeath mit Täter und Grund vom Client-Spiel. Ein Client könnte unter FiveM Tod, Täter und Waffe frei melden (falscher Täter im Log, falsche Munitionsspur, kürzere Todeszeit). | ServerEvent/PlayerDeath.cs | **behoben**: Server nimmt die Meldung nur an, wenn der Ped laut OneSync tot ist; Täter und Waffe aus dem eigenen Trefferprotokoll, die Client-Ursache nur ohne Spielertreffer (Sturz, Wasser). |
| SEC-35 | Mittel | bestätigt | death_environmentResult übernahm beliebige Koordinaten als Todesposition – der sekündliche Todes-Tick teleportierte den Spieler dorthin (Teleport per Event). | PlayerDeath.cs | **behoben**: nur bis 15 m seitlich und nicht höher als 2 m über der Todesposition. |
| BUG-39 | Niedrig | bestätigt | respawnCharacter setzte mit Krankenversicherung Hunger/Durst auf 20, überschrieb beides ein paar Zeilen später für alle wieder mit 100. | CharacterHandler.cs | **Entscheidung Betreiber (11.12.2026):** Leben voll, Weste 0; Essen/Trinken mit Versicherung 50 %, ohne 10 %. Umgesetzt. |
| BUG-40 | Mittel | bestätigt | /sfi (SetFraction.cs) schrieb in die Spalte `fraction_id`, die Tabelle heißt `fractionID` – Fraktionspunkte ließen sich nie anlegen. | Command/Admin/SetFraction.cs | **behoben** (Spaltenname); vom SQL-Abgleich gefunden. |
| BUG-41 | Niedrig | bestätigt | Beim Krankenhaus-Respawn wurde nur ein Notruf des Spielers entfernt (der zuletzt gefundene), bei der Behandlung alle. | CharacterHandler.respawnCharacter | **behoben**: beide entfernen alle Notrufe der Nummer. |
| OPEN-D1 | – | entschieden | Munitionsspur (AmmunitionDropHandler) entstand nur bei Kills durch Fraktion 2/3/6/7. | PlayerDeath.cs | **Entscheidung Betreiber (11.12.2026):** bei jedem Kill eines Spielers in der normalen Welt (Täter und Opfer in Dimension 0, keine Event-Sonderfälle). Umgesetzt. |
| SEC-28 | Mittel | bestätigt | inventory_giveItem prüft keine Entfernung zum Empfänger: Items ließen sich an jede Account-ID auf der Karte geben. | InventoryEvent.cs | **behoben**: höchstens 3 m, gleiche Dimension, nicht an sich selbst. |
| BUG-34 | Niedrig | bestätigt | Verbandskasten (1, 365) und Westen (10, 201) prüfen „duty || !dead || !policeCuffed || cuffed“. Gemeint war vermutlich „nicht tot und nicht gefesselt“; so gesperrt ist nur, wer tot, polizeilich gefesselt, außer Dienst und nicht normal gefesselt ist. | ItemConsumable.cs | **behoben** (nach erkennbarer Absicht): nur lebend, nicht gefesselt, nicht polizeilich gefesselt. |
| BUG-33 | Niedrig | bestätigt (SQL-Prüfung) | /createShop schrieb die Pflichtspalte `shop.description` (NOT NULL, ohne Standard) nicht – das INSERT scheiterte im Bestand immer. | CreateShop.cs | **behoben**: optionales 2. Argument (Ort), sonst Name. |
| SEC-26 | Mittel | bestätigt | Bau-Befehle bauten Namen ungeprüft in SQL ein (SQL-Injection, nur Testserver ab Level 7). | Command/Admin/*.cs | **behoben**: parametrisierte Abfragen. |
| BUG-31 | Niedrig | bestätigt (Port) | Der Login-Bildschirm konnte nach einem schon abgeschlossenen Login noch Bucket und Unsichtbarkeit setzen. | auth/login.ts | **behoben**: Abbruch nach den `await`s, wenn eingeloggt oder getrennt. |
| BUG-26 | Niedrig | bestätigt | /ajail und /cpjail übernahmen den Grund kleingeschrieben (`ToLower` auf die ganze Nachricht). | ChatEvent.cs:712 | **verbessert**: Der Grund behält die Originalschreibweise. |
| BUG-16 | Mittel | bestätigt | `CharacterSkin.load` startet fünf `async void`-Abfragen und wendet den Skin sofort an (Wettlauf). Der Skin wird dadurch teils mit Standardwerten angezeigt. | Handler/Characters/CharacterSkin.cs | **behoben**: Der Skin wird erst nach allen Abfragen angewendet. |

## 7. Sofortmaßnahmen unabhängig von der Migration (Empfehlung)

1. Discord-Webhooks, RapidAPI-Schlüssel, DB-Passwort und TeamSpeak-Passwort **erneuern**, da sie in den Repositories stehen.
2. SEC-01 bis SEC-05 im laufenden RageMP-Server kurzfristig absichern (Betrag > 0 und endlich, Preis serverseitig).
3. Logs auf auffällige negative Überweisungen prüfen (`log_money` u.a.).

Ich nehme ohne deine Zustimmung keine dieser Änderungen am RageMP-Projekt vor.
