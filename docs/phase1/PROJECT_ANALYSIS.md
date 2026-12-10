# PROJECT_ANALYSIS – Gesamtanalyse des RageMP-Projekts

> Projekt: IslandV (RageMP → FiveM) · Phase 1 – Analyse · Stand: 11.12.2026  
> Erstellt durch statische Analyse des Quellcodes und des SQL-Dumps. Es wurden **keine Projektdateien verändert**.

> **Nachtrag Phase 2 (11.12.2026):** Die offenen Fragen sind entschieden – Server und Client werden in **TypeScript** umgesetzt (nicht C#), Voice über **pma-voice**, Login mit Benutzername + Passwort plus FiveM-Lizenz. Abweichende Empfehlungen in diesem Dokument sind durch `docs/phase2/DECISIONS.md` ersetzt.

## 1. Zusammenfassung

IslandV ist ein deutschsprachiger GTA-V-Roleplay-Server auf **RAGE Multiplayer** mit einem **C#-Backend** (GTANetworkAPI über das RAGEMP-Bootstrapper-Paket), einem **JavaScript-Client** (gebündelt mit Browserify/Babel) und einer **Vue-2-Oberfläche** im CEF-Browser. Daten liegen in **MySQL** (`islandv_gameserver`, zusätzlich eine zweite Datenbank `lspd` für ein externes Dienstblatt).

Das Projekt ist groß und eng verflochten: über 80.000 Zeilen C#, rund 700 Netzwerk-Events vom Client zum Server und ebenso viele in die Gegenrichtung, 188 Tabellen. Fast die gesamte Spiellogik läuft serverseitig in In-Memory-Objekten (`Var.cs`), die periodisch in die Datenbank geschrieben werden.

Die Analyse hat neben dem Funktionsumfang auch **mehrere kritische Sicherheitslücken** (u.a. negative Geldbeträge bei Überweisungen/Geldübergabe, Klartext-Zugangsdaten im Code), **Abweichungen zwischen Code und Datenbankschema** und **Events ohne Gegenstück** gefunden. Details stehen in `KNOWN_ISSUES.md`.

## 2. Umfang der Analyse

Gelesen und ausgewertet wurden alle Quelltexte der drei Teilprojekte sowie der SQL-Dump:

| Bereich | Ordner | Dateien | Zeilen | Technik |
|---|---|---|---|---|
| Backend (Server) | IslandV-Backend | 357 C#-Dateien | 80.555 | C# 9, netcoreapp3.1, GTANetworkAPI (RAGEMP-Bootstrapper 1.1.3) |
| Client | IslandV-Client | 141 JS-Dateien (ohne dist) | 9.066 | ES-Module, Browserify + Babel → dist/client.js |
| Frontend (CEF/UI) | IslandV-Frontend | 115 Vue-Dateien + 5 JS | 27.728 (Vue) | Vue 2.6, vue-cli 4.5, vue-onsenui, Bootstrap-CSS |
| Datenbank | islandv_rageNEW.sql | 1 Dump (2,0 MB) | – | MySQL 9.7.0 (laut Dump-Kopf), HeidiSQL-Export, 188 Tabellen |

Nicht ausgewertet wurden: `node_modules`, Build-Ausgaben (`bin`, `obj`, `dist` – außer als Abgleich), Git-Metadaten sowie binäre Assets (Bilder, Schriften). Der Ordner `IslandV-Frontend/smartphone-app` enthält nur leere `src/assets` und `src/components` sowie `node_modules` – dort ist kein Quellcode vorhanden.

Methodik: Die Event-, Datenbank- und API-Übersichten wurden mit Skripten direkt aus dem Quellcode extrahiert und anschließend stichprobenartig im Code nachgelesen. Automatisch erkannte Auffälligkeiten sind in den Dokumenten als **„Verdacht“** gekennzeichnet, im Code nachgelesene als **„bestätigt“**.

## 3. Ordner- und Dateistruktur

```
IslandVFiveM/
├── islandv_rageNEW.sql              SQL-Dump (Struktur + Stammdaten)
├── IslandV-Backend/                 C#-Serverressource (RAGE MP, meta.xml → IslandV.dll)
│   ├── Main.cs                      Einstieg: ResourceStart, DB-Konfiguration, Laden, Timer
│   ├── meta.xml                     RAGE-Ressourcen-Manifest inkl. TeamSpeak-Einstellungen
│   ├── migration_from_code_report.json  älterer automatischer Schema-Abgleich
│   └── src/
│       ├── Bridge/      Var.cs (globaler Zustand), YacaVoiceServer.cs
│       ├── Command/     Admin-Befehle über [Command]
│       ├── Handler/     Domänenobjekte (Character, Vehicle, House, Fraction, …) – 52 Bereiche
│       ├── Load/        Lader aus der DB + SaveThreads (alle Timer) + Backup
│       ├── Objects/     Hilfsklassen (MySQLHandler, Inventory, Items, Log, Discord, NativeUI …)
│       ├── RemoteEvent/ Client→Server-Events, nach Systemen gegliedert
│       └── ServerEvent/ RAGE-Lebenszyklus (Connect, Death, Disconnect, Vehicle Enter/Exit, Weapon)
├── IslandV-Client/                  Client-Package (client_packages)
│   ├── index.js → module/index.js   lädt alle Module
│   ├── module/      anticheat, attachment, cam, cpjail, doors, events, helicopterCamera, hud,
│   │                job, keybind, lightcontrol, noclip, ped, player, skycam, teamspeak,
│   │                vehicle, weaponDamage, window (Fensterbrücke, ein Modul je UI-Fenster)
│   ├── helicam/, weapons/
│   └── dist/client.js               gebündelte Auslieferung
└── IslandV-Frontend/                CEF-Oberfläche (wird als package://browser/index.html geladen)
    └── src/
        ├── App.vue, main.js
        ├── components/hud/      21 HUD-Komponenten + 5 Laptop-Basis-Apps
        ├── components/window/   52 Fenster (inkl. Container Window.vue), 21 Laptop-Apps, 14 Smartphone-Apps
        ├── style/, font/, assets/, externalJS/howler.min.js
```

## 4. Architektur des Bestandssystems

### 4.1 Kommunikationsfluss

```
 Vue-UI (CEF)  ──mp.trigger("name", …)──▶  Client-JS  ──mp.events.callRemote("name", …)──▶  C#-Server
     ▲                                         │  ▲                                              │
     │  browser.execute("components.X.show(…)")│  └──── mp.events.add("name") ◀── player.TriggerEvent("name", …)
     └─────────────────────────────────────────┘
```

* **UI → Client:** Vue-Komponenten rufen `mp.trigger(...)` auf (482 eindeutige Namen).
* **Client → UI:** Der Fenstermanager (`module/window/window.js`) führt JavaScript im Browser aus: `components.Windows.show(name, json)`, `components.<Name>.dismiss()`, `components.Hud.show/remove` (180 `execute`-Aufrufe im Client).
* **Client → Server:** `mp.events.callRemote` (452 eindeutige Namen), teils dynamisch (NativeUI-, YesNo-, Amount-, Payment- und Menü-Callbacks, bei denen der Server den Eventnamen vorgibt).
* **Server → Client:** `player.TriggerEvent` / `NAPI.ClientEvent.TriggerClientEvent*` (1.259 Aufrufe, 254 eindeutige Namen).
* **Synchronisierte Zustände:** 55 Shared-Data-Schlüssel (`SetSharedData`), Client liest sie per `getVariable` bzw. `addDataHandler`.

### 4.2 Server

* Einstieg `Main.OnResourceStart`: liest `mysql_config.json` (wird beim ersten Start mit Standardwerten erzeugt), löscht alte Logs, lädt rund 60 Datenbereiche in Dictionaries in `Var.cs`, startet 33 der 39 Timer-Methoden aus `SaveThreads.cs` (die übrigen werden intern verkettet oder sind leer), startet ein Datenbank-Backup alle 4 Stunden, setzt DEFCON nach Uhrzeit und verriegelt alle Türen.
* **Zustandsmodell:** Ein globaler statischer Zustand (`Var.character`, `Var.vehicles`, `Var.house`, … – 152 statische Felder). Spieler werden über die Account-ID als Schlüssel geführt (`Account.getAccountID(player)`).
* **Persistenz:** Spieler werden alle 10 s, gefahrene Fahrzeuge alle 5 s gespeichert; viele Änderungen werden zusätzlich sofort per `MySQLHandler.ExecuteAsync` geschrieben. SQL wird fast überall als String zusammengesetzt (895 SQL-Strings, nur 25 parametrisierte Parameter).
* **Nebenläufigkeit:** Timer laufen als rekursives `NAPI.Task.Run(..., delay)` auf dem Hauptthread; DB-Logs gehen über einen eigenen Hintergrundthread (`AsyncThread`).
* **Rechte:** `account.adminLevel` 0–8 (Spieler, Gamedesign, Einreisebeamter, Supporter, Moderator, Administrator, Superadministrator, Manager, Projektleiter) plus Flags wie „TeamVer“; Fraktionsränge über `fracRank`.

### 4.3 Client

* Ein einziges Bundle; Module registrieren Events, Keybinds (63), Render-Handler (14 Stück, u.a. Anticheat, Fahrzeug-Sync, Helikamera, Noclip, Tragen) und Intervalle (u.a. Voice-Sync alle 400 ms).
* Ein CEF-Browser für alle Fenster und HUDs; ein zweiter, leerer Browser wird für die TeamSpeak-Anbindung genutzt (`http://localhost:15555/...`).
* Laptop-Berechtigungen (welche Tabs sichtbar sind) werden **clientseitig** in `laptopPermissions.js` berechnet.

### 4.4 Frontend

* Vue 2 mit einem eigenen Komponentenregister (`components.js`): jede Komponente registriert sich global unter ihrem Namen, damit der Client sie per `browser.execute` ansprechen kann.
* `Window.vue` zeigt immer genau ein Fenster an, `Hud.vue` beliebig viele HUD-Elemente.
* Lokale Design-Vorschau (`DesignPreview.vue`) bei `?design=1` oder auf `localhost`.
* Build: `npm run build` (vue-cli 4.5, Node 16.6.1 laut `install.txt`, `--openssl-legacy-provider`).

## 5. Laufzeitablauf eines Spielers (vereinfacht)

1. **Verbinden** (`PlayerConnected`): Prüfung `allowConnect`, Social-Club-Name/-ID-Bindung an den Account, Zeitbann/Bann → sonst Kick.
2. **Login-Fenster** (`window_show Login`) → `login_sendInformation(password)`: Account wird über den **RAGE-Spielernamen** (`player.Name`) gefunden, Passwort als **SHA1** verglichen.
3. **Charakterauswahl** (`CharSelect`) → `login_select` → Charakter laden (`CharacterHandler`), Kleidung/Skin, Inventar, Fraktion, Gefängnis-/Checkpoint-Status, Spawn.
4. **Spielbetrieb:** Interaktionen über Keybinds (`press_*`), X-Menü, NativeUI-Menüs, Fenster; Speichern per Timer.
5. **Tod:** eigener Deathscreen und Respawn-Fluss über `respawnCharacter()`. Achtung: Der Kommentar in `Main.cs` sagt, der RAGE-Auto-Respawn solle **aus** sein, der Code setzt ihn aber auf `true` (siehe KNOWN_ISSUES).
6. **Trennen** (`PlayerDisconnected`): Speichern und Aufräumen (u.a. Voice).

## 6. Kennzahlen

| Kennzahl | Wert |
|---|---|
| Systeme im Funktionsinventar | 51 |
| Server-Events (RemoteEvent-Registrierungen) | 717 (716 eindeutig, 1 doppelt registriert) |
| Server-Lebenszyklus-Events (ServerEvent) | 11 (inkl. ResourceStart in Main.cs) |
| Admin-Befehle per [Command] | 43 |
| Chat-Befehle in ChatEvent.cs | 97 |
| Server→Client-Events (eindeutige Namen) | 254 |
| Client-Eventhandler (eindeutige Namen) | 695 |
| Client→Server-Aufrufe (eindeutige Namen) | 452 |
| UI→Client-Trigger (eindeutige Namen) | 482 |
| Tastenbelegungen (mp.keys.bind) | 63 |
| Render-Handler (pro Frame) | 14 |
| Timer-Methoden in SaveThreads.cs (davon beim Start aufgerufen) | 39 (33) |
| Shared-Data-Schlüssel | 55 |
| Datenbanktabellen / Spalten / Fremdschlüssel | 188 / 1.373 / 86 |
| Tabellen ohne Primärschlüssel | 73 |
| Datensätze im Dump (ca.) | 38.560 (v.a. Stammdaten: Kleidung, Häuser, Fahrzeuge, Türen) |
| UI-Fenster / HUD-Elemente / Laptop-Apps / Smartphone-Apps | 52 (inkl. Container) / 21 (+5 Laptop-Basis-Apps) / 21 / 14 |

## 7. Wichtigste Erkenntnisse für die Migration

1. **Technologie bleibt grundsätzlich übertragbar.** FiveM unterstützt C# (Mono-basiert), JavaScript und Lua serverseitig und NUI mit beliebigen Web-Frameworks. Das Vue-Frontend kann weitgehend wiederverwendet werden; die Brücke `mp.trigger`/`browser.execute` muss auf NUI (`SendNUIMessage`/`RegisterNUICallback`) umgestellt werden.
2. **Das C#-Backend ist eng an GTANetworkAPI gebunden** (Player-/Vehicle-Objekte, `NAPI.*`, `SetSharedData`, `Dimension`, `[RemoteEvent]`). Rund 1.200 `TriggerEvent`-Aufrufe, 784 Positionszugriffe, 212 Shared-Data-Setzungen und 300 `NAPI.Task.Run` müssen auf FiveM-Äquivalente abgebildet werden. Ein Kompatibilitäts-Adapter (eigene Player/Vehicle-Wrapper) kann den Umbau deutlich verkleinern – das ist eine Architekturentscheidung für Phase 2.
3. **Spieleridentität muss neu gelöst werden.** RAGE liefert Spielername (= Account-Username) und Social-Club-Daten; FiveM liefert stattdessen Identifier wie `license`/`license2`, `discord`, `fivem` und Hardware-Tokens. Login, Bann und Social-Club-Bindung hängen davon ab.
4. **Voice ist unklar.** Der Client spricht ein TeamSpeak-Plugin über `localhost:15555` an, der Server enthält eine aktive YaCA-Voice-Implementierung, deren Client-Gegenstück im Repository fehlt. FiveM nutzt standardmäßig Mumble.
5. **Sicherheit:** Mehrere Geld-Events akzeptieren negative oder vom Client vorgegebene Beträge, Zugangsdaten stehen im Code, Passwörter sind ungesalzen SHA1. Diese Punkte sollten unabhängig von der Migration behoben werden; bei der Portierung werden sie nicht 1:1 übernommen, sondern mit serverseitiger Validierung (ohne Funktionsverlust).
6. **Datenbank und Code sind nicht vollständig synchron** (z.B. `fraction_laboratory`, `character_weapons.isDuty`, `fraction_id` vs. `fractionID`). Vor der Migration muss geklärt werden, welcher Stand der Live-Datenbank entspricht.

## 8. Offene Fragen an dich

Diese Punkte lassen sich aus dem Code nicht eindeutig beantworten und beeinflussen Phase 2:

1. **Server-Sprache in FiveM:** C# beibehalten (geringerer Umschreibaufwand, aber Mono-Einschränkungen und ältere Bibliotheksversionen) oder Wechsel zu JavaScript/TypeScript (eine Sprache für Server, Client und UI)?
2. **Framework:** Eigenständig (wie bisher, eigene Logik) oder Anbindung an ein FiveM-Framework (ESX/QBCore/ox_core)? Die Bestandslogik spricht für „eigenständig“.
3. **Identität/Login:** Soll es weiterhin Benutzername + Passwort geben, oder Anmeldung über FiveM-Identifier (z.B. Rockstar-Lizenz + Discord) mit Übernahme der bestehenden Accounts?
4. **Voice:** Welches System ist live – TeamSpeak-Plugin oder YaCA? Ziel in FiveM: pma-voice (Mumble), YaCA für FiveM oder TeamSpeak-Lösung?
5. **Datenbank-Stand:** Ist `islandv_rageNEW.sql` der aktuelle Live-Stand (inkl. Struktur), und gibt es die Datenbank `lspd` (Dienstblatt-Sync) als eigenes Schema, das wir bekommen können?
6. **Main.cs, meta.xml und dist/client.js** wurden heute (11.12.2026) zuletzt geändert, alle übrigen Quellen deutlich früher. Waren das bewusste Änderungen, und ist der Arbeitsstand in den Git-Repositories vollständig committet?
7. **Externe Systeme:** Gehören `acp.islandv.de` (Admin-Panel) und `lifeinvader.islandv.de` zum Migrationsumfang, oder bleiben sie unverändert und greifen nur auf dieselbe Datenbank zu?

Querverweise: `FEATURE_INVENTORY.md` (Systeme), `EVENT_MAPPING.md` (alle Events), `DATABASE_ANALYSIS.md` (Schema), `DEPENDENCY_ANALYSIS.md` (Abhängigkeiten und API-Abbildung), `MIGRATION_PLAN.md` (Vorgehen), `KNOWN_ISSUES.md` (Fehler und Risiken).
