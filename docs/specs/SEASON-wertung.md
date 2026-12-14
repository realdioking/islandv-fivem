# SEASON – Saison-Wertung für Rennen und Wettbewerbe

Stand 14.12.2026 (Betreiberwunsch, Migration V081). Code: `src/server/events/season-core.ts` (reine Logik:
Saisonfenster, Ranglisten je Strecke, Punkte-Gesamtwertung), `src/server/events/season-scoring.ts` (Live-Ranglisten,
Saisonende-Auswertung, Preise, Benachrichtigung, `/saison`). Angebunden in `src/server/races/races.ts` (App-Reiter,
Cache-Invalidierung) und `src/server/economy/competitions.ts` (Saison-Quelle, Saison-Rangliste, „Letzte Saison“).
Client: `src/client/modules/races.ts`. UI: `ui/src/components/window/smartphoneApps/races.vue`, `competitions.vue`.
Tests: `tests/season-scoring.test.ts`, Ergänzungen in `tests/races.test.ts`, `tests/competitions.test.ts`,
`tests/client/races.test.ts`, `tests/migrations.test.ts`.

Status: Code implementiert, Syntax geprüft, Tests erfolgreich. **Ingame nicht getestet.**

## 1. Ziel
Eine gemeinsame Saison für Rennen und Wettbewerbe (Angeln/Jagd), gesteuert über den Kalender: Während einer Saison
gibt es Saison-Ranglisten, am Saisonende wird automatisch genau einmal ausgewertet, das Ergebnis bleibt dauerhaft
sichtbar („Letzte Saison“). Kein Grind, keine Strafen – Preise sind optional (Standard 0 = nur Ehre).

## 2. Vorhandenes und Zusammenführung
| Vorhanden | Befund | Umsetzung |
|---|---|---|
| Kalender (`events/calendar.ts` `currentSeason()`, Tabelle `calendar_seasons`) | Saison = Name, erster und letzter Tag (einschließlich), Team pflegt sie in der Handy-App „Kalender“ | **einzige Saison-Quelle** |
| Wettbewerbe (`economy/competitions.ts`) | hatten bereits einen Reiter „Saison“ = laufende Kalender-Saison (von main.ts per `registerCompetitions(currentSeason)` übergeben), berechneten das Fenster aber selbst; keine Auswertung am Saisonende | Fensterberechnung entfernt → `activeSeasonWindow()` aus season-scoring; die Saison-Quelle wird von `registerCompetitions` an `registerSeasonScoring` weitergereicht (main.ts unverändert) |
| Rennen (`races/races.ts`) | Bestzeiten gesamt/Woche, Wochenpreise (`race_weekly_prizes`, idempotent per PK) | Saison-Rangliste je Strecke + Punkte-Gesamtwertung, gleiche Regeln für gültige Zeiten |
| Gutschrift online/offline (`economy/bank-credit.ts`) | `creditBankInTx` / `applyBankCredits` | Saisonpreise |
| Abrechnungsmuster (`competition_settlements`, `race_weekly_prizes`) | Primärschlüssel verhindert Doppelauszahlung | `season_settlements` (PK `season_id`) |

## 3. Regeln
### Saisonfenster
- Fenster = erster Tag 00:00 bis Tag nach dem letzten Tag 00:00 (exklusiv), Serverzeit. Bei überlappenden Saisons
  gilt für die Live-Anzeige die zuletzt begonnene (Kalender-Regel `seasonAt`); ausgewertet wird jede Saison für sich.
- Ohne laufende Saison: Reiter „Saison“ zeigt einen Hinweis (und ggf. die letzte Saison); es wird nichts live gewertet.

### Rennen
- Saison-Rangliste je Strecke: beste **gültige** Zeit je Fahrer im Fenster (`invalidated_at IS NULL`,
  `race_times.created_at` im Fenster). Zeiten gelöschter Strecken zählen nicht (auch nicht rückwirkend bei der
  Auswertung). Gesperrte Strecken zählen weiter (die Zeiten wurden gültig gefahren). Gleichstand: kleinere
  Charakter-ID (wie die bestehenden Bestzeitenlisten).
- Gesamtwertung: Platz 1–10 je Strecke erhalten Punkte `season.racePoints1–10` (Standard 25-18-15-12-10-8-6-4-2-1).
  Sortierung Punkte → Streckensiege → Podestplätze → Charakter-ID. Fahrer ohne Punkte erscheinen nicht.
- Preise (optional) nur für die Gesamtwertung Platz 1–3 (`season.racePrize1–3`); je Strecke nur Ehre.

### Wettbewerbe
- Saison-Rangliste je Kategorie (größter Fisch, meiste Fische, beste Jagd) = vorhandene Rangliste
  (`competitions.ts ranking`) über das Saisonfenster (`caught_at`). Preise Platz 1–3 je Kategorie (`season.compPrize1–3`).

### Saisonende (automatisch)
- Takt alle 60 s; DB-Abfrage nach Tageswechsel bzw. höchstens alle 5 min. Ausgewertet werden nicht gelöschte Saisons,
  deren letzter Tag vor dem heutigen liegt (Karenz 2 min nach Mitternacht, damit eine gerade gespeicherte Zeit zählt)
  und höchstens `season.settleMaxAgeDays` zurückliegt, ohne Eintrag in `season_settlements`.
- Eine Transaktion: `INSERT IGNORE season_settlements` (PK → genau einmal, auch nach Neustart/zwei Instanzen),
  Ergebnistafeln (Top 25) in `season_results`, Gutschriften per `creditBankInTx` (online und offline). Nach dem Commit:
  `applyBankCredits` (geladenes Konto nachziehen bzw. log_money für Offline-Buchung), Gewinner online benachrichtigen
  (Notification + Handy-SMS), Ankündigung an alle (`announceAll`, Einstellung `season.announce`).
- Preise nur ab `season.minParticipants` Teilnehmern je Wertung. Gelöschter Charakter → kein Preis (Ergebnis bleibt).
- Offline-Gewinner: `notified = 0` → Meldung beim nächsten Einloggen (Hook `characterLoaded`).
- Kein manuelles Auswerten/Zurücksetzen per Befehl (Absicht: Geldfluss nur über den einen, idempotenten Weg).

## 4. Daten (Migration V081, rein additiv)
- `season_settlements` (PK `season_id`): Name, erster/letzter Tag (Schnappschuss), `settled_at`. Index `ends_at`.
- `season_results` (PK `season_id`, `board`, `place`): `board` = `race` | `track:<id>` | `comp:<Kategorie>`,
  Charakter, Name und Tafelname (Schnappschuss), Wert (Punkte/ms/Wettbewerbswert), Anzeige, Preis, `notified`.
  Index (`character_id`, `notified`) für die Login-Meldung.
- Index `idx_race_times_season` auf `race_times` (`created_at`, `track_id`, `character_id`, `time_ms`, `invalidated_at`).

## 5. Events / Befehle
| Event | Richtung | Inhalt |
|---|---|---|
| `races_requestSeason` | Client → Server (Handy nötig, Ratenlimit cost 2) | Reiter „Saison“ der Rennen-App |
| `smartphone_setRaceSeason` | Server → Client → `races.setSeason` | `{ active: {...} \| null, last: {...} \| null }` |
| `smartphone_setRaceTrack` (erweitert) | Server → Client | zusätzlich `season` (Saison-Top der Strecke oder null) |
| `smartphone_setCompetitionData` (erweitert) | Server → Client | zusätzlich `seasonPrizes`, `seasonMinParticipants`, `lastSeason` |

Befehl `/saison` (alle Spieler): laufende Saison, Führender und eigener Platz in der Renn-Gesamtwertung.
Keine neuen Rechte (Saisons legt das Team wie bisher im Kalender an, Recht `events.calendar`).

## 6. Einstellungen (/settings, Kategorie „Saison“)
`season.settle` (an), `season.settleMaxAgeDays` (30), `season.racePoints1–10` (25…1), `season.racePrize1–3` (0),
`season.compPrize1–3` (0), `season.minParticipants` (2), `season.topCount` (10), `season.announce` (an),
`season.announceSeconds` (25).

## 7. Performance
- Live-Rangliste der Rennen: eine gruppierte Abfrage über alle Strecken im Fenster (Index V081), 30 s
  zwischengespeichert; neue/ungültige Zeiten und gelöschte Strecken leeren den Zwischenspeicher.
- Wettbewerbe: vorhandener Ranglisten-Cache (`competition.cacheSeconds`) und Index `idx_comp_kind_time`.
- „Letzte Saison“: zwei Abfragen per PK/Index, 30 s zwischengespeichert, nach einer Auswertung geleert.
- Kein Tick pro Frame; Saisonende-Takt 60 s.

## 8. Festlegungen zur Bestätigung durch den Betreiber
1. Punkteskala 25-18-15-12-10-8-6-4-2-1 je Strecke (wie Formel 1), Gleichstand nach Siegen/Podest.
2. Preise nur Gesamtwertung Rennen und je Wettbewerbskategorie, nicht je Strecke; Standard überall 0.
3. Gesperrte Strecken zählen, gelöschte nicht.
4. Saisons, die mehr als 30 Tage vor dem Auswerten endeten, werden nicht mehr automatisch ausgewertet.
5. Ankündigung als Bildschirm-Ankündigung an alle (`announceAll`, wie Wettbewerbs-/Kalenderankündigungen).

## 9. Offene Punkte / Hinweise
- `race_times.created_at` setzt die Datenbank (CURRENT_TIMESTAMP), die Saisongrenzen rechnet der Server in seiner
  lokalen Zeit – Datenbank und FXServer müssen dieselbe Zeitzone haben (heute derselbe Rechner).
- Wird eine Saison nachträglich verlängert/gelöscht, nachdem sie ausgewertet wurde, bleibt das gespeicherte Ergebnis.
- Erfolge (ACH) für Saisonplätze sind nicht angebunden (character/achievements.ts in dieser Runde nicht geändert).
- Testserver: Saison mit vergangenem Enddatum im Kalender anlegen → Auswertung innerhalb von ≤ 5 min.
