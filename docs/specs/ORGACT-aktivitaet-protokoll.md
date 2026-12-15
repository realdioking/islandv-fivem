# ORGACT – „Aktivität“ und „Protokoll“ für Gangs (Darknet-App) und Unternehmen (Unternehmens-App)

Stand: 15.12.2026 · Migration V098 · Status: Code implementiert, Typen geprüft (server/client/tests/tests-client), Vitest
grün (tests/orgact.test.ts + betroffene Suiten), Vue-Vorlagen mit dem Vue-2.7-Compiler geprüft, `gen-ui-theme --check`
aktuell – **nicht ingame getestet**, UI-Build (`npm --prefix ui run build`) wegen paralleler Arbeit nicht ausgeführt.

## Betreiberwunsch

> „ja gangs und business sollen auch Zeiten anzeigen aber nenn es nicht dienstzeiten. Protokoll falls nur irgendwas
> wichtiges können was leader sehen sollten.“

Umsetzung des abgestimmten Vorschlags:

- Knopf **„Aktivität“** je Mitglied in der Verwaltung: Online-Zeit als Mitglied (heute / diese Woche / letzte Woche /
  Monat + Verlauf der letzten Abschnitte). Jedes Mitglied sieht die eigene, die Leitung alle.
- Knopf **„Protokoll“** (nur Leitung): nur wichtige Aktionen der letzten 30 Tage.
- Der Name „Aktivität“ ist **noch nicht vom Betreiber bestätigt** und steht nur an einer Stelle:
  `ACTIVITY_LABEL` in `src/server/fraction/org-activity.ts`. Knöpfe und Fenster bekommen ihn vom Server
  (`staffTools.dutyLabel`, `label` der Antworten).

## Leitung (serverseitig)

| Organisation | Leitung (alle Mitglieder + Protokoll) | Einstellung |
|---|---|---|
| Gang (Fraktion ab ID 11, wie Darknet-App) | Rang ≥ `orgActivity.gangLeadMinRank` (Standard **10** = Gang-Leitung `LEAD_RANK` der Darknet-App, „Verwalten“), nicht suspendiert | 0–12 |
| Unternehmen | Besitzer und Manager (`orgActivity.businessManagersLead`, Standard **an** seit 15.12.2026 – Betreiber; abschaltbar) | bool |

Eigene Aktivität sieht jedes Mitglied. Organisation kommt immer aus dem Charakter, nie vom Client; das Ziel muss
Mitglied derselben Gang / desselben Unternehmens sein. Alle Abfragen: Kosten 2 (Ratenlimit wie Dienstzeiten).
Kategorie der Einstellungen: „Aktivität & Protokoll (Gangs/Unternehmen)“; zusätzlich `orgActivity.retentionDays`
(Standard 90, 35–730).

## Aktivität – Erfassung (`src/server/fraction/org-activity.ts`)

- Tabelle `org_activity_session` (V098): `owner_type` ('fraction' | 'business'), `owner_id`, `character_id`,
  `started_at`, `last_seen`, `ended_at`, `end_reason` (leave, switch, left_org, shutdown, restart).
- **Entscheidung eigene Tabelle statt `duty_session`:** duty_session erfasst Dienst, Spezialdienst, Rang, AFK, wird
  nach Fraktions-ID ausgewertet (Mindeststunden, Erfolge) und Business-IDs würden mit Fraktions-IDs kollidieren.
  Wiederverwendet werden die Zeit-Helfer aus `fraction/duty-time.ts` (`windowsAt`, `startOfDay`, `weekStart`).
- **Kein Tick je Spieler:**
  - Beginn: `characterLoaded` (bzw. Eintritt beim Abgleich); Ende: `playerLeaving`, Charakterwechsel (Laden eines
    anderen Charakters desselben Accounts → `switch`), Austritt (`left_org`), geplanter Neustart (`serverShutdown`).
  - Ein-/Austritte laufen im Bestand über viele Wege (Einladung, Kick, /sf, Firma schließen …). Ein gemeinsamer Abgleich
    alle 60 s vergleicht **nur im Speicher** Mitgliedschaft und offene Abschnitte; Datenbank nur bei Änderung.
    Folge: Ein-/Austritt wird mit höchstens 1 Minute Verzug erfasst.
  - `last_seen` aller offenen Abschnitte: **eine** UPDATE-Abfrage alle 5 Minuten. Beim Start schließt
    `closeStaleActivitySessions` offene Zeilen eines Absturzes mit `last_seen` (höchstens 5 min Ungenauigkeit).
- Mitternacht/Wochen-/Monatswechsel: keine Teilung der Zeilen, sondern Überlappung jedes Abschnitts mit dem Zeitraum.
- Gang und Firma gleichzeitig → zwei getrennte Abschnitte.
- Aufräumen: stündlich geprüft, einmal täglich, nur mit Sicherung < 24 h, Stapel zu 5000 (wie Dienstzeiten).

## Aktivität – Anzeige (`src/server/laptop/org-activity.ts`)

- `laptop_activity_open(scope)` → `laptop_activity_setData('overview', …)`: Label, Organisationsname, eigene Summen
  (Minuten), eigene letzte 10 Abschnitte, bei der Leitung alle Mitglieder (online aus dem Speicher, sonst DB; Firma über
  `business_member`) mit Heute/Woche/letzte Woche/Monat/Zuletzt.
- `laptop_activity_detail(scope, characterId)` → `('detail', …)`: Summen und letzte 25 Abschnitte.
- `scope`: 'gang' | 'business'; sonst ignoriert. Fehler als `('error', { message })`.

## Protokoll

- **Entscheidung gleiche Tabelle:** `faction_service_log` bekommt `owner_type` (V098, Standard 0 = Fraktion; 1 =
  Unternehmen, `faction_id` = business.id). Schreiben (`logService` / neu `logBusinessAction`, gemeinsamer
  fire-and-forget-Weg `writeLog`), Anzeige (`serviceLogPage`, neue Option `ownerType`) und der tägliche Aufräumjob
  (30 Tage, `serviceLog.retentionDays`) bleiben ein Code-Pfad; der Aufräumjob erfasst Unternehmenszeilen automatisch.
  Neuer Index `(owner_type, faction_id, character_id, created_at)`; die Anzeige filtert in dieser Reihenfolge.
- Event unverändert `laptop_servicelog_open(characterId, category, beforeId, scope)` – neues optionales 4. Argument
  `scope` ('' / 'gang' = Fraktion des Handelnden, 'business' = Unternehmen). Antwort zusätzlich `scope` und `title`.
- Filtergruppen je Bereich (`SCOPE_CATEGORIES`): Gang = Verwaltung, Kasse & Bank, Lager, Kämpfe, Gebiete & Schutzgeld;
  Unternehmen = Verwaltung, Kasse & Bank, Firma, Geldwäsche; Staatsfraktionen wie bisher + Kasse & Bank + Lager.
- Staatsfraktionen: Rechte unverändert (`serviceLog.minRank`); Gangs: `orgActivity.gangLeadMinRank`.

### Angeschlossene Aktionen

| Aktion | Schlüssel | Datei | Bereich |
|---|---|---|---|
| Mitglied einladen | member_invite | laptop/darknet.ts addMember, laptop/company.ts addMember | Gang, Firma |
| Mitglied entlassen | member_kick | laptop/darknet.ts kickMember (online + offline), laptop/company.ts kickMember | Gang, Firma |
| Rang ändern | member_rank_up/down | laptop/staff.ts changeMemberRank (Bestand, Gang über Darknet), laptop/company.ts changeRank | Gang, Firma |
| Feldmedic vergeben/entziehen | member_fmedic (neu) | laptop/darknet.ts toggleFmedic | Gang |
| Einzelrechte / IslaPic | member_right / member_islapic | Bestand (members.ts, social-accounts.ts) | Gang |
| Fraktionsbank ein-/auszahlen | bank_deposit / bank_withdraw | fraction/core.ts bankDeposit/bankWithdraw | alle Fraktionen |
| Firmenkasse ein-/auszahlen | bank_deposit / bank_withdraw | business/index.ts bankDeposit/bankWithdraw | Firma |
| Entnahme Fraktionslager | storage_take | fraction/storage-slot.ts release (nur eigenes Lager) | alle Fraktionen |
| Kampf gestartet | gangwar_start | fraction/gangwar.ts startShopFight, startDealerFight | Gang |
| Dealer übernommen (ohne Kampf) | territory_dealer | fraction/gangwar.ts extortNeutral | Gang |
| Schutzgeld kassiert | protection_collect | fraction/territories.ts collectProtection | Gang |
| Preise geändert | business_price | business/index.ts updateFuelPrice, setWaretyPrice (nur geänderte); vehicles/rental.ts Mietpreis | Firma |
| Einstellung geändert | business_setting | vehicles/rental.ts Fahrzeug in/aus dem Verleih | Firma |
| Kauf aus der Firmenkasse | business_purchase | business/index.ts buyProperty, orderWarety; vehicles/dealer.ts Firmenfahrzeug | Firma |
| Geldwäsche über die Firma | laundering | economy/laundering.ts startLaundering (nur Firmen-Weg) | Firma |

Nicht angeschlossen (bewusst/offen): Gebietswechsel nach Kampfende (keine Einzelperson), Razzia (Staat),
Weazel-News-Werbung aus der Firmenkasse (kann nachträglich erstattet werden), Löhne (Unternehmen haben im Bestand kein
Lohnsystem).

## UI

- `MemberStaffButtons.vue`: Beschriftung aus `staffTools.dutyLabel`/`logLabel` (Standard „Dienstzeiten“).
- `StaffRecords.vue`: Props `mode` ('duty' | 'activity') und `scope`; Titel vom Knopf (Server-Label).
- `DUTYTIME.vue`: `mode="activity"` → Events `laptop_activity_*`, Kachel/Spalte „Heute“, ohne Rang/Art/AFK.
- `SERVICELOG.vue`: Prop `scope` (4. Argument nur wenn gesetzt), Überschrift/Hinweis vom Server.
- `DARKNET.vue` / `COMPANY.vue`: in jeder Zeile der Verwaltung die Knöpfe (Name col-5 → col-4, Telefon col-3 → col-2),
  Fenster `<StaffRecords mode="activity" scope="gang|business">`. COMPANY übergibt die `characterId` (Bestands-`id`
  ist der Listenindex). Die Verwaltungsliste der Firma enthält weiterhin nur Online-Mitglieder (Bestand); alle
  Mitglieder zeigt die Aktivitätsübersicht der Leitung.
- **Fehler behoben (DARKNET.vue):** `components: { MemberRights, IslapicAccessButton }` stand versehentlich im
  Beispieldatensatz `darknetOverview.members` (data) – beide Komponenten waren in der Darknet-App nicht registriert
  (Rechte/IslaPic-Zugriff im Verwalten-Fenster fehlten). Jetzt an der richtigen Stelle.
- Altes und neues Design: nur bestehende Klassen (`msb_*`, `sr_*`, `dt_*`, `sl_*`, Bootstrap-Spalten); Theme-Regeln
  der Laptop-Modals (`theme/laptop-apps.css`) und die erzeugten Theme-Dateien gelten wie in den Staats-Laptops.
  `gen-ui-theme --check`: aktuell.
- Client-Routing (`src/client/modules/laptop.ts`): `laptop_activity_open/detail` weitergeleitet,
  `laptop_activity_setData` → DARKNET/COMPANY `[staffRecords, dutyTimeComponent]`, `laptop_servicelog_setData`
  zusätzlich an DARKNET/COMPANY.

## Tests

`tests/orgact.test.ts` (24): Abschnitte (Laden, Austritt per Abgleich, Verlassen, Charakterwechsel, Herzschlag,
Absturz), Überlappung (Mitternacht, Wochengrenze), Rechte Gang/Firma inkl. Einstellungen, staffTools, Protokoll
(owner_type, Filtergruppen, Fremde), logBusinessAction, angeschlossene Darknet-/Firmenaktionen, statische Prüfung aller
neuen Aktionsschlüssel, Aufräumen, Migration V098, UI/Routing statisch. Angepasst: `tests/lapstaff.test.ts`
(owner_type in Parametern, Regex auch `logBusinessAction`), `tests/laptop-members.test.ts` (characterId in der
Firmenliste, Protokollzeilen ausgefiltert), `tests/defcon-laptop.test.ts` (owner_type 0).

## Offene Punkte

- Betreiber: Name „Aktivität“ bestätigen; Standard Gang-Leitung Rang 10 und „Manager aus“ bestätigen.
- Ein-/Austritt mit bis zu 1 min Verzug; Absturz bis zu 5 min Ungenauigkeit.
- Ingame-Test ausstehend (beide Designs, Zeilenbreite der Knöpfe, Modal in Darknet/Firma).
