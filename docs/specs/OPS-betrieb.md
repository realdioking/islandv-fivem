# OPS – Betriebs-Paket (Fehlertelemetrie, Tagesbericht Wirtschaft, Support-Kontext)

Stand 13.12.2026 (Betreiberwunsch, Migration V066). Code: `src/server/ops/` (`client-errors.ts`, `economy-report.ts`,
`support-context.ts`, `last-death.ts`, `index.ts`), gemeinsame Logik `src/shared/error-telemetry.ts`, Client
`src/client/modules/ops.ts` (+ Sink in `src/client/core/events.ts`), Oberfläche `src/ui-bridge/error-report.ts`
(in `mp-shim.js` gebündelt) und `Vue.config.errorHandler` in `ui/src/main.js`, Ticketansicht `SUPPORT.vue`.
Tests: `tests/ops.test.ts`, `tests/client/ops-errors.test.ts`.

Status: Code implementiert, Syntax geprüft, Tests erfolgreich. **Ingame nicht getestet.**

## 1. Fehlertelemetrie Client/Oberfläche

### Erfassung
| Quelle | Wie |
|---|---|
| Client-Events | `core/events.ts onEvent` fängt Fehler (wie bisher Konsole) und gibt sie an `reportClientError` |
| Eigene Fehlerbehandlung in Modulen | `reportClientError(origin, err)` – bisher eingebaut in `skin.ts` (Warteschlange) und `cpjail.ts` (Start) |
| Oberfläche | `window.onerror` (ohne reine Bild-/Sound-Ladefehler), `unhandledrejection`, `Vue.config.errorHandler` über `window.ivReportError` |

Nicht erfasst: Fehler, die FiveM selbst in `setTick`/`setInterval`-Rückrufen abfängt und nur in F8 ausgibt (kein globaler
Haken im Client-V8). Module können sie über `reportClientError` melden.

### Bündelung und Datenschutz
- Gleiche Fehler (Fingerabdruck = Quelle + vereinheitlichte Meldung ohne Zahlen/Anführungen + oberste Stack-Zeile ohne
  Zeilen/Spalten) werden mit Zähler zusammengefasst. Puffer höchstens 20 Fehlerarten, Überlauf nur gezählt.
- Oberfläche sendet höchstens alle 5 s (`ui_errorReport`), Client höchstens alle 10 s (`ops_clientErrors`); Zeitgeber
  laufen nur, solange etwas im Puffer liegt.
- Grenzen: Meldung 300, Stack 1500, Herkunft 80, Fenster 40, Version 32 Zeichen; Meldung insgesamt 48 000 Zeichen.
- Bereinigung auf Client **und** Server: Steuerzeichen/Farbcodes, Discord-Webhook-URLs, `password=/token:/secret…`,
  `Bearer …`, Zugangsdaten in URLs, Zeichenketten ab 32 Zeichen (Tokens, Hashes) werden ersetzt.
- Mitgeschickt: Herkunft, offenes Fenster, Ressourcen-Version. Account/Charakter setzt **der Server** (nie vom Client).

### Server
- Event `ops_clientErrors` (auch vor dem Login, damit Login-Fehler sichtbar werden), allgemeines Event-Ratenlimit plus
  eigener Mindestabstand je Spieler (`ops.errorReportMinSeconds`).
- Speicher: Stundenzähler je Fehlerart (72 h), betroffene Accounts (max. 200 je Art), letzte 5 Fehler je Account
  (für den Support-Kontext), höchstens 1000 Fehlerarten (älteste zuletzt gesehene fällt raus).
- Konsole über eigenen Logger `client-errors`: Warnung bei neuer Fehlerart, sonst Debug. Bewusst kein `console.error`,
  damit die Fehler-Spitzen-Warnung des Monitorings nur Serverfehler zählt.
- Tabelle `log_client_error` (eine Zeile je Fehlerart und Stunde, Zähler addiert), alle 60 s gesammelt geschrieben
  (Stapel à 50 Zeilen), beim geplanten Neustart noch einmal. Schreibfehler: Zähler bleiben im Speicher (nächster Versuch).
  Aufbewahrung über `core/log-retention.ts` (Kategorie „feature“, Standard 7 Tage).
- Discord: neue Fehlerart einmal je `ops.errorAlertHours`, insgesamt höchstens `ops.errorAlertsPerHour` je Stunde,
  gesammelt alle 10 s (≤ 10 Embeds je Nachricht). URL **nur per Convar**: `islandv_webhook_errors`, sonst
  `islandv_webhook_monitoring`, sonst `islandv_webhook_admin`.
- `/fehler [Stunden 1–72]` (Standard 24): häufigste 8 Fehler mit Kennung, Zähler, Accounts, Fenster, zuletzt gesehen;
  Quelle Datenbank (stundengenau, über Neustarts), ohne Datenbank Speicher seit Serverstart.
  `/fehler info <Kennung>`: Meldung, Herkunft, Fenster, Version, zuletzt betroffener Spieler, Stack (Speicher).

## 2. Tagesbericht Wirtschaft
- Planer im 60-s-Takt (misst nebenbei den Spieler-Höchststand); fällig ab `ops.economyReportHour:Minute` (Serverzeit),
  einmal je Tag; verpasste Uhrzeit (Neustart) wird am selben Tag nachgeholt. Fehler → nächster Versuch nach 15 min.
- Kennzahlen: Geldmenge Bar + Bank (`characters`), Fraktionskassen (`fraction.money`), Firmenkassen (`business.money`);
  Veränderung zum letzten **Tages**bericht eines früheren Tages (absolut und %); Buchungen 24 h aus `log_money`
  (Zu-/Abgänge, größte Ein-/Ausgänge nach Buchungstext – bei Bankbuchungen ohne den vorangestellten „Name(Account)“,
  Zahlen als `#` zusammengefasst); Fraktions-/Firmenkassen 24 h (Summen aus `log_fraction_money`/`log_business_money`);
  größte Netto-Zuwächse und -Abflüsse je Charakter, Markierung „[auffällig]“ und Anzahl ab `ops.economyAnomaly` $;
  Spieler online, Höchststand seit letztem Tagesbericht, Accounts mit Login in 24 h (`log_login`), Charaktere gesamt.
- Hinweise zur Aussagekraft: Umbuchungen Bar ↔ Bank erscheinen bei den Quellen auf beiden Seiten (netto je Charakter 0).
  `log_company_money` hat keine Datumsspalte und bleibt außen vor. Fraktionsbuchungen ohne Log (`fractionBankTransaction`)
  fehlen in den Kassen-Summen, sind aber in der Geldmenge enthalten.
- Nur lesende Abfragen auf Bestandstabellen; Zeitfenster über Datumsindizes (V047 `log_money(date)`, V066 neu:
  `log_fraction_money(date)`, `log_business_money(dateTime)`, `log_login(time)`). Summen über `characters`/`fraction`/
  `business` lesen die ganze Tabelle – nur einmal täglich bzw. auf Befehl.
- Schnappschuss `economy_snapshot` (je Tag und Art `daily`/`manual` eine Zeile; manueller Bericht desselben Tages
  überschreibt den vorigen manuellen) inkl. vollständigem Bericht als JSON.
- Ausgabe: Tagesbericht an Discord (Convar `islandv_webhook_economy`, sonst `islandv_webhook_admin`; abschaltbar).
  `/wirtschaft` zeigt den letzten gespeicherten Bericht ingame, `/wirtschaft neu` erstellt einen manuellen Bericht
  (nur ingame, Admin-Log-Eintrag).

## 3. Support-Kontext an Tickets
- Bei `/support` (neues Ticket **und** Nachricht an ein offenes Ticket) über einen Haken in `laptop/tickets.ts`
  (`setSupportContextHook`) – ohne OPS bleibt das Ticketsystem unverändert.
- Inhalt (alles serverseitig): Uhrzeit, Position, Dimension, Fahrzeug (Name/Kennzeichen/ID, Fahrer/Mitfahrer),
  Gesundheit/Weste, tot, Bargeld/Bank, letzte Todesursache (Waffe, Täter; Speicher seit Serverstart), letzte 5 Fehler
  aus Punkt 1, Spieler in der Nähe (Charaktername, Account, Abstand; **nur gleiche Dimension**, Umkreis
  `ops.supportNearbyRadius`, max. 15).
- Gebiet und Straße fragt der Server einmal beim Client ab (`ops_supportLocation` → `ops_supportLocationReply`, nur mit
  Erwartung binnen 10 s, bereinigt/gekürzt); Anzeige „laut Client“, die Koordinaten bleiben maßgeblich.
- Speicherung `support_ticket_context` (eine Zeile je Ticket, letzte Anfrage gewinnt, JSON ≤ 8000 Zeichen – bei
  Überlänge werden erst Fehler, dann entfernteste Spieler gekürzt). Anzeige in der Ticketansicht des Support-Laptops
  (aufklappbar „Kontext bei der Anfrage“) für alle mit Recht `support.use`.

## 4. Events
| Event | Richtung | Prüfung |
|---|---|---|
| `ui_errorReport` | UI → Client (lokal) | Client prüft/bereinigt erneut |
| `ops_clientErrors` | Client → Server | Text ≤ 48 000, JSON geprüft, Ratenlimit, ohne Login erlaubt |
| `ops_supportLocation` | Server → Client | – |
| `ops_supportLocationReply` | Client → Server | nur mit Erwartung (10 s), Texte ≤ 200 → bereinigt 60/80 |

## 5. Einstellungen (/settings, Kategorie „Betrieb“)
| Schlüssel | Standard | Bedeutung |
|---|---|---|
| `ops.errorReportMinSeconds` | 8 | Mindestabstand je Spieler für Fehlermeldungen (s) |
| `ops.errorAlertHours` | 24 | Discord je Fehlerart höchstens alle … Stunden |
| `ops.errorAlertsPerHour` | 20 | Discord-Meldungen insgesamt je Stunde |
| `ops.errorAlerts` | an | neue Fehlerarten an Discord |
| `ops.errorDb` | an | Fehlerzähler in `log_client_error` speichern |
| `ops.economyReport` | an | Tagesbericht erstellen |
| `ops.economyReportHour` / `Minute` | 6 / 0 | Uhrzeit (Serverzeit) |
| `ops.economyAnomaly` | 250 000 | „auffällig“ ab Netto-Zuwachs je Charakter in 24 h ($) |
| `ops.economyTop` | 5 | Einträge je Liste |
| `ops.economyWebhook` | an | Tagesbericht an Discord |
| `ops.supportContext` | an | Kontext an Tickets anhängen |
| `ops.supportNearbyRadius` | 35 | Umkreis „Spieler in der Nähe“ (m) |

## 6. Rechte (/rechte, Kategorie „Betrieb“)
| Recht | Standard | Wirkung |
|---|---|---|
| `betrieb.clientErrors` | ab Rang 6 | `/fehler` |
| `betrieb.economyReport` | ab Rang 8 (Projektleitung) | `/wirtschaft`, `/wirtschaft neu` |

Support-Kontext: bestehendes Recht `support.use` (Ticketansicht).

## 7. Daten (Migration V066, rein additiv)
`log_client_error` (PK fingerprint+hour, Index hour), `economy_snapshot` (UNIQUE day+kind, Index created_at),
`support_ticket_context` (PK ticket_id); Datumsindizes auf `log_fraction_money`, `log_business_money`, `log_login`
(nur wenn Tabelle/Spalte vorhanden). Hinweis: Das Anlegen der Indizes auf großen Log-Tabellen kann beim ersten Start
etwas dauern.

## 8. Offene Fragen an den Betreiber
1. Standard-Uhrzeit 06:00 und Schwelle 250 000 $ für „auffällig“ passend?
2. `/fehler` ab Rang 6 (wie `/monitor`) oder schon für Supporter?
3. Soll der manuelle Bericht (`/wirtschaft neu`) zusätzlich an Discord gehen?
4. Eigene Discord-Kanäle: `islandv_webhook_errors` und `islandv_webhook_economy` in `secrets.cfg` eintragen (sonst
   landen beide im Admin-Kanal).
