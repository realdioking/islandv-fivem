# ACH – Erweiterung der Erfolge (13.12.2026)

Betreiberwunsch „Errungenschaften auch cool“, kein Hardcore. Erweitert das vorhandene Erfolge-System
(`src/server/character/achievements.ts`, V053 `character_achievements`, Profil-App, `/erfolge`) – **kein zweites System**.
Linie unverändert: **keine Geld- oder Item-Belohnung**, nur Langzeitmotivation.

## Regeln

- Jeder neue Erfolg hängt wie bisher an einem Zähler (`stat`), mehrere Stufen teilen sich den Zähler.
- An jedem System genau ein leichter Aufruf **an der Erfolgsstelle** (nach erfolgreicher Buchung/Validierung),
  nie bei Abbruch, Fehler oder Ablehnung.
- Neue Kategorien: **Sport** (Rennen, Wettbewerbe), **Gemeinschaft** (IslaPic), **Untergrund** (Auftragsbrett).
  Jagd unter „Freizeit“, Mechaniker-Wartung unter „Arbeit“, Dienstzeit unter „Fraktion“.

| Zähler | Quelle (Erfolgsstelle) | Stufen |
|---|---|---|
| `racesFinished` | `races/races.ts` `saveTime` – nach dem Speichern der gültigen Zielzeit | 1 / 25 / 100 |
| `raceGroupWins` | `races.ts` `lobbyRunEnded` – Platz 1 mit gültiger Zeit, ≥ 2 Starter | 1 / 10 / 50 |
| `raceWeeklyBests` | `saveTime` – Platz 1 der Woche auf der Strecke, **nur wenn die Wochenführung neu (zurück)erobert wird** (eigene Verbesserung als Führender zählt nicht) | 1 / 10 |
| `compPodiums` / `compWeeklyWins` | `economy/competitions.ts` `settle` (Woche) – Plätze 1–3 je Kategorie bei ≥ `competition.minParticipants` Teilnehmern, unabhängig von Preisen; nach dem Commit | 1 / 10 · 1 / 10 |
| `compTournamentWins` | `settle` (Turnier) – Platz 1; abgebrochene Turniere zählen nicht | 1 / 5 |
| `huntKills` | `economy/hunting.ts` nach der Ausbeute – **nur mit Jagdschein** (Wilderei wird nicht belohnt) | 1 / 50 / 250 |
| `maintenanceJobs` | `vehicles/maintenance.ts` Mechaniker-Auftrag nach bezahlter, gespeicherter Wartung; **nicht** am eigenen Fahrzeug (Zahler = Mechaniker), nicht Selbstbedienung | 1 / 50 / 250 |
| `dutyMinutes` | `fraction/duty-time.ts` Minutentakt – neu gezählte volle **aktive** Minuten nach erfolgreichem Speichern (AFK zählt nicht); Anzeige in Stunden | 10 h / 100 h / 500 h |
| `socialPosts` | `laptop/social.ts` `createPost` nach dem INSERT | 1 / 50 |
| `socialLikes` (Zustand) | erhaltene Likes **anderer** auf nicht gelöschte eigene Beiträge | 10 / 100 / 500 |
| `socialFollowers` (Zustand) | aktuelle Follower | 10 / 50 |
| `contractsDone` | `crime/contracts.ts` `settleContract` – je ausgezahltem Auftragnehmer (Bestätigung oder Team-Auszahlung); Erstattungen zählen nicht | 1 / 10 / 50 |

Kalender/Events: Es gibt keine eindeutige Teilnahme-Stelle (nur Erinnerungen/Modi) → **weggelassen**.

Bewusst **keine** Erfolge für Einbruch, Schmuggel, Geldwäsche (würde Kriminalität belohnen/Grind fördern). Nachrüstbar
mit je einer Zeile `trackAchievement(c, '<stat>')` an der Erfolgsstelle plus Definitionen in `ACHIEVEMENTS`.

## Technik

- `trackAchievementById(characterId, stat, n)`: für Abrechnungen, deren Empfänger offline sein kann (Wettbewerbe,
  Auftragsbrett, Mechaniker nach dem Ausloggen). Geladen → im Speicher (mit Meldung, falls online); sonst lesen →
  erhöhen → sofort schreiben (Upsert mit `GREATEST`/`COALESCE`, nie ein Rückschritt), je Charakter nacheinander.
  Offline-Freischaltungen erscheinen ohne Meldung in der Profil-App.
- `setAchievementState(c, stat, wert)`: Zustandswert eines anderen Systems (nur nach oben).
- `addAchievementStateLoader(name, fn)`: Zustands-Lader laufen beim Laden des Charakters (IslaPic: Likes/Follower,
  also auch Zuwachs während der Offline-Zeit). Online-Empfänger werden nach neuem Like/Follow sofort nachgezogen
  (eine COUNT-Abfrage, nur wenn der Empfänger online ist).
- Likes/Follower als **Zustand**, nicht als Zähler: Entliken/erneut Liken bzw. Ent-/Neufolgen treibt nichts hoch.
- Dienstzeit: Sitzung merkt sich `trackedMinutes`; ein fehlgeschlagener Herzschlag wird im nächsten Takt nachgeholt.
  Rest unter einer Minute je Abschnitt (Mitternachtsteilung, Verlassen) verfällt – bewusst einfach.

## Saison (nur Anzeige)

Profil-App zeigt bei laufender Kalender-Saison (`currentSeason()`, über `economy/competitions.ts seasonEntries`) den
Bereich „Saison ‹Name›“ mit Zeitraum, Resttagen und drei Saison-Zielen (10/50/150 gewertete Fänge/Jagden in der Saison).
Live berechnet beim Öffnen, **nicht gespeichert, nicht in der Gesamtzahl, keine Meldung**.
Begründung: Eine Speicherung je Saison bräuchte dynamische Erfolgs-IDs im festen Schema V053 (Neuladen ignoriert
unbekannte IDs); das Live-Zählen aus `competition_catches` (Index `character_id`) ist schemafrei.

## Sichtbarkeit (IslaPic)

- Profilansicht zeigt ein Abzeichen-Feld: Anzahl freigeschalteter Erfolge / Gesamt + bis zu 3 zuletzt freigeschaltete
  Titel (serverseitig `achievementBadge`: geladener Stand, sonst ein Lesezugriff auf `character_achievements`).
- Spieler-Einstellung „Erfolge öffentlich zeigen“ im IslaPic-Profil (Standard an), Spalte
  `social_profiles.show_achievements` (**Migration V076**, additiv). Verborgen → andere sehen nichts, der Inhaber sieht
  sein Abzeichen mit Hinweis „nur für dich sichtbar“. Gesperrte Profile zeigen kein Abzeichen.
- Event `laptop_social_saveProfile` bekommt ein optionales 7. Argument (bool, Standard an) – alte Aufrufe bleiben gültig.

## Events / Daten

- `smartphone_setAchievements` (Server → Handy): zusätzlich `season` (oder `null`) und je Erfolg `unit` (z. B. „Std.“).
- `laptop_social_setData('profile')`: `profile.achievements` (`{ unlocked, total, recent[] }` oder `null`),
  `profile.achievementsHidden`; `me.profile.showAchievements`.

## Einstellungen / Rechte / Befehle

Keine neuen (reine Anzeige ohne Zahlen mit Spielwirkung; Schwellen sind feste Erfolgsdefinitionen wie bisher).
`/erfolge` zeigt die Einheit bei Dienststunden.

## Offene Fragen an den Betreiber

1. Schwellen (z. B. 500 Dienststunden, 250 Wartungen) – passen sie zur Spielerzahl?
2. Mechaniker-Wartung am eigenen Fahrzeug zählt nicht – so gewünscht?
3. Wettbewerbs-Platzierung zählt auch ohne Preis (Preis 0), aber nur ab Mindestteilnehmerzahl – so gewünscht?
4. Kategorie „Untergrund“ für das Auftragsbrett – Name ok?
