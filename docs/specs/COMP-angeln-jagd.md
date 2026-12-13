# COMP – Wettbewerbe Angeln und Jagd

Stand 13.12.2026 (Betreiberwunsch). Migration **V073**. Code: `src/server/economy/competitions.ts` (Server, DB, Events,
Befehle), `src/server/economy/competitions-core.ts` (reine Logik), `src/shared/competitions.ts` (Daten),
Handy-App `ui/src/components/window/smartphoneApps/competitions.vue`. Tests: `tests/competitions.test.ts`.

Status: Code implementiert, Syntax geprüft (tsc Server/Client/Tests), Vitest erfolgreich, UI-Build erfolgreich.
**Ingame nicht getestet.**

## Regeln

### Messwert (nur Wertung)
- **Fisch**: Nach jedem erfolgreich eingelagerten Fang (`economy/fishing.ts` `reelIn`, gleiche Stelle wie die
  Erfolge) wird ein Gewicht gewürfelt: Art und Größenklasse (klein/normal/groß) ergeben sich aus dem gefangenen Item,
  die Gewichtsspanne je Art steht in `FISH_SPECIES`; klein = 0–35 %, normal = 30–75 %, groß = 70–100 % der Spanne.
  Müll (Algen 109, Schuh 110, Schrott 308) zählt nicht.
- **Jagd**: Nach dem Ausnehmen (`economy/hunting.ts`, nach Vergabe der Ausbeute) gibt es Jagdpunkte je Art:
  Hirsch 8–16, Wildschwein 10–18, Kojote 12–20 (seltener = mehr).
- Items, Item-IDs, Verkaufspreise und Fang-/Ausnehmlogik bleiben **unverändert**. Items haben keine Metadaten, daher
  steht der Messwert nur im Wertungseintrag (`competition_catches`). Der Spieler bekommt eine kurze Meldung
  („Karpfen: 4,32 kg – zählt für die Angel-Wertung.“), abschaltbar.

### Missbrauch
- Es gibt **kein** Client-Event, das einen Wertungseintrag erzeugt. Gewertet wird nur, was die bestehende,
  serverseitig geprüfte Logik bereits als Fang verbucht (Angelplatz in 2,5 m bzw. Schlepper in 15 m, Köder,
  Biss-Zeitfenster; Jagd: registriertes Server-Tier, tot, mit dem Jagdgewehr erlegt, Messer, Platz). Keine neuen Lücken.
- Wochenpreise erst ab `competition.minParticipants` Teilnehmern je Kategorie; ein Charakter kann je Kategorie nur
  einen Platz belegen (Wertung je Charakter).

### Wertung
- Zeitraum: Woche Mo 00:00 – So 24:00 (Serverzeit), Schlüssel = Datum des Montags. Testserver-Schnellmodus
  (`islandv_quicktest`): 10-Minuten-Takte.
- Kategorien: **Größter Fisch** (schwerster Einzelfang), **Meiste Fische** (Anzahl), **Beste Jagd** (Summe der
  Jagdpunkte). Gleichstand: wer zuerst (früherer erster Eintrag im Zeitraum) gewertet wurde.
- Ranglisten: Woche, Saison (laufende Saison aus dem Kalender, nur lesend über `currentSeason`, wird in `main.ts` an
  `registerCompetitions` übergeben), aller Zeiten, laufendes Turnier. Anzeige-Zwischenspeicher
  `competition.cacheSeconds` (nie für Auszahlungen).

### Wochenpreise (automatisch)
- Prüfung im 15-s-Takt, DB-Abfrage nur nach einem Zeitraumwechsel; Abrechnung 2 min nach Wochenende (ein gerade noch
  gespeicherter Fang zählt mit). Nach einem Neustart werden offene Wochen nachgeholt (höchstens 5 je Takt).
- Auszahlung **wie Staatslotterie** (`economy/lottery.ts runDueDraw`): in EINER Transaktion Abrechnungsvermerk
  (`competition_settlements`, Primärschlüssel → keine Doppelauszahlung), `UPDATE characters SET moneyBank = moneyBank + ?`
  (auch offline), Preiszeile. Nach dem Commit: online → `bankTransaction` auf das geladene Konto (das Speichern schreibt
  absolut, sonst ginge der Preis verloren), sonst `logMoney` mit neuem DB-Kontostand. Wechselt der Gewinner genau
  während der Abrechnung den Online-Status → Warnung im Log (gleiche Grenze wie Lotterie).
- Benachrichtigung: online sofort (Meldung + Handy-Nachricht), offline beim nächsten Einloggen
  (`competition_prizes.notified`).
- Ankündigung an alle mit den Siegern je Kategorie (Name, Wert).
- Gelöschter Charakter: kein Preis (Platz entfällt, Warnung im Log).

### Turnier
- Team mit Recht `wettbewerbe.tournament` startet per Befehl ein Turnier in einer Kategorie mit Dauer (Minuten).
  Höchstens eins gleichzeitig (Sperre vor dem ersten await + DB-Prüfung). Fänge passender Art in der Laufzeit bekommen
  `tournament_id` und zählen zusätzlich (Wochenwertung bleibt).
- Ende im Takt (oder vorzeitig `/turnier ende`): Wertung, Preise (`competition.tournamentPrize1–3`) wie oben, Status
  `finished`, Ankündigung des Siegers. `/turnier abbrechen`: Status `cancelled`, keine Preise.
- Neustart: laufendes Turnier wird geladen, ein überfälliges im ersten Takt gewertet.
- Alle Team-Aktionen im Admin-Log (`logAdmin`, Typ „Turnier“). Preise kommen nur aus den Einstellungen – das Team kann
  keine beliebigen Beträge vergeben.

## Daten (V073, rein additiv)
- `competition_catches` (id, character_id, kind fish/hunt, species, item_id, measure [g bzw. Punkte], period_key,
  tournament_id, caught_at) – Indizes (period_key, kind, character_id), (tournament_id, kind, character_id),
  (kind, caught_at), (character_id, kind).
- `competition_tournaments` (id, title, category, starts_at, ends_at, status, created_by, ended_by, created_at).
- `competition_settlements` (period_key PK: Woche bzw. `t:<id>`, label, settled_at).
- `competition_prizes` (id, period_key, category, place, character_id, amount, measure, notified) – UNIQUE
  (period_key, category, place).

## Events
- Client → Server: `competition_request` (keine Argumente, nur mit Handy ohne Flugmodus, Ratenlimit-Gewicht 2).
- Server → Client: `smartphone_setCompetitionData` (JSON) → App `competitions.setData`.

## Befehle
- `/wettbewerb` – Wochenstand (Führende je Kategorie, eigener Platz), ohne Handy.
- `/turnier` – Stand des laufenden Turniers.
- Team: `/turnier start <fisch|anzahl|jagd> <Minuten> [Titel]`, `/turnier ende`, `/turnier abbrechen`.

## Einstellungen (Kategorie „Wettbewerbe“)
| Schlüssel | Standard | Bedeutung |
|---|---|---|
| competition.enabled | an | Fänge werten |
| competition.weeklyPrize1/2/3 | 5.000 / 2.500 / 1.000 $ | Wochenpreis je Platz und Kategorie (0 = aus) |
| competition.tournamentPrize1/2/3 | 3.000 / 1.500 / 750 $ | Turnierpreis je Platz (0 = aus) |
| competition.minParticipants | 2 | Preise erst ab so vielen Teilnehmern je Kategorie |
| competition.topCount | 10 | Plätze je Rangliste in der App |
| competition.tournamentMinMinutes / MaxMinutes | 10 / 240 | Turnierdauer |
| competition.announce / announceSeconds | an / 20 s | Ankündigungen |
| competition.catchNotice | an | Messwert nach dem Fang melden |
| competition.cacheSeconds | 30 | Ranglisten-Zwischenspeicher |

## Rechte
- `wettbewerbe.tournament` – Turnier starten/werten/abbrechen; Standard ab Rang 6, Rolle Eventverwaltung.

## Offene Fragen / Festlegungen zur Bestätigung
- Gewichtsspannen je Fischart und Jagdpunkte je Tierart (plausibel gewählt).
- „Größter Fisch“ wertet absolut in kg – Boot-Fänge in der „illegalen“ Zone (Hai, Thunfisch, Delfin) dominieren.
  Alternative wäre eine relative Größe je Art.
- „Beste Jagd“ = Summe der Jagdpunkte der Woche (nicht bestes Einzeltier).
- Preishöhen (Standard klein, ca. 25.500 $ je Woche bei vollen Plätzen).
- Keine automatische Turnier-Verknüpfung mit Kalenderterminen (der Kalender bleibt unverändert); das Team kann einen
  Termin der Kategorie „Wettbewerb“ anlegen und zur Zeit das Turnier per Befehl starten.
