# DOJ – Justiz-Paket (Kaution, Anwaltszulassung, Durchsuchungsbeschlüsse)

Stand 13.12.2026 · Migration V068 · Code `src/server/justice/*`, UI `ui/src/components/window/laptopApps/JUSTICE.vue`.
Betreiberwunsch: zugänglich, kein Hardcore-RP, alle Zahlen live änderbar (/settings, Kategorie „Justiz“).

## Grundlagen aus dem Bestand
- DOJ = Fraktion 6 (`shared/fractions.ts`), Ränge 1–12 (Legal Clerk … Solicitor General, `interaction/documents.ts`).
- Gefängnis: `fraction/prison.ts` (`inPrison`, `prisonTime` in Sekunden, Entlassung in `prisonTick`). Admin-/Checkpoint-Knast (`admin/jail.ts`) sind **nicht** betroffen.
- Akte: `laptop/akte.ts` (Notiz `character_lspd_information.note` = Aktenvermerk), Haftbefehle `laptop/warrants.ts` (V049).
- Zahlungsauswahl `economy/payment.ts`, Fraktionskasse `fraction/core.ts fractionTransaction` (log_fraction_money).
- Einzelrechte `fraction/member-rights.ts` (Vergabe durch die Leitung im Fraktions-Laptop).
- Häuser/Lagerhallen: `housing/houses.ts`, `housing/storage.ts`; Kofferraum/Handschuhfach `vehicles/storage.ts`.
- Eine Polizei-„Ramm“-Mechanik für Häuser gab es im Bestand nicht; die FIB-Brechstange (Item 77, `fraction/szenario.ts`) bleibt unverändert.
- Gefängnisbesuche: keine Mechanik vorhanden → nicht gebaut.

## 1. Kaution
- **Festsetzen/Aufheben:** DOJ im Dienst mit Einzelrecht `setBail` (automatisch ab `doj.bailMinRank`, Standard 4 = Attorney).
- Nur für Häftlinge im Gefängnis (online oder offline), Resthaft ≥ `doj.bailMinRemainingMinutes` (Standard 5), Betrag 1 … `doj.bailMax` (Standard 100.000 $), Grund 3–500 Zeichen, **eine** offene Kaution je Häftling.
- **Bezahlen:** jeder Spieler im Laptop „Justiz“ › Kautionen; der Häftling selbst mit `/kaution`. Zahlungsauswahl Bar/Karte.
  Die Fortsetzung schließt die Kaution atomar (`WHERE status='open'`); scheitert das (zweiter Zahler, schon entlassen, aufgehoben) erstattet die Zahlungsauswahl automatisch.
- **Entlassung:** über die bestehende Logik – Resthaft 0 und `prisonTick` (online) bzw. `prisonTime = 0` in der DB (offline → Entlassung beim nächsten Einloggen). Die Resthaft verfällt.
- **Geld:** `doj.bailSharePercent` (Standard 100 %) an die DOJ-Kasse mit log_fraction_money, Rest verfällt.
- **Protokoll:** `justice_bails` (Festsetzer, Zahler, Zahlart, Anteil, Zeiten) + Aktenvermerk beim Festsetzen, Aufheben und Bezahlen.
- Wird ein Häftling anderweitig entlassen, verfällt die Kaution (`void`) beim nächsten Abruf.

## 2. Anwaltszulassung
- **Erteilen/Entziehen:** DOJ im Dienst mit Einzelrecht `lawyerLicense` (Standard Leitung, `doj.lawyerLicenseMinRank` = 10). Auch an Zivilisten. Befristung 0 (unbefristet) … `doj.lawyerLicenseMaxDays` (90). Eine gültige Zulassung je Charakter. Mail an den Betroffenen bei Erteilung und Entzug; Entzug beendet alle Mandate.
- **Anwaltsausweis – entfernt (15.12.2026, Betreiberentscheidung):** „Über die Justiz App brauch man nicht Anwaltsausweis zeigen können, es reicht wenn wir es in die Lizenzen mit rein nehmen“. Knopf in `JUSTICE.vue`, Ereignis `laptop_justice_showLicense` (Server `justice/app.ts`, Client-Weiterleitung `JUSTICE_ACTIONS`) und `showLawyerId`/`lawyerIdJson` (`justice/lawyers.ts`) sind entfernt; die Justiz-App verweist auf das X-Menü. Vorgezeigt wird nur noch über „Lizenzen zeigen“ (s. u.). Die optionalen `DutyID`-Beschriftungen bleiben im Ausweisfenster (ungenutzt, keine Wirkung).
- **Mandat:** Anwalt sucht einen Online-Spieler und fragt an (Ja/Nein-Fenster, 5 Min.). Nach Zustimmung `doj.mandateDays` (7) Tage Akteneinsicht: offene Straftaten, Haftzeit/Bußgeldsumme, Lizenzen/Sperren, aktive Haftbefehle, offene Kaution. **Nicht** sichtbar (Festlegung): interne Polizeinotiz, Fingerabdruck, Haus/Zugehörigkeit. Beide Seiten können das Mandat beenden.
- **Anwaltsliste:** für alle in Laptop › Justiz (Name, Zulassungsnr. `SA-00001`, Telefonnummer klickbar, online-Punkt). Zeigt nur gültige Zulassungen (SQL: nicht entzogen, nicht abgelaufen) mit „zugelassen bis …“ bzw. „unbefristet zugelassen“ (Prüfung 14.12.2026: unverändert korrekt).
- **Zulassung unter „Lizenzen“ (14.12.2026, Betreiberwunsch; seit 15.12.2026 einziger Nachweis):** Die Zulassung erscheint überall, wo Lizenzen angezeigt werden (Prüfung 15.12.2026: `interaction/documents.ts licensesJson` liefert `lawyer`/`lawyerUntil` aus `cachedLawyerLicense` mit Ablaufprüfung, `Licenses.vue` zeigt die Gültigkeit – Test `tests/justice.test.ts`). Die Erteilungsmail verweist darauf:
  - *Lizenzen-Dokument* (Inventar/X-Menü „Lizenzen zeigen“, `Licenses.vue`): Eintrag „Anwalt“ neben dem Jagdschein – „Gültig bis TT.MM.JJJJ“, „Gültig (unbefristet)“ oder „-“. Im Zivildienst (Tarndaten) immer „-“; im Staatsdienst wie die übrigen Lizenzen echt (Name „Unbekannt“). Beide Designs (keine neue CSS-Farbe).
  - *Akte* (alle Fraktions-Laptops über `AKTE.vue`): Lizenzeintrag ID 10 „Anwaltszulassung“, „Vorhanden (bis TT.MM.JJJJ HH:MM)“ bzw. „Vorhanden (unbefristet)“. Keine Knöpfe; Entziehen/Sperren/Ausstellen mit ID 10 lehnt der Server ab („Ungültige Lizenz-ID!“) – verwaltet wird nur über das DOJ.
  - *Mandantenakte* (Justiz): Chip „Anwaltszulassung (bis …)“.
  - Technik: `justice/lawyer-registry.ts` hält die gültigen Zulassungen je characterId im Speicher (Start: Laden aus `justice_lawyer_licenses`; Erteilen/Entziehen und jede Abfrage `activeLicenseOf` aktualisieren; Ablauf wird beim Lesen geprüft, kein Tick). Keine Migration.

## 3. Durchsuchungsbeschlüsse (Haus, Fahrzeug, Lagerhalle)
- **Beantragen:** SAPD/FIB im Dienst ab `doj.searchRequestMinRank` (0): Ziel (Haus-Nr., Kennzeichen, Lagerhallen-Nr.; serverseitig geprüft), Begründung 10–1000 Zeichen. Ein offener/gültiger Beschluss je Ziel.
- **Entscheiden:** DOJ im Dienst mit Einzelrecht `approveSearch` (ab `doj.searchApproveMinRank` = 6). Ablehnung mit Begründung. Offene Anträge verfallen nach `doj.searchPendingHours` (24).
- **Gültigkeit:** `doj.searchWarrantMinutes` (120; Schnellmodus 10 Min.).
- **Wirkung** (nur SAPD/FIB im Dienst, solange gültig):
  - Haus: abgeschlossenes Haus/Keller betreten und verlassen, Hauslager im Keller öffnen.
  - Lagerhalle: abgeschlossene Halle betreten/verlassen (Lager in der Halle ist wie im Bestand offen).
  - Fahrzeug: `/beschluss` am Fahrzeug (3,5 m, gleiche Dimension) entriegelt und öffnet den Kofferraum; Handschuhfach durch Einsteigen. Nach `doj.searchVehicleRelockMinutes` (10) wird wieder verriegelt.
  - Beschlagnahme: Gegenstände ins eigene Inventar nehmen und wie gewohnt in Asservatenkammer/Fraktionslager einlagern (vorhandene Mechanik).
- Ohne Beschluss bleibt das Verhalten unverändert. MLO-Häuser (ohne Teleport-Innenraum) haben keine Tür-Logik im Haussystem → nicht abgedeckt.
- **Protokoll:** `justice_search_log` (Betreten, Öffnen, jede Entnahme mit Gegenstand/Menge/Quelle, wer, wann) – einsehbar für SAPD/FIB/DOJ im Dienst. Eigentümer bekommt Mail beim ersten Zugriff und nach Ablauf eine Aufstellung aller Entnahmen (nur wenn tatsächlich durchsucht wurde).

## Daten (V068, nur neue Tabellen)
`justice_bails`, `justice_lawyer_licenses`, `justice_mandates`, `justice_search_warrants`, `justice_search_log`.

## Events (Client → Server, alle mit Argumentprüfung und Ratenlimit)
`laptop_justice_open|bails|prisoners|setBail|cancelBail|payBail|searchPerson|searchOnline|licenses|grantLicense|revokeLicense|requestMandate|endMandate|clientFile|warrants|requestWarrant|decideWarrant|warrantLog`, `yesNo_lawyerMandate` (nur nach Anfrage). Antwort: `laptop_justice_setData(win, json)`. (`showLicense` am 15.12.2026 entfernt.)
Hooks: `hooks.itemMoved` (neu, nach jedem erfolgreichen Verschieben), Setter `setHouseWarrantHooks` / `setStorageWarrantHooks`.

## Befehle
`/kaution` (Häftling bezahlt eigene Kaution), `/beschluss` (Polizei öffnet Fahrzeug mit Beschluss).

## Offene Fragen an den Betreiber
- Mindestränge (Kaution 4, Beschluss 6, Zulassung 10), Kautionshöchstbetrag 100.000 $, Anteil DOJ-Kasse 100 %.
- Sollen Anwälte zusätzlich das Aktenarchiv (letzter Monat) sehen?
- Gefängnisbesuch durch Anwälte (bräuchte eine neue Besuchsmechanik).
- Durchsuchung von Firmen-/Fraktionsfahrzeugen und Firmenhäusern ist möglich, es gibt dort aber keinen Mail-Empfänger.
