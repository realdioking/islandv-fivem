# ARCHITECTURE – Zielarchitektur der FiveM-Version

> Stand: 11.12.2026 · Grundlage: Phase-1-Analyse (`docs/phase1`) und Entscheidungen (`DECISIONS.md`).

## 1. Überblick

```
IslandV-FiveM/
├── src/
│   ├── shared/            reine Logik ohne FiveM-Abhängigkeit (Validierung, Ratenlimit, Identifier, NUI-Protokoll)
│   ├── server/
│   │   ├── core/          Infrastruktur und Adapter: db, migrations, events (onClient), player (IvPlayer), timers,
│   │   │                  config, logger, password, permissions, notify, hooks, statebag-guard
│   │   ├── migrations/    versionierte Schema-Migrationen (V001 Identität, V002 Schema-Angleichung, …)
│   │   ├── <system>/      ein Ordner je System (ADR-016): auth, character, chat, admin, keypress, fraction, …
│   │   │   ├── index.ts       register<System>() – einziger Einstieg, wird von main.ts aufgerufen
│   │   │   ├── commands/…     Chatbefehle des Systems (nur Eingabe prüfen, Rechte, Meldungen)
│   │   │   └── <thema>.ts     Logik als wiederverwendbare Funktionen (z. B. admin/jail.ts: sendToAdminJail)
│   │   └── main.ts        ← Main.cs (Startreihenfolge)
│   ├── client/
│   │   ├── core/          events, nui (Fenstermanager), keys
│   │   ├── modules/       ← IslandV-Client/module (anticheat, cpjail, doors, hud, job, keybind, player, vehicle, window …)
│   │   └── main.ts        ← IslandV-Client/index.js
│   └── ui-bridge/         mp-shim.ts (mp.trigger + Nachrichtenempfang in der Vue-App)
├── ui/                    ← IslandV-Frontend (Vue 2), Build-Ausgabe → resources/[islandv]/islandv/html
├── resources/[islandv]/islandv/   fxmanifest.lua, dist/ (Bundles), html/ (UI-Build)
├── tests/                 Vitest-Unit-Tests
├── scripts/               build, Rauchtest, Event-Abdeckung
└── docs/                  phase1 (Analyse), phase2 (Architektur, Entscheidungen), STATUS.md
```

Die Ordner unter `src/server` sind nach System (Domäne) geschnitten, nicht nach den C#-Ordnern (ADR-016). Jede Datei nennt im Kopfkommentar ihre Quellen im Bestand, damit sie direkt vergleichbar bleibt.

## 2. Schichten und Verantwortlichkeiten

| Schicht | Aufgabe | Darf aufrufen |
|---|---|---|
| `shared` | reine Funktionen, keine Natives | – |
| `server/core` | Infrastruktur, Adapter zu FiveM-Natives, DB | shared |
| `server/objects`, `server/handler` | Geschäftslogik und Domänenobjekte | core, shared |
| `server/events`, `server/lifecycle`, `server/commands` | Eingänge (Netzwerk, Lebenszyklus, Befehle); nur Validierung + Delegation | handler, objects, core |
| `server/load` | Laden beim Start, wiederkehrende Aufgaben | handler, objects, core |
| `client/core` | Events, NUI, Tasten | shared |
| `client/modules` | Spiel-/Darstellungslogik | client/core |
| `ui` | Darstellung | nur über `mp.trigger` / NUI-Nachrichten |

## 3. Kommunikationsfluss

```
 Vue-UI ──mp.trigger(name,…)──► fetch https://islandv/mp_trigger ──► Client: emit(name,…) ──► Modul-Handler
   ▲                                                                       │
   │ SendNuiMessage {type:'call', target, method, args}                    │ emitNet(name,…)
   └───────────────────────────────────────────────────────────────── Client ◄──── Server: player.triggerEvent(name,…)
                                                                           │
                                                                           └──► Server: onClient(name, schema, handler)
```

- Eventnamen sind identisch zum Bestand (Prüfliste: `docs/phase1/EVENT_MAPPING.md`, Fortschritt: `node scripts/event-coverage.mjs`).
- Server-Events laufen immer durch `onClient`: Spieler-Lookup, Login-Pflicht, Ratenlimit (40 Burst / 20 pro s je Spieler+Event), Argument-Schema, Fehlerprotokoll.
- Dynamische Callbacks müssen vorher per `expectCallback(player, name)` freigegeben werden.

## 4. Zustand und Persistenz

- Der globale Zustand aus `Var.cs` liegt bei seinem System (z. B. `character/character.ts` → `characters`, Schlüssel bleibt die **Account-ID**; Fahrzeuge, Häuser … folgen in ihren Systemordnern).
- Persistenzmodell wie bisher: Laden beim Start, Änderungen sofort asynchron schreiben, periodische Speicherung (Spieler 10 s, Fahrzeuge 5 s) – jetzt ohne Blockieren des Server-Ticks.
- Geld- und Item-Bewegungen zwischen zwei Besitzern (Spieler↔Spieler, Spieler↔Kasse/Lager) laufen in **einer Transaktion**.
- Node ist single-threaded: die Sperren und der `AsyncThread` des Bestands entfallen; Reihenfolge bleibt über `await` erhalten.

## 5. Abbildung zentraler RAGE-Konzepte

| RAGE (Bestand) | FiveM (Ziel) | Umsetzung |
|---|---|---|
| `Player` | `IvPlayer` (Adapter) | `src/server/core/player.ts` |
| `player.Name` als Account | `IvPlayer.accountName` nach Login; `displayName` nur Anzeige | ADR-004 |
| `Dimension` | Routing Bucket | `IvPlayer.dimension` |
| `SetSharedData` | State Bag | `IvPlayer.setShared` |
| `SetData/GetData` | serverseitige Map | `IvPlayer.data` |
| `[RemoteEvent]` | `onClient` | `src/server/core/events.ts` |
| `TriggerEvent` / `…ForAll` / `…InRange` | `emitNet` / `emitAll` / `players.inRange` | events.ts, player.ts |
| `NAPI.Task.Run(fn, delay)` | `every()` / `after()` | `src/server/core/timers.ts` |
| `MySQLHandler` | `db()` (Pool, Parameter, Transaktionen) | `src/server/core/db.ts` |
| `mysql_config.json` | Convars | `src/server/core/config.ts` |
| CEF `browser.execute` | `SendNuiMessage` + Shim | `src/client/core/nui.ts`, `src/ui-bridge` |
| `mp.keys.bind` | `RegisterKeyMapping` | `src/client/core/keys.ts` |
| `mp.gui.cursor.show` | `SetNuiFocus` | `setCursor()` |
| TeamSpeak/YaCA | pma-voice (Brücke `src/server/voice/pma.ts`, `src/client/modules/voice.ts`; Convars in `docs/specs/VOICE-pma.md`) | ADR-005 |
| `NAPI.Vehicle.CreateVehicle` | `CreateVehicleServerSetter` + State-Bag-Init | ADR-011 (Welle 3) |
| Blips/Marker/Checkpoints | clientseitig aus Serverdaten | Welle 4 |

## 6. Start- und Verbindungsablauf

1. `onResourceStart` → Konfiguration → DB-Pool → Migrationen → (Welle 1+) Laden aller Daten in der Reihenfolge aus `Main.cs` → Timer starten → Türen/Jumppoints verriegeln.
2. `playerConnecting` (Deferrals): Bann-Prüfung über Lizenz, Identifier und Tokens; Whitelist (`allowConnect`).
3. `playerJoining` → `IvPlayer` angelegt → Client zeigt Login (Benutzername + Passwort).
4. Login: Account per Benutzername (exakter Vergleich, kein `LIKE`), Passwortprüfung, Lizenz-Verknüpfung/-Abgleich, Passwort-Upgrade → Charakterauswahl → Spawn.
5. `playerDropped` → Speichern, Aufräumen (Event-Zustand, Voice, Fahrzeuge).

## 7. Konfiguration (server.cfg)

```
ensure pma-voice
ensure islandv
set islandv_testserver false
set islandv_debug false
# Nur einmalig nach Backup: erlaubt das Umbenennen leerer Alt-Tabellen (siehe ADR-003)
set islandv_migrate_structural false
exec secrets.cfg     # enthält islandv_mysql, islandv_mysql_lspd, islandv_webhook_* – nicht im Repository
```

`secrets.cfg` (Beispiel `secrets.cfg.example`):
```
set islandv_mysql "mysql://islandv:PASSWORT@127.0.0.1:3306/islandv_gameserver"
set islandv_mysql_lspd "mysql://islandv:PASSWORT@127.0.0.1:3306/lspd"
set islandv_webhook_restart "https://discord.com/api/webhooks/…"
```
Hinweis: Mit `set` (statt `setr`/`sets`) sind die Werte nicht für Clients sichtbar.

## 8. Qualitätssicherung

| Prüfung | Werkzeug | Status |
|---|---|---|
| Typprüfung gegen FiveM-Natives | `tsc` mit `@citizenfx/server` / `@citizenfx/client` | automatisch |
| Unit-Tests | Vitest | automatisch |
| Bundles | esbuild | automatisch |
| Rauchtest Server-Bundle | `node scripts/smoke-server.cjs` | automatisch |
| Event-Abdeckung | `node scripts/event-coverage.mjs` | automatisch |
| DB-Integration | Test-Datenbank (Kopie des Dumps) | **noch nicht ausgeführt** (keine MySQL-Instanz in der Migrationsumgebung) |
| Laufzeit auf FXServer | Testserver | **noch nicht ausgeführt** |

## 9. Regeln für jedes System (gelten auch für alle künftigen)

1. **Ein Ordner je System** mit `index.ts` → `register<System>()`. `main.ts` ruft nur diese Einstiege auf.
2. **Logik von Eingängen trennen.** Befehle (`commands/`) und Events (`onClient`) prüfen Eingaben und Rechte und rufen dann Funktionen der Logikdatei auf. Die Logik ist ohne Chat nutzbar (Laptop, Ja/Nein-Dialoge, andere Systeme).
3. **Gemeinsame Bausteine nur einmal:** Spielersuche und Anzeigenamen `character/lookup.ts`, Zahlen aus dem Chat `tryInt`/`tryNum`, Benachrichtigungen `core/notify.ts`, Client-Hilfen `client/core/util.ts` (Modelle, Animationen, Ped zu Server-ID).
4. **Dem Client nichts glauben:** Rechte aus `p.data`, Positionen/Abstände/Dimension serverseitig prüfen (z. B. Checkpoints), Beträge und Preise vom Server. Player-State-Bags schreibt nur der Server (`setShared`); `core/statebag-guard.ts` setzt Client-Änderungen zurück.
5. **Nach jedem `await` prüfen, ob der Spieler noch da ist** (`isConnected(p)`), bevor Zustand angelegt wird. Sperr-Flags vor dem `await` setzen, nicht danach.
6. **Modellwechsel nur im Client** (`setPedModel(p, model, at?)`); der Server-Native `SetPlayerModel` erzeugt den Ped neu und verwirft Teleports, Gesundheit und Rüstung.
7. **Tasten über `bindKey`** (FiveM-Tastenbelegung, vom Spieler änderbar); keine fest verdrahteten Tasten. Standardtasten dürfen FiveM-Tasten nicht verdecken (F8 = Konsole).
8. **Abweichungen vom Bestand** (Fehlerbehebung, Verbesserung) stehen mit Begründung in `KNOWN_ISSUES.md`; Funktionen gehen nicht verloren. Tote Events werden mitportiert und gekennzeichnet (ADR-013).
9. **Jedes System bekommt Ablauftests** (`tests/<system>.test.ts`), die die Eingänge (Chat, Events) wie ein Client auslösen.
10. **Spaltentypen prüfen:** Vor dem Portieren eines Systems die Typen seiner Tabellen gegen die Schreib-/Lesezugriffe im Code abgleichen (`information_schema.COLUMNS`). Abweichungen per Migration verlustfrei angleichen, vorher sichern (Beispiel: V003, Knast-Gründe FLOAT → TEXT). Automatisch: `npm run test:sql` führt alle Tests mit Aufzeichnung aus und spielt jede SQL-Anweisung samt Parametern gegen eine leere Struktur-Kopie der Server-DB ab (strikter Modus, ROLLBACK; die Server-DB bleibt unberührt). Vor jedem Commit eines Systems ausführen; jede neue Datenbankfunktion braucht einen Ablauftest, damit ihr SQL mitgeprüft wird.
11. **Zeilenenden LF** (`.gitattributes`, `.editorconfig`).

## 10. Performance-Richtlinien

- Keine `setTick`-Schleifen ohne Notwendigkeit; Marker/Distanzprüfungen mit adaptivem Wait (nah: jedes Frame, fern: 500–1000 ms).
- Keine synchronen DB-Zugriffe; Laden beim Start gebündelt.
- Broadcasts nur an betroffene Spieler (Bucket/Distanz).
- State Bags nur für Daten, die andere Clients wirklich brauchen.
