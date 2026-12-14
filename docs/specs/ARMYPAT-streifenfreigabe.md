# ARMYPAT – Streifendienst-Freigabe der Army und zentrales Staats-Routing

Stand: 14.12.2026 · Migration V093 · Status: Code implementiert, Syntax/Typen geprüft, Vitest grün – **nicht ingame getestet**.

## Betreiberwunsch (wörtlich)

> „Ich möchte ein Streifendienst-Freigabesystem für die Army haben, diese sollen in ihrer App sehen können, ob
> Streifendienst freigegeben wurde und von wem. Defcon 1 bis 3 geben ihnen diese Freigabe automatisch, Defcon 4 und 5
> entziehen sie. R8+ vom PD und FIB soll in ihren Laptops die Freigabe manuell erteilen können. Wenn Army
> Streifendienst-Freigabe hat, bekommen sie auch die Notrufe, welche an das PD gerichtet sind, sowie die Notifys, die das
> PD erhalten soll. Mach Aufgaben, die normalerweise in den Aufgabenbereich des FIB gehören, dass an erster Stelle FIB
> benachrichtigt wird; falls diese nicht genug sind, soll zusätzlich PD ggf. Army benachrichtigt werden (soll unter diese
> Notify-Funktion bei der Streifendienst-Freigabe dazugehören).“

## Bestand (vorher)

- DEFCON: `world.defconLevel` (nur im Speicher, Start = 3). Gesetzt über `/defcon <1-5>` (SAPD/FIB/DOJ/Army ab Rang 11,
  `chat/commands-player.ts`) und die Uhrzeit-Automatik (`world/clock.ts`: 17:00 → 4, 23:00 → 3). Angezeigt in allen
  Staats-Laptops (Übersicht „DEFCON“).
- Leitstelle/Notrufe des PD: `phone/service.ts` (`addLspdCall`, Handy-Notruf Typ 1), Liste im LSPD-/FIB-Laptop
  (`laptop/lspd.ts`, `laptop/fib.ts`), Annehmen/Beenden nur SAPD/FIB im Dienst.
- Army-App: Laptop-App „ARMY“ (`ui/.../laptopApps/ARMY.vue`, Server `laptop/army.ts` → `laptop/state-app.ts`) mit
  eigener Notrufliste (Handy-Notruf Typ 6).
- Meldungen an Polizei: je Stelle eigene Schleifen (siehe Klassifizierung).

## Umsetzung

### Freigabe-Zustand (`src/server/fraction/army-patrol.ts`, V093)

| Feld | Bedeutung |
|---|---|
| aktiv | Army darf Streifendienst fahren |
| Quelle | `defcon` (Stufe N) oder `manual` (Name, Fraktion, Rang des Handelnden) |
| seit | Zeitpunkt, seit dem der Zustand gilt |
| current_defcon | zuletzt ausgerufene DEFCON-Stufe |

Tabellen: `army_patrol_clearance` (eine Zeile, id = 1) und `army_patrol_clearance_log` (Verlauf jeder Änderung).
Speichern je Änderung in einer Transaktion, Schreibvorgänge in fester Reihenfolge.

**Regeln**

1. Jede DEFCON-Ausrufung (`/defcon` und Uhrzeit-Automatik) läuft über `setDefconLevel` (einziger Schreibweg).
2. DEFCON 1–3 → Freigabe aktiv, Quelle „DEFCON N“. War schon eine Freigabe aktiv (manuell oder andere Stufe), wird die
   Quelle umgestellt, „seit“ bleibt.
3. DEFCON 4–5 → Freigabe entzogen, **auch eine manuelle** (wörtlich so gewünscht). Folge: Die Uhrzeit-Automatik
   (17:00 → DEFCON 4) entzieht eine manuelle Freigabe täglich; 23:00 (DEFCON 3) erteilt sie wieder.
   Ist die Freigabe schon entzogen, ändert sich nichts (keine Meldung).
4. Manuell: SAPD und FIB ab Rang `armyPatrol.manualMinRank` (Standard 8), **im Dienst** und **nicht suspendiert**.
   Begründung: amtliche Entscheidung mit Wirkung auf eine andere Fraktion – gleiche Bedingungen wie die
   Fraktionsverwaltung im Laptop (`staff.ts manageBlockError`). Erteilen und Entziehen möglich.
5. Bei DEFCON 1–3 kein manueller Entzug (DEFCON hat Vorrang) – sonst stünde „DEFCON 2“ neben „nicht freigegeben“.
   Entzug dann nur über DEFCON 4/5. Erteilen bei bereits aktiver Freigabe wird mit Hinweis abgelehnt.
6. Jede Änderung: Meldung an die Army im Dienst („freigegeben – durch …“ / „entzogen – durch …“), Bestätigung an den
   Handelnden, Verlaufseintrag, Serverprotokoll; die Army-Laptops im Dienst erhalten Übersicht und Notrufliste neu.
7. Neustart: Zustand **und DEFCON-Stufe** werden geladen (vorher fiel DEFCON beim Neustart auf 3 zurück; ohne das
   widersprächen sich gespeicherte Freigabe und angezeigte Stufe). Passt die gespeicherte Freigabe nicht zur Regel,
   wird sie korrigiert und protokolliert. Ohne gespeicherte Zeile: Regel aus der aktuellen Stufe.

### Anzeige / Bedienung

- **Army-App** (Laptop „ARMY“, Übersicht): Kachel „Streifendienst: freigegeben / nicht freigegeben – (entzogen) durch …
  seit …“. Notrufliste: bei Freigabe zusätzlich die PD-Notrufe der Leitstelle mit Tag „(SAPD)“, Route/Anrufen wie
  gewohnt, **Annehmen/Beenden im Dienst** (gleiche Funktionen wie SAPD/FIB; Annahme wird SAPD/FIB/Army gemeldet, damit
  niemand doppelt fährt). Ohne Freigabe werden PD-Notrufe abgelehnt.
- **LSPD-/FIB-Laptop** (Übersicht): Kachel „Army-Streifendienst“ mit Zustand, Quelle, Zeit; ab Rang 8 Knopf
  „Erteilen“ bzw. „Entziehen“ (bei DEFCON 1–3: „Entzug erst ab DEFCON 4“). Prüfung immer serverseitig.
- Bestehende CSS-Klassen der Apps (`*_comp_db_tile`, `*_comp_db_info`, `*_comp_db_value_l`,
  `lspd_emergency_btn_green/red`) → Alt- und Neu-Design ohne neue Theme-Regeln. Keine neue Komponente.

### Zentrales Routing (`src/server/fraction/state-alerts.ts`)

`alertState(kind, { header, text, color?, seconds?, sound?, audience?, each? })`

- `'pd'`: Bestandsempfänger je Stelle (`audience: 'police'` = SAPD+FIB im Dienst; `'dispatch'` = SAPD/FIB/DOJ im Dienst
  oder Spezialdienst wie beim Handy-Notruf) **plus Army im Dienst bei Freigabe**.
- `'fib'`: FIB im Dienst; sind weniger als `fib.minOnDutyForSolo` (Standard 2) FIB im Dienst (ohne Admindienst
  gezählt), zusätzlich SAPD im Dienst und – bei Freigabe – Army im Dienst.
- `isStateAlertRecipient` / `stateAlertRecipients` für Stellen mit eigener Schleife (z. B. Fahrzeugaufbruch).
- Folgeaktion `/findhint` (FIB-Tipp zum Dealer, nur Wegpunkt): nutzbar für alle, die den Tipp gerade erhalten.

## Klassifizierung der Meldungsstellen (Betreiber-Bestätigungsliste)

| Stelle | Datei | Bisherige Empfänger | Einordnung | Begründung | Status |
|---|---|---|---|---|---|
| Handy-Notruf an das PD | phone/service.ts | SAPD/FIB/DOJ i. D. + Spezialdienst | **PD** (dispatch) | Notruf an das PD | umgestellt; Army mit Freigabe zählt auch für „erreichbar“ |
| Leitstellen-Notrufe (`addLspdCall`: Ladenraub, Einbruch, Fahrzeugaufbruch, Wilderei, Handy) | phone/service.ts + Laptops | LSPD-/FIB-Laptop | **PD** | Leitstelle des PD | Army-App zeigt sie bei Freigabe (Tag „(SAPD)“), Annehmen/Beenden i. D. |
| Notruf angenommen/abgeschlossen | laptop/lspd.ts | SAPD/FIB (+ Spezialdienst) | **PD** | Leitstellen-Status | Army mit Freigabe i. D. zusätzlich |
| Fahrzeugaufbruch „Neuer Notruf …“ | vehicles/theft.ts | SAPD/FIB/DOJ i. D. + Spezialdienst | **PD** (dispatch) | Fahrzeugdiebstahl | umgestellt |
| Schutzgelderpressung (Ladenbesitzer meldet) | fraction/territories.ts | SAPD/FIB i. D. | **PD** | Anzeige eines Bürgers, Streifeneinsatz vor Ort | umgestellt (Kreis auf der Karte für alle Empfänger) |
| Dealer-Tipp „anonymer Tipp … /findhint“ | fraction/drug-dealer.ts | FIB i. D. | **FIB** | Drogenhandel/organisierte Kriminalität | umgestellt; `/findhint` für alle Empfänger |
| Stiller Alarm Einbruch | crime/burglary.ts | SAPD/FIB i. D. | **PD** | Einbruch | **gesperrte Datei** – Einfügung im Bericht |
| Heat-Tipp/Razzia-Hinweis | fraction/heat.ts | SAPD/FIB i. D. | nach Aktivität: drugs, weapons, smuggling, laundering, fence → **FIB**; burglary, shoprob, poaching, protection, unbekannt → **PD** | Drogen/Waffen/Hehlerei/Schmuggel/Geldwäsche sind Ermittlungsarbeit (organisierte Kriminalität), Rest Streifendienst | **gesperrte Datei** – Einfügung im Bericht |
| Geldwäsche-Verdachtsmeldung | economy/laundering.ts | FIB i. D. | **FIB** | Finanzermittlung | **gesperrte Datei** – Einfügung im Bericht |
| Ladenraub „Es wird ein Laden ausgeraubt“ | economy/shoprob.ts | alle Staatsfraktionen inkl. Army (ohne Dienstprüfung) | PD | Ladenraub | **unverändert lassen**: Army bekommt es schon im Bestand; Umstellung würde sie ohne Freigabe ausschließen |
| Laden-Szenario (FIB-Übung) | economy/shoprob.ts | FIB/SAPD | – | FIB-interne Übung | unverändert |
| Wilderei | economy/hunting.ts | nur Leitstellen-Notruf | PD | | keine Änderung nötig (Leitstelle) |
| Army-Radar Schmuggel | economy/smuggling.ts | Army i. D. | Army | Luft-/Seeraum | unverändert (Auftrag) |
| Hehler | crime/fence*.ts | keine direkte Meldung | FIB (über Heat „fence“) | | über heat.ts |
| Geruch Weed/Camper (Nähe) | fraction/weed.ts, camper.ts | SAPD/FIB in Reichweite (ohne Dienst) | – | Wahrnehmung vor Ort, kein Meldungsrouting | unverändert – **Betreiber: Army mit Freigabe einbeziehen?** |
| Razzia angeordnet (Gangwar) | fraction/gangwar.ts | Polizei i. D. (Teilnehmer) | – | Einsatzbeteiligung, keine Meldung | unverändert |
| Szenario-Meldungen | fraction/szenario.ts | je Szenario konfiguriert (`notify_fraction_ids`, Humane Labs 2,3,7) | – | Betreiber-Konfiguration | unverändert |
| Akte bearbeitet | laptop/akte.ts | SAPD/FIB/DOJ | – | interne Verwaltung | unverändert |
| Blitzer „Beamter hätte geblitzt werden sollen“ | vehicles/speedcam.ts | SAPD/FIB | – | interne Dienstaufsicht | unverändert |

## Einstellungen

| Schlüssel | Standard | Bereich | Wirkung |
|---|---|---|---|
| `armyPatrol.manualMinRank` | 8 | 1–12 | Mindestrang SAPD/FIB für manuelles Erteilen/Entziehen |
| `fib.minOnDutyForSolo` | 2 | 1–50 | Ab so vielen FIB im Dienst gehen FIB-Meldungen nur an das FIB |

## Events

| Event | Richtung | Argumente | Prüfung |
|---|---|---|---|
| `laptop_lspd_patrolClearance` | Client → Server | `bool` (erteilen/entziehen) | SAPD, Rang, Dienst, Suspendierung, DEFCON; Ratenlimit cost 5 |
| `laptop_fib_patrolClearance` | Client → Server | `bool` | FIB, sonst wie oben |
| `laptop_army_acceptRequest` | Client → Server | `id, tag?` | neu: Tag „(SAPD)“ → PD-Notruf (Army, Dienst, Freigabe) |
| `laptop_army_removeRequest` | Client → Server | `id, name?, tag?` | wie oben |
| Übersichten LSPD/FIB/Army | Server → Client | + `patrolClearance` | `{ active, by, since, source, defconLevel, canManage, locked, minRank }` |

## Tests (`tests/army-patrol.test.ts`)

DEFCON-Automatik (inkl. manuelle Freigabe wird durch DEFCON 4/5 entzogen, `/defcon` und Uhrzeit), manuelle Freigabe
nur R8+ SAPD/FIB im Dienst, DEFCON-Vorrang, Laptop-Events und Übersichten (LSPD/FIB/Army), Army erhält PD-Notrufe und
-Meldungen nur mit Freigabe (inkl. Annehmen/Beenden mit Tag, Ablehnung ohne Freigabe), FIB-Eskalation bei zu wenig FIB
(Admindienst zählt nicht), `/findhint`-Berechtigung, Persistenz (Transaktion, Verlauf, Laden mit Regel-Korrektur),
Migration rein additiv.

## Offene Punkte

- Ingame-Test steht aus.
- Gesperrte Dateien (heat.ts, burglary.ts, laundering.ts) werden vom Koordinator umgestellt (Einfügezeilen im Bericht).
- Betreiber-Bestätigung: Klassifizierung oben, DEFCON-Persistenz über Neustarts, tägliches Entziehen durch die
  17-Uhr-Automatik, Army darf PD-Notrufe annehmen/beenden, Geruchsmeldungen ohne Army.

## DEFCON per Laptop (Ergänzung 14.12.2026)

### Betreiberwunsch (wörtlich)

> „mach das die defcon stufe für R10+ über die fraktions app da wo bei übersicht defcon angezeigt wird einstellbar ist
> inklusive bestätigung und das sollen nur 10+ von PD, FIB, GOV und Army können“

### Umsetzung

- **Gemeinsame Wirkung** `changeDefcon(p, c, level, via)` in `src/server/fraction/defcon.ts` – genutzt von `/defcon`
  (`chat/commands-player.ts`) und vom Laptop: `setDefconLevel` (speichert die Stufe, erteilt/entzieht die
  Army-Streifendienst-Freigabe wie bisher), Durchsage an alle Spieler („Es wurde DEFCON X ausgerufen!“, Farbe/Dauer wie
  Bestand), Rückmeldung „DEFCON-Stufe auf X gesetzt.“, Dienstprotokoll `defcon_set` (Kategorie „DEFCON“, Detail
  „DEFCON 4 → 2 (Laptop)“ bzw. „(/defcon)“) und Serverprotokoll.
- **Gleiche Stufe** → nur Hinweis „DEFCON X gilt bereits – es wurde keine Durchsage gesendet.“, keine Durchsage, kein
  Protokoll. Gilt auch für `/defcon` (vorher wurde dieselbe Stufe erneut an alle durchgesagt).
- **Rechte Laptop** (`defconLaptopError`, serverseitig bei jedem Aufruf): Fraktion SAPD (2), FIB (3), Regierung/DOJ (6),
  Army (7) – identisch mit `STATE_FRACTIONS` (`src/shared/fractions.ts`); Rang ≥ `defcon.laptopMinRank` (Standard 10);
  nicht suspendiert (`isSuspended`, wie die anderen Laptop-Aktionen). Dienst wird **nicht** verlangt – `/defcon` verlangt
  ihn im Bestand auch nicht.
- **Abweichung Befehl ↔ Laptop:** `/defcon` behält die Bestandsgrenze Rang 11 und prüft weiterhin keine Suspendierung;
  der Laptop erlaubt ab Rang 10 (Betreiberwunsch) und sperrt Suspendierte.
- **Ratenlimit:** Event-Gewicht 5 (`core/events`) und 10 Sekunden Sperre je Charakter nach einer Ausrufung per Laptop
  (die Durchsage geht an alle Spieler).
- **Aktualisierung:** `setDefconLevel` meldet jede tatsächliche Stufenänderung an Beobachter (`onDefconChanged`);
  `fraction/defcon.ts` sendet daraufhin `laptop_defcon_update(level)` an alle Mitglieder der Staatsfraktionen. Das gilt
  für Laptop, `/defcon` und die Uhrzeit-Automatik. Beim nächsten Öffnen kommt die Stufe ohnehin mit der Übersicht.

### Oberfläche

- DEFCON-Kachel der Übersicht in `LSPD.vue`, `FIB.vue`, `GOVERMENT.vue`, `ARMY.vue`: Berechtigte (`canSetDefcon` in den
  Übersichtsdaten von `lspdOverview`, `fibOverview` und `state-app.ts overview`) sehen statt der Zahl die Knöpfe 1–5,
  die aktuelle Stufe ist hervorgehoben und gesperrt. Alle anderen sehen die Zahl wie bisher.
- Kachelgröße unverändert (6vh): für Berechtigte mit `lspd_patrol_tile` (Muster der reparierten Army-Kachel), die Knöpfe
  schrumpfen bei schmaler Kachel statt herauszuragen. Stile in `laptop_lspd.css` (`lspd_defcon_*`), neues Design über
  `scripts/gen-ui-theme.mjs` (theme/gen/laptop_lspd.css).
- Klick → Bestätigungsdialog im Modal der App (`*_modal_overlay`): „DEFCON X wirklich ausrufen? Alle Spieler erhalten
  eine Durchsage.“ mit „DEFCON X ausrufen“ / „Abbrechen“. Erst die Bestätigung sendet `laptop_defcon_set(level)`.
- Helfer: `ui/src/components/window/laptopApps/defcon-format.js`.

### Einstellungen / Events

| Schlüssel / Event | Bedeutung |
|---|---|
| `defcon.laptopMinRank` (Fraktionen, int 1–12, Standard 10) | Mindestrang für die DEFCON-Auswahl im Laptop |
| `laptop_defcon_set(level 1–5)` Client → Server | Ausrufen aus der Übersicht (Weiterleitung `src/client/modules/laptop.ts`) |
| `laptop_defcon_update(level)` Server → Client | neue Stufe an offene Staats-Apps (`setDefconLevel` der Komponente) |

### Tests (`tests/defcon-laptop.test.ts`)

Rechte (Fraktionen 2/3/6/7 ab Rang 10 auch außer Dienst, Rang 9, SAMD, Zivilist, Suspendierung, Einstellung),
Stufenprüfung (Event verwirft 0/6/2.5/Text, `changeDefcon` prüft zusätzlich), Sperre, Wirkung (Stufe, Army-Freigabe,
Durchsage, Rückmeldung, Dienstprotokoll, Push nur an Staatsfraktionen), gleiche Stufe ohne Durchsage, `/defcon` nutzt
dieselbe Funktion (Rang 10 per Befehl weiterhin abgelehnt), Uhrzeit-Automatik aktualisiert Laptops, `canSetDefcon` in
allen vier Übersichten, UI statisch (Knöpfe nur bei `canSetDefcon`, Bestätigung vor dem Event, Client-Weiterleitung,
Stile in beiden Designs). Ingame-Test steht aus.
