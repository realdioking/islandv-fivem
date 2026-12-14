# GOALS – Tages-, Wochen- und Gemeinschaftsziele (14.12.2026)

Betreiberwunsch: Spaß und Langzeitmotivation, **kein Hardcore-RP**. Ergänzt die Erfolge (ACH, `docs/specs/ACH-erfolge-erweiterung.md`)
um wechselnde Kurzziele. Linie „Erfolge ohne Geld“ bleibt: **kein Geld, keine Items** als Belohnung.
Migration **V089** (`src/server/migrations/v089-goals.ts`).

## 1. Tages- und Wochenziele (je Charakter)

- Täglich und wöchentlich je **3** (Einstellung) zufällige Ziele aus dem Pool `goal_pool` (DB, ADR-022), je Zeitraum
  verschiedene Aktivitäten (gewichtete Auswahl, Spalte `weight`).
- **Nur vorhandene Aktivitäten**, gezählt an denselben Erfolgsstellen wie die Erfolge (`trackAchievement`):

| Messgröße | Erfolgsstelle | Bedingung (wie Erfolge) |
|---|---|---|
| `fishCaught` | `economy/fishing.ts` nach dem Einlagern | jeder Fang (auch Müll – wie Erfolg „Petri Heil“) |
| `routeStops` | `economy/route-jobs.ts` `pay` | gültig erledigter Routenjob-Auftrag (Trucker/Lieferung/Bus) |
| `harvests` | `economy/farming.ts` | erfolgreiche Ernte |
| `racesFinished` | `races/races.ts` `saveTime` | gespeicherte, gültige Zielzeit |
| `huntKills` | `economy/hunting.ts` | nur mit Jagdschein |
| `paintballKills` | `events/paintball.ts` | Treffer-Kill |
| `socialPosts` | `laptop/social.ts` `createPost` | gespeicherter Beitrag |

  Erzabbau gibt es im Bestand nicht → kein Erz-Ziel. Eine „Tour“ als Ganzes meldet der Bestand nicht; gezählt werden
  Routenjob-**Aufträge** (Text entsprechend).
- **Keine Doppelzählung:** `achievements.ts` ruft je `trackAchievement`/`trackAchievementById` genau einmal die
  angemeldeten Zuhörer (`onAchievementProgress`). Kein System hat einen zweiten Aufruf bekommen.
- **Reset** zur Einstellung `goals.resetHour` (Standard 04:00 Serverzeit); Wochenziele montags zur selben Stunde.
  Zuteilung beim Einloggen bzw. beim ersten Ereignis/Speicherlauf nach dem Wechsel: `INSERT IGNORE` auf den
  Primärschlüssel (Charakter, Zeitraum, Platz) und erneutes Lesen – **idempotent** (Neustart, Doppel-Laden).
  Alte Zeiträume bleiben in der DB.
- **Abschluss genau einmal:** `UPDATE … SET completed_at WHERE completed_at IS NULL`; nur bei `affectedRows = 1`
  Meldung, Erfahrung und Erfolgszähler. Schreibfehler → nächster 60-s-Lauf versucht es erneut.
- Fortschritt im Speicher, gebündelt alle 60 s und beim Verlassen gespeichert (`GREATEST`). Verlassen wartet auf
  laufende Abschlüsse (Erfahrung landet vor dem Speichern des Charakters). Persönliche Ziele zählen nur online.
- **Tauschen:** je Zeitraum `goals.rerolls` (Standard 1) offene Ziele gegen eine andere Aktivität tauschen
  (z. B. ohne Jagdschein). Fortschritt des getauschten Ziels beginnt bei 0.

### Belohnung
- **Erfahrung für die Sozialstufe** (`characters.exp`, wie Payday inkl. Aufstieg bei `payday.expPerLevel × Stufe`),
  Menge je Pool-Eintrag (`xp`, Standard Tagesziel 1, Wochenziel 2), abschaltbar (`goals.xpReward`).
  Hinweis: Die Sozialstufe wirkt im Bestand auf den sozialen Zuschuss (nur mit Haus) – indirekte Wirkung, siehe Fragen.
- Neue Erfolge: „Zielstrebig“ (10 Tagesziele), „Gewohnheitstier“ (100), „Wochenplaner“ (10 Wochenziele),
  „Teil des Ganzen“/„Gemeinschaftsgeist“ (1/10 erreichte Gemeinschaftsziele mit eigenem Beitrag).

## 2. Gemeinschaftsziel (Server)

- Ein Ziel je Woche (gleicher Zeitraum wie Wochenziele), automatisch aus `goal_pool` (`kind = community`) oder vom
  Team gesetzt. `community_goals.period_key` eindeutig → nach einem Neustart gilt dasselbe Ziel weiter.
- Messgrößen wie oben plus `fishKg` (Summe der Fanggewichte aus der Wettbewerbs-Wertung `competition_catches`,
  nur wenn `competition.enabled` an ist – keine zweite Zählstelle, kein zweites Würfeln).
- Beiträge je Woche, Messgröße und Charakter in `community_goal_contrib` (alle Messgrößen, damit ein Wechsel durch das
  Team nichts verliert), gebündelt alle 60 s. Anzeige: Fortschrittsbalken, eigener Beitrag, Top 10 (Einstellung).
- **Erreicht** → in **einer Transaktion** `reached_at` (nur wenn NULL) + Systemtermin im Kalender
  (`events/calendar.ts createSystemCalendarEntry`, `created_by = 0`). Der Kalender kündigt den Effekt an, setzt ihn
  (Doppel-Payday oder Bonus Jobs, Faktor begrenzt auf `calendar.maxPaydayFactor`/`maxJobFactor`) und stellt ihn nach
  einem Neustart wieder her. Zusätzlich Ankündigung „Geschafft! …“ an alle und Erfolgszähler für alle Beitragenden.
  Genau einmal je Woche; Fehler beim Termin → Rollback, nächster Takt versucht erneut.

## Events / Daten

- Client → Server: `goals_request` (ohne Argumente), `goals_reroll` (Art 0 = Tag / 1 = Woche, Platz 0–9; Kosten 3).
- Server → Handy: `smartphone_setGoals` → `profil.setGoals` (`{ enabled, daily, weekly, community }`).

## Einstellungen (/settings, Kategorie „Ziele“)

`goals.enabled`, `goals.resetHour` (4), `goals.dailyCount` (3), `goals.weeklyCount` (3), `goals.xpReward` (an),
`goals.rerolls` (1); `communityGoal.enabled`, `communityGoal.effect` (Doppel-Payday), `communityGoal.factor` (2),
`communityGoal.hours` (3), `communityGoal.announce`, `communityGoal.announceSeconds` (20), `communityGoal.topCount` (10).
Schnellmodus (Testserver): Tag = 10 min, Woche = 30 min.

## Rechte / Befehle

- Recht `ziele.community` (Standard Rang 6, Rolle Eventverwaltung).
- `/ziele` – eigene Tages-/Wochenziele (alle).
- `/gemeinschaftsziel` – Stand (alle; mit Recht zusätzlich ID/Herkunft/Kalendertermin),
  `/gemeinschaftsziel setzen <Art> <Menge> [payday|jobs|keiner] [Faktor] [Stunden]`, `/gemeinschaftsziel arten` (Recht).
  Arten: fische, auftraege, ernten, rennen, jagd, paintball, islapic, fischkg. Nach dem Erreichen nicht mehr änderbar.

## Tabellen (V089)

`goal_pool` (Pool, eindeutig je Art/Messgröße/Menge), `character_goals` (PK Charakter/Zeitraum/Platz),
`community_goals` (eindeutig je Woche), `community_goal_contrib` (PK Woche/Messgröße/Charakter).

## Offene Fragen an den Betreiber

1. Erfahrung als Belohnung (1 je Tagesziel, 2 je Wochenziel, max. ≈ 27/Woche bei 3+3) – passt das Tempo? Die
   Sozialstufe erhöht den sozialen Zuschuss (Haus) – soll Erfahrung trotzdem vergeben werden (sonst `goals.xpReward` aus)?
2. Reset 04:00 Uhr Serverzeit ok?
3. Gemeinschaftsziel-Belohnung Doppel-Payday ×2 für 3 Stunden ok (oder Bonus Jobs)?
4. Pool-Mengen (z. B. 3 Fänge/Tag, 5.000 kg Fisch/Woche) – passen sie zur Spielerzahl?
5. Alte Zeiträume in `character_goals` werden derzeit nicht gelöscht – Aufbewahrungsfrist gewünscht?
