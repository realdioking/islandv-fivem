# LAPSTAFF – Dienstzeiten und Dienstprotokoll in der Fraktionsverwaltung, Kachel „Army-Streifendienst“

Stand: 14.12.2026 · Migration V094 · Status: Code implementiert, Syntax/Typen geprüft, Vitest grün – **nicht ingame
getestet**, UI-Build (`npm --prefix ui run build`) wegen paralleler Arbeit nicht ausgeführt (Vue-Vorlagen mit dem
Vue-2.7-Compiler geprüft).

## Betreiberwünsche (zusammengefasst)

1. „fix mal army streifendienst fenster“: Die Kachel „ARMY-STREIFENDIENST“ in der Übersicht von FIB (und gleich in LSPD
   und ARMY) läuft oben/unten aus der Kachel. Sie soll wie LEITSTELLE/DEFCON aussehen: gleiche Höhe, Titel und Wert
   innerhalb, Zusatzinfo kurz und klein (Rest im Tooltip), klarer Status grün „Freigegeben“ / rot „Nicht freigegeben“.
   Beide Designs (Alt/Neu).
2. Reiter „Dienstzeiten“ aus der Navigationsleiste aller Fraktions-Laptops entfernen; stattdessen Knopf „Dienstzeiten“
   je Mitglied im Reiter „Verwaltung“: eigene Zeiten immer, alle Mitglieder ab Rang 10 (Einstellung). Funktionsumfang
   erhalten, serverseitig geprüft.
3. Knopf „Protokoll“ je Mitglied in der Verwaltung, nur ab Rang 10 (Einstellung): alle dienstbezogenen Aktionen der
   letzten 30 Tage, gefiltert nach Art, seitenweise geladen.

## 1 Kachel „Army-Streifendienst“

- Vorher: `*_comp_db_tile` (feste Höhe 6vh) mit Titel, farbigem Wert (Inline-Farbe), Zeile „durch … seit …“ und großen
  Knöpfen (`lspd_emergency_btn_*`) → Inhalt höher als die Kachel.
- Jetzt (LSPD.vue, FIB.vue, ARMY.vue): Klasse `lspd_patrol_tile` zusätzlich zur Kachelklasse (Flex-Spalte,
  `overflow: hidden`), drei Zeilen:
  1. Titel (`*_comp_db_info`),
  2. Status fett „Freigegeben“ (`lspd_patrol_on`, #71bd7a) / „Nicht freigegeben“ (`lspd_patrol_off`,
     rgb(189,89,89)), daneben (nur LSPD/FIB, `canManage`) kleiner Knopf „Erteilen“/„Entziehen“ bzw. Schloss-Symbol
     („Entzug erst ab DEFCON 4“),
  3. Kurzzeile `patrolShort`: „DEFCON 3 · 14.12. 18:12“ bzw. „Max Muster · 14.12. 19:00“ (Ellipsis).
- Voller Text als Tooltip der Kachel (`patrolTitle`): „Freigegeben durch DEFCON 3 seit 14.12.2026 18:12 – Entzug erst ab
  DEFCON 4“ bzw. „Entzogen durch Max Muster (SAPD, Rang 9 Captain) seit …“.
- Gemeinsame Texte: `ui/src/components/window/laptopApps/patrol-clearance-format.js` (keine Duplikate in drei Apps).
  **Entfernt mit STREIFENDEFCON 16.12.2026** – die Kachel steht jetzt in der Streifen-App (Übersicht).
- CSS: `ui/src/style/laptop_lspd.css` (von allen drei Apps eingebunden). Design „Neu“: `node scripts/gen-ui-theme.mjs`
  erzeugt `theme/gen/laptop_lspd.css` (success/danger aus der Palette). `--check` meldet „Theme aktuell“.
- Server unverändert (PatrolClearanceView aus `fraction/army-patrol.ts`).

## 2 Dienstzeiten aus der Verwaltung

### Bisherige Rechte (vor LAPSTAFF, `server/laptop/duty-time.ts`)

- Eigene Dienstzeiten: jedes Mitglied einer Fraktion mit Dienstzeiterfassung, ohne Dienstpflicht.
- Andere Mitglieder (Übersicht aller + Detail): nur ab `LEAD_RANK` = 10 (fest im Code) und nur gleiche Fraktion.
- Nur lesen.

### Jetzt

- Gleiche Regeln; die Grenze ist die Einstellung **`dutyTime.viewOthersMinRank`** (Standard 10, 0–12, Kategorie
  „Dienstzeiten“). Fehlermeldung nennt den aktuellen Rang.
- Detail liefert zusätzlich die Summen (`totals`: Woche, letzte Woche, Monat) und `minHours` – das Detail eines anderen
  Mitglieds zeigt damit dieselben Kennzahlen wie die Übersicht.
- UI: Reiter „Dienstzeiten“ (Nav-Knopf + `<DUTYTIME>`-Block) in LSPD/FIB/ARMY/LSMC/GOVERMENT/DRIVING entfernt.
  In jeder Mitgliederzeile der Verwaltung `MemberStaffButtons.vue`:
  - „Dienstzeiten“ beim eigenen Namen immer, bei anderen ab `dutyTime.viewOthersMinRank`;
  - eigener Knopf öffnet die Übersicht (bei der Leitung weiterhin mit Mitgliederliste), anderer das Detail.
- Fenster `StaffRecords.vue` (Modal, `sr_modal_overlay`/`sr_modal_body` → Theme-Regeln für `_modal_*` greifen) bettet
  `DUTYTIME.vue` (ref `dutyTimeComponent`) und `SERVICELOG.vue` (ref `serviceLogComponent`) ein.
- Sichtbarkeit der Knöpfe aus `staffTools` der Verwaltungsdaten (`fraction/service-log.ts staffTools`): nur für die
  eigene Fraktion (FIB sieht zur Suspendierung fremde Listen – dort keine Knöpfe). Jede Abfrage prüft der Server erneut.
- Client-Routing (`src/client/modules/laptop.ts`): `laptop_dutytime_setData` → `['staffRecords','dutyTimeComponent']`.
  Die alten Weiterleitungen `laptop_<app>_dutyTimeActive` bleiben zur Kompatibilität.

## 3 Dienstprotokoll

### Daten (V094, `src/server/migrations/v094-service-log.ts`)

`faction_service_log` (additiv): `id` INT UNSIGNED AI, `faction_id`, `character_id`, `action` VARCHAR(32),
`detail` VARCHAR(255), `target` VARCHAR(128), `created_at` DATETIME. Indizes `(faction_id, character_id, created_at)` und
`(created_at)`.

### Schreiben (`src/server/fraction/service-log.ts`)

- `logService(actor, action, detail?, target?)`: fire-and-forget (Promise nicht abgewartet, Fehler nur geloggt), ohne
  Fraktion/Charakter nichts. Texte gekürzt, Steuerzeichen entfernt, parametrisiert.
- `faction_id` = Fraktion des Handelnden zum Zeitpunkt der Aktion.
- Aktionsschlüssel und Kategorien: `SERVICE_ACTIONS`/`SERVICE_CATEGORIES` (Akte, Strafen, Lizenzen, Notrufe,
  Rundmeldungen, Streifen, Einsätze, Fahndung, Haftbefehle/Durchsuchungsbeschlüsse, Beschlagnahmen, Kennzeichen,
  Häftlinge/Kaution, Suspendierung, Dienst, Leitstelle, Army-Streifendienst, Sperrzonen, Verwaltung, Medizin/Fahrschule).
- Nicht erfasst (Betreiberwunsch): Akte suchen/öffnen. Keine Notiztexte von Akten, kein Deckname im Zivildienst.

### Angeschlossene Stellen

| Bereich | Datei | Aktionen |
|---|---|---|
| Verwaltung | laptop/staff.ts, lspd.ts, state-app.ts, members.ts, service-number.ts, fib.ts | member_invite/kick/rank_up/rank_down/unit/right/service_number/civilduty |
| Notrufe | laptop/lspd.ts, staff.ts (SAMD/DMV markAccepted), state-app.ts, lsmc.ts, driving.ts | call_accept, call_close |
| Akte/Strafen/Lizenzen | laptop/akte.ts | akte_edit, akte_crime_add/remove, fine_issue, license_issue/remove/ban/extend/lift |
| Dienst | fraction/core.ts, fraction/civilduty.ts | duty_on/off (auch automatisch/per Befehl), special_on/off, civilduty_on/off |
| Army-Streifendienst | fraction/army-patrol.ts | army_patrol_grant/revoke (manuell) |
| Leitstelle | fraction/leitstelle.ts | dispatch_take/release |
| Fahndung | laptop/fib.ts | locate (nur bei Erfolg) |
| Suspendierung | laptop/fib.ts, fib-suspension.ts | suspend_set/lift |
| Streifen | laptop/streifen.ts | patrol_create/edit/delete/member_add/member_remove/status |
| Einsatz | laptop/einsatz.ts | mission_create/edit/delete/join/leave |
| Rundmeldungen/Zonen | laptop/rundmeldung.ts | broadcast_send, broadcast_scenario, zone_announce/cancel |
| Haftbefehle | laptop/warrants.ts | warrant_create/revoke/execute |
| Häftlinge/Kaution | fraction/prison.ts, justice/bail.ts | prison_jail, bail_set/cancel |
| Durchsuchungsbeschlüsse/Beschlagnahmen | justice/search-warrants.ts | search_warrant_request/decide, seize_item |
| Kennzeichen | vehicles/tuning.ts | plate_change, plate_remove |
| Medizin/Fahrschule | laptop/lsmc.ts, driving.ts | medic_ehk, driving_license |

### Anzeigen (`src/server/laptop/service-log.ts`)

- Event `laptop_servicelog_open(characterId, category = '', beforeId = 0)`, Kosten 2, Argumente validiert.
- Prüfung: Fraktion > 0, Rang ≥ **`serviceLog.minRank`** (Standard 10, 0–12), nicht suspendiert, Ziel aktuell in
  derselben Fraktion (online oder per DB). Nur Einträge der eigenen Fraktion und der letzten
  **`serviceLog.retentionDays`** (Standard 30, 7–365) Tage.
- Filter über Kategorie (`action IN (...)`), Schlüsselblättern über `id < beforeId`, 50 Einträge je Seite, `more`.
- Antwort `laptop_servicelog_setData('page'|'error', json)` → `['staffRecords','serviceLogComponent']`.

### Aufräumen

`registerServiceLog()`: stündlich geprüft, einmal je Tag; löscht Einträge älter als `serviceLog.retentionDays` (ab
Mitternacht) in Stapeln zu 5000 (max. 100), **nur mit Sicherung < 24 h** (gleiches Muster wie Dienstzeiten/Log-Retention).

## Gangs/Unternehmen

Gangs (DARKNET.vue) und Unternehmen (COMPANY.vue) nutzen eigene Verwaltungs-Komponenten ohne Dienst-Laptop. Server
(Protokoll-Ansicht, `logService`) funktioniert für jede Fraktion; Knöpfe dort **nicht** eingebaut (offen, Entscheidung
Betreiber). **Nachtrag 15.12.2026:** umgesetzt als „Aktivität“/„Protokoll“, siehe docs/specs/ORGACT-aktivitaet-protokoll.md.

## Tests

`tests/lapstaff.test.ts`: Rechte eigen/fremd (Einstellung), staffTools, Protokoll-Rang/Fraktion/Filter/Seiten/Zeitraum,
logService (Kürzung, kein Blockieren bei DB-Fehler, jeder Aktionsschlüssel im Code angeschlossen), je Bereich ein
angeschlossener Handler, Aufräumen (ohne Sicherung, Stapel, Stichtag), Migration V094, statisch: kein Reiter
„Dienstzeiten“ in den sechs Laptops, Routing, Kachel und `patrol-clearance-format.js`.

## Offene Punkte

- `/defcon`-Befehl selbst wird nicht protokolliert (nur die manuelle Streifenfreigabe).
- Handler der Spezial-Laptop-App (`laptop/special.ts`) nicht angeschlossen.
- Dienstende beim Rauswurf (Flags direkt gesetzt) erzeugt kein `duty_off`.
- Kennzeichen-Aktionen nur, wenn der Mechaniker beim Abschluss online ist.
- Manuelle Entlassung aus der Haft gibt es im Bestand nicht – daher keine Aktion dafür.
- Ingame-Test ausstehend (Alt/Neu-Design der Kachel, Modal-Größe, Knopfbreite in der Mitgliederzeile).
