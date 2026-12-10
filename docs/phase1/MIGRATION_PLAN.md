# MIGRATION_PLAN – Migrationsplan RageMP → FiveM

> Projekt: IslandV (RageMP → FiveM) · Phase 1 – Analyse · Stand: 11.12.2026  
> Erstellt durch statische Analyse des Quellcodes und des SQL-Dumps. Es wurden **keine Projektdateien verändert**.

> **Nachtrag Phase 2 (11.12.2026):** Die offenen Fragen sind entschieden – Server und Client werden in **TypeScript** umgesetzt (nicht C#), Voice über **pma-voice**, Login mit Benutzername + Passwort plus FiveM-Lizenz. Abweichende Empfehlungen in diesem Dokument sind durch `docs/phase2/DECISIONS.md` ersetzt.

## 1. Grundsätze

1. **Kein Funktionsverlust:** `FEATURE_INVENTORY.md` ist die Abnahmeliste. Ein System gilt erst als „Abgeschlossen“, wenn jede dort gelistete Datei, jedes Event und jede Tabelle abgebildet ist.
2. **Original bleibt unberührt:** Das RageMP-Projekt wird nur gelesen. Die FiveM-Version entsteht in einem **neuen, separaten Ordner und Git-Repository** (Vorschlag: `IslandVFiveM\IslandV-FiveM\`).
3. **Gleiches Verhalten, sichere Umsetzung:** Geschäftslogik wird übernommen; serverseitige Validierungen werden ergänzt, wo die Bestandslogik ausnutzbar ist (siehe `KNOWN_ISSUES.md`). Verhaltensänderungen nur nach Rücksprache.
4. **Eventnamen bleiben gleich** (1:1-Prüfbarkeit gegen `EVENT_MAPPING.md`).
5. **Datenbank bleibt erhalten:** nur additive, versionierte Migrationen nach vorherigem Backup.
6. **Ein System nach dem anderen**, abhängige Systeme nicht parallel; nach jedem System Commit + Bericht.

## 2. Vorgehen je System

Für jedes System aus dem Inventar:

1. Status → *Migration geplant*: Detailabgleich (Dateien, Events, Tabellen, UI) und Testfälle festlegen.
2. Status → *In Bearbeitung*: Server-, Client- und NUI-Teil portieren; Datenzugriffe parametrisiert.
3. Status → *Implementiert*: Build fehlerfrei, statische Prüfung, Unit-Tests der Logik, DB-Tests gegen Kopie.
4. Status → *Getestet*: Tests auf laufendem FiveM-Testserver (nur nach Durchführung so markiert).
5. Status → *Abgeschlossen*: Abgleich mit der Inventarliste, Bericht (Dateien, übernommene Funktionen, Verbesserungen, Tests, Fehler, offene Punkte, fehlende Abhängigkeiten).

## 3. Zielarchitektur (vorläufig – wird in Phase 2 festgelegt)

```
IslandV-FiveM/                       neues Git-Repository
├── server.cfg (Vorlage), docs/
├── resources/[islandv]/
│   ├── islandv-core/        Server (C# vorgeschlagen): DB-Schicht, Adapter (Player/Vehicle/Events/Timer),
│   │                        Geschäftslogik nach Systemen (aus src/ übernommen), Konfiguration über Convars
│   ├── islandv-client/      Client-Skripte (JS), Module wie bisher, Keymappings, NUI-Brücke
│   ├── islandv-ui/          Vue-App als NUI (Build-Ausgabe → html/), mp.trigger-Adapter
│   └── islandv-voice/       Voice-Anbindung (je nach Entscheidung)
└── database/migrations/     V001__…sql, V002__…sql (versioniert, additiv)
```

Kernidee **Adapterschicht:** Statt ~1.200 `TriggerEvent`-, ~800 Positions- und ~300 Timer-Aufrufe einzeln umzuschreiben, werden schlanke Klassen mit RAGE-ähnlicher Schnittstelle auf CitizenFX gebaut (z.B. `IvPlayer.TriggerEvent`, `.Position`, `.Dimension` → Routing Bucket). Die Geschäftslogik bleibt dadurch weitgehend wortgleich und prüfbar.

## 4. Reihenfolge (Wellen)

**Welle 1 – Fundament: Start, DB, Timer, NUI-Brücke, Identität/Login, Charakter, HUD, Chat, Keybinds, Admin-Basis:** UI-01 (NUI-/CEF-Brücke & Fenstermanager), CORE-01 (Serverstart & Initialisierung), CORE-02 (Datenbankschicht), CORE-03 (Timer / Hintergrundprozesse), AUTH-01 (Verbindung, Bann- & Social-Club-Prüfung), AUTH-02 (Login & Charakterauswahl), AUTH-03 (Charaktererstellung & Aussehen), PLY-01 (Charakter-Kern (CharacterHandler)), PLY-06 (Tastenbelegung (Keypress-Events)), PLY-07 (Chat & Befehle), PLY-08 (Benachrichtigungen, HUD & Ansagen), ADM-01 (Admin- & Teamwerkzeuge)

**Welle 2 – Spieler-Kern & Wirtschaft: Inventar, Geld, Zahlung, Shops, Tod, Waffen, Animationen, Menüs:** PLY-02 (Tod, Respawn & Krankenhaus), PLY-03 (Schaden, Waffen & Nahkampf), PLY-04 (Animationen, Laufstile, Zeigen, Tragen), PLY-05 (Interaktionsmenü (X-Menü) & Spielermenüs), ECO-01 (Bank, ATM & Geldübergabe), ECO-02 (Zahlungsauswahl & Payment), ECO-03 (Inventar & Items), ECO-04 (Shops, Händler & Ankauf)

**Welle 3 – Fahrzeuge: Kern, Garagen, Autohaus, Tuning, Schlüssel, Blitzer, Tankstellen/Öl:** ECO-07 (Ölpumpen & Tankstellen), VEH-01 (Fahrzeugkern), VEH-02 (Garagen & Abschleppen), VEH-03 (Autohaus & Export), VEH-04 (Tuning, Lackierung, Neon, Scheinwerfer, Kennzeichen, Waschanlage), VEH-05 (Fahrzeugschlüssel), VEH-06 (Blitzer), VEH-07 (Aus Fahrzeug werfen (Eject))

**Welle 4 – Welt: Häuser, Interiors, Türen, IPLs, Lager, Kleidung, Friseur, Tattoo, Wetter, Rathaus:** WRL-07 (Rathaus (Cityhall)), WRL-01 (Häuser, Interiors & Mieter), WRL-02 (Lager (Storage) & Spinde), WRL-03 (Türen, Jumppoints, IPLs, Map-Objekte, Blips, Peds), WRL-04 (Wetter, Zeit & DEFCON), WRL-05 (Kleidungsgeschäfte, Umkleiden, Friseur, Tattoo)

**Welle 5 – Kommunikation: Voice/Funk, Smartphone, Laptop:** PLY-09 (Sprachchat & Funk), PLY-10 (Smartphone), PLY-11 (Laptop (Fraktions- & Verwaltungs-Apps))

**Welle 6 – Fraktionen & Justiz: Fraktionen, Gangwar, Labor, Szenarien, Gefängnis, Helikamera:** FRA-01 (Fraktionen (Kern)), FRA-02 (Gangwar, Schutzgeld, Labor, Drogen), FRA-03 (Szenarien (Raubüberfälle)), FRA-04 (Justiz: Strafen, Zellen, Checkpoint-Gefängnis), FRA-05 (Polizei-/Heli-Kamera, Leitstelle, Civil Duty)

**Welle 7 – Nebensysteme: Business, Jobs/Farming/Fischen, Casino, Redeem, Paintball, Events, Boombox/Lifeinvader/Hochzeit/Taxi:** ECO-05 (Business-System), ECO-06 (Jobs, Farming & Fischen), ECO-08 (Casino), ECO-09 (Redeem-Codes & Geschenke), WRL-06 (Boombox, Lifeinvader, Hochzeit, Taxi), EVT-01 (Paintball), EVT-02 (Saison-/Event-Objekte & Training)

**Welle 8 – Sicherheit & Betrieb: serverseitiger Anticheat, Logging, Discord, Backup:** CORE-04 (Datenbank-Backup), ADM-02 (Anticheat & Logging)

**Welle 9 – Gesamtabgleich, Lasttest, Datenübernahme, Umstellung:** –

Begründung der Reihenfolge: Ohne DB-Schicht, Adapter, NUI-Brücke, Login und Charakter-Kern lässt sich kein anderes System testen. Inventar und Geld werden von fast allen späteren Systemen benutzt. Fahrzeuge und Welt hängen vom Charakter ab, Fraktionen von Laptop/Funk/Fahrzeugen.

## 5. Statusübersicht

| ID | System | Geplant in | Status |
|---|---|---|---|
| UI-01 | NUI-/CEF-Brücke & Fenstermanager | Welle 1 | Analysiert |
| WRL-07 | Rathaus (Cityhall) | Welle 4 | Analysiert |
| CORE-01 | Serverstart & Initialisierung | Welle 1 | Analysiert |
| CORE-02 | Datenbankschicht | Welle 1 | Analysiert |
| CORE-03 | Timer / Hintergrundprozesse | Welle 1 | Analysiert |
| CORE-04 | Datenbank-Backup | Welle 8 | Analysiert |
| AUTH-01 | Verbindung, Bann- & Social-Club-Prüfung | Welle 1 | Analysiert |
| AUTH-02 | Login & Charakterauswahl | Welle 1 | Analysiert |
| AUTH-03 | Charaktererstellung & Aussehen | Welle 1 | Analysiert |
| PLY-01 | Charakter-Kern (CharacterHandler) | Welle 1 | Analysiert |
| PLY-02 | Tod, Respawn & Krankenhaus | Welle 2 | Analysiert |
| PLY-03 | Schaden, Waffen & Nahkampf | Welle 2 | Analysiert |
| PLY-04 | Animationen, Laufstile, Zeigen, Tragen | Welle 2 | Analysiert |
| PLY-05 | Interaktionsmenü (X-Menü) & Spielermenüs | Welle 2 | Analysiert |
| PLY-06 | Tastenbelegung (Keypress-Events) | Welle 1 | Analysiert |
| PLY-07 | Chat & Befehle | Welle 1 | Analysiert |
| PLY-08 | Benachrichtigungen, HUD & Ansagen | Welle 1 | Analysiert |
| PLY-09 | Sprachchat & Funk | Welle 5 | Analysiert |
| PLY-10 | Smartphone | Welle 5 | Analysiert |
| PLY-11 | Laptop (Fraktions- & Verwaltungs-Apps) | Welle 5 | Analysiert |
| ECO-01 | Bank, ATM & Geldübergabe | Welle 2 | Analysiert |
| ECO-02 | Zahlungsauswahl & Payment | Welle 2 | Analysiert |
| ECO-03 | Inventar & Items | Welle 2 | Analysiert |
| ECO-04 | Shops, Händler & Ankauf | Welle 2 | Analysiert |
| ECO-05 | Business-System | Welle 7 | Analysiert |
| ECO-06 | Jobs, Farming & Fischen | Welle 7 | Analysiert |
| ECO-07 | Ölpumpen & Tankstellen | Welle 3 | Analysiert |
| ECO-08 | Casino | Welle 7 | Analysiert |
| ECO-09 | Redeem-Codes & Geschenke | Welle 7 | Analysiert |
| VEH-01 | Fahrzeugkern | Welle 3 | Analysiert |
| VEH-02 | Garagen & Abschleppen | Welle 3 | Analysiert |
| VEH-03 | Autohaus & Export | Welle 3 | Analysiert |
| VEH-04 | Tuning, Lackierung, Neon, Scheinwerfer, Kennzeichen, Waschanlage | Welle 3 | Analysiert |
| VEH-05 | Fahrzeugschlüssel | Welle 3 | Analysiert |
| VEH-06 | Blitzer | Welle 3 | Analysiert |
| VEH-07 | Aus Fahrzeug werfen (Eject) | Welle 3 | Analysiert |
| WRL-01 | Häuser, Interiors & Mieter | Welle 4 | Analysiert |
| WRL-02 | Lager (Storage) & Spinde | Welle 4 | Analysiert |
| WRL-03 | Türen, Jumppoints, IPLs, Map-Objekte, Blips, Peds | Welle 4 | Analysiert |
| WRL-04 | Wetter, Zeit & DEFCON | Welle 4 | Analysiert |
| WRL-05 | Kleidungsgeschäfte, Umkleiden, Friseur, Tattoo | Welle 4 | Analysiert |
| WRL-06 | Boombox, Lifeinvader, Hochzeit, Taxi | Welle 7 | Analysiert |
| FRA-01 | Fraktionen (Kern) | Welle 6 | Analysiert |
| FRA-02 | Gangwar, Schutzgeld, Labor, Drogen | Welle 6 | Analysiert |
| FRA-03 | Szenarien (Raubüberfälle) | Welle 6 | Analysiert |
| FRA-04 | Justiz: Strafen, Zellen, Checkpoint-Gefängnis | Welle 6 | Analysiert |
| FRA-05 | Polizei-/Heli-Kamera, Leitstelle, Civil Duty | Welle 6 | Analysiert |
| EVT-01 | Paintball | Welle 7 | Analysiert |
| EVT-02 | Saison-/Event-Objekte & Training | Welle 7 | Analysiert |
| ADM-01 | Admin- & Teamwerkzeuge | Welle 1 | Analysiert |
| ADM-02 | Anticheat & Logging | Welle 8 | Analysiert |

## 6. Abbildung der zentralen RAGE-Konzepte

| Thema | Bestand (RAGE MP) | Ziel (FiveM) | Risiko |
|---|---|---|---|
| Ressourcenmodell | `meta.xml` + `IslandV.dll`, `client_packages` | `fxmanifest.lua` je Ressource (server_scripts, client_scripts, ui_page, files) | gering |
| Spieleridentität | `player.Name` = Account, Social Club Name/ID | Identifier `license`/`license2`, `discord`, `fivem`; Tokens für Banns | hoch – Entscheidung nötig |
| Verbindungsaufbau | `PlayerConnected` + Kick | `playerConnecting` mit deferrals (Bann/Whitelist vor dem Join) | mittel |
| Dimensionen | `.Dimension` (Häuser, Labor, Gefängnis, Paintball, Business) | Routing Buckets | mittel – Entitäten müssen mitverschoben werden |
| Fahrzeuge erzeugen | `NAPI.Vehicle.CreateVehicle` | `CreateVehicleServerSetter` + Initialisierung per State Bag | mittel |
| Shared Data | 55 Schlüssel | State Bags | mittel |
| Blips/Marker/Checkpoints/Colshapes | serverseitig erzeugt | clientseitig aus Serverdaten; Zonen per Distanz oder Zonenbibliothek | mittel |
| UI | CEF + `browser.execute` | NUI + `SendNUIMessage`/`RegisterNUICallback` | gering – Vue bleibt |
| Keybinds | `mp.keys.bind` (63) | `RegisterKeyMapping` | gering |
| Voice | TeamSpeak-Plugin / YaCA | Mumble (z.B. pma-voice) oder YaCA-FiveM | hoch – Entscheidung nötig |
| Datenbank | MySql.Data, String-SQL | parametrisierte Zugriffe; Treiber nach Machbarkeitstest | mittel |
| Timer | `NAPI.Task.Run(delay)` rekursiv | Tick/Delay bzw. `setInterval` | gering |

## 7. Datenbank-Migration

1. Aktuellen **Struktur-Export der Live-DB** (`islandv_gameserver` und `lspd`) beschaffen und mit dem Dump abgleichen.
2. Vollbackup vor jeder Migration; Migrationsskripte versioniert (`database/migrations/V001__….sql`), nur additiv (neue Spalten/Tabellen/Indizes), jeweils mit Rückweg.
3. Geplante Erweiterungen (nach Entscheidung): Identifier-Spalten am Account, ggf. Tabelle für Identifier-Historie; Primärschlüssel für Tabellen ohne PK nach Duplikatprüfung.
4. Kein Löschen von Tabellen oder Spalten – auch ungenutzte Tabellen bleiben.
5. Übergang: RageMP und FiveM nutzen **nicht gleichzeitig** dieselbe Live-DB; Tests laufen auf einer Kopie.

## 8. Teststrategie

| Testart | Durchführbar ohne FiveM-Server | Vorgehen |
|---|---|---|
| Syntax/Build (C#, JS, Vue) | ja | Kompilieren/Bundeln je Commit |
| Statische Analyse | ja | Linter, Abgleich Eventnamen Server↔Client↔UI per Skript (wie in Phase 1) |
| Unit-Tests reiner Logik | ja | Geld-, Inventar-, Preis-, Rechte-Logik ohne Spielobjekte |
| Datenbanktests | ja (Testkopie) | Lesen/Schreiben aller Tabellen eines Systems, Migrationen vor/zurück |
| NUI-Komponenten | ja | im Browser (DesignPreview) mit Testdaten |
| Event-/Integrationstests | **nein** | auf FiveM-Testserver – bis dahin als *nicht ausgeführt* gekennzeichnet |
| Sicherheitsprüfungen | teilweise | Missbrauchsfälle (negative Beträge, falsche Rechte, Spam) als Testfälle |
| Performance | **nein** | Resmon/Profiler auf Testserver mit mehreren Clients |

## 9. Risiken

| Risiko | Auswirkung | Gegenmaßnahme |
|---|---|---|
| C#-Laufzeit von FiveM verhält sich anders als .NET Core 3.1 | Bibliotheken/Async funktionieren nicht | Machbarkeitstest (DB-Treiber, JSON, Async) als erster Schritt in Phase 2 |
| Schema-Abweichungen Dump ↔ Live | Abstürze beim Laden | Live-Schema vor Welle 1 |
| Identitätswechsel | Spieler verlieren Zugriff auf Accounts | Verknüpfungsablauf beim ersten FiveM-Login, Altpasswort-Prüfung (SHA1) mit Umstieg auf sicheres Hashing |
| Umfang (716 Events, 115 UI-Komponenten) | Lücken | Skriptbasierter Abgleich nach jeder Welle gegen EVENT_MAPPING/FEATURE_INVENTORY |
| Voice-Wechsel | Funk/Telefon funktionieren anders | früh entscheiden, eigener Prototyp |
| OneSync-Entitätsbesitz | Fahrzeug-/Objektzustände gehen verloren | State-Bag-Initialisierung, serverseitige Persistenz bleibt führend |

## 10. Nächster Schritt

Nach deiner Durchsicht dieser Analyse: Klärung der offenen Fragen (`PROJECT_ANALYSIS.md` Abschnitt 8, `KNOWN_ISSUES.md` Abschnitt 5), danach Phase 2 (Zielarchitektur, Technologieentscheidung, Machbarkeitstest). Mit der Migration beginne ich erst nach deiner Freigabe.
