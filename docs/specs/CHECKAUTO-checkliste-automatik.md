# CHECKAUTO – Ingame-Testcheckliste: Ausführen, automatische Erkennung, HUD-Pins

Stand 14.12.2026 · Betreiberwunsch · Migration V097 · **nur Testserver** (`islandv_testserver true`)

Status: Code implementiert, Syntax/Typen geprüft, Vitest-Tests erfolgreich. **Nicht ingame getestet.**

## 1. Ausgangslage (vorher)

- `docs/TESTCHECKLISTE.md` → `node scripts/gen-testcheckliste.mjs` → `docs/TESTCHECKLISTE.html` (Browser, localStorage) und
  `src/server/devtools/checklist-data.ts` (Server). Kennung je Punkt = FNV-1a-Hash des Punkttexts.
- `/checkliste` (devtools/checklist.ts) öffnet `TestChecklist.vue`; Status offen/ok/Fehler + Notiz je Punkt teamweit in
  `test_checklist` (V063), live an alle offenen Fenster. Jede Aktion prüft `islandv_testserver` erneut.

## 2. Marker in docs/TESTCHECKLISTE.md

Am Ende eines Punkts, unsichtbar in Markdown-Vorschau und HTML-Seite:

```
- [ ] /defcon 2 → Army … <!-- auto: cmd=/defcon --> <!-- run: /defcon 2 --> <!-- run: /defcon 4 -->
```

| Marker | Bedeutung |
|---|---|
| `<!-- auto: cmd=/befehl event=eventname hook=hookname -->` | Auslöser für die automatische Erkennung (beliebig viele, einer genügt) |
| `<!-- run: /befehl … -->` | zusätzlicher ausführbarer Befehl (für Befehle ohne Backticks im Text) |
| `` `/befehl …` `` im Text | automatisch ausführbar (Whitelist), kein Marker nötig |

- Der Generator bildet die Kennung aus dem Text **ohne** Marker – Marker ändern weder Kennung noch gespeicherten Stand
  (Test: IDs und Texte vor/nach dem Setzen der Marker identisch, HTML-Seite unverändert).
- Unbekannte/fehlerhafte Marker brechen den Generator ab (`splitMarkers`), kein stilles Verwerfen.
- `checklist-data.ts` enthält je Punkt optional `auto: ["cmd:/defcon", …]` und `run: ["/defcon 2", …]`.
- Gesetzt: 59 Punkte mit Auto-Markern (13 aus früheren Bereichen mit eindeutigem Befehl, 46 aus § 25–31), 4 Punkte mit
  `run`-Markern (`/vmute <ID> 2 Test`, `/defcon 2|4`, `/umkleide`, `/wartung an 1 30 Test`, `/konsistenz neu`).
  IslaPic-Punkte bewusst ohne Marker (Bereich eines anderen Helfers, Eventnamen können sich ändern).
- Test prüft: jeder `cmd`-Marker ist als Befehl im Server registriert, jedes `event` als `onClient('…')`, jeder `hook`
  existiert in `core/hooks`; 40–80 markierte Punkte; jede Befehlsvorlage lässt sich zerlegen.

## 3. Ausführen (a)

- Fenster zeigt je Punkt die ausführbaren Befehle: Server liefert nur Vorlagen, die sich zerlegen lassen
  (`parseRunTemplate`), deren Befehl registriert ist und die der Spieler laut Register (`canUse`) benutzen darf.
- Platzhalter: `<…>` als ganzes Wort → Eingabefeld; Name enthält „ID“ → nur Ziffern (≤ 9), vorbelegt mit der eigenen
  Server-ID; sonst ein Wort `[Buchstaben Ziffern _ . -]{1,32}`. Auswahl `a|b|c` bzw. `aus/an` → Auswahlliste.
- Client → Server `checklist_run(itemId, index, werte)` – **kein Befehlstext**. Der Server nimmt die Vorlage aus
  `checklist-data`, prüft jeden Wert (`fillRunTemplate`), prüft `canUse` und führt die Zeile über
  `chat/chat.ts handleChat` aus (Zugangsprüfung des Registers + Handler wie beim Tippen, gleiche Spieler-Warteschlange
  wie `chat_send`). Keine Umgehung von Rechten, kein freier Text.
- Ratenlimit 5 am Stück, danach 1/s; Server-Log je Ausführung; Rückmeldung „Befehl gesendet: …“.
- Oberfläche: zwei Klicks nötig („Ausführen“ → „Wirklich ausführen?“ innerhalb 4 s). Option „beim Ausführen schließen“
  (Standard an), damit Fenster/HUD des Befehls sichtbar werden (der Client verwirft `window_show`, solange ein anderes
  Fenster offen ist).

## 4. Automatische Erkennung (b)

- Zentraler Beobachtungspunkt `src/server/core/activity.ts` (`reportActivity(kind, name, player)`); Meldestellen nur:
  - `chat/chat.ts handleChat` – Befehl hat `canUse` bestanden, Handler ohne Ausnahme (`cmd:/name`);
  - `core/events.ts onClient` – Event angenommen und Handler ohne Ausnahme (`event:name`);
  - `core/hooks.ts HookList.run` – Hook ausgelöst, erstes Argument ein Spieler (`hook:name`).
  Keine Änderung in Fachmodulen.
- Leistung: Ohne Beobachter (Normalbetrieb) ein Null-Vergleich je Aufruf. Der Beobachter wird nur registriert, wenn beim
  Start `islandv_testserver true` gilt; er macht zuerst einen Map-Lookup – ohne Marker passiert nichts. Kein Tick.
  Wird der Schalter erst im Betrieb gesetzt, beginnt die Erkennung nach dem nächsten Neustart.
- Bedeutung (bis 16.12.2026): „ausgelöst“, nicht „funktioniert“ – seit CHECKLIST3 nur ohne Fehlermeldung (siehe unten).
- Gespeichert wird die **erste** Erkennung je Punkt in `test_checklist_auto` (INSERT IGNORE, parametrisiert), getrennt
  vom manuellen Status – manuelles Abhaken bleibt unverändert möglich und hat Vorrang.
- Anzeige: Status „auto“ (Plakette „vom Server erkannt · Name · Zeit“); Export „[AUTO]“.
- **Geändert 16.12.2026 (CHECKLIST2, Betreiber: „wenn … vom Server erkannt wurde, dass es funktioniert, kann es raus aus
  der Liste“):** „auto“ zählt als erledigt (wie serverseitig `isCompleted` für Pins). Die Standardansicht „Zu testen“
  zeigt nur offene Punkte und Fehler; erkannte Punkte stehen unter „Erledigt“ und lassen sich dort auf Fehler setzen.
  Vorher: zählte nicht als ok, eigener Filter „Auto erkannt“ (entfernt).
- **Geändert 16.12.2026 (CHECKLIST3, Betreiber: „es soll wirklich funktioniert haben“):** Befehle und Client-Events
  zählen nur, wenn der Spieler während des Handlers keine rote Notification bekommen hat (core/notify.ts → markFailure,
  Meldestellen übergeben failureMark an reportActivity). Vorsichtig: eine rote Meldung eines gleichzeitig laufenden
  anderen Events desselben Spielers verhindert die Erkennung. Hooks unverändert (werden nach Erfolg ausgelöst).
- Fehlt die Tabelle (V097 nicht eingetragen), läuft die Checkliste ohne Erkennung und Pins weiter (Warnung im Log).

## 5. HUD-Pins (Zusatzauftrag)

- Je Account bis zu 3 Punkte (`CHECKLIST_PIN_MAX`, Server prüft), Tabelle `test_checklist_pin` (überlebt Relog).
- Anpinnen/Lösen über Reißzwecke im Fenster (`checklist_pin(itemId, bool)`); abgehakte Punkte lassen sich nicht anpinnen.
- HUD `ui/src/components/hud/ChecklistPins.vue`: kleine Liste rechts, nur sichtbar mit Pins, ohne Maus-Interaktion;
  Alt-Design neutral (keine Palettenfarbe → kein Theme-Generator-Eintrag nötig), Neu-Design über `body.theme-new` und
  `--iv-*`-Tokens. `node scripts/gen-ui-theme.mjs --check` grün.
- Server schickt `checklist_pins` nach dem Spawn (Hook `characterSpawned`, nur Testserver), nach jedem Anpinnen/Lösen
  und wenn ein angepinnter Punkt abgehakt wird (manuell „ok“ oder automatisch erkannt): dann löst der Server den Pin bei
  allen Accounts (eine DELETE-Abfrage) und meldet es kurz. „Fehler“ löst den Pin nicht.

## 6. Dateien

| Datei | Änderung |
|---|---|
| `scripts/gen-testcheckliste.mjs` | Marker lesen (`splitMarkers`), `auto`/`run` übernehmen |
| `src/server/core/activity.ts` | neu: Beobachtungspunkt |
| `src/server/chat/chat.ts`, `src/server/core/events.ts`, `src/server/core/hooks.ts` | je eine Meldezeile |
| `src/server/devtools/checklist-model.ts` | Typen, `parseRunTemplate`, `fillRunTemplate`, `autoTriggerIndex`, `plainItemText` |
| `src/server/devtools/checklist.ts` | Ausführen, Erkennung, Pins, Fensterdaten |
| `src/server/migrations/v097-test-checklist-auto.ts` | neu: zwei Tabellen (additiv) |
| `src/client/modules/checklist.ts` | Weiterleitung `checklist_run`, `checklist_pin`, `checklist_auto`, `checklist_pins` |
| `src/shared/checklist-view.js` | Status „auto“, Filter, Zählung, Export, Startwerte/Vorschau der Befehle |
| `ui/src/components/window/TestChecklist.vue` | Ausführen, Plakette, Pins, Filter |
| `ui/src/components/hud/ChecklistPins.vue` | neu: HUD-Liste |
| `ui/src/components/hud/Hud.vue` | Import + Eintrag `ChecklistPins` |
| `docs/TESTCHECKLISTE.md` | nur Marker ergänzt (keine Punkte geändert) |

Offen (gemeinsame Datei, Koordinator): Eintrag `TEST_CHECKLIST_AUTO_MIGRATIONS` in `src/server/migrations/index.ts`.

## 7. Tests

`tests/checklist.test.ts` (Whitelist, Platzhalter-Prüfung, Rechte über handleChat, Ratenlimit, Erkennung über
Befehl/Event/Hook, nur Testserver, fehlende Tabelle, Pins max. 3/Lösen/Relog/Abhaken, core/activity, Migration),
`tests/testcheckliste.test.ts` (Marker, stabile Kennungen, Fehler-Marker, Vorlagen, Auslöser existieren),
`tests/client/checklist-view.test.ts` (Status/Filter/Zählung/Export „auto“, Startwerte, Einbindung HUD/Client).

## Nachtrag 16.12.2026 – V110 CHECKRESET

Alle Einträge in `test_checklist_auto` aus der Zeit vor CHECKLIST3 (nur ausgelöst, nicht zwingend erfolgreich) werden
einmalig entfernt (`src/server/migrations/v110-checklist-auto-reset.ts`). Vorher: vollständiges DB-Backup
(backupFirst) und Kopie nach `test_checklist_auto_bak_v110`. Wiederherstellen bei Bedarf:
`INSERT IGNORE INTO test_checklist_auto SELECT * FROM test_checklist_auto_bak_v110`. Manuelle Status und Pins bleiben.
