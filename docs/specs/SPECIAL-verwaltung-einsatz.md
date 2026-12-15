# SPECIAL – Verwaltung der Special Units, Streifen/Einsatz in den gemeinsamen Apps, Einsatz behördenübergreifend

Stand 15.12.2026. Betreiberwünsche (sinngemäß, Auftrag des Koordinators):

- **A** Special Units › Verwaltung: Knopf „Verwalten“ je Mitglied für Rang 12+ der eigenen Fraktion (nur Mitglieder der
  eigenen Unit) und für Chiefs; Rang 12+ ernennt/entzieht Chief und Commander (Kontingente), Chief nur Commander.
  Anruf-Knopf reparieren. Knöpfe „Dienstzeiten“ (nur Zeit im Special Duty) und „Protokoll“ (nur Aktionen im Special Duty:
  Special-Streifen, gemeinsame Einsätze, Ernennungen, Aufnahme/Entfernen, Codenamen, Special Duty an/aus) für Rang 10+,
  Chief und Commander; Rechte serverseitig.
- **B** Reiter Streifen und Einsatz der App „Special Units“ wandern in die gemeinsamen Apps „Streifen“ und „Einsatz“
  (Ansicht „Special Units“ für Berechtigte, Rechte genau wie bisher), nichts geht verloren.
- **C** Einsatz-App behördenübergreifend: Glocke → alle Exekutivbehörden SAPD (2), FIB (3), GOV (6), Army (7) erhalten den
  Einsatz; Plus → Mehrfachauswahl der Staatsfraktionen mit Zugriff (eigene immer), serverseitig gespeichert und geprüft.

Status: **Code implementiert, Syntax geprüft (tsc Server/Client/Tests/Tests-Client, vue/compiler-sfc Template-Compile),
Tests erfolgreich. Ingame nicht getestet.** UI-Build (`npm --prefix ui run build`) nicht ausgeführt. Keine Migration nötig
(V101 bleibt frei): Einsätze/Streifen liegen nur im Speicher, `faction_service_log.owner_type` ist TINYINT UNSIGNED (V098)
und nimmt den neuen Wert 2 ohne Schemaänderung auf, `duty_session.special` existiert bereits.

## 1. Dateien
| Bereich | Datei |
|---|---|
| Rechte (Ernennung ab Rang 12, Dienstzeiten/Protokoll ab Rang 10/Chief/Commander), Special-Protokoll der Unit-Änderungen | `src/server/fraction/special-unit.ts` (`specialUnit.roleAssignMinRank`, `specialUnit.recordsMinRank`, `canAssignChief`, `canAssignCommander`, `canViewSpecialRecords`, `logSpecialProtocol`) |
| Special-Duty-Protokoll (owner_type 2, Kategorie „special“, Abfrage inkl. Special Duty an/aus) | `src/server/fraction/service-log.ts` (`OWNER_SPECIAL`, `logSpecialAction`, `SCOPE_CATEGORIES.special`, `serviceLogPage`) |
| Protokoll-Fenster Bereich „special“ | `src/server/laptop/service-log.ts` |
| Special-Duty-Zeiten | `src/server/fraction/duty-time.ts` (optional `specialOnly`), `src/server/laptop/duty-time.ts` (`laptop_specialtime_open/detail` → `laptop_specialtime_setData`) |
| Verwaltungsliste (staffTools, eigene ID, roleRank) | `src/server/laptop/special.ts` |
| Einsatz-Zugriffsliste | `src/server/fraction/streifen.ts` (`Einsatz.access`, `EINSATZ_ACCESS_FRACTIONS`, `normalizeEinsatzAccess`) |
| Einsatz behördenübergreifend, Glocke, Special-Liste mit Kennung | `src/server/laptop/einsatz.ts` |
| Streifen-Aktionen im Special Duty ins Special-Protokoll | `src/server/laptop/streifen.ts` (`logPatrol`) |
| Ansicht „Special Units“ in Streifen-/Einsatz-App | `src/server/laptop/service-apps.ts` (`SPECIAL_STREIFEN_CONTEXT` 99, `specialStreifenView`, `einsatzContextJson`, `laptop_einsatzapp_select`) |
| Client-Weiterleitung | `src/client/modules/laptop.ts` |
| Oberfläche | `SPECIAL.vue` (Reiter entfernt, neue Zeile, Fenster „Verwalten“, StaffRecords), `STREIFENAPP.vue`, `STREIFEN.vue`, `EINSATZAPP.vue`, `EINSATZ.vue`, `DUTYTIME.vue`, `SERVICELOG.vue`, `StaffRecords.vue` (nur Kommentar) |
| Altes/neues Design | `ui/src/style/laptop_special.css`, `ui/src/style/laptop_einsatz.css`; generiert `ui/src/style/theme/gen/*` (`node scripts/gen-ui-theme.mjs --check` sauber) |
| Tests | `tests/special-codename.test.ts`, `tests/laptop-streifen.test.ts`, `tests/laptop-tabletapps.test.ts`, `tests/duty-time.test.ts`, `tests/client/laptop-tabletapps-client.test.ts`; angepasst: `tests/lapstaff.test.ts`, `tests/laptop-services.test.ts`, `tests/orgact.test.ts`, `tests/chat-commands-audit.test.ts` |

## 2. Rechte (alle serverseitig)
| Aktion | Wer | Prüfung |
|---|---|---|
| Chief ernennen/entziehen | Fraktionsrang ≥ `specialUnit.roleAssignMinRank` (Standard **12**) der Fraktion mit Unit | `canAssignChief` |
| Commander ernennen/entziehen | Rang ≥ `specialUnit.commanderAssignMinRank` (Standard 10, Nachtrag), Rang ≥ `roleAssignMinRank` oder Chief der eigenen Unit | `canAssignCommander` |
| Kontingente, Leitungsrang, nicht sich selbst, nur Unit-Mitglieder der eigenen Fraktion | unverändert (`specialUnit.maxChiefs`, `maxCommanders`, `chiefAssignMinRank` = Leitungsrang 10, steht über Chief/Commander) | Transaktion in `special-unit.ts` |
| Codename | unverändert (`canManageCodenames`) – im Fenster „Verwalten“ | `laptop_special_setCodename` |
| Dienstzeiten / Protokoll (Special) | Rang ≥ `specialUnit.recordsMinRank` (Standard 10), Chief oder Commander, nicht suspendiert | `canViewSpecialRecords`; Ziel muss derselben Fraktion angehören |
| Knopf „Verwalten“ (UI) | eigenes Unit-Mitglied und mind. ein Recht (chief-/commander-/codenameEditable vom Server) | nur Anzeige; jede Aktion prüft der Server erneut |

Änderung gegenüber vorher: Rang 10/11 (bisher Leitung = Ernennungsrecht) ernennen standardmäßig keinen Chief mehr, aber
weiterhin Commander (Nachtrag) – `specialUnit.roleAssignMinRank` und `specialUnit.commanderAssignMinRank` sind im
Einstellungsmenü änderbar (1–12). Leitung ab Rang 10 bleibt über Chief/Commander,
zählt nicht ins Mitglieder-Cap und darf weiterhin Mitglieder aufnehmen/entfernen (Fraktions-App, unverändert).

## 3. Special-Duty-Protokoll
- Neue Eigentümerart `owner_type = 2` (`faction_id` = Fraktion der Unit). Geschrieben werden:
  - Ernennungen/Entzug Chief/Commander, Aufnahme/Entfernen, Codenamen (`logUnitChange` → `logSpecialProtocol`;
    zusätzlich zum bestehenden `log_special_unit`),
  - Streifen-Aktionen (`patrol_*`) und Einsatz-Aktionen (`mission_*`), wenn der Handelnde im Special Duty ist (zusätzlich zum
    unveränderten Dienstprotokoll).
- Special Duty an/aus steht wie bisher im Fraktionsprotokoll (`special_on/off`, owner 0); die Abfrage des Special-Protokolls
  liest `owner_type = 2 OR (owner_type = 0 AND action IN ('special_on','special_off'))` – keine doppelte Speicherung.
- Kategorien im Special-Protokoll: Dienst, Streife, Einsatz, Special Units. Im normalen Dienstprotokoll gibt es „Special Units“
  nicht.
- Hinweis: Der Eintrag wird „fire-and-forget“ direkt nach dem INSERT in `log_special_unit` (innerhalb der Transaktion)
  angestoßen, nicht über die Transaktion. Wird diese danach durch einen späteren DB-Fehler zurückgerollt, kann im
  Anzeige-Protokoll ein Eintrag ohne Wirkung stehen. Bewusst hingenommen; `log_special_unit` bleibt das maßgebliche
  Prüfprotokoll.

## 4. Streifen/Einsatz in den gemeinsamen Apps (B)
- Streifen-App: zusätzliche Ansicht „Special Units“ (Kennung 99) für `gtf && Dienst in Fraktion mit Streifen-App &&
  Special-App-Zugriff` – das ist genau, wer bisher im Reiter Daten bekam (`loadStreifenSpecial`). Liste/Aktionen wie bisher
  (`laptop_special_setStreifen`, Anlegen über `laptop_special_streifen_create` = `createStreifenSpecial`, nur im Special Duty).
  Die App erscheint für diese Personen auch, wenn sie keine Fraktions-Streifenansicht haben.
- Einsatz-App: Ansichten „<eigene Fraktion>“ und „Special Units“ (`gtf && Einsatzdienst && Special-App-Zugriff`, wie bisher
  der Reiter). Die Special-Liste kommt als `laptop_einsatz_setData('einsätze', json, 'special')` und wird nur in dieser Ansicht
  übernommen.
- SPECIAL.vue: Reiter Streifen/Einsatz entfernt; Hinweis in „Verwaltung“ auf die Apps. Server-Events
  `laptop_special_streifen*`/`laptop_special_einsatzActive` bleiben als Schnittstelle bestehen.

## 5. Einsatz behördenübergreifend (C)
- Jeder Einsatz hat `access` (Fraktions-IDs). Sehen, Eintragen/Austragen der eigenen Streife, Marker: Fraktionen in `access`
  (bzw. wie bisher gtf für Einsätze von 2/3/6/7). Bearbeiten/Löschen: nur die anlegende Fraktion (unverändert, UI blendet die
  Knöpfe bei fremden Einsätzen aus).
- Plus: Auswahl SAPD/FIB/GOV/U.S. Army (Standard: alle; eigene immer an, gesperrt). Gesendet als 5. Argument „2,3,7“;
  der Server übernimmt nur 2/3/6/7 und ergänzt die eigene. Ohne 5. Argument gilt das alte Kästchen „intern“.
  Nur eigene Fraktion gewählt = „Fraktionsintern“.
- Glocke (1199, Cap 33): `access = [2,3,6,7]`; Live-Liste und Alarmierung (J-Taste) für Streifen mit Status grün/gelb aller vier
  Behörden (Regel je Behörde unverändert). Die Sperre gegen Dauer-Alarmierung (30 s je Charakter) bleibt.
- Live-Aktualisierung an alle Fraktionen der Zugriffsliste; Personen mit Special-Ansicht erhalten zusätzlich die gemeinsame
  Liste.

## 6. Anruf-Knopf (Fehlerbehebung)
Ursache: Die Mitgliederzeile bestand aus Bootstrap-Spalten col-2+2+3+3+2+4 = 16 von 12 in einer nicht umbrechenden
Flex-Zeile (plus 15vh Innenabstand rechts) – Telefon und Knöpfe lagen außerhalb und wurden abgeschnitten
(`overflow-x: hidden`). Jetzt Flex-Spalten mit festen Anteilen, Kürzen (…), Telefon und Knöpfe immer in der Zeile;
zusätzlich die allgemeinen Regeln wie in den anderen Apps (`.special_emergency_sub > [class*="col-"]` schrumpfbar, Kacheln
`height: auto` + `min-height`). Fenster „Verwalten“ wie StaffRecords: `position: absolute` über dem Laptop, 12 % Abdunklung,
Box höchstens 94 % hoch mit Scrollen.

## 7. Offene Punkte
- Ingame-Test (alle Punkte der Testcheckliste) steht aus; UI-Build nicht ausgeführt.
- (erledigt im Nachtrag, Abschnitt 8: Zugriffsliste beim Bearbeiten änderbar)

## 8. Nachtrag 15.12.2026 (Betreiber, wörtlich)
1. Glocke – „Soll nur GOV mitglieder die im specialduty sind alamieren.“
   - „Im Special Duty“ heißt im Bestand: `c.duty && c.specialduty`. Betreten über `fraction/core.ts changeSpecialDuty`, nur im
     normalen Dienst, nur mit `gtf` (Unit-Mitglied) und nicht suspendiert.
   - Glocke (`laptop/einsatz.ts BELL_SPECIAL_DUTY_ONLY = [6]`): SAPD, FIB und Army wie bisher (Streife grün/gelb, J zum Eintragen).
     Bei GOV werden nur Mitglieder im Special Duty alarmiert, und zwar **unabhängig vom Streifenstatus** – Begründung: Der Wunsch
     richtet sich an Personen, nicht an Streifen, und Secret-Service-Mitglieder sind oft in keiner GOV-Streife. Wer eine grüne
     oder gelbe Streife hat, bekommt die Meldung mit J (Eintragen braucht eine Streife). Ohne eine solche Streife kommt
     „Neuer Einsatz: 1199 (alle Exekutivbehörden)“ ohne J. GOV-Streifen ohne Special Duty werden nicht alarmiert.
   - Sehen (Liste) bleibt für alle vier Behörden. Plus mit „Einsatzkräfte verständigen“ ist unverändert (Streifenregel für alle
     gewählten Fraktionen) – der Wunsch bezog sich nur auf die Glocke.
2. „Mach das R12+ Chief und Commander auswählen kann und Chief sowie R10 und R11 können Commander wählen.“
   - Chief ernennen/entziehen ab `specialUnit.roleAssignMinRank` (Standard 12).
   - Commander ernennen/entziehen ab der neuen Einstellung `specialUnit.commanderAssignMinRank` (Standard 10), ab dem Chief-Rang
     oder als Chief (`canAssignCommander`).
   - Leitungsrang, Kontingente und Selbsternennung sind unverändert; „Verwalten“ zeigt bei Rang 10/11 den Commander-Knopf.
3. „Einsatz-Zugriff … Doch änderbar machen.“
   - `laptop_einsatz_update` hat ein optionales 4. Argument „2,7“ ('' = unverändert). Ändern darf wie bisher nur die anlegende
     Fraktion; die eigene bleibt immer drin, nur 2/3/6/7 zählen (`fraction/streifen.ts setEinsatzAccess`).
   - Fraktionen ohne Zugriff erhalten sofort die neue Liste ohne den Einsatz, ihre angemeldeten Streifen werden ausgetragen.
     Begründung: Ohne Zugriff könnten sie den Einsatz weder sehen noch sich austragen, ihre Plätze würden den Cap blockieren.
   - Ausnahme Special-Streifen: Special Units sehen Einsätze von SAPD/FIB/GOV/Army unabhängig von der Liste (gtf-Regel).
   - Broadcast geht an die alten und neuen Zugriffsfraktionen. Im Protokoll steht `mission_edit` mit „Zugriff alt → neu“ und den
     ausgetragenen Streifen.
   - UI: Zugriffsauswahl im Bearbeiten-Fenster mit Hinweis, wenn Anmeldungen betroffen sein können.

## Nachtrag 15.12.2026

- STREIFENFIB: Fremde Streifen sieht nur noch das FIB (jeder Rang, alle Behörden außer Special Units). Die Rang-10-Einsicht der anderen Staatsfraktionen und die FIB-Regel „ab Rang 8“ entfallen (Betreiberwunsch).
- SUZUGRIFF: Ansicht „Special Units“ in Streifen- und Einsatz-App wie die Special-Units-App: nur im Special Duty, ohne Special Duty nur SAPD/FIB/GOV/Army ab Rang 10, Chiefs und Commander (`fraction/special-unit.ts specialUnitAccess`). Die Unit-Mitgliedschaft (gtf) allein reicht nicht mehr.
