# DUTY – Dienstzeiterfassung der Staatsfraktionen

Stand 13.12.2026 (Betreiberwunsch). Migration V067. Code: `src/server/fraction/duty-time.ts` (Erfassung, Auswertung,
Aufbewahrung), `src/server/laptop/duty-time.ts` (Laptop-Events), `ui/src/components/window/laptopApps/DUTYTIME.vue`
(gemeinsamer Reiter), `src/client/modules/laptop.ts` (Weiterleitung). Tests: `tests/duty-time.test.ts`.

## Umfang

- Erfasst: öffentlicher Dienst laut `PUBLIC_SERVICE_FRACTIONS` – SAMD/LSMC (1), SAPD/LSPD (2), FIB (3), DMV/Fahrschule (4),
  DOJ/GOV (6), U.S. Army (7).
- Nicht erfasst: Weazel News (5, kein Dienststatus im Laptop), Gangs/Darknet (≥ 11, kein Dienst).
- Firmen-Dienst: Es gibt keinen Dienststatus für Firmen/Businesses (geprüft: `business/`, `economy/` – nur Fraktionen
  haben `duty`). Daher keine Firmenerfassung.

## Regeln

1. Ein Abschnitt läuft, solange `duty = true` in einer erfassten Fraktion und der Charakter online ist.
   Spezialdienst ist ein eigener Abschnitt (`special = 1`); Wechsel Dienst ↔ Spezialdienst oder Fraktion beendet den
   Abschnitt (`switch`) und beginnt einen neuen.
2. Gespeichert werden Beginn, Ende, Fraktion, Rang beim Beginn, Spezialdienst, gezählte Sekunden, AFK-Sekunden, Endgrund
   (`off`, `switch`, `leave`, `midnight`, `shutdown`, `restart`).
3. Abgleich zentral: `changeDuty`, `changeSpecialDuty`, `endDutyStatus`, `applyDutyStatus` (fraction/core.ts) rufen
   `syncDutyTime`. Laden des Charakters startet einen Abschnitt (Dienst bleibt über Relog erhalten), Verlassen beendet
   ihn. Ein Minutentakt gleicht alle Online-Charaktere ab – das fängt Wege ab, die Flags direkt setzen (Kündigung,
   Fraktionswechsel, Darknet-Einladung, `/sf`), mit höchstens einer Minute Verzug.
4. AFK: Keine vorhandene serverseitige AFK-Erkennung (`afk_kick` kommt vom Client, nicht vertrauenswürdig). Daher
   Positionsprüfung im Minutentakt: Bewegung = Position > 2 m oder Drehung > 20°. Nach `dutyTime.afkMinutes` ohne
   Bewegung zählt die weitere Zeit als AFK, bis wieder Bewegung erkannt wird. Kein rückwirkender Abzug der Minuten bis
   zur Grenze (Linie „kein Hardcore“).
5. Mitternacht teilt einen Abschnitt (Endgrund `midnight`), damit Woche (Mo 00:00) und Monat (Kalendermonat) exakt nach
   `started_at` summiert werden können.
6. Neustart: geplanter Neustart (`hooks.serverShutdown`) beendet alle Abschnitte. Absturz: beim Start setzt
   `closeStaleDutySessions` offene Zeilen auf `ended_at = last_seen` (letzter Herzschlag, höchstens 1 min alt) – keine
   Phantomstunden.
7. Je Charakter laufen Insert/Update über eine Warteschlange (keine Überholung, kein doppelter Abschnitt).
8. Wochen-Mindeststunden je Fraktion: nur Anzeige (rot in der Leitungsliste und in den eigenen Kacheln), keine Strafe.
9. Aufbewahrung: stündliche Prüfung, einmal je Kalendertag werden abgeschlossene Abschnitte älter als
   `dutyTime.retentionDays` gelöscht (Stapel à 5000) – nur wenn die letzte Sicherung jünger als 24 h ist (wie
   core/log-retention.ts).

## Daten (V067)

`duty_session`: `id`, `character_id`, `fraction_id`, `fraction_rank`, `special`, `started_at`, `ended_at` (NULL = läuft),
`last_seen`, `active_seconds`, `afk_seconds`, `end_reason`. Indizes: (fraction_id, started_at), (character_id,
started_at), (ended_at), (started_at). InnoDB, utf8mb4_general_ci, `CREATE TABLE IF NOT EXISTS`.

## Rechte

- Jedes Mitglied einer erfassten Fraktion: eigene Stunden (diese Woche, letzte Woche, dieser Monat) und eigene letzte
  10 Abschnitte.
- Leitung (Rang ≥ 10, wie alle Leitungsaktionen der Laptop-Apps, `staff.ts LEAD_RANK`): alle Mitglieder der eigenen
  Fraktion (online aus dem Speicher, sonst DB), sortierbar, je Mitglied die letzten 25 Abschnitte.
- Nur lesend: keine Dienst-/Suspendierungspflicht (wie das Ansehen der Dienstnummer). Fraktion immer aus dem Charakter.
- Fremde Fraktionen sehen den Reiter nicht (`laptop-permissions.js`: Fremd-Tabs nur nach Ausnahmeliste), der Server
  liefert ohnehin nur Daten der eigenen Fraktion.

## Events

| Richtung | Event | Argumente |
|---|---|---|
| UI → Client | `laptop_<lsmc/lspd/fib/driving/GOVERMENT/army>_dutyTimeActive` | – (Reiter geöffnet) → `laptop_dutytime_open` |
| Client → Server | `laptop_dutytime_open` | – (Ratenlimit-Kosten 2) |
| Client → Server | `laptop_dutytime_detail` | `characterId` (Ganzzahl ≥ 1; Kosten 2) |
| Server → Client | `laptop_dutytime_setData` | `win` (`overview`/`detail`/`error`), JSON |

Antwort an `$refs.dutyTimeComponent` aller sechs Staats-Apps (`callSubComponent`, wie Dienstnummer/Haftbefehle).

## Einstellungen (/settings, Kategorie „Dienstzeiten“)

| Schlüssel | Standard | Grenzen | Wirkung |
|---|---|---|---|
| `dutyTime.afkMinutes` | 15 | 0–240 | Minuten ohne Bewegung, danach AFK (0 = aus) |
| `dutyTime.retentionDays` | 90 | 35–730 | Aufbewahrung der Abschnitte |
| `dutyTime.minHoursSamd/Sapd/Fib/Dmv/Doj/Army` | 0 | 0–80 | Wochen-Mindeststunden (0 = aus), nur Anzeige |

Die Untergrenze 35 Tage für die Aufbewahrung sorgt dafür, dass „letzte Woche“ und „Monat“ immer vollständig sind.

## Eigene Festlegungen (Bestätigung durch den Betreiber)

- AFK-Grenze 15 min; Bewegungsschwelle 2 m bzw. 20° Drehung; kein rückwirkender Abzug.
- „Monat“ = laufender Kalendermonat (nicht „letzte 30 Tage“); Woche Mo 00:00 – So 24:00 Serverzeit.
- Leitung = Rang ≥ 10 (kein eigenes Einzelrecht; Erweiterung über `MEMBER_RIGHTS` möglich).
- Rang je Abschnitt = Rang beim Beginn; Beförderung während des Dienstes teilt den Abschnitt nicht.
- Weazel News nicht erfasst.

## Offene Fragen

- Soll die Leitung Einzelrechte („Dienstzeiten einsehen“) an Personalverantwortliche unter Rang 10 vergeben können?
- Soll das FIB (Aufsicht) die Dienstzeiten anderer Staatsfraktionen sehen dürfen?
- Ingame nicht getestet.
