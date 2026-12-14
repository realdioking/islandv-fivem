# Architektur-Bewertung IslandV-FiveM (Stand 14.12.2026, nur gelesen)

## 1. Ist-Aufbau (kurz)
- **Eine Spielressource** `resources/[islandv]/islandv` (Server, Client, NUI) plus `islandv-loading`; extern nur `pma-voice` (ADR-002, ADR-005, `server.cfg.example`).
- **Code (TypeScript strict):** `src/server` 344 Dateien / ~80.400 Zeilen in 30 Systemordnern (ADR-016), `src/client` 67 / ~7.300, `src/shared` 26 / ~2.200, `src/ui-bridge` (mp-shim).
- **Event-Schicht:** `core/events.ts` `onClient(name, specs, handler, opts)` – doppelte Registrierung verboten, Ratenlimit je Spieler+Event mit Gewicht, Login-Pflicht, `expectCallback` für dynamische Rückrufe, Argument-Validierung, Fehler gefangen, **Serialisierung je Spieler** (Timeout 10 s, max. 50 wartend).
- **DB:** `core/db.ts` über mysql2-Pool, nur `?`-Parameter, Transaktionen (ADR-003). **Migrationen:** `src/server/migrations` (31 Versionen, Tabelle `islandv_schema_migrations`, Backup vor Lauf).
- **Register:** `core/server-settings.ts` (Typ, Grenzen, DB-Override, ADR-030), `core/rights.ts`/`permissions.ts` (benannte Admin-Rechte, Rang-Rechte, ADR-021/024). **Hooks:** `core/hooks.ts` als Entkopplung (86 Importeure).
- **Start:** `main.ts` (449 Zeilen, 165 Importe) lädt Konfig → DB → Migrationen → Lader/Register aller Systeme.
- **UI:** Vue 2.6.14 + vue-cli 4/webpack 4 (Node mit `--openssl-legacy-provider`), 144 `.vue`, ~38.300 Zeilen, reines JS; Alt/Neu-Theme per Generator (`scripts/gen-ui-theme.mjs`, `body.theme-new`, ADR-029).
- **Build:** esbuild (Server CJS/node22 mit gebündeltem mysql2, Client IIFE, UI-Shim).
- **Qualität:** `npm run verify` = Testcheckliste, 6 tsc-Projekte, Vitest (~175 Testdateien, ~47.700 Zeilen), Bundle, Smoke-Test mit nachgebildeten FiveM-Globals, Event-/UI-Abdeckung; `test:sql` gegen echte DB.
- **Deploy:** OVH-VPS, systemd-Timer (~2 min) zieht `main`, `npm ci` + `build:ui`, Dateiprüfung, kopiert nach `live/`; aktiv erst nach txAdmin-Neustart.

## 2. Stärken (belegt)
1. **Zentrale, sichere Event-Pforte.** Validierung, Ratenlimit, Login- und Erwartungsprüfung an *einer* Stelle statt in 716 Handlern; die Per-Spieler-Serialisierung schließt Doppelklick-/Race-Duplikate (Geld/Items) systematisch. Das ist stärker als in den meisten ESX/QB-Servern, wo jedes `RegisterNetEvent` selbst prüft.
2. **Typisierung durchgängig** (strict, `noUnused*`, getrennte tsconfigs für Server/Client/Shared/Tests/UI-Brücke). Shared-Code (`validation.ts`, `nui-protocol.ts`, `ratelimit.ts`) wird von beiden Seiten genutzt.
3. **Versionierte Migrationen mit Backup** und reine Parameter-SQL; `sql-check.mjs` prüft aufgezeichnete Statements gegen MySQL.
4. **Register statt verstreuter Konstanten** (Settings, Rechte, Balancing in DB, ADR-022/030) – Betreiber kann ohne Code ändern, Standard bleibt Code.
5. **Bewusster Umgang mit Zyklen:** nur 4 echte Import-Zyklen (SCCs) bei 344 Dateien; viele Stellen per Hook/Setter aufgelöst und kommentiert (z. B. `fraction/bank.ts`, `vehicles/loading.ts`, `admin/jail.ts`).
6. **Hohe Testdichte** (Testcode ≈ 60 % des Servercodes), Smoke-Test des echten Bundles, Abdeckungsskripte für Events/UI.
7. **Sicherer Deploy-Pfad:** Live-Stand wird nur nach erfolgreichem Build ersetzt, kein Hot-Swap im laufenden Betrieb; Secrets in `secrets.cfg` (gitignored), DB-Passwort für mysqldump nur über `MYSQL_PWD`.
8. **Dokumentierte Entscheidungen** (36 ADRs) mit Begründung, Rückverfolgbarkeit zur RageMP-Quelle im Dateikopf.

## 3. Schwächen / Risiken (belegt)
| # | Befund | Beleg | Gewicht |
|---|---|---|---|
| S1 | **Deploy ohne Tests.** `update.sh` baut nur (`npm ci`, `build:ui`), führt weder `typecheck` noch `vitest` noch Smoke-Test aus. Ein roter Stand auf `main` geht live, sobald jemand in txAdmin neu startet. | `deploy/server/update.sh` Z. 51–58 | hoch |
| S2 | **UI-Stack veraltet:** Vue 2.6.14 (EOL 31.12.2023), vue-cli 4.5 + webpack 4.47 nur mit `--openssl-legacy-provider`; keine Sicherheitsupdates mehr, Node-Upgrades werden zunehmend schwierig. UI komplett untypisiert (0 TS-Dateien, 0 `lang="ts"`). | `ui/package.json` | mittel–hoch (langfristig) |
| S3 | **Monolithische Ressource:** jede Änderung (auch nur CSS) erfordert Neustart der ganzen Ressource = alle Spieler raus/Zustand neu laden. Kein Teil-Neustart möglich. | ADR-002, `fxmanifest.lua` | mittel |
| S4 | **`main.ts` als manuelle Registrierliste** (165 Importe, ~288 `register*/load*`-Aufrufe). Neues System vergessen = still inaktiv; Reihenfolge-Abhängigkeiten nur implizit. | `src/server/main.ts` | mittel |
| S5 | **Starke Kopplung über zentrale Module:** `character/character.ts` wird von 181 Dateien importiert, `notify` 176, `db` 155, `events` 127. Globale In-Memory-Maps: 152 Serverdateien nutzen `new Map`, 265 modulweite `const … = new Map` – Zustand verteilt, Aufräumen beim Disconnect muss pro Modul stimmen. | Import-Analyse | mittel |
| S6 | **Verbleibende Zyklen:** `laptop/social ↔ market ↔ core ↔ crime/contracts` (4), `world/service-points ↔ character/tutorial ↔ creator` (3), `weapons/damage ↔ index`, `laptop/fib ↔ fib-suspension`. Funktionieren mit esbuild meist, aber Initialisierungsreihenfolge ist fragil. | Tarjan-SCC über `src/server` | niedrig–mittel |
| S7 | **Große Dateien.** Server: `devtools/checklist-data.ts` 2.578 (Daten), `races/races.ts` 1.162, `migrations/index.ts` 960, `economy/loans.ts` 955, `laptop/akte.ts` 954, `vehicles/tuning.ts` 924, `laptop/social.ts` 910, `vehicles/garage.ts` 882, `housing/houses.ts` 872, `fraction/core.ts` 838, `admin/commands/build.ts` 820, `crime/contracts.ts` 813, `economy/farming.ts` 794, `business/weazel-news.ts` 780, `economy/lottery.ts` 763. UI: `Inventory.vue` 2.108, `window/index.js` 1.375, `CreateChar.vue` 1.090, `SUPPORT.vue` 1.087. Für ein RP-Projekt moderat, nur die UI-Spitzen sind echte Wartungsrisiken. | `wc -l` | niedrig–mittel |
| S8 | **Logging nur Konsole** (`core/logger.ts` → `console.log` mit Farbcodes), keine Struktur (JSON), kein Korrelations-/Spieler-Kontext als Feld, keine externe Sammlung. `core/monitoring.ts` misst Lag/DB/Fehler und alarmiert, aber Historie nur 60 Einträge im Speicher. | `core/logger.ts`, `core/monitoring.ts` | mittel |
| S9 | **Migrationstest mit vollständiger Versionsliste** (`toEqual([1,2,…,31])`) – jede neue Migration erzwingt Test-Anpassung; Muster wiederholt sich in mehreren Tests. | `tests/migrations.test.ts` Z. 70 | niedrig |
| S10 | **Arbeitsverzeichnis:** 6 ungetrackte `*.bundle` (eins 18,7 MB) und `.vitest/` im Repo-Root, nicht in `.gitignore` – Gefahr versehentlichen Commits. | `git status` | niedrig |
| S11 | **Abhängigkeit von FiveM-Standardressourcen** gering (nur `pma-voice`); Risiko eher bei Version/Konfig von pma-voice, die nicht gepinnt dokumentiert ist. | `server.cfg.example` | niedrig |
| S12 | **Testdauer** nicht gemessen (kein Lauf erlaubt); letzte JUnit-Datei enthält nur einen Teil-Lauf mit 1 Fehlschlag (13.12.). Unter Last durch Datei-Anzahl nicht kritisch, aber `verify` bündelt 8 Schritte seriell. | `.vitest/junit/output.xml` | Info |

## 4. Vergleich mit gängigen FiveM-Ansätzen
- **ESX/QBCore/Qbox/ox_core:** Lua, Feature je Ressource, Kommunikation über Exports/Events, Spieler-Objekt im Framework. *Hier besser:* durchgängige Typen, zentrale Eingabeprüfung, Serialisierung, Migrationen, Tests – das haben diese Frameworks typischerweise nicht. *Dort besser:* Ökosystem (fertige Skripte), Teil-Neustarts, bekannte Konventionen für neue Entwickler. Ein Umstieg würde das bestehende Schema (188 Tabellen) und 716 Events neu verdrahten, ohne Funktionsgewinn – **nicht begründet**.
- **ox_lib / oxmysql:** oxmysql bringt Query-Logging/Profiling und eine gemeinsame Verbindung für mehrere Ressourcen; hier unnötig, solange es nur eine Ressource gibt – mysql2 direkt ist gleichwertig und hat keine Zusatzabhängigkeit. ox_lib-Callbacks ≈ eigenes `expectCallback`.
- **Mehrere Resources pro Feature:** feinere Neustarts, aber Exporte sind untypisiert und asynchron; bei dem gemeinsamen Zustand (Charakter, Inventar, Fraktion) wäre das ein erheblicher Umbau mit Fehlerrisiko. ADR-002 ist weiterhin vertretbar; Abspaltung lohnt nur für *zustandsarme* Teile (Loadingscreen bereits getrennt; evtl. UI-Assets/Karten-Streaming).
- **State Bags:** werden genutzt (52 Stellen, ADR-009) inkl. `statebag-guard.ts` gegen Client-Schreibzugriffe – entspricht aktuellem Stand.
- **NUI mit React/Svelte/Vite + TS:** üblich und schneller im Build, typisiert. Hier Vue 2/webpack 4 – klar schlechter in Wartbarkeit, aber funktionsgleich zum Bestand.

## 5. Priorisierte Verbesserungen

### Jetzt sinnvoll
| Maßnahme | Aufwand | Nutzen | Risiko |
|---|---|---|---|
| **Tests im Deploy:** `update.sh` vor dem Kopieren `npm run typecheck && npm test && node scripts/smoke-server.cjs` (bzw. `verify` ohne Checklisten-Generator) ausführen; bei Fehler Live-Stand behalten. Alternativ GitHub-Actions-CI als Pflicht-Check auf `main`. | S | hoch (verhindert kaputte Live-Stände) | gering (längerer Deploy) |
| `.gitignore` um `*.bundle`, `.vitest/` ergänzen. | S | Hygiene | keins |
| Migrationstests auf „alle Versionen aufsteigend, lückenlos, letzte = max(MIGRATIONS)“ umstellen statt fester Listen. | S | weniger Pflege | gering |
| Strukturiertes Logging: Logger um optionale Felder (Spieler-ID, Event, Dauer) und JSON-Ausgabe per Convar erweitern; Fehlerzähler aus `monitoring.ts` daran koppeln. Keine neue Abhängigkeit nötig. | S–M | bessere Fehleranalyse live | gering |
| pma-voice-Version im Deploy-README festhalten/pinnen. | S | reproduzierbar | keins |

### Mittelfristig
| Maßnahme | Aufwand | Nutzen | Risiko |
|---|---|---|---|
| **Modul-Manifest statt Handliste in `main.ts`:** jedes System exportiert `{ name, load?, register?, dependsOn? }`; `main.ts` iteriert und prüft Reihenfolge/Vollständigkeit (Test: jedes Systemverzeichnis ist registriert). | M | weniger „vergessene“ Registrierung, explizite Abhängigkeiten | mittel (Startreihenfolge, gut testbar per Smoke) |
| Die 4 verbleibenden Import-Zyklen mit dem schon etablierten Hook-/Setter-Muster auflösen; Zyklus-Check als Skript in `verify`. | S–M | stabile Init-Reihenfolge | gering |
| Zustandsbesitz je Spieler bündeln (z. B. `player.session`-Bereich mit zentralem Dispose bei `playerDropped`) statt modulweiter Maps; schrittweise, beginnend bei Geld-/Item-nahen Modulen. | M | weniger Leaks/Altzustände | mittel |
| UI: TypeScript-Prüfung via JSDoc/`checkJs` für `window/index.js` und NUI-Protokoll (`shared/nui-protocol.ts` als Quelle), große Komponenten (`Inventory.vue`) in Unterkomponenten teilen – ohne Funktions- oder Layoutänderung. | M | Fehler früher sichtbar | gering–mittel |
| **UI-Migration Vue 2 → Vue 3 + Vite** (Migration-Build `@vue/compat`), Onsen-UI-Abhängigkeit prüfen. Erst planen (Spec + ADR), dann Fenster für Fenster; Alt/Neu-Theme-Generator muss mitwandern. | L | Sicherheitsupdates, schneller Build, TS | mittel–hoch (115+ Komponenten, Theme-Generator) |

### Nicht empfohlen
- **Umstieg auf ESX/QBCore/Qbox/ox_core:** kein Funktionsgewinn, bricht Schema-/Event-Kompatibilität, verwirft die eigene Sicherheitsschicht.
- **Aufteilung in viele Feature-Ressourcen jetzt:** hohe Kopplung (character.ts: 181 Importeure) → Exporte überall, Typverlust, Fehlerrisiko; frühestens nach Modul-Manifest und Zustandsbündelung prüfen.
- **oxmysql statt mysql2:** zusätzliche Abhängigkeit ohne Nutzen bei einer Ressource.
- **UI-Neuschreiben in React/Svelte:** Bruch mit ADR-006/029 und Funktionsrisiko; Vue 3 ist der kleinere, gleichwertige Schritt.
- **Dateien nur wegen Zeilenzahl zerlegen** (Server-Dateien ≤ 1.200 Zeilen, `checklist-data.ts` sind Daten) – nur dort, wo ohnehin gearbeitet wird.

## Fazit
Die Grundarchitektur ist für einen portierten RP-Server **überdurchschnittlich solide** (zentrale Sicherheits-Pforte, Typen, Migrationen, Tests, Register). Die wichtigsten Lücken liegen nicht im Kernaufbau, sondern **am Rand**: Deploy ohne Testlauf, veralteter UI-Stack, reines Konsolen-Logging und die manuelle Registrierung in `main.ts`. Ein Framework-Wechsel oder eine Multi-Ressourcen-Aufteilung ist derzeit nicht begründet.

*Status: Code analysiert (statisch). Keine Tests, Builds oder Laufzeitmessungen ausgeführt.*
