# DEPENDENCY_ANALYSIS – Abhängigkeiten und Plattform-APIs

> Projekt: IslandV (RageMP → FiveM) · Phase 1 – Analyse · Stand: 11.12.2026  
> Erstellt durch statische Analyse des Quellcodes und des SQL-Dumps. Es wurden **keine Projektdateien verändert**.

> **Nachtrag Phase 2 (11.12.2026):** Die offenen Fragen sind entschieden – Server und Client werden in **TypeScript** umgesetzt (nicht C#), Voice über **pma-voice**, Login mit Benutzername + Passwort plus FiveM-Lizenz. Abweichende Empfehlungen in diesem Dokument sind durch `docs/phase2/DECISIONS.md` ersetzt.

## 1. Laufzeit- und Build-Umgebung (Bestand)

| Teil | Umgebung | Quelle |
|---|---|---|
| Server | RAGE MP C#-Ressource, `netcoreapp3.1`, C# 9 (`LangVersion 9.0`), Einstieg `IslandV.dll` über `meta.xml` | IslandV.csproj, meta.xml |
| Server-Bridge | `RAGEMP-Bootstrapper` 1.1.3 (NuGet) + lokale `Bootstrapper.dll` aus `..\..\islandv-serverside\` (nicht im Projektordner) | IslandV.csproj |
| Client | Node 16.6.1 (laut install.txt), gulp 4, browserify 17, babelify 10 + `babel-preset-env` → `dist/client.js` (unminifiziert) | IslandV-Client/package.json, gulpfile.js |
| Frontend | Vue 2.6 (`^2.6.12`), @vue/cli 4.5, node-sass 4.14, `--openssl-legacy-provider`; Ausgabe `dist/` (index.html, js, css, img, fonts) | IslandV-Frontend/package.json |
| Datenbank | MySQL Server 9.x (Dump-Kopf: 9.7.0; Backup-Pfad im Code: MySQL Server 9.4), Treiber MySql.Data 8.0.32.1 | Dump, MySQLHandler.cs |
| Betriebssystem | Windows (Pfade `C:\Program Files\MySQL…`, `.\db_errors.log`, launchSettings `C:\Users\Mki\Desktop\CompiledServerCode`) | Code |

## 2. Server-Pakete (NuGet, aufgelöst laut IslandV.deps.json)

| Paket | Version | Verwendung im Code | Bewertung für FiveM |
|---|---|---|---|
| RAGEMP-Bootstrapper / GTANetworkAPI | 1.1.3 | überall (`NAPI.*`, `Player`, `Vehicle`, `[RemoteEvent]`, `Script`) | **entfällt** – wird durch CitizenFX-API ersetzt |
| MySql.Data | 8.0.32.1 | MySQLHandler und 110 Dateien mit eigenem `MySqlConnection`/`MySqlDataReader` | unter FiveM-Mono zu prüfen; Alternativen: MySqlConnector (netstandard2.0) oder oxmysql (Lua/JS-Ressource, aus C# per Export) |
| Newtonsoft.Json | 12.0.1 | JSON für UI-Daten, Konfiguration | weiter nutzbar (netstandard2.0) |
| Google.Protobuf, K4os.*, BouncyCastle | transitiv | Abhängigkeiten von MySql.Data | entfallen mit Treiberwechsel ggf. |
| System.Configuration.ConfigurationManager, System.Drawing.Common, System.Management, System.Security.Permissions | 9.0.10 | im Quellcode **nicht** verwendet | entfallen |

## 3. Client- und Frontend-Pakete (npm)

| Paket | Version | Teil | verwendet | Bewertung |
|---|---|---|---|---|
| gulp, browserify, babelify, @babel/core, babel-preset-env, vinyl-source-stream, gulp-uglify | siehe package.json | Client-Build | ja (Build) | durch moderneren Bundler (esbuild/webpack/vite) ersetzbar; FiveM lädt Client-JS direkt |
| babel-core 6 / babel-preset-env 1.7 | veraltet | Client-Build | ja | Babel 6 ist veraltet |
| vue | ^2.6.12 | UI | ja | Vue 2 ist seit Ende 2023 ohne offizielle Updates – funktioniert in NUI weiter; Upgrade auf Vue 3 optional und separat |
| vue-dragscroll | ^3.0.1 | UI | ja (14 Importe) | weiter nutzbar |
| vue-onsenui / onsenui | ^2.6.4 / ^2.11.2 | UI | eingebunden in App.vue, kaum genutzt (1 Fundstelle) | prüfen, ob entbehrlich |
| vue-class-component | ^7.2.5 | UI | App.vue (`export default class App extends Vue`) | weiter nutzbar |
| unirest | ^0.6.0 | UI | nicht verwendet | entfällt |
| request (Node-Modul) | – | Browser.vue (`require('request')`) | ja (Laptop-Browser, Finanz-API) | im Browser-Kontext nicht lauffähig; durch `fetch` ersetzen |
| howler.min.js | eingebettet | Sound.vue | ja | weiter nutzbar in NUI |
| node-sass 4 / sass-loader 10 | Dev | UI-Build | ja | node-sass 4 läuft nur mit alten Node-Versionen → auf `sass` (Dart Sass) umstellen |
| eslint 7, babel-eslint | Dev | UI | Lint | unkritisch |

## 4. Externe Dienste und Schnittstellen

| Dienst | Fundstelle | Zweck | Hinweis |
|---|---|---|---|
| Discord-Webhooks (7 Stellen, 4 verschiedene Webhooks) | Objects/Discord.cs | Restart-, Anticheat- und Ereignis-Meldungen | Token liegen im Klartext im Code → in Konfiguration auslagern und Webhooks erneuern |
| TeamSpeak-Client-Plugin (`http://localhost:15555/custom_players2/...`) | client/module/teamspeak/index.js | Ingame-Voice über TS3 | FiveM: anderes Voice-System nötig oder TS-Lösung neu anbinden |
| TeamSpeak-Server (ServerUniqueIdentifier, Channel-IDs, Channel-Passwort) | meta.xml | Voice-Konfiguration | Passwort im Klartext |
| YaCA Voice (Server-Klasse YacaVoiceServer) | Bridge/YacaVoiceServer.cs | Voice-Bereiche, Funk, Telefon | Client-Seite fehlt im Repo |
| Visual Crossing Weather API | Objects/Weather.cs (auskommentiert) | echtes Wetter | derzeit inaktiv |
| RapidAPI Finanzdaten | ui/hud/LaptopApps/Browser.vue | Börsenkurse im Laptop-Browser | API-Key im Frontend im Klartext |
| acp.islandv.de | Code-Verweis | Admin-Control-Panel | teilt vermutlich die DB (acp_*-Tabellen) |
| lifeinvader.islandv.de | Code-Verweis | Lifeinvader-Website | teilt vermutlich die DB |
| MySQL-Schema `lspd` | Objects/LspdDienstblattSync.cs | Dienstblatt-Synchronisation | nicht im Dump |
| mysqldump | Load/DatabaseBackup.cs | Backup alle 4 h | Pfad konfigurierbar, Passwort per Umgebungsvariable (gut) |

## 5. Nutzung der RAGE-MP-Server-API (C#) und FiveM-Gegenstücke

| RAGE-API (Bestand) | Vorkommen | FiveM-Gegenstück | Anmerkung |
|---|---|---|---|
| `player.TriggerEvent(...)` | 1190 | `TriggerClientEvent(name, playerId, ...)` / C#: `player.TriggerEvent` (CitizenFX `Player`) | Signatur ähnlich |
| `.Position` (Player/Vehicle) | 784 | `GetEntityCoords(GetPlayerPed(src))` / `SetEntityCoords` | Server kennt Positionen unter OneSync |
| `NAPI.Task.Run(fn, delay)` | 300 | C#: `await BaseScript.Delay()` / `Tick`; JS: `setTimeout` | Hauptthread-Bindung beachten |
| `.Name` | 240 | `GetPlayerName(src)` | Name ist in FiveM frei wählbar und **kein** Account-Schlüssel mehr |
| `.CurrentWeapon` | 230 | `GetSelectedPedWeapon(ped)` |  |
| `SetSharedData` / `GetSharedData` | 287 | State Bags | siehe EVENT_MAPPING Abschnitt 9 |
| `SetClothes` / `SetAccessories` | 164 | `SetPedComponentVariation` / `SetPedPropIndex` (Server-RPC oder Client) |  |
| `GetWeaponAmmo` / `GiveWeapon` / `RemoveAllWeapons` / `SetWeaponAmmo` | 188 | `GetPedAmmoByType`(Client), `GiveWeaponToPed`, `RemoveAllPedWeapons`, `SetPedAmmo` | Munitionsstand serverseitig nur eingeschränkt lesbar |
| `.Health` / `.Armor` | 153 | `GetEntityHealth`/`SetEntityHealth`, `GetPedArmour`/`SetPedArmour` |  |
| `.Rotation` / `Heading` | 94 | `GetEntityRotation` / `GetEntityHeading` |  |
| `.Vehicle` / `IsInVehicle` / `VehicleSeat` / `SetIntoVehicle` | 275 | `GetVehiclePedIsIn`, `TaskWarpPedIntoVehicle` / `SetPedIntoVehicle` |  |
| `GetData`/`SetData`/`HasData`/`ResetData` | 170 | eigene serverseitige Dictionaries (kein Netz-Sync nötig) |  |
| `.Dimension` | 80 | Routing Buckets: `SetPlayerRoutingBucket`, `SetEntityRoutingBucket` | Haus-/Labor-/Gefängnis-/Paintball-Dimensionen |
| `NAPI.Pools.GetAllPlayers` / `GetAllVehicles` | 107 | `GetPlayers()` / `GetAllVehicles()` |  |
| `NAPI.Blip.CreateBlip` | 32 | clientseitig `AddBlipForCoord` (Server verteilt Daten) | FiveM hat keine globalen Server-Blips |
| `NAPI.Object.CreateObject` | 32 | `CreateObjectNoOffset` (Server-Setter) oder clientseitig |  |
| `NAPI.Vehicle.CreateVehicle` | 13 | `CreateVehicleServerSetter` | Initialisierung per State Bag |
| `NAPI.Marker.CreateMarker` | 7 | clientseitig `DrawMarker` im Tick |  |
| `NAPI.Ped.CreatePed` | 1 | `CreatePed` (Server) oder clientseitig |  |
| `NAPI.World.RequestIpl` / `RemoveIpl` | 7 | clientseitig `RequestIpl`/`RemoveIpl` |  |
| `NAPI.World.SetWeather` | 4 | GlobalState + Client `SetWeatherTypeNowPersist` |  |
| `player.Kick` / `KickSilent` | 22 | `DropPlayer(src, reason)` |  |
| `SocialClubName` / `SocialClubId` / `Serial` | 4 | `GetPlayerIdentifier`/`GetPlayerToken` | andere Identifikationslogik |
| `[ServerEvent(Event.*)]` | 11 | siehe EVENT_MAPPING Abschnitt 7 |  |
| `[Command]` | 43 | `RegisterCommand` (mit eigener Rechteprüfung) |  |
| `NAPI.Resource.GetSetting` | 4 | `GetConvar` (server.cfg) | meta.xml-Settings → Convars |

Die Vorkommen sind Zählungen über den gesamten Server-Code (einige Zeilen werden mehrfach gezählt, wenn mehrere Muster zutreffen).

## 6. Nutzung der RAGE-MP-Client-API (JS) und FiveM-Gegenstücke

| RAGE-API (Bestand) | Vorkommen | FiveM-Gegenstück |
|---|---|---|
| `mp.events.add` | 737 | `RegisterNetEvent`/`onNet`, lokal `AddEventHandler`/`on` |
| `mp.events.callRemote` | 503 | `TriggerServerEvent` |
| `mp.players.local` | 414 | `PlayerPedId()` / `PlayerId()` |
| `mp.game.controls.*` | 162 | `DisableControlAction`, `IsControlJustPressed` usw. (gleiche Natives, andere Schreibweise) |
| `mp.keys.bind` / `mp.keys.isDown` | 72 | `RegisterKeyMapping` + `RegisterCommand` |
| `mp.game.invoke('0x…')` | 52 | `Citizen.invokeNative('0x…', …)` bzw. benannte Native |
| `mp.game.graphics/ui/streaming/interior/gameplay/player/cam/…` | ~200 | gleichnamige GTA-Natives (FiveM-Namensschema) |
| `mp.gui.cursor.show` | 21 | `SetNuiFocus` |
| `mp.gui.chat.push` | 12 | eigener NUI-Chat oder `chat:addMessage` |
| `mp.browsers.new` / `browser.execute` | 3 | NUI (`ui_page`, `SendNUIMessage`) |
| `mp.cameras.new` | 9 | `CreateCam` |
| `mp.blips.new` / `mp.checkpoints.new` / `mp.objects.new` / `mp.peds.new` | 9 | `AddBlipForCoord`, eigene Checkpoints (`DrawMarker` + Distanz), `CreateObject`, `CreatePed` |
| `mp.raycasting.testPointToPoint` | 3 | `StartShapeTestRay` + `GetShapeTestResult` |
| `mp.vehicles.forEachInRange` / `mp.players.forEach…` | 15 | `GetGamePool('CVehicle')`, `GetActivePlayers()` |
| `getVariable` / `addDataHandler` | 40 Schlüssel / 3 | State Bags / `AddStateBagChangeHandler` |
| `mp.discord.update` | 2 | `SetDiscordAppId` / `SetRichPresence` |
| `mp.nametags.enabled` | 1 | eigene Namensanzeige (keine Standard-Nametags in FiveM) |
| `mp.console.logInfo` | 20 | `console.log` / `print` |

## 7. Technologieentscheidung (vorbereitet für Phase 2)

Der Auftrag lautet, vorhandene Technologien zu behalten, wenn sie sinnvoll übertragbar sind. Für den Server gibt es zwei realistische Wege:

| Kriterium | C# auf FiveM | JavaScript/TypeScript auf FiveM |
|---|---|---|
| Wiederverwendung der Geschäftslogik | hoch (Klassen, Algorithmen bleiben C#) | gering (Neuschreiben von ~80.000 Zeilen) |
| Laufzeit | Mono-basiert, ältere .NET-Profile; neue .NET-Laufzeit für FiveM ist in Arbeit | Node.js in FXServer, aktuelle Sprachfeatures |
| Bibliotheken | nur Versionen, die unter Mono laufen; MySql.Data/System.* müssen geprüft werden | npm-Ökosystem (Dateisystemzugriff sandboxed) |
| Einheitlichkeit | Server C#, Client weiter JS | eine Sprache für Server, Client und UI |
| Risiko | Kompatibilität der Treiber, Async-Verhalten | sehr hoher Umschreibaufwand, Gefahr von Logikverlust |

**Empfehlung aus der Analyse:** C# serverseitig beibehalten und die RAGE-API über eine dünne Adapterschicht (eigene `Player`-, `Vehicle`- und Event-Wrapper) auf CitizenFX abbilden; Client in JavaScript (wie bisher) und Vue-Frontend als NUI. Das minimiert Änderungen an der Geschäftslogik. Die endgültige Entscheidung treffen wir gemeinsam in Phase 2 – insbesondere nach einem Machbarkeitstest des MySQL-Treibers unter der FiveM-C#-Laufzeit.

Referenzen: Cfx.re-Dokumentation „Scripting in C#“ (https://docs.fivem.net/docs/scripting-manual/runtimes/csharp/), „Migrating from Other GTAV Multiplayer Platforms“ (https://docs.fivem.net/docs/scripting-manual/migrating-from-other-platforms/), „State bags“ (https://docs.fivem.net/docs/scripting-manual/networking/state-bags/), OneSync/Routing Buckets (https://docs.fivem.net/docs/scripting-reference/onesync/).
