# IslandV – Testcheckliste (ingame)

Alles, was im Code fertig und automatisch getestet ist, aber **noch nicht im Spiel** geprüft wurde.
Abgehakte Punkte werden entfernt (und gelten dann als „ingame getestet“). Neue Funktionen kommen unten dazu.

## Grundfunktionen
- [x] Login, Charakterauswahl, Spawn; Charakter-Erstellung (Mann und Frau: passende Kleidung/Frisuren)
- [x] Laufstil wählen, ausloggen, einloggen – Laufstil bleibt
- [x] Hände hoch (H): geht lebend; geht nicht tot oder gefesselt
- [ ] Hoher Ping: Meldung „Deine Verbindung ist gerade zu langsam“ statt stillem Abbruch

## Wirtschaft & Welt
- [x] Geldautomat ein-/auszahlen, Überweisung
- [x] Shop eines Unternehmens zeigt den Unternehmensnamen
- [ ] Payday (verheiratet zur Miete: Vermieter bekommt 80 %)
- [ ] Rathaus: Job annehmen, Job kündigen während der Arbeit (Fahrzeug weg, Checkpoint weg)
- [x] Tankstelle: Jobfahrzeug lässt sich nicht tanken (Meldung)
- [ ] Kartenlücken: Canyon-Fluss und Vinewood-Haus sichtbar

## Kampf
- [ ] Bodyshot: Kopfschuss mit Pistole, Gewehr und Sniper macht nicht mehr Schaden als ein Körpertreffer (kein Oneshot)

## Fraktionen
- [ ] Fraktionslager: in der Basis mit I öffnen, einlagern, ab Rang 10 entnehmen; LSPD-Lager nur mit genug Beamten
- [ ] GOV/Army-Laptop: Häftlingsliste
- [ ] Telefonat endet beim Tod und beim Wegwerfen des Handys

## Admin
- [ ] `/veh`, `/dv`, `/fixveh`, `/getveh`, `/gotoveh`, `/revive`, `/reviveall`, `/uncuff`, `/rocket`, `/giveitem`
- [ ] `/createdv` und `/refreshvehicles` (Testserver, Level 7)
- [ ] Admin-Log: jede Admin-Handlung erscheint im Log (auch für frühere Ausnahme-Accounts)
- [ ] Admin-Log: neue Einträge haben Rang, Ort, Dimension und (wo sinnvoll) Ziel-Account; Discord-Kanal `admin` bekommt sie gesammelt
- [ ] `/rechte` (nur Projektleiter): Panel öffnet sich, Suche/Kategorie filtern, Häkchen setzen → betroffener Rang darf/kann sofort (ohne Neustart), Rang zurücksetzen
- [ ] Ohne gesetzte Häkchen darf jeder Rang genau das, was er vorher durfte (Stichprobe: Supporter /kick ja, /ban nein)
- [ ] Zusatzrolle vergeben (Eventverwaltung, Gamedesign) → Spieler bekommt Meldung, darf die markierten Befehle; Entziehen wirkt sofort
- [ ] `/warn`, `/warns`, `/unwarn`: Verwarnung erscheint beim Spieler, Liste zeigt sie, Zurücknehmen zählt neu
- [ ] `/tban Vorname Nachname 1 Test`: Spieler wird nach 10 s getrennt, Login nennt das Ablaufdatum, nach Ablauf wieder möglich; `/unban` hebt auch den Zeitbann auf

## Anti-Cheat (wichtig: Fehltreffer finden)
- [ ] Normal spielen (laufen, fahren, fliegen, Fallschirm, Boot, Zug, getragen werden, Garage, Häuser, Jumppoints, Respawn): keine „Verdacht“-Meldungen im Team
- [ ] Admin: /tp, /goto, /gethere, /getveh mit Insassen, Noclip im Admindienst – keine Meldungen
- [ ] Halloween-Event: Fahrzeug-Explosionen lösen nichts aus
- [ ] /acinfo und /acpardon; /cpjail mit 1–8 Checkpoints wie gewohnt
- [ ] Prison/Knast: Waffe ziehen und Inventar öffnen geht nicht; nach Entlassung sind die Waffen wieder da
- [ ] Checkpoint-Prison: Bereich verlassen, ins Fahrzeug steigen, Relog – jeweils zurück am Start

- [ ] Kopfschuss-Quote: mit /acinfo prüfen, ob Kopftreffer als Kopf erkannt werden (`hitComponent` 20) – sonst keine Erkennung nutzen
- [ ] Godmode-Prüfung: normaler Schusswechsel, Medikit/Weste während des Kampfs, Paintball – keine Erkennung
- [ ] Hausverkauf o. ä. großer Geldzugang → nur Hinweis „Hinweis: … Geldsprung“ im Team, keine Strafe
- [ ] `/acrelease` nach einer Strafe: Prison beendet, Geld erstattet, Akte −1; `/acnote`, `/acset` (Liste, Wert ändern, Grenze verletzt)

## Charakter-Creator
- [ ] /recreatechar: Spieler landet im Creator mit seinem Aussehen und richtiger Frisur, Kleidung-Reiter fehlt, Knopf „Fertig“
- [ ] Nach „Fertig“: neues Gesicht/Frisur, alte Kleidung, zurück am alten Ort und in der alten Dimension
- [ ] Während der Neuerstellung ausloggen → beim nächsten Login am alten Ort, Creator öffnet sich wieder
- [ ] /restorechar holt das alte Aussehen zurück
- [ ] Neuer Charakter und Schönheitsklinik funktionieren wie bisher (Regler schnell ziehen, danach stimmt das Aussehen)
- [ ] Friseur: Farbe/Frisur wählen und bezahlen – gekauft wird genau die zuletzt gewählte Auswahl

## Handy-Lautsprecher
- [ ] Im aktiven Anruf Lautsprecher-Knopf: wird grün; Spieler daneben (≤ 4 m) hören den Partner und er hört sie
- [ ] Wer weiter als 4 m weg ist, hört nichts; erneuter Knopfdruck schaltet ab
- [ ] Auflegen: Lautsprecher aus, Umstehende hören nichts mehr

## Feiertage und Event-Framework
- [ ] Systemzeit/Datum 24.12.: Schnee (XMAS) und Fußspuren; 27.12. zurück zum vorherigen Wetter
- [ ] Ostern: Eier nur Karfreitag–Ostermontag des echten Datums
- [ ] /ev create Rennen → alle bekommen Hinweis; /eventjoin; /ev tp holt Teilnehmer zum Treffpunkt; /ev back bringt zurück
- [ ] /ev points Vorname Nachname 5, /eventtop zeigt Rangliste; /ev reward 1 1000 zahlt aufs Konto; /ev end meldet Rangliste

## Anti-Cheat-Panel (Support-Laptop)
- [ ] Spielerfenster: Akte sichtbar ab Rang 3 (Verstöße, Bewährung, Vermerk, Erkennungen); Vermerk setzen/löschen („-“)
- [ ] Rang 6: „Strafe aufheben“ und „Akte zurücksetzen“ erst nach zweitem Klick; Ergebnis wie /acrelease bzw. /acpardon
- [ ] Reiter „Anti-Cheat“: Schwellen sichtbar; ab Rang 8 speichern, Werte außerhalb der Grenzen abgelehnt; Admin-Log

## Charakter-Creator: Kamera, Zufall, Rückgängig
- [ ] Haaransatz: Frisur im Creator/Friseur wechseln → Übergang am Haaransatz sichtbar, Tattoos bleiben; andere Spieler sehen den Ansatz (auch nach Friseur)
- [ ] Ziehen mit der Maus dreht den Charakter flüssig, Mausrad zoomt, Knöpfe Gesicht/Oberkörper/Ganzkörper/Schuhe mit weichem Übergang
- [ ] „Zufall Bereich“ / „Zufall Alles“ / „Zurücksetzen“ / „Rückgängig“ in allen Bereichen; Ergebnis nach „Einreisen“ gespeichert
- [ ] Schönheitsklinik und /recreatechar: Zurücksetzen bringt das Aussehen beim Öffnen zurück; Kleidung bleibt bei Neuerstellung

## Dynamic Island
- [ ] Mit Handy im Inventar: unten rechts Oberteil mit Uhrzeit; ohne Handy (wegwerfen) nach ≤ 5 s weg; Flugmodus-Symbol
- [ ] F2 öffnet das Handy → Insel weg; schließen → wieder da
- [ ] Eingehender Anruf: grüne Insel „Anruf: Name“ + F2; annehmen → Name und Gesprächszeit; auflegen → Uhr
- [ ] SMS und Gruppennachricht: „Name: Text“ 6 s, lange Texte laufen durch; mehrere nacheinander
- [ ] Gruppenanruf: Klingeln und laufender Anruf erscheinen; Darstellung bei verschiedenen Auflösungen

## Abfangen nur mit Radar-Blips
- [ ] /abfangen ohne Radar-Blips auf der Karte → „erst, wenn du die Radar-Blips auf der Karte hast“
- [ ] Im Army-Heli/-Boot bzw. im Kontrollturm nach der ersten Aktualisierung → Abfangen klappt

## Handy-Gruppenchats
- [ ] App „Gruppen“: Gruppe mit Name und Nummern anlegen → alle sehen sie, Ersteller ist Main-Admin
- [ ] Nachricht senden: andere Mitglieder bekommen Ton und sehen sie live; Flugmodus: „Kein Netz“
- [ ] Mitglieder-Ansicht: Admin ernennen/entziehen, Main-Admin übertragen, entfernen (Admin nur Mitglieder), hinzufügen, umbenennen
- [ ] Main-Admin verlässt → dienstältester Admin wird Main-Admin; letzter verlässt → Gruppe weg
- [ ] Neustart: Gruppen, Rollen und Verlauf bleiben
- [ ] Gruppe anrufen (Hörer-Symbol im Chat): andere Mitglieder klingeln, Hinweis; Annehmen → alle hören sich; Ablehnen; nach 30 s Klingeln vorbei
- [ ] Laufendem Gruppenanruf beitreten; Auflegen bis einer übrig → Anruf endet
- [ ] Während des Gruppenanrufs 1:1 anrufen → besetzt
- [ ] Lautsprecher im Gruppenanruf: Umstehende hören alle Teilnehmer und werden gehört; ausschalten/auflegen → vorbei

## Coast Guard / Air Force Radar
- [ ] Admin im Kontrollturm: `/radarstation add 15 Tower Zancudo`, `/radarstation list`
- [ ] Beliebiger Spieler im Turm: Blips aller ausgeparkten Boote/Helis/Flugzeuge mit Modell und ID; außerhalb des Radius verschwinden sie (≤ 5 s)
- [ ] Beliebiger Spieler in Army-Heli/-Boot: gleiche Blips, sie wandern alle 30 s mit; im Army-LKW oder privaten Heli keine
- [ ] Fraktionsmitglied im Army-Heli: `/abfangen <ID>` → alle Mitglieder der Fraktion sehen roten Blinker, 4× aktualisiert, nach 2 min weg
- [ ] Erneut `/abfangen` innerhalb von 3 min: Abklingzeit-Meldung; Zivilist: „nur für Fraktionen“

## Heat, Razzia, neutrale Händler
- [ ] Gang produziert im Labor / bestellt Waffen / kocht im Camper / verkauft → `/heat` zeigt steigenden Wert für f:<Gang>
- [ ] Dealer-Menütitel „Dealer · Heat X (+Y %)“, Preise steigen mit der Gang-Heat
- [ ] Ab 40: SAPD/FIB im Dienst bekommen „Anonymer Tipp“ mit rotem Gebiet; ab 80 „Razzia-Hinweis“
- [ ] Dealer-Menü „Informant bestechen“: $ 10.000, −25, zweites Mal erst nach 1 h
- [ ] Polizist im Dienst (Rang ≥ 5, mind. 4 Beamte im Dienst) drückt F10 am Händler einer Gang → Razzia-Kampf
- [ ] Staat gewinnt: Händler neutral, Gang-Heat 0, Menü sagt „dicht gemacht … in X min“; F10 einer Gang abgelehnt
- [ ] Nach 3 h: Gang (Rang 10) drückt F10 am neutralen Händler → gehört sofort der Gang
- [ ] Neustart: Heat und Schließung bleiben erhalten

## Farming-Tempo und Skill
- [ ] Orangenbaum: Ernte alle 4 s (vorher 6 s); Wein-Verarbeiter braucht 120 s je Durchlauf, nur solange man online ist
- [ ] Dreck-Käufer zahlt 3,60 $ je Stück
- [ ] Profil-App zeigt „Farming-Skill“ (z. B. „Orange – Stufe 1 (25 / 2.000 Ernten)“); nach 2.000 Ernten Meldung Stufe 2
- [ ] Mit Skill Orange woanders farmen → Profil zeigt Zwischenstand der neuen Farm, Orange auf Stufenanfang zurück
- [ ] Nach Relog bleibt der Skill erhalten

## Farming-Welt
- [ ] Karte: je Route (Wein, Orangen, Dreck) Feld-, Verarbeiter- und Käufer-Blip in eigener Farbe, Feldpunkte gebündelt
- [ ] Am Feld: grüne Bodenmarker an den Punkten (erst ab 30 m sichtbar)
- [ ] Kokafeld betreten → „Du merkst hier etwas komisches.“ einmal; als Beamter im Dienst nicht; kein Marker/Blip

## Funk-HUD
- [ ] Zwei Mitglieder im Fraktionskanal (z. B. 1001): PTT drücken → grüner Eintrag beim anderen, loslassen → grau, nach 3 s weg
- [ ] Dauerfunk → blauer Eintrag bleibt stehen; Rang 10+ mit ★
- [ ] Freier Kanal (z. B. 4242) und Staatskanal 100 → kein HUD
- [ ] 6 Sprecher gleichzeitig → nur 5 angezeigt

## Welt
- [ ] Auf NPC schießen / Auto klauen → keine Sterne, keine KI-Polizei
- [ ] Lange sprinten/schwimmen → Ausdauer leer nie
- [ ] Laden-NPC schlagen → wehrt sich, stirbt nicht, kehrt an seinen Platz zurück; Ladenraub und Shop weiter nutzbar
- [ ] /anim-Animationen: weicher Übergang, nichts "springt"

## Fraktions-Einzelrechte
- [ ] DMV-Leitung gibt Rang 1 „LKW-Führerschein“ → Rang 1 kann LKW ausstellen; Entzug → wieder abgelehnt
- [ ] Gang-Leitung gibt Rang 3 „Aus dem Lager entnehmen“ → Entnahme klappt; ohne Recht → nicht
- [ ] SAMD Rang 5 mit Erste-Hilfe-Recht kann den Schein ausstellen; Nicht-Leiter sehen den Block nicht
- [ ] GOV/Army: Knopf „Rechte“ nur ab Rang 10; eigener Eintrag/gleicher Rang nicht änderbar

## Garage
- [ ] X-Menü Einparken während der Fahrt → „muss stehen“; aus einem anderen Auto heraus → „Steig zuerst aus“; Fahrzeug weit weg → abgelehnt

## Waffenschein
- [ ] Schalter am PD: kein Kauf mehr, Hinweis
- [ ] Akte: Knopf „Ausstellen“ beim Waffenschein; Leitung (Rang 10+) kann, Mitglied ohne Recht nicht; nicht an sich selbst; mit Sperre abgelehnt

## Support-Laptop Spielerfenster
- [ ] Spielerliste → Adminpanel zeigt Daten, Verwarnungen, letzte Admin-Aktionen
- [ ] Rang 3: nur Teleport/Kick/Verwarnen/Chat sichtbar; Rang 7: alles
- [ ] Geld geben/nehmen (Bar/Bank) mit Grund, Spieler bekommt Hinweis, Admin-Log mit Vorher/Nachher
- [ ] Teleport an Koordinaten, Admin-Knast, CP-Prison, Charakter neu erstellen aus dem Fenster

## Geld ohne Nachkomma
- [ ] Startlog: „Backup vor Datenänderung: …_vor-migration.sql“ und V019 angewendet; Datei liegt im Backup-Ordner
- [ ] HUD, Inventar, Geldautomat, Handy-Banking, Fraktionsbank zeigen ganze Dollar mit Tausenderpunkt
- [ ] Geldautomat: 250,5 abheben → 251 $; 0,3 → abgelehnt; Shop/Kleidung/Friseur/Tankstelle rechnen ganze Dollar
- [ ] Payday-Abrechnung ohne Cent

## Balancing (/balance)
- [ ] Panel öffnet sich (Rang 7 nur ansehen, Rang 8 ändern); Faktor Pistol 0,5 → Treffer spürbar stärker; Rückgängig
- [ ] Handling sultan fBrakeForce/fInitialDriveForce setzen → als Fahrer sofort spürbar; leer → Standard; Neu-Einsteigen übernimmt Werte
- [ ] Admin-Log/Webhook zeigt Vorher/Nachher

## Testserver-Schnellmodus
- [ ] Mit `islandv_testserver true` + `islandv_quicktest true`: Startlog zeigt „TESTSERVER-SCHNELLMODUS AKTIV“ und die Liste
- [ ] Ladenraub allein möglich, Gangwar ohne Gegner, Weed nach ~4 min fertig, Payday nach 2 min, Tod → Krankenhaus nach 90 s
- [ ] Ohne `islandv_quicktest`: alles wie vorher (Stichprobe Gangwar-Cooldown 180 min)

## Betrieb
- [ ] Backup alle 4 Stunden im Ordner `Backups`; nach 14 Tagen werden alte Backups ausgedünnt
- [ ] Erster Login eines Altkontos: Passwort funktioniert, danach weiter mit demselben Passwort

## Design Neu/Alt (Phase 4)
- [ ] Handy → Einstellungen → Design: Neu/Alt/Standard schaltet sofort um; nach Relog bleibt die Wahl
- [ ] `/design neu|alt|standard` mit Rückmeldung
- [ ] Neu: Inventar, Shop, Garage, Geldautomat sehen modern aus; alle übrigen Fenster lesbar (Farben)
- [ ] Alt: alles exakt wie bisher
- [ ] Server-Standard im Einstellungs-Panel ändern: Spieler mit „Standard“ wechseln sofort

## Munitionsauswertung abbrechen (Phase 4)
- [ ] An der Auswertungsstelle Beweis benutzen, mit ESC oder „Abbrechen“ schließen: Meldung „Auswertung abgebrochen“, Beweis bleibt, Spieler nicht eingefroren, Mauszeiger weg
- [ ] Danach erneut starten und abschließen: Ergebnis wie gewohnt

## Einstellungs-Panel /settings (Phase 4)
- [ ] Ohne Rang 8: „Dazu fehlt dir das Recht“; mit Rang 8 öffnet sich das Panel
- [ ] Payday-Intervall auf 30 Minuten: neuer Payday-Zähler startet mit 30 Minuten (laufende Zähler bleiben)
- [ ] Gangwar-Cooldown ändern: nächster Gangwar nutzt den neuen Wert
- [ ] Ungültige Zahl (außerhalb des Bereichs): Fehlermeldung, Wert bleibt
- [ ] „Standard“-Knopf setzt zurück; Eintrag im Admin-Log mit vorher/nachher
- [ ] Nach Neustart bleiben geänderte Werte erhalten

## Creator und Friseur, neue Oberfläche (Phase 4, Design „Neu“)
- [ ] Elternporträts werden angezeigt (sonst Anfangsbuchstabe – dann lädt `char_creator_portraits` nicht)
- [ ] Farbpaletten zeigen die echten Haar-/Makeup-Farben; Auswahl wirkt sofort am Charakter
- [ ] Regler ziehen: Charakter ändert sich live; Rückgängig nimmt den ganzen Zug zurück
- [ ] „Einreisen“ mit nicht angesehenen Bereichen: Hinweis, zweiter Klick reist ein
- [ ] Schönheitsklinik und Neuerstellung: nur die erlaubten Bereiche, Abschluss wie bisher
- [ ] Friseur: Frisur aus Liste, Farben, Preis stimmt, Bestätigen bezahlt; zu wenig Bargeld → Hinweis
- [ ] Creator: nach „Einreisen“ ist das gewählte Aussehen nach Relog vollständig gespeichert (Paket `createChar_package`); Server-Log ohne „Creator-Paket … verworfen“

## Design-Durchsicht (Design „Neu“)
- [ ] Ja/Nein-Abfrage: beide Knöpfe gleich breit, Schrift gut lesbar, Nein mit X-Symbol (auch im Design „Alt“)
- [ ] Schließen-X in mehreren Fenstern (Garage, Haus, Lager, Tankstelle): sitzt rechts bündig, Symbol mittig, Hover rötlich
- [ ] Kleidungsmenü, ATM, Firmenverwaltung: keine grellen Vollflächen mehr
- [ ] Design „Alt“ unverändert

## Ladebildschirm
- [ ] Beim Verbinden erscheint der Ladebildschirm (Insel bei Nacht), Prozent und Sonne steigen, Tipps wechseln
- [ ] Nach dem Laden verschwindet er und der Login erscheint

## Smartphone, Tablet, Dynamic Island (Design „Neu“)
- [ ] F2: Handy gleitet hoch, Uhr/Datum, Apps im 4er-Raster, Home-Leiste führt zurück; F2/ESC: Handy gleitet runter, Island kommt hoch
- [ ] F2 schnell zweimal hintereinander: Handy funktioniert danach normal (Apps laden)
- [ ] F4 bei eingestecktem Handy: Island verschwindet, Funkgerät liegt frei
- [ ] F3: Tablet blendet ein, Uhr, Dock unten, Apps öffnen; Schließen blendet aus
- [ ] Design „Alt“: Handy und Laptop wie bisher

## Wünsche aus dem Ingame-Test (12.12.2026)
- [ ] Tablet (Neu) ist breiter, Support-App/Adminpanel und Fraktions-Apps füllen die Breite
- [ ] Munition auswerten: 10 s Balken mit Animation, E bricht ab (Meldung, Beweis bleibt); danach Minigame
- [ ] Reihenfolge-Spiel: gleiche Taste mehrmals hintereinander blinkt sichtbar getrennt, Zähler „Schritt x von 3“
- [ ] Item benutzen (z. B. Weste) und mit E abbrechen: Animation läuft weich aus, Balken blendet aus

## Bestehende Apps und Fenster im Design „Neu“
- [ ] Handy: Anrufen (Wähltasten rund), Nachrichten (Chat-Liste, eigene Blasen blau), Kontakte, Verlauf, Notruf, Profil (Titel „Profil“), Banking (Kontokarte, Umsätze)
- [ ] Handy-Einstellungen: Hintergrundbild wählen → Startbildschirm und Apps zeigen es; nach Relog noch gewählt; „Standard“ = Verlauf (Neu) bzw. bg1 (Alt)
- [ ] Tablet: LSPD/FIB/LSMD/GOV/Army/Fahrschule/Special/Darknet/LSC/Unternehmen/Support/Fahrzeuge – Kopfzeile in Fraktionsfarbe, Kacheln, Reiter, Knöpfe lesbar, Dienststatus gut erkennbar
- [ ] Roulette: Filz mit Goldlinien, Zahlen als Chips, Einsatz-Knöpfe, Auswahl hervorgehoben; Setzen funktioniert wie bisher
- [ ] Unternehmen gründen, Lifeinvader-Werbung, Taxi-Dienst: Karte mit Markenfarbe, Eingaben und Knöpfe funktionieren
- [ ] Design „Alt“: alle genannten Fenster unverändert

## Ingame-Wünsche Teil 2 (12.12.2026)
- [ ] Anti-Cheat: 30 s geradeaus sprinten → keine Meldung, kein Checkpoint-Prison
- [ ] Handy-Banking: an Kontonummer eines anderen Spielers 10.000 $ überweisen → eigenes Konto −10.100 $, Empfänger +10.000 $, beide bekommen eine Meldung; Umsätze neueste oben
- [ ] Überweisung 999 $, 1.000.001 $, an eigenes Konto, ohne Deckung → abgelehnt mit Hinweis, kein Geld bewegt
- [ ] Handy (Neu): App-Symbole als farbige Kacheln; Profil-App bleibt im Handy, Liste scrollt
- [ ] F2: Handy fährt aus der Island-Leiste unten hoch; wegstecken fährt es bis zur Leiste zurück, dann ist wieder die Island zu sehen (kein Sprung)
- [ ] Geldautomat: Kontobewegung neueste oben, Schrift weiß; Überweisung/Auszahlung/Einzahlung mit weißer Schrift und weißem Symbol
- [ ] Support-App → Spieler → Adminpanel: breit, Geld „Geben“ und „Nehmen“ sichtbar, Kopfzeile sichtbar

## NPCs und Farming-Blips (12.12.2026)
- [ ] Laden-NPC und Job-/Händler-NPC anrempeln und schlagen: bleibt stehen, reagiert nicht, wehrt sich nicht
- [ ] Nach Wegfahren und Zurückkommen (neu eingestreamt) gilt das weiterhin
- [ ] Karte: Felder mit Symbol 801, Verarbeiter 365, Verkäufer 478; nah beieinander liegende Felder nur ein Blip (Name „A / B“)

## Ingame-Wünsche Teil 3 (12.12.2026)
- [ ] Handy (F2), Tablet (F3), Funk (F4), Animationen (F5) offen: laufen und sprinten geht; Maus bewegt nur den Zeiger, kein Schießen/Zielen/Springen, ESC öffnet kein Pausenmenü
- [ ] In ein Textfeld klicken (z. B. Nachricht schreiben): Figur bleibt stehen, Buchstaben landen nur im Feld; nach Klick daneben wieder laufen
- [ ] F2/F3/F4/F5 schließt das jeweilige Fenster einmal, ohne es sofort wieder zu öffnen
- [ ] Sperrzone per Rundmeldung: Kreis blinkt rot/blau, nach Aufheben weg
- [ ] Wegpunkt setzen (Karte, Orten): Wegpunkt und Route in Blau #4f8cff
- [ ] Benachrichtigungen: Erfolg grün, Fehler rot, Info gelb; Ankündigungen im neuen Design; Staats-Rundmeldung blau
- [ ] `/announce Test` rot, `/announce Test blue` blau (Text ohne „blue“)
- [ ] Als Rang 10+ einer Staatsfraktion im Dienst: Apps der anderen Staatsfraktionen sichtbar, nur Übersicht und Streifen; Orten/Anfordern geht, Erstellen/Bearbeiten/Löschen nicht
- [ ] Tablet Verwalten: keine schwarzen Ecken; SWAT/FMEDIC grün wenn aktiv, rot wenn nicht; Rang+ grün, Rang−/Kick rot; Einzelrechte per Häkchen
- [ ] Streifen-Reiter: Inhalt überlappt die Reiterleiste nicht
- [ ] Statusanzeige oben rechts liegt hinter offenen Fenstern (z. B. Animationen)

## Dynamic Island = Handy (12.12.2026)
- [ ] Eingesteckt: leere Island, Uhrzeit links, Netz/Akku rechts
- [ ] F2: Handy fährt aus dem Oberteil hoch, ohne Sprung der Island, Uhrzeit oder Symbole; Wegstecken genauso zurück
- [ ] Anruf/Nachricht bei eingestecktem Handy: Island wird breit mit Text, danach wieder leer

## Anruf per J/N, Island nur bei Bedarf (12.12.2026)
- [ ] Eingehender Anruf bei eingestecktem Handy: Island fährt hoch („Anruf: …“, „J / N“); J nimmt an, N lehnt ab
- [ ] Ohne Anruf: J = Sirene/Helm, N = Animationsmenü wie gewohnt
- [ ] Gruppenanruf: J tritt bei, N lehnt ab
- [ ] Während des Gesprächs Flugmodus an / Handy wegwerfen / weitergeben: Anruf endet bei beiden
- [ ] Handy einstecken während des Gesprächs: Gespräch läuft weiter, Island zeigt Name/Nummer und Dauer
- [ ] Nachricht: Island fährt für einige Sekunden hoch, dann wieder weg; ohne Ereignis keine Island
- [ ] Handy öffnen/wegstecken ohne Anruf: fährt ganz von unten herein bzw. hinaus

## GTA-Pausenmenü (12.12.2026)
- [ ] ESC-Menü öffnen: HUD, Island, Benachrichtigungen und offene Fenster unsichtbar; nach dem Schließen wieder da
- [ ] Im ESC-Menü mit Pfeiltasten blättern: Funk ändert sich nicht, keine anderen IslandV-Tasten (F2, J, N …) wirken
- [ ] Funk-PTT halten, ESC öffnen, loslassen: Funk endet

## Farming, Blips, Notruf, Admin, Akte, HUD (12.12.2026)
- [ ] Legales Feld betreten: Hinweis „Du siehst …“, Sammelpunkt erscheint; E sammelt, nächster Punkt erscheint; Feld verlassen → Punkt weg
- [ ] Zu schnell zum Punkt (Teleport): „Nicht so schnell!“; volles Inventar: keine Ernte
- [ ] Dreck sammeln: kein Skill-Fortschritt
- [ ] Karte: Farming-Blips in Produktfarbe (Orange orange, Wein dunkelrot …); keine Blips für illegale Felder/Verarbeiter/Händler
- [ ] Handy → Einstellungen → Blips: Kategorie aus/an wirkt sofort und bleibt nach Neuverbinden
- [ ] Notruf mit Nummer: Telefon-Knopf in LSPD/FIB/LSMC/Army/Gov/Special ruft an; ohne Nummer kein Knopf
- [ ] Admin-Panel: Zeitbann mit Dauer und Grund (ab Rang 4), Spieler wird gekickt, Login danach gesperrt
- [ ] /fraktionsfahrzeuge: Setzen (Fahrzeuge erscheinen in der Fraktionsgarage), Übersicht, Löschen mit Bestätigung (auch ausgeparktes Fahrzeug verschwindet)
- [ ] Akte: Entziehen → „Nicht vorhanden“ + „Sperre verhängen“; gesperrt → „Sperre aufheben“ nur ab Rang 10; gesperrte Lizenz kann nicht ausgestellt werden
- [ ] HUD oben rechts (Design Neu): Geld, Funk, Sprachreichweite, Datum/Uhrzeit, Essen/Trinken/Training mit Balken; Design Alt unverändert
