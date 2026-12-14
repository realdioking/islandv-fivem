# HEAT2 – Alle illegalen Aktivitäten im Heat-System

Stand: 14.12.2026 · Betreiberauftrag (bestätigt) · Migration V092 · Basis: ADR-026, `src/server/fraction/heat.ts`

Status: Code implementiert, Syntax geprüft (tsc), Vitest erfolgreich. **Nicht ingame getestet.**

## 1. Ziel

Schnelles illegales Geld soll Risiko haben, und der Staat soll Spuren bekommen. Jede illegale Aktivität erzeugt
deshalb Heat – **zusätzlich** zu ihrem bisherigen eigenen Risiko (stiller Alarm, LSPD-Notruf, Army-Radar,
FIB-Verdachtsmeldung, Förster-Meldung). Nichts Bestehendes wurde entfernt.

Bewusst ausgenommen: das Auftragsbrett (`crime/contracts*`), weil es auch legale Aufträge enthält.

## 2. Heat-Quellen und Standardwerte

Alle Werte sind Einstellungen (`/settings`, Kategorie „Heat“) und live änderbar.

| Quelle | Datei | Ereignis | Einstellung | Standard |
|---|---|---|---|---|
| Hauseinbruch | crime/burglary.ts | erfolgreich aufgebrochen + betreten | `heat.burglaryBreakIn` | 12 |
| | | je 1.000 $ Beute (Bargeld/Schwarzgeld + Hehlerpreis der Items, Rohstoffe 0), anteilig | `heat.burglaryLootPer1000` | 6 |
| Ladenraub | economy/shoprob.ts | je Raubstart (nicht FIB-Übung, nicht abgelehnt) | `heat.shopRob` | 20 |
| Schmuggel | economy/smuggling.ts | je erfolgreicher Ablieferung, Ort = Abgabepunkt | `heat.smugglingDelivery` | 30 |
| Geldwäsche | economy/laundering.ts | je 10.000 $ gewaschen (anteilig), Ort = Wäscher bzw. Businesskonto | `heat.launderingPer10k` | 8 |
| Wilderei | economy/hunting.ts | je ausgenommenem Tier ohne Jagdschein, Ort = Kadaver | `heat.poaching` | 2 |
| Hehler „für alle“ | crime/fence-heat.ts | je 1.000 $ Verkauf, Verkäufer (anteilig) | `heat.fenceSalePer1000` | 2 |
| | | je 1.000 $ Ankauf, Standort `h:<ID>` (alle Verkäufer) | `heat.fencePointPer1000` | 2 |

Herleitung (Maßstab BALANCING.md V7: Camper ≈ 39 Heat/h bei Abbau 18/h → Tipp nach ≈ 2 h):

- Einbruch: Spieler-Sperre 30 min → 2 Einbrüche/h; Erwartungswert Beute ≈ 1.200 $ je Einbruch (4 Durchsuchungen,
  ≈ 300 $ je Durchsuchung aus den Einbruch-Einstellungen) → ≈ 12 + 7 = 19 je Einbruch, mit Hehler-Verkauf ≈ 21 →
  ≈ 40–46 Heat/h → Tipp nach ≈ 1,5 h.
- Ladenraub: ≈ 12.000 $/h bei ≈ 2 Versuchen/h → 40 Heat/h → Tipp nach ≈ 1–1,5 h (dritter Raub).
- Schmuggel: Spieler-Abklingzeit 60 min → 1 Lieferung/h, 10–15.000 $ → 30 + 30 − 18 = 42 → Tipp mit der 2. Lieferung.
- Geldwäsche: Tageslimit 50.000 $ = 40 Heat = genau die Tipp-Schwelle, wenn alles auf einmal gewaschen wird.
- Wilderei: ≈ 20 Tiere/h (≈ 7.200 $/h laut hunting.ts) → 40 Heat/h → Tipp nach ≈ 1,8 h.
- Hehler: Tageslimit 25.000 $ = 50 Heat → wer das Limit auf einmal ausschöpft, löst einen Tipp aus.
- Ketten addieren sich bewusst (Einbruch → Hehler, Schmuggel → Geldwäsche): jede Stufe legt eine eigene Spur.
- Gangs teilen sich eine Heat (Subjekt `f:<ID>`) – mehrere Mitglieder erreichen die Schwelle entsprechend schneller
  (wie im Bestand).

## 3. Tipp-Texte nach Aktivitätsart

`addHeat`/`addHeatFor` nehmen eine Aktivitätsart (`HeatActivity`) an; gespeichert wird die letzte je Subjekt
(`crime_heat.activity`, V092). Der Tipp/Razzia-Hinweis an SAPD/FIB im Dienst nennt sie, nie den Spieler:

- Tipp: „Anonymer Tipp: Hinweis auf {Art} im markierten Gebiet.“
- Razzia: „Razzia-Hinweis: Mehrere Quellen bestätigen {Art} im markierten Gebiet!“

Arten: Drogenproduktion bzw. Drogenhandel (Labor, Camper, Weed, Dealer), illegale Waffenherstellung,
Schutzgelderpressung, eine Einbruchsserie, eine Serie von Ladenüberfällen, Schmuggel, Geldwäsche, Wilderei, Hehlerei.
Ohne Art (Altbestand vor V092) bleibt der bisherige allgemeine Text. Die Bestandsquellen (camper, drug-dealer,
laboratory, territories, weapon-crafting, weed) übergeben ihre Art jetzt ebenfalls (je eine Zeile).

## 4. Hehler: Heat, Razzia, Umzug (`crime/fence-heat.ts`)

- (a) `onFenceSale(c, payout, point)` nach gebuchtem Verkauf: Heat für den Verkäufer und für den Standort
  (`h:<ID>`). Beide Hinweise zeigen den Hehler-Ort als Gebiet.
- (b) „Hehler hochnehmen“ (F10 am Hehler, 2 m, Dimension 0): nur SAPD/FIB im Dienst (nicht im Admindienst),
  Rang ≥ `RAID_MIN_RANK` (5) und mindestens `gangwar.raidMinOfficers` Beamte im Dienst – dieselben exportierten
  Funktionen wie die Dealer-Razzia (`fraction/gangwar.ts`), keine zweite Regel. Zusätzlich muss für **diesen
  Standort** ein Tipp aktiv sein (Heat-Stufe ≥ 1). Alle anderen bekommen auf F10 keine Reaktion (nächster Handler).
- Folge: Standort geschlossen für `fence.bustClosed` Stunden (Standard 6), Ped ausgeblendet, Standort-Heat 0.
  Die Heat der Verkäufer sinkt nicht.
- Umzug: Der Standort gilt als „verbrannt“. Nach der Schließzeit öffnet er nur wieder, wenn kein anderer Standort
  offen ist. Wird ein anderer Standort hochgenommen, zieht der Hehler an den am längsten verbrannten, nicht mehr
  gesperrten Standort um (der öffnet wieder). Mit nur einem Standort: nach der Schließzeit wieder offen.
- Persistenz: `fence_closure` (V092), Ped-Sichtbarkeit wird jede Minute abgeglichen (nur bei Änderung in `ped`).

## 5. Einbindung in fence.ts (vom Koordinator einzufügen)

1. Import: `import { fenceClosedText, fencePoliceHint, onFenceSale } from './fence-heat';`
2. `checkSale`: nach `if (!point) return …` → `const closed = fenceClosedText(point.id, now); if (closed) return closed;`
3. `settleFenceSaleNow`: vor `if (!stillActive(c)) return creditUnloaded(…)` → `onFenceSale(c, payout, check.point, now);`
4. `pressEFence`: Standort ermitteln, geschlossen → Meldung, Beamte im Dienst → Hinweis „F10“.

Modul-Registrierung: `loadFenceClosures(db)` als Ladeschritt nach den Migrationen, `registerFenceHeat()` als
Registrierung (modules.ts). Migration `HEAT2_MIGRATIONS` in migrations/index.ts.

## 6. Datenbank (V092, rein additiv, wiederholbar)

- `crime_heat.activity VARCHAR(16) NULL` (nur wenn fehlend).
- `fence_closure` (point_id PK, closed_until, burned, busted_at, busted_by, updated_at).

## 7. Tests

`tests/heat2.test.ts` (Tipp-Texte, Einstellungen live, heatPer, Speichern/Laden, Hehler-Heat, Rechteprüfung,
Schließen, Umzug, Neustart, Migration) sowie je ein HEAT2-Test in shoprob, hunting, crime-burglary,
crime2-smuggling, crime2-laundering.

## 8. Offen / Betreiberentscheidungen

- Umzugsmodell (verbrannte Standorte bleiben zu, solange ein anderer offen ist) bestätigen.
- Kartenblip (`fence.showBlip`, Standard aus) bleibt bei geschlossenem Standort sichtbar, falls eingeschaltet.
- Ingame zu prüfen: Ped verschwindet/erscheint, F10 am Hehler, Tipp-Gebiet auf der Karte.
