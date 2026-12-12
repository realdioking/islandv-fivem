# IslandV – Roadmap nach der Migration (Wunschliste 12.12.2026)

Stand: 12.12.2026. Grundlage: Wunschliste des Betreibers, drei Analysen (Known-Issues-Triage, Code-Audit, Abgleich Wunsch ↔ Bestand).
Betreiberentscheidungen: Geld kaufmännisch runden · UI Neu/Alt pro Spieler wählbar (Server-Standard) · Anti-Cheat-Stufenmodell ohne Auto-Bann · Sicherheit zuerst.

Status-Begriffe wie in CLAUDE.md: analysiert · implementiert · Tests erfolgreich · ingame getestet · abgenommen.

## Antwort auf „Ist das Projekt sauber strukturiert, ohne Funktionen zu verlieren?“

**Ja, überwiegend.** 250 TS-Dateien / 41.000 Zeilen in klaren Fachmodulen, gemeinsamer Kern (`core/`), nur 3× `any`, 800 Tests, 716/716 Server-Events und 97/97 Befehle abgedeckt, keine Platzhalter oder Stubs. Kein Hinweis auf verlorene Funktionen.
Schwächen (werden in Phase 1c behoben, ohne Verhalten zu ändern):

| Schwäche | Umfang |
|---|---|
| Kleinst-Helfer mehrfach kopiert | Abstand 14×, Cent-Rundung 34×, DB-Parser 15× |
| Fraktions-IDs als nackte Zahlen | ~200 Vergleiche in 33 Dateien, Staatsfraktions-Liste 7× kopiert |
| Geld als Gleitkommazahl | `+=` ohne Rundung, Drift möglich; 35 Geldspalten `double(12,2)` |
| Fraktionsgeld-Buchung doppelt | `fraction/core.ts` und `fraction/bank.ts` |
| 1 Import-Zyklus | fraction/bank → fraction/core → housing/houses → vehicles/garage |
| Sehr lange Funktionen | `registerBuildCommands` 388, `initKeybinds` 364, `createStateApp` 312 Zeilen |
| Permanente Client-Ticks | `controls.ts` (Schleife über alle Spieler pro Frame), `vehicles.ts` |
| Charakter-Vollspeicherung alle 10 s ohne Änderungsprüfung | PERF-02 |
| Testlücken | Admin-Befehle, `laptop/state-app`, `laptop/staff`, 37 von 42 Client-Modulen |
| UI-Stack veraltet | Vue 2 + webpack 4; ~5.200 harte Farbwerte, kaum CSS-Variablen |

## Phase 1 – Sicherheit und Fundament

### 1a Known Issues – ✅ erledigt 12.12.2026
- GOV/Army: Häftlingsliste und Feldmedic im Laptop (BUG-04) · `/createdv`, `/refreshvehicles` (ADM-01) · RapidAPI-Schlüssel entfernt, alte Bundles werden aufgeräumt (SEC-08/BUG-12) · Rathaus-Kündigung beendet Job (SEC-55) · Tankmeldung Jobfahrzeug (OPEN-E1).
- Passwort nur scrypt (SEC-09, ADR-018) · Payday korrigiert (OPEN-W2/E9) · Backup-Aufbewahrung (OPEN-C4) · Admin-Log ohne Ausnahmen (SEC-19) · Hände hoch (BUG-21) · Creator Frauenlisten (BUG-15) · teamVer/frakVer beim Login (OPEN-08) · Ping-Meldung (BUG-08) · Freeze/Radar (BUG-09) · Kartenlücken (BUG-145).
- Doku: doppelte IDs umbenannt (OPEN-W5, OPEN-E14, SEC-99), ~25 im Port erledigte Einträge markiert.
- LSC-Laptop (BUG-03) geschlossen: LSC ist ein Business, keine Fraktion (Betreiber).

### 1b Anti-Cheat (Stufenmodell, kein Auto-Bann) – Teil 1 ✅ 12.12.2026
Umgesetzt (`src/server/anticheat/`, Tests `anticheat.test.ts`, ADR-019):
- **Bewegung** (jede Sekunde, serverseitig): Teleport zu Fuß/im Fahrzeug (Luftfahrzeuge mit höherer Grenze), Speedhack (3 Messungen in Folge, Sturz ausgenommen), Noclip (Ortsänderung ohne Eigengeschwindigkeit), Leben/Weste über Maximum, Godmode-Flag. Freigaben: Server-Teleport/Dimensionswechsel/Modellwechsel/Einsetzen ins Fahrzeug (5 s), Fahrzeug-/Dimensionswechsel zwischen zwei Messungen, angehängt (getragen/abgeführt), Admindienst, Noclip, tot, Intro/Creator.
- **Kampf**: verbotene Waffe, Munitions-Manipulation, Treffer mit nicht besessener Waffe, unplausible Trefferdistanz, Aimbot-Muster (3 Fernziele in 2 s), Explosionen ohne passende Waffe (Halloween-Event gibt frei).
- **Stufen**: Verdacht → `ac_detection` + `log_anticheat` + Team-Meldung (gedrosselt). Bestätigt (15-min-Fenster, Punkte leicht 1/stark 2/eindeutig 3, Schwelle 3, auf Bewährung 2) → Checkpoint-Prison 30/60/120/240 Checkpoints (Runden), Bewährung 7 Tage je Verstoß, Rückbuchung des Geldgewinns seit dem ersten Verdacht, Discord-Webhook. Bann nur manuell. Alle bisherigen Auto-Banns (verbotene Waffe, Munition, CPP zu schnell) und der Flyhack-Kick laufen jetzt über das Stufenmodell.
- **Checkpoint-Prison ausbruchsicher**: enger Bereich um die Strecke, eigene Dimension, kein Fahrzeug – sonst sofort zurück; zu schnell = Fortschritt zurück + eindeutige Erkennung; bleibt über Relog bestehen (DB).
- **Befehle**: `/acinfo` (Level 3+, Akte und letzte Erkennungen), `/acpardon` (Level 6+, Akte zurücksetzen, geloggt).

Teil 2 – ✅ 12.12.2026 (Tests `anticheat.test.ts` 21, V017):
- ✅ Waffen-/Inventarsperre im Admin-Knast und Checkpoint-Prison (unbewaffnet, kein Inventar/Item-Nutzen; Waffen bleiben im Besitz).
- ✅ Godmode über Schaden: sinken Leben+Weste 2 s nach einem Treffer nicht (mind. 60 Schaden, < 10 % Verlust), zählt das; 4× in 60 s → starker Verdacht. Ausnahmen: Admindienst, tot, Paintball, Heilung/Weste durch den Server.
- ✅ Kopfschuss-Quote: je 25 Schusswaffen-Treffer auf Spieler (10 min) ab 60 % Kopf leichter, ab 80 % starker Verdacht. `hitComponent` 20 = Kopf – **ingame gegenprüfen**.
- ✅ Wirtschaft: Netto-Geldzugang ≥ $250.000 bzw. ≥ 1.000 Items in 10 min → nur Hinweis ans Team (Stufe „info“, nie Strafe).
- ✅ `/acrelease` (Rang 6, letzte Auto-Strafe aufheben: Verstoß −1, Bewährung endet, Rückbuchung erstattet, Prison beendet), `/acnote` (Rang 3, Einspruchsvermerk, in `/acinfo` sichtbar), `/acset` (Rang 8, 14 Schwellen mit Grenzen, Tabelle `ac_settings`). Grafisches Anti-Cheat-Panel ✅ 12.12.2026 im Support-Laptop: Akte im Spielerfenster (Verstöße, Bewährung, Vermerk, Rückbuchung, letzte 10 Erkennungen; ab acinfo), Knöpfe Vermerk / Strafe aufheben / Akte zurücksetzen (Bestätigung per zweitem Klick), Reiter „Anti-Cheat“ mit allen 14 Schwellen (ansehen ab acinfo, ändern mit acset). Befehle und Laptop nutzen dieselben Funktionen in `anticheat/index.ts`.
- Feinabstimmung der Schwellen nach den ersten Live-Tagen (`/acinfo`, Tabelle `ac_detection`).

### 1c Admin-Abuse-Logging und Rechte
- ✅ 12.12.2026 umgesetzt (ADR-021, V016, Tests `admin-rights.test.ts`, `rights-catalogue.test.ts`): 136 benannte Rechte (104 Prüfstellen in 32 Dateien + 40 Bau-Befehle), Rechte-Panel `/rechte` (Rang 8), Zusatzrollen Eventverwaltung/Gamedesign (dazu Team-/Fraktionsverwaltung), strukturiertes Admin-Log + Webhook `admin`, `/warn` `/warns` `/unwarn` `/tban`, `/unban` hebt auch Zeitbann auf. Tabelle heißt `admin_rank_rights`.
  - Bewusst unverändert (schließen Rang 8 bisher aus, als Recht wäre das eine Verhaltensänderung): `/showmsg`, `/refreshveh`, `/nuke`, `/getteam`, `/addjobspot` – nur exakt Rang 7.
  - ✅ Refactoring ohne Verhaltensänderung (12.12.2026, Test `shared-helpers.test.ts`): `shared/math.ts` (`distance3`, `round2` – ersetzt 46 kopierte Helfer und 30 Inline-Rundungen), `server/core/db-values.ts` (`dbNum`, `dbBool`), `shared/fractions.ts` (`Fraction.SAPD` … statt Zahlen in 117 Vergleichen, Listen `STATE_FRACTIONS` usw. statt 20 kopierter Listen), Fraktionsgeld über eine Buchungsstelle (`fraction/bank.ts`), Import-Zyklen aufgelöst (`vehicles/loading.ts`, `refreshInventory` in `inventory/view.ts`; übrig nur ein reiner Typ-Import character ↔ character-weapons).
  - Bewusst nicht vereinheitlicht: Parser mit abweichendem Verhalten (`Number(v ?? 0)` liefert NaN bei Text, `num` in character.ts behandelt '' als leer) – Vereinheitlichung wäre eine Verhaltensänderung.
  - **Erledigt in Phase 3:** Warn-/Log-Ansicht im Support-Laptop (Spielerfenster), Geld ohne Nachkomma. **Offen:** lange Funktionen, Client-Ticks, PERF-02 (Phase 4 bzw. bei der jeweiligen Überarbeitung).
- Jede Admin-Handlung mit Ziel, Ort, Vorher/Nachher-Wert in `log_admin` (strukturierte Spalten), Discord-Webhook `admin`. Ausnahme-Accounts (SEC-19) nur nach deiner Zustimmung entfernen.
- **Rechte-Panel**: Rechte pro Adminrang in der DB (`admin_rank_permissions`), Projektleiter (Rang 8) setzt Häkchen ingame; alle `adminLevel(p) < N`-Prüfungen laufen über benannte Rechte mit den heutigen Werten als Standard (kein Verhaltenswechsel bis du etwas änderst).
- Zusatzrollen vergebbar: **Eventverwaltung**, **Gamedesign**, **Fraktionsverwaltung** (je eigener Rechtesatz).
- Warn-System (Tabelle, Befehl, Laptop), Zeitbann (Ablaufdatum) für manuelle Bans.
- Refactoring ohne Verhaltensänderung: `shared/money.ts`, `enum Fraction`, gemeinsame Helfer, Import-Zyklus, Fraktionsgeld einmal buchen.

## Phase 2 – Testserver-Modus
- ✅ 12.12.2026 umgesetzt (`core/tuning.ts`, Test `quicktest.test.ts`): Schalter `islandv_quicktest true` – wirkt **nur zusammen mit** `islandv_testserver true`, damit der Live-Server nie kurze Timer bekommt. Beim Start steht die komplette Liste „live → test“ im Log. Ohne Schalter exakt die bisherigen Werte.
  - Mindestanzahlen aus: Ladenraub (SAPD 6), LSPD-Lager (10), Asservatenkammer (16), Szenario-`minOnline`, Gangwar (1 je Seite).
  - Verkürzt: Ladenraub-Sperre 2 h → 2 min, Gangwar 180 → 2 min, Szenario-Cooldown → 2 min, Labor (Takt 10 s, Aufbrechen 30 s, Schutz 24 h → 2 min), Waffenherstellung 3–20 h → 1 min, Weed 8 h → 4 min, Camper-Takt 10 s, Payday 60 → 2 min, Tod 6/16 min → 30/90 s, Farming-Verarbeitung → 5 s.
  - Bewusst nicht verkürzt: Essen/Trinken-Cooldowns (Hunger ist auf dem Testserver ohnehin aus), Ablaufzeiten von Menüs/Angeboten, Backups.
  - Aktivieren (Testserver-`server.cfg`, Änderung durch dich): `setr islandv_testserver true` und `setr islandv_quicktest true`.

Ursprünglicher Plan:
- `islandv_debug true`: Mindestspieler-/Mindestbeamten-Grenzen aus (Ladenraub 6, LSPD-Lager 10, Asservatenkammer 16, Szenario `minOnline`, Gangwar), lange Timer/Cooldowns auf Sekunden (Weed 8 h, Labor, Waffenherstellung 3–20 h, Payday, Gangwar 180 min, Szenario 8 h, Tod 6/16 min …). Zentral in `core/tuning.ts`, damit nichts übersehen wird; im Live-Modus exakt die heutigen Werte.

## Phase 2b – Balancing-System (Vorschlag 12.12.2026, Reihenfolge vorläufig)
- ✅ 12.12.2026 umgesetzt (`server/balance`, `client/modules/balance.ts`, `BalancePanel.vue`, V018, Test `balance.test.ts`):
  - `/balance` öffnet das Panel (Recht `balance.open`, Rang 7 oder Rolle Gamedesign); Ändern: `balance.weapons` / `balance.vehicles` (Rang 8 oder Gamedesign).
  - Waffen: Schadensfaktor je Waffe (0–3), ohne Eintrag weiter 0,35 (Bodyshot). Wirkt beim nächsten Treffer.
  - Fahrzeuge: 10 freigegebene Handling-Felder je Modell mit Grenzen; Fahrer bekommen die Werte beim Einsteigen und bei Änderung sofort. Leer = Fahrzeug-Standard.
  - Verlauf `balance_history`, Admin-Log mit Vorher/Nachher, `/balanceundo` bzw. Button „Rückgängig“.

Ursprünglicher Vorschlag:
- **Waffen**: Tabelle `weapon_balance` (Schadensfaktor je Waffe, optional Reichweitenabfall/Westenfaktor); der Server berechnet den Schaden schon selbst → sofort wirksam, kein Neustart. Standard ohne Eintrag: heutige 35 %.
- **Fahrzeuge**: Tabelle `vehicle_handling` (Abweichungen je Modell: Beschleunigung, Höchstgeschwindigkeit, Grip, Bremse …); Server hängt die Werte per State Bag ans Fahrzeug, jeder Client wendet sie an (`SetVehicleHandlingFloat`), auch auf fahrende Fahrzeuge; LSC-Tuning rechnet obendrauf. Anti-Cheat prüft danach Höchstgeschwindigkeit je Modell.
- Balancing-Panel mit eigenem Recht (Standard Rang 8 + Rolle Gamedesign), jede Änderung mit Vorher/Nachher im Admin-Log, gespeicherte Stände zum Zurückrollen.

## Phase 3 – Gameplay
- **Geld ohne Nachkomma**: Migration der 35 Geldspalten (kaufmännisch gerundet, vorher Backup), Server-Rundungsregeln, UI-Formatierung.
  - ✅ 12.12.2026 umgesetzt (V019, `roundMoney` in `shared/math.ts`, `$money` in der UI, ADR-023). 44 Spalten → BIGINT (Kontostände, Beträge, Festpreise, Ladenpreise, Logs). Bewusst mit Cent: Sätze, die mit Mengen multipliziert werden (Farming-Verkauf je Paket, KFZ-Steuer je Fahrzeug, Literpreis) – das Ergebnis wird gerundet. Vollbackup `…_vor-migration.sql` vor V019 automatisch, ohne Backup läuft V019 nicht. Probelauf auf einer Kopie der Server-DB erfolgreich.
- **Wirtschaft**: Farming schneller, Verarbeitung länger (nur online, wie heute), Point-to-Point-Farming mit sichtbaren Punkten im Radius, Skill-System (3 Stufen, +10 %/+20 %, nur ein Farmjob – neuer Skill ersetzt alten), Anzeige in der Profil-App, Feld-Notify (illegal: „Du merkst hier etwas komisches.“, Beamte im Dienst ohne Notify), Blips für legale Routen (gebündelt, je Route eigene Farbe). Danach Balance-Durchlauf mit Rechnung €/Stunde je Route.
  - ✅ 12.12.2026 Teil 1 (`economy/farming-routes.ts`): sichtbare Punkte (Bodenmarker je legalem Feldpunkt, ab 30 m), Blips für legale Routen (Feld → Verarbeiter → Käufer, Feldpunkte gebündelt, je Route eigene Farbe; Wein, Orangen, Dreck), Hinweis „Du merkst hier etwas komisches.“ beim Betreten illegaler Felder (Kokablätter 59, Ephedra 207 – feste Liste, weil item_list kein Illegal-Kennzeichen hat), Beamte im Dienst ohne Hinweis. Illegale Felder ohne Marker/Blips.
  - ✅ 12.12.2026 Teil 2 (Betreiber: „schneller farmen, langsamer verarbeiten, Verarbeiten nur online“, Werte nach Analyse, ADR-025):
    - Ernte-Takt 1,5× schneller (z. B. 6 s → 4 s), Verarbeitung 1,5× länger, läuft weiter nur für Spieler online. Faktoren zentral in `economy/farming.ts`, DB-Zeiten unverändert.
    - Dreck 5,40 $ → 3,60 $ (V021): Dreck wird ohne Verarbeiter verkauft, sonst wären es +50 % Geld (14.580 $/h).
    - Skill (`economy/farming-skill.ts`, V021 `character_farming_skill`, Anzeige in der Profil-App): Stufe 2 ab 2.000 Ernten (+10 %), Stufe 3 ab 6.000 (+20 %). Bonus auf Ernte und auf die Verarbeitung des eigenen Skill-Rohstoffs. Woanders farmen: alter Skill fällt auf den Anfang seiner Stufe zurück (Stufe 2 mit 4.000 → 2.000) und bleibt, bis die neue Farm Stufe 2 erreicht – dann ersetzt sie ihn. Stufe 1 wird sofort ersetzt.
    - Rechnung je Route (1 Spieler, Stufe 1 / Stufe 3): Wein vorher ≈ 6.840 $/h → jetzt ≈ 4.560 / 5.470 $/h (14→2 alle 120 s, Rohstoff für 1 h Verarbeitung in ≈ 6 min geerntet, Verarbeiter fasst ≈ 6 h); Orangen ≈ 5.120 → 3.410 / 4.100 $/h (12→2 alle 135 s); Dreck ≈ 9.720 → 9.720 / 11.660 $/h (aktiv, begrenzt durch Tasche/Fahrten). Verarbeitung läuft nebenbei, solange man online ist – Ernten und Verarbeiten lassen sich kombinieren.
- **Welt**: Open-World-NPCs und Verkehr, Wanted-Sterne aus, eigene NPCs wehren sich und sind nicht eingefroren, unbegrenzte Ausdauer, flüssigere Animationen (Blend-Zeiten).
  - ✅ 12.12.2026 umgesetzt (`client/modules/world-rules.ts`, `places.ts`): NPCs/Verkehr = FiveM-Standard (nirgends abgeschaltet). Wanted dauerhaft 0, KI-Dispatch (15 Dienste) und Zufalls-Cops aus. Ausdauer jede Sekunde aufgefüllt. Welt-Peds nicht mehr eingefroren, wehren sich (immer kämpfen, keine Flucht), bleiben unverwundbar und gehen danach an ihren Platz zurück (Prüfung alle 2 s). Server-Animationen und Ped-Animationen mit Blend 4 statt 8. Hinweis: Welt-Peds sind clientseitig, ein Kampf ist nur beim jeweiligen Spieler sichtbar.
- **Handy**: Lautsprecher (Umstehende hören mit), Gruppenanrufe, Gruppenchats (Main-Admin, Admins, Mitglieder, Verlassen/Übertragen-Regeln), Gruppe anrufen. Dynamic Island: eingesteckt nur Oberteil sichtbar, Anruf-/SMS-Anzeige mit Lauftext.
  - ✅ 12.12.2026 Lautsprecher (`phone/calls.ts`, Client `voice.ts`, `phoneCall.vue`): Knopf im aktiven Anruf, jede Seite für sich. Umstehende im Umkreis von 4 m (gleiche Dimension) hören den Gesprächspartner (70 % Lautstärke) und er hört sie; Erkennung über State-Bag `speakerPartner` (serverseitig geschützt), Zuhörerliste für den Partner jede Sekunde, nur bei Änderung gesendet. Auflegen/Verbindungsabbruch schaltet ab.
  - ✅ 12.12.2026 Gruppenchats (`phone/groups.ts`, App „Gruppen“ `smartphoneApps/groups.vue`, V025, ADR-028): Rollen Main-Admin/Admin/Mitglied; Anlegen mit Nummern; Hinzufügen (auch Offline-Nummern) und Umbenennen ab Admin; Entfernen: Main-Admin alle, Admins nur Mitglieder; Admin ernennen/entziehen und Main-Admin übertragen nur durch den Main-Admin; Verlassen jederzeit – geht der Main-Admin, folgt der dienstälteste Admin, sonst das dienstälteste Mitglied, der Letzte löscht die Gruppe. Höchstens 20 Mitglieder, 10 Gruppen je Charakter; Verlauf 50 Nachrichten; Änderungen als Systemzeilen; Ton und Live-Einfügen wie bei SMS.
  - ✅ 12.12.2026 Gruppenanrufe (`phone/group-calls.ts`, Client `voice.ts` voice_group, App „Gruppen“): Jedes Mitglied ruft seine Gruppe an; es klingelt bei allen erreichbaren Mitgliedern (Handy, kein Flugmodus, nicht im Gespräch) 30 s lang mit Hinweis „Handy → Gruppen“; Annehmen/Ablehnen in der App, laufendem Anruf beitreten, Auflegen. Alle Teilnehmer hören sich in voller Lautstärke. Bleibt nur einer übrig und klingelt niemand mehr, endet der Anruf. Gruppenanruf und 1:1-Anruf schließen sich aus; wer die Gruppe verlässt, entfernt wird, das Handy ablegt oder den Server verlässt, fliegt aus dem Anruf.
  - ✅ 12.12.2026 Dynamic Island (`hud/PhoneIsland.vue`, Client `modules/phone-island.ts`, Server `phone/island.ts`): Handy eingesteckt → unten rechts nur das Oberteil mit Uhrzeit und Netz/Flugmodus. Klingeln (1:1 und Gruppe, Hinweis F2), laufender Anruf mit Gesprächszeit, ausgehender Anruf und neue SMS/Gruppennachrichten (je 6 s, höchstens 5 in der Warteschlange) erscheinen dort, lange Texte als Lauftext. Ohne Handy oder bei geöffnetem Handy unsichtbar. „Handy dabei“ prüft der Server alle 5 s und sendet nur Änderungen; alles andere kommt aus den bestehenden Handy-Events.
  - ✅ 12.12.2026 Lautsprecher im Gruppenanruf (`phone/group-calls.ts`, Client `voice.ts`, Knopf in der Anrufleiste der App „Gruppen“): Umstehende (4 m) eines Teilnehmers mit Lautsprecher hören alle übrigen Teilnehmer (70 %) und reden mit ihnen; geschützter State-Bag `speakerGroup`, Umstehende aller Lautsprecher gehen jede Sekunde (nur bei Änderung) an die Teilnehmer. Auflegen und Anrufende schalten ab.
  - Handy aus Phase 3 damit vollständig umgesetzt (Ingame-Test offen).
- **Funk-HUD**: bis 5 Sprecher, Farbwechsel beim Loslassen, Dauerfunk dauerhaft, R10+-Symbol, nur fraktionsinterne Kanäle (Daten liegen im Client bereits vor).
  - ✅ 12.12.2026 umgesetzt (`hud/FunkHud.vue`, `voice/index.ts`): Der Server liefert in `voice_radio` zusätzlich `speakers` (Name, Leitung ab Rang 10, Dauerfunk), aber nur in Fraktionskanälen (Fraktion×1000 bis +10). Staats-, Sondereinheits- und freie Kanäle bekommen keine Namen. HUD rechts: grün = sendet, blau = Dauerfunk (bleibt stehen), grau = losgelassen (weg nach 3 s), ★ = Leitung, höchstens 5. Korrektur zur Annahme oben: Namen ferner Spieler lagen im Client nicht vor, deshalb liefert der Server sie mit.
- **Waffenschein**: nicht mehr kaufbar, Ausstellung durch SAPD/FIB/GOV/Army mit Recht.
  - ✅ 12.12.2026 umgesetzt: Schalter verkauft nicht mehr (Hinweis auf die Behörden), Knopf „Ausstellen“ in der Akte (LSPD/FIB/DOJ/Army-Laptop) im Dienst mit Einzelrecht `weaponLicense` (Leitung Rang 10+ immer; Vergabe im Fraktionsfenster). Nicht an sich selbst, nicht bei Sperre; Protokoll `log_license_issue`, Meldung an alle Behörden. Grundlage: `fraction/member-rights.ts`, V020.
- **Fraktionsverwaltung (Laptop, R10+)**: Spieler-Fenster mit Rechten (Waffenschein ausstellen, F-Medic, SWAT …, Lagerzugriff bei Gangs, Erste-Hilfe-Lizenz SAMD, Lizenzarten DMV), Uprank/Downrank/Entlassung im selben Fenster; gleiches für Business.
  - ✅ 12.12.2026 umgesetzt (ADR-024): Block „Einzelrechte“ im Verwalten-Fenster von LSPD, FIB, SAMD, DMV und Darknet, bei GOV und Army ein Knopf „Rechte“ je Mitglied (`MemberRights.vue`, Server `laptop/members.ts`). Rechte: Waffenschein (SAPD/FIB/DOJ/Army), Erste-Hilfe-Schein (SAMD, sonst ab Rang 8), 7 DMV-Lizenzarten (bisherige Mindestränge), Lagerentnahme bei Gangs (sonst ab Rang 10). SWAT, F-Medic, Rang +/− und Kick sind die vorhandenen Knöpfe im selben Fenster. Business: Ränge = Rechte (Finanzmanager/Manager), bereits im Verwalten-Fenster.
- **Support-Laptop** – ✅ 12.12.2026 umgesetzt (`laptop/support-player.ts`, SUPPORT.vue „Adminpanel“, Test `support-player.test.ts`): Übersicht (Account, Charakter, Level, Fraktion, Geld, Ort, Status), Verwarnungen und letzte Admin-Aktionen gegen den Account; Aktionen nur, wenn der eigene Rang sie darf (Server prüft erneut). Neue Rechte: `support.teleportPosition` (3), `support.moneyGive` (7), `support.moneyTake` (6) – im Rechte-Panel änderbar. „Charakter neu erstellen“ nutzt das bestehende Recht `charakter.recreatechar` statt eines eigenen `creator_reset`. Knast, CP-Prison, Verwarnen und Neuerstellen teilen sich die Funktion mit den Chat-Befehlen.
  - Ursprünglicher Plan: Spieler-Fenster mit goto, gethere, Teleport an Position, Kick, Ban, Adminjail, CP-Prison, Geld geben/nehmen (Bar/Bank), **„Charakter neu erstellen lassen“** – nur Aktionen, die der eigene Rang darf (eigenes Recht `creator_reset` im Rechte-Panel).
- **Charakter-Creator – Funktion** (Wunsch 12.12.2026; im Original gab es keinen Admin-Weg zurück in den Creator):
  - ✅ 12.12.2026: Modus `recreate` umgesetzt (`character/creator.ts`, V015, Tests `creator-flow.test.ts`), Auslöser übergangsweise `/recreatechar` (Level 4+) und `/restorechar` (Level 6+, Sicherung zurückholen); Kleidung bleibt, nur die Frisur kommt neu. Geschlechtswechsel ist bewusst **nicht** möglich (Betreiber 12.12.2026: gekaufte Kleidung ist geschlechtsgebunden). Knopf „Charakter neu erstellen“ im Spielerfenster des Support-Laptops: ✅ (a968ba8).
  - Plan: Modus `recreate`: Spieler kommt in den Creator-Raum (eigene Dimension), aktuelles Aussehen als Startwert, Geschlecht änderbar, kostenlos; danach zurück an die vorherige Position – kein Intro, keine neue Telefonnummer/Bank-ID. Admin-Log mit Aussehen vorher/nachher. Offener Auftrag wird in der DB gemerkt und nach Disconnect beim nächsten Login fortgesetzt.
  - ✅ teilweise: Regler-Events werden gebündelt (je Feld nur der letzte Wert nach 250 ms, vor Abschluss/Friseur-Bezahlung sofort), Drehen lokal. Rest mit der neuen Creator-Oberfläche:
  - Weniger Netzlast: Änderungen nur noch lokal anzeigen, beim Abschluss **ein** geprüftes Paket an den Server (wie heute schon bei der Schönheitsklinik) statt eines Server-Events pro Schieberegler-Bewegung.
  - ✅ 12.12.2026 Kamera clientseitig (`client/modules/creator.ts`, `CreateChar.vue`): Ziehen mit der Maus dreht den Charakter frei (lokal), Mausrad zoomt (0,6–1,6), Knöpfe Gesicht/Oberkörper/Ganzkörper/Schuhe mit 0,5-s-Übergang; Bereich Kleidung wählt Ganzkörper, alle anderen das Gesicht. Kamera zielt auf Knochen des Peds statt auf feste Raumkoordinaten.
  - ✅ 12.12.2026 Zufall (aktueller Bereich oder alles; natürliche Augen-/Haarfarben, Makeup bei Männern selten), Zurücksetzen je Bereich (Ersterstellung: Standard, Neuerstellung/Klinik: Aussehen beim Öffnen), Rückgängig bis 50 Schritte. Alles läuft über die bestehenden, serverseitig geprüften Events. Bart-/Augenbrauenfarbe waren im Bestand schon getrennt.
  - ✅ 12.12.2026 Haaransätze (`shared/hair-overlays.ts`, Client `modules/skin.ts`): Die Frisurenliste des Bestands enthielt je Frisur Collection/Overlay, angewendet wurde es nie. Jetzt immer zusammen mit den Tattoos (ClearPedDecorations löscht beides): beim Aussehen, im Creator und beim Friseur sofort, bei anderen Spielern über den geschützten State-Bag `hairStyle`. Nur Freemode-Peds; Frisuren außerhalb der Liste ohne Ansatz. Test prüft, dass die Tabelle der UI-Liste entspricht. Bart-/Augenbrauenfarbe: im Bestand schon getrennt.
  - Offen (braucht Betreiberentscheidung): dritter Eltern-Anteil (neue Spalten in der Aussehen-Tabelle + Payload), Startkleidung als fertige Outfits (Inhalt: welche Outfits).
  - Startkleidung als fertige Outfits statt roher Komponentenlisten (unpassende Kombinationen vermeiden).
- **Garage**: Einparken per X-Menü nur außerhalb des Fahrzeugs bzw. im stehenden Fahrzeug nah an der Garage.
  - ✅ 12.12.2026 umgesetzt (`vehicles/garage.ts` parkFromMenu): von außen nur, wenn man selbst in keinem Fahrzeug sitzt; Fahrzeug muss stehen (≤ 1 m/s); Fahrzeug selbst höchstens 25 m von der Garage (vorher zählte nur die Spielerposition).
- **Drogen/Waffen**: Heat-Level (steigt mit Produktion/Verkauf, sinkt über Zeit), Razzia-Hinweise für SAPD/FIB ab Schwellen, Gegenmaßnahmen (Standortwechsel, Bestechung, Luftfilter), mehr Rezepte/Qualitätsstufen.
  - ✅ 12.12.2026 Heat, Razzia, Erpressung neutraler Händler (`fraction/heat.ts`, `dealer-closure.ts`, `drug-dealer.ts`, `gangwar.ts`, V022 `dealer_raid`, V024 `crime_heat`, ADR-026; Betreibervorgaben): Heat je Gang (11–40) bzw. Zivilist aus Laborschritt 0,25, Camper-Kochvorgang 0,5 (Luftfilter 0,2), Weed-Ernte 1, Waffenauftrag 3, Munitionsauftrag 1, Dealer-Verkauf 0,1 je Stück; Abbau 3 je 10 min, höchstens 100. Händler zahlen dem Verkäufer +0,4 % je Heat-Punkt seiner Gang bzw. seiner eigenen Heat (bis +40 %), Menütitel zeigt Heat und Aufschlag. Ab 40 Tipp, ab 80 Razzia-Hinweis mit Gebiet an SAPD/FIB im Dienst. Gegenmaßnahmen: Standortwechsel > 1 km −30 % (alle 6 h), Informant bestechen im Dealer-Menü ($ 10.000 → −25, 1 h Pause), Luftfilter. Razzia: SAPD/FIB im Dienst ab Rang 5 per F10 am Händler mit Besitzer (mind. 4 Beamte im Dienst, Besitzer online), Kampf wie die Erpressung (26 min, beide Behörden zählen zusammen); Staat gewinnt → Händler neutral, Heat der Besitzer-Gang 0, Händler 3 h geschlossen. Neutrale, offene Händler übernimmt eine Gang (Rang 10) per F10 direkt (max. 3, Mittagssperre, Waffenhändler nur Fraktionen ab 31; danach 5 Tage Angriffsschutz). `/heat` (Admin ab Rang 5).
  - Offen: mehr Rezepte/Qualitätsstufen – braucht neue Items und Rezepte vom Betreiber (Inhalt, nicht Technik).
- **Coast Guard / Air Force Radar** (Betreiber 12.12.2026):
  - ✅ 12.12.2026 (`fraction/air-sea-radar.ts`, Client `modules/radar.ts`, V023 `radar_station`, ADR-027): Jeder Spieler in einem Army-Boot/-Heli/-Flugzeug oder in einer Radarstation sieht alle ausgeparkten Boote und Luftfahrzeuge (normale Welt) als Blip „Heli: Valkyrie (ID 123)“; Aktualisierung alle 30 s, Sichtprüfung alle 5 s. Kontrollturm per `/radarstation add <Radius> <Name>` / `list` / `remove <ID>` (Admin ab Rang 6). Abfangen: `/abfangen <Fahrzeug-ID>` für Fraktionsmitglieder, sobald sie die Radar-Blips auf der Karte haben, nur für dort angezeigte Kontakte – alle Mitglieder der eigenen Fraktion sehen den Kontakt 2 min als rot blinkenden Blip (4 Aktualisierungen im 30-s-Takt), danach 3 min Abklingzeit ab dem Befehl (je Spieler).
  - Offen: Kontrollturm ingame setzen (Betreiber/Admin vor Ort).
- **Feiertage & Events**: Ostern/Halloween/Weihnachten automatisch nach Datum, neue Aufgaben; generisches Admin-Event-Framework (Anmeldung, Teleport, Belohnungen, Ranglisten).
  - ✅ 12.12.2026 Feiertage (`events/holidays.ts`): Ostereier jetzt Karfreitag–Ostermontag nach echtem Osterdatum (Bestand fest 2.–5. April = Ostern 2021). 31.10. Wetter „HALLOWEEN“, 24.–26.12. „XMAS“ mit Spuren im Schnee; danach altes Wetter zurück, außer ein Admin hat es geändert; während Admin-Events unberührt. Adventskalender (1.–24.12.) bestand schon. Das große Halloween-Event (EMP/Zombies) bleibt Admin-Start.
  - ✅ 12.12.2026 Event-Framework (`events/event-framework.ts`): `/ev create|open|close|tp|back|points|reward|end` (Rang 6 oder Rolle eventver; Geldpreis Rang 7/eventver, höchstens 50.000 $ je Platz, einmal je Platz, Admin-Log). Spieler: `/eventjoin`, `/eventleave`, `/eventtop`. Treffpunkt = Standort/Dimension des Admins, Teleport merkt den Standort, Ende schickt die Rangliste an Teilnehmer, Admin-Log und Event-Webhook.
  - Offen: „neue Aufgaben“ zu den Feiertagen – braucht Inhalte (Aufgaben, Orte, Belohnungen) vom Betreiber.

## Phase 4 – UI-Modernisierung
- Theme-Ebene (Farben → CSS-Variablen), neues Design je Fenster (Inventar, Garage, Handy, Laptop, Shops …), Umschalter Neu/Alt in den Spieler-Einstellungen + Server-Standard; Tacho bleibt.
  - ✅ 12.12.2026 Theme-Ebene `ui/src/style/theme/` (Variablen, Grundlagen), Generator `scripts/gen-ui-theme.mjs`: überträgt jede Farbe der Bestandspalette aus 70 alten Stylesheets und 4 Komponenten (1.133 Regeln) auf die Variablen, eingebunden scoped genau wie die alte Datei (gleiche Grenzen, keine Überschneidungen); Test prüft, dass alles aktuell ist. Rahmen-Rollen im Generator: Kopf/Fuß in Akzentfarbe werden flach mit Akzentlinie, Flächen mit Glas-Unschärfe, Radien größer (24 Fenster mit diesem Aufbau, z. B. Ja/Nein, Tankstelle, Haus, Lager). Handgestaltet: Inventar, Shop, Garage, Geldautomat (`theme/windows/`). Umschalter: Handy → Einstellungen → Design (Standard/Neu/Alt) bzw. `/design`, je Account (`account_setting`), Server-Standard `ui.defaultTheme` (Start: Alt). Vorschau aller Fenster mit Beispieldaten aus den Tests: UI auf localhost, `?design=1&w=<Fenster>&theme=new`.
- Minigames neu gestaltet und jederzeit abbrechbar ohne Ergebnis.
  - ✅ 12.12.2026 Einziges UI-Minigame im Bestand ist die Munitionsauswertung (`AmmoMinigame.vue`, 5 Verfahren). Abbrechen per Knopf oder ESC; der Server zieht die Ergebnis-Freigabe sofort zurück (`cancelCallback`), die Munition bleibt in der Tüte, ein nachgeschobenes Ergebnis zählt nicht. Neues Design unter „Neu“, Anzeige des Verfahrens, alle Timer werden beim Schließen gestoppt.
- **Charakter-Creator neu**: Seitenleiste mit Bereichen und Symbolen, große Schieberegler mit Zahlenwert, Farbpaletten statt Nummern, Vorschaubilder für Frisuren/Eltern, Fortschritt und „Fertig“-Prüfung; gilt auch für Schönheitsklinik und Friseur. Alte Oberfläche bleibt per Umschalter erhalten.
- Ingame-Admin-Panel für häufige Einstellungen (Convars/DB-Werte ohne Neustart).

## Laufend
- **Changelog** (`docs/CHANGELOG.md`: Neu / Angepasst / Behoben / Entfernt, community-tauglich) und **Testcheckliste** (`docs/TESTCHECKLISTE.md`: alles, was ingame noch getestet werden muss; getestete Punkte fliegen raus).

## Weitere Strafideen (zur Auswahl)
- **Sozialstunden**: Strafe als Arbeitsauftrag (Müll sammeln, Straßen reinigen) statt reiner Wartezeit – Checkpoint-Prison mit sinnvoller Tätigkeit.
- **Warnpunkte mit Verfall**: Punkte verfallen nach X Wochen ohne Vorfall; ab Schwellen automatisch Adminjail/CP-Prison.
- **Gezielte Sperren**: Waffen-, Fahrzeug-, Funk- oder Handy-Sperre für eine Zeit, passend zum Vergehen.
- **Bewährung**: nach Prison eine Zeit mit verschärfter Anti-Cheat-Beobachtung (niedrigere Schwellen).
- **Geldbuße/Rückabwicklung**: unrechtmäßig erlangtes Geld/Items werden zurückgebucht (aus Logs belegbar).
