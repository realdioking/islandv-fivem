# CRIME1 – Auftragsbrett (Darknet) und Hauseinbruch

Stand: 13.12.2026 · Betreiberwunsch („kein Hardcore“, kein Auto-Bann, Geld kaufmännisch gerundet, alle Zahlen als Einstellungen) · Migration V070 · Status: Code implementiert, Syntax geprüft, Unit-Tests erfolgreich, **ingame nicht getestet**.

## 1. Auftragsbrett

### Einordnung
Die vorhandene Darknet-App (`laptop/darknet.ts`, `DARKNET.vue`) ist reine Gang-Mitgliederverwaltung und bleibt unverändert. Das Auftragsbrett ist eine **eigene Laptop-App „Auftragsbrett“** (`CONTRACTS.vue`, Server `src/server/crime/contracts.ts`, Regeln `contracts-core.ts`).

### Zugriff
- Tablet (Item 3) nötig.
- Bad-Fraktionen (Fraktion ≥ 11: Gangs/Mafia) immer; Zivilisten (ohne Fraktion) nur mit Einstellung `contracts.civilians` (Standard **an**); Staats-/Dienstfraktionen (1–10) nie.

### Regeln
- **Anonym:** Jeder Charakter erhält beim ersten Zugriff ein zufälliges, stabiles Pseudonym („Stiller Fuchs 42“, Tabelle `darknet_aliases`, eindeutig). Der echte Name verlässt den Server nicht; nur das Team sieht ihn mit `/auftrag <ID>`.
- **Einstellen:** Titel (3–60), Beschreibung (10–600), Belohnung (min./max. als Einstellung), Laufzeit in Stunden (min./max.), Anzahl Auftragnehmer (1 bis Einstellung), Zahlungsweg Konto oder bar. Die Belohnung wird **sofort eingezogen** (synchron nach allen Prüfungen, vor dem Speichern) und als `escrow` treuhänderisch gehalten; schlägt das Speichern fehl, wird sofort erstattet. Abstand zwischen zwei Aufträgen und max. offene Aufträge je Charakter.
- **Annehmen:** nicht der eigene Auftrag, nur solange offen, nicht abgelaufen und Plätze frei; max. laufende angenommene Aufträge je Charakter. Zurückgeben ist möglich, solange der Auftrag offen ist.
- **Bestätigen (Auftraggeber):** Auszahlung an alle aktiven Auftragnehmer: (Belohnung − Gebühr) ÷ Anzahl, je Person auf ganze Dollar abgerundet (Rest verfällt mit der Gebühr, höchstens n−1 $). Gebühr = Prozentsatz zum Zeitpunkt des Einstellens, kaufmännisch gerundet. Gutschrift immer aufs **Bankkonto** (online im Speicher, offline per DB).
- **Zurückziehen:** nur ohne aktive Auftragnehmer → volle Erstattung aufs Bankkonto (auch wenn bar bezahlt wurde – Festlegung, damit Offline-Erstattungen möglich sind).
- **Ablauf:** ohne Auftragnehmer → Erstattung (Status `expired`); mit Auftragnehmer → **Streitfall** (sonst könnte der Auftraggeber die Bestätigung aussitzen). Der Auftraggeber kann im Streitfall noch bestätigen.
- **Streitfall:** Auftraggeber oder aktiver Auftragnehmer meldet; Team entscheidet per Befehl.
- **Melden:** Knopf in der Detailansicht → Meldung an das Team (einmal je Charakter und Auftrag), Team online wird benachrichtigt.
- **Nachrichten:** anonyme Nachrichten zwischen Auftraggeber und aktiven Auftragnehmern (300 Zeichen, max. 200 je Auftrag), nur solange offen/Streitfall.
- **Genau-einmal-Abrechnung:** jede Auszahlung/Erstattung läuft in einer DB-Transaktion mit `FOR UPDATE`, setzt `escrow` bedingt (`WHERE escrow = alter Wert`) auf 0 und ist zusätzlich je Auftrag gegen parallele Aktionen gesperrt.

### Daten (V070)
`darknet_aliases`, `darknet_contracts` (Status `open, disputed, completed, cancelled, expired, paid, refunded, removed`), `darknet_contract_takers` (`active, withdrawn, paid`, `payout`), `darknet_contract_messages`, `darknet_contract_reports`. Nichts wird hart gelöscht.

### Events (Client → Server, alle mit Argumentprüfung und Ratenlimit)
`laptop_contracts_open`, `_detail(id)`, `_create(title, description, reward, hours, maxTakers, source)`, `_accept(id)`, `_withdraw(id)`, `_cancel(id)`, `_confirm(id)`, `_dispute(id)`, `_message(id, text)`, `_report(id, reason)`. Server → Client: `laptop_contracts_setData('data'|'detail', json)`.

### Einstellungen (Kategorie „Auftragsbrett“)
| Schlüssel | Standard |
|---|---|
| contracts.civilians | an |
| contracts.maxOpen | 3 |
| contracts.maxAccepted | 3 |
| contracts.minReward / maxReward | 500 $ / 1.000.000 $ |
| contracts.feePercent | 5 % |
| contracts.maxTakers | 3 |
| contracts.minHours / maxHours | 1 / 72 |
| contracts.postCooldownSeconds | 60 |

### Rechte und Befehle
- Recht `auftragsbrett.manage` (Standard ab Teamrang 3).
- `/auftrag <ID>` – Details mit echten Namen, Treuhand, Meldungen.
- `/auftrag <ID> auszahlen|erstatten|entfernen <Grund>` – Entscheidung (Admin-Log mit Vorher/Nachher); `entfernen` = Regelverstoß, Erstattung an den Auftraggeber.
- `/auftrag <ID> geprüft` – Meldungen ohne Maßnahme als erledigt markieren.
- `/auftragsmeldungen` – offene Meldungen und Streitfälle.

## 2. Hauseinbruch

Server `src/server/crime/burglary.ts`; Anbindung an `housing/houses.ts` über `setHouseBurglaryHooks` (wie `setHouseWarrantHooks`, das unverändert bleibt).

### Ablauf
1. **Werkzeug:** vorhandener Dietrich (Item 65) an der Haustür benutzen (1,5 m, Dimension 0, zu Fuß). Türen/Fesseln (`world/doors.ts`) haben weiter Vorrang; der Einbruch-Abfänger steht vor dem Fahrzeugdiebstahl (`interceptItemUse(..., first)`), liefert ohne Haus `false`.
2. **Aufbrechen:** Fortschrittsbalken (`startTimedUse`, E bricht ab), Erfolgschance; der Dietrich kann bei Erfolg/Fehlschlag kaputtgehen.
3. **Sicherheitsalarm** (seit 19.12.2026 erst nach erfolgreichem Aufbrechen, Text „Es wurde ein Sicherheitsalarm gemeldet“; ursprünglich beim Ansetzen, nach Verzögerung): Notruf „Stiller Alarm – Einbruch in Haus Nr. X“ in der LSPD-Leitstelle (mit Ort) und Hinweis an SAPD/FIB im Dienst; je Haus höchstens einmal in 10 Minuten.
4. **Erfolg:** Einbrecher kommt ins Haus (nur Wohnbereich). **Keller und Hauslager bleiben gesperrt** (`openHouseStorage` unverändert). Mit E an verschiedenen Stellen durchsuchen (Anzahl, Dauer, Mindestabstand, Zeitfenster).
5. **Beute:** feste NPC-Beute-Tabelle – Glas, Plastik, Eisen, Stahl (Rohstoff-Ankauf), Schwarzpulver (Munitionskäufer), selten Goldbarren/Wertpapiere (Hehler Gold-/Papierhandel) und mit Chance **Schwarzgeld** (CRIME2 `giveDirtyMoney`, Item 710 in 100-$-Bündeln). Nie Gegenstände aus Spielerbesitz. Volle Taschen → Fund verfällt, Durchsuchung zählt nicht.
6. **Eigentümer:** Mail „Bei dir wurde eingebrochen“ (kein Verlust). **Protokoll** `crime_burglaries` (Ergebnis, Beute).
7. **Verlassen:** durch die abgeschlossene Tür; der Einbruch endet, sobald der Einbrecher das Haus verlassen hat.

### Sperren
Haus-Cooldown und Spieler-Cooldown (ab erfolgreichem Aufbrechen; Fehlschläge dürfen sofort erneut versucht werden), Mindestanzahl SAPD im Dienst (Schnellmodus 0), nur Häuser mit Eigentümer offline bzw. unbewohnte Häuser (je Einstellung), kein Bewohner (Eigentümer/Mieter) online, niemand im Haus, kein Firmensitz (Fraktionsbasen sind keine Häuser), nicht das eigene Zuhause (Eigentum, Miete, Schlüssel), nur Zivilisten und Bad-Fraktionen, nicht tot/gefesselt, je Haus nur ein Einbrecher gleichzeitig.

### Polizei
SAPD/FIB im Dienst dürfen während eines laufenden Einbruchs das Haus betreten und auch danach wieder verlassen (Festlegung – sonst wäre der Einbrecher hinter der abgeschlossenen Tür unerreichbar). Keller/Lager nur weiter mit Durchsuchungsbeschluss.

### Einstellungen (Kategorie „Hauseinbruch“)
| Schlüssel | Standard | Schnellmodus |
|---|---|---|
| burglary.allowOwnedOffline / allowUnowned | an / an | |
| burglary.minSapdOnDuty | 2 | 0 |
| burglary.successPercent | 70 % | |
| burglary.lossOnFailPercent / lossOnSuccessPercent | 50 % / 10 % | |
| burglary.breakTime | 40 s | 10 s |
| burglary.houseCooldown | 120 min | 1 min |
| burglary.playerCooldown | 30 min | 30 s |
| burglary.searches | 4 | |
| burglary.searchTime | 8 s | 3 s |
| burglary.searchSpacing | 2 m | |
| burglary.lootMinutes | 10 min | |
| burglary.nothingPercent / rarePercent | 20 % / 3 % | |
| burglary.dirtyCashPercent, dirtyCashMin/Max | 25 %, 100–500 $ | |

Sperren und Einbruchsitzungen leben im Speicher (Neustart setzt sie zurück).

## 3. Offene Fragen an den Betreiber
- Zivilisten im Auftragsbrett standardmäßig **an** – so gewollt?
- Gebühr 5 % verlässt das Spiel (Geldsenke) – oder soll sie an eine Stelle (Staatskasse) gehen?
- Erstattungen immer aufs Bankkonto, auch bei Barzahlung – ok?
- Polizei darf während eines Einbruchs ohne Beschluss ins Haus (nicht in Keller/Lager) – ok?
- Beute-Tabelle (Rohstoffe, selten Gold/Wertpapiere, Schwarzgeld) und Mengen – passend?
- Eigene Wertgegenstand-Items (Schmuck, Uhren) für einen eigenen Hehler wären möglich, wurden mangels zugewiesener Item-ID-Spanne nicht angelegt.
