# CAL – Saison- und Event-Kalender

Stand 13.12.2026 (Betreiberwunsch, Migration V069). Code: `src/server/events/calendar.ts` (Ablauf, DB, Events),
`calendar-core.ts` (reine Logik), `calendar-effects.ts` (aktive Faktoren für Payday/Jobs), `calendar-modes.ts`
(Event-Modi). UI: `ui/src/components/window/smartphoneApps/calendar.vue`. Tests: `tests/calendar.test.ts`, ein Fall in
`tests/payday.test.ts`.

Status: Code implementiert, Syntax geprüft, Tests erfolgreich. **Ingame nicht getestet.**

## 1. Ziel
Team kündigt Events planbar an; Spieler sehen in der Handy-App, was diese Woche los ist, und lassen sich erinnern.
Einfache, sichere Effekte (Doppel-Payday, Bonus Jobs, Event-Modus) laufen automatisch zur Event-Zeit und werden
sicher zurückgesetzt. Keine frei eingebbaren Befehle oder Skripte.

## 2. Vorhandene Mechanik, auf der aufgebaut wird
| Vorhanden | Nutzung im Kalender |
|---|---|
| `world.eventName` / `/event start|stop halloween` (events/halloween.ts) | Effekt „Event-Modus“ startet/stoppt das Halloween-Event über `startHalloween`/`stopHalloween` |
| Payday (economy/payday.ts), persönlicher Doppel-Payday-Gutschein (Item 376) | Faktor-Hook: `mult = max(Gutschein ? 2 : 1, calendarPaydayFactor())` |
| Nebenjob-Lohn `workedMoney` (economy/jobs.ts, economy/route-jobs.ts) | Faktor „Bonus Jobs“ beim Gutschreiben des Lohns |
| Feiertage (events/holidays.ts, events/seasonal.ts) | Ostereiersuche, Adventskalender, Weihnachten, Halloween-Wetter erscheinen automatisch in der Wochenansicht |
| Staatslotterie (economy/lottery.ts) | Ziehungen der Woche erscheinen automatisch in der Wochenansicht |
| `announceAll` (wie /announce) | Ankündigung an alle beim Beginn (und Ende bei Terminen mit Effekt) |
| Blips (core/world-entities.ts) | Blip am Eventort während der Laufzeit |
| Handy-App-Muster (Lotto, Weazel News) | App „Kalender“ inkl. Team-Verwaltung |
| Rechte-Register, Einstellungen, Admin-Log | siehe §6, §7 |

Paintball, Weazel News und Lifeinvader bleiben unverändert (eigene Systeme; Werbung für Events weiter dort möglich).

## 3. Daten (Migration V069)
- `calendar_entries`: Titel (64), Beschreibung (500), Art (`event`, `race`, `party`, `contest`, `market`, `info`), Beginn/Ende
  (DATETIME, Serverzeit), Wiederholung `once`/`weekly` (wöchentlich = Wochentag und Uhrzeit des ersten Termins,
  Dauer = Ende − Beginn), `repeat_until` (DATE, optional), Ort (Text 64), Koordinaten (optional), Effekt
  (`none`, `double_payday`, `event_mode`, `job_bonus`), Faktor DECIMAL(4,2), Event-Name, created/updated/deleted
  (_by = Charakter-ID). Soft Delete über `deleted_at`.
- `calendar_seasons`: Name (48), erster/letzter Tag (DATE), Soft Delete.
- `character_calendar_settings`: Erinnerung je Charakter (an/aus, Minuten vorher).

## 4. Regeln
- Termine: Ende > Beginn; Dauer ≤ `calendar.maxDurationHours`; wöchentlich < 7 Tage; Beginn höchstens
  `calendar.maxAheadDays` im Voraus; der (letzte) Termin darf nicht vollständig vergangen sein; höchstens
  `calendar.maxEntries` laufende/kommende Einträge. Texte werden bereinigt (Steuerzeichen, Leerraum), Ausgabe nur als Text.
- Wöchentliche Wiederholung über Kalendertage: Uhrzeit bleibt über die Zeitumstellung gleich.
- Takt alle 15 s (kein Tick pro Frame): Beginn → Ankündigung (abschaltbar), Blip (falls Koordinaten), Effekte;
  Ende → Blip weg, Effekte zurück, bei Terminen mit Effekt „… ist beendet.“
- Serverneustart: Laden aus der DB, der erste Takt stellt laufende Termine (Blips, Effekte, Event-Modus) **ohne**
  erneute Ankündigung wieder her.
- Bearbeiten/Löschen wirkt sofort (Takt direkt nach dem Speichern).
- Beendete Einträge werden nach einem Tag aus dem Speicher genommen (bleiben in der DB).

## 5. Effekte (feste Liste)
1. **Doppel-Payday** (Faktor > 1, ≤ `calendar.maxPaydayFactor`, Standard 2): wirkt nur im Payday auf dieselben Posten wie
   der persönliche Gutschein (Zuschüsse, Nebenjob-Lohn, Dienstlohn, Nachtzuschlag, Gehalt). Gutschein und Kalender
   werden nicht multipliziert – der größere Faktor gilt.
2. **Bonus Jobs** (Faktor > 1, ≤ `calendar.maxJobFactor`, Standard 2): auf den Nebenjob-Lohn beim Gutschreiben
   (Gärtner/Müllmann usw. in jobs.ts, Trucker/Lieferfahrer/Busfahrer in route-jobs.ts). Ausgezahlt wird wie bisher zum
   Payday. Maßgeblich ist der Zeitpunkt der Arbeit, nicht der Auszahlung. Kaufmännisch gerundet.
3. **Event-Modus**: nur vorhandene Event-Skripte (`calendar-modes.ts`), derzeit `halloween`. Ein bloßes Setzen von
   `world.eventName` wäre unsicher (Fahrzeuge, Handy-Netz und Tod verhalten sich wie im Halloween-Event ohne dessen
   Ablauf). Der Kalender ruft deshalb `startHalloween()` (inkl. Durchsagen-Vorlauf) und am Ende `stopHalloween()`.
   - Läuft das Event bereits (Admin per `/event`), übernimmt der Kalender es nicht und stoppt es am Ende nicht.
   - Stoppt ein Admin ein vom Kalender gestartetes Event, startet der Kalender es für denselben Termin nicht neu.
   - Nach einem Neustart startet der Kalender das Event erneut (mit Vorlauf); Zombie-Zustände des alten Laufs gehen –
     wie bei jedem Neustart – verloren.
- Überlappung: je Effektart gilt der größte Faktor aller laufenden Termine (kein Aufaddieren). Ein nachträglich
  gesenkter Höchstwert begrenzt auch bereits angelegte Termine.

## 6. Rechte (Rechte-Register, Kategorie „Events“)
- `events.calendar` – Termine und Saisons anlegen/bearbeiten/löschen (Standard Rang 6, Rolle `eventver`; wie `/event`).
- `events.calendarEffects` – Effekte setzen/ändern und Termine mit Effekt löschen (Standard Rang 7, Rolle `eventver`;
  wie Geldpreise bei `/ev reward`). Ohne dieses Recht darf ein vorhandener Effekt beim Bearbeiten nur unverändert bleiben.
Alle Änderungen gehen mit Vorher/Nachher ins Admin-Log (Typ „Kalender“).

## 7. Einstellungen (/settings, Kategorie „Events“)
`calendar.maxPaydayFactor` (2), `calendar.maxJobFactor` (2), `calendar.maxDurationHours` (72), `calendar.maxAheadDays`
(180), `calendar.maxEntries` (100), `calendar.previewDays` (7), `calendar.reminderDefault` (15),
`calendar.reminderMax` (120), `calendar.announce` (an), `calendar.announceSeconds` (20), `calendar.blipSprite` (304),
`calendar.blipColor` (5), `calendar.showLottery` (an), `calendar.showHolidays` (an).
Schnellmodus: nicht nötig – alle Zeiten sind feste Uhrzeiten, die das Team selbst wählt.

## 8. Events (Client → Server, alle mit Argumentprüfung, Ratenlimit, Handy nötig)
`calendar_request`, `calendar_setReminder(bool, int)`, `calendar_locate(id)`, `calendar_requestManage`,
`calendar_saveEntry(id, json≤8000)`, `calendar_deleteEntry(id)`, `calendar_saveSeason(id, name, start, end)`,
`calendar_deleteSeason(id)`. Server → Client: `smartphone_setCalendarData`, `smartphone_setCalendarManage`,
`smartphone_calendarDone`, vorhandenes `smartphone_locate` (Route).

## 9. Befehle
- `/kalender` – alle: laufende Saison und die nächsten 5 Termine (ohne Handy); Team sieht die IDs.
- `/kalender löschen <ID>` – Team (Notfall-Stopp eines Termins, z. B. eines Effekts).

## 10. Spieler-App „Kalender“
Saison-Karte (Name, Zeitraum, Resttage), Termine der nächsten `previewDays` Tage (laufende oben, Art, Effekt, Ort,
Beschreibung aufklappbar, „Route setzen“ bei Koordinaten), Erinnerung (an/aus, Minuten vorher). Die Erinnerung kommt
als Handy-Benachrichtigung (nur mit Handy, ohne Flugmodus), einmal je Termin. Team: „Verwalten“ (Termine, Saisons).

## 11. Schnittstelle für andere Systeme
`currentSeason(at?) → { id, name, start, end, daysLeft } | null` (events/calendar.ts) – für Errungenschaften (später).

## 12. Offene Fragen an den Betreiber
1. Event-Modus „Halloween“ ist das volle Halloween-Event (EMP, keine Fahrzeuge, Zombies). Gewünscht als Kalender-Effekt
   oder lieber nur per Admin? Weitere Modi (z. B. Weihnachten) gibt es erst mit einem eigenen Event-Skript.
2. Standard-Höchstfaktoren 2 (Payday, Jobs) und Rang 7 für Effekte – passend?
3. Erinnerung nur mit Handy (aktuell) oder auch ohne?
4. Blip-Symbol 304 / Farbe 5 – nach Sichtprüfung ingame ggf. in /settings anpassen.
