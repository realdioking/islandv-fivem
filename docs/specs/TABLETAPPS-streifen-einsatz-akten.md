# TABLETAPPS – Streifen, Einsatz und Akten als eigene Tablet-Apps

Stand 15.12.2026. Betreiberwunsch (wörtlich): „ich möchte das folgende apps ihre eigene Tablet App werden aber für
fraktionen trotzdem nur sich selbst sehen wie es aktuell ist außer natürlich wenn Army streifendienst freigabe hat sehen
sie PD streifen sowie umgekehrt und FIB sieht weiterhin alle streifen also so wie alles aktuell aufgebaut ist für die apps
nur das sie jetzt ihre eigene werden: Streifen, Einsatz, Akten.“

Status: **Code implementiert, Syntax geprüft (tsc Server/Client/Tests/Tests-Client, vue/compiler-sfc), Tests erfolgreich.
Ingame nicht getestet.** UI-Build (`npm --prefix ui run build`) nicht ausgeführt.

## 1. Dateien
| Bereich | Datei |
|---|---|
| Sichtbarkeit Streifen-App, Fraktion der Liste als 3. Argument der Pushes | `src/server/laptop/streifen.ts` (`STREIFEN_APP_FRACTIONS`, `STREIFEN_APP_LABEL`, `streifenAppContexts`, `sendStreifen`/`sendStreifenFor`/`broadcastStreifen`/`pushPartnerStreifen`) |
| App-Einträge, Öffnen/Ansicht wählen, Akten-Präfix | `src/server/laptop/service-apps.ts` (neu) |
| App-Liste, Registrierung | `src/server/laptop/core.ts` (`laptopApps` → `serviceAppEntries`, `registerLaptopCore` → `registerServiceApps`) |
| Client-Weiterleitung | `src/client/modules/laptop.ts` |
| Neue Fenster | `ui/src/components/window/laptopApps/STREIFENAPP.vue`, `EINSATZAPP.vue`, `AKTEAPP.vue` |
| Altes Design / neues Design | `ui/src/style/laptop_dienstapps.css`, generiert `ui/src/style/theme/gen/laptop_dienstapps.css` |
| Fensterwechsel aus anderen Apps (FIB „Gesucht“ → Akte) | `ui/src/components/window/Laptop.vue` (`provide laptopNav`, `openApp`, `takeAppArgs`) |
| Reiter entfernt | `LSPD.vue`, `FIB.vue`, `ARMY.vue`, `GOVERMENT.vue` (Akte, Streifen, Einsatz), `LSMC.vue`, `DRIVING.vue` (Streifen) |
| Unterkomponente | `STREIFEN.vue` (`resetSelection()` für den Ansichtswechsel) – `AKTE.vue`, `EINSATZ.vue` unverändert |
| Symbole | `ui/public/icons/laptop/streifen.svg`, `einsatz.svg` (neu), `akten.png` (vorhanden) |
| Tests | `tests/laptop-tabletapps.test.ts`, `tests/client/laptop-tabletapps-client.test.ts`; angepasst: `tests/laptop-core.test.ts`, `tests/laptop-streifen-armypat.test.ts`, `tests/client/ui-components.test.ts` |

## 2. Wer sah bisher was (Analyse Stand 1709697)
Ein Reiter war sichtbar, wenn (a) die Fraktions-App in der App-Liste stand (`laptop/core.ts laptopApps`, Tablet-Item und
Dienst), (b) `src/shared/laptop-permissions.js hasTabPermission` den Reiter erlaubte und – für Daten – (c) der Server lieferte.

| Reiter | Fraktions-Apps | eigene Fraktion | fremde Fraktion |
|---|---|---|---|
| Streifen | LSMC, LSPD, FIB, DRIVING, GOVERMENT, ARMY | immer (im Dienst) | Leitung ab Rang 10 aller Staatsfraktionen 1/2/3/4/6/7 (`stateCrossView`); FIB ab Rang 8 in LSMC/LSPD/DRIVING/GOV/ARMY; Server zusätzlich `hasCrossFactionStreifenAccess` |
| Einsatz | LSPD, FIB, GOVERMENT, ARMY | im Dienst (`inEinsatzService`) | nie |
| Akte | LSPD, FIB, GOVERMENT, ARMY | im Dienst; Präfix lspd/fib/GOVERMENT/army (`akte.ts isAllowedFractionForEvent`) | nie |

Army-Streifendienst-Freigabe (ARMYPAT): SAPD- und Army-Mitglieder sehen in ihrer **eigenen** Liste die Partnerstreifen
(nur Ansicht, `patrolPartnerForViewer`). FIB bis Rang 7 sieht nur FIB-Streifen, ab Rang 8 die der Fraktionen 1/2/4/6/7.

Prüfung: `tests/laptop-tabletapps.test.ts` vergleicht für Fraktion × Rang × Dienst × fmedic die neuen Ansichten mit genau
dieser Zusammensetzung (a)+(b)+(c) und stellt fest, dass kein bisher sichtbarer Streifen-Reiter vom Server leer blieb.

## 3. Neues Verhalten
| App | sichtbar für | Inhalt |
|---|---|---|
| Streifen (`STREIFENAPP`) | `streifenAppContexts(c)` nicht leer | Auswahl „Ansichten“: eigene Fraktion zuerst, dann jede Fraktion, deren Reiter bisher sichtbar war. Fremde Ansichten nur ansehen, orten, anfordern (wie bisher `STREIFEN.vue foreignApp`). Partnerstreifen bei Freigabe wie bisher. |
| Einsatz (`EINSATZAPP`) | Dienst in 2/3/6/7 | Einsätze der eigenen Fraktion (`sendEinsaetze`), Aktionen über `laptop_einsatz_*` |
| Akten (`AKTEAPP`) | Dienst in 2/3/6/7 | Akte der eigenen Fraktion (Präfix vom Server), alle Aktionen über die bisherigen `laptop_<präfix>_*`-Events |

Die Fraktion bzw. der Präfix kommt **nur vom Server** (`laptop_streifenapp_setContexts`, `laptop_einsatzapp_setContext`,
`laptop_akteapp_setContext`). `laptop_streifenapp_select(fraktion)` prüft jede Wahl gegen `streifenAppContexts`; ungültig →
eigene/erste Ansicht. Akten-Aktionen prüfen den Präfix weiterhin selbst (`akte.ts`), Streifen-Aktionen den Zugriff
(`laptop/streifen.ts`) – die Apps ändern keine Rechte.

## 4. Events
| Richtung | Event | Argumente |
|---|---|---|
| UI → Server | `laptop_streifenapp_open` | – |
| UI → Server | `laptop_streifenapp_select` | `fraktion` (int 0–99) |
| UI → Server | `laptop_einsatzapp_open`, `laptop_akteapp_open` | – |
| Server → UI | `laptop_streifenapp_setContexts` | JSON `{ ownFraction, current, contexts: [{ id, label }] }` |
| Server → UI | `laptop_einsatzapp_setContext` | JSON `{ fractionId, label }` (0 = keine Berechtigung) |
| Server → UI | `laptop_akteapp_setContext` | JSON `{ prefix, fractionId, label }` (`prefix` leer = keine Berechtigung) |
| Server → UI | `laptop_streifen_setData('streifen', json, fraktion)` | **neu:** 3. Argument = Fraktion der Liste (fehlt bei leeren Listen außer Dienst). Bestehende Empfänger lesen nur die ersten beiden. |

Client-Routing (`src/client/modules/laptop.ts`): Streifen-Listen zusätzlich an `STREIFENAPP.setStreifen(win, data, fraktion)`;
Einsätze an `EINSATZAPP.setEinsätze`; Akten-Antworten aller Präfixe an `AKTEAPP` → `$refs.akteComponent`
(`setSearchActive`, `setDetailActive`, `setCategory`, `setSubMenu`); Haftbefehl-Hinweis (`laptop_warrants_setData 'status'`)
an `AKTEAPP` → `setWarrantStatus`. Die präfixierten Weiterleitungen (`laptop_<präfix>_streifen_*`, `…_einsatz_*`) bleiben
für SPECIAL und als stabile Schnittstelle bestehen.

## 5. Entscheidungen (Begründung)
| Frage | Entscheidung | Warum |
|---|---|---|
| Eine Streifen-App für mehrere Fraktionen | Ansichtswahl in der App | Bisher erreichte man fremde Streifen über die fremde Fraktions-App. Die neue App bündelt das, die Rechte bleiben dieselben. |
| Push-Zuordnung | 3. Argument „Fraktion der Liste“ | Ohne Kennung hätte eine Broadcast-Liste einer anderen Fraktion die gewählte Ansicht überschrieben (in den alten Apps leerte das gelegentlich die Ansicht). |
| Army-/SAPD-Leitung bei Freigabe | Bei Änderungen zusätzlich die Liste der geänderten Fraktion | Bisher übernahm die fremde Fraktions-App die Partnerstreifen aus der eigenen Liste; die neue App braucht für die Ansicht „SAPD“ bzw. „U.S.ARMY“ die passende Liste. |
| FIB „Gesucht“ → Akte | `Laptop.vue provide laptopNav.open('AKTEAPP', { detail: id })` | Funktion „Akte aus der Gesucht-Liste öffnen“ bleibt erhalten; die App muss in der App-Liste stehen. |
| SPECIAL.vue | Reiter Streifen/Einsatz **bleiben** | Special Units zeigen fraktionsübergreifende Special-Streifen (gtf) und gemeinsame Einsätze – andere Daten als die Fraktionsreiter, vom Wunsch nicht erfasst. Siehe offene Punkte. |
| Design | `laptop_dienstapps.css` (alt) + generierte Theme-Datei (neu); Fraktionsfarben je Ansicht (`dapp_f1…f7`) | Alt- und Neu-Design wie die Fraktions-Apps; Variablen `--streifen-primary-*`/`--akte-primary-*` wie bisher von der Fraktions-App gesetzt. |

## 6. Offene Punkte
- Ingame prüfen (Abschnitt Testcheckliste): Fenster, Ansichtswechsel, Live-Aktualisierung, Akte aus „Gesucht“, beide Designs.
- SPECIAL.vue: Sollen Streifen/Einsatz der Special Units ebenfalls in die neuen Apps? (Betreiberentscheidung)
- Schnittstelle zur Akte: `AKTEAPP.vue` verdrahtet alle heutigen `AKTE.vue`-Emits und -Antworten. Neue Emits/Antworten
  (z. B. aus AKTEFALL) müssen in `AKTEAPP.vue` und im Client-Routing (`AKTEAPP` → `akteComponent`) ergänzt werden.
- Rangschwellen unverändert übernommen (FIB ab 8, Leitung ab 10); Änderungen nur in `hasCrossFactionStreifenAccess`/`stateCrossView`.

## Nachtrag 15.12.2026

- STREIFENFIB: Fremde Streifen sieht nur noch das FIB (jeder Rang, alle Behörden außer Special Units). Die Rang-10-Einsicht der anderen Staatsfraktionen und die FIB-Regel „ab Rang 8“ entfallen (Betreiberwunsch).
- SUZUGRIFF: Ansicht „Special Units“ in Streifen- und Einsatz-App wie die Special-Units-App: nur im Special Duty, ohne Special Duty nur SAPD/FIB/GOV/Army ab Rang 10, Chiefs und Commander (`fraction/special-unit.ts specialUnitAccess`). Die Unit-Mitgliedschaft (gtf) allein reicht nicht mehr.


## Nachtrag 16.12.2026 – Reiter „Übersicht“ (STREIFENOVERVIEW)

Betreiberwunsch: Streifendienstfreigabe, DEFCON-Stufe, Leitstelle der Behörden (aktiv/inaktiv) und Mitglieder online in
der Streifen-App. Server `src/server/laptop/streifen-overview.ts`, Fenster `STREIFENAPP.vue` (Reiter „Übersicht“ vor
den Ansichten, beide Designs).

- Events: Client → Server `laptop_streifenapp_overview` (ohne Argumente, nur im Streifendienst beantwortet);
  Server → Client `laptop_streifenapp_setOverview(json)` – `{ defcon, clearance: { active, by, since }, rows: [{ id,
  label, online, duty, leitstelle, number }] }`. Zusätzlich beim Öffnen der App gesendet.
- Zeilen: SAMD, SAPD, FIB, DMV, GOV, U.S.ARMY, Special Units (99). FIB und Special Units nur für Special Duty und Leitung
  (Rang ≥ 10, member-rights.ts isLeader); die eigene Fraktion sieht jeder.
- Zählung: online = Charaktere der Fraktion online, „im Dienst“ = davon im Dienst; Special Units: Unit-Mitglieder (gtf)
  online, davon im Special Duty. Leitstelle aktiv = jemand hält sie (Fraktion außerhalb, Special Units im Special Duty).
- Aktualisierung beim Öffnen des Reiters und per Knopf „Aktualisieren“ (kein Timer, keine Dauer-Pushes).

- Änderung 16.12.2026 (Betreiber): Spalte „Online“ entfernt; alle Zeilen für alle sichtbar, `duty` ist für FIB und Special
  Units `null` außer für FIB-Mitglieder und Special-Unit-Mitglieder (gtf/Special Duty). Übersicht ist Startseite der App.
- IVBLUE 16.12.2026: Streifen- und Einsatz-App im IslandV-Blau (laptop_dienstapps.css `.dapp_islandv`, Werte wie
  laptop_support.css); Kopfleiste im Fraktions-Reiter weiter in Fraktionsfarbe (`dapp_f<ID>`).
- Ergänzung 16.12.2026: `duty` von FIB auch für jede Leitung (Rang ≥ 10), von Special Units auch für die Leitung von
  SAPD, FIB, GOV und Army (streifen-overview.ts seesDutyCount).
- Ergänzung 16.12.2026: Special-Unit-Mitglieder sehen die Dienstzahl von FIB/Special Units nur im Special Duty (gtf allein
  reicht nicht).
