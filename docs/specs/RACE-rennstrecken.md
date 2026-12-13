# RACE – Rennstrecken mit Bestzeiten

Stand 13.12.2026 (Betreiberwunsch, Migration V072). Code: `src/server/races/races-core.ts` (reine Logik: Geometrie,
Durchfahrt, Mindestzeiten, Klassen, Zeiten, Wochenschlüssel), `src/server/races/races.ts` (Strecken, Editor, Läufe,
Gruppenrennen, Bestzeiten, Wochenpreise, Events, Befehle). Client: `src/client/modules/races.ts`. UI:
`ui/src/components/hud/RaceHud.vue` (HUD), `ui/src/components/window/smartphoneApps/races.vue` (Handy-App „Rennen“).
Tests: `tests/races.test.ts`, `tests/client/races.test.ts`.

Status: Code implementiert, Syntax geprüft, Tests erfolgreich. **Ingame nicht getestet.**

## 1. Ziel
Zugängliches Zeitfahren ohne Startgeld: Das Team legt Strecken ingame an, Spieler fahren solo (oder optional in einer
kleinen Gruppe) mit dem eigenen Fahrzeug gegen die Uhr. Bestzeiten je Strecke (persönlich, Top 10, Woche). Fortschritt
und Zeit misst ausschließlich der Server – der Client zeigt nur an.

## 2. Vorhandene Mechanik, auf der aufgebaut wird
| Vorhanden | Nutzung |
|---|---|
| Checkpoint-Anzeige der Nebenjobs (`client/modules/jobs.ts`, `CreateCheckpoint`) | gleiche Natives für Rennen-Checkpoints, aber ohne Tick pro Frame (Checkpoints sind persistente Objekte) |
| Routenjobs (`economy/route-jobs.ts`): Fahrersitz/Fahrzeug serverseitig prüfen | gleiche Prüfung `GetVehiclePedIsIn` + `GetPedInVehicleSeat(veh, -1)` |
| Fahrzeugzugang (`vehicles/access.ts` `canUseInside`), Fahrzeugart (`vehicles/model-type.ts` `spawnType`) | „eigenes Fahrzeug“ und Fahrzeugklasse |
| Paintball-Lobby (`events/paintball.ts`) | Vorbild für Lobby (hier ohne Dimension, ohne Einsatz) |
| NativeUI-Menü + `expectCallback` (wie Lotto-Stand) | Menü am Start (E) |
| Handy-App-Muster (Kalender, Lotto) | App „Rennen“ |
| HUD-Muster (Taximeter, SzenarioCap) | Renn-HUD (Zeit, Checkpoint x/y, Runde) im Alt-/Neu-Design |
| Rechte-Register, Einstellungen, Admin-Log, Anti-Cheat-Log | §6, §7 |

Die Fahrschule (DMV) ist im Port eine Laptop-Verwaltung ohne Fahrkurs-Checkpoints – nichts wiederverwendbar.
Es gab im Bestand kein Rennsystem.

## 3. Daten (Migration V072)
- `race_tracks`: Name (48), Start (x, y, z, Richtung), Art `sprint` (letzter Checkpoint = Ziel) / `circuit`
  (Rundkurs: Ziel = Startlinie, `laps` Runden), Fahrzeugklasse (`any`, `car`, `bike`, `truck`, `boat`, `air`),
  `enabled`, Länge (m, berechnet), created/updated/deleted (_by = Charakter-ID). Soft Delete (`deleted_at`).
- `race_checkpoints`: (track_id, idx) → x, y, z, Radius.
- `race_times`: Strecke, Charakter, Zeit (ms), Modus (`solo`/`group`), Platz (Gruppe), Fahrzeugmodell, Wochenschlüssel
  (`JJJJ-Www`, ISO-Woche Serverzeit), `invalidated_at/by` (Team kann eine Zeit für ungültig erklären, sie bleibt in
  der DB). Indizes für Top-Listen, Woche und persönliche Bestzeit.
- `race_weekly_prizes`: (track_id, week_key, place) → Charakter, Betrag, Zeitpunkt. Primärschlüssel macht die
  Auszahlung idempotent (auch nach Neustart nie doppelt).

## 4. Regeln
### Strecke anlegen (Team, Recht `events.races`)
`/strecke neu <Name>` (Start = eigene Position/Blickrichtung bzw. Fahrzeug), `/strecke cp [Radius]` (Checkpoint an
der eigenen Position, Reihenfolge = Eingabereihenfolge), `/strecke zurück` (letzten Checkpoint entfernen),
`/strecke runden <n>` (1 = Sprint, ≥ 2 = Rundkurs), `/strecke klasse <alle|auto|motorrad|lkw|boot|luft>`,
`/strecke fertig` (prüfen und speichern), `/strecke abbrechen`. Nur in Dimension 0. Der Entwurf wird dem Ersteller als
Checkpoints angezeigt. Prüfung beim Speichern: Name 3–48 Zeichen, 2 … `races.maxCheckpoints` Checkpoints, Abstand
benachbarter Punkte ≥ `races.minGap` m (inkl. Start), Radius `races.cpRadiusMin`–`races.cpRadiusMax`, höchstens
`races.maxTracks` Strecken. Verwaltung: `/strecke liste`, `/strecke an|aus <ID>`, `/strecke löschen <ID>` (Soft Delete,
laufende Läufe werden abgebrochen). Zeit ungültig: `/strecke zeit <Zeit-ID>` (Recht `events.raceTimes`).
Alle Änderungen gehen ins Admin-Log (Typ „Rennen“).

### Zeitfahren (Spieler)
- Start am Startpunkt (Blip/Marker, Radius `races.startRadius`), E → Menü „Zeitfahren starten“.
- Voraussetzungen: Dimension 0, Fahrersitz, **eigenes Fahrzeug** (`canUseInside` = Besitzer, Schlüssel oder
  Firmenschlüssel; keine Fraktions-, Job-, Miet- oder Testfahrzeuge), passende Klasse, nicht tot/gefesselt, nicht in
  einem anderen Lauf/einer Lobby, nicht im Paintball/Fraktionskampf, Strecke aktiv.
- Countdown `races.countdownSeconds` (Fahrzeug clientseitig festgehalten). Beim Start prüft der Server erneut Ort
  (Startradius + 10 m), Fahrzeug und Sitz; die Zeit beginnt mit dem Startsignal des Servers.
- **Serverseitige Prüfung im Intervall** `races.sampleMs` (Standard 1000 ms, kein Tick pro Frame):
  - Abbruch bei Aussteigen, Fahrzeugwechsel, Sitzwechsel, Tod, Dimensionswechsel, Fesseln, Disconnect, Löschen der
    Strecke, Zeitlimit `races.maxMinutes`, `/rennen abbrechen`.
  - Durchfahrt: Strecke zwischen zwei Positionsproben (Liniensegment) muss den Checkpoint im Radius +
    `races.tolerance` m berühren; Durchfahrtszeit wird auf dem Segment interpoliert (genauer als das Intervall).
    Mehrere Checkpoints in einem Intervall werden nacheinander erkannt.
  - Teleport/Cheat: Weg je Probe > `races.maxSpeed` × Zeit × 1,25 + 15 m → Lauf ungültig. Mindestzeit je Abschnitt:
    max(`races.minSectionMs`, (Luftlinie − Radien − 2 × Toleranz) / `races.maxSpeed`) – schneller → Lauf ungültig.
    Vom Server veranlasste Ortswechsel (Admin-Teleport, `lastServerMove`) brechen nur ab.
  - Ungültige Läufe: Meldung an den Spieler, Eintrag im Anti-Cheat-Log (`log_anticheat`) – **kein Strike, kein Bann**.
- Ziel: Zeit wird gespeichert; Meldung mit Platz in Top 10/Woche und neuer persönlicher Bestzeit. Erreichen mehrere
  Fahrer das Ziel in derselben Probe, entscheidet die interpolierte Zielzeit über den Platz.

### Gruppenrennen (Einstellung `races.group`, Standard an)
- E am Start → „Gruppenrennen eröffnen“: Lobby (eine je Strecke) für `races.lobbySeconds`; Spieler in
  `races.announceRange` m erhalten eine Meldung. Beitreten per E-Menü (eigenes Fahrzeug, Klasse, wie oben),
  höchstens `races.groupMax` Fahrer. Verlassen über Menü oder `/rennen abbrechen`.
- Start durch den Ersteller (Menü) oder automatisch nach Ablauf der Lobbyzeit, wenn ≥ 2 Fahrer bereit sind; sonst
  löst sich die Lobby auf. Wer beim Start nicht im Umkreis `races.groupStartRadius` m mit eigenem Fahrzeug am
  Steuer ist, fliegt aus der Lobby. Gemeinsamer Countdown und Startzeitpunkt; Platzierung nach Zielzeit.
- Ergebnis an alle Teilnehmer, Zeiten zählen für die Bestenlisten (Modus `group`, Platz gespeichert).

### Bestzeiten
- Persönlich (beste gültige Zeit je Strecke), Top 10 gesamt (je Charakter die beste Zeit), Top 10 der laufenden
  Woche. Anzeige: E am Start → „Bestzeiten“ (Benachrichtigung: Top 3, Wochenbester, eigene Bestzeit) und Handy-App
  „Rennen“ (alle Strecken, Details mit Top 10 gesamt/Woche, persönliche Bestzeit, Route zum Start).
- Top-Listen werden je Strecke kurz zwischengespeichert (30 s) und bei neuen Zeiten verworfen.

### Wochenpreise (optional)
`races.prize1/2/3` (Standard **0** = aus). Nach Wochenwechsel (Prüfung jede Minute und beim Start) erhalten die
besten drei der Vorwoche je aktiver Strecke den Betrag aufs Konto (kaufmännisch gerundet), nur wenn mindestens
`races.prizeMinDrivers` verschiedene Fahrer in der Woche gefahren sind. Buchung in einer Transaktion zusammen mit dem
Eintrag in `race_weekly_prizes`; offline per DB-Gutschrift, online über `bankTransaction` (log_money). Nur die direkt
vorangegangene Woche wird nachgeholt.

## 5. Events
Client → Server (alle mit Argumentprüfung, Ratenlimit): `races_request`, `races_requestTrack(id)`,
`races_locate(id)` (Handy nötig), NativeUI-Menü (nur nach E am Start, `expectCallback`): `nativeUI_raceSolo`,
`nativeUI_raceBest`, `nativeUI_raceLobbyOpen`, `nativeUI_raceLobbyJoin`, `nativeUI_raceLobbyStart`,
`nativeUI_raceLobbyLeave`. Es gibt **kein** Event „Checkpoint erreicht“ – der Client meldet keinen Fortschritt.
Server → Client: `race_countdown(json)`, `race_go(json)`, `race_progress(json)`, `race_finish(json)`,
`race_stop(reason)`, `race_editor(json)` (Entwurf anzeigen), `smartphone_setRaceData`, `smartphone_setRaceTrack`,
vorhandenes `smartphone_locate`.

## 6. Rechte (Rechte-Register, Kategorie „Events“)
- `events.races` – Strecken anlegen, aktivieren/deaktivieren, löschen (Standard Rang 6, Rolle `eventver`).
- `events.raceTimes` – Zeiten für ungültig erklären (Standard Rang 7, Rolle `eventver`).

## 7. Einstellungen (/settings, Kategorie „Rennen“)
`races.enabled` (an), `races.blips` (an), `races.blipSprite` (315), `races.blipColor` (46), `races.startRadius` (8),
`races.sampleMs` (1000), `races.maxSpeed` (110 m/s ≈ 396 km/h), `races.tolerance` (6), `races.minSectionMs` (300),
`races.maxMinutes` (20), `races.countdownSeconds` (5), `races.cpRadiusDefault` (8), `races.cpRadiusMin` (3),
`races.cpRadiusMax` (30), `races.minGap` (15), `races.maxCheckpoints` (60), `races.maxTracks` (50),
`races.restartSeconds` (5), `races.group` (an), `races.groupMax` (8), `races.lobbySeconds` (60),
`races.groupStartRadius` (35), `races.announceRange` (80), `races.prize1/2/3` (0), `races.prizeMinDrivers` (3).
Schnellmodus: Lobbyzeit 15 s (`quickOverride`), Wochenpreise unverändert (Wochengrenze).

## 8. Befehle
- `/strecke …` – Team (siehe §4).
- `/rennen` – laufenden Lauf/Lobby anzeigen bzw. Hinweis; `/rennen abbrechen` – Lauf abbrechen / Lobby verlassen.

## 9. Offene Fragen an den Betreiber
1. „Eigenes Fahrzeug“ = Besitzer, Schlüssel oder Firmenschlüssel. Sollen Mietwagen/Fraktionsfahrzeuge erlaubt sein?
2. Höchstgeschwindigkeit 110 m/s (≈ 396 km/h) als Plausibilitätsgrenze – bei sehr schnellen Fahrzeugen ggf. erhöhen.
3. Gruppenrennen standardmäßig an, bis 8 Fahrer, Lobby 60 s – passend?
4. Wochenpreise je Strecke für Platz 1–3 (Standard 0) – oder lieber nur ein Gesamtpreis je Woche?
5. Blip 315 / Farbe 46 – nach Sichtprüfung ingame ggf. anpassen.
6. Bestenlisten zeigen den vollen Charakternamen (RP-Name). Gewünscht oder lieber gekürzt („Vorname N.“)?
7. Wochenpreise: Ist eine Woche ausgewertet (Montag nach 0 Uhr), gilt sie als abgeschlossen – ein später gesetzter
   Preis wirkt erst für die laufende Woche.
