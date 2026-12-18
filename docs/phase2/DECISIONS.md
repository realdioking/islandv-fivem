# DECISIONS – Architekturentscheidungen (Phase 2)

> Stand: 11.12.2026 · Die offenen Fragen aus Phase 1 wurden auf Wunsch des Projektinhabers von der Migration selbst entschieden. Jede Entscheidung nennt Begründung, Alternativen und Folgen. Änderungen später sind möglich; sie werden hier als neue Entscheidung ergänzt, nicht überschrieben.

## ADR-001 · Server und Client in TypeScript (statt C#)

**Entscheidung:** Server (Node 22 in FXServer) und Client (V8 im Spielclient) werden in **TypeScript** geschrieben. Die Vue-2-Oberfläche bleibt JavaScript/Vue.

**Begründung**
1. **Überprüfbarkeit gegen echte FiveM-Natives:** Die offiziellen Typdefinitionen `@citizenfx/server` und `@citizenfx/client` (≈10.000 Natives) machen jeden Native-Aufruf beim Kompilieren prüfbar. Das erfüllt die Vorgabe „ausschließlich tatsächlich vorhandene FiveM-Funktionen“ technisch statt nur per Sichtprüfung.
2. **Testbarkeit:** Build, Typprüfung, Unit-Tests und Rauchtests laufen in jeder Umgebung mit Node. Für C# stand in der Migrationsumgebung weder ein .NET-SDK noch NuGet zur Verfügung – C#-Code hätte nicht kompiliert oder getestet werden können.
3. **Plattformzukunft:** Die FiveM-C#-Laufzeit ist Mono-basiert mit älteren Bibliotheksständen; die Mono-v2-Vorschau („mono_rt2“) wurde eingestellt, eine neue .NET-Laufzeit ist angekündigt, aber noch nicht allgemein. JavaScript/Node ist dagegen eine Standardlaufzeit von FXServer; per `node_version '22'` ist Node 22 wählbar.
4. **Eine Sprache für Server, Client und UI** und direkter Zugriff auf das FiveM-Ökosystem (pma-voice u.a.).

**Alternative:** C# beibehalten (geringere Übersetzungsarbeit an der Logik). Verworfen, weil praktisch jede Datei ohnehin wegen `NAPI.*`, `Player`, `Vehicle`, `MySqlDataReader` umgeschrieben werden müsste, die Laufzeit unsicher ist und nichts verifiziert werden könnte.

**Folgen / Vorgehen gegen Logikverlust**
- **Strukturgleiche Übersetzung:** Klassen, Methoden, Eventnamen und Ablaufreihenfolge der C#-Dateien werden 1:1 übernommen (z.B. `CharacterHandler.cs` → `src/server/handler/characters/CharacterHandler.ts`). Jede Zieldatei nennt ihre Quelldatei im Kopfkommentar.
- Die Zuordnung Quelle → Ziel wird in `docs/STATUS.md` je System geführt.
- Ein Adapter (`IvPlayer`, Event-Schicht, Timer) bildet die RAGE-Konzepte ab, damit die Logik lesbar gleich bleibt.

## ADR-002 · Eine Spielressource `islandv`

**Entscheidung:** Server, Client und NUI liegen in einer Ressource `resources/[islandv]/islandv` (wie bisher eine RAGE-Ressource + ein Client-Package). Externe Ressourcen nur, wo sie Standard sind (Voice).

**Begründung:** Die Systeme teilen sehr viel globalen Zustand (`Var.cs`); eine Aufteilung in viele Ressourcen würde Exporte zwischen allen Systemen erzwingen und Fehler erzeugen. Eine spätere Aufteilung bleibt möglich.

## ADR-003 · Datenbank: bestehendes Schema, mysql2, nur parametrisierte Abfragen

**Entscheidung:** Die bestehende MySQL-Datenbank `islandv_gameserver` wird unverändert weiterverwendet. Zugriff über `mysql2` (in die Ressource gebündelt) mit Pool, **ausschließlich `?`-Parametern**, Transaktionen für Geld/Items. Schemaänderungen nur über versionierte Migrationen (`src/server/migrations`, Tabelle `islandv_schema_migrations`).

**Regeln für Migrationen:** additiv und idempotent (Prüfung über `information_schema`); nie `DROP`, `DELETE`, `TRUNCATE`; strukturelle Schritte (Umbenennen leerer Alt-Tabellen) nur mit `set islandv_migrate_structural true` nach Backup. Unit-Tests stellen sicher, dass keine löschende Anweisung entsteht.

**Alternative:** oxmysql-Ressource. Verworfen, um keine externe Abhängigkeit für die Kernfunktion zu haben; oxmysql basiert selbst auf mysql2.

**Zum Live-Schema:** Da kein Live-Export vorliegt, gelten Code + Dump als Referenz. Die Migrationen sind so geschrieben, dass sie auf dem Live-Schema nur fehlende Teile ergänzen.

## ADR-004 · Identität: Benutzername + Passwort bleiben, FiveM-Lizenz ersetzt Social Club

**Entscheidung**
- Login bleibt **Benutzername + Passwort** (bestehende Accounts funktionieren weiter). Da der FiveM-Spielername frei wählbar ist, bekommt das Login-Fenster ein **Benutzernamen-Feld** (bisher kam der Name aus RAGE).
- Beim ersten FiveM-Login wird der Account mit der Rockstar-Lizenz (`license2`, sonst `license`) verknüpft (`account.fivem_license`). Danach ist der Login nur mit dieser Lizenz möglich – das ersetzt die Social-Club-Bindung.
- Banns prüfen zusätzlich alle Identifier und Hardware-Tokens (`account_identifiers`, `account_tokens`) bereits in `playerConnecting` (Deferrals), bevor der Spieler den Server betritt.
- Passwörter: Altes SHA1 wird geprüft; nach erfolgreichem Login wird ein **scrypt**-Hash in `account.password_v2` gespeichert und künftig nur noch dieser verwendet. `account.password` (SHA1) bleibt unverändert, weil ACP und Website ihn vermutlich nutzen (Empfehlung: dort ebenfalls umstellen).
- Lizenz-Reset (z.B. neuer Rockstar-Account) durch Admins über den Support-Laptop.

## ADR-005 · Voice: pma-voice (Mumble)

**Entscheidung:** Sprache, Funk und Telefon laufen über **pma-voice** (MIT-Lizenz, Mumble in FiveM integriert, kein Client-Plugin nötig). TeamSpeak-Plugin und YaCA entfallen.

**Abbildung:** Sprechreichweiten → pma-voice-Modi; Funkkanäle (`funkKanal`) → `setPlayerRadio`; Telefonate → `setPlayerCall`; Funk-Animation, Push-to-Talk und Stay-Online-Logik bleiben eigene Logik.

**Begründung:** Für Spieler entfällt die TeamSpeak-Installation; die YaCA-Client-Seite fehlte ohnehin; pma-voice ist der verbreitete Standard.

**Umsetzung 14.12.2026:** Bis dahin lief eine **Eigenlösung** direkt auf FiveM-Mumble (Client-Takt 300 ms setzte Sprachziele und Lautstärken selbst). Mit Betreiberfreigabe („das beste Voice-System“) ist der Unterbau jetzt **pma-voice 7.0.1** (unverändert unter `resources/[islandv]/pma-voice`, Herkunft in `HERKUNFT.txt`). Gründe: erprobte Mumble-Steuerung (Kanäle je Spieler, Reconnect-Behandlung, Funk-/Telefon-Lautstärke, Submix-Effekte), weniger eigener Code an der fehleranfälligsten Stelle, eigener Sprachziel-Takt entfällt (keine doppelte Mumble-Steuerung). Anpassung **nur** über Convars und Exporte, pma selbst bleibt unverändert:
- Reichweiten 3/9/27/63 m über `overrideProximityRange` (pma-Stufen und F11 aus), Ring und HUD aus eigenem Code.
- Funk: Server setzt Kanäle (`setPlayerRadio`, intern Kanal + 1, weil pma 0 als „aus“ nutzt) mit `addChannelCheck` je Kanal; PTT löst pma-Funk aus, nachdem der Server das Drücken bestätigt hat; **Dauerfunk** (kennt pma nicht) meldet der Client pma als „sendet im Funk“ und hält die Kanalmitglieder als Sprachziel.
- Telefon und Gruppenanruf: gemeinsamer, zufällig nummerierter Call-Channel (`setPlayerCall`); Lautsprecher (kennt pma nicht) bleibt eigene Logik.
- Sicherheit: pma nimmt Kanalwahl-Events von jedem Client an – der Server gleicht `radioChannel`/`callChannel` sofort und im Sekundentakt mit seinem Zustand ab und setzt Abweichungen zurück.
- Neu: `/mute` und Taste (F1) – serverseitig per Mumble-Mute erzwungen (zusammen mit Tod und /spy); Funk-/Telefon-Effekt und -Lautstärke im Handy einstellbar (eigene Submixe über `setEffectSubmix`).
- Details, Convars und offene Punkte: `docs/specs/VOICE-pma.md`.

**Nachtrag VOICESEC 14.12.2026 (Betreiberentscheidung „absichern“):** pma-voice wird gezielt gepatcht (Kommentar „IslandV-Patch“, Liste `resources/[islandv]/pma-voice/ISLANDV-PATCHES.md`). Grund: pma sprach in Mumble-Kanäle; jeder manipulierte Client konnte sie per `MumbleAddVoiceChannelListen` kartenweit mithören. Jetzt besteht das Sprachziel nur aus Spielern (Nähe, Gesprächsteilnehmer, Funkmitglieder bei PTT, IslandV-Zusätze über `setExtraVoiceTargets`) – gleiche Empfänger, keine heimlichen Zuhörer. Kanalwahl nur durch den Server: pma lehnt `pma-voice:setPlayerRadio`/`setPlayerCall` vom Client ab; IslandV meldet Abweichungen dem Anti-Cheat (Stufe leicht, gedrosselt, kein Auto-Bann) über ein eigenes `onNet` ohne Ratenlimit (begründete Ausnahme zu ADR-007). Verbleibende Grenze: Sprachziele setzt der Sender-Client; pma nimmt bei nativem Audio Empfänger bis zur dreifachen Reichweite ins Ziel. Details: docs/specs/VOICE-pma.md Abschnitt 3.

## ADR-006 · Oberfläche: Vue-App bleibt, Brücke über NUI-Nachrichten

**Entscheidung:** Die Vue-2-App wird übernommen (Design bleibt). `mp.trigger` wird durch ein Shim (`src/ui-bridge/mp-shim.ts`) bereitgestellt, das per NUI-Callback an den Client sendet. `browser.execute("components.X.y(…)")` wird zu strukturierten Nachrichten `{type:'call', target, method, args}` – **kein Ausführen von JavaScript-Strings** mehr. Build: `node-sass` → `sass`, sonst unverändert (Vue 2.6). Ein Upgrade auf Vue 3 ist ausdrücklich **nicht** Teil der Migration.

## ADR-007 · Events: Namen unverändert, jede Eingabe validiert

**Entscheidung:** Alle Eventnamen bleiben gleich. Server-Events werden über `onClient(name, schema, handler)` registriert: Login-Prüfung, Ratenlimit, Argument-Schema (Typen, Wertebereiche, Beträge > 0 und endlich), Fehlerprotokoll. Dynamische Callbacks (NativeUI/YesNo/Amount/Payment/X-Menü) sind nur nach `expectCallback()` erlaubt.

## ADR-008 · Dimensionen → Routing Buckets

Häuser, Labore, Gefängnis, Paintball-Lobbys, Business-Interiors nutzen dieselben Nummern wie bisher als Routing-Bucket-IDs (`IvPlayer.dimension`). Fahrzeuge/Objekte werden mitverschoben (`SetEntityRoutingBucket`).

## ADR-009 · Shared Data → State Bags

Die 55 Shared-Data-Schlüssel werden als replizierte State-Bag-Werte gesetzt (`IvPlayer.setShared`, `Entity(veh).state`). Nur der Server setzt sicherheitsrelevante Werte (Adminrang, Fraktion, Dienststatus).

## ADR-010 · Tasten über RegisterKeyMapping

Alle 63 Tastenbelegungen werden mit denselben Standardtasten als Key-Mappings angelegt; Spieler können sie selbst ändern.

## ADR-011 · Fahrzeuge und Objekte

Serverseitige Fahrzeuge über `CreateVehicleServerSetter`, Initialisierung (Farben, Tuning, Kennzeichen, Schäden) über einen State-Bag, den der Besitzer-Client anwendet. Blips, Marker und Checkpoints erzeugt der Client aus Serverdaten.

## ADR-012 · Geheimnisse und Konfiguration

Keine Zugangsdaten im Code. DB-URL, Webhooks und sonstige Schlüssel kommen aus Convars (`secrets.cfg`, nicht im Repository). Die alten, im RageMP-Repository stehenden Zugangsdaten müssen erneuert werden.

## ADR-013 · Umgang mit Fehlern des Bestands

- **Sicherheitslücken (SEC-*)** werden geschlossen, ohne Funktionen einzuschränken (Beträge > 0, Preise vom Server, Distanzprüfungen, Rechte serverseitig).
- **Funktionale Fehler (BUG-01 bis BUG-05)** werden so umgesetzt, wie die Funktion erkennbar gedacht war (z.B. Army-Laptop, Numpad-Animationen über `menu_Anim_Play1–9`, LSC-Laptop). Wo die Absicht nicht eindeutig ist, wird nachgefragt und im STATUS markiert.
- **Tote Events/Dateien** werden mitportiert und als „ohne Aufrufer“ gekennzeichnet; Entfernen nur mit Zustimmung.
- **`SetAutoRespawnAfterDeath`:** FiveM hat keinen automatischen Respawn durch die eigene Ressource; der eigene Todes-/Respawn-Ablauf wird übernommen, der FiveM-`spawnmanager`-Autospawn wird nicht verwendet.

## ADR-014 · Build, Tests, Qualität

`npm run verify` = Typprüfung (4 Projekte: Server, Client, Shared/Tests, UI-Brücke) + Unit-Tests (Vitest) + Bundles (esbuild). Rauchtest des Server-Bundles mit nachgebildeten FiveM-Globals. Tests, die einen laufenden FiveM-Server oder eine MySQL-Instanz brauchen, werden als **nicht ausgeführt** geführt, bis sie auf dem Testserver laufen.

## ADR-015 · Repository und Arbeitsweise

Neues Repository `IslandV-FiveM` neben den RageMP-Projekten; Commits je System; die RageMP-Projekte werden nur gelesen.

## ADR-016 · Ordner nach System statt nach C#-Ordner

Der ursprüngliche Plan spiegelte die C#-Ordner (`handler/`, `events/`, `commands/` …). In der Umsetzung hat sich gezeigt, dass ein System dann über viele Ordner verteilt ist (z. B. ChatEvent.cs mit über 90 Befehlen aus allen Systemen). Deshalb: ein Ordner je System mit `index.ts`, Logikdateien und `commands/`. Die Rückverfolgbarkeit bleibt über die Quellangaben im Kopfkommentar jeder Datei erhalten. Regeln: ARCHITECTURE.md Abschnitt 9.

## ADR-017 · Inventar: ein Behälter-Typ und Lager-Anbieter statt ausgeschriebener Kombinationen

Im Bestand kennt `Inventory.getInventory` 14 Lagerarten (Tasche, Rucksack, Fraktionslager, Camper, Charakter-/Fraktionsspind, Lagerhalle, Human Labs, Staatsbank, Kofferraum, Verarbeiter, Labor/Loot, Haus, Hausausbau, Flecca, Handschuhfach). Jede hat ein eigenes Dictionary, eigene Gewichtsrechnung und in `inventory_moveItem` (≈1.360 Zeilen) eigene Codezweige für jede Quell-/Ziel-Kombination.

Entscheidung:
- **`ItemBag`** (`inventory/bag.ts`) ist der einzige Behälter-Typ; Gewicht, Mengen, Entnahme stehen dort einmal. `PersistentBag` speichert je Item.
- **Lager-Anbieter:** Jede Lagerart meldet sich mit `{ key, priority, find(p, c) → { bag, maxWeight, type, canPut(itemId), canTake(itemId) } | null }` an. `getInventory` fragt die Anbieter in der Reihenfolge des Bestands ab (erster Treffer gewinnt, wie die `!fracFound && !storageFound …`-Ketten), das JSON für die Oberfläche bleibt Feld für Feld gleich.
- **Verschieben** wird ein allgemeiner Ablauf: Quelle und Ziel über ihre Anbieter auflösen, Sonderregeln (z. B. Hausausbau nur Items 29/222/224, Rucksack-Sperren, Beweisdaten bei Item 375) als `canPut`/`canTake` bzw. Hooks am Anbieter – nicht als Kombinationszweige.
- Jede Lagerart wird mit ihrem System portiert (Fraktion, Fahrzeuge, Haus …) und bringt ihren Anbieter mit. Bis dahin liefert das Inventar nur Tasche und Rucksack; die übrigen Felder sind wie im Bestand leer/false.

Rückverfolgbarkeit: Jeder Anbieter nennt im Kopfkommentar den Zweig aus `Inventory.cs`/`InventoryEvent.cs`, den er ersetzt; ein Test prüft die Abfragereihenfolge.

## ADR-018 · Ein Passwortverfahren: scrypt (Betreiber 12.12.2026)

Vorgabe: „alle Passwort-Systeme gleich, Verfahren entscheidest du“. Bisher wurden zwei Hashes gespeichert: der ungesalzene SHA1(MD5(pw)) des Bestands (für ACP/Website) und scrypt über MD5(pw).

Entscheidung: **nur noch scrypt** (Node-Bordmittel, keine neue Abhängigkeit, speicherhart, von OWASP empfohlen). Format in `account.password_v2`: `scrypt$N$r$p$salt(base64)$hash(base64)` mit N=16384, r=8, p=1, 32 Byte. Eingabe ist wie bisher der vom Client gesendete MD5-Hex-Wert des Passworts.
- Konten mit nur SHA1 werden beim nächsten Login umgestellt; danach wird `account.password` geleert (Spalte ist NOT NULL → Leerstring). `/changepw` schreibt nur noch scrypt.
- ACP/Website müssen dasselbe Verfahren prüfen: `scrypt(md5hex(passwort), salt, 32, {N, r, p})` und mit dem gespeicherten Hash vergleichen. PHP hat scrypt nicht im Kern – dort die PECL-Erweiterung `scrypt` oder eine kleine Prüfroutine in Node/Python nutzen.

## ADR-019 · Anti-Cheat-Stufenmodell statt Auto-Bann (Betreiber 12.12.2026)

Ziel des Betreibers: weg von Bans, jeder soll seine Strafe absitzen/abarbeiten. Stufe 1 Verdacht → Log + Admin-Meldung; Stufe 2 mehrfach bestätigt (mehrere Treffer im Zeitfenster bzw. verschiedene Detektoren) → automatisch Checkpoint-Prison/Sozialstunden, Dauer steigt mit Wiederholung, danach Bewährung (schärfere Beobachtung) und Rückbuchung unrechtmäßig erlangter Werte; Stufe 3 Bann nur manuell. Erkennung serverseitig, weil Client-Meldungen fälschbar sind. Details: docs/phase2/ROADMAP.md Phase 1b.

Umsetzung (12.12.2026): Punkte je Erkennung (leicht 1, stark 2, eindeutig 3) im 15-Minuten-Fenster; bestätigt ab 3 Punkten (Bewährung: 2), wenn eine eindeutige Erkennung oder mindestens zwei Erkennungen vorliegen – ein einzelner Messfehler reicht nie. Strafe: Checkpoint-Prison 30 · 2^(n−1) Checkpoints (max. 240; die 8-Punkte-Strecke wird in Runden gelaufen), Bewährung 7 Tage · n, Rückbuchung des Geldzuwachses seit dem ersten Verdacht (zuerst Bank, dann Bargeld). Tabellen `ac_detection` (jede Erkennung mit Position) und `ac_case` (Akte). Freigaben gegen Fehlstrafen: jede Ortsänderung durch den Server setzt `IvPlayer.lastServerMove` (5 s Kulanz). Admin-/cpjail per Befehl bleibt wie im Bestand bei 1–8 Checkpoints.

Teil 2 (12.12.2026): Godmode über Schaden und Kopfschuss-Quote als weitere Erkennungen (Ausnahmen siehe ROADMAP). Wirtschaftssprünge bekommen die neue Stufe `info` (Gewicht 0, nie Teil einer Bestätigung), weil große Zugänge legal sein können. Fehlstrafen hebt `/acrelease` vollständig auf (inkl. Erstattung der gemerkten Rückbuchung); Schwellen sind per `/acset` innerhalb fester Grenzen einstellbar und in `ac_settings` gespeichert, damit ein Tippfehler das System weder abschaltet noch jeden bestraft.

## ADR-020 · Weitere Betreiberentscheidungen Phase 2 (12.12.2026)

- Geld ohne Nachkomma: bestehende Beträge einmalig kaufmännisch runden (nach Backup).
- Neue UI: Spieler wählen Neu/Alt selbst, dazu ein Server-Standard; beide Varianten bleiben gepflegt; Tacho bleibt.
- Reihenfolge: Sicherheit → Testserver-Modus → Gameplay → UI.
- Payday korrigiert (OPEN-W2/E9), Backup-Aufbewahrung 14 Tage + Wochenbackups bis 90 Tage (OPEN-C4).
- Zusatzstrafen: Sozialstunden, Bewährung + Rückbuchung.

## ADR-041 · Altes Design Standard, jede neue Oberfläche in beiden Designs (15.12.2026)

**Entscheidung (Betreiber):** Das Design gilt serverweit (`ui.defaultTheme`, Standard alt). Die Spielerwahl ist nur mit `ui.playerChoice` aktiv (Standard aus); gespeicherte Wahlen (`account_setting` `ui.theme`) bleiben erhalten und werden überstimmt. Ersetzt „Spieler wählen selbst“ aus ADR-029.

**Regel:** Jede neue oder geänderte Oberfläche wird in beiden Designs gebaut. Grundstil Alt (Bestandsklassen/-palette, eigene `style/<name>.css`; Neu über Generator bzw. `theme/windows/`) oder moderner `--iv-*`-Grundstil mit `style/theme/alt/<name>.css` nur unter `body:not(.theme-new)`, scoped eingebunden. `--iv-*` nie ohne Alt-Gegenstück außerhalb von `body.theme-new`. Test `ui-theme.test.ts` (Liste `ALT`) ergänzen.

**Begründung:** Der Betreiber bleibt vorerst beim alten Design, will das neue aber später serverweit per /settings einschalten können, ohne dass Fenster fehlen. Spec: docs/specs/UI-alt-standard.md.

## ADR-040 · Dienstprotokoll, Bild-Upload über Daten-Ressource, Checklisten-Automatik (14.12.2026)

**Kontext:** Betreiberwünsche: Protokoll dienstlicher Aktionen (30 Tage, ab Rang 10), Bilder vom PC in IslaPic, Checkliste mit Ausführen/Auto-Abhaken/Pins.

**Entscheidung:** (1) `fraction/service-log.ts` – `logService` fire-and-forget, nie blockierend; gespeichert werden Aktion, kurzer Text, Ziel; keine Akten-Notizen, keine Decknamen, Rundmeldungstext ja. Aufräumen nur mit Sicherung < 24 h. (2) Uploads: FXServer-Sandbox erlaubt Schreiben nur in Ressourcenordnern; der islandv-Ordner wird bei jedem Update ersetzt → eigene Daten-Ressource `islandv_uploads` (`add_filesystem_permission islandv write islandv_uploads`). Übertragung per Latent-Event, Auslieferung über einen zentralen `SetHttpHandler` (core/http.ts) nur per https (Mixed Content); ohne https-Adresse bleibt Upload aus. Metadaten werden im Browser (Canvas) und serverseitig entfernt; kein SVG/GIF. Moderation nachträglich (keine Freigabe-Warteschlange). (3) Checkliste: Ausführen nur von Befehlen aus checklist-data über die normale Befehlsverarbeitung (gleiche Rechte); Auto-Erkennung zentral in chat/events/hooks (core/activity.ts), nur Testserver; „automatisch erkannt“ ist keine Abnahme.

**Folgen:** Upload braucht Betreiberschritte auf dem VPS (Ressource anlegen, server.cfg). Dateisicherung von islandv_uploads/img ist eigener Punkt (Notfallplan).

## ADR-039 · NUI: Vue 3 + Vite, schrittweise über Vue 2.7 und @vue/compat (14.12.2026) – Status: Schritt 0+1 umgesetzt

**Kontext:** Vue 2.6 ist EOL, vue-cli 4/webpack 4 brauchten `--openssl-legacy-provider` (Gesamtprüfung 13.12.2026, Architektur-Fund S2). Ein Neuschreiben (React/Svelte) wäre ein Bruch mit ADR-006/ADR-029 und ein Funktionsrisiko; Vue 3 ist der kleinste gleichwertige Schritt.

**Entscheidung:** Reihenfolge: (0) Vorbereitung im Bestand ohne sichtbare Änderung, (1) Vue 2.7 + Vite + `@vitejs/plugin-vue2` als lauffähiger Zwischenstand, (2) Vue 3 mit `@vue/compat`, (3) Fenster für Fenster auf Vue-3-Verhalten, danach compat entfernen. Jeder Schritt ist einzeln baubar, getestet und ingame in beiden Designs geprüft. Der Theme-Generator (ADR-029) bleibt unverändert; die CSS-Zusammenführung (Gesamtprüfung 13.12.2026) wird erst wieder eingeschaltet, wenn Scope-Hash und Scope-Vererbung für den neuen Compiler belegt sind. Keine Funktionen fallen weg; nicht genutzte Bibliotheken (vue-onsenui, vue-class-component, sass) entfallen nur mit Zustimmung des Betreibers. TypeScript in der UI ist ein eigener, späterer Schritt. Build-Ziel `chrome103` (FiveM-CEF, konservativ), Ausgabe-Dateinamen wie bei vue-cli (`app`/`chunk-vendors`, 8 Hex-Zeichen), damit Aufräumen und Deploy unverändert bleiben.

**Status:** Schritt 0 und Schritt 1 umgesetzt (Build, Tests; **nicht ingame getestet**). Schritt 1: vue 2.7.16, vite 6.4.6, @vitejs/plugin-vue2 2.3.4 (Betreiberfreigabe 14.12.2026); vue-cli/webpack/Babel/core-js/cross-env/sass/vue-class-component entfernt. CSS-Zusammenführung vorerst aus (CSS ~2,18 MB statt 1,84 MB). Details, offene Punkte und Ingame-Prüfliste: docs/specs/UI-vue3-migration.md (Abschnitt 5c).

## ADR-038 · Staatsmeldungen zentral, Army-Streifendienst, Heat für alle illegalen Aktivitäten (14.12.2026)

**Kontext:** Betreiberwunsch: Army-Streifendienst-Freigabe (DEFCON 1–3 automatisch an, 4/5 aus; SAPD/FIB ab Rang 8 manuell), mit Freigabe PD-Notrufe/-Meldungen auch an die Army; FIB-Aufgaben zuerst ans FIB, bei zu wenig FIB zusätzlich PD/Army. Außerdem sollen alle illegalen Aktivitäten Heat erzeugen.

**Entscheidung:** Alle Staatsmeldungen laufen über `fraction/state-alerts.ts` (`alertState('pd'|'fib')`). Freigabe in `fraction/army-patrol.ts` (V093); DEFCON 4/5 entzieht auch eine manuelle Freigabe (wörtlich gewünscht), bei DEFCON 1–3 kein manueller Entzug; DEFCON wird gespeichert. Heat-Quellen: Einbruch, Ladenraub, Schmuggel, Geldwäsche, Wilderei, Hehler (V092, Tipp-Text nach Aktivitätsart); Heat zu Drogen/Waffen/Schmuggel/Geldwäsche/Hehlerei = FIB-Aufgabe, Einbruch/Ladenraub/Wilderei/Schutzgeld = PD-Aufgabe. Hehler-Zugriff per F10 nach den Razzia-Regeln (Rang 5, Mindestzahl Beamte).

**Folgen:** Neue Meldungsstellen nutzen `alertState`. Klassifizierungstabelle: docs/specs/ARMYPAT-streifenfreigabe.md; Heat-Werte: docs/specs/HEAT2-alle-illegalen.md (alle in /settings).

## ADR-037 · Modul-Manifest für den Serverstart (14.12.2026)

**Kontext:** `main.ts` enthielt ~165 Importe und ~200 Lade-/Registrierungsaufrufe als Handliste; vergessene Registrierungen fielen nicht auf (Review docs/reviews/2026-12-14-architektur.md, Schwäche 4).

**Entscheidung:** Zentrales Manifest `src/server/modules.ts` mit drei Phasenlisten (`LOAD_STEPS`, `REGISTER_STEPS`, `START_STEPS`); die Array-Reihenfolge ist die Ausführungsreihenfolge. `after` wird nur dokumentiert und geprüft, nie automatisch umsortiert. Ladeschritte sind fatal, außer `optional` + `failMessage`. Keine Einträge in den Systemdateien, keine Parallelisierung (erst nach Messung).

**Begründung:** Die Startreihenfolge ist Verhalten (Tasten-Ketten, Hooks, Spawn- und Log-Reihenfolge) und soll an einer Stelle sichtbar und testbar bleiben.

**Folgen:** Neue Systeme werden in `modules.ts` eingetragen. Tests sichern die Reihenfolge gegenüber 30f2db9, die `after`-Angaben, fatal/optional und die Vollständigkeit aller exportierten register*/load*-Funktionen.

## ADR-036 · Account-Erstellung „First-Connect + Discord“ (Betreiber 13.12.2026)

Betreiberentscheidung (verbindlich): Accounts entstehen beim ersten Verbinden, gebunden an Rockstar-Lizenz (`account.fivem_license`) und Discord-ID (`account.discordID`). Kein Passwort mehr; Login automatisch, wenn Lizenz und Discord passen. Ergänzt ADR-004 (Passwort-Login bleibt nur für die einmalige Verknüpfung von RageMP-Accounts).

Umsetzung (`auth/connect.ts`, `auth/login.ts`, `auth/registration.ts`, `auth/discord-guild.ts`, Migration V064):
- **Verbinden (Deferrals):** Lizenz und `discord:`-Identifier sind Pflicht (Hinweis auf Discord-Desktop-App/Verknüpfung in FiveM). Bann gilt über die Lizenz **und** über jede gebannte Account-Zeile mit derselben Discord-ID. Account der Lizenz mit anderer Discord-ID, Discord-ID schon an einem anderen Account oder an einem Account mit anderer Lizenz → Abweisung mit Support-Hinweis.
- **Wege beim Login:** Lizenz bekannt → automatischer Login (Discord binden, falls `discordID = 0` und frei). Lizenz unbekannt, Discord-ID gehört einem RageMP-Account → Login-Fenster „Account verknüpfen“ (Name fest, einmalig altes Passwort). Sonst Auswahl „Neuen Account erstellen“ oder „Bestehenden Account verknüpfen“ (Name + Passwort).
- **Festlegung (Abweichung von „vollautomatisch“):** Ohne erkannten Account wird nicht sofort angelegt, sondern gefragt. Grund: Viele RageMP-Accounts haben `discordID = 0`; eine sofortige Neuanlage würde deren Lizenz an einen neuen Account binden und die Verknüpfung des alten Accounts unmöglich machen.
- **Neuanlage:** Mitgliedschaft im IslandV-Discord per Bot (`GET /guilds/{guild}/members/{user}`, Zeitlimit 5 s, Ergebnis 60 s zwischengespeichert, Fehler nicht). Name = `global_name`, sonst `username`, bereinigt (NFKC, nur Buchstaben/Ziffern/`_.-`, Leerzeichen → `_`, max. 32 Zeichen, leer → „Spieler“) und eindeutig (Zahl anhängen). Anlage in einer Transaktion, prozessweit nacheinander; UNIQUE-Konflikt beim Namen → neuer Versuch, bei der Discord-ID → Abweisung. `password` = '' (kein Passwort-Login möglich), `email` = ''.
- **Discord-Störung** bei Neuanlage → Abweisung „Discord-Prüfung gerade nicht möglich“. Bestehende Accounts bei optionaler Nachprüfung (`auth.discordRecheck`, Standard aus) → kommen trotzdem rein (nur „kein Mitglied“ weist ab).
- **Fehlende Bot-Konfiguration** (`islandv_discord_bot_token`/`islandv_discord_guild_id`): Warnung beim Start. Live → Neuanlage abgewiesen (Bestand loggt weiter ein). Testserver (`islandv_testserver`) → Mitgliedsprüfung übersprungen, Name aus dem FiveM-Namen; die bestehende Regel „Testserver nur für Teammitglieder“ bleibt, der neue Account wird angelegt und der Spieler mit Hinweis getrennt.
- **Mindestalter Discord-Konto:** `auth.discordMinAgeDays` (Standard 0 = aus), berechnet aus der Snowflake-ID, nur für Neuanlagen.
- **Multiaccount:** Geräte-Kennungen (`GetPlayerToken`) werden wie bisher bei jedem Login in `account_tokens` gespeichert (neu: `first_seen`). Bei Neuanlage mit Kennungen eines anderen Accounts: Account wird angelegt, Hinweis an Team ab Level 3 ingame, `log_anticheat`, Webhook `islandv_webhook_anticheat`. Kein Bann, keine Sperre.
- **V064:** `account_tokens.first_seen`, Index `idx_account_discord`, eindeutig `uq_account_discord` (virtuelle Spalte `discord_unique` = NULLIF(discordID, 0)) und `uq_account_username` – bei vorhandenen Dubletten wird der jeweilige Index nicht angelegt (Warnung mit SQL), Daten bleiben unverändert.

Folgen/offen: Der Gameserver legt weiterhin **keine Charaktere** an (Bestand: Website/UCP). Ein neuer Account sieht eine leere Charakterauswahl, bis eine Charakteranlage existiert – eigene Betreiberentscheidung nötig.

**Nachtrag 13.12.2026 – Charakteranlage im Spiel (Betreiber hat zugestimmt):** Charakterauswahl → „Neuer Charakter“, solange Anzahl < `account.maxCharacters` (V029). Serverseitig (`character/create.ts`): Name nur lateinische Buchstaben mit innenliegendem `-`/`'`, ohne Leerzeichen (Befehle trennen Vor-/Nachname am Leerzeichen), 2–24 Zeichen, erster Buchstabe groß, nicht nur Großbuchstaben, Vor- + Nachname eindeutig (Kollation, ohne Groß-/Kleinschreibung); Geburtsdatum als echtes Datum, gespeichert `TT.MM.JJJJ` wie Spaltenstandard/Personalausweis; Alter `charCreate.minAge` 18 / `charCreate.maxAge` 100 (im Bestand nicht belegt – Festlegung). Anlage in einer Transaktion (Account `FOR UPDATE`, Zählung, Name, INSERT mit `created = 0`, Startitems, `log_admin` Typ „Charakteranlage“), prozessweit nacheinander (kein UNIQUE-Index auf dem Namen). Startwerte aus den Spaltenstandards; Bank-ID, Telefonnummer, Spawn, Intro und Tutorial wie bisher beim Creator-Abschluss. Startitems `charCreate.startItem1–3` (Standard keine). Die Website/UCP kann weiterhin parallel anlegen; sie sollte dieselben Regeln prüfen.

**Nachtrag 13.12.2026 – Accountname = Discord-Name, Steam-ID binden (Betreiber):**
- **Namensabgleich** (`login.ts` `syncNameOnLogin`, `registration.ts` `syncAccountName`): bei jedem Login eines Accounts mit Discord-ID (auch RageMP-Bestand) nach der Doppel-Login-Reservierung, vor `finishLogin`. Quelle und Bereinigung wie bei der Neuanlage (Bot-Abfrage `global_name`, sonst `username`; `sanitizeUsername`). Unverändert, wenn der Name gleich ist oder eine Zahl-Variante (`Max2`), solange der Grundname einem anderen Account gehört (sonst Umbenennung bei jedem Login). Neuer Name eindeutig über `uniqueUsername` (eigener Account zählt nicht); Groß-/Kleinschreibung wird übernommen. `UPDATE` + `log_admin` (Typ „Accountname“, `before_value`/`after_value`, accID = target_account = Account) in einer Transaktion, prozessweit nacheinander mit der Neuanlage; ER_DUP_ENTRY (`uq_account_username`) → bis zu drei Versuche, sonst Name lassen + Warnung. Wartezeit höchstens 2 s (Bot-Zwischenspeicher 60 s; die Anfrage läuft im Hintergrund weiter und füllt den Zwischenspeicher). Bot fehlt, Störung, kein Mitglied, leerer Name, DB-Fehler → Name bleibt, Login läuft weiter. `p.accountName` und `log_login` erhalten den neuen Namen; eine zweite Sitzung desselben Accounts kann es wegen der Reservierung nicht geben. Charakternamen unberührt. Einstellung `auth.discordNameSync` (Server, Standard an).
- **Folge:** Website/UCP-Login mit Accountname + Passwort nutzt danach den neuen Namen; Befehle mit Accountname (`/unban <Name>`, `/setadmin <Name> …`) ebenso. Historische Logs behalten den alten Namen (Zuordnung über Account-ID bzw. log_admin „Accountname“).
- **Steam-ID (freiwillig):** gespeichert wie bisher in `account_identifiers` (type `steam`). Bann gilt über jeden gebannten/zeitgebannten Account mit dieser Steam-ID – beim Verbinden (`connectionVerdict`) und beim Login (`enterAccount`). Multiaccount-Hinweis (Team ab Level 3, `log_anticheat`, Webhook `anticheat`; keine Sperre) nur beim ersten Auftreten des Paares Account ↔ Steam-ID: geprüft vor `recordIdentifiers`; steht die Steam-ID schon am Account, wird nichts gemeldet – keine Drosseltabelle nötig, kein Spam. Paare aus der Zeit vor diesem Nachtrag werden nicht nachgemeldet. Der Text enthält die Steam-ID nicht (steht in `account_identifiers`). Ohne Steam passiert nichts.
- **Keine Migration:** Der Primärschlüssel `account_identifiers(type, value, account_id)` aus V001 deckt `WHERE type = ? AND value = ?` ab.

## ADR-035 · Neue Systeme und Wünsche 13.12.2026 (V047–V058)

Vom Betreiber freigegeben; Festlegungen der Umsetzung (zur Bestätigung):
- **Kredite (V050):** Anzahlung ≥ 20 %, Zins 8 %, Laufzeit 10/20/40 Paydays, Höchstkredit 25.000 × Level, 3 verpasste Raten in Folge → Pfändung. Fahrzeug bleibt gesperrt in der Verwahrstelle (keine Rückgabe an den Händler), DB erzwingt einen offenen Kredit je Art/Objekt. **Haus (Betreiberwunsch 13.12.2026, ersetzt Versiegelung/168 h): Hypothek** – 30 Tage Frist (`loans.mortgageDays`, Schnellmodus 20 min, `forfeit_at` in der DB), Haus bleibt nutzbar, Verkauf/Übertragung gesperrt; Auslösen = Restschuld vollständig tilgen (`/kredit`), keine Gebühr, Teilzahlungen erlaubt. Sichtbarkeit: Meldung bei Login und jedem Payday, Erinnerungen 14/7/3/1 Tag(e) + 3 h vorher (offline nachgeholt, `reminder_level`), Handy-Nachricht, roter Hinweis im Hausfenster und in `/kredit`, „du kannst jetzt auslösen“ bei genug Bankguthaben. Automatisches Auslösen nur per Opt-in (`/kredit automatisch an`). Nach Fristende Verstaatlichung: 50 % Preis − Restschuld (Fehlbetrag erlassen) + Mieteinnahmen, loan_log, log_admin (System), Meldung (offline beim Login). Admins: `/hypotheken` (Rang 1), `/hypothekverlaengern <ID> <1–30 Tage> <Grund>` (Rang 4, Admin-Log).
- **Weazel News (V051):** Firma über das Business-System, Zuordnung per Einstellung `weazel.businessId` (kein Migrations-INSERT, da Besitzer/Name/ID je DB verschieden). Werbung 1.000 $/Tag, 3 Plätze. NEWS-Fraktion unverändert (ungenutzt).
- **Jagd (V052):** Items 377–383, Jagdgewehr = Musket, Gebiete Paleto Forest/Chiliad, Wildhändler Bayview Lodge, Ziel ≈ 6.750 $/h netto. Koordinaten plausibel gewählt, nicht aus Projektdaten.
- **Erfolge (V053):** 28 Erfolge ohne Geld-/Item-Belohnung, Zustands-Erfolge (Stufe, Haus, Ehe, Lizenzen) rückwirkend.
- **Lifeinvader (V047):** Anzeigen persistent mit Ablauf 24 h, Meldungen 5/10 min; Rechte `support.moneyflow`, `welt.lifeinvaderModerate` ab Rang 3.
- **Türprotokoll (V054):** Aufbrechen wird bewusst nicht protokolliert (Metagaming); Aufbewahrung 30 Tage.
- **Dienstnummern (V058):** serverweit eindeutig über virtuelle Spalte `NULLIF(dienstnummer,'')` + UNIQUE; Laptop ab Rang 10, `/dienstnummer` ab Rang 9 wie Bestand; Log 30 Tage.
- **Marktplatz:** nur Initialen an den Client; die Suche findet keine Namen mehr (sonst wäre das Kürzel umgehbar) – Teilfunktion entfernt, Zustimmung offen.
- **Sperrzonen:** Kartenmarker hat Vorrang, ungültiger Marker → Ablehnung; Farben 59/63 (Alternative 76/38).
- **Unsichtbarer Berg:** Ursache unbelegt; Diagnose `/mapdiag` statt geratenem Fix. Vermutung Spielbuild 3751.
- **Boombox (V056):** Sender pflegt Rang 6+, feste Bestandssender entfallen (Stream-URLs nötig). Schließt OPEN-W4.

## ADR-034 · Visum-Stufen für Fraktionen, Balancing V5–V8, Diebstahl-Notruf (13.12.2026)

Betreiberentscheidungen vom 13.12.2026:
- **Visum (Charakter-Level):** Einladung in jede Fraktion als Rekrut (Rang 0) ab Visum 3. Rang ≥ 1 in Staatsfraktionen (IDs 1–10, inkl. NEWS) ab Visum 4, in Bad-Fraktionen (ID ≥ 11, `isBadFraction`) ab Visum 5. Geprüft beim Annehmen der Einladung und bei jeder Beförderung (online und offline); Herabstufen ungeprüft, Admins (/sf) dürfen mit Hinweis übersteuern. Werte als Einstellungen `fraction.recruitMinLevel/stateMinLevel/badMinLevel`.
- **Rang 0:** Ausrüstung wie Rang 1, Akte löschen erst ab Rang 1, Lohn = Rang-1-Lohn × `fraction.recruitPayFactor` (0,9).
- **Balancing V5–V8** (BALANCING.md): max. 2 Verarbeiter je Charakter, Gold 3/99 × 1 (Rucksack 1/249), Camper kocht nur mit Mitglied/Besitzer online und max. 1 je Gang/Zivilist (Heat 1,5; mit Luftfilter 0,6), Heat-Aufschlag nur Kokain/Joint/Goldbarren.
- **Busfahrer:** Personenbeförderungsschein (Spalte `transport`) statt LKW-Lizenz. **Jumppoint 22** „Rettungsbunker Fort“ → Army (V045).
- **Diebstahl:** Aufbrechdauer linear nach Fahrzeugpreis (Ober-/Untergrenzen einstellbar). Ab Beginn: Wegpunkt an Eigentümer und Schlüsselinhaber; Notruf über die vorhandene LSPD-Leitstelle (`addLspdCall`, Route-Button im Laptop), Titel „Modell (Kennzeichen)“, ein Notruf je Fahrzeug. Gestohlen verwahrte Fahrzeuge holt der Eigentümer gebührenfrei ab; die Abschleppfirma erhält dann keinen Anteil (kein Geld aus dem Nichts). Markierung dauerhaft in `character_vehicles.stolenImpoundOwner` (V046).

## ADR-033 · Gang-Gebiete, Mietwagen, Fahrzeugdiebstahl, Rekrut-Sperre (12.12.2026)
- Gebiete = vorhandene Gangwar-Orte (7), Besitz = letzter Sieger eines Schutzgeld-Kampfs dort; Startverteilung per `/gebiet setzen`. Für alle sichtbar (Laden-Blips sind es bereits). Einkommen in die Fraktionskasse nur mit ≥ 2 Mitgliedern online, Heat-Abschlag bis −50 %.
- Mietwagen (Betreiber: NPC + Business): zwei Schalter am LSIA (Ankunftsort neuer Charaktere), Mieten nicht persistent, Firmenflotte in `business_rental_fleet`.
- Diebstahl (Betreiber: NPC + Spieler temporär): NPC-Wagen kurzschließen und beim Hehler (nur Gangs) verkaufen; Spielerfahrzeuge nur fahren, Alarm + Leitstelle, Besitz bleibt, verlassen → Verwahrstelle. Staats-/Fraktionsfahrzeuge gesperrt.
- Diebstahl-Nachtrag 13.12.2026 (Betreiber): Aufbrechdauer linear nach Fahrzeugpreis zwischen Unter- und Obergrenze (`theft.*BreakSeconds`/`*BreakMaxSeconds`, Preisgrenzen `theft.breakPriceLow/High`; Schnellmodus = Untergrenze). Ab Beginn des Aufbrechens Meldung + Wegpunkt an Eigentümer und Schlüsselinhaber, ein Notruf „Modell (Kennzeichen)“ in der vorhandenen LSPD-Leitstelle (Laptop-„Route“) statt der separaten Alarmmeldung; solange offen kein zweiter. Gestohlen verwahrte Fahrzeuge holt der Eigentümer ohne die 5.000 $ ab (kein Abschleppfirmen-Anteil); Markierung nur im Speicher (keine Spalte in `character_vehicles`, Neustart = wieder Gebühr).
- Rekrut (Rang 0) in allen Fraktionen; sperrfreie Kündigung als Rekrut nur im öffentlichen Dienst (SAMD, SAPD, FIB, DMV, DOJ, Army).
- Log-Aufbewahrung: Geld-/Item-Logs abweichend vom Wunsch „täglich löschen“ 30 Tage (Kategorie B), weil der Support sie für Rückerstattungen und Dupe-Prüfungen braucht; einstellbar.

## ADR-032 · Log-Aufbewahrung nach Kategorien, Backups komprimiert und optional gespiegelt (12.12.2026)

**Entscheidung:** `core/log-retention.ts` kürzt täglich um 05:00 jede `log_*`-Tabelle auf ihre Frist – A Admin/Anti-Cheat/Sanktionen 90 Tage, B Geld/Handel/Items/Tod/Login 30 Tage, C von Spielfunktionen gelesen ≥ 7 Tage, D übrige Rohdaten 1 Tag (Einstellungen `logs.*`, Kategorie „Logs“). Gelöscht wird nur, wenn die letzte Sicherung jünger als 24 h ist, in Stapeln zu 5000 Zeilen. Datumsspalte live aus information_schema (Einfügezeitpunkt, sonst Tag/Monat/Jahr). Neue, nicht eingeordnete Tabellen werden nie geleert, sondern gemeldet. `log_lifeinvader` behält seine Bestandsregel (60 Tage). Backups werden mit gzip komprimiert (node:zlib, in der FXServer-Sandbox über PowerShell/.NET-GZipStream) und optional nach `islandv_backup_copy_dir` kopiert (gleiche Aufbewahrung).

**Begründung:** Betreibervorgabe (Admin-/AC-Logs 1–3 Monate, Rest täglich). B bleibt 30 Tage, weil der Support Rückerstattungen und Dupe-/Betrugsfälle nur mit Geld- und Item-Verläufen prüfen kann. Unbekannte Tabellen nicht zu löschen verhindert, dass eine neue Funktion ihre Daten verliert. Die Sicherungs-Sperre erfüllt „keine Löschung ohne Sicherung“.

**Folgen:** Die meisten Log-Tabellen haben keinen Index auf der Datumsspalte – jeder Stapel liest die Tabelle; bei großen Tabellen später per Migration Indizes ergänzen. Neue Log-Tabellen müssen in `LOG_TABLES` eingetragen werden (Test prüft das gegen den Servercode).

## ADR-031 · Neue Routenjobs Trucker, Lieferfahrer, Busfahrer – Routen im Code, Lohn in $/h (12.12.2026)
- Betreiber „Ja gerne“: drei neue Nebenjobs (IDs 7–9) auf der bestehenden Job-Struktur (Rathaus-Annahme, E am Depot, Jobfahrzeug −1002, Checkpoint-Client, Lohn über `workedMoney` zum Payday). Code: `economy/route-jobs.ts`, Daten `economy/route-jobs-data.ts`, gemeinsame Spawn-Mechanik/Job-Menü `economy/job-common.ts`.
- Routen und Orte im Code statt in `jobs`/`job_position`: Depot-Rückfahrt, Touren, Linienreihenfolge, Anhänger und Radien passen nicht ins Tabellenschema; so ist keine Migration nötig. Koordinaten wo möglich aus Projektdaten (garages_spawnpoint, fuelstation_fuelpumps, shop.fill*, ped), sonst im Code als „geschätzt – ingame prüfen“ markiert.
- Sicherheit serverseitig: Start nur mit Job, am Depot, mit Lizenz (Trucker/Bus LKW, Lieferfahrer PKW); Server wählt den Stopp und prüft Radius; eigenes Jobfahrzeug am Steuer (bzw. zu Fuß mit Wagen ≤ 60 m); Anhänger ≤ 30 m vom Stopp; Mindestzeit je Abschnitt = Luftlinie ÷ 160 km/h (Einstellung) gegen Teleport; Geld mit `roundMoney`.
- Werte als Einstellungen (Kategorie „Jobs“): `jobs.trucker.payPerKm` 80, `jobs.delivery.payPerStop` 120, `jobs.delivery.tourBonus` 100, `jobs.delivery.stopsPerTour` 5, `jobs.bus.payPerStop` 48, `jobs.route.maxSpeedKmh` 160.
- Bezugsgröße Müllmann (Bestand): 136 $/Stelle, 41 Punkte, mittlere Luftlinie 1.527 m × Straßenfaktor 1,3 ≈ 2,0 km bei ≈ 40 km/h ≈ 180 s + 8 s Arbeit + ≈ 10 s Anfahrt ≈ 18 Stellen/h ≈ **2.500 $/h**. Gärtner 95 $/Stelle bei 165 m mittlerem Abstand – stark vom Laufen/Caddy abhängig (≈ 2.500 $/h zu Fuß). Taxi zahlt der Kunde (kein Systemgeld) und ist nicht vergleichbar.
- Trucker: 9 Ziele, mittlere Luftlinie Hafen↔Ziel 6,51 km (3,7–9,0 km → 295–722 $ je Fahrt), Straße ≈ ×1,3; je Fahrt ≈ 45 s Rangieren/Abladen. Bei 55/65/80 km/h Schnitt 6,0/7,0/8,5 Fahrten/h × 6,51 km × 80 $ ≈ **3.130 / 3.650 / 4.400 $/h** (Ziel 3.000–4.000; 80 km/h Schnitt mit Anhänger ist die Obergrenze). Hin- und Rückfracht werden bezahlt.
- Lieferfahrer: 17 Stadtstopps, Tour 5 Pakete (nächster-Nachbar-Reihenfolge ab Depot, zurück zum Depot) im Mittel 6,9 km Luftlinie (Simulation 20.000 Touren), Straße ×1,35, je Paket ≈ 44 s Parken/Laufen/Übergabe. Bei 40/50/60 km/h 3,3/3,9/4,4 Touren/h × (5 × 120 $ + 100 $) ≈ **2.300 / 2.720 / 3.100 $/h** (Ziel 2.500–3.000).
- Busfahrer: Linie 1 mit 8 Haltestellen, Runde 3,93 km Luftlinie, Straße ×1,35, je Halt ≈ 16 s (5 s Fahrgastwechsel + Bremsen/Anfahren). Bei 35/45/55 km/h 43/52/61 Halte/h × 48 $ ≈ **2.050 / 2.500 / 2.900 $/h** (Ziel ≈ 2.500).
- Alle Rechnungen sind Schätzungen ohne Spieltest; nach den ersten Ingame-Fahrten die Sätze im Einstellungs-Panel nachziehen.

## ADR-030 · Ingame-Einstellungen über ein Register mit Einheiten (12.12.2026)
- Jede Einstellung meldet sich im Code mit Typ, Grenzen und Standard an; ohne DB-Eintrag gilt exakt der bisherige Wert. So bleibt nachvollziehbar, was änderbar ist, und das Panel braucht keine eigene Liste.
- Zeiten werden in Minuten bzw. Stunden eingestellt (lesbar), der Code rechnet in seine Einheit um. Die Stellen lesen den Wert beim Ereignis (Getter statt Konstante), daher wirkt eine Änderung ohne Neustart; bereits laufende Zähler bleiben unverändert.
- Ausgenommen sind Takt-Timer, die Produktionsmengen bestimmen (Änderung wäre Balancing, gehört zu /balance-Entscheidungen), und Convars, die Eigenschaften des Servers sind (Autoneustart, Backups, Testserver).

## ADR-029 · Neues Design als Ebene über dem Bestand, Umschalter je Spieler (12.12.2026)
- Betreiber: beide Varianten bleiben, Spieler wählen selbst, dazu ein Server-Standard. Die alten Stylesheets werden deshalb nicht angefasst; das neue Design liegt in `ui/src/style/theme/` und greift nur mit `body.theme-new`.
- 115 Komponenten von Hand umzustylen wäre fehleranfällig und hätte Lücken gelassen. Der Bestand nutzt aber eine kleine, einheitliche Palette (rund 3.800 Farbangaben, die meisten aus etwa 30 Tönen). Ein Generator überträgt diese Palette deshalb auf Theme-Variablen. Jede Theme-Datei wird genau dort und genauso (`scoped`) eingebunden wie ihre alte Datei, sonst würden gleiche Klassennamen verschiedener Fenster ineinandergreifen (z. B. `.inv_*` in Inventar und Kleidungsladen).
- Handgestaltete Fenster (`theme/windows/`) ändern die Form, nicht die Maße: Höhen bleiben, weil Fensterlogik teils darauf rechnet.
- Einstellungen, die der Betreiber ingame ändern soll, laufen über ein Register mit Typ und Grenzen (`core/server-settings.ts`, Tabelle `server_setting`). Ohne Eintrag gilt der Code-Standard, es ändert sich also nichts, bis jemand umstellt.

## ADR-028 · Gruppenchats als eigene App, Mitgliedschaft am Charakter (12.12.2026)
- Eigene App „Gruppen“ statt Umbau der SMS-Ansicht: Die SMS-Logik (zwei Nummern je Chat) bleibt unverändert, Gruppen brauchen Rollen und Mitgliederverwaltung.
- Mitgliedschaft hängt an der Charakter-ID, angezeigt wird wie bei SMS Kontaktname bzw. Nummer; die Nummer wird beim Senden aktualisiert.
- Nachfolge beim Verlassen des Main-Admins automatisch (dienstältester Admin, sonst dienstältestes Mitglied), damit keine Gruppe ohne Leitung bleibt.
- Grenzen (20 Mitglieder, 10 Gruppen, 50 Nachrichten Verlauf) gegen Spam und Speicher.

## ADR-027 · Army-Radar mit setzbaren Radarstationen (12.12.2026)
- Die Kontrollturm-Position der Army-Basis steht weder im Bestand noch in der Datenbank (die Army-Interaktion liegt in Bolingbroke). Statt Koordinaten zu raten, setzt die Administration Radarstationen ingame; mehrere sind möglich (z. B. Zancudo-Tower und eine Coast-Guard-Wache).
- Sicht für alle Spieler in Army-Booten/-Luftfahrzeugen (Betreiber); die Radarstation gilt ebenfalls für alle, die darin stehen (Zugang regelt der Ort).
- Abfangen nur für Fraktionsmitglieder; die Markierung läuft unabhängig von der Radarsicht der Empfänger 2 min mit 4 Meldungen, Abklingzeit je Spieler 3 min ab dem Befehl.
- Der Server sendet die Kontakte (alle 30 s, wie gefordert) statt dass Clients Fahrzeuge suchen: Mit OneSync kennt ein Client ferne Fahrzeuge gar nicht.
- Blip-Symbole aus der vorhandenen Leitstellen-Zuordnung (vehicleType 2/3/4).

## ADR-026 · Eine Heat für Produktion und Verkauf, Preisaufschlag, Razzia macht Händler neutral (12.12.2026)
- Betreiber: Heat soll nicht nur für Händler sein (Produktion zählt mit), und je höher die Heat, desto mehr zahlt der Händler. Ein zwischenzeitlich gebautes zweites System „Heat je Händler“ wurde auf Wunsch wieder entfernt.
- Heat gehört der Gang bzw. dem Zivilisten. Der Preisaufschlag richtet sich nach der Heat des Verkäufers: Wer viel produziert, verdient mehr, wird aber eher von der Polizei gefunden.
- Razzia nutzt den vorhandenen Dealer-Kampf; SAPD und FIB zählen zusammen, der Staat bekommt keine Gangwar-Sperren. Gewinnt der Staat: Händler neutral, Heat der Besitzer-Gang 0, Händler 3 h geschlossen (`dealer_raid`, übersteht Neustarts).
- Neutrale Händler wechseln per Erpressung ohne Kampf den Besitzer; danach 5 Tage Schutz wie nach jedem Kampf.
- V022 und die zwischenzeitliche Heat-Tabelle waren noch nirgends angewendet (Live-DB auf V013) und wurden ersetzt.

## ADR-025 · Farming: Faktoren im Code, Skill mit Rücksetzregel (12.12.2026)
- Tempo (Ernte ×1,5 schneller) und Verarbeitung (×1,5 länger) als zentrale Faktoren in `economy/farming.ts`, nicht als DB-Änderung: Die 175 Feld- und 17 Verarbeiter-Zeilen bleiben, die Faktoren sind an einer Stelle nachvollziehbar und leicht änderbar.
- Ausnahme Dreck-Preis (V021, mit Backup): Direktverkauf ohne Verarbeiter würde durch schnelleres Ernten +50 % Geld bringen; der Preis wird nur vom alten Wert 5,40 $ geändert.
- Skill zählt Ernte-Durchläufe (nicht Stückzahl), damit Speed/Bonus den Fortschritt nicht beschleunigen. Bonus probabilistisch gerundet (im Mittel exakt +10/+20 %). Volle Tasche zählt nicht.
- Rücksetzregel nach Betreiber: alter Skill fällt auf den Anfang seiner Stufe und wird erst ersetzt, wenn die neue Farm Stufe 2 erreicht. Nur ein Zwischenstand; wechselt man zu einer dritten Farm, beginnt der Zwischenstand neu.

## ADR-024 · Fraktions-Einzelrechte: Rangschwelle + Vergabe, Speicher-Abbild (12.12.2026)
- Jedes Einzelrecht behält die bisherige feste Rangschwelle (`minRank`), ab der es automatisch gilt. Die Leitung (Rang ≥ 10) kann es zusätzlich an niedrigere Ränge vergeben. So ändert sich für bestehende Ränge nichts.
- Rechte hängen an Charakter UND Fraktion (`fraction_member_rights`, V020). Nach einem Wechsel oder einer Entlassung zählen sie nicht mehr; eine Lösch-Kaskade ist nicht nötig.
- Die Tabelle wird beim Start einmal ins Speicher-Abbild geladen und bei jeder Vergabe mitgeführt. Synchrone Prüfungen wie die Lagerentnahme im Inventar brauchen so keine DB-Abfrage. Ohne geladenes Abbild (Tests) fragt `hasMemberRight` die DB.
- Business: Die Ränge (Mitarbeiter, Finanzmanager, Manager) sind dort selbst die Rechte und liegen schon im Verwalten-Fenster. Weitere Business-Einzelrechte gibt der Bestand nicht her, deshalb wurden keine erfunden.

## ADR-023 · Geld in ganzen Dollar (12.12.2026)
- Betreiber: kaufmännisch runden, vorher Backup. `roundMoney`: erst auf Cent (Gleitkomma-Reste), dann x,5 von null weg.
- Zentrale Rundung an allen Buchungsstellen: `bankTransaction`/`handTransaction`, `bookFractionMoney`, Business-Bank, Haus-Einnahmen, Autohaus-Kasse, Nebenjob-Lohn, Log-Einträge. Eingaben aus dem Client (`parseAmount`, neues `arg.money`) werden ebenfalls gerundet; unter 0,50 $ wird abgelehnt.
- Sätze bleiben mit Cent (farming_sell.price, vehiclePayment, Literpreise, Händler-Faktoren), weil Runden dort die Wirtschaft verschieben würde (z. B. KFZ-Steuer 0,03 $ → 0 $). Das Ergebnis jeder Rechnung wird gerundet.
- Folge: Bei Aufteilungen (94 % / 5 % / 1 %) kann die Summe der gerundeten Anteile 1 $ vom Gesamtbetrag abweichen.
- Migration mit neuem `backupFirst`: Der Runner erstellt vorher ein Vollbackup (wird von der Aufbewahrung nie gelöscht). Scheitert es, werden V019 und spätere Migrationen ausgelassen, der Server startet trotzdem.

## ADR-022 · Balancing über Datenbank statt Ressourcen-Dateien (12.12.2026)
- Waffenschaden: Der Server rechnet den Schaden ohnehin selbst (weapons/damage.ts) – ein Faktor je Waffe aus `weapon_balance` ist damit manipulationssicher und wirkt ohne Neustart.
- Handling: Statt `handling.meta`-Streaming (Neustart nötig) setzt der Fahrer-Client `SetVehicleHandlingFloat` für das Fahrzeug, in dem er sitzt. Nur 10 freigegebene Felder mit Grenzen; Originalwerte merkt sich der Client je Modell für „zurück auf Standard“. Clientseitig manipulierbar wie jedes Fahrverhalten – Geschwindigkeit bleibt durch den SpeedCap und den Anti-Cheat geschützt.
- Jede Änderung wird mit Vorher/Nachher protokolliert und kann zurückgenommen werden.

## ADR-021 · Benannte Admin-Rechte, Rechte-Panel, Zusatzrollen (12.12.2026)

Problem: Rund 110 Stellen prüften `adminLevel(p) < N` mit fest eingebauten Zahlen. Der Betreiber will je Rang ingame festlegen, was erlaubt ist, und Zusatzrollen (Eventverwaltung, Gamedesign, Fraktionsverwaltung) unabhängig vom Rang vergeben.

Entscheidung:
- Jede Berechtigungsprüfung fragt `can(p, 'bereich.aktion')` (`src/server/core/rights.ts`). Jedes Recht wird dort angemeldet, wo es geprüft wird (`defineRights` am Modulanfang). So gibt es keine zentrale Liste, die veralten kann; der Katalog entsteht beim Laden.
- **Standard = bisherige Schwelle.** `admin_rank_rights` speichert nur Abweichungen vom Standard. Eine leere Tabelle bedeutet exakt das alte Verhalten, und ein „Zurücksetzen“ löscht nur Zeilen.
- **Rang 8 (Projektleiter) hat immer alle Rechte und ist im Panel nicht einstellbar.** So kann sich niemand aussperren. Nur Rang 8 öffnet das Panel (`/rechte`).
- Zusatzrollen geben die Rechte, die bei der Anmeldung `roles: [...]` nennen. Teamverwaltung und Fraktionsverwaltung bleiben in `account.teamver/frakver` (bestehende Befehle `/settv`, `/setfv` funktionieren weiter). Eventverwaltung und Gamedesign stehen in `account_roles`.
- Nicht umgestellt (keine Berechtigungen): Anzeige des Rangnamens, Payday-Zuschuss je Rang, Empfängerlisten für Team-Meldungen, Rang-gegen-Rang-Vergleiche.
- Rechtschlüssel sind dauerhaft (stehen in der DB) und dürfen nicht umbenannt werden. Ein entferntes Recht hinterlässt nur eine wirkungslose Zeile.

Admin-Log: `log_admin` bekommt Rang, Ziel-Account, Ort/Dimension und Vorher/Nachher (V016). Bestehende Zeilen bleiben. Jeder Eintrag geht zusätzlich gesammelt (alle 5 s, höchstens 10 je Nachricht wegen des Discord-Ratenlimits) an den Webhook `islandv_webhook_admin`.

Verwarnungen/Zeitbann: Tabelle `account_warn`, `account.warns` zählt die aktiven. `/tban` setzt `account.timeban`, das der Login schon immer prüfte. Keine automatische Strafe ab einer Warn-Anzahl (ADR-019: keine Auto-Banns); ab 3 aktiven Verwarnungen wird nur das Team informiert.

**Nachtrag 14.12.2026 (RIGHTS, V085, Betreiberwunsch):** Statt Häkchen je Rang ein Mindestrang je Recht (gilt ab diesem Rang aufwärts, 8 = niemand außer Projektleiter); Tabelle `admin_right_min_rank` (nur Abweichungen). `admin_rank_rights` bleibt als Sicherung, wird nicht mehr gelesen. Überführung: niedrigster Rang mit dem Recht; höhere Ränge mit entzogenem Häkchen bekommen es dazu (gewollt). Team-Mute je Account (`voice_team_mute`), Recht `voice.teammute`.

## ADR-042 · Slot-Inventar als Anordnung über den bestehenden Mengen-Tabellen (15.12.2026)

**Entscheidung:** Das Slot-Inventar (SLOTINV, Betreiberwunsch) speichert nur die **Anordnung** der Stapel in einer neuen Tabelle `inventory_slot_layout` (Migration V101). Die Mengen bleiben in den 13 bestehenden Inventartabellen (`BAG_TABLES`) und sind weiter die einzige Quelle. `ItemBag` gleicht die Anordnung nach jeder Änderung ab (`SlotLayout.sync`).

**Begründung:** Alle Systeme (Shops, Jobs, Labore, Tausch, Belohnungen …) arbeiten über `add/take/amount`. Ein Umbau der Mengen-Tabellen auf Slot-Zeilen hätte jedes System berührt und eine strukturelle Datenmigration verlangt. Die Anordnung als eigene Schicht ändert keine Bestandsdaten, ist jederzeit verwerfbar (Neuaufbau aus der Einfügereihenfolge) und kann keine Items erzeugen oder vernichten: Weicht sie ab, gelten die Mengen.

**Folgen:** Volle Slots legen Überlauf-Stapel hinter dem Limit an statt Items zu verlieren. Die Limits werden erst mit `inventory.slotsEnforced` durchgesetzt, also wenn die Slot-Oberfläche da ist (Phase 3). Zusätzliche Schreibvorgänge je Item-Änderung (ein Upsert/Delete je geändertem Slot, zusammengefasst wie bei `PersistentBag`). Konzept: `docs/specs/SLOTINV-slot-inventar.md`.

**Umsetzung abgeschlossen (15.12.2026, Phasen 1–5):** Slot-Events laufen über die bestehenden Buchungswege mit Slot-Hinweisen (kein zweiter Buchungsweg); Schnelltasten . , - sind die ersten drei Taschenfelder (`press_hotbar`), leere Felder . , behalten das bisherige Verhalten (Weste/Verband aus Tasche oder Rucksack). Lager ohne eigene Bag (Labor-Loot, Humanlabor, Staatsbank, Szenario-Lager, Flecca) bekommen **keine** gespeicherte Anordnung: Ihre Inhalte gehören zu Sondersystemen mit eigener Logik; die Oberfläche zeigt sie als Raster in Listenreihenfolge, Ziehen/Wegwerfen dort weiter über inventory_moveItem/dropItem. `inventory.slotsEnforced` bleibt aus, bis der Betreiber das Raster ingame geprüft hat.

## ADR-043 · Serverzeitzone im Code statt Systemzeitzone (17.12.2026)

**Anlass:** Der VPS läuft auf UTC. Alle festen Uhrzeiten (Primetime 18–23 Uhr, Neustarts 12:00/02:00, Ladenöffnungszeiten,
Payday, Lotto, Wettbewerbe, Log-/Backup-Zeiten) lagen im Winter eine Stunde hinter der deutschen Zeit (Beispiel: Neustart
23:54 deutscher Zeit plante noch einen Heli-Absturz „22:55“). Betreiberentscheidung: „lieber im Code lösen“ statt
`timedatectl` auf dem VPS.

**Entscheidung:** `src/server/core/timezone.ts` setzt `process.env.TZ` aus der Convar `islandv_timezone` (Standard
`Europe/Berlin`, Sommer-/Winterzeit automatisch) als **erster Import** in `main.ts` (`core/timezone-init.ts`). Jede neue
DB-Verbindung setzt `SET time_zone = '<Versatz>'` (z. B. `+01:00`), damit `NOW()`/`CURDATE()` zu den Zeiten aus Node
passen. Ungültiger Zonenname → Warnung beim Start, Systemzeitzone bleibt.

**Begründung:** Eine Stelle für alle Systeme, kein Umbau der ~40 Stellen mit `getHours()`/`setHours()`; unabhängig
davon, auf welchem Host der Server läuft. Numerischer Versatz statt Zonenname in MariaDB, weil die Zonentabellen dort
meist nicht geladen sind.

**Folgen:** Einmalig gelten in DATETIME-Spalten bisher in UTC geschriebene Zeitpunkte (z. B. Bann-Ende, Ablaufzeiten) als
deutsche Zeit, also eine Stunde früher. TIMESTAMP-Spalten bleiben korrekt (MariaDB rechnet um). FXServer teilt sich den
Node-Prozess mit anderen Ressourcen (z. B. txAdmin-Monitor); deren `Date`-Zeiten stehen danach ebenfalls in deutscher Zeit.
Lange offene DB-Verbindungen behalten beim Wechsel Sommer/Winter den alten Versatz, bis sie (spätestens nach 60 s
Leerlauf) neu aufgebaut werden.

## ADR-044 · Regelwerk-Rolle über Discord-REST, Startpaket je Account, Closed-Alpha-Erfassung (17.12.2026)

**Anlass (Betreiber):** Account-Erstellung nur für Discord-Mitglieder, die das Regelwerk angenommen haben: Klick auf den
Button „Akzeptieren“ unter der Nachricht 1456737836740116512 im Channel 892457691287527494 → Rolle 1456731947564007458
(erste Fassung über Reaktionen – Betreiber: „nicht durch Reaktionen“, der Button ist schon da). Closed Alpha für jeden mit
dieser Rolle; zum Release Wipe von Geld/Besitz (Accounts bleiben) mit Alpha-Belohnung; Neue sollen nicht bei 0 starten
(„Startpaket + Login-Tage“).

**Entscheidung:**
- **Gateway-Verbindung** (Kern `auth/discord-bot-core.ts`) mit dem vorhandenen Bot-Token und dem in Node 22
  eingebauten WebSocket (node_version '22', keine neue Abhängigkeit). Button-Klicks liefert Discord nur über das Gateway
  oder einen öffentlichen HTTPS-Endpunkt (Interactions Endpoint URL) – Letzterer bräuchte ein TLS-Zertifikat und eine
  Domain vor dem VPS. Klick → sofort „Antwort folgt“ (nur für den Nutzer sichtbar, 3-s-Frist), Rolle per REST, Ergebnis
  als Text; Vermerk in `discord_rules_accepted` (V116), Zwischenspeicher der Mitgliedsabfrage dieses Nutzers verworfen.
- **Eigene Button-Nachricht:** Discord liefert Klicks nur an die Anwendung, die die Nachricht gepostet hat – die
  vorhandene Regelwerk-Nachricht stammt von einem anderen Bot (Betreiber 17.12.2026). Unser Bot postet deshalb darunter
  eine kurze Nachricht mit Button „Akzeptieren“ (Konsolenbefehl `islandv_regelwerk_button`, nur Server-Konsole/txAdmin,
  der Betreiber entscheidet, wann). Erkannt wird der Button an seiner festen Kennung `islandv_rules_accept`, nicht an
  der Nachrichten-ID; neu gepostete Nachrichten funktionieren ohne Konfiguration.
- **Eigener Dienst auf dem VPS** (Betreiber 17.12.2026: „Der Button soll immer funktionieren … die gesamte Bot-Funktion
  nur über den VPS, weil dieser dauerhaft läuft“). Erste Fassung lief im FXServer und war bei jedem Neustart 1–2 min
  offline. Jetzt: `src/server/discord-bot/main.ts` → `dist/discord-bot.js`, systemd-Dienst `islandv-discord-bot`
  (Restart=always), läuft mit dem Node des VPS (≥ 22, schon für den Build vorhanden – keine neue Laufzeit, keine neue
  Abhängigkeit). Liest dieselben Convars aus `~/fivem/data/server.cfg` samt `exec secrets.cfg` (Token bleibt nur dort).
  Nach jedem erfolgreichen Update startet ein systemd-Path-Unit den Bot neu (wenige Sekunden). Der Spielserver hält keine
  Gateway-Verbindung mehr (sonst bekämen zwei Verbindungen denselben Klick); er prüft nur die Rolle bei der
  Account-Erstellung und kann den Button weiter posten (`islandv_regelwerk_button`, gleichwertig
  `node dist/discord-bot.js post-button`). Fehlt die Rolle im 60-s-Zwischenspeicher, fragt die Erstellung einmal frisch
  bei Discord nach.
- **Eigenes Regelwerk** (Betreiber 17.12.2026: „ein vernünftiges Regelwerk … gängigste Discord-Regeln sowie die gängigsten
  RP-Server-Regeln“, „schöner darstellen“): `auth/rules-text.ts`, §1–§8, die bisherigen Regeln 6.1–6.3 als 8.1–8.3. Der
  Bot postet es als Embeds (Befehl `post-rules`), der Button steht unter der letzten Nachricht. Einzelne Werte (z. B.
  Mindestalter 16) sind Vorschläge und im Text änderbar.
- **„Fehlgeschlagen“ heißt nicht angenommen** (Betreiber 17.12.2026): Kann der Klick nicht binnen 3 s bestätigt werden,
  sieht der Nutzer „Interaktion fehlgeschlagen“ – dann wird auch keine Rolle vergeben. Vorübergehende Störungen bei der
  Rollenvergabe (Netz, 429, 5xx) werden bis zu dreimal versucht; erst danach „konnte nicht vergeben werden“, ohne Vermerk.
- Gezählt wird die Rolle aus der Mitgliedsabfrage, nicht der DB-Vermerk: Nimmt das Team jemandem die Rolle weg, bleibt
  er draußen, bis er erneut auf „Akzeptieren“ klickt. Bestehende Accounts werden nicht gesperrt (nur die Erstellung).
- Startpaket **je Account** statt je Charakter (sonst über neue Charaktere farmbar), Sperre über den Primärschlüssel von
  `account_starter` vor der Gutschrift (V117); Login-Bonus über ein bedingtes UPDATE (je Kalendertag einmal). Werte nach
  BALANCING.md in `/settings` → Einsteiger.
- Alpha-Teilnahme (`account_alpha`, Spieltage) wird erfasst, solange `alpha.active` an ist. **Wipe und Belohnung sind
  noch nicht umgesetzt** – das braucht vor dem Release eine eigene Entscheidung (was genau zurückgesetzt wird, welche
  Belohnung, Mindest-Spieltage) und ein Backup.

**Folgen:** Der Bot braucht im Discord „Rollen verwalten“, seine Rolle muss über der Regelwerk-Rolle stehen, und zum Posten
des Buttons im Regelwerk-Channel „Kanal ansehen“ + „Nachrichten senden“. IDs sind per Convar änderbar
(`islandv_discord_rules_channel/_message/_role`), Standard sind die IDs oben. Der Bot-Dienst darf nur **einmal** laufen
(ein zweiter Prozess mit demselben Token bekäme denselben Klick; der langsamere könnte ihn nicht mehr bestätigen).

## ADR-045 · Discord-Rollen und -Mitgliedschaften folgen dem Spiel (17.12.2026)

**Anlass (Betreiber):** Adminrang und Zusatzränge ingame → gleiche Rollen im Discord; Fraktionsrang R10+ → „Leader“;
ehemaliges Team → „Ehrenmitglied“. Zwei weitere Discords (Team, Fraktionen): wer Team bzw. Fraktion wird, wird eingeladen
und bekommt seine Rollen (je Fraktion eigene Rolle, Leader-Rolle, eigener Bereich); wer nicht mehr dazugehört, wird
gekickt – außer Fraktionsverwaltung und ab Superadministrator auf dem Fraktions-Discord („sollen weiterhin
überwachen“). „Egal ob via ACP oder ingame /settings … sollen sie auch auf den Discord-Servern sowie in der Datenbank
alles übernehmen.“ Antworten 17.12.2026: Einreisebeamter/Eventverwaltung als Rollen anlegen; Ausnahme ab Rang 6; erst
Probelauf; Einladung per Einmal-Link als DM.

**Entscheidung:**
- **Datenbank ist die einzige Quelle.** Der Bot-Dienst (ADR-044) gleicht alle `discord.syncSeconds` (Standard 60 s) und
  sofort nach jedem Beitritt (Gateway-Intent GUILD_MEMBERS, in der Anwendung freigeschaltet) ab:
  `account.adminLevel/teamver/frakver`, `account_roles`, `characters.fractionID/fracRank`, `fraction`. Damit wirkt jede
  Änderung – Spiel, /settings, später ACP – ohne eigene Schnittstelle auf alle drei Discords. `/sf` speichert Fraktion
  und Rang dafür jetzt sofort (vorher erst beim nächsten Speichern des Charakters) und prüft, ob die Fraktion existiert.
- **Nur verknüpfte Nutzer, nur verwaltete Rollen:** Abgeglichen wird nur, wer per `account.discordID` mit einem Account
  verknüpft ist, und nur die Rollen aus `discord-bot/role-sync.ts` (Ränge, Team, Zusatzrollen, Leader, Ehrenmitglied,
  Fraktionsrollen). Entwickler, Booster, Bürger usw. und nicht verknüpfte Nutzer bleiben unangetastet; Bots und der
  Eigentümer eines Discords werden nie geändert oder gekickt.
- **„Ehrenmitglied“:** `discord_team_history` (V118) vermerkt jeden, den der Bot als Team sieht – ingame oder mit einer
  Team-Rolle im Haupt-Discord (so zählen auch Teammitglieder von vor dem Bot). Nicht mehr Team → Ehrenmitglied statt
  Teamrollen; wieder Team → Ehrenmitglied fällt weg.
- **Fraktions-Discord** (IslandV | Fraktions Discord, Stand 17.12.2026): Rolle je Fraktion (Name wie in `fraction`; ein
  Zusatz in eckigen Klammern wie „[NOCH NICHT!]“ zählt nicht), Gruppenrolle „Staatsfraktion“ (SAMD, SAPD, FIB, DMV, GOV,
  ARMY) bzw. „Badfraktion“ (ab 11), allgemeine Rolle „Leader“ ab Rang 10, dazu die dort vorhandenen Teamränge
  (Projektleiter, Manager, Superadministrator, Fraktionsverwaltung). Fehlt einer Fraktion Rolle oder Bereich, legt der
  Bot sie an: Rolle + private Kategorie „💬 | <Name>“ (#informationen, #chat, 🔊 Talk); vorhandene werden übernommen und
  nicht umbenannt. Team-Discord: „Guide“ wird nicht verwaltet (siehe offene Frage Einreisebeamter). `discord_fraction_map` merkt die IDs:
  Umbenennung → Rolle/Kategorie folgen. **Der Bot löscht nie Rollen oder Kanäle** (Betreiber 17.12.2026: „löschen …
  sollte nicht funktionieren … das gesamte System soll sicher sein“): fehlt eine Fraktion in der Datenbank, steht nur ein
  Hinweis im Journal – ein Lesefehler darf keinen Discord leeren.
- **Sicherungen:** Probelauf als Standard (`discord.syncLive` aus): nur Journal, nur bei geändertem Plan. Mehr als
  max(3, 25 % der verknüpften Mitglieder) Kicks in einem Durchlauf → keine Kicks; mehr als max(5, 25 %) Mitglieder mit
  Rollen-Entzug → kein Entzug (nur Vergabe); jeweils Warnung (z. B. leere DB-Abfrage, versehentlich zurückgesetzte Ränge).
  Lädt der Spielstand nicht, entfällt der ganze Durchlauf. Bot legt nur fehlende Rollen an, löscht keine.
  Einladung höchstens alle `discord.inviteDays` Tage je Nutzer und Discord (`discord_invite`).
- **Einladung per DM:** Ein Bot kann niemanden ohne dessen Zustimmung auf einen Server setzen (nur mit OAuth-Scope
  `guilds.join` – kommt mit dem Discord-Login der Website/UCP). Bis dahin Einmal-Link per DM; wer DMs geschlossen hat,
  wird im Journal vermerkt.

**Folgen:** Team- und Fraktions-Discord brauchen den Bot mit Administrator-Recht; IDs per Convar
`islandv_discord_team_guild` / `islandv_discord_fraction_guild`. Fraktionen anlegen/bearbeiten/löschen ingame bzw. im ACP
folgt als eigener Schritt (viele Systeme hängen an festen Fraktions-IDs); der Discord-Teil ist damit schon abgedeckt.

## ADR-046 · Fraktionen verwalten: anlegen, bearbeiten, archivieren statt löschen (17.12.2026)

**Anlass (Betreiber):** „Via ingame /settings oder später über ACP soll man Fraktionen erstellen, bearbeiten oder löschen
können … spieler entsprechend aus der Fraktion entfernen sowohl ingame als auch discord“; „löschen von adminrängen oder
fraktionen sollte doch nicht funktionieren … das gesamte System soll sicher sein“; neue Fraktion → Rollen im
Fraktions-Discord, „die Farbe muss passen“. AskUserQuestion 17.12.2026: „Archivieren“, ACP über den Spielserver,
Reihenfolge Fraktionen → Adminränge → Website/UCP → ACP → GOV.

**Entscheidung:**
- Eine Logik (fraction/manage.ts) für /settings, Befehl `/fraktionadmin` und später ACP. Das ACP ruft dieselben
  Funktionen über den Spielserver auf. Rechte: `fraction.manage` (ab Manager oder Fraktionsverwaltung), `fraction.archive`
  (ab Projektleiter).
- **Anlegen:** Der Typ bestimmt den ID-Bereich (1–10 Staat, 11–30 Gang, 31–40 Waffen-Gang), weil viele Systeme am
  ID-Bereich hängen. Vergeben wird die kleinste freie ID; archivierte und vorhandene DB-Zeilen zählen als belegt. Der Name
  ist eindeutig (auch gegenüber archivierten). Die Farbe kommt aus einer festen Liste (shared/fraction-colors.ts): Blip-Farbe plus angenäherte
  Discord-Rollenfarbe.
- **Löschen gibt es nicht.** Archivieren (V119 `fraction.archived`) nimmt alle Mitglieder heraus (online: Waffen,
  Dienstflags, Meldung; DB: wie Kündigung, Dienstidentität frei, in einer Transaktion) und setzt Gebiete, Schutzgeld-Läden
  und Händler neutral. Geld, Lager, Fahrzeuge und Logs bleiben, die Zeile bleibt (Fremdschlüssel). Archivierte stehen nicht
  in `fractionById` und gelten damit für alle Systeme als nicht vorhanden (/sf, Einladungen, Zahltag, Gangwar).
  Wiederherstellen ist jederzeit möglich, ohne Mitglieder.
- **Geschützt:** Die Grundfraktionen 1–7 (fest verdrahtete Dienste) lassen sich nicht archivieren, ebenso keine Fraktion
  im laufenden Gangwar.
- **Discord:** Der Bot legt fehlende Rollen mit der Fraktionsfarbe an. Eine im Spiel geänderte Farbe überträgt er
  (`discord_fraction_map.color`); von Hand gesetzte Farben übernommener Rollen bleiben. Archiviert: Die Rolle wird allen
  entzogen, Rolle und Kanäle bleiben. Der Bot löscht nie etwas (ADR-045).

**Offen:** Adminränge dynamisch (neuer Rang → Rolle in Team- und Haupt-Discord), ACP/Website (ADR folgt). Bei
Archivierung einer großen Fraktion kann die Massen-Entzug-Sperre (ADR-045) greifen; dann Rollen von Hand entziehen oder
den Abgleich einmal mit Blick ins Journal laufen lassen.

## ADR-047 · Adminränge als Rangleiter: einfügen, Stufen rücken, Rechte wandern mit (17.12.2026)

**Anlass (Betreiber):** Adminränge per /settings bzw. ACP bearbeiten, ein neuer Rang bekommt eine Rolle in Team- und
Haupt-Discord, und Löschen darf nicht funktionieren. Danach: „Gamedesigner soll kein Adminrang sein sondern Zusatzrang wie
frakver, teamver … neue Adminränge eigene Stufen bekommen und man auswählen kann wo sie zwischen gepackt werden … die
Ränge die hoch gehen verschieben sich um eine Stufe hoch und die Rechtkopplung soll das mitmachen“.

**Entscheidung:**
- **Rangleiter** (core/admin-ladder.ts): Jeder Rang hat eine feste ID und eine Stufe (`admin_rank.position`, V121).
  - Grundränge behalten die IDs ihrer alten Level: 2 Einreisebeamter … 8 Projektleiter.
  - Eigene Ränge bekommen IDs ab 9.
  - Ein neuer Rang wird „über Rang X“ eingefügt, alle Stufen darüber rücken eins hoch.
  - Der Projektleiter steht immer oben und bleibt einmalig.
- **Rechte über Rang-IDs:** Mindestränge (Code-Standard und `admin_right_min_rank`) sind Rang-IDs, verglichen wird die
  Stufe. Wer ein Recht „ab Senior Moderator“ setzt, behält diese Kopplung, wenn darunter oder darüber eingefügt wird.
  Die bisherigen Werte 1–8 sind bereits IDs, deshalb ist keine Umrechnung nötig.
- **Gamedesigner** ist eine Zusatzrolle (`account_roles.gamedesign`). ID 1 ist keine Stufe mehr, sondern die Schwelle
  „alle Teamränge + Gamedesigner“ (der bisherige Mindestrang 1). So behalten Gamedesigner genau ihre bisherigen Rechte.
  V121 stellt Accounts mit Level 1 um (Sicherung in `mig121_gamedesign_backup`).
- **Vergleichs-Level:** `account.adminLevel` bleibt als „höchster Grundrang ≤ eigener Rang“ bestehen. Damit behalten
  feste Abfragen (`adminLevel >= 6`, Noclip ab 4 im Client, Discord-Ausnahme ab 6) ihre Bedeutung, auch bei eigenen
  Rängen. Der eigene Rang steht in `account.adminRankId`.
- **/sa <Ziel> <Stufe>:** Es gelten dieselben Schutzregeln, geprüft über die Stufe (nur unter der eigenen, Manager und
  höher nur durch die Projektleitung). Offline vergleicht die DB-Bedingung das Vergleichs-Level; bei eigenen Rängen auf
  derselben Vergleichsstufe ist das eher zu streng, nie zu locker.
- **Nie löschen:** Grundränge lassen sich nur umbenennen und umfärben. Eigene Ränge lassen sich nur archivieren, wenn sie
  niemand trägt und kein Recht auf sie zeigt; dann rücken die Stufen darüber herunter. Wiederherstellen geht mit Platzwahl.
  Verwalten darf nur die Projektleitung.
- **Discord:** eine Rolle je Rang im Haupt- und Team-Discord (`discord_rank_map`); Umbenennung und Farbe folgen,
  archivierte Ränge werden entzogen. Gamedesigner kommt über die Zusatzrolle.
- **ACP:** ruft später dieselben Funktionen (admin/ranks.ts) über den Spielserver auf.
- **Bewusste Vereinfachung:** Rangvergleiche zwischen zwei Personen, also Ziele wie bei /kick oder /vmute und das Aufheben eines Mutes, nutzen weiter das Vergleichs-Level. Ein eigener Rang zählt dort wie der Grundrang direkt unter ihm. Rechte (can) nutzen dagegen die genaue Stufe.

## ADR-048 · Website: Onepager, UCP, später ACP und GOV (17.12.2026)

**Anlass (Betreiber):** ein Onepager wie gvmp.de (nur als Strukturvorbild) mit Zugang zu UCP und ACP, Regelwerken,
„Unser Team“ und Guide; später eine GOV-Subdomain. Alles soll im IslandV-Design laufen, das Design des alten WBB-Forums
schickt der Betreiber nach. Die Seite läuft zuerst lokal, später auf einem Webhost. Stack laut Betreiber: Vue 3 + Node
im Repository.

**Entscheidung:**
- **Frontend** `web/`: eigenes Paket mit Vue 3, vue-router und Vite. Es ist unabhängig von der Spiel-NUI, die bei Vue 2.7
  bleibt.
  - Neue Abhängigkeiten nur dort: vue, vue-router, vite, @vitejs/plugin-vue.
  - Das Design hängt nur an CSS-Variablen in `web/src/theme.css`. Das Forum-Design ersetzt diese Variablen sowie Logo
    und Schriften, die Komponenten bleiben.
- **Backend** `src/server/web/` → `dist/web.js`: eigener Node-Prozess wie der Discord-Bot, nicht im FXServer.
  - Nutzt nur `node:http` und `mysql2` (vorhanden), keine weitere Abhängigkeit.
  - Liest dieselbe cfg wie der Bot (`--cfg` oder `ISLANDV_CFG`). Das Discord-Secret steht nur in secrets.cfg.
  - Liefert das gebaute Frontend aus und fällt bei unbekannten Pfaden auf index.html zurück (Vue-Router).
- **Nur lesend:** Die Website schreibt nichts in die Spieldatenbank. Änderungen (ACP) laufen später über den Spielserver
  (ADR-046/047), damit Spiel, DB und Discord dieselbe Logik nutzen.
- **Anmeldung über Discord-OAuth2 (Scope `identify`)** statt Passwort. Das passt zu ADR-036, denn Accounts haben kein
  Passwort mehr.
  - Ein `state`-Cookie schützt gegen CSRF.
  - Der Account wird über `account.discordID` gefunden; ohne Account gibt es einen Hinweis „erst ingame verbinden“.
  - Sitzung: zufälliges Token im HttpOnly-Cookie mit SameSite=Lax (Secure bei https). Gespeichert wird nur der SHA-256
    im Speicher; nach einem Neustart muss man sich neu anmelden.
- **Sicherheit:**
  - Header bei jeder Antwort: CSP ohne Inline-Skripte, X-Frame-Options DENY, nosniff, Referrer-Policy.
  - Ratenlimit je IP für API und Anmeldung.
  - Statische Pfade ohne `..` und ohne versteckte Dateien.
  - Links aus der cfg nur mit https:/fivem:.
  - Das Regelwerk wird vor der Darstellung escaped, nur **fett** und Zeilenumbrüche werden umgesetzt.
  - Fehlerdetails gehen nie an den Browser.
- **Öffentliche Daten:**
  - Regelwerk aus `auth/rules-text.ts`, dieselbe Quelle wie im Discord.
  - Team mit Accountname und Rang (Rangleiter ADR-047, Farbe des Rangs); Gamedesigner als eigene Gruppe.
  - Spielerzahl aus `dynamic.json` des FXServers.
  - 30 s zwischengespeichert.
- **UCP (erste Fassung):** Account mit Rang, Zusatzrollen und Verwarnungen; Charaktere mit Level, Geld, Fraktion und
  Daten.

**Nachtrag 17.12.2026 – Forum-Design:** Der Betreiber hat den WBB-Style „IslandV V2“ in zwei Fassungen geliefert. Die erste
Datei hatte das Mond-Logo und die Google-Schrift Sansation; der Betreiber sagt: „das war das falsche Design“. Gilt jetzt die Fassung
vom Juli 2021 („islandv-v2-style - Kopie.tgz“).
- **Farben** aus variables.xml und individualScss, in beiden Fassungen gleich: Hintergrund #1a1b1f/#1f2127, Flächen
  #263038/#2b363f, Akzent Stahlblau #4f6c82 mit Hellblau #afc2d0, Text #eeeeee, Rot #e74c3c, Grün #72b356.
- **Logo:** das blaue „V“ mit Los-Santos-Skyline (android-chrome-256x256 auf 192 px verkleinert), dazu favicon.ico,
  apple-touch-icon und die Cover-Textur. Eckenradius und Schatten wie im Forum.
- **Schrift** wie in dieser Fassung: Helvetica, Verdana. Keine Webfont, nichts von Google.
- Die Archive selbst liegen nicht im Repository, nur die genutzten Bilder unter web/public.
- **Aufbau** (Betreiber: „wie gvmp.de, nur in unserem Design und nicht zu sehr kopiert“). Der Forum-Rahmen aus einem
  Zwischenstand ist wieder entfallen. Übernommen ist nur die Gliederung eines Onepagers:
  - Hero mit Willkommen, Logo und Handlungsknöpfen.
  - Über uns mit Kennzahlen, Features, Rollen als Reiter, FAQ, Mitmachen in Schritten und weitere Zugänge.
  - Team und Regelwerk als eigene Seiten.
- **Eigene Inhalte und Gestaltung:**
  - Texte, eigene Linien-Symbole (`web/src/icons.js`) und IslandV-Farben mit stahlblauen Verläufen.
  - Die Rollen sind unsere Fraktionen und Systeme.
  - Die FAQ beschreibt unseren Ablauf: Discord, Regelwerk, Konto ohne Passwort, RageMP-Account verknüpfen.
- **Zahlen nur echt:** `/api/stats` zählt Accounts, Charaktere, aktive Fraktionen und Team aus der DB, die Spielerzahl
  kommt aus `dynamic.json`. Keine geschätzten Angaben; ohne DB steht „–“.
- **Bewusst weggelassen (noch nicht vorhanden):**
  - Streaming-Partner, Blog und Trailer.
  - „Kostenlos?“ in der FAQ, weil es dazu keine Betreiberaussage gibt.
  - Impressum und Datenschutzerklärung: vor der Veröffentlichung Pflicht, Inhalte vom Betreiber.
- **Original-Logo** (Betreiber: „verwende die Original-Logos von IslandV“): Der Schriftzug „ISLAND V“ mit Dreiecksmuster
  stammt aus dem RageMP-Frontend (`IslandV-Frontend/src/assets/window/Login/logo_huge.png`, nur gelesen). Er ist
  zugeschnitten und als WebP abgelegt: `web/public/logo-islandv.webp` (1000 px) für den Einstieg und
  `logo-islandv-small.webp` (80 px hoch) für Kopf- und Fußzeile. Der CSS-Nachbau ist entfernt. Favicon und
  Apple-Icon bleiben das V aus dem Forum-Style.
- **Einstieg nach Vorlage des Betreibers** (Screenshot 17.12.2026, „so wäre gut“):
  - Vollbild mit abgedunkeltem GTA-Skyline-Bild (Laptop-Wallpaper aus dem RageMP-Frontend, `wallpaper4.jpg` →
    `web/public/hero-bg.webp`).
  - Darüber das Logo, der Text des Betreibers, ein Knopf (Discord, sonst „Jetzt spielen“ / „Jetzt starten“) und
    „Scrollen für mehr“.
  - Kopfzeile: V-Logo links, Menü in Großbuchstaben mittig, blauer Login-Knopf rechts (führt ins UCP).
  - Der Serverstatus steht jetzt bei den Zahlen unter „Über uns“.
- **Farben und Animationen** (Betreiber: „überall das Original-IslandV-Blau wie damals das Forum“, „mehr Animationen, moderner“):
  - Blau aus der RageMP-Spieloberfläche (häufigste Farben dort) und dem Forum: #4f6c82 Haupt, #afc2d0 hell,
    #4f99c3 Akzent. Eigene Blautöne und Discord-Lila sind ersetzt.
  - `web/src/motion.js`: v-reveal mit einem gemeinsamen IntersectionObserver, kein Tick. Lichtschein auf Karten über
    ein passives pointermove. `CountUp.vue` zählt nur echte Zahlen hoch.
  - Reine CSS-Animationen: Hintergrund-Zoom, Lichtpunkte, Logo-Einflug und -Glühen, Knopf-Glanz, Fortschrittsleiste,
    Seitenwechsel (Vue Transition).
  - `prefers-reduced-motion` schaltet alle Animationen ab.
- **Weniger nach KI-Baukasten** (Betreiber: „mach, dass es weniger aussieht wie KI“):
  - Entfernt: Pillen-Labels mit pulsierendem Punkt, Verlaufsschrift, Lichtkegel unter der Maus, Glanz auf Knöpfen,
    Glühen, schwebende Lichtpunkte.
  - Features als Liste mit Trennlinien statt neun gleicher Kacheln. Kleine Radien (4 px), Karten mit blauer Oberkante
    wie im Forum.
  - Überschriften sachlich („Features“, „Rollen“ …) mit einem kurzen Strich darunter. Weniger Gedankenstriche im Text.
  - Geblieben sind Einblenden beim Scrollen, Hochzählen, langsamer Hintergrund-Zoom und Seitenwechsel.
- **Logo mit Skyline** (Betreiber): `IslandV-Frontend/.../Login/logo_beta - old.png` (540×260, nur gelesen). Der Schriftzug
  „Open Beta“ steht frei über dem V und ist transparent ausgeschnitten, das V selbst ist unverändert. Ergebnis:
  `logo-islandv.webp` (519×234) und `logo-islandv-small.webp`. Es gibt kein größeres Original; 519 px reicht für
  die Anzeige (max. 380 px).
- **Feiertags-Designs** (Betreiber: „automatisierte Feiertage … Halloween, Weihnachten, Ostern“):
  - `seasonFor()` in `src/server/web/core.ts` rechnet mit dem deutschen Kalenderdatum (Europe/Berlin).
  - Zeiträume: Halloween 20.10.–01.11., Weihnachten 01.12.–26.12., Ostern Palmsonntag bis Ostermontag (Osterdatum nach
    dem gregorianischen Algorithmus). Das Ergebnis geht als `season` über `/api/site` raus.
  - Convar `islandv_web_season`: auto (Standard), aus, halloween, weihnachten oder ostern.
  - Die Zeiträume stehen fest im Code statt in /settings, weil die Website ohne Spielserver läuft und es nur drei feste
    Feiertage sind. Abschalten und Erzwingen gehen über das Convar.
  - Frontend: `data-season` am `<html>` ändert nur die Akzentfarbe und tönt den Einstieg. `SeasonDeco.vue` zeigt
    Schnee, Fledermäuse oder Blüten und Eier, reines CSS und bei reduzierter Bewegung aus. Dazu ein Gruß über dem Logo.
  - `?saison=…` ist nur eine Vorschau der Optik, ohne Serverwirkung.

**Offen:**
- ACP mit voller Parität zu /settings, über den Spielserver (begonnen: ADR-049).
- GOV-Subdomain.
- Webhost/Domain mit TLS.
- Discord-Anwendung: Client-ID und Secret sowie Redirect-URI eintragen (Betreiber).
- Optional Sitzungen in der DB, damit ein Neustart nicht abmeldet.

## ADR-049 · Web-ACP über den Spielserver, erweitertes UCP (17.12.2026)

**Kontext:** Betreiber: „danach kannst du ACP und UCP anfangen“. Beschlossen ist, dass ACP-Aktionen über den Spielserver
laufen (ADR-048). Einstellungen, Rechte, Ränge und Fraktionen liegen im Spielserver im Speicher und werden nur beim Start
aus der DB geladen. Ein direkter DB-Schreibzugriff der Website würde erst nach einem Neustart wirken und die Prüfungen
im Spielserver umgehen. Eine Verbindung zwischen den Prozessen gab es bisher nicht.

**Entscheidung:**
- **Brücke:** Das Website-Backend schickt Anfragen per POST an `/<ressource>/acp/…` (FXServer-HTTP, `src/server/acp/bridge.ts`).
  - Absicherung mit HMAC-SHA256 über Zeitstempel, Einmalwert, Pfad und Body (`core/acp-sign.ts`).
  - Das Geheimnis `islandv_acp_secret` steht nur in der secrets.cfg (mind. 32 Zeichen). Beide Prozesse lesen dieselbe Datei.
  - Abgelehnt werden Anfragen älter als 60 s, wiederholte Einmalwerte, fremde Signaturen und Bodys über 64 KB.
  - Ohne Geheimnis ist die Brücke aus (Log-Hinweis), und die Website meldet „ACP noch nicht eingerichtet“.
- **HTTP-Verteiler** (`core/http.ts`): POST ist nur für Routen erlaubt, die es ausdrücklich anmelden. `/img/` bleibt bei
  GET/HEAD.
- **Rechte wie ingame:**
  - Der Spielserver lädt den Account aus der DB (`admin/actor.ts`: Rang über `rankIdFor`, teamver/frakver,
    `account_roles`). Gesperrte Accounts dürfen nichts.
  - `canSubject` (core/rights.ts) ist dieselbe Regel wie `can()`, jetzt ohne Spielerobjekt; `can()` nutzt sie.
  - Die Website reicht nur die Account-ID aus ihrer Sitzung weiter und entscheidet nichts selbst.
- **Gleiche Logik und dasselbe Log:**
  - `changeSettingAs` wird von /settings und vom ACP genutzt.
  - `logAdminAccount` schreibt ins selbe `log_admin` und denselben Webhook, ohne Ort, mit dem Vermerk „(ACP)“.
- **Website-Routen:**
  - `GET /api/acp/me` und `GET /api/acp/settings`.
  - `POST /api/acp/settings`, nur mit JSON, eigener Herkunft und max. 8 KB.
  - Ratenlimit 60 je Minute und Account.
  - Fehlermeldungen: „Spielserver nicht erreichbar“ und „Geheimnis prüfen“.
- **UCP2** (nur lesend):
  - Fahrzeuge je Charakter (`character_vehicles` + `vehicles`, ohne Fraktions- und Firmenfahrzeuge).
  - Häuser (`house` als Eigentümer, `house_key`, `house_renter`).
  - Verwarnungen (`account_warn`, letzte 50) und Sperre (`account.banned` / `timeban`).
  - Der Name des Teammitglieds bei einer Verwarnung wird nicht gezeigt.

**Alternativen:**
- Auftrags-Tabelle in der DB, die der Spielserver abfragt: langsamer und mit Dauer-Abfrage. Verworfen.
- Direkter DB-Schreibzugriff: verworfen, siehe Kontext.

**Stand und offen (Parität zu /settings):**
- Werkzeuge (Adminränge, Fraktionen, Absturz/Asservaten/Hehler/Schmuggel-Punkte) laufen ingame als Chat-Befehl mit
  Spielfigur. Fürs ACP brauchen sie eine Account-Variante; Punkte „an meiner Position“ zusätzlich eine Koordinaten-Eingabe.
- Außerdem offen: Rangbezeichnungen, Rechte-Panel (/rechte), /balance, Teamränge vergeben (/sa), Anti-Cheat.
- Nicht getestet: der echte Aufruf vom Website-Prozess an den FXServer, weil der Spielserver lokal nicht lief. Getestet ist
  derselbe Ablauf mit der echten Brücke im Test (`tests/acp-bridge.test.ts`).

**Nachtrag WEBSESSION** (Betreiber: „wenn man sich mit Discord einloggt, soll man eingeloggt bleiben, bis man sich abmeldet“):
- **Speicher:** Sitzungen liegen in `web_session` (Migration V122, additiv). Gespeichert wird nur der SHA-256 des
  Cookies; der Speicher im Website-Prozess ist nur Zwischenspeicher. Die Sitzung übersteht so Neustarts der Website.
- **Laufzeit:** 400 Tage ab letzter Nutzung, gleitend. 400 Tage ist die Höchstdauer, die Browser einem Cookie erlauben.
  Das Cookie wird bei jedem UCP-Besuch erneuert, „zuletzt gesehen“ höchstens stündlich in die DB geschrieben.
- **Abmelden** löscht die Zeile.
- **Ohne Tabelle** (FXServer noch nicht neu gestartet) laufen die Sitzungen nur im Speicher weiter, mit Warnung im Log.
- **Einzige Schreibstelle:** Damit schreibt das Website-Backend genau eine Tabelle. Alles Spielrelevante bleibt beim
  Spielserver.

**Nachtrag ACP-Werkzeuge** (Betreiber: „egal ob via ACP oder ingame /settings … alles übernehmen“):
- **Eine Logik für beide Wege:** `/adminrang` und `/fraktionadmin` laufen ingame wie im Web über
  `adminRankCommand` bzw. `fractionAdminCommand`. Beide bekommen einen `AdminActor`, prüfen selbst die Rechte
  (`canActor`) und schreiben selbst ins Admin-Log.
- **Werkzeuge:** Ein Werkzeug ist im Web nur nutzbar, wenn es `run` hat. Der Server baut den Befehl wie bisher aus der
  Vorlage (`buildToolCommand`, gleiche strenge Prüfung der Feldwerte). Werkzeuge ohne `run` brauchen die Position
  der Spielfigur und bleiben „nur ingame“.
- **Rangbezeichnungen:** Ingame und im Web läuft das Speichern über `saveRankNamesAs`.
- **Account:** Den Account bestimmt immer die Sitzung der Website; eine `accountId` im Body wird überschrieben.
- **Dienstausweis-Protokoll:** Beim Archivieren steht als Akteur „ACP <Account>“.

**Nachtrag ACP komplett** (18.12.2026, Betreiber: „mach einfach komplett fertig“):
- **Neue Bereiche:** Team, Rechte, Balancing, Anti-Cheat und Admin-Log.
- **Eine Logik für ingame und Web:** Alle Bereiche laufen über dieselben Fachfunktionen wie ingame. Diese nehmen
  `IvPlayer | AdminActor` (`asActor`), prüfen selbst mit `canActor` und loggen mit `logActor`/`actorLabel`.
- **Website-Weiterleitung:** Die Website leitet nur freigegebene Pfade weiter (Liste GETS/POSTS in `web/server.ts`).
  Der Account kommt immer aus der Sitzung.
- **Neues Recht `acp.adminlog`:** Ingame gibt es keinen Admin-Log-Leser, deshalb dieses Recht (Standard ab Manager).
  Die Suche escaped `%`/`_` und liest 50 Einträge je Seite.
- **Design:** dichte Werkzeug-Oberfläche (Seitenleiste, Tabellen, 1px-Linien). Keine Verläufe, kein Leuchten, keine
  Effekte (Betreiber: „modern, aber nicht nach KI aussehen“).

## ADR-050 · UCP-Ausbau, Spieler werben Spieler, ACP-Verwaltung (18.12.2026)

**Kontext:** Betreiber: „Mach ins UCP viel mehr Funktionen rein, z. B. letzter Standort auf einer Karte, Level und wann bis
zum nächsten, wann wieder Payday … User werben User mit eigenem Code, beide werden belohnt, einmal wenn der Charakter
erstellt wurde und fortlaufend noch 3 weitere Male anhand des Visum-Levels. Im ACP soll man alles Mögliche an einem
User ändern können sowie Business, Fahrzeuge, Fraktionen – anhand des Rechts unter /rechte.“

**Entscheidung:**
- **UCP-Live-Werte über die Brücke:** Erfahrung je Stufe, Payday-Takt und Online-Standort kennt nur der Spielserver
  (`/acp/ucp/live`, nur eigener Account). Die Website liest sonst weiter direkt aus der DB; ist der Spielserver aus, zeigt
  das UCP die gespeicherten Werte.
- **Karte:** eigene schematische SVG-Karte (Umriss, Orte mit ungefähren Spielkoordinaten). Keine Rockstar-Kartengrafik
  (Urheberrecht, kein Download nötig). Angezeigt wird zusätzlich der nächstgelegene Ort.
- **Werben:** eigener Code je Account (Tabelle `referral_code`, 8 Zeichen ohne 0/O/1/I), Verknüpfung `referral` (ein Werber
  je Account), Auszahlungen `referral_reward` mit UNIQUE(Geworbener, Stufe) → jede Stufe genau einmal, auch bei
  gleichzeitigen Auslösern. Eingabe beim ersten Charakter (Prüfung vor dem Anlegen, Speichern danach) oder nachträglich im
  UCP (Frist und vor der ersten Visumstufe). Multiaccount-Schutz über gemeinsame Geräte-Kennung (`account_tokens`) –
  passend zur Entscheidung „Multiaccount nur Hinweis“: kein Bann, aber kein Geld. Auslöser: Spawn, Charaktererstellung,
  neuer Hook `characterLevelUp` (Payday, Ziele, ACP). Werber-Anteil auf den geladenen bzw. zuletzt gespielten Charakter,
  sonst offen bis zum nächsten Spawn. Alle Beträge/Stufen sind Einstellungen (Werte selbst aus der Wirtschaft gewählt:
  Startgeld 2.500 $ als Maßstab).
- **ACP-Verwaltung:** `acp/manage.ts` mit 12 neuen Rechten (Kategorie „Web-ACP Verwaltung“). Bestehende Eingriffe nutzen
  ihre ingame-Rechte und denselben Kern (`warnAs`, `tbanAs`, `setFractionOf`), `canTarget` gilt auch für das Web.
  Online-Charaktere werden im Speicher geändert (das Speichern schreibt absolute Werte), offline in der DB. Geld nie unter
  0; Fahrzeug löschen nur mit Grund und Bestätigung, nur eingeparkt; Übertragen entzieht Schlüssel; Fraktions-/Firmenfahrzeuge
  nicht übertragbar. Alles im Admin-Log mit vorher/nachher.
- **Teamfarben:** Standardfarben der Grundränge (`BUILTIN_RANK_COLORS`), solange `admin_rank.color` leer ist.

**Folgen:** Migration V123. Event `charselect_create` hat ein optionales 5. Argument (Werbe-Code). Ingame nicht getestet.

**Nachtrag 18.12.2026 – Regelwerk und Website-Design:**
- Regelwerk der Website in vier Kategorien (`src/server/web/rulebook.ts`): Allgemein (A), Discord (D), Ingame (I), Fraktionen (F),
  Nummern wie „I-3.2“ entstehen aus der Reihenfolge. Die Discord-Nachricht bleibt vorerst beim bisherigen Text (`auth/rules-text.ts`).
  Sobald die Website öffentlich erreichbar ist, wird sie auf einen Link zur Regelwerk-Seite mit kurzem Text und dem Knopf
  „Akzeptieren“ umgestellt (Betreiber). Danach ist rulebook.ts die einzige Quelle.
- Website-Design nach Forum „IslandV V2“ und Spiel-UI als eigene Ebene `web/src/skin.css` (Betreiber hat es am 18.12.2026
  abgenommen: „Ja, behalten“). Aufbau der Seiten unverändert.

**Nachtrag 18.12.2026 – Webhost:** Die Website läuft auf dem vorhandenen VPS, nicht auf einem getrennten Webhosting:
- Sie braucht die lokale Datenbank (MariaDB nur auf 127.0.0.1) und die ACP-Brücke zum Spielserver (127.0.0.1:30120).
- Sie ist ein dauerhaft laufender Node-Prozess.
- Ein getrenntes Webhosting müsste Datenbank und Brücke ins Internet öffnen und Node dauerhaft betreiben können.
Vorbau ist Caddy statt nginx + certbot: ein Paket, Zertifikat und Erneuerung automatisch, kurze Konfiguration. Die Website lauscht
weiter nur auf 127.0.0.1. X-Forwarded-For gilt nur von Loopback, und nur der letzte Eintrag zählt (vom Proxy gesetzt).
Das Frontend wird beim Auto-Update in den Resource-Ordner gebaut und geht so atomar mit dem Spielstand live.


## ADR-051 · Testserver, freigegebener Stand, Wipe und Backups außer Haus (18.12.2026)

**Kontext:** Betreiber: „wir müssen noch einen weiteren server erstellen welcher der testserver ist und dauerhaft als
testserver läuft und dieser soll immer das aktuellste live game server backup auf die datenbank laden. Der aktuelle Server
soll dann offiziell laufen welcher dann aber nochmal alle character wiped …“ sowie „Mach dein backup plan wie du es am
besten empfiehlst, dafür hast du dann mein Go.“ Beschlossen: kurze Closed Alpha (2–3 Wochen) mit Wipe.

**Entscheidung:**
- **Testserver auf demselben VPS**, kein zweiter Server: eigene FXServer-Instanz unter systemd (ohne zweites txAdmin),
  Port 30130, `sv_master1 ""` (nicht in der Serverliste), eigene DB `islandv_test` mit eigenem Benutzer. Ressourcen werden
  verlinkt (Assets nicht doppelt), nur `[islandv-daten]` (Uploads) wird kopiert, damit der Testserver keine Live-Bilder löscht.
  Webhooks, Heartbeat und RCON werden nicht übernommen. Grenzen: CPUWeight 20, Nice 5, MemoryMax 1600M.
  Die Konsoleneingabe bleibt offen (`sleep infinity`), weil FXServer eine leere Eingabe als Strg+C wertet und sich beendet.
- **Datenbank des Testservers:** täglich 06:30 aus der neuesten Live-Sicherung (die Sicherungen enthalten kein USE/CREATE DATABASE).
  Vorher gzip-Prüfung, danach Mindestzahl an Tabellen. Schlägt das fehl, bleibt der Testserver aus, statt mit halber DB zu laufen.
- **Freigabe:** Das Auto-Update schreibt weiter nach `live/`, davon läuft der Testserver. Der offizielle Server, der Bot und die
  Website laufen von `stable/`, das nur `promote.sh` setzt: Hardlink-Kopie, atomarer Symlink, voriger Stand bleibt für
  `--rollback`. So kommt kein ungetesteter Stand auf den offiziellen Server.
- **Wipe:** reines SQL-Skript in einer Transaktion, Probelauf als Standard, Pflicht zu einer frischen Sicherung und zur
  Bestätigung über den DB-Namen. Entscheidungen (vom Betreiber am 18.12.2026 bestätigt: „Ja, so lassen“):
  - Fraktionsfahrzeuge bleiben, Fraktionskassen gehen auf den Spaltenstandard
  - Werbe-Belohnungen zählen neu, eingelöste Geschenkcodes bleiben eingelöst
  - Hausausbauten bleiben
  - Team-, Anticheat-, ACP-, Login- und Support-Protokolle bleiben
  Generalprobe auf islandv_test erfolgreich (18.12.2026).
- **Backups außer Haus:** rclone (Paket aus Ubuntu, vom Betreiber freigegeben) mit crypt-Remote auf OVH Object Storage (S3) in einer
  anderen Region. Verschlüsselung clientseitig, die Schlüssel kennt nur der Betreiber (Passwortmanager). Aufbewahrung: täglich
  30 Tage, monatlich 400 Tage, Konfiguration 90 Tage, Assets wöchentlich gespiegelt. Ohne eingerichtetes Remote endet der
  Dienst still mit Status „nicht-eingerichtet“.

**Folgen:**
- Der offizielle Server bekommt Updates erst nach `promote.sh` und einem Neustart in txAdmin.
- Der VPS (2 vCPU, 3,7 GB) trägt beide Server nur knapp. Für den Release mit vielen Spielern ist ein größerer VPS sinnvoll.
- Impressum/Datenschutz zunächst als nur lesbarer Discord-Channel #impressum-datenschutz, nach dem Website-Start im
  Website-Footer.
- Sneak Peeks werden als Bilder gepostet (`scripts/marketing/shoot.mjs`), Changelogs und Ankündigungen als Text.

**Nachtrag 18.12.2026 – Alpha-Belohnung:** Betreiber wählt „Geld nach Spieltagen“ (statt eines festen Betrags).
- Formel: 10.000 $ + 1.000 $ je Spieltag, gedeckelt bei 14 Tagen (= 24.000 $). Das ist etwa der Gegenwert von Startpaket
  und Login-Bonus eines neuen Spielers: Tester bekommen einen spürbaren Vorsprung, überspringen aber nicht Autohaus oder Häuser.
- Ausgezahlt wird erst, wenn `alpha.active` aus ist. So kann niemand in der Alpha kassieren, und der Wipe löscht die
  Gutschrift nicht wieder.
- Sperre: `UPDATE account_alpha … WHERE reward_at IS NULL`; der Betrag wird im selben Statement aus `days` berechnet und
  gespeichert. Damit gibt es auch bei gleichzeitigem Spawn mehrerer Charaktere nur eine Auszahlung, und der Betrag bleibt
  nachvollziehbar.
- Discord-Rolle „Alpha-Tester“ über den bestehenden Rollen-Abgleich (nur Haupt-Discord, verwaltete Rolle). Sie greift
  erst, wenn der Abgleich gemeinsam scharf geschaltet wird. Der Bot entzieht sie verknüpften Nutzern ohne Alpha-Teilnahme.

## ADR-052 · Datenschutz: Aufbewahrungsfristen, Datenauskunft, Löschung (18.12.2026)

**Anlass:** Die Daten-Inventur für die Datenschutzerklärung hat zwei Lücken gezeigt: Inhalte (Chats, IslaPic, Anzeigen,
Tickets) wurden nie gelöscht, und für Anfragen nach Art. 15/17 DSGVO gab es kein Werkzeug. Der Betreiber hat
der Behebung zugestimmt („Ja, mach das“).

**Entscheidungen**
- Die Fristen laufen im bestehenden 05:00-Lauf der Log-Aufbewahrung, mit derselben Bedingung (Sicherung < 24 h).
  Die Standardwerte sind 180 Tage für Chats, 30 Tage für gelöschte IslaPic-Inhalte und alte Anzeigen und 365 Tage für
  erledigte Tickets. Sie lassen sich in /settings ändern, 0 heißt aus. Gruppen und Kontakte bleiben, weil sie
  Spielstand sind.
- Die Auskunft ermittelt die Tabellen zur Laufzeit über information_schema (Charakter-, Account-, Nummern-,
  Discord-Spalten sowie Fahrzeug-, Chat-, Beitrags- und Ticket-IDs). So sind neue Tabellen automatisch enthalten.
  Geheimnisse werden geschwärzt. Je Tabelle gibt es höchstens 1000 Zeilen, mehr nur auf Anfrage.
- Die Löschung ist ein **Auftrag mit Ausführung beim Serverstart**, nicht sofort. Häuser, Schlüssel, Mieter, Kredite,
  Gruppen und Profile liegen im laufenden Server im Speicher und würden gelöschte Zeilen zurückschreiben, wie beim
  Wipe. Bis zur Ausführung ist der Account gesperrt. Art. 17 verlangt „unverzüglich“, und ein Neustart erfolgt mindestens
  täglich.
- Welche Zeilen gelöscht werden, bestimmen die Besitzer-Spalten (character_id, account_id …). Einträge, in denen die
  Person nur beteiligt ist (z. B. ein Haftbefehl gegen sie oder ein Strafzettel, den sie ausgestellt hat), bleiben,
  weil es dort um laufende Fälle und Daten anderer geht. Protokolle bleiben bis zu ihrer Frist.
- Bei einem gebannten Account bleiben der Account, seine Kennungen und die Verwarnungen bestehen (Art. 17 Abs. 3,
  Durchsetzung des Banns). Die Datenschutzerklärung nennt diese Ausnahme.
- Blocker sind Teamzugehörigkeit und Business-Inhaberschaft, weil sonst andere Mitglieder ihr Business verlieren.
- Das Recht liegt standardmäßig bei Stufe 8 und ist in /rechte änderbar. Jeder Schritt landet im Admin-Log.
