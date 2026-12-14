# CRIMEX – Untergrund-Erfolge, Wertsachen als Einbruchsbeute, Hehler „für alle“

Stand 13.12.2026 · Betreiberwunsch („alles umsetzen, nicht Hardcore“) · Migration **V080** · Kürzel CRIMEX

Status: Code implementiert, Syntax geprüft (tsc), Vitest erfolgreich. **Ingame nicht getestet.**

## 1. Erfolge (character/achievements.ts, Kategorie „Untergrund“)

Reine Langzeitmotivation wie alle Erfolge – **keine Belohnung**. Damit wird die Festlegung aus
`ACH-erfolge-erweiterung.md` („bewusst keine Erfolge für Einbruch, Schmuggel, Geldwäsche“) auf Betreiberwunsch aufgehoben.

| ID | Titel | Zähler | Ziel |
|---|---|---|---|
| burglary_1 / _10 / _50 | Langfinger / Fassadenkünstler / Meisterdieb | `burglaries` | 1 / 10 / 50 |
| smuggle_1 / _10 / _50 | Ware ist angekommen / Schmugglerin, Schmuggler / König der Schmugglerrouten | `smuggleDeliveries` | 1 / 10 / 50 |
| launder_10k / _100k / _1m | Saubere Sache / Waschsalon / Weiße Weste | `launderedAmount` ($) | 10.000 / 100.000 / 1.000.000 |

Zählstellen (nur bei Erfolg, keine Doppelzählung):
- **Einbruch** (crime/burglary.ts `startBurglary`): nach erfolgreichem Aufbrechen **und** Betreten des Hauses, genau einmal
  je Einbruch. Fehlschlag, „Tür klemmt“, Durchsuchungen zählen nicht.
- **Schmuggel** (economy/smuggling.ts `deliver`): nur Ergebnis `delivered`. `invalid` (unplausible Bewegung), `lost`,
  `timeout`, `dead`, `left`, `cancelled`, `foreign` enden über `endSmuggle` und zählen nicht.
- **Geldwäsche** (economy/laundering.ts): der Schwarzgeld-Betrag (`dirty_amount`) erst nach erfolgreicher Buchung:
  Firmenwäsche bei erfolgreicher Gutschrift aufs Firmenkonto (`trackAchievementById`, Empfänger darf offline sein),
  NPC-Wäsche bei der Abholung (`/waschen abholen`, Summe aller abgeholten Aufträge). Anlegen des Auftrags zählt nicht;
  Firma aufgelöst → Auftrag wird abholbereit und zählt erst bei der Abholung. Anzeige mit Einheit „$“.

## 2. Wertsachen (Items 720–723, V080)

| ID | Name | Gewicht | Bild | Hehler „für alle“ | Gang-Hehler (Dealer 7) |
|---|---|---|---|---|---|
| 720 | Halskette | 0,05 | valuables/necklace.svg | 800 $ | 900–1.300 $ |
| 721 | Ring | 0,02 | valuables/ring.svg | 550 $ | 600–900 $ |
| 722 | Armbanduhr | 0,10 | valuables/watch.svg | 650 $ | 700–1.000 $ |
| 723 | Luxusuhr | 0,15 | valuables/luxurywatch.svg | 2.500 $ | 2.800–3.800 $ |
| 71 | Goldbarren (Bestand) | – | – | 6.000 $ | Dealer 7: 6.500–9.500 $ |
| 72 | Wertpapiere (Bestand) | – | – | 6.800 $ | Dealer 8: 7.900–10.400 $ |

- ID-Spanne 720+ (wie CRIME2 710+); geprüft gegen Dump (`item_list` bis 321), V032 (322–376), V052 (377–383), V071 (710/711).
- Typ 0, nicht benutzbar, Preis 0, stapelbar wie alle Items (nur Gewicht begrenzt).
- Gang-Hehler „Goldhandel“ (Dealer 7) kauft Schmuck/Uhren zusätzlich (dealer_items, `function` leer → `dealer_sell_item`
  mit Serverpreis, Gang-Zugang wie bisher). Preise der Gangs liegen im Mittel über dem Hehler „für alle“.
- Beute (crime/burglary.ts `rollLoot`): Reihenfolge der Würfe unverändert (nichts → Schwarzgeld → Goldbarren/Wertpapiere);
  nur wenn keine Goldbarren/Wertpapiere gewürfelt wurden, folgt der Schmuck-Wurf (`burglary.valuablesPercent`, 15 %),
  danach gewichtete Auswahl (Halskette 30, Ring 35 (1–2 Stück), Armbanduhr 30, Luxusuhr 5). Gewichtung 0 nimmt ein Item heraus.

## 3. Hehler „für alle“ (crime/fence.ts)

- Zugang: Zivilisten (Fraktion 0) und alle Bad-Fraktionen (≥ 11). Übrige Fraktionen (Staat, SAMD, DMV …) **nie im Dienst**;
  außer Dienst nur mit Einstellung `fence.allowServiceOffDuty` (Standard **aus**, wie beim Einbruch).
- Ablauf (Muster Gang-Hehler): E am NPC (2 m, Dimension 0) → NativeUI-Menü mit Serverpreisen, Bestand und Rest-Tageslimit →
  Auswahl `fence_sell_<itemId>` → Fortschrittsbalken (`fence.sellTime` je Stück, E bricht ab) → Abschluss.
- Abschluss: Zugang, Standort, Besitz, Preis und Tageslimit werden **erneut** geprüft; Items nach dem letzten await synchron
  entnommen (Tasche, dann Rucksack), Buchung in `fence_sale`; scheitert die Buchung, kommen die Items zurück und es gibt kein
  Geld. Auszahlung über `payDirtyExact` (volle 100-$-Bündel Schwarzgeld, Rest bar); Aufteilung wird nachgetragen.
- Tageslimit je Charakter (`fence.dailyLimit`, Auszahlung in $, Kalendertag Serverzeit, Summe aus `fence_sale`): es werden nur so
  viele Stück angekauft, wie ins Limit passen; der Rest bleibt beim Spieler.
- Schutz: Sperre je Charakter vor dem ersten await (Doppelklick), `c.itemUse`, Ratenlimit über `onClient` (cost 3),
  Events nicht seriell (lange Dauer, wie Gang-Hehler).
- Standorte: `/hehleradmin punkt add <Name> | punkt remove <ID> | punkt list` (Recht `fence.manage`, Rang 6, wie /waschadmin),
  gespeichert in `fence_point` + Ped-Zeile in `ped` (Modell g_m_m_armlieut_01). Kein Kartenblip (Geheimtipp), zuschaltbar
  über `fence.showBlip` (wirkt sofort).

## 4. Einstellungen

| Schlüssel | Standard | Bedeutung |
|---|---|---|
| burglary.valuablesPercent | 15 | Chance Schmuck/Uhr je Durchsuchung (%) |
| burglary.lootWeightNecklace / Ring / Watch / LuxuryWatch | 30 / 35 / 30 / 5 | Gewichtung |
| fence.priceNecklace / Ring / Watch / LuxuryWatch / Gold / Papers | 800 / 550 / 650 / 2.500 / 6.000 / 6.800 | $ je Stück, 0 = kauft nicht |
| fence.dailyLimit | 25.000 | Tageslimit je Charakter ($), 0 = kein Ankauf |
| fence.allowServiceOffDuty | aus | Staats-/Dienstfraktionen außer Dienst zulassen |
| fence.showBlip | aus | Kartenblip |
| fence.sellTime | 2 s (Schnellmodus 0,5 s) | Verkaufsdauer je Stück |

## 5. Daten (V080, additiv, idempotent)

- `item_list` 720–723 (INSERT IGNORE), `dealer_items` (7, 720–723) (INSERT IGNORE über Schlüssel dealerID/itemID).
- `fence_point` (id, name, x, y, z, heading, ped_id, active, created_by, created_at).
- `fence_sale` (id, character_id, point_id, item_id, amount, payout, dirty, cash, created_at; Index character_id+created_at).

## 6. Events, Befehle, Rechte

- Client → Server: `fence_sell_720`, `fence_sell_721`, `fence_sell_722`, `fence_sell_723`, `fence_sell_71`, `fence_sell_72`
  (ohne Argumente; über den vorhandenen NativeUI-Weg `nativeUI_command`).
- Befehl `/hehleradmin` (Recht `fence.manage`, Kategorie „Hehler“, Rang 6).

## 7. Offene Punkte

- `loadFencePoints(db)` muss nach den Migrationen geladen werden (main.ts, neben `loadLaunderingPoints`) – vom Koordinator einzutragen.
- Icons sind SVG (keine Bildbearbeitung verfügbar); `ui/public/icons/**` ist gitignored → Ausnahmen nötig.
- Preise/Chancen sind Festlegungen zur Bestätigung durch den Betreiber.
