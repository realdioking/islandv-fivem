# IslandV – Testcheckliste (ingame)

Alles, was im Code fertig und automatisch getestet ist, aber **noch nicht im Spiel** geprüft wurde.

- **Zum Abhaken:** `docs/TESTCHECKLISTE.html` im Browser öffnen. Kästchen anklicken, der Stand bleibt im Browser gespeichert. Mit „Erledigte kopieren“ kannst du mir die getesteten Punkte schicken; ich übernehme sie dann hier.
- Die HTML-Datei wird aus dieser Datei erzeugt: `node scripts/gen-testcheckliste.mjs` (läuft auch bei `npm run verify`).
- Neue Funktionen kommen in den passenden Bereich. Ingame bestätigte Punkte wandern nach „Bereits ingame getestet“.

## 0. Teststufe 1 – zuerst prüfen (Geld, Inventar, Dupes, Voice)

Reihenfolge für den ersten strukturierten Ingame-Test (Betreiber 12.12.2026). Benötigt: **2 Spieler** (A, B), ein Admin. Vor dem Test Geldstand und Inventar beider notieren; nach jedem Block Werte vergleichen (`/monitor` und Admin-Log offen lassen).

### 0.1 Geld (Erwartung: Summe A+B bleibt gleich, ganze Dollar)
- [ ] A gibt B 1.234 $ bar → A −1.234, B +1.234, kein Cent-Rest
- [ ] Überweisung Bank → Bank (Handy/ATM), dann Relog beider → Stände unverändert
- [ ] ATM ein-/auszahlen mit krummen Beträgen (z. B. 99,6 → 100) → kaufmännisch gerundet
- [ ] Shop-Kauf mit vollem Inventar → kein Abzug ohne Ware
- [ ] Fraktionsbank: Einzahlen/Abheben, Tageslimit Rang 10 (> 50.000 $) wird abgelehnt
- [ ] Payday abwarten → Lohn/Steuer/Miete im Bank-Verlauf
- [ ] Tod mit Versicherung und 10.000 $ bar → 5.000 $ + Handy bleiben; ohne Versicherung → alles weg

### 0.2 Inventar
- [ ] Item an B geben, während B volles Inventar hat → Item bleibt bei A
- [ ] Item in Kofferraum/Lager legen und herausnehmen, Relog, Server-Neustart → Mengen gleich
- [ ] Stack teilen/zusammenführen, Gewichtsgrenze überschreiten → abgelehnt
- [ ] Rucksack an-/ablegen mit Inhalt → Inhalt bleibt

### 0.3 Dupe-Versuche (Erwartung: keiner gelingt)
- [ ] Gleiches Item zweimal schnell geben (Doppelklick/Lag) → nur einmal
- [ ] Item geben und sofort disconnecten (A) → Item genau einmal vorhanden
- [ ] Kofferraum: A und B gleichzeitig herausnehmen → Menge nicht verdoppelt
- [ ] Munition: Waffe A und B desselben Typs schießen, Relog → Munition je Typ korrekt (Revolver, Machinepistol, Mk2 gegenprüfen)
- [ ] Fahrzeug gleichzeitig einparken und abschleppen → Meldung „passiert gerade schon etwas“, Fahrzeug nur einmal
- [ ] Händler-Ankauf schnell mehrfach klicken → nur vorhandene Menge verkauft
- [ ] Kisten/Business-Ware mit vollem Inventar aufnehmen → Bestand zurückgebucht

### 0.4 Voice
- [ ] Reichweiten 3/9/27/63 m mit B auf Abstand prüfen (HUD-Anzeige passt)
- [ ] Funk: Frequenz beitreten, senden, verlassen; Funk-Anzeige verschwindet nach Ablegen des Funkgeräts
- [ ] Anruf A→B, Auflegen; Tod während Anruf → Anruf beendet
- [ ] Tot/gefesselt: Sprechen gedämpft bzw. nach Regel; nach Wiederbelebung wieder normal
- [ ] Megafon (Dienstfahrzeug) nach Dienstende aus

Gefundene Fehler bitte mit Uhrzeit, Spielernamen und Schritt melden – ich gleiche mit Server-Log und Admin-Log ab.

## 1. Start, Konto, Betrieb

### Verbinden und Login
- [ ] Ladebildschirm beim Verbinden (Insel bei Nacht), Prozent und Sonne steigen, Tipps wechseln; danach erscheint der Login
- [ ] Erster Login eines Altkontos: Passwort funktioniert, danach weiter mit demselben Passwort
- [ ] Mit Discord offen verbinden: Login-Feld zeigt automatisch den Kontonamen, der zur Discord-ID gehört (z. B. realdioji); ohne Discord wie bisher über die Lizenz
- [ ] Erkannter Benutzername ist gesperrt (nicht bearbeitbar) und sieht aus wie das Passwortfeld; ohne Erkennung bleibt das Feld eingebbar
- [ ] Login mit realdioji und dem neu gesetzten Passwort klappt; danach Passwort ändern
- [ ] Hoher Ping: Meldung „Deine Verbindung ist gerade zu langsam“ statt stillem Abbruch
- [ ] Login-Bildschirm: kein Charakter hinter dem Fenster sichtbar
- [ ] Charakterauswahl: Charakter steht auf dem Boden (nicht schwebend) mit Kleidung, Gesicht, Gesichtszügen, Bart/Make-up, Tattoos und Accessoires wie im Spiel; Wechsel zwischen Charakteren zeigt jeweils den richtigen; nach „Einreisen“ sichtbar

### Betrieb und Datenbank
- [ ] Backup alle 4 Stunden im Ordner `Backups`; nach 14 Tagen werden alte Backups ausgedünnt
- [ ] Startlog: „Backup vor Datenänderung: …_vor-migration.sql“ und Migration V019 angewendet; Datei liegt im Backup-Ordner
- [ ] Nach dem nächsten Start: Migration V027 (`log_license_ban`) angewendet
- [ ] Startlog V028: „13316 Kleidungsstücke angelegt“, „27480 Kategoriezuordnungen“, „165 Fahrzeugmodelle angelegt“, danach „Kategorieware (27480)“ beim Laden der Kleidungsläden

### Testserver-Schnellmodus
- [ ] Mit `islandv_testserver true` + `islandv_quicktest true`: Startlog zeigt „TESTSERVER-SCHNELLMODUS AKTIV“ und die Liste
- [ ] Ladenraub allein möglich, Gangwar ohne Gegner, Weed nach ~4 min fertig, Payday nach 2 min, Tod → Krankenhaus nach 90 s
- [ ] Ohne `islandv_quicktest`: alles wie vorher (Stichprobe Gangwar-Cooldown 180 min)

## 2. Oberfläche und Steuerung

### Design Neu/Alt
- [ ] Handy → Einstellungen → Design: Neu/Alt/Standard schaltet sofort um; nach Relog bleibt die Wahl
- [ ] `/design neu|alt|standard` mit Rückmeldung <!-- auto: cmd=/design -->
- [ ] Server-Standard im Einstellungs-Panel ändern: Spieler mit „Standard“ wechseln sofort
- [ ] Neu: Inventar, Shop, Garage, Geldautomat modern; alle übrigen Fenster lesbar
- [ ] Ja/Nein-Abfrage: beide Knöpfe gleich breit, Schrift gut lesbar, Nein mit X-Symbol (auch im Design „Alt“)
- [ ] Schließen-X (Garage, Haus, Lager, Tankstelle): rechts bündig, Symbol mittig, Hover rötlich
- [ ] Kleidungsmenü, Geldautomat, Firmenverwaltung: keine grellen Vollflächen mehr
- [ ] Roulette: Filz mit Goldlinien, Zahlen als Chips, Einsatz-Knöpfe; Setzen funktioniert wie bisher
- [ ] Unternehmen gründen, Lifeinvader-Werbung, Taxi-Dienst: Karte mit Markenfarbe, Eingaben und Knöpfe funktionieren
- [ ] Geldautomat: Kontobewegung neueste oben; Überweisung/Auszahlung/Einzahlung mit weißer Schrift und weißem Symbol
- [ ] Design „Alt“: alle Fenster exakt wie bisher

### HUD und Meldungen
- [ ] Außer Dienst: Rundmeldung, Sperrzone, Orten, Zelle, Führerschein/EH-Schein gehen nicht; im Dienst wie bisher; zweite Rundmeldung innerhalb 30 s → Hinweis
- [ ] Akte: eigene Einträge lassen sich nicht löschen
- [ ] SMS mit Standort: kommt genau einmal an; normale SMS und Roulette-Einsatz ebenfalls nur einmal
- [ ] Handy-Überweisung: Empfänger per „Vorname Nachname“ (Groß-/Kleinschreibung egal); falscher/mehrdeutiger Name oder an sich selbst → Hinweis
- [ ] Berg am Anwesen von Devin Weston (Tongva Hills): Gelände sichtbar, kein Durchfallen; auch Vinewood-Hills-Abschnitte ohne Lücken
- [ ] Schnell trennen und sofort wieder einloggen: Geld, Inventar und Position wie beim Verlassen
- [ ] Zweimal gleichzeitig mit demselben Account einloggen: einer wird getrennt
- [ ] Verbindung genau beim Payday trennen: Abrechnung vollständig (KFZ-Steuer, Miete, Lohn im Kontoauszug)
- [ ] Auto-Restart (12:00/02:00, nur mit txAdmin): Leitstelle/Anrufe werden wie beim normalen Verlassen beendet
- [ ] Autohaus mit Gutschein bei ausverkauftem Modell: Gutschein bleibt, Geld zurück
- [ ] Verwahrstelle: Abholen zieht 5000 $ ab, ohne Geld kein Abholen
- [ ] Handy ohne Handy-Item oder im Flugmodus: SMS/Notruf gehen nicht raus
- [ ] Gefesselt: Inventar/Handy/Einsteigen gesperrt; nach dem Lösen sofort wieder möglich (ohne Reconnect)
- [ ] Slots: gewählter Einsatz bleibt nach einer Runde; zu weit weg → Meldung, Walzen stoppen
- [ ] Tanken: nach vollem Tank/ESC keine Fehler, erneutes Tanken geht
- [ ] Zeigen (B) im Sprung loslassen → danach wieder nutzbar
- [ ] Tod (z. B. /kill oder Sturz): Charakter liegt am Boden und krümmt sich (keine Animation aus der Animationsliste); im Koma andere Liegepose (regungslos); nach Wiederbelebung/Respawn steht er normal; im RTW keine Liegeanimation
- [ ] Admin öffnet Tablet ohne Tablet-Item: keine Tablet-Animation; mit Item wie bisher
- [ ] HUD oben rechts (Design Neu): Geld, Funk, Sprachreichweite, Datum/Uhrzeit, Essen/Trinken/Training mit Balken; Design Alt unverändert
- [ ] HUD liegt hinter offenen Fenstern (z. B. Animationen)
- [ ] Sprachreichweite wechseln (Flüstern/Normal/Schreien/Megafon): Kreis am Boden um den Charakter zeigt ca. 3 s die Reichweite (3/9/27/63 m), folgt beim Laufen, blendet weich aus; nach dem Einloggen kein Kreis
- [ ] Benachrichtigungen: Erfolg grün, Fehler rot, Info gelb; Ankündigungen im neuen Design; Staats-Rundmeldung blau
- [ ] `/announce Test` rot, `/announce Test blue` blau (Text ohne „blue“) <!-- auto: cmd=/announce -->

### Laufen mit offenen Fenstern
- [ ] Kleidung an-/ausziehen (Inventar): man kann dabei laufen; Schuhe ausziehen färbt nur „Schuhe“, „Weste“ ändert sich erst beim eigenen Klick
- [ ] F6 blendet den Mauszeiger ein und mit F6 wieder aus (auch ohne offenes Fenster und mit Handy/Tablet)
- [ ] Animationsmenü (N gehalten): laufen geht weiter
- [ ] Handy (F2), Tablet (F3), Funk (F4), Animationen (F5) offen: laufen und sprinten geht; Maus bewegt nur den Zeiger, kein Schießen/Zielen/Springen
- [ ] In ein Textfeld klicken: Figur bleibt stehen, Buchstaben landen nur im Feld; nach Klick daneben wieder laufen
- [ ] F2/F3/F4/F5 schließt das jeweilige Fenster einmal, ohne es sofort wieder zu öffnen

### GTA-Pausenmenü (ESC)
- [ ] ESC-Menü öffnen: HUD, Island, Benachrichtigungen und offene Fenster unsichtbar; nach dem Schließen wieder da
- [ ] Im ESC-Menü mit Pfeiltasten blättern: Funk ändert sich nicht, keine IslandV-Taste (F2, J, N …) wirkt
- [ ] Funk-PTT halten, ESC öffnen, loslassen: Funk endet
- [ ] Funken im Fraktionskanal und im Staatsfunk (100–110, 911) bzw. Spezialkanal: Name erscheint rechts im HUD; öffentlicher Kanal: kein Name

## 3. Handy

### Öffnen und Dynamic Island
- [ ] F2 ohne Anruf: Handy fährt ganz von unten herein, wegstecken fährt es ganz hinaus
- [ ] F2 schnell zweimal hintereinander: Handy funktioniert danach normal (Apps laden)
- [ ] Ohne Ereignis keine Island; ohne Handy im Inventar nie eine Island
- [ ] SMS und Gruppennachricht: Island fährt für einige Sekunden hoch („Name: Text“, lange Texte laufen durch), dann wieder weg
- [ ] F4 bei eingestecktem Handy: Funkgerät liegt frei
- [ ] Darstellung bei verschiedenen Auflösungen

### Anrufe
- [ ] Eingehender Anruf: Island fährt hoch („Anruf: …“, „J / N“); J nimmt an, N lehnt ab
- [ ] Ohne Anruf: J = Sirene/Helm, N = Animationsmenü wie gewohnt
- [ ] Laufendes Gespräch, Handy eingesteckt: Island zeigt Name/Nummer und Dauer; Gespräch läuft weiter
- [ ] Gespräch endet bei beiden: Flugmodus an, Handy wegwerfen/weitergeben, Tod
- [ ] Lautsprecher-Knopf: wird grün; Spieler ≤ 4 m hören den Partner und er hört sie; weiter weg hört nichts; erneuter Knopfdruck/Auflegen schaltet ab

### Gruppen
- [ ] App „Gruppen“: Gruppe mit Name und Nummern anlegen → alle sehen sie, Ersteller ist Main-Admin
- [ ] Nachricht senden: andere Mitglieder bekommen Ton und sehen sie live; Flugmodus: „Kein Netz“
- [ ] Mitglieder: Admin ernennen/entziehen, Main-Admin übertragen, entfernen (Admin nur Mitglieder), hinzufügen, umbenennen
- [ ] Main-Admin verlässt → dienstältester Admin wird Main-Admin; letzter verlässt → Gruppe weg
- [ ] Neustart: Gruppen, Rollen und Verlauf bleiben
- [ ] Gruppenanruf: andere klingeln (J tritt bei, N lehnt ab); Annehmen → alle hören sich; nach 30 s Klingeln vorbei
- [ ] Laufendem Gruppenanruf beitreten; Auflegen bis einer übrig → Anruf endet; währenddessen 1:1 anrufen → besetzt
- [ ] Lautsprecher im Gruppenanruf: Umstehende hören alle Teilnehmer und werden gehört

### Apps und Einstellungen
- [ ] Anrufen (Wähltasten rund), Nachrichten (eigene Blasen blau), Kontakte, Verlauf, Notruf, Profil, Banking im Design Neu; App-Symbole als farbige Kacheln
- [ ] Startbildschirm mit vielen Apps: lässt sich scrollen, keine Beschriftung (z. B. „Profil“) mehr über dem Rand/Home-Balken
- [ ] Profil-App: Geburtstag nur als Datum (TT.MM.JJJJ), ohne Uhrzeit
- [ ] Nachrichten: Kontakt → SMS (noch kein Chat) → Standort-Knopf: Empfänger bekommt den Standort, Chat erscheint bei beiden; danach normale SMS im selben Chat; kein Standort landet im vorher geöffneten Chat
- [ ] Hintergrundbild wählen → Startbildschirm und Apps zeigen es; nach Relog noch gewählt; „Standard“ = Verlauf (Neu) bzw. bg1 (Alt)
- [ ] Einstellungen → Blips: Kategorie aus/an wirkt sofort auf Karte und Minimap und bleibt nach Neuverbinden
- [ ] Banking: 10.000 $ an andere Kontonummer → eigenes Konto −10.100 $, Empfänger +10.000 $, beide bekommen eine Meldung; Umsätze neueste oben
- [ ] Überweisung 999 $, 1.000.001 $, an eigenes Konto, ohne Deckung → abgelehnt mit Hinweis, kein Geld bewegt

## 4. Tablet und Fraktionen

### Tablet allgemein
- [ ] F3: Tablet blendet ein, Uhr, Dock unten, Apps öffnen; Schließen blendet aus
- [ ] Tablet (Neu) ist breiter; Support-App und Fraktions-Apps füllen die Breite
- [ ] LSPD/FIB/LSMD/GOV/Army/Fahrschule/Special/Darknet/Unternehmen/Support/Fahrzeuge: Kopfzeile in Fraktionsfarbe, Kacheln, Reiter, Knöpfe lesbar, Dienststatus gut erkennbar
- [ ] Streifen-Reiter: Inhalt überlappt die Reiterleiste nicht
- [ ] „Neue Streife erstellen“/„Bearbeiten“: Fahrzeug per Auswahlliste (Modell – Kennzeichen, nur ausgeparkte Fraktionsfahrzeuge); belegte Fahrzeuge ausgegraut; frisch ausgeparktes Fahrzeug erscheint beim erneuten Öffnen
- [ ] Mitfahrt: z. B. PD wählt „Mitfahrt bei FIB/GOV/ARMY/LSMC“ – Streife zeigt „Mitfahrt bei …“, kein Orten-Knopf, kein Leitstellen-Blip; eigene Fraktion nicht wählbar
- [ ] Streifen-Mitglieder: Rang vor dem Namen (nur bei Online-Mitgliedern)
- [ ] Special Units: keine Reiter „Rundmeldungen“ und „Notrufe“ mehr; Übersicht, Streifen, Einsatz, Verwaltung wie bisher
- [ ] Keine LSC-App im Tablet
- [ ] Darknet und Fahrschule: Rang hoch/runter bleibt nach Reconnect bzw. Neustart erhalten; auch bei Offline-Mitgliedern; Fahrschule nicht unter Rang 1
- [ ] Rauswurf aus der Fraktion (Tablet-Kick oder /sf): war die Person Leitstelle, wird die Leitstelle freigegeben; sie verschwindet aus allen Streifen
- [ ] Verwalten: keine schwarzen Ecken; SWAT/FMEDIC grün wenn aktiv, rot wenn nicht; Rang+ grün, Rang−/Kick rot; Einzelrechte per Häkchen

### Staatsfraktionen
- [ ] Rang 10+ im Dienst: Apps der anderen Staatsfraktionen sichtbar, nur Übersicht und Streifen; Orten/Anfordern geht, Erstellen/Bearbeiten/Löschen nicht
- [ ] Notrufe: bei mitgesendeter Nummer Telefon-Knopf (LSPD/FIB/LSMC/Army/Gov) ruft den Anrufer an; ohne Nummer kein Knopf
- [ ] GOV/Army-Laptop: Häftlingsliste
- [ ] Army: „Verwalten“ hat FMEDIC (ab Rang 11) wie SAPD/FIB; Feldmedic kann Defibrillator im Army-Lager nehmen und am OP-Platz wiederbeleben; GOV ohne FMEDIC
- [ ] Army (Sand) und GOV (Grau): gleicher Aufbau wie SAPD – Reiterfolge, fünf Kacheln, Mitgliederkarten, „Verwalten“-Fenster mit Rechten/SF bzw. SecSer/Rang/Kick
- [ ] Sperrzone: Radius 10–500 m, Kartenkreis so groß wie der Radius; ungültiger Radius → Hinweis im Formular
- [ ] Munition auswerten: 10 s Balken mit Animation, E bricht ab (Meldung, Beweis bleibt); danach Minigame; Reihenfolge-Spiel zeigt gleiche Tasten getrennt, „Schritt x von 3“
- [ ] Auswertung mit ESC/„Abbrechen“ schließen: Meldung, Beweis bleibt, nicht eingefroren, Mauszeiger weg; erneut starten klappt

### Akte und Lizenzen
- [ ] Einsperren: Akte ist danach leer; in der Akte unter „Archiv (letzte 30 Tage)“ stehen die Einträge mit „Inhaftierung (x Min.)“, wer eingesperrt hat und wann
- [ ] Akteneintrag löschen bzw. Bußgeld per E-Mail bezahlen: Eintrag erscheint im Archiv mit „Aus der Akte gelöscht“ bzw. „Bußgeld bezahlt“
- [ ] Archiv-Einträge älter als ein Monat verschwinden (spätestens eine Stunde nach Ablauf bzw. zwei Minuten nach Serverstart)
- [ ] Lizenz vorhanden → „Entziehen“; danach „Nicht vorhanden“ + „Sperre verhängen“
- [ ] Gesperrt → „Gesperrt bis …“, „Verlängern“, „Sperre aufheben“ nur ab Rang 10; gesperrte Lizenz kann nicht ausgestellt werden (Fahrschule, Waffenschein)
- [ ] Waffenschein: Knopf „Ausstellen“ in der Akte; Leitung (Rang 10+) kann, Mitglied ohne Recht nicht; nicht an sich selbst
- [ ] Waffenschein-Schalter am PD: kein Kauf mehr, Hinweis

### Rechte, Lager, Funk
- [ ] DMV-Leitung gibt Rang 1 „LKW-Führerschein“ → Rang 1 kann LKW ausstellen; Entzug → wieder abgelehnt
- [ ] Gang-Leitung gibt Rang 3 „Aus dem Lager entnehmen“ → Entnahme klappt; ohne Recht nicht
- [ ] SAMD Rang 5 mit Erste-Hilfe-Recht kann den Schein ausstellen; Nicht-Leiter sehen den Block nicht
- [ ] GOV/Army: Rechte im „Verwalten“-Fenster nur ab Rang 10; eigener Eintrag/gleicher Rang nicht änderbar
- [ ] Fraktionslager: in der Basis mit I öffnen, einlagern, ab Rang 10 entnehmen; LSPD-Lager nur mit genug Beamten
- [ ] Funk-HUD im Fraktionskanal (z. B. 1001): PTT → grüner Eintrag beim anderen, loslassen → grau, nach 3 s weg; Dauerfunk blau; Rang 10+ mit ★
- [ ] Freier Kanal (z. B. 4242) und Staatskanal 100 → kein Funk-HUD; 6 Sprecher → nur 5 angezeigt

### Radar und Abfangen (Coast Guard / Air Force)
- [ ] Admin im Kontrollturm: `/radarstation add 15 Tower Zancudo`, `/radarstation list` <!-- auto: cmd=/radarstation -->
- [ ] Spieler im Turm: Blips aller ausgeparkten Boote/Helis/Flugzeuge mit Modell und ID; außerhalb des Radius weg (≤ 5 s)
- [ ] Spieler in Army-Heli/-Boot: gleiche Blips, alle 30 s aktualisiert; im Army-LKW oder privaten Heli keine
- [ ] `/abfangen` ohne Radar-Blips → Hinweis; mit Blips: alle Mitglieder sehen roten Blinker, 4× aktualisiert, nach 2 min weg <!-- auto: cmd=/abfangen -->
- [ ] Erneut `/abfangen` innerhalb von 3 min: Abklingzeit; Zivilist: „nur für Fraktionen“

### Heat, Razzia, neutrale Händler
- [ ] Gang produziert/bestellt/kocht/verkauft → `/heat` zeigt steigenden Wert für f:<Gang>
- [ ] Dealer-Menütitel „Dealer · Heat X (+Y %)“, Preise steigen mit der Gang-Heat
- [ ] Ab 40: SAPD/FIB im Dienst bekommen „Anonymer Tipp“ mit rotem Gebiet; ab 80 „Razzia-Hinweis“
- [ ] „Informant bestechen“: 10.000 $, −25, zweites Mal erst nach 1 h
- [ ] Polizist (Rang ≥ 5, mind. 4 im Dienst) drückt F10 am Gang-Händler → Razzia-Kampf
- [ ] Staat gewinnt: Händler neutral, Gang-Heat 0, „dicht gemacht … in X min“; F10 einer Gang abgelehnt
- [ ] Nach 3 h: Gang (Rang 10) drückt F10 am neutralen Händler → gehört sofort der Gang
- [ ] Neustart: Heat und Schließung bleiben erhalten

## 5. Wirtschaft

### Geld
- [ ] HUD, Inventar, Geldautomat, Handy-Banking, Fraktionsbank zeigen ganze Dollar mit Tausenderpunkt
- [ ] Geldautomat: 250,5 abheben → 251 $; 0,3 → abgelehnt; Shop/Kleidung/Friseur/Tankstelle rechnen ganze Dollar
- [ ] Payday ohne Cent; verheiratet zur Miete: Vermieter bekommt 80 %

### Farming
- [ ] Legales Feld betreten: Hinweis „Du siehst …, die man sammeln kann“, persönlicher Sammelpunkt erscheint
- [ ] In den Punkt laufen startet das Sammeln automatisch (Animation blendet weich ein, Balken läuft genau so lange wie der Takt); danach nächster Punkt; Feld verlassen → Punkt weg
- [ ] E während des Sammelns bricht ab (weich, kein Ertrag); am selben Punkt kein zweiter Autostart, erneut E startet wieder
- [ ] Punkte liegen als Runde im Feld: man läuft im Kreis, nicht hin und her
- [ ] Sammelpunkt nur am Boden (Scheibe + Ring, kein schwebender Pfeil) und als kleiner grüner Punkt „Sammelpunkt“ auf Karte/Minimap; verschwindet beim Verlassen des Feldes
- [ ] Zu schnell zum Punkt (Teleport): „Nicht so schnell!“; volles Inventar oder ohne Werkzeug: keine Ernte; im Fahrzeug nicht
- [ ] Kokafeld betreten → „Du merkst hier etwas komisches.“ einmal; als Beamter im Dienst nicht; kein Blip
- [ ] Karte: Feld 801, Verarbeiter 365, Verkäufer 478 in Produktfarbe (Orange orange, Wein dunkelrot, Dreck braun …); nah beieinander nur ein Blip („A / B“)
- [ ] Keine Blips für illegale Felder, Verarbeiter und Händler (auch auf dem Testserver)
- [ ] Wein-Verarbeiter braucht 120 s je Durchlauf, nur solange man online ist; Dreck-Käufer zahlt 3,60 $ je Stück
- [ ] Profil-App zeigt „Farming-Skill“ (z. B. „Orange – Stufe 1 (25 / 1.000 Ernten)“); nach 1.000 Ernten Stufe 2, nach 2.000 Stufe 3; bleibt nach Relog
- [ ] Mit Skill Orange woanders farmen → Profil zeigt neue Farm, Orange auf Stufenanfang zurück
- [ ] Dreck sammeln: kein Skill-Fortschritt, kein Skill-Bonus

### Kleidungsläden (Kategorien)
- [ ] Karte: Blips heißen „Ponsonbys“, „Binco“, „Suburban“, „Discount Store“, „Maskenladen“, „Hutladen“, „Juwelier“; Binco in Textile City und Vespucci
- [ ] Zwei Läden derselben Kategorie (z. B. Suburban Hawick und Del Perro): gleiches Angebot, gleiche Preise; Binco teurer als Discount Store
- [ ] Maskenladen nur Masken, Hutladen nur Hüte, Juwelier Brillen/Ohrringe/Uhren/Armbänder/Ketten; in jedem Laden die Kategorie „Körper“
- [ ] Als Mann und als Frau je ein neues Teil kaufen (Vorschau passt, Kauf über Zahlungsfenster, danach in der Umkleide anziehbar)
- [ ] Stichprobe neue Teile: Name verständlich, Teil sieht wie Alltagskleidung aus (keine Uniform/kein Kostüm); Auffälliges notieren
- [ ] Bademoden-, Casino- und Event-Läden verkaufen weiter ihr eigenes Angebot
- [ ] Neues Fahrzeug spawnen (z. B. `/veh omnisegt`, `/veh manchez3`, `/veh trailers5`): richtige Art (Auto, Motorrad, Anhänger), Elektro tankt an der Ladesäule

### Jobs und Dienste
- [ ] Rathaus: Job annehmen, Job kündigen während der Arbeit (Fahrzeug weg, Checkpoint weg)
- [ ] Garage: X-Menü Einparken während der Fahrt → „muss stehen“; aus anderem Auto → „Steig zuerst aus“; Fahrzeug weit weg → abgelehnt

## 6. Welt und Events
- [ ] Kartenlücken: Canyon-Fluss und Vinewood-Haus sichtbar
- [ ] Auf NPC schießen / Auto klauen → keine Sterne, keine KI-Polizei
- [ ] Lange sprinten/schwimmen → Ausdauer nie leer
- [ ] Laden-, Job- und Händler-NPC anrempeln und schlagen: bleibt stehen, reagiert nicht, wehrt sich nicht – auch nach erneutem Einstreamen; Ladenraub und Shop weiter nutzbar
- [ ] /anim-Animationen: weicher Übergang; Item benutzen und mit E abbrechen: Animation läuft weich aus
- [ ] Sperrzone per Rundmeldung: Kreis blinkt rot/blau, nach Aufheben weg
- [ ] Wegpunkt setzen (Karte, Orten): Wegpunkt und Route im IslandV-Blau #4f6c82 (wie das alte Design)
- [ ] 24.12.: Schnee (XMAS) und Fußspuren; 27.12. zurück zum vorherigen Wetter; Ostereier nur Karfreitag–Ostermontag
- [ ] `/ev create Rennen` → alle bekommen Hinweis; `/eventjoin`; `/ev tp`; `/ev back`
- [ ] `/ev points Vorname Nachname 5`, `/eventtop`; `/ev reward 1 1000` zahlt aufs Konto; `/ev end` meldet Rangliste

## 7. Charakter
- [ ] Elternporträts im Creator sichtbar; Farbpaletten zeigen echte Haar-/Makeup-Farben, Auswahl wirkt sofort
- [ ] Maus dreht den Charakter flüssig, Mausrad zoomt, Kamera-Knöpfe mit weichem Übergang
- [ ] Regler ziehen: live; Rückgängig nimmt den ganzen Zug zurück; „Zufall Bereich/Alles“, „Zurücksetzen“
- [ ] „Einreisen“ mit nicht angesehenen Bereichen: Hinweis, zweiter Klick reist ein; nach Relog alles gespeichert, Server-Log ohne „Creator-Paket … verworfen“
- [ ] Haaransatz: Übergang sichtbar, Tattoos bleiben; andere Spieler sehen ihn (auch nach Friseur)
- [ ] Friseur: Frisur aus Liste, Farben, Preis stimmt; gekauft wird die zuletzt gewählte Auswahl; zu wenig Bargeld → Hinweis
- [ ] Schönheitsklinik: nur erlaubte Bereiche; Regler schnell ziehen, danach stimmt das Aussehen
- [ ] `/recreatechar`: Creator mit eigenem Aussehen, ohne Kleidung-Reiter; „Fertig“ → neues Gesicht, alte Kleidung, alter Ort/Dimension
- [ ] Während der Neuerstellung ausloggen → beim Login am alten Ort, Creator öffnet sich wieder; `/restorechar` holt das alte Aussehen zurück

## 8. Kampf und Anti-Cheat
- [ ] Kopfschuss mit Pistole, Gewehr und Sniper macht nicht mehr Schaden als ein Körpertreffer
- [ ] Normal spielen (laufen, fahren, fliegen, Fallschirm, Boot, Zug, getragen werden, Garage, Häuser, Jumppoints, Respawn): keine „Verdacht“-Meldungen
- [ ] 30 s geradeaus sprinten → keine Meldung, kein Checkpoint-Prison
- [ ] Admin: /tp, /goto, /gethere, /getveh mit Insassen, Noclip im Admindienst – keine Meldungen
- [ ] Halloween-Event: Fahrzeug-Explosionen lösen nichts aus
- [ ] Kopfschuss-Quote: mit /acinfo prüfen, ob Kopftreffer erkannt werden (`hitComponent` 20)
- [ ] Godmode-Prüfung: Schusswechsel, Medikit/Weste im Kampf, Paintball – keine Erkennung
- [ ] Großer Geldzugang (z. B. Hausverkauf) → nur Hinweis „Geldsprung“ im Team, keine Strafe
- [ ] Prison: Waffe ziehen und Inventar öffnen geht nicht; nach Entlassung Waffen wieder da
- [ ] Checkpoint-Prison: Bereich verlassen, ins Fahrzeug steigen, Relog – jeweils zurück am Start

## 9. Admin und Support

### Befehle
- [ ] `/veh`, `/dv`, `/fixveh`, `/getveh`, `/gotoveh`, `/revive`, `/reviveall`, `/uncuff`, `/rocket`, `/giveitem`
- [ ] `/createdv` und `/refreshvehicles` (Testserver, Level 7)
- [ ] `/warn`, `/warns`, `/unwarn`: Verwarnung beim Spieler, Liste, Zurücknehmen zählt neu <!-- auto: cmd=/warn cmd=/warns cmd=/unwarn -->
- [ ] `/tban Vorname Nachname 1 Test`: Spieler nach 10 s getrennt, Login nennt Ablaufdatum, danach wieder möglich; `/unban` hebt auch den Zeitbann auf
- [ ] `/acinfo`, `/acpardon`, `/acrelease` (Prison beendet, Geld erstattet, Akte −1), `/acnote`, `/acset`; `/cpjail` mit 1–8 Checkpoints
- [ ] `/fraktionsfahrzeuge`: Setzen (Fraktion, Garage, Modell, Menge) → Fahrzeuge in der Fraktionsgarage; Übersicht; Löschen mit Bestätigung (auch ausgeparkt verschwindet)

### Rechte und Protokoll
- [ ] `/rechte` (nur Projektleiter): Suche/Kategorie, Häkchen wirken sofort, Rang zurücksetzen <!-- auto: cmd=/rechte -->
- [ ] Ohne gesetzte Häkchen darf jeder Rang genau das, was er vorher durfte (Supporter /kick ja, /ban nein)
- [ ] Zusatzrolle vergeben (Eventverwaltung, Gamedesign) → Meldung, Befehle erlaubt; Entziehen wirkt sofort
- [ ] Admin-Log: jede Admin-Handlung erscheint, mit Rang, Ort, Dimension und Ziel-Account; Discord-Kanal `admin` bekommt sie gesammelt

### Support-Laptop (Adminpanel)
- [ ] Spielerliste → Adminpanel: breit, Daten, Verwarnungen, letzte Admin-Aktionen, Kopfzeile sichtbar
- [ ] Rang 3: nur Teleport/Kick/Verwarnen/Chat; Rang 7: alles
- [ ] Geld geben/nehmen (Bar/Bank) mit Grund, Spieler bekommt Hinweis, Admin-Log mit Vorher/Nachher
- [ ] Teleport an Koordinaten, Admin-Knast, CP-Prison, Charakter neu erstellen aus dem Fenster
- [ ] Zeitbann mit Dauer und Grund (ab Rang 4): Spieler wird gekickt, Login danach gesperrt
- [ ] Charaktere: „x von y erlaubt“ sichtbar; Anzahl setzen (ab Rang 6, in /rechte änderbar), weniger als vorhandene nicht wählbar; Admin-Log
- [ ] Anti-Cheat-Akte ab Rang 3; Vermerk setzen/löschen; Rang 6 „Strafe aufheben“/„Akte zurücksetzen“ erst nach zweitem Klick
- [ ] Reiter „Anti-Cheat“: Schwellen sichtbar; ab Rang 8 speichern, ungültige Werte abgelehnt; Admin-Log

### Einstellungen und Balancing
- [ ] `/settings`: ohne Rang 8 abgelehnt; Payday-Intervall 30 min, Gangwar-Cooldown wirken; ungültige Zahl abgelehnt; „Standard“ setzt zurück; nach Neustart erhalten; Admin-Log vorher/nachher <!-- auto: cmd=/settings -->
- [ ] `/balance`: Rang 7 ansehen, Rang 8 ändern; Faktor Pistol 0,5 spürbar; Rückgängig; Admin-Log/Webhook mit Vorher/Nachher <!-- auto: cmd=/balance -->
- [ ] Handling sultan `fBrakeForce`/`fInitialDriveForce` → als Fahrer sofort spürbar; leer → Standard; Neu-Einsteigen übernimmt Werte

## 10. Gesamt-Fehleranalyse (12.12.2026)
- [ ] Pistole + Heavy Pistol: mit einer schießen, beide einpacken – Magazine entsprechen der tatsächlich übrigen Munition
- [ ] Revolver/Machinepistol/Mk2-Waffen: Munition wird beim Schießen korrekt abgezogen (Munitionstyp-Zuordnung)
- [ ] Fahrzeugschlüssel weitergeben, Server neu starten: Schlüsselinhaber kann auf-/abschließen und starten
- [ ] Lagerhalle/Fahrzeug per Makler verkaufen: alte Schlüssel funktionieren nicht mehr
- [ ] Fraktionskasse abheben bei knappem Stand: kein Minus
- [ ] Im X-Menü sterben: danach Kamera frei, X/N funktionieren wieder
- [ ] Handy offen, aus dem Fahrzeug geworfen: Mauszeiger weg, Handy-Animation endet
- [ ] Gefesselt mit offenem Handy: Fesselanimation bleibt
- [ ] Admindienst verlassen mit Noclip: Noclip und Unsichtbarkeit aus
- [ ] Notruf annehmen/Rundmeldung außer Dienst: abgelehnt
- [ ] Inhaftieren, danach Bußgeld-Mail bezahlen: kein Geld abgebucht
- [ ] Gruppenanruf, Teilnehmer stirbt: aus dem Anruf entfernt
- [ ] SMS an neue Nummer, sofort zweite SMS: beide kommen an
- [ ] ATM: Betrag mit Komma („50,5“) einzahlen/überweisen funktioniert
- [ ] Megafon im Dienst, Dienst beenden: Reichweite zurück auf Normal

## 11. Rekrutenrang und Fraktionssperre (12.12.2026)
- [ ] SAPD/SAMD/Army einladen: neues Mitglied hat Rang 0, Laptop/Ausweis zeigen „Rekrut“; Befördern auf Rang 1 möglich, Herabstufen unter 1 nicht
- [ ] Rekrut (Rang 0) kündigen: keine Fraktionssperre, sofort neu einladbar
- [ ] Rang 1 am selben Tag kündigen: 7 Tage Sperre; nach 3–7 Tagen: 3 Tage; nach mehr als 7 Tagen: keine
- [ ] FIB/DOJ/DMV/Gang einladen: weiterhin Rang 1, alte Sperrregel
- [ ] Support-Laptop → Spieler: „Fraktionssperre bis …“ sichtbar, „Fraktionssperre aufheben“ hebt sie auf (nur mit Recht remfs, in /rechte einstellbar)

## 12. Offene Punkte und Migrationen V032–V040 (12.12.2026)

- [ ] Serverstart: Konsole zeigt V032–V040 ohne FEHLER-Zeilen (Backup vorher angelegt)
- [ ] FIB-Einladung: neues Mitglied ist „Rekrut“; Kündigung als Rekrut ohne Sperre, ab Rang 1 gestaffelt
- [ ] Gang-Einladung: „Rekrut“; Kündigung als Rekrut nach 1 Tag → 7 Tage Sperre
- [ ] Darknet-Kick nach 5 Tagen → 3 Tage Sperre; Darknet-Logos sichtbar
- [ ] Charaktererstellung bis „Fertig“ normal durchlaufen
- [ ] Fahrzeug parallel einparken und abschleppen lassen → Meldung „passiert gerade schon etwas“
- [ ] Labor aufbrechen: Beute 5–15 %, auch aus Lagern von Offline-Mitgliedern; nach 30 min kein Zugriff mehr
- [ ] Zwei Läden kurz hintereinander überfallen → zweiter Raub mit Restzeit abgelehnt
- [ ] Fraktion: Chat-Sperre während Eingabefenster (chat_disable) und Freigabe danach
- [ ] `/monitor` als Admin; Discord-Warnung bei hohem Lag (optional) <!-- auto: cmd=/monitor -->
- [ ] Fraktionsbank: Rang 10 hebt über 50.000 $/Tag ab → abgelehnt mit Restlimit; Leitung bekommt Meldung ab 25.000 $
- [ ] Items 322–376 im Inventar sichtbar (Beamtenwaffen beim Einpacken)
- [ ] Szenarien Humane Labs, Staatsbank, Fleeca: Startpunkte und Lager erreichbar, Meldung an Staat
- [ ] Weed: Erntemenge nach Neustart unverändert
- [ ] Fort Zancudo: Army-Fahrzeuge landen nach Kauf in „Fort Zancudo Garage Fraktion“

## 13. Neue Systeme (12.12.2026)

- [ ] Serverstart: V041–V044 ohne FEHLER; Stichprobe Umlaute (jobs: „Gärtner“), Zancudo-Tore für Army
- [ ] Log-Aufbewahrung: am Folgetag Konsole 05:00 „Log-Aufbewahrung“ prüfen; Backup-Datei .sql.gz vorhanden
- [ ] `/acstats 7` liefert Auswertung <!-- auto: cmd=/acstats -->
- [ ] Trucker/Lieferfahrer/Bus: Job im Rathaus annehmen, Depot, eine Tour fahren, Lohn im Payday; Koordinaten (Depots, Haltestellen) prüfen
- [ ] `/support Text` → Ticket im Support-Laptop, übernehmen, antworten, Spieler sieht Antwort, `/ticket 1 Text`
- [ ] Tablet → Marktplatz: Anzeige aufgeben (Gebühr), suchen, löschen; Moderation mit Grund
- [ ] Neuer Charakter: Tutorial nach Intro, alle 7 Wegpunkte, Belohnung einmal; `/tutorial skip` <!-- auto: cmd=/tutorial event=tutorial_skip -->
- [ ] `/gebiet setzen 3 13` → Kreis in Gangfarbe; Einkommen (Schnellmodus 2 min); `/gebiete`, `/schutzgeld` an Shop 13
- [ ] Mietwagen am LSIA mieten, abschließen (L), Motor (O), Rückgabe mit Kaution; `/firmenverleih`
- [ ] Dietrich an NPC-Wagen: aufbrechen, im Wagen kurzschließen, beim Hehler (Gang) verkaufen; Spielerfahrzeug → Alarm + Leitstelle

## 14. Fehlerrunde (13.12.2026)

- [ ] FIB-Mitglied im Dienst suspendieren → Dienstwaffen weg, Zivilwaffen bleiben; dasselbe bei GTF-Entzug und Army/DOJ-Kündigung
- [ ] Neuer Charakter: Creator abschließen, herumlaufen, reconnecten → Position gespeichert
- [ ] Waffe nachladen/Resync (F8 `iv:weapon:resync` bzw. Waffenwechsel) → Munition bleibt gleich; Munitionsanzeige nach Schüssen korrekt (Cap je Typ)
- [ ] Friseur: Zahlung abbrechen → altes Aussehen, Fenster zu, beweglich
- [ ] Rang 0: Payday-Lohn, Ausrüstung am Spind, Einzahlen in Fraktionsbank; Akteneintrag löschen verweigert
- [ ] Paintball: kurz vor Rundenende sterben → am Eingang lebendig
- [ ] Kleidungsmenü (Kleidung an/aus) offen → laufen möglich
- [ ] Funk: Taste drücken → sofort hörbar, loslassen → sofort stumm
- [ ] Firmen-Mietwagen: anderes Firmenmitglied kann nicht einsteigen/einparken; Kaution bei Rückgabe
- [ ] Routenjob: normale Tour bezahlt; Teleport zum Ziel → ohne Lohn
- [ ] Gangwar an Ort einer dritten Gang → Gebiet bleibt beim Besitzer

## 15. Entscheidungen 13.12.2026

- [ ] Serverstart: V045 (Jumppoint 22 → Army) und V046 ohne FEHLER
- [ ] Visum 3: Einladung annehmen → Rang 0; Beförderung auf Rang 1 mit Visum 3 abgelehnt (Staat ab 4, Gang ab 5)
- [ ] Payday als Rekrut: 90 % des Rang-1-Lohns
- [ ] Dritten Verarbeiter befüllen → Meldung „höchstens 2“; Gold seltener
- [ ] Camper: Besitzer/Gang offline → kocht nicht; zwei Camper einer Gang → nur einer kocht
- [ ] Busfahrer ohne Personenbeförderungsschein → abgelehnt
- [ ] Diebstahl Spielerfahrzeug: Eigentümer + Schlüsselinhaber bekommen Wegpunkt, LSPD-Laptop Notruf „Modell (Kennzeichen)“ mit Route; teures Auto dauert länger
- [ ] Gestohlenes Auto in der Verwahrstelle: „kostenlos abholen“, auch nach Serverneustart

## 16. Neue Systeme und Wünsche 13.12.2026

- [ ] Serverstart: V047–V054, V056, V058 ohne FEHLER; Index `uq_characters_dienstnummer` vorhanden
- [ ] Unsichtbarer Berg (Tongva Hills): GTA komplett neu starten, dann `/mapdiag` an der Stelle, Ausgabe weitergeben; `/mapdiag ipl hei_cs1_05 aus/an`; zusätzlich `/mapdiag weston an` am Anwesen (ca. -2600/1875/166): Hang und Anwesen sichtbar/begehbar? Ergebnis (Weston-Kandidaten aktiv x/15) weitergeben, danach `/mapdiag weston aus`
- [ ] Marktplatz: Klick auf fremde Nummer → Handy-Anrufansicht; Inserent nur „V. N.“; Gebühr nur vom Konto, bei zu wenig Guthaben nichts gebucht
- [ ] Laptop-Übersicht/Mitgliederliste, Taxi-App: Nummer anklicken ruft an; Leitstellen-Notruf-Button weiter ok
- [ ] Sperrzone mit Kartenmarker → am Marker; ohne → an eigener Position; Farben nur minimal dunkler
- [ ] Support-Chat zum Ticket: Zeilen beider Seiten sofort im Ticketverlauf; App-Antwort einmal; /close, „erledigt“, Logout beenden sauber
- [ ] Dienstnummer als R10 setzen/entfernen (auch offline), doppelte Nummer abgelehnt, unter R10 keine Box
- [ ] F2/F3: Handy rechts, Tablet links in der Hand, für andere sichtbar; weg bei Schließen, Tod, Fesseln, Einsteigen, Ragdoll, Disconnect
- [ ] Kredit: Auto/Haus finanzieren, Rate im Payday, 3 Mahnungen → Pfändung, Tilgung, Verkaufssperre
- [ ] Hypothek (Schnellmodus): Haus mit 3 Mahnungen → Hypothek-Meldung + Handy, roter Hinweis an der Haustür, Erinnerungen, `/kredit` auslösen bzw. `/kredit automatisch an`, ohne Auslösen nach 20 min verstaatlicht (Auszahlung, Meldung beim nächsten Login), `/hypothekverlaengern`
- [ ] Jagd: Jagdschein (DMV), Gewehr kaufen, Tiere im Gebiet, Ausnehmen mit Messer, Wilderei-Notruf, Wildhändler; Fisch-/Rohstoffhändler führen wieder Items
- [ ] Erfolge: Profil → Erfolge, Freischaltmeldung, /erfolge
- [ ] Weazel News: `weazel.businessId` setzen, Artikel schreiben/veröffentlichen, Werbung buchen, Moderation im Support
- [ ] Lifeinvader: Kategorie, Melden, Moderation, Anzeige nach Neustart noch da; Geldfluss-Reiter
- [ ] Lotterie, Scheidung, Haftbefehl (Ausstellen, Vollstrecken über Zelle), Taxameter, Nagelband, Boombox-Ton (Sender eintragen)
- [ ] Bau: /creategarage wirkt sofort, /buildlist, /buildmove, /buildremove mit Abhängigkeitssperre; /tuerlog als Leitung

## 17. Wünsche Runde 2 (13.12.2026)

- [ ] Megafon: B hört A bei ca. 60 m, bei ca. 70 m nicht
- [ ] Funk Kanal 200, kurzer PTT: Name erscheint sofort im HUD
- [ ] NativeUI ohne Mauszeiger: Pfeile (auch halten), Enter, ESC/Backspace; Funk und GTA-Handy reagieren nicht
- [ ] FIB-Lobby (ca. 105/-745/45): Erdgeschoss sichtbar, Jumppoints 2 und 12; `/mapdiag` zeigt FIBlobby aktiv
- [ ] L außen: Auf = 2× Hupe + alle Lichter, Zu = 1× Hupe + kurzes Licht; innen nur Lichter; zweiter Spieler sieht/hört es
- [ ] Aufschließen und sofort wieder abschließen → Abschließsignal (1× Hupe) kommt trotzdem; L schnell mehrmals → kein Hupkonzert, letztes Signal passt zum Schloss
- [ ] Akte anlegen (FIB/SAPD/DOJ/Army, Alt und Neu): Kategorien scrollen, „Vergeben“ sichtbar und wirksam
- [ ] Hypothek (Schnellmodus 20 min): Beginn nach 3 verpassten Raten, Erinnerungen, Login-Meldung, Auslösen, Opt-in, Verstaatlichung offline, `/hypotheken`, `/hypothekverlaengern` <!-- auto: cmd=/hypotheken cmd=/hypothekverlaengern -->
- [ ] Flugzeugträger (Jumppoint 99) und Mount-Zonah-Untergeschoss (Jumppoint 18) prüfen

## 18. Wünsche Runde 3 (13.12.2026)

- [ ] Funk mit Spielern verschiedener Fraktionen: Fraktionsfarben, ohne Fraktion weiß
- [ ] Special-Duty funkt: Codename schwarz auf hellem Feld, Klarname nirgends
- [ ] PTT loslassen / Dauerfunk aus: grau, nach ca. 1,5 s ausgeblendet; Werte in /settings → Funk wirken sofort
- [ ] Mehr als 5 Funker: höchstens 5 Namen, Vielredner oben
- [ ] Zweiter Kredit wird abgelehnt (Hinweis im Finanzierungsfenster); mit loans.maxActivePerCharacter = 2 möglich
- [ ] /settings: einige neue Werte ändern (garage.impoundFee, inventory.eatDrinkCooldownMinutes, heat.bribeCost) und Wirkung ohne Neustart prüfen; „Standard“ setzt zurück

## 19. Wünsche Runde 4 (13.12.2026)

- [ ] Serverstart: V059–V061 ohne FEHLER
- [x] Weston-Anwesen: `/mapdiag weston an` lädt Hang/Anwesen (ingame bestätigt 13.12.2026)
- [ ] FIB „Gesucht“: Personen ab 1 HE, ab 30.000 $ und mit Haftbefehl, auch offline; Klick öffnet Akte; Liste scrollt
- [ ] FIB R10 Verwaltung → Suspendierungen: suspendieren (Grund, Dauer/unbefristet), Ziel sofort außer Dienst, Dienst/Spezialdienst/Zivildienst gesperrt, aufheben
- [ ] Lotto: Los 50.000 $, zweites abgelehnt; 19:00–19:45 gelbe Erinnerungen; 20:00 Ankündigung ohne Namen; Gewinner-Meldung
- [ ] Kick/Kündigung/`/sf`-Wechsel: Dienstnummer und Codename leer, Verlauf „Austritt“/„Admin /sf“
- [ ] Special-Duty mit Codename funkt: Codename im HUD
- [ ] Testserver: X ins Leere → eigenes Menü (fesseln/lösen, Geld geben, durchsuchen), Lizenz/Haftbefehl an sich selbst, `/ban` auf sich abgelehnt
- [ ] Funk-Farben: FIB dunkler, GOV hellgrau, Army sandfarben

## 20. Wünsche Runde 5 (13.12.2026)

- [ ] FIB Gesucht: nur Online-Spieler, Reiter „Ortung“ weg, „Orten“ je Zeile setzt Wegpunkt, Namensfeld oben ortet beliebige Online-Spieler, Liste scrollt (Alt/Neu)
- [ ] Special Units › Verwaltung: Rang 10 / Chief setzt Codename (nur Namensteil, Präfix fest), doppelt abgelehnt (auch offline), Entfernen, Liste scrollt
- [ ] Suspendieren/Aufheben: E-Mail bei Betroffenem und Leitung (auch offline), Abzeichen „von X“ in Mitgliederlisten, Grund Pflicht in allen Apps

## 21. Wünsche Runde 6 (13.12.2026)

- [ ] Serverstart: V062 ohne FEHLER
- [ ] FIB Gesucht: „Person orten“-Feld oben wie früher, Liste darunter HE ↓ dann Bußgeld ↓
- [ ] Special-App Verwaltung: Chief ankreuzen (ersetzt alten), Commander max. 3, Leitung-Häkchen gesperrt, Zähler stimmen
- [ ] Commander/Chief: Codename ändern, in Fraktions-App Spieler in Unit aufnehmen/entfernen (Entfernen gibt Codename/Rollen frei)
- [ ] /settings: specialUnit.maxMembers/maxChiefs; fraction.memberCap.* und memberCapBad (Einladung abgelehnt bei voll, /sf nur Hinweis)

## 22. Wünsche Runde 7 (13.12.2026)

- [ ] Weston-Anwesen ohne `/mapdiag`: nach Serverneustart und GTA-Neustart Hang/Anwesen sofort da, kein Durchfallen; aus der Ferne (> 200 m) keine falschen LODs/Flackern
- [ ] GOV Rang 1–11 im Dienst: GOV-App sichtbar, keine Rang-/Kick-Knöpfe; Army Rang 1–11 entsprechend Army-App
- [ ] Akte: Eintrag mit Hafteinheiten löschen → keine Mail; reines Bußgeld vergeben/löschen → Bußgeld- bzw. Erlass-Mail
- [ ] Secret-Service-/SF-Chief oder -Commander unter Rang 12: in der eigenen App Spieler in die Unit aufnehmen/entfernen
- [ ] FIB R10: in LSPD/LSMC/DMV/GOV-App und FIB-App → Verwaltung → Mitglied „Verwalten“ → „Suspendieren“: Grund + Dauer (Std./Tage, Schnellwahl) bzw. unbefristet, Liste zeigt danach sofort das Abzeichen; ohne Grund abgelehnt
- [ ] Suspendierten erneut öffnen: Stand „bis …/unbefristet“, „von X“, Grund sichtbar; „Aufheben“ mit/ohne Grund, Liste aktualisiert; „Neu festlegen“ ersetzt die Dauer
- [ ] FIB-Verwaltungsreiter: kein Suchfeld/Formular mehr; Übersicht „Aktuell suspendiert“ mit Aufheben und „Letzte Vorgänge“ funktioniert; Suspendieren-Knopf weiterhin nur ab fib.suspendMinRank sichtbar (Alt/Neu-Design)
- [ ] `/checkliste` auf dem Testserver öffnet das Fenster (Maus an, ESC/X schließt); ohne `islandv_testserver true` kommt „Nur auf dem Testserver verfügbar.“ <!-- auto: cmd=/checkliste event=checklist_opened -->
- [ ] Checkliste: ok/Fehler und Notiz setzen, nach Relog noch da mit Name und Uhrzeit; zweiter Tester sieht die Änderung sofort
- [ ] Checkliste: Suche, Filter, Auf-/Zuklappen, Fortschritt stimmen; „Ergebnisse kopieren“ lässt sich einfügen; Fenster öffnet ohne Verzögerung
- [ ] Account: Bestehender Account verbindet automatisch ohne Login-Fenster; Discord-App geschlossen → Abweisung beim Verbinden mit Hinweis
- [ ] Account: RageMP-Account einmalig mit Name + altem Passwort verknüpfen → danach automatisch
- [ ] Account: Neuer Spieler „Neuen Account erstellen“ → Name aus Discord; nicht im Discord → Abweisung mit Einladungslink (Bot eingerichtet, Log „Discord-Mitgliedsprüfung aktiv“)
- [ ] Account: zweiter Account vom selben PC → Team bekommt Multiaccount-Hinweis, kein Kick; gebannte Discord-ID mit neuer Lizenz → gebannt
- [ ] Account-Name: Discord-Anzeigenamen ändern, neu verbinden → Accountname (Teamchat/Admin-Meldungen, Support-Laptop) zeigt den neuen Namen; log_admin-Eintrag „Accountname“ alt → neu; Charaktername unverändert
- [ ] Account-Name: Discord-Name eines anderen Accounts annehmen → Name mit Zahl (z. B. „Max2“), beim nächsten Login bleibt er gleich; `auth.discordNameSync` aus → keine Änderung
- [ ] Account-Name: Bot-Token entfernt bzw. Discord nicht erreichbar → Login klappt sofort bzw. nach höchstens ca. 2 s, Name unverändert
- [ ] Steam: mit laufendem Steam einloggen, danach zweiten Account mit derselben Steam-ID → Team-Hinweis „Steam-ID“ (einmal, nicht bei jedem Login), kein Kick; Account mit dieser Steam-ID bannen → neuer Account mit derselben Steam-ID wird beim Verbinden abgewiesen; ohne Steam verbinden → keine Änderung
- [ ] Charakter: neuer Account ohne Charakter → Charakterauswahl zeigt direkt das Formular „Neuer Charakter“ (Alt- und Neu-Design); Anlegen → Creator öffnet sich, nach „Fertig“ Spawn am Flughafen mit Intro, 2.500 $ bar / 6.500 $ Bank, Telefonnummer und Konto vorhanden
- [ ] Charakter: ungültige Eingaben (Leerzeichen, Ziffern, nur Großbuchstaben, unter 18, Name schon vergeben) → rote Meldung im Formular, nichts angelegt; schneller Doppelklick legt nur einen Charakter an
- [ ] Charakter: Account mit 1 Charakter und maxCharacters 1 → kein Knopf „Neuer Charakter“; im Support-Laptop auf 2 setzen, neu verbinden → Knopf da, zweiter Charakter anlegbar, danach wieder weg
- [ ] Charakter: Disconnect im Creator nach der Anlage → beim nächsten Login steht der Charakter in der Auswahl und führt wieder in den Creator
- [ ] Lotto: `/gotopos 186.81 -893.83 30.71` – NPC steht sauber an der Gebäudefront, Blip „Lotto-Annahme Würfelpark“, E öffnet das Menü
- [ ] Lotto: vor 19:00 Hinweis auf Verkaufszeit; ab 19:00 Bar/Karte-Auswahl, 50.000 $ abgebucht, zweites Los abgelehnt; weggehen während der Zahlung → Geld zurück
- [ ] Lotto: Rathaus ohne „Staatslotterie“, Handy-App ohne Kauf-Button mit Verkaufshinweis; Erinnerungen nennen den Stand
- [ ] /settings: Kategorienliste scrollt, nichts ragt aus dem Fenster

## 23. Gesamtprüfung (13.12.2026)

- [ ] FIB Gesucht: kein Orten-Knopf und keine HE-Angabe je Zeile; Zeilenklick öffnet die Akte; Ortungsfeld oben funktioniert
- [ ] Gefängnis: Häftling einsperren → bleibt die volle Haftzeit in der Zelle
- [ ] Zwei Fraktionseinladungen offen, beide schnell annehmen → nur in einer Fraktion
- [ ] Leitung im Dienst kündigt/befördert per Laptop; außer Dienst bzw. suspendiert erneut → Meldung, keine Änderung; Liste und Verwalten-Dialog zeigen sofort den Serverstand
- [ ] Einsatz: Streifenmitglied im Spezialdienst (Codename) bekommt bei „Anforderung“ Wegpunkt und Text
- [ ] FIB Rang 9 sieht in LSPD/LSMC/DMV/GOV/ARMY keinen Übersicht-Reiter, Rang 10 schon; FIB außer Dienst bekommt keine Streifen-Updates
- [ ] Suspendierung aufheben bzw. `/unsuspend` bei nicht Suspendierten → Meldung „nicht suspendiert“, keine Mail
- [ ] `/dienst Vorname Nachname` auf Spieler mit Zivilwaffen, danach Dienst beenden → Zivilwaffen unverändert, nicht doppelt; log_admin-Eintrag vorhanden (ebenso `/settv`, `/setfs`, `/remfs`, `/sf`)
- [ ] Leitstelle halten, Spezialdienst beenden → Meldung nennt „(999)“; mit Fraktions-Leitstelle in den Spezialdienst → Fraktionsnummer
- [ ] Linux-Server: nach dem Start-Backup liegt eine `.sql.gz` (ohne `.sql`) in `~/fivem/backups`, keine „Access to this API has been restricted“-Fehler; ältere Sicherungen werden aufgeräumt
- [ ] `/event halloween`: E am Export-Händler, Lotto-Stand, Rathaus funktioniert; an der Lagerhalle öffnet sich nichts
- [ ] Haus mit Auto in der Hausgarage über den Makler verkaufen → Verkäufer bekommt Meldung und findet das Auto in der nächsten öffentlichen Garage; Käufer kann es nicht ausparken; Mitbewohner mit Hausschlüssel kann Autos des Haushalts weiter ausparken
- [ ] Hausgarage mit Limit 1: eigenes Auto aus- und wieder einparken → kein „Garage voll“
- [ ] Shop: Einkauf wählen, weggehen, dann bezahlen → „Du bist nicht mehr am Laden!“, Geld zurück
- [ ] Staatslotterie im Schnellmodus über mehrere Ziehungen → keine Fehler im Log, Folgeziehung angelegt
- [ ] Handschuhfach-Tragkraft in /settings auf 5 kg → Anzeige „/5kg“, Verschieben erlaubt 5 kg
- [ ] NPC-Auto unverschlossen, Kurzschließen abbrechen, abschleppen lassen → normale Gebühr
- [ ] Munition benutzen und währenddessen Waffe einpacken → Meldung, Packungen bleiben; Rucksack auf den Rucksack-Platz ziehen → abgelehnt
- [ ] Paintball beenden bzw. in der Arena ausloggen, neu einloggen → Paintball-Eingang
- [ ] Toter Medic am OP-Platz (Live-Server) → keine Behandlung; Fesseln/Durchsuchen zwischen zwei Häusern mit gleichem Interior → nicht möglich
- [ ] Tickets am Polizeischalter bezahlen → Maus aus, Bewegung möglich; vom Server geschlossenes Fenster (Rauswurf aus Fahrzeug bei offener Tankstelle) → Maus frei; F6 einmal → Maus sofort weg
- [ ] Login: bei DB-/Discord-Störung „Neuen Account erstellen“ → spätestens nach 30 s Knöpfe frei bzw. Trennung mit Meldung
- [ ] Testcheckliste mit zwei Spielern: Änderungen kommen live; wer das Fenster geschlossen hat, bekommt keine mehr

## 24. Wünsche Runde 8 (13.12.2026)

- [ ] Server startet mit V065 ohne Fehler (Log: keine Meldung „Szenario-Ergebnisse laden fehlgeschlagen“)
- [ ] Staatsbank mit einer Badfraktion starten: Meldung „Cap: Staat 10 / Angreifer 10“; HUD „Staat x/10 · Angreifer y/10“ (Staat) bzw. eigener Fraktionsname (Angreifer), Alt- und Neu-Design
- [ ] Mehr Beamte als erlaubt im Umkreis: Zahl sofort rot; nach 30 s einmal „Cap überschritten (x/y)“ und Team-Meldung, keine Wiederholung
- [ ] Tresor aufbrechen, dann `/szenariocap` (Rang 3): 1 Sieg Angreifer; nächster Start dieser Fraktion: Staat 11
- [ ] Starter bricht ab (E, Tod, Fesseln): Staatssieg gespeichert, nächster Start: Angreifer 11
- [ ] `/szenariocap reset <ID>`: Rang 8 → Admin-Log-Eintrag, Bilanz 0; Rang 3 → keine Berechtigung
- [ ] Nächster Geldautomat: nach Login genau ein grüner $-Blip „Geldautomat“; zu einem anderen ATM fahren → springt nach höchstens 3 s um, kein zweiter Blip
- [ ] /settings `atm.nearestBlip` aus → Blip weg, an → wieder da; Handy → Einstellungen → Blips → „Nächster Geldautomat“ aus/an wirkt sofort und bleibt nach Reconnect

## 25. Neue Systeme Welle 1 (13.12.2026)

- [ ] Server startet mit V066–V069 ohne Fehler (Indizes auf Log-Tabellen können beim ersten Start dauern)
- [ ] Dienstzeit: SAPD in den Dienst, ein paar Minuten laufen, abmelden → Laptop „Dienstzeiten“ zeigt den Abschnitt mit passender Dauer <!-- auto: event=laptop_dutytime_open -->
- [ ] Dienstzeit: im Dienst länger als `dutyTime.afkMinutes` stillstehen (zum Test 1–2) → AFK wächst, gezählte Zeit nicht; im Dienst aus-/einloggen → alter Abschnitt „leave“, neuer läuft; Spezialdienst → eigener Abschnitt
- [ ] Dienstzeit: Leitung (Rang ≥ 10) sortiert die Liste, öffnet Detail; `dutyTime.minHoursSapd` = 1 → Mitglieder darunter rot; Rang 3 sieht keine Mitgliederliste <!-- auto: event=laptop_dutytime_detail -->
- [ ] Kaution: DOJ (Rang ≥ 4, im Dienst) setzt Kaution; Dritter zahlt im Laptop per Karte → Häftling sofort frei, DOJ-Kasse steigt, Aktenvermerk; `/kaution` in bar durch den Häftling; zwei gleichzeitige Zahlungen → nur einer belastet <!-- auto: event=laptop_justice_setBail event=laptop_justice_payBail cmd=/kaution -->
- [ ] Anwalt: DOJ-Leitung erteilt Zulassung an Zivilisten; Anwaltsausweis zeigen; Mandat anfragen, Mandant stimmt zu, Akte öffnen (ohne interne Notiz); Anwaltsliste für alle sichtbar <!-- auto: event=laptop_justice_grantLicense event=laptop_justice_requestMandate event=yesNo_lawyerMandate event=laptop_justice_clientFile -->
- [ ] Beschluss Haus: SAPD beantragt, DOJ (Rang ≥ 6) genehmigt; abgeschlossenes Haus und Keller betreten, etwas aus dem Hauslager nehmen → Protokoll-Eintrag, Eigentümer-Mail; nach Ablauf (Schnellmodus 10 min) Abschlussmail <!-- auto: event=laptop_justice_requestWarrant event=laptop_justice_decideWarrant -->
- [ ] Beschluss Fahrzeug: `/beschluss` am Fahrzeug öffnet Schloss und Kofferraum, nach 10 min wieder verriegelt; ohne Beschluss unverändert, FIB-Brechstange funktioniert weiter; Lagerhalle mit Beschluss betretbar <!-- auto: cmd=/beschluss -->
- [ ] Kalender: Team (Rang 6) legt in der Handy-App einen Termin in 5 min mit Position an → Ankündigung und Blip zum Start, nach Ende weg; Icon der App wird angezeigt (Alt/Neu) <!-- auto: event=calendar_saveEntry -->
- [ ] Kalender: Rang 7 Doppel-Payday ×2 jetzt, `/givepayday` → verdoppelt, mit Gutschein bleibt ×2; „Bonus Jobs“ ×1,5 → Trucker-Lohn +50 %; Erinnerung 10 min → genau eine Benachrichtigung; Neustart während Effekt → wieder aktiv ohne zweite Ankündigung; `/kalender löschen <ID>` beendet sofort <!-- auto: cmd=/givepayday cmd=/kalender event=calendar_setReminder -->
- [ ] Fehlermeldungen: im NUI einen Fehler auslösen → nach ca. 15 s `/fehler` zeigt ihn, Discord meldet einmal <!-- auto: cmd=/fehler -->
- [ ] Wirtschaftsbericht: `/wirtschaft neu` (Projektleitung) → plausible Summen; am Folgetag 06:00 Discord-Bericht mit Vortagsvergleich <!-- auto: cmd=/wirtschaft -->
- [ ] Support: `/support Test` im Fahrzeug neben Mitspieler → Ticket zeigt Kontext (Fahrzeug, Geld, Gebiet/Straße, Mitspieler); Spieler in anderer Dimension erscheint nicht; nach einem Tod „Letzter Tod“ mit Waffe/Täter <!-- auto: cmd=/support -->

## 26. Neue Systeme Welle 2 (13.12.2026)

- [ ] Server startet mit V070–V075 ohne Fehler; neue Icons (Auftragsbrett, IslaPic, Rennen, Wettbewerbe, Schwarzgeld) werden angezeigt
- [ ] Auftragsbrett: Gang stellt Auftrag über 1.000 $ ein → Geld sofort weg; Zivilist sieht nur Decknamen, nimmt an, schreibt Nachricht; Auftraggeber bestätigt → 950 $ beim Auftragnehmer; Zurückziehen ohne Auftragnehmer → volle Erstattung; abgelaufener Auftrag mit Auftragnehmer in `/auftragsmeldungen`, `/auftrag <ID> erstatten Test` im Admin-Log <!-- auto: event=laptop_contracts_open event=laptop_contracts_accept event=laptop_contracts_confirm event=laptop_contracts_withdraw cmd=/auftragsmeldungen cmd=/auftrag -->
- [ ] Einbruch: Dietrich an Tür eines Hauses mit Eigentümer offline (Schnellmodus) → Balken, danach im Haus und erst dann Notruf „Es wurde ein Sicherheitsalarm gemeldet“ in der Leitstelle; mehrere Stellen mit E durchsuchen → Beute; Hauslager nicht öffnenbar; Eigentümer hat Mail
- [ ] Geldwäsche: `/waschadmin punkt add Test`, Schwarzgeld geben, `/waschen 2000` → nach Dauer (Schnellmodus 30 s) `/waschen abholen` 1.400 $; Firma mit `/waschadmin firma <ID> an` → `/waschen 4000` am Businesskonto → 3.000 $ auf dem Firmenkonto; ohne Freischaltung abgelehnt <!-- auto: cmd=/waschadmin cmd=/waschen -->
- [ ] Schmuggel: Vespucci-Bootsgarage `/schmuggel start`, Boot, nach Paleto → Army im Dienst sieht kurz Blip; Ankunft → 100 Bündel Schwarzgeld; Luftroute unter 80 m → kein Blip, darüber Blip; Schmuggler fesseln und Kiste nehmen → Auftrag scheitert <!-- auto: cmd=/schmuggel -->
- [ ] Rennen: `/strecke neu Test`, zwei `/strecke cp`, `/strecke fertig` → Blip am Start; eigenes Auto E → Countdown hält fest, Checkpoints, HUD, Zielmeldung, Zeit in der App; Aussteigen/Fahrzeugwechsel → Abbruch; Fraktionsfahrzeug abgelehnt; Lobby mit zwei Spielern → Platzierung; `/tp` während Lauf → Abbruch ohne Anti-Cheat-Eintrag <!-- auto: cmd=/strecke event=races_request -->
- [ ] Wettbewerbe: Fisch fangen → Meldung „Art: x,xx kg“, App zeigt Eintrag und Platz; Tier erlegen und ausnehmen → Jagdpunkte; Schnellmodus nach 10 min → Ankündigung und Bankgutschrift (auch für ausgeloggte Gewinner beim Login); `/turnier start fisch 10` → Turnier-Reiter, Sieger nach 10 min; `/turnier abbrechen` zahlt nichts <!-- auto: event=competition_request cmd=/turnier -->
- [ ] IslaPic: Profil anlegen; gleicher @Name in anderer Schreibweise → „schon vergeben“; Beitrag mit Bild und Ort; zweiter Beitrag sofort → Wartemeldung; folgen/liken/kommentieren → Benachrichtigung (gesammelt innerhalb 1 min); `<script>` erscheint als Text; melden → Team löscht/sperrt, Admin-Log
- [ ] Wartung: X am eigenen Auto → „Wartung“ zeigt km und nächste Wartung, Bestandsauto nicht überfällig; `maintenance.oilIntervalKm` 50 und fahren → Meldung, rotes Öl-Feld im HUD; Mechaniker-Auftrag → Halter zahlt, Anteile kommen an, Hinweis weg; Selbstbedienung an Tankstelle; wegfahren während der Arbeit → Abbruch ohne Zahlung <!-- auto: event=menu_veh_maintenance event=menu_in_veh_maintenance -->

## 27. Neue Systeme Welle 3 – Erfolge (13.12.2026)

- [ ] Server startet mit V076 ohne Fehler
- [ ] Zeitfahren beenden → „Ziellinie“; Lauf abbrechen → nichts; Gruppenrennen gewinnen → „Erster im Ziel“ nur für den Sieger; Wochenbestzeit holen → „Wochenbestzeit“
- [ ] Wochenwertung (Schnellmodus): Plätze 1–3 „Auf dem Treppchen“, Platz 1 „Wochensieger“ (Offline-Spieler sieht es nach Login in der Profil-App); Turniersieg → „Turniersieger“, abgebrochenes Turnier → nichts
- [ ] Tier mit Jagdschein ausnehmen → „Waidmannsheil“, ohne Jagdschein nichts; bezahlte Mechaniker-Wartung an fremdem Auto → „Ölfinger“, abgelehnt/Selbstbedienung nichts
- [ ] Im Staatsdienst bewegen → Fortschritt „Im Dienst“ in Stunden, AFK kein Fortschritt
- [ ] IslaPic-Beitrag → „Hallo IslaPic“; 10 Likes/Follower → Erfolg (auch offline erhalten, nach Login); Auftrag als Auftragnehmer ausgezahlt → „Auftrag erledigt“
- [ ] Profil-App bei laufender Saison: Bereich „Saison …“ mit Zielen; fremdes IslaPic-Profil zeigt Abzeichen, Einstellung aus → andere sehen nichts, man selbst Hinweis „nur für dich sichtbar“

## 28. Performance- und Fehlerprüfung (14.12.2026)

- [ ] Server startet mit V077–V079 ohne Fehler
- [ ] Ungelesene Mail, 5 Minuten warten → Hinweis mit richtiger Anzahl
- [ ] Leitstelle übernehmen, Streifenwagen fährt → Blip folgt flüssig; Leitstelle abgeben → Blips weg <!-- auto: cmd=/leitstelle -->
- [ ] Admin unsichtbar → für andere sofort unsichtbar, auch nach Wegfahren/Zurückkommen; wieder sichtbar → sofort sichtbar
- [ ] Jemanden tragen → Springen/Einsteigen gesperrt, nach Absetzen frei; Tacho zählt flüssig, im Stand 0 <!-- auto: event=menu_ped_carry -->
- [ ] Kleidungsladen: gleiche Ware in gleicher Reihenfolge; Tagesbonus kommt einmal, bleibt nach Relog <!-- auto: event=clothShop_buy -->
- [ ] UI lädt nach Update vollständig (Icons, Hintergründe, Funk-Symbol im HUD)
- [ ] Kaution festsetzen, Haft absitzen, neu einsperren → alte Kaution nicht bezahlbar, neue festsetzbar <!-- auto: event=laptop_justice_setBail hook=prisonerJailed -->
- [ ] Badfrak startet Szenario ohne Staat und bricht ab → /szenariocap unverändert, Neustart 10 min gesperrt; mit Beamten im Umkreis abbrechen → Staatssieg <!-- auto: cmd=/szenariocap -->
- [ ] Ohne Effekt-Recht Ende eines 2×-Payday-Termins ändern → Fehlermeldung; Titel ändern → klappt <!-- auto: event=calendar_saveEntry -->
- [ ] Spieler A schließt Kautionszahlung mit ESC → B kann spätestens nach 2 min zahlen, Häftling sofort per /kaution <!-- auto: event=laptop_justice_payBail cmd=/kaution -->
- [ ] Mit Beschluss ins abgeschlossene Haus/Lager, Beschluss ablaufen lassen → man kommt hinaus
- [ ] Schmuggel: Admin-Teleport mit Kiste → läuft weiter; Kiste weitergeben → Empfänger-Lieferung scheitert; im Boot am Start kreisen, dann Auto → „zu wenig damit unterwegs“ <!-- auto: cmd=/schmuggel -->
- [ ] Mechaniker loggt vor Zahlung aus → Anteil nach Login auf dem Konto
- [ ] Jagd ohne Jagdschein → keine Jagdpunkte; Auto direkt vor bewohntem Haus + Dietrich → Fahrzeugdiebstahl startet

## 29. Voice, Befehle, Saison, Wertsachen (14.12.2026)

- [ ] server.cfg mit pma-voice-Zeilen; Server-Log ohne „pma-voice: … fehlgeschlagen“; V080–V083 ohne Fehler
- [ ] Reichweiten Flüstern/Normal/Schreien/Megafon mit zwei Spielern (3/9/27/63 m), Ring und HUD-Stufe; nach Voice-Reconnect
- [ ] Funk-PTT in Kanal 200 und Fraktionskanal: hörbar mit Funk-Effekt, HUD zeigt Namen; ohne Recht nicht hörbar; Dauerfunk → PTT → aus <!-- auto: event=funk_setFunkKanal -->
- [ ] Telefon 1:1, Gruppenanruf, Lautsprecher; nach Auflegen niemand mehr verbunden <!-- auto: event=smartphone_call event=smartphone_callAccept -->
- [ ] F1 bzw. /mute: nicht mehr hörbar (Nähe, Funk, Telefon), HUD „Stumm“ in beiden Designs; Tote und /spy stumm; nach Relog wieder an <!-- auto: cmd=/mute event=voice_toggleMute -->
- [ ] Handy → Einstellungen: Effekte/Stärke/Lautstärke wirken hörbar und bleiben nach Relog <!-- auto: event=voice_setFx -->
- [ ] /befehle als Normalspieler: Fenster nur mit erlaubten Befehlen; als Admin Rang 3: Team ab Rang 1/3; Filter, Sprungmarken, Klick → Chat mit Befehl; ESC schließt, Maus weg <!-- auto: cmd=/befehle -->
- [ ] Szenario: nur Zuschauer → „Beteiligte 0/0“, nicht gewertet; Schusswechsel → Sieger nach lebenden Beteiligten im Umkreis; GOV ohne Spezialdienst kein Gefecht, mit Spezialdienst schon
- [ ] Saison im Kalender anlegen, Zeit fahren → 25 Punkte in Rennen-App „Saison“ und /saison; Saison mit vergangenem Ende → Auswertung einmal, „Letzte Saison“ gefüllt <!-- auto: event=calendar_saveSeason cmd=/saison event=races_requestSeason -->
- [ ] Einbruch: Schmuck/Uhren als Beute mit Icon; /hehleradmin punkt add Test → NPC ohne Blip, Verkauf zahlt Schwarzgeld + Rest bar; SAPD im Dienst abgelehnt; Tageslimit <!-- auto: cmd=/hehleradmin -->
- [ ] Erfolge „Untergrund“ für Einbruch/Schmuggel/Geldwäsche zählen; Symbole sichtbar <!-- auto: event=achievements_request -->
- [ ] UI: Hintergründe (Blackout, Boombox, Laptop, Handy-Wallpaper, Login-Logo, Roulette, Slots, Hochzeit, Stempel) sehen aus wie vorher; Funk-Symbol im HUD; alle Symbole ohne Internet sichtbar
- [ ] Payday/Knast mit Uhr vergleichen: 5 echte Minuten = 5 Minuten abgezogen

## 30. Prüfrunde 2 (14.12.2026)

- [ ] Erstes Update nach diesem Stand: `ls -l ~/fivem/live/` zeigt `[islandv] -> releases/…`; nach Neustart in txAdmin neuer Stand aktiv
- [ ] /restart 1 mit mehreren Spielern: alle gespeichert, Konsole ohne „DATENVERLUST“ <!-- auto: cmd=/restart -->
- [ ] Schießen, Munition verbrauchen, Dienst an/ab, Waffe ablegen, reconnecten: Waffen und Munition korrekt
- [ ] Serverstart mit ausgeparkten Fahrzeugen: Kofferraum, Handschuhfach, Tuning, Schlüssel, Schäden korrekt
- [ ] Dauerfunk: andere hören dauerhaft, auch nach Kanalwechsel und Mumble-Reconnect
- [ ] Türen/Haube/Fenster/Neon am Fahrzeug eines anderen sofort sichtbar; Motor an/aus greift sofort
- [ ] Blitzer mit 60, 150 und 300 km/h: jeweils geblitzt <!-- auto: event=speedCamera_sendShot -->
- [ ] IslaPic „Folge ich“ vollständig; Like-Erfolg spätestens 30 s nach dem Like
- [ ] Normales Spielen ohne „Gesamt-Ratenlimit“ in der Konsole
- [ ] Export-Händler mit vollem Kofferraum/Handschuhfach: Hinweis „Räume zuerst …“; leer: Verkauf, Geld, Fahrzeug weg
- [ ] Rucksack 238 an Spieler mit Rucksack 202 geben: „Die Person hat bereits einen anderen Rucksack!“ <!-- auto: event=inventory_giveItem -->
- [ ] Essen, dann Zigarette: Hunger sinkt erst nach ~15 min <!-- auto: event=inventory_useItem -->
- [ ] Hehler: direkt nach Fortschrittsbalken Spiel trennen → nach Login Ware weg, Geld da

## 31. Welle 4 (14.12.2026)

- [ ] Start: V085–V093 ohne Fehler; Startprotokoll „bekommen neu: Rang …“ (V085) prüfen; F8/Serverkonsole ohne Lua-Fehler von pma-voice
- [ ] Voice: alle Reichweiten, Funk-PTT, Dauerfunk, Telefon, Gruppenanruf, Lautsprecher wie vorher; `restart pma-voice` während Funk/Telefonat → nach ~1 s wieder da
- [ ] /rechte: Mindestrang je Recht wirkt sofort für alle höheren Ränge; „Niemand“; Zurücksetzen je Recht/Kategorie <!-- auto: cmd=/rechte event=rights_setMinRank event=rights_reset event=rights_resetCategory -->
- [ ] /vmute <ID> 2 Test: Ziel stumm (Nähe/Funk/Telefon), HUD mit Restzeit in beiden Designs, F1 hebt nicht auf, Relog/Charakterwechsel bleibt, nach 2 min frei; gleich-/höherrangiges Ziel abgelehnt <!-- auto: cmd=/vmute --> <!-- run: /vmute <ID> 2 Test -->
- [ ] Symbole (Inventar, Shop, Kleidungsladen, Laptop, Handy, XMenu, Boombox) scharf, keine fehlenden Bilder
- [ ] /defcon 2 → Army „Streifendienst freigegeben“, Army-App zeigt Quelle; /defcon 4 → entzogen; SAPD R8 im Laptop erteilen bei DEFCON 4; Handy-Notruf ans PD erreicht Army mit Freigabe <!-- auto: cmd=/defcon --> <!-- run: /defcon 2 --> <!-- run: /defcon 4 -->
- [ ] Mit 1 FIB im Dienst Dealer-Tipp auslösen → SAPD/Army bekommen ihn; mit 2 FIB nur FIB
- [ ] Heat: Einbruch +12, Ladenraub +20, Schmuggel +30, 10.000 $ Wäsche +8, Wilderei +2; Hehler 20.000 $ → Tipp „Hehlerei“; F10-Zugriff ab Rang 5 schließt den Hehler <!-- auto: cmd=/heat -->
- [ ] Profil-App „Ziele“: Ziele, Fortschritt, Tauschen; Gemeinschaftsziel per /gemeinschaftsziel setzen → Doppel-Payday startet einmal <!-- auto: event=goals_request event=goals_reroll cmd=/gemeinschaftsziel -->
- [ ] Kontoauszug im Handy und am ATM; Firma mit Kasse/Fahrzeug schließen → Geld und Fahrzeug beim Inhaber <!-- auto: event=bank_statement -->
- [ ] Tausch: Bereit/Bestätigen, Änderung setzt zurück, Item während Tausch gesperrt; Abbruch bei > 5 m/Tod/Disconnect; X-Menü (12 Segmente) Beschriftungen <!-- auto: event=trade_ready event=trade_confirm event=trade_cancel -->
- [ ] /umkleide im eigenen Haus; Besichtigung freies Haus (Countdown, Kaufen, Rückkehr); Busrunde zählt Berufserfahrung <!-- auto: cmd=/umkleide event=house_view --> <!-- run: /umkleide -->
- [ ] /wartung an 1 30 Test → Nicht-Team abgewiesen, Team kommt rein; /konsistenz neu; Support-Laptop „Itemfluss“ <!-- auto: cmd=/wartung cmd=/konsistenz event=laptop_support_itemflow_search --> <!-- run: /wartung an 1 30 Test --> <!-- run: /konsistenz neu -->

## 32. Welle 5 (14.12.2026)

- [ ] Kachel Army-Streifendienst in SAPD, FIB und Army (Alt und Neu): gleiche Höhe wie DEFCON, Erteilen/Entziehen, Tooltip
- [ ] Verwaltung als Rang 3: nur beim eigenen Namen „Dienstzeiten“, kein „Protokoll“; als Rang 10: Dienstzeiten aller, Protokoll mit Filter und „Ältere Einträge laden“
- [ ] Nach Dienst an/aus, Notruf, Streife, Akte bearbeiten: Einträge erscheinen im Protokoll
- [ ] Tablet/Laptop: Maus raus → durchsichtig, Maus rein → deckend
- [ ] IslaPic › Neuer Beitrag › „Foto vom PC wählen“ – Dialog öffnet, Vorschau, Feed (auch ein zweites Mal in derselben Sitzung)
- [ ] IslaPic › Bild mit Win+Umschalt+S kopieren, ins Upload-Feld, Strg+V – Upload startet
- [ ] IslaPic › Profil bearbeiten › eigenes Foto – erscheint in Navigation, Beiträgen, Kommentaren, Profil
- [ ] Team (Rang 3): /bildloeschen <Bild-ID> <Grund> – „Bild entfernt“, Inhaber benachrichtigt, Admin-Log
- [ ] Startlog „Bild-Upload: Ablage …“ ohne Fehler; https://…/islandv/img/<token>.jpg öffnet im Browser
- [ ] /checkliste: „/defcon 2“ zweimal „Ausführen“ → DEFCON 2 aktiv; ohne Recht → Fehlermeldung <!-- auto: cmd=/checkliste -->
- [ ] /vmute-Punkt: <ID> vorbelegt; „abc“ → „ID: nur eine Zahl erlaubt.“
- [ ] Markierten Punkt auslösen (z. B. /heat) → zweiter Tester sieht „automatisch erkannt · Name · Zeit“, Punkt bleibt offen
- [ ] 3 Punkte anpinnen → HUD-Liste (Alt und Neu); 4. Pin → Fehlermeldung; Relog → da; Punkt auf ok → verschwindet
- [ ] DEFCON per Laptop: SAPD/FIB/GOV/Army Rang 10 → Knöpfe 1–5 in der DEFCON-Kachel (Alt und Neu); Klick → Bestätigung, Abbrechen ändert nichts; „DEFCON 2 ausrufen“ → Durchsage, Army-Streifendienst freigegeben, zweiter offener Laptop zeigt sofort 2; Rang 9/suspendiert/SAMD → nur Zahl
- [ ] /defcon als Rang 10 geht, Rang 9 → „mindestens Rang 10“; gleiche Stufe → Hinweis ohne Durchsage; Protokoll zeigt „DEFCON-Stufe ausgerufen“
- [ ] IslaPic „Suchen“: Teil von Handle/Anzeigename, gesperrte Profile erscheinen nicht, Folgen aus der Trefferliste
- [ ] IslaPic: R12 wechselt auf das Fraktionskonto, postet/liked/kommentiert → Beitrag als @fraktion; R12 gibt R11 Zugriff (Verwaltung, im Dienst), Entzug beendet die Sitzung sofort
- [ ] IslaPic: Entlassung/Austritt → nächste Aktion läuft wieder als eigenes Profil; Firma: Inhaber wechselt, gibt Mitarbeiter Zugriff; Firma schließen → Konto weg; neue Firma → @firmenname, nach Neustart keine Doppelkonten
- [ ] Anwalt: Zulassung erteilt → „Lizenzen zeigen“ zeigt „Anwalt: Gültig bis …“/„unbefristet“; nach Neustart weiter da (Log „Anwaltszulassungen: N gültig“); Entzug → „-“; Zivildienst → „-“
- [ ] Akte eines Anwalts (online/offline): „Anwaltszulassung – Vorhanden (bis …)“ ohne Entziehen/Sperre; Mandantenakte zeigt den Chip; Lizenzkarte in Alt/Neu sauber
- [ ] Checkliste: Punkt mit /ban o. ä. hat keinen „Ausführen“-Knopf

## 33. Funk-Brücke, PDM, Villen (15.12.2026)

- [ ] Startlog: „pma-voice Brücke aktiv: Events islandv:pma:setPlayerRadio/addChannelCheck“ und „… setPlayerCall“, keine „No such export“-Fehler mehr
- [ ] Funk: zwei Spieler im selben Kanal hören sich; anderer Kanal hört nichts; Kanal verlassen → Funk aus
- [ ] Telefonat und Gruppenanruf: Sprache kommt an, nach Auflegen nicht mehr
- [ ] Ein-/Aussteigen erzeugt keinen Fehler „log_vehicleEnterExit doesn't exist“ mehr im Log
- [ ] Premium Deluxe Motorsport: Ausstellungsraum mit Einrichtung; `/mapdiag pdm` meldet shr_int/reh_simeonfix aktiv und Entity-Set csr_beforeMission; Rolltor-Zustand passend?
- [ ] Vinewood Residence (ca. 544/713/201) und Richman Villa (ca. -1630/471/128): Anwesen und Hang da, kein Durchfallen; aus > 200 m kein Flackern
- [ ] `/mapdiag mansions an|aus`, `/mapdiag pdm aus|an` wirken nur beim eigenen Client und stehen im Admin-Log

## 34. Spawn, Admin-Nametags, Streifen, Aktivität (15.12.2026)

- [ ] Neuen Account, männlichen und weiblichen Charakter erstellen: zweiter Spieler sieht ihn, kann ihn anvisieren und schlagen; ebenso Login eines bestehenden Charakters
- [ ] /aduty: über Spielern „Name (Spielername) [ID]“, Lebensbalken, mit Weste blauer Balken; höherrangige Admins ohne Tag; nach Dienstende weg; Höhe/Lesbarkeit ok
- [ ] F7 (Admin 5+, ohne Dienst): Namen an/aus; über Admins im Dienst steht kein „Admindienst“ mehr (entfernt 15.12.2026); Join/Leave aktualisiert die Tags
- [ ] Handy → Nachrichten öffnen und Chat öffnen: kein NUI-Fehler, Chat scrollt nach unten
- [ ] DEFCON 3 oder manuelle Freigabe: SAPD-Laptop › Streifen zeigt Army-Streifen (Badge „Army“, Legende), Army-Laptop zeigt SAPD-Streifen; fremde Streifen ohne Knöpfe, „nur Ansicht“
- [ ] Army ändert/legt an/löst auf → sofort im SAPD-Laptop (und umgekehrt); DEFCON 4 → fremde Streifen verschwinden sofort; altes und neues Design unterscheidbar
- [ ] Darknet-App › Verwaltung: Mitglied sieht nur eigene „Aktivität“; Leitung (Rang ≥ 10) alle + „Protokoll“; Einzelrechte und IslaPic-Zugriff sichtbar
- [ ] Unternehmens-App › Verwaltung: Mitarbeiter nur eigene Aktivität, Besitzer alle + Protokoll (Kasse, Preise, Warenkisten, Verleih, Geldwäsche erscheinen)
- [ ] Aktivität: Charakterwechsel/Logout/Austritt beenden den Abschnitt (spätestens 1 min); nach Neustart kein Abschnitt „läuft“

## 35. Altes Design als Standard (15.12.2026)

- [ ] /settings → Oberfläche → Design auf „Neu“: alle verbundenen Spieler wechseln sofort; zurück auf „Alt“ ebenso
- [ ] Handy → Einstellungen: kein Punkt „Design der Oberfläche“; /design neu → Meldung „Das Design legt der Server fest“, nichts ändert sich
- [ ] /settings „Spieler dürfen Design wählen“ an: Handy zeigt die Wahl wieder, frühere eigene Wahl gilt; wieder aus → alle auf Server-Design
- [ ] Altes Design: /settings, /rechte, /balance, /checkliste im Look der alten Fenster; im neuen Design unverändert
- [ ] Altes Design: Anruf bei eingestecktem Handy → Oberkante des alten Rahmens; Rennanzeige und Handy-Gruppen in alten Farben

## 36. Akten-Fälle und Tablet-Apps (15.12.2026)

- [ ] Akten › „Fall anlegen“ ohne Begründung gesperrt; mit „Raubüberfall Juwelier“ + 2 Delikten → Fall mit Name, Dienstnummer, Fraktion, Datum
- [ ] Fall als Fallüberprüfung markieren (Begründung Pflicht) → „markiert von … am …“; Einsperren → Haftzeit/Kosten ohne diesen Fall, Delikte bleiben; nur Überprüfungs-Fälle → Einsperren nicht möglich, Hinweis
- [ ] Bußgeldmail eines Falls in Überprüfung → Hinweis, kein Abzug; fremden Fall mit Rang < 7 umbenennen/markieren abgelehnt, als Ersteller/ab Rang 7 möglich, eigene Akte abgelehnt
- [ ] Fall löschen → Einträge im Archiv „Fall gelöscht: …“; nach Update: alte Einträge im Fall „Altbestand“; Dienstprotokoll zeigt Fall-Aktionen; Justiz-Mandantenakte zeigt Fall-Titel
- [ ] SAPD Rang 5 im Dienst: Apps Streifen, Einsatz, Akten sichtbar; SAPD-App ohne Reiter Akte/Streifen/Einsatz
- [ ] FIB Rang 7: Streifen nur „FIB“; FIB Rang 8: Ansichten aller Staatsfraktionen, fremde ohne Bearbeiten, Orten/Anfordern geht
- [ ] SAMD/DMV: nur App Streifen; Leitung ab Rang 10 sieht alle Staatsfraktionen; kein Einsatz, keine Akten
- [ ] Army-Freigabe: SAPD sieht Army-Streifen und umgekehrt, live; Einsatz anlegen/Glocke/Anmelden wie bisher
- [ ] Akten-App für SAPD, FIB, GOV, Army: Suche, Akte, Paragraphen, Lizenzen, Fälle; FIB „Gesucht“ → Akten-App mit Akte der Person
- [ ] Altes und neues Design: Kopfzeile, Reiter, Fraktionsfarbe in allen drei Apps sauber; Dienst beenden bei offener Streifen-App → Liste leer

## 37. Funk P2T und Kanalwechsel (15.12.2026)

- [ ] Funk nach dem Einloggen öffnen: Knopf zeigt „P2T“; „On“ mit Kanal 200 → funkt nur beim Halten
- [ ] Im Kanal 100 „101“ eintragen, „On“: Meldung „gewechselt“, Anzeige 101; Partner in 101 hören einen, in 100 nicht mehr; Funk-HUD 100 aktualisiert sofort
- [ ] „On“ mit demselben Kanal: keine Meldung, alles läuft weiter; gesperrter Fraktions-/Admin-Kanal → rote Meldung, man bleibt im alten Kanal
- [ ] Im Dauerfunk („D“) wechseln: funkt im neuen Kanal weiter; gedrücktes P2T beim Wechsel bleibt nicht hängen
- [ ] Unternehmen: Manager sieht Aktivität aller Mitglieder und das Protokoll

## 38. Akte in Klärung, Special Units, Einsatz, Layout, Island (15.12.2026)

- [ ] Akte: Fall „In Klärung setzen“ als Rang-0-Beamter mit Begründung → „In Klärung bis …“; erneut setzen abgelehnt; aufheben geht; nach Ablauf (akte.clarifyHours testweise 1) „Klärung abgelaufen“, Fall zählt wieder
- [ ] Inhaftieren mit Akte in Klärung: deren Delikte zählen nicht, bleiben in der Akte; Gesucht-Liste zeigt Person mit Vermerk „Akte in Klärung“
- [ ] Bußgeldmail eines Falls in Klärung: Bezahlen abgelehnt; Blitzer-Mail gleichen Paragraphs bezahlbar; Strafzettel-Zahlung erscheint im Archiv „Strafzettel bezahlt“
- [ ] Justiz-App ohne „Anwaltsausweis zeigen“; X-Menü „Lizenzen zeigen“ → „Anwalt: Gültig bis …“
- [ ] Special Units › Verwaltung: Rang 11 „Verwalten“ nur Codename; Rang 12 ernennt Chief/Commander (Grenzen); Chief ernennt nur Commander; Rang 9 ohne Rolle keine Dienstzeiten/Protokoll, Rang 10/Chief/Commander schon; Protokoll nur Special-Duty-Aktionen
- [ ] Special-Mitgliederliste: Telefonnummer sichtbar, Anruf startet; Special-App ohne Reiter Streifen/Einsatz; Streifen-/Einsatz-App Ansicht „Special Units“
- [ ] Einsatz mit Plus, Zugriff SAPD+Army: Army sieht/meldet sich an, nicht bearbeiten; FIB/GOV sehen ihn nicht. Glocke durch SAPD: Streifen grün/gelb bei SAPD, FIB, GOV, Army bekommen Meldung
- [ ] DEFCON: in fremder Fraktions-App nur Anzeige, in eigener ab Rang 10 Knöpfe
- [ ] Tablet-Kacheln (Übersicht SAPD als FIB-Leitung, Army): kein Text ragt heraus; Verwaltung › Dienstzeiten/Protokoll: Fenster im Tablet ohne dunkles Rechteck – beide Designs
- [ ] Island: schwarz, schmal, langer Name läuft durch; während Anruf Handy öffnen → Handy fährt aus der Island, Island oben sichtbar, Klick → „Aktiver Anruf“; Telefon-App während Anruf → Anruffenster; Wegstecken → zurück zur Island (beide Designs)
- [ ] Handy-Startbildschirm: letzte App-Reihe über dem Home-Balken

## 39. Icons, Island-Nachrichten, Einsatz-Zugriff (15.12.2026)

- [ ] Tablet (Alt und Neu): alle App-Symbole sichtbar, keins leer; GOV ≠ U.S.ARMY, Support ≠ GIFTS; lange Namen ragen nicht in Nachbarspalten; Kopfzeilen aller Apps zeigen das Symbol
- [ ] Handy-Startbildschirm (Alt und Neu): neue Symbole ohne kaputte Bilder, doppelte Ränder oder Schatten; Ringle-Item-App hat ein Symbol; Home-Button unverändert
- [ ] Handy offen, SMS von B (auch die erste eines neuen Chats) → Island erscheint, Klick öffnet den Chat mit B; Gruppennachricht → Klick öffnet die Gruppe; Bank-/Lotto-Nachricht → Chatliste
- [ ] Glocke durch SAPD: GOV im Special Duty ohne Streife bekommt Meldung; GOV-Streife ohne Special Duty nichts; SAPD/FIB/Army-Streifen grün/gelb mit J
- [ ] Special Units: Rang 10/11 und Chief ernennen Commander, nicht Chief; Rang 12 beides
- [ ] Einsatz bearbeiten: Army abwählen → bei Army verschwindet der Einsatz sofort, Army-Streife ausgetragen; FIB sieht ihn weiter; Army kann Zugriff nicht ändern

## 40. PvP, Geburtsdatum, Creator-Position, Personalausweis (15.12.2026)

- [ ] Zwei Spieler: Faustschlag trifft und macht Schaden; Anvisieren (rechte Maustaste) mit Waffe zeigt den Spieler als Ziel; nach Tod/Respawn und nach Creator/Friseur weiterhin
- [ ] Aduty/Godmode: Admin im Dienst nimmt weiterhin keinen Schaden
- [ ] Neuer Charakter: Geburtsdatum zeigt „TT.MM.JJJJ“, Ziffern tippen → Punkte erscheinen; 31.02.2000 → Server meldet ungültig; zu jung → Hinweis
- [ ] Creator nach Charakteranlage und Schönheitsklinik: Figur steht auf dem Boden, Kopf nicht in der Decke; alle Kamerabereiche (Gesicht, Oberkörper, Ganzkörper, Schuhe) passen
- [ ] Personalausweis zeigen: Unterschrift „Vorname Nachname“, Einreisedatum TT.MM.JJJJ; im Zivildienst Tarnname und Tarndaten; Handy-Profil zeigt Einreisedatum TT.MM.JJJJ

## 41. Festnehmen: Animation (15.12.2026)

- [ ] Stehend von hinten festnehmen (Staat und Zivil mit Kabelbinder): Festgenommener spielt die Festnahme-Animation, danach Hände auf dem Rücken; für beide Seiten und Umstehende sichtbar
- [ ] Am Boden (Ragdoll/Taser/SMG) festnehmen: Boden-Animation, danach Haltung
- [ ] Gefesselt: nach Stoß/Ragdoll, Aussteigen aus dem Fahrzeug und nach dem Tragen kommt die Haltung von selbst wieder; entfesseln → Löse-Animation, Haltung kommt nicht zurück
- [ ] Sofort nach dem Festnehmen wieder entfesseln: keine Gefesselt-Haltung danach

## 42. Handy: Gruppenanruf, Verlauf und Gruppen als Reiter (15.12.2026)

- [ ] Startbildschirm (Alt und Neu): keine Apps „Gruppen“ und „Anrufverlauf“ mehr; Anruf und Nachrichten vorhanden
- [ ] Anruf-App: Reiter „Tastatur | Verlauf“; Verlauf zeigt die Anrufe, Klick ruft an und zeigt die Anrufansicht; während eines Anrufs öffnet die App die Anrufansicht
- [ ] Nachrichten-App: Reiter „Chats | Gruppen“; Gruppen erstellen, öffnen, schreiben, Mitglieder verwalten wie bisher; „Zurück“ aus der Gruppe landet bei den Gruppen
- [ ] Gruppenanruf: Anrufer sieht die Leiste „Im Gruppenanruf“ mit Lautsprecher und Auflegen; Mitglied sieht „Annehmen/Ablehnen“, kann annehmen und auflegen; alle hören sich
- [ ] Klick auf die Island bei Gruppenanruf (klingelnd und laufend) → Nachrichten-App, Reiter Gruppen, Chat der Gruppe mit Anrufleiste; bei Gruppennachricht → diese Gruppe
- [ ] Erste Nachrichten im Gruppen-Chat werden von der Anrufleiste nicht verdeckt (Alt und Neu)

## 43. Voice: Funk, Handy, Voice-Pflicht (15.12.2026)

- [ ] Zwei Spieler weit auseinander (über 100 m): Telefonanruf – beide hören sich; Gruppenanruf mit drei Spielern – alle hören sich
- [ ] Gleicher Funkkanal, weit auseinander: P2T (Taste halten) und Dauerfunk – Gegenseite hört; anderer Kanal hört nichts
- [ ] Nähe: Flüstern/Normal/Schreien/Megafon weiter mit passender Reichweite; Megafon auf 60 m noch hörbar
- [ ] ESC → Einstellungen → Voice-Chat aus: innerhalb von 2 s Hinweis „Voice-Chat erforderlich“, keine Bewegung/kein Angriff/kein Fahren; wieder an → Hinweis weg, Steuerung frei (Alt und Neu)
- [ ] Mikrofon aus (Voice-Chat an): gleicher Hinweis, Zeile „Mikrofon“ rot
- [ ] Login/Charakterauswahl bei ausgeschaltetem Voice-Chat: kein Hinweis; nach dem Spawn erscheint er
- [ ] txAdmin-Konsole beim Start: „[islandv] pma-voice Brücke aktiv“ (zweimal), beim Stoppen einer Ressource kein „attempt to index a function value“

## 44. Konferenz, Gruppenanruf-Fenster, Trefferreaktion, Tablet-Rand, Voice-Diagnose (15.12.2026)

- [ ] 1:1-Anruf angenommen → Knopf „Teilnehmer hinzufügen“ (Person mit Plus) → Kontaktliste erscheint; Kontakt antippen → beim Dritten klingelt es, im Fenster „klingelt …“
- [ ] Dritter nimmt an → alle drei hören sich (auch weit auseinander), Fenster heißt „Konferenz“ mit Teilnehmerliste
- [ ] Nummer eintippen statt Kontakt; falsche Nummer/besetzt/Flugmodus → rote Meldung, Gespräch läuft weiter
- [ ] In der Konferenz legt einer auf → die anderen bleiben verbunden; bleiben zwei und einer legt auf → Gespräch endet
- [ ] Eingeladener lehnt ab oder nimmt 30 s nicht ab → Gespräch der anderen läuft weiter; Taste J nimmt die Einladung an
- [ ] Lautsprecher in der Konferenz: Umstehende hören alle Teilnehmer
- [ ] Gruppenanruf: Hörer im Gruppenchat → Anruffenster „Gruppenanruf“ mit Dauer und Teilnehmern; keine Leiste mehr im Chat
- [ ] Gruppenanruf eingehend: Klick auf die Dynamic Island → Anruffenster „Eingehender Gruppenanruf“, Annehmen/Ablehnen funktionieren; Lautsprecher und Auflegen im Fenster
- [ ] Altes Design, Tablet offen: Maus knapp links/rechts/unterhalb neben dem Gerät → Tablet wird durchsichtig; auf dem Rahmen/Bildschirm → voll sichtbar; Neues Design unverändert
- [ ] `/voicediag` während Telefonat bzw. im Funk (beide Seiten, `/voicediag [ID]`): Meldungen notieren und an Claude geben

## 45. Voice-Brücke, GTA-Treffer, Gruppenanruf-Teilnehmer (15.12.2026)

- [ ] Startlog txAdmin: keine Lua-Fehler aus pma-voice server/module/phone.lua oder radio.lua
- [ ] Gruppenanruf: Home drücken, Anruf wieder öffnen → Teilnehmernamen weiter sichtbar
- [ ] Gruppenanruf ablehnen, später im Gruppenchat auf den Hörer → beitreten (solange zwei im Anruf)

## 46. Durchsuchen, P-Taste, Nahkampf, Entfesseln, Admin-Nametag (15.12.2026)

- [ ] X-Menü → Durchsuchen (Person gefesselt): 10 s Abtast-Animation mit Fortschrittsbalken, danach öffnet sich das Inventar
- [ ] Während des Durchsuchens weggehen oder die Person wird entfesselt → „Das Durchsuchen wurde abgebrochen.“, kein Inventar
- [ ] Fremdes Inventar: kein Schlüssel- und kein Kleidungssymbol; im eigenen Inventar beide weiter vorhanden
- [ ] Taste P: Ragdoll wie bisher, das Pausenmenü öffnet sich nicht mehr (ESC öffnet es weiter)
- [ ] Faustschlag gegen anderen Spieler: normale GTA-Trefferreaktion; Leben sinkt einmal um den kleineren Wert (kein Abziehen und Zurückgeben mehr)
- [ ] Mit Weste schlagen: Weste sinkt nur um den kleineren Wert
- [ ] Paintball/Schusswechsel: Getroffener liegt bei keinem der beiden Spieler „tot“ am Boden; Leben/Weste sinken einmal um ca. 35 %
- [ ] Tödlicher Schuss: Opfer stirbt bei allen gleich (Todesbildschirm, Paintball zählt den Treffer)
- [ ] Gefesselte Person von hinten entfesseln: nach der Entfessel-Animation keine Hände-auf-dem-Rücken-Haltung mehr, Person läuft normal
- [ ] Stadt: keine Fußgänger, kein fahrender Verkehr; geparkte Autos stehen weiter am Straßenrand und lassen sich mit Dietrich aufbrechen
- [ ] Laden-/Job-NPCs stehen weiter an ihrem Platz
- [ ] Karte: keine Kreise der Gang-Gebiete mehr; `/gebiete` zeigt weiter Besitzer
- [ ] Admin (Admindienst oder F7): Nametag zeigt „Vorname Nachname (Accountname) [Charakter-ID] Frak X“
- [ ] Spieler in eine Fraktion einladen/entlassen → Fraktions-ID im Admin-Nametag ändert sich sofort

## 47. Slot-Inventar Phase 1 (15.12.2026)

- [ ] Startlog: Migration V101 „inventory_slot_layout angelegt“, keine Warnung „Slot-Anordnung wird nicht gespeichert“
- [ ] Inventar benutzen wie bisher (Items aufnehmen, verschieben, wegwerfen, geben): keine Änderung im Verhalten, keine Fehler im Serverlog
- [ ] /settings → Inventar: Slot-Einstellungen sichtbar, „Slot-Limits durchsetzen“ steht auf aus

## 48. Funk-Namen, Ringle (15.12.2026)

- [ ] Öffentlicher Funkkanal (z. B. 200): beim Funken kein Name im HUD
- [ ] Fraktionskanal: Name in Fraktionsfarbe; Staatskanal 100–110/911 mit zwei Staatsfraktionen: Namen beider sichtbar
- [ ] Handy offen, Pfeiltasten links/rechts: Funkmodus ändert sich nicht; Handy zu: Pfeiltasten schalten wie bisher Dauerfunk/PTT/aus
- [ ] Ringle: Leertaste startet, Schlange läuft gleichmäßig, Felder scharf und quadratisch, Futter erscheint nie auf der Schlange
- [ ] Ringle: zwei schnelle Richtungstasten werden nacheinander ausgeführt, keine Umkehr in sich selbst; Biss in sich selbst → Game Over, Leertaste neu

## 49. DMV-Lizenz, Streifen-Sicht, Special Units, Übersicht (15.12.2026)

- [ ] DMV-Tablet → Lizenzvergabe: Liste scrollt bis Jagdschein (altes und neues Design)
- [ ] Lizenz ausstellen, Person weiter als 3 m weg: Meldung „muss dir gegenüberstehen“; nah: Zahlungsfenster bei der Person (Bar/Karte), Lizenz erst nach Zahlung, Geld in der DMV-Kasse
- [ ] Zweites Ausstellen bei offener Zahlung bzw. vorhandener Lizenz: abgelehnt; Zahlung abbrechen: Meldung an den DMV, danach erneut möglich
- [ ] /settings → DMV: Preis ändern wirkt sofort im Zahlungsfenster
- [ ] Streifen-App: FIB (niedriger Rang) sieht alle Behörden; SAPD-/GOV-/Army-Leitung nur die eigenen Streifen
- [ ] Special Units: Unit-Mitglied ohne Special Duty sieht App, Streifen- und Einsatz-Ansicht „Special Units“ nicht; im Special Duty ja; SAPD/FIB/GOV/Army R10+, Chief, Commander ohne Special Duty ja
- [ ] FIB Rang 1 sieht die Übersicht von SAMD/SAPD/DMV/GOV/Army; SAPD R9 sieht keine fremde Übersicht, R10 schon; /settings → FIB Mindestrang ändern wirkt nach erneutem Öffnen des Tablets

## 50. Slot-Inventar: Raster-Oberfläche (15.12.2026)

- [ ] I-Taste: Tasche als Raster (5 Spalten, 25 Plätze), Kopf „belegt / gesamt Plätze“, die ersten drei Felder mit . , - beschriftet (altes und neues Design, /settings → Design)
- [ ] Ziehen innerhalb der Tasche: verschieben auf leeres Feld, zusammenführen auf gleiches Item, Tausch mit anderem Item; Anordnung bleibt nach Neuöffnen und nach Relog
- [ ] Umschalt+Ziehen und Rechtsklick → Teilen: Mengen-Dialog, geteilter Stapel landet im Zielfeld bzw. im ersten freien Feld
- [ ] Ziehen in Rucksack/Kofferraum/Lager/Spind/Haus/Handschuhfach auf ein bestimmtes Feld: Mengen-Dialog, Item landet genau dort; belegtes Feld mit anderem Item: „Der Platz ist belegt!“
- [ ] Doppelklick bzw. Rechtsklick → Benutzen (nur Tasche, nur benutzbare Items); Ziehen auf „Wegwerfen“ und Rechtsklick → Wegwerfen: Mengen-Dialog, nur aus diesem Feld
- [ ] Beweismittel (Hülsen): jedes Feld zeigt beim Überfahren seinen eigenen Beweistext
- [ ] Durchsuchen (fremdes Inventar): Raster nur lesend, Wegwerfen/Entziehen wie bisher; Geben-Modus: Rechtsklick → Geben
- [ ] Labor-Loot, Szenario-Lager, Staatsbank, Flecca: weiterhin Liste; Ziehen zwischen Liste und Raster funktioniert
- [ ] Erst nach diesen Tests: /settings → Inventar → „Slot-Limits durchsetzen“ an; volle Tasche (25 Plätze) lehnt ein 26. Item ab, Überlauf-Felder rot

## 51. Slot-Inventar: Schnelltasten . , - und Admindienst-Schriftzug (15.12.2026)

- [ ] Bestandsspieler: Weste liegt auf Feld „.“, Verbandskasten auf „,“ (erste Anordnung); Taste . zieht die Weste an (5 s), Taste , heilt (3 s), es wird genau das Item aus dem Feld verbraucht
- [ ] Beliebiges benutzbares Item (z. B. Essen) auf Feld „-“ ziehen, Taste - benutzt es; nicht benutzbares Item → Meldung „… kann nicht benutzt werden“
- [ ] Feld „-“ leer → Meldung „Taste „-“ ist nicht belegt“; Feld „.“/„,“ leer und Weste/Verband nur im Rucksack → wie bisher aus dem Rucksack
- [ ] Paintball/Fraktionskampf: . und , geben Weste/Heilung ohne Item wie bisher
- [ ] Minus bricht keine Animation mehr ab (Numpad 0 schon); Tasten in GTA-Einstellungen → FiveM als „Schnelltaste 1–3“ umlegbar, frühere Umbelegung von . und , bleibt
- [ ] Bei offenem Fenster, gefesselt, tot, im Gefängnis: Schnelltasten tun nichts
- [ ] Admin im Dienst: andere Spieler sehen keinen roten „Admindienst“-Schriftzug mehr; Admin-Nametags (Name/Leben) im Dienst und mit F7 weiterhin

## 52. Slot-Inventar: Sonderlager als Raster, Abschluss (15.12.2026)

- [ ] Labor, Humanlabor, Staatsbank, Flecca, Labor-Loot/Szenario-Lager erscheinen als Raster („n Gegenstände“), keine Liste darunter
- [ ] Aus diesen Rastern in die Tasche ziehen und umgekehrt: Mengen-Dialog, Items kommen an; Wegwerfen (Rechtsklick) nur bei Labor/Humanlabor/Staatsbank
- [ ] Rucksack, Kofferraum, Lager usw.: unter dem Raster steht keine zusätzliche Liste mehr
- [ ] /settings → Inventar: Slot-Anzahl je Lagerart ändern wirkt nach erneutem Öffnen
- [ ] Danach /settings → Inventar → „Slot-Limits durchsetzen“ einschalten und volle Lager prüfen (Ablehnung „keine Plätze mehr“, kein Item-Verlust)

## 53. Dealer-Verkauf: Menü zu, Sperre (15.12.2026)

- [ ] Beim Dealer „… Verkaufen“ wählen: NativeUI schließt sich, Fortschrittsbalken läuft, laufen/springen/einsteigen geht nicht
- [ ] Während des Verkaufs: Funk (F4, Sprechen), Telefon (F2) und Tablet (F3) öffnen und wieder schließen – danach weiterhin gesperrt
- [ ] E bricht ab („Verkauf abgebrochen.“), danach sofort wieder frei; nach regulärem Ende ebenfalls frei
- [ ] Gleiches bei Item-Verkäufer (Rohstoffe), Labor aufbrechen, Schlösser wechseln, Reparatur-Kit/GPS/Alarmanlage/Peilsender/Detektor, Verbandskasten: Telefon/Tablet öffnen und schließen → weiterhin gesperrt; E bricht ab und gibt sofort frei

## 54. Razzia: Army im Dienst, GOV im Special Duty, Schließzeit in /settings (15.12.2026)

- [ ] Army im Dienst oder GOV im **Special Duty** zählt bei der Razzia zur Mindestzahl (4) und als Anwesender am Dealer (Punkte); GOV im normalen Dienst zählt nicht
- [ ] Army/GOV (wenn sie zählen) sehen Blip, Meldungen und Punktestand der Razzia; F10 am Dealer startet für Army/GOV keine Razzia
- [ ] Hehler hochnehmen: Army im Dienst und GOV im Special Duty zählen zur Mindestzahl (4) und bekommen die Meldung „Hehler hochgenommen“; F10 am Hehler löst bei ihnen nichts aus
- [ ] /settings → Dealer: „Dealer nach erfolgreicher Razzia geschlossen für (Stunden)“ – geänderter Wert gilt für die nächste erfolgreiche Razzia

## 55. E-Abbruch, Item-Klick, Wegwerf-Animation (15.12.2026)

- [ ] Dealer-/Item-Verkauf, Labor, Schlosswechsel, Item-Nutzung: E bricht ab und die Aktion startet NICHT sofort neu; ein zweites E danach startet sie wieder
- [ ] Klick auf ein Item (ohne Ziehen) zeigt Namen + Benutzen/Teilen/Geben/Wegwerfen; Ziehen auf ein anderes Feld verschiebt wie bisher; Doppelklick benutzt (beide Designs)
- [ ] Wegwerfen: Charakter legt das Item ab und steht danach an derselben Stelle (kein Versatz nach links)

## 56. Diebstahl-Fahrzeuge, Schmuggel- und Hehler-Standorte (15.12.2026)

- [ ] Nach dem Neustart erscheinen über die Zeit herrenlose Fahrzeuge am Straßenrand (Log „Herrenloses Fahrzeug …“); /settings theft.spawnsPerDay testweise hochsetzen
- [ ] Herrenloses Fahrzeug: abgeschlossen, mit Dietrich aufbrechen und kurzschließen, beim Hehler (Badfrak) verkaufen
- [ ] Unberührtes Fahrzeug verschwindet nach der Lebensdauer, wenn niemand in der Nähe ist
- [ ] /schmuggel zeigt die neuen Routen (Paleto→Chumash, Chumash→Vespucci, LSIA→Sandy, Sandy-Heli→Cayo); Start- und Abgabepunkte erreichbar
- [ ] Hehler-Peds an Hafen Terminal, Paleto Bay, Sandy Shores, Cypress Flats stehen auf dem Boden und nicht in Wänden (sonst /hehleradmin verschieben)

## 57. Neue Item-Icons (15.12.2026)

- [ ] Inventar (alt + neu), Shop und Warenübersicht zeigen die neuen Icons; keine leeren/kaputten Bilder
- [ ] Icons sind in den Slots gut erkennbar (besonders Tuning-Kits, Medikamente, Waffen)

## 58. Abstürze und Asservaten-Transport (15.12.2026)

- [ ] /settings → Absturz → „MAZ jetzt auslösen“: Announce an alle „Ein Militärflugzeug ist abgestürzt!“ (ohne Ort); Wrack und Kiste stehen auf dem Boden
- [ ] Schweißbrenner an der Kiste (MAZ) bzw. am Wrack (Heli): Fortschritt, danach Inventar mit Beute-Bereich (Militärkisten / Langwaffen)
- [ ] Zivilist kann die MAZ-Kiste nicht öffnen; den Heli schon
- [ ] Militärkiste: Badfrak mit Brechstange bekommt Militärware; Staat bekommt Hinweis Asservatenkammer
- [ ] Behörden-LKW (SAPD/FIB/Army, auch fremde Behörde) leer am LKW-Punkt → Bestätigung → Boxen im Kofferraum, nur so viel wie passt; Kammer der Behörde des Punkts entsprechend leerer
- [ ] LKW mit Waren am LKW-Punkt → Bestätigung → Waren im Fraktionslager (bis zur Lagergröße)
- [ ] Humane Labs: Boxen abgeben; beim nächsten Humane-Labs-Szenario liegen die Items im Lager
- [ ] Badfrak bricht eine Beweismittelbox mit der Brechstange auf und bekommt Items aus der Kammer
- [ ] /settings: Absturzorte, Schmuggelrouten/Radarzonen, Hehler, Asservaten-Punkte anlegen/verschieben/entfernen (alt + neu, Rückfrage)
- [ ] crash.enabled aus → in der Primetime kein automatischer Absturz

## 59. Inventar-Aktionen, NPC-Fahrzeuge, Tauchen, Seerouten (15.12.2026)

- [ ] Klick auf ein Item: unten im Inventar Name + Benutzen/Teilen/Geben/Wegwerfen (alt + neu), Item markiert; × schließt
- [ ] Kein kaputtes Bild mehr im Inventar (fehlendes Icon → Original oder leer)
- [ ] Fort Zancudo: keine Panzer/Militärfahrzeuge; Strand: keine fahrenden NPC-Motorräder; Wasser: keine NPC-Boote
- [ ] Casino: Parkplatz und Vorfahrt ohne zufällige NPC-Fahrzeuge, auch nach 10 Minuten und nach Wegfahren/Wiederkommen
- [ ] /settings → Welt → „Geparkte NPC-Fahrzeuge erlauben“ aus: nach höchstens 30 s nirgends mehr geparkte NPC-Autos; wieder an: sie kommen zurück
- [ ] NPC-Wächter: Laden-/Job-NPCs, Jagdtiere, Miet-, Job- und Spielerfahrzeuge erscheinen weiterhin normal
- [ ] Support-Laptop → Spielerliste → Adminpanel: neue Aktionen (Heilen, Weste, Entfesseln, Festsetzen, Nachricht, Item geben, Entlassen, Verwarnung zurücknehmen, Fraktionssperre aufheben)
- [ ] Fraktions-Apps → Verwaltung: jede Mitgliederzeile einzeilig; Special Units: Dienstzeiten, Protokoll, Verwalten (grün) in dieser Reihenfolge
- [ ] Dienstzeiten: Spalte „Rang“ zeigt bei allen die Zahl
- [ ] Geparkte NPC-Autos in der Stadt gibt es weiter (Fahrzeugdiebstahl)
- [ ] Unter Wasser ca. 50 Sekunden Luft; /settings → Welt → Wert ändern wirkt sofort
- [ ] Motor mit O an/aus (und P drücken), danach tauchen → weiterhin ca. 50 Sekunden Luft, nicht nach 2 Sekunden tot
- [ ] /schmuggel zeigt Seeroute mit Startpunkt auf offener See; Start vom Boot aus (40 m), Ziel auf offener See; Army bekommt im Seeweg „Kontakt“

## 60. Illegale Einnahmen nur Schwarzgeld (15.12.2026)

- [ ] Schmuggel abliefern: nur Schwarzgeld (100× = 10.000 $), Bargeld unverändert
- [ ] Dealer-Verkauf, /rob, /schutzgeld, Hauseinbruch-Bargeldfund, Hehler: nur Schwarzgeld, kein Bargeld
- [ ] Schwarzgeld beim Wäscher waschen geht weiter

## 61. Item-Icons, Beute, Verschieben, /settings-Werkzeuge (15.12.2026)

- [ ] Waffen, Munition, Fische, Getränke im Inventar/Shop/Wrack zeigen Icons (keine kaputten Bilder)
- [ ] Aus Heli-/MAZ-Wrack herausnehmen: Beute-Fenster bleibt offen
- [ ] Item zwischen Tasche und Kofferraum schieben: Charakter rückt nicht nach links
- [ ] /settings → Absturz: „MAZ jetzt auslösen“/„Heli-Absturz jetzt auslösen“ oben sichtbar; Suche „heli“ findet den Button

## 62. Rangbezeichnungen (15.12.2026)

- [ ] /settings → Rangbezeichnungen: Fraktion wählen, Ränge 0–12 erscheinen mit aktueller Bezeichnung
- [ ] Bezeichnung ändern und speichern: Meldung „gespeichert“, nach erneutem Laden noch da; leeren = eingebaute Bezeichnung
- [ ] Laptop-App der Fraktion: Übersicht und Verwaltung zeigen „Rang N · Bezeichnung“ (auch offline Mitglieder)
- [ ] Rang + / Rang −: Ausführender, Betroffener und andere Mitglieder online bekommen eine Meldung mit Bezeichnung
- [ ] Einstellung „Rangänderung: alle Fraktionsmitglieder benachrichtigen“ aus: nur Ausführender und Betroffener
- [ ] Darknet Fraktion 32: Nicht-Leitung sieht keine fremden Ränge/Bezeichnungen

## 63. Item-Aktionen ohne Scrollen (16.12.2026)

- [ ] Item anklicken bei vollem Raster: Buttons erscheinen sofort unten an der Stelle von „Waffe wegwerfen“, ohne Scrollen
- [ ] ✕ schließt die Leiste, „Waffe wegwerfen / Waffe zerlegen“ ist wieder da
- [ ] Altes und neues Design

## 64. Einrichtung der Safehouse-Anwesen (16.12.2026)

- [ ] The Vinewood Residence (543 / 712): innen eingerichtet (Möbel, Wände, Kunst)
- [ ] Richman Villa, Rockford Hills (-1630 / 470): innen eingerichtet
- [ ] Tongva Estate (-2601 / 1874): innen eingerichtet, Hang weiterhin begehbar
- [ ] /mapdiag: Entity-Sets der Anwesen mit Interior ≠ 0

## 65. Ausweis-Name, Rangbezeichnung, SAMD/SAPD/GOV (16.12.2026)

- [ ] Fremden Personalausweis ansehen (Durchsuchen → Ausweis bzw. gezeigt bekommen): Strg+V fügt „Vorname Nachname“ ein
- [ ] Dienstausweis und eigener Ausweis: nichts wird kopiert
- [ ] Fraktions-App → Übersicht: Rangbezeichnung nur einmal („Rang 7 · Sergeant“)
- [ ] Nach dem Start: Log der Migration V107, Türen/Garagen/Fraktion heißen SAPD/SAMD/GOV bzw. „Government“
- [ ] Meldungen/Laptop/Handy-Notruf zeigen SAPD, SAMD, GOV statt LSPD, LSMD, DOJ
- [ ] Islapic: Fraktionskonto heißt „Government“ bzw. SAPD/SAMD, Log V108

## 66. Islapic-Handles, /checkliste, /settings (16.12.2026)

- [ ] Nach dem Start: Log der Migration V109 („@lspd → @sapd“ usw.), Islapic-Fraktionskonten heißen @sapd, @samd, @gov
- [ ] Islapic: Suche nach @sapd findet das Konto, Beiträge und Follower sind noch da
- [ ] /checkliste öffnet mit „Zu testen“; ein vom Server erkannter Punkt verschwindet dort und steht unter „Erledigt“
- [ ] /checkliste: OK/Fehler/Zurücksetzen, Notiz-Knopf, „x erledigte Punkte ausgeblendet – anzeigen“, beide Designs
- [ ] /settings: Bereiche auf-/zuklappen, Kategorie öffnen, Gruppenüberschriften, Wert ändern und zurücksetzen
- [ ] /settings: „Geändert“ zeigt nur abweichende Werte; Suche nach Kategorie (z. B. „Schmuggel“) findet sie; Rangbezeichnungen unter „Fraktionen & Staat“; beide Designs

## 67. Checkliste nur bei Erfolg, LSMC → SAMD (16.12.2026)

- [ ] Befehl aus der Checkliste mit falscher Eingabe ausführen (rote Meldung): Punkt bleibt unter „Zu testen“
- [ ] Derselbe Befehl richtig ausgeführt: Punkt wandert nach „Erledigt“ („vom Server erkannt“)
- [ ] /settings: „Anteil für die SAMD-Kasse“ und „Behandlung durch SAMD“; Dienstzeiten zeigen „SAMD“; FIB-Dispatch „(SAMD)“

## 68. Streifen-App: Übersicht (16.12.2026)

- [ ] Streifen-App öffnen: Übersicht ist die Startseite; Freigabe, DEFCON und alle sieben Behörden werden angezeigt
- [ ] SAPD/SAMD/GOV/Army/DMV (auch Leitung): FIB und Special Units mit Leitstellen-Status, aber Dienstzahl „–“
- [ ] FIB-Mitglied bzw. Spieler im Special Duty: Dienstzahl von FIB und Special Units sichtbar
- [ ] Special-Unit-Mitglied ohne Special Duty (ohne Leitung): Dienstzahl von FIB und Special Units „–“
- [ ] SAMD-/DMV-Leitung (Rang 10+): FIB-Zahl sichtbar, Special Units „–“; SAPD-/GOV-/Army-Leitung: beide sichtbar
- [ ] /leitstelle übernehmen → „Aktualisieren“: Behörde zeigt „Aktiv“ mit Nummer; abgeben → „Inaktiv“
- [ ] DEFCON ändern bzw. Freigabe erteilen/entziehen → „Aktualisieren“ zeigt den neuen Stand
- [ ] „Im Dienst“ stimmt mit den Mitgliedern im Dienst überein; beide Designs
- [ ] Streifen- und Einsatz-App: IslandV-Blau (wie Support), Kopfleiste im Fraktions-Reiter in Fraktionsfarbe
- [ ] Special-Units-App → Verwaltung: Rang und Nummer stehen in allen Zeilen bündig, auch mit Knöpfen Verwalten/Dienstzeiten/Protokoll

## 69. /sf-Rangmeldung und Checklisten-Reset (16.12.2026)

- [ ] /sf [Spieler] [gleiche Fraktion] [höherer Rang]: Admin, Betroffener und Fraktion erhalten „befördert“ mit Rangbezeichnung
- [ ] /sf mit niedrigerem Rang: Meldung „herabgestuft“; /sf in eine andere Fraktion: keine Rangmeldung
- [ ] Nach Neustart: Server-Log zeigt Backup und „V110 … alte Erkennung(en) entfernt“; /checkliste ohne alte Auto-Erkennungen
- [ ] Tabelle test_checklist_auto_bak_v110 enthält die alten Einträge

## 70. Spielersuche in Befehlen, Chat oben mittig (16.12.2026)

- [ ] /sf Vorname Nachname Fraktion Rang funktioniert; ebenso /sf Accountname … und /sf Spieler-ID …
- [ ] Je ein Befehl mit Accountname statt Name: /heal, /goto, /setdim, /w, /giveitem, /kick (Grund mit mehreren Wörtern)
- [ ] /warn und /tban per Accountname; /unban, /setfs, /remfs, /unsuspend per Accountname offline
- [ ] /setfs mit Accountname eines Accounts mit mehreren Charakteren: Hinweis „bitte Vor- und Nachname“
- [ ] /kick mit unbekanntem Namen: „Spieler nicht gefunden“, keine Ansage
- [ ] /dienstnummer, /chief, /codename, /scheidung per Accountname
- [ ] Chat (T) öffnet oben mittig; Ansagen oben bleiben lesbar
- [ ] Ohne Spielerangabe gilt man selbst: /sf 2 13, /heal, /revive, /giveitem 50 2, /setdim 5, /dienstnummer 123

## 71. DEFCON und Freigabe in der Streifen-App, Akten-App blau (16.12.2026)

- [ ] Streifen-App → Übersicht als SAPD/FIB/GOV/Army ab Rang 10: Knöpfe 1–5, Klick öffnet Bestätigung, „Ausrufen“ setzt DEFCON und Durchsage
- [ ] Unter Rang 10 bzw. SAMD/DMV: keine Knöpfe, nur Anzeige
- [ ] DEFCON 4/5 und Freigabe inaktiv: SAPD/FIB ab Rang 8 im Dienst sehen „Manuell erteilen“; Army erhält die Meldung
- [ ] Manuell erteilt: „Entziehen“ sichtbar und wirksam; bei DEFCON 1–3 statt Knopf der Hinweis „Entzug erst ab DEFCON 4“
- [ ] Offene Übersicht eines zweiten Spielers aktualisiert sich nach Änderung (auch /defcon)
- [ ] Fraktions-Apps SAPD, FIB, GOV, Army, SAMD, DMV, Special Units: keine DEFCON- oder Streifendienst-Kachel mehr, Übersicht sonst unverändert
- [ ] Akten-App: IslandV-Blau, Kopfleiste in Fraktionsfarbe; beide Designs

## 72. Eigene Inhalte und /assetcheck (16.12.2026)

- [ ] /assetcheck ohne eigene Packs: meldet Fahrzeuge und Kleidung (fehlende = Altlasten der Datenbank, Liste im Serverlog)
- [ ] Ein Test-Fahrzeug in islandv_cars: nach Neustart /veh <spawnname> funktioniert, /assetcheck meldet es nicht als fehlend
- [ ] Ein Test-Kleidungs-Pack in islandv_clothes_01: /cc zeigt die neuen Drawables hinter den originalen; bestehende Outfits unverändert
- [ ] Eine Test-Map in islandv_maps lädt ohne Flackern

## 73. Fahrzeuge per Befehl eintragen (16.12.2026)

- [ ] Nach Neustart: Server-Log zeigt Migration V111 (Spalte vehicles.modelClass)
- [ ] /addvehicle mit unbekanntem Spawnnamen: Hinweis „gibt es im Spiel nicht“, nichts eingetragen
- [ ] /addvehicle mit bereits eingetragenem Modell: Hinweis mit Fahrzeug-ID
- [ ] /addvehicle ivtest 85000 (eigenes Auto aus [assets]): Meldung mit ID, Art, Kraftstoff, Tank, Kofferraum, Kosten; /veh ivtest spawnt es
- [ ] Eigenes Motorrad eintragen: als Gutschein/Fraktionsfahrzeug fahrbar (Zweirad, nicht Auto) – auch nach Neustart
- [ ] /addvehicleshop ivtest <Autohaus-ID>: erscheint (sofort bzw. nach /refreshveh) im Autohaus, Kauf funktioniert

## 74. Kleidung per Befehl eintragen (16.12.2026)

- [ ] /addcloth ohne Name oder mit falschem Slot: verständlicher Hinweis
- [ ] /addcloth m 11 <zu hohes Drawable> 0 100 binco Test: Hinweis mit vorhandenem Bereich
- [ ] /addcloth m 11 <Drawable> alle 100 binco Test: Teile im Binco sofort sichtbar und kaufbar
- [ ] Gleicher Befehl erneut: „schon vorhanden“, keine doppelten Teile
- [ ] /addcloth w p0 <Drawable> 0 0 f2 Mütze: nach erneutem Einloggen in der SAPD-Umkleide

## 75. Charakter-Editor, Kleidungsladen und Umkleide (16.12.2026)

- [ ] Neuer Mann im Editor: Männerfrisuren, unter Behaarung gibt es den Bart, Bart und Bartfarbe wirken am Charakter
- [ ] Neue Frau im Editor: Frauenfrisuren, kein Bart
- [ ] Eltern: Ähnlichkeit und Hautton stehen auf 50 % und wirken sofort
- [ ] Farbauswahl (alt und neu): Farbe/Zweitfarbe umschalten, Pfeile, „Wie Farbe“, Farben stimmen mit dem Spiel überein
- [ ] Kleidungsladen: jedes Teil steht einmal da, Klick zeigt die Farben und eine Vorschau am Charakter, Kauf nur aus der Auswahl
- [ ] Warenkorb: „−“ entfernt genau dieses Teil, dasselbe Teil geht nicht doppelt hinein
- [ ] Umkleide: gleiche Darstellung, „Anziehen“ zieht die gewählte Farbe an, Outfits 1–8 laufen

## 76. Juwelier-Interior und Kleidungs-Packs (16.12.2026)

- [ ] Juwelier Vangelico: Verkaufsraum begehbar, keine geschlossene Attrappe, Kleidungsladen dort nutzbar
- [ ] server.cfg ohne ensure [clothes]: Konsole zeigt „Kleidungs-Packs in fester Reihenfolge: …“, kein „Access denied for command start“, Kleidung aus dem Pack sichtbar
- [ ] Zweites Pack in [clothes] gelegt, Neustart: kommt hinten dazu, bestehende Kleidung sieht unverändert aus
- [ ] /assetcheck zeigt die Reihenfolge der Kleidungs-Packs
- [ ] Pack testweise herausgenommen: Warnung in Konsole und /assetcheck, /addcloth gesperrt; zurückgelegt → wieder frei

## 77. Update-Hinweis im HUD und Special-Units-Liste (16.12.2026)

- [ ] Testserver nach einem Push: oben in der Mitte „Update verfügbar“, dann „Update wird installiert“ mit Schritt und Laufzeit
- [ ] Nach dem Bauen: grüner Hinweis „Update installiert, bitte neustarten“; nach dem Neustart in txAdmin ist er weg
- [ ] Fehlschlagender Stand (z. B. roter Test): roter Hinweis „Update fehlgeschlagen – nicht neustarten“
- [ ] Live-Server (islandv_testserver false): nie ein Update-Hinweis
- [ ] Erstes Verbinden mit allen Asset-Packs (Cache geleert): kein Kick während des Ladebildschirms, auch wenn es länger als 5 Minuten dauert; danach läuft die Login-Frist ab dem Login-Fenster
- [ ] Startlog Testserver: „HUD-Update-Hinweis aktiv (laufender Stand <Commit>)“ (ab dem zweiten Update nach diesem Stand), keine „Filesystem permission check“-Zeilen zu update-status alle 15 s
- [ ] Nach „Update installiert“: Countdown „Neustart in m:ss“ im HUD, Minutenmeldungen; nach Ablauf Kick mit „Serverrestart!“, txAdmin startet den Server neu, Hinweis danach weg
- [ ] /neustartstopp während des Countdowns: Neustart bleibt aus, alle bekommen eine Meldung, HUD zeigt „Automatischer Neustart abgebrochen“
- [ ] Neuer Push während des Countdowns: Countdown bricht ab, nach dem neuen „installiert“ startet er erneut
- [ ] /settings → Testserver: Auto-Neustart aus → nur Hinweis, kein Countdown; Vorwarnzeit ändern wirkt beim nächsten Update
- [ ] Special-Units-App → Verwaltung: Namen und Rangbezeichnungen vollständig, kein „…“, Spalten bündig, wenig Leerraum
- [ ] Ohne `add_ace resource.islandv command.quit allow`: nach dem Countdown einmal Kick, dann Log „Neustart fehlgeschlagen“, Einloggen wieder möglich, KEIN zweiter Countdown; HUD „in txAdmin neu starten“
- [ ] Mit der add_ace-Zeile: Countdown → Kick → txAdmin startet den Server neu
- [ ] Juwelier Vangelico: keine „Closed for Refurbishment“-Tafeln, Eingang offen, Verkaufsraum begehbar
- [ ] Auto ins tiefe Wasser fahren: Motor geht aus, startet nicht mehr (auch nach Rausziehen) bis zur Reparatur; gilt auch für /veh
- [ ] Boot, Jetski, Amphibienfahrzeug: fahren im Wasser normal weiter
- [ ] Auto nur mit Rädern im flachen Wasser: fährt weiter

## 78. Fraktionsrechte und Rangrechte (16.12.2026)

- [ ] Leitung (Rang 10) → Verwaltung → Mitglied „Verwalten“: Einzelrechte nach Gruppen, je Recht „ab Rang X“ oder „durch Rang“
- [ ] Rang-3-Mitglied bekommt „Mitglieder einladen“ → kann einladen; nach Entzug nicht mehr
- [ ] Reiter „Rangrechte“ nur für Rang 10+: „Mitglieder entlassen“ auf Rang 5 → Rang 5 kann niedrigere Ränge entlassen, Rang 4 nicht; „Zurück“ setzt auf Vorgabe
- [ ] Rang 10 kann keine Schwelle über 10 setzen; Rechte mit Schwelle 11/12 sind gesperrt (auch nicht vergebbar)
- [ ] Ohne Änderungen verhält sich alles wie vorher (Kasse, Lager, Garagen, Rundmeldungen, Akten, Razzia, Labor, Werkbank, Defibrillator …)
- [ ] Knöpfe Rank +/−, Kick, F-Medic und Einladung erscheinen nur mit dem jeweiligen Recht; altes und neues Design
- [ ] Gang (Darknet-App): Reiter „Rangrechte“ und Einzelrechte für Lager, Razzia/Labor/Werkbank funktionieren
- [ ] Fremd-Apps (Übersicht/Streifen) mit Einzelrecht unter Rang 10 sichtbar; /tuerlog, /dienstnummer, /chief folgen den Rechten
- [ ] Waffen-Gang: Rang 3 sieht an der Werkbank nur Rezepte bis Rang 3; Einzelrecht „Werkbank: Revolver“ → Revolver und Revolver-Magazin erscheinen und lassen sich herstellen
- [ ] DMV Rang 1: „Abschleppen“ im Menü → Meldung „Rang oder Recht fehlt“; mit Recht klappt es

## 79. Absturzplan verteilt (16.12.2026)

- [ ] Server-Log „Absturzplan …“: Arten wechseln sich ab (z. B. heli, maz, heli, maz), Abstände mindestens 25 min, MAZ mindestens 2 h, Heli mindestens 1,5 h auseinander
- [ ] Absturzplan zeigt je Primetime genau einen MAZ und einen Heli
- [ ] /absturzadmin start heli: großes Militärflugzeug-Wrack erscheint; Schweißbrenner rund um den Rumpf möglich, Beute öffnet sich
- [ ] /settings → Absturz → Wrack-Modell „Buzzard“ bzw. „klein“ → nächster Heli-Absturz nutzt das Modell (Buzzard-Wrack sichtbar?)
- [ ] Neustart spät in der Primetime: Log „… entfällt – Mindestabstände passen nicht mehr“, verbleibende Abstürze halten die Abstände
- [ ] Neustart in den letzten 15 min der Primetime: Log „Absturzplan …: keiner“ (kein Absturz mehr kurz vor Ende)
- [ ] /settings → Absturz → „Mindestabstand“ ändern → gilt ab dem nächsten Plan (nächster Primetime-Beginn bzw. Neustart in der Primetime)

## 80. Handy: „Wo ist?“, Nummern blockieren, Klingeltöne (16.12.2026)

- [ ] Server startet mit V114 ohne Fehler (Tabellen character_phone_blocks, character_location_shares, character_phone_settings)
- [ ] Kontakt öffnen: Avatar mit Initiale, Name, Nummer; Kacheln Anrufen/Nachricht/Favorit funktionieren, Stern bleibt nach erneutem Öffnen gesetzt; altes und neues Design
- [ ] Kontakt → „Standort teilen“: Gegenüber bekommt Hinweis, sieht unter „Wo ist?“ → Personen die Anfrage; erst nach „Annehmen“ erscheint der Marker auf der Karte
- [ ] „Wo ist?“: Marker bewegt sich mit der Person (ca. alle 5 s), Chip antippen zoomt auf die Person; Spiel/Sat/Print, Zoom +/−, Mausrad und Ziehen funktionieren
- [ ] Teilende Person im Flugmodus oder in einem Haus → „Kein Signal“, ausgeloggt → „Offline“; wer nur selbst teilt, sieht die andere Person nicht
- [ ] „Teilen“-Reiter: Freigabe per Nummer und aus den Kontakten, „Entziehen“ (zweimal tippen) → Marker beim Gegenüber verschwindet
- [ ] Nummer blockieren → Anruf dieser Nummer: Anrufer hört besetzt, beim Blockierenden klingelt nichts; SMS dieser Nummer kommt nicht an (Absender: „nicht zugestellt“)
- [ ] Einstellungen → Blockierte Nummern → Entblocken → Anruf und SMS kommen wieder an
- [ ] Einstellungen → Klingelton/SMS-Ton: Vorhören (Play/Stopp) und Auswahl; eingehender Anruf und SMS nutzen den gewählten Ton, auch nach Relog
- [ ] /settings → Handy: Intervall und Höchstzahlen ändern wirkt sofort

## 81. Design je Bereich: Smartphone, Tablet, Funkgerät, HUD, Benachrichtigungen, Ankündigungen (16.12.2026)

- [ ] /settings → Oberfläche: sechs neue Einträge „Design Smartphone/Tablet/Funkgerät/HUD/Benachrichtigungen/Ankündigungen“, alle auf „Wie Gesamtdesign“; ohne Änderung sieht alles aus wie vorher
- [ ] Gesamtdesign Alt, Smartphone auf Neu → Handy im neuen Design (Island, Uhr-Widget, Apps), Tablet/Funk/HUD/Inventar bleiben alt; sofort ohne Relog
- [ ] Gesamtdesign Neu, Tablet auf Alt → Tablet im alten Design (Rahmen, Kacheln, Apps wie Akte/Streifen), Rest neu; Ein-/Ausfahren passt zum jeweiligen Design
- [ ] Funkgerät einzeln Alt/Neu umstellen → nur das Funkgerät ändert sich
- [ ] HUD einzeln Alt/Neu → nur das HUD oben rechts (Geld, Funk, Uhrzeit, Essen/Trinken) wechselt
- [ ] Benachrichtigungen einzeln Alt/Neu → Meldungen rechts wechseln (Neu: Glas-Karte mit Symbol, Alt: farbige Kopfzeile), Rest bleibt
- [ ] Ankündigungen einzeln Alt/Neu → Announce oben wechselt (Neu: dunkle Karte mit Leuchtkante, Alt: vollflächige Farbe), Rest bleibt
- [ ] Mit „Spieler dürfen Design wählen“ an: Spielerwahl wirkt nur auf Bereiche mit „Wie Gesamtdesign“

## 82. Serverzeit deutsche Zeit (17.12.2026)

- [ ] Serverstart: Konsole zeigt „Zeitzone Europe/Berlin (+01:00), Serverzeit HH:MM“ mit der aktuellen deutschen Uhrzeit
- [ ] Neustart nach 22:45 deutscher Zeit: „Absturzplan …: keiner“; Neustart z. B. 19:00: Abstürze zwischen 19:00 und 22:45
- [ ] Automatische Neustarts kommen um 12:00 und 02:00 deutscher Zeit (Ankündigung vorher)
- [ ] /absturzadmin plan bzw. Zeitangaben im Handy/Tablet (Lotto, Wettbewerbe) zeigen deutsche Uhrzeit

## 83. Inventar 4 je Reihe, Schnelltasten in Reihe 2, Shop-Bilder (17.12.2026)

- [ ] Server startet mit V115 ohne Fehler (vorher automatisches Backup)
- [ ] Inventar: 4 Plätze pro Reihe; die Felder „. , -“ sind die ersten drei Plätze der zweiten Reihe
- [ ] Was vor dem Update auf „.“/„,“/„-“ lag (z. B. Weste, Verband), liegt danach wieder auf derselben Taste; Taste drücken benutzt es
- [ ] Neue Items landen zuerst in Reihe 1 bzw. hinter den Schnelltasten, die Schnelltasten-Felder erst, wenn sonst alles voll ist
- [ ] Teilen per Rechtsklick legt den Teil in den ersten freien normalen Platz
- [ ] Neuer Charakter: Weste liegt auf „.“, Verband auf „,“ (Reihe 2)
- [ ] Shop (24/7, Waffenladen usw.): Item-Bilder sichtbar, ebenso in Warenübersichten; beide Designs

## 84. Regelwerk-Rolle, Startpaket, Login-Bonus, Closed Alpha (17.12.2026)

- [ ] Server startet mit V116 und V117 ohne Fehler
- [ ] Bot-Dienst eingerichtet (deploy/server/README.md → Discord-Bot); `journalctl -u islandv-discord-bot` zeigt „Discord-Gateway verbunden – Regelwerk-Button aktiv“
- [ ] Discord: Bot hat „Rollen verwalten“, steht über der Regelwerk-Rolle, darf im Regelwerk-Channel „Kanal ansehen“ + „Nachrichten senden“
- [ ] txAdmin-Konsole `islandv_regelwerk_button` → Log „Regelwerk-Button gepostet: …“, im Channel steht unter dem Regelwerk die Nachricht mit grünem Button „Akzeptieren“ (Befehl nur einmal ausführen)
- [ ] Regelwerk im Channel: Kästen im IslandV-Blau (§1–§8), Button „Akzeptieren“ unter der letzten Nachricht; Link in der Abweisungsmeldung führt zum Anfang des Regelwerks
- [ ] Testaccount klickt „Akzeptieren“ → sofort Rolle + Meldung „Regelwerk angenommen …“ (nur für ihn sichtbar); erneuter Klick → „bereits angenommen“
- [ ] Neuer Spieler ohne Rolle: Account erstellen → Meldung mit Link zum Regelwerk; nach dem Klick erneut verbinden → Account wird angelegt
- [ ] Team entfernt einem Spieler die Rolle per Hand → Account-Erstellung wieder abgewiesen, bis er erneut klickt
- [ ] Server-Neustart in txAdmin: Button funktioniert auch WÄHREND des Neustarts (Bot-Dienst läuft weiter)
- [ ] Nach einem Update (Push): Bot startet von selbst neu (`journalctl -u islandv-discord-bot`: erneut „verbunden“)
- [ ] Bot-Dienst kurz stoppen (`sudo systemctl stop islandv-discord-bot`), klicken → „Interaktion fehlgeschlagen“, KEINE Rolle; Dienst starten, erneut klicken → Rolle
- [ ] Neuer Charakter: nach dem Intro Meldung „Dein Startpaket …“; Konto +10.000 $, Items im Inventar, Auto in der angegebenen Garage
- [ ] Zweiter Charakter desselben Accounts bekommt kein zweites Startpaket
- [ ] Bestehender Account: beim nächsten Login einmal Startpaket
- [ ] Login-Bonus: erster Login des Tages +1.500 $ („Tag 1 von 7“), weiterer Login am selben Tag nichts; am nächsten Tag „Tag 2 von 7“
- [ ] /settings → Einsteiger: Werte ändern (z. B. Fahrzeug „keins“) wirkt beim nächsten neuen Account
- [ ] Datenbank: `account_alpha` füllt sich mit Spieltagen

## 85. Discord folgt dem Spiel (17.12.2026)

- [ ] Server startet mit V118 ohne Fehler; `journalctl -u islandv-discord-bot` zeigt „PROBELAUF main-Discord …“
- [ ] Probelauf-Liste prüfen: stimmen die geplanten Rollen (+/-) und Kicks? Keine Fremdrollen (Entwickler, Booster, Bürger) in der Liste
- [ ] /settings → Discord → „Rollen-Abgleich scharf“ an → Einreisebeamter/Eventverwaltung werden angelegt, Rollen vergeben
- [ ] /sa auf Supporter → innerhalb 1 min Rollen „Supporter“ + „Team“; /sa 0 → Teamrollen weg, „Ehrenmitglied“ da
- [ ] /setfv bzw. /settv → Rolle Fraktionsverwaltung/Teamverwaltung kommt und geht
- [ ] Charakter auf Fraktionsrang 10 → „Leader“ im Haupt-Discord; Rang 9 → Leader weg
- [ ] Team-Discord: neues Teammitglied bekommt DM mit Einladung; nach Beitritt sofort Teamrang; /sa 0 → Kick + DM
- [ ] Fraktions-Discord: Fraktionsbereich je Fraktion angelegt (Rolle, Leader-Rolle, Kategorie mit allgemein/Sprachkanal/leitung)
- [ ] Fraktions-Einladung ingame → DM mit Einladung; nach Beitritt Fraktionsrolle; Uninvite → Kick (Superadministrator/Fraktionsverwaltung ohne Fraktion bleibt)
- [ ] /sf ändert Fraktion → Discord-Rolle folgt (ohne Relog)
- [ ] Fraktions-Discord: Leader bekommen „Leader“, Mitglieder „Staatsfraktion“ bzw. „Badfraktion“; „United States Army [NOCH NICHT!]“ wird als Army erkannt

## 86. Fraktionen verwalten (17.12.2026)

- [ ] Server startet mit V119 ohne Fehler (Spalten `fraction.archived`, `discord_fraction_map.color`)
- [ ] /settings → Fraktionen → „Fraktionen verwalten“: Liste aller Fraktionen; „Fraktion anlegen“ (Gang, Farbe Lila, Name) → nächste freie ID 15
- [ ] Neue Fraktion: /sf auf sie möglich; im Fraktions-Discord (scharf) Rolle in Lila + Kategorie „💬 | <Name>“ mit #informationen, #chat, Talk
- [ ] Umbenennen → Name ingame sofort neu, Discord-Rolle und Kategorie folgen; doppelter Name wird abgelehnt
- [ ] Farbe ändern → Schutzgeld-Läden sofort in neuer Farbe, Discord-Rollenfarbe folgt
- [ ] Archivieren (nur Projektleiter): Mitglieder online bekommen Meldung und sind raus (Waffen weg), offline ebenso; Gebiete/Läden/Händler neutral; Discord-Rolle wird allen entzogen, Rolle und Kanäle bleiben
- [ ] Archivieren einer Grundfraktion (1–7) und im Gangwar wird abgelehnt; /sf auf archivierte Fraktion: „gibt es nicht“
- [ ] Wiederherstellen → Fraktion wieder da (ohne Mitglieder), Geld/Lager unverändert
- [ ] Ohne Recht (unter Manager, ohne Fraktionsverwaltung) kein Zugriff; Archivieren erst ab Projektleiter

## 87. Adminränge verwalten – Rangleiter (17.12.2026)

- [ ] Server startet mit V120 + V121 ohne Fehler; `/adminrang liste`: 7 Einreisebeamter … 1 … Projektleiter oben (Stufe 1 Einreisebeamter … 7 Projektleiter)
- [ ] Gamedesigner ist kein Rang mehr: /rechte → Zusatzrolle „Gamedesign“ vergeben → Spieler hat die Rechte „ab allen Teamrängen“ (z. B. /goto, /t), aber nicht /kick
- [ ] /settings → Server & Betrieb → Adminränge → „Rang einfügen“ über Moderator, Farbe Grün, Name „Senior Moderator“ → Stufe 4, Administrator bis Projektleiter je eine Stufe höher
- [ ] /sa <Name> 4 → „Senior Moderator“; hat alle Moderator-Rechte, keine Administrator-Rechte; Noclip geht (wie Moderator)
- [ ] /rechte: Auswahl zeigt „Senior Moderator · Stufe 4“; Recht auf „ab Senior Moderator“ stellen → Moderator verliert es, Senior Moderator und höher haben es
- [ ] Danach weiteren Rang unter „Senior Moderator“ einfügen → Recht bleibt bei „Senior Moderator“ (wandert mit), Stufen stimmen
- [ ] Archivieren: mit Träger oder mit Recht, das auf ihn zeigt, abgelehnt; sonst archiviert, Ränge darüber rücken herunter; Wiederherstellen mit Platzwahl
- [ ] /sa: nur unter eigener Stufe, Manager und höher nur Projektleitung; /sa <Name> 0 entfernt den Rang
- [ ] Discord (scharf): Rolle „Senior Moderator“ in Grün im Haupt- und Team-Discord; Umbenennen/Farbe folgen; Gamedesigner-Rolle kommt über die Zusatzrolle


## 88. Website: Onepager und UCP (17.12.2026)

- [ ] Lokal: `npm run build:web`, dann `npm run web -- --cfg <secrets.cfg>` → http://localhost:8090 öffnet die Startseite
- [ ] Startseite: Hero mit Serverstatus (Spielerzahl, wenn der FXServer läuft), Über uns mit echten Zahlen, Features, Rollen (Reiter klicken), FAQ aufklappbar, Mitmachen, Zugänge
- [ ] Animationen: Abschnitte blenden beim Scrollen ein, Zahlen zählen hoch, Karten heben sich bei Maus; mit „Bewegung reduzieren“ (Windows: Animationen aus) bleibt alles ruhig
- [ ] Feiertags-Design: im Dezember bis 26.12. Schnee + „Frohe Weihnachten“; Vorschau mit /?saison=halloween und /?saison=ostern; mit islandv_web_season "aus" keine Deko
- [ ] /regelwerk: gleich wie im Discord, Abschnitte aufklappbar; /team: Ränge mit Farbe, höchste oben, Gamedesigner extra
- [ ] „Jetzt spielen“ und „Discord beitreten“ erscheinen erst, wenn islandv_web_connect / islandv_web_discord_invite gesetzt sind
- [ ] Discord-Login (islandv_discord_client_id/_secret in secrets.cfg, Redirect-URI <öffentliche URL>/auth/callback im Developer-Portal eingetragen): Anmelden → UCP zeigt Account, Rang, Zusatzrollen, Verwarnungen, Charaktere mit Geld und Fraktion
- [ ] Angemeldet bleiben: Browser schließen, Website neu starten → UCP öffnet ohne neues Anmelden; erst „Abmelden“ meldet ab (FXServer einmal neu gestartet, damit V122 web_session existiert)
- [ ] Discord-Konto ohne IslandV-Account → Hinweis „noch keinen IslandV-Account“; Abmelden → UCP fragt wieder nach Login
- [ ] Handy-Ansicht: Menü über ☰, alle Abschnitte lesbar
- [ ] UCP: je Charakter Fahrzeuge (Kennzeichen, Garage/unterwegs, km) und Häuser (Eigentümer/Schlüssel/Mieter); Verwarnungen mit Datum (aufgehobene blass); gesperrter Account zeigt Hinweis mit Datum

## 89. Web-ACP über den Spielserver (17.12.2026)

- [ ] ACP „Team“: Testaccount per Rang setzen (Stufe 1) und wieder auf 0 → ingame sofort, Discord-Rolle folgt; als Supporter nicht sichtbar
- [ ] ACP „Rechte“: Mindestrang eines Rechts ändern und „Standard“ → ingame /rechte zeigt dasselbe; nur Projektleiter sieht den Bereich
- [ ] ACP „Balancing“: Waffenfaktor ändern, „Letzte Änderung zurücknehmen“ → ingame /balance zeigt dasselbe
- [ ] ACP „Anti-Cheat“: Akte eines Spielers öffnen, Vermerk speichern; Schwelle ändern; Auswertung 7 Tage
- [ ] ACP „Admin-Log“: Einträge aus dem ACP tragen „(ACP)“, Suche und Blättern funktionieren
- [ ] ACP „Adminränge“: Testrang einfügen, umbenennen, Farbe ändern, archivieren → ingame /adminrang liste zeigt dasselbe, Admin-Log mit „(ACP)“
- [ ] ACP „Fraktionen“: Testfraktion anlegen und archivieren → Mitglieder raus, Discord folgt; Grundfraktionen 1–7 lassen sich nicht archivieren
- [ ] ACP „Rangbezeichnungen“: Fraktion wählen, Rang umbenennen → ingame sofort sichtbar; Feld leeren = Standard
- [ ] Supporter ohne /settings-Recht: ACP verweigert Werkzeuge und Rangbezeichnungen
- [ ] `islandv_acp_secret` (gleicher Wert, mind. 32 Zeichen) in der secrets.cfg; FXServer neu starten → Konsole „ACP-Brücke aktiv“; Website neu starten
- [ ] Ohne Login: /acp zeigt „Zum Login“; mit Login ohne Recht: Hinweis „fehlen dir die Rechte“
- [ ] Projektleiter: /acp zeigt dieselben Bereiche und Kategorien wie /settings; Suche findet Einstellungen
- [ ] Wert ändern → „Gespeichert – gilt ab sofort“; ingame /settings zeigt sofort den neuen Wert; Admin-Log/Webhook: „… (ACP) hat …“
- [ ] Ungültiger Wert (außerhalb der Grenzen) → Fehlermeldung, nichts geändert; „Standard“ setzt zurück
- [ ] Spielserver aus → ACP meldet „Spielserver nicht erreichbar“; falsches Geheimnis → „Geheimnis prüfen“, FXServer-Log „ACP-Anfrage abgelehnt“
## 90. UCP-Ausbau, Spieler werben Spieler, ACP-Verwaltung (18.12.2026)

- [ ] UCP „Charaktere“: Visum-Balken, „noch X Paydays“, Payday-Countdown läuft online sekündlich, offline steht „läuft nur online“
- [ ] UCP-Karte: Punkt an der richtigen Stelle (z. B. Legion Square → „Los Santos“, Sandy Shores), online aktueller Standort
- [ ] UCP: Lizenzen, Job, Business, Telefon, Ehepartner stimmen mit ingame überein
- [ ] Werben: eigener Code im UCP sichtbar, „Kopieren“ legt ihn in die Zwischenablage
- [ ] Werben: neuer Account gibt beim ersten Charakter einen falschen Code ein → Meldung, Charakter wird nicht angelegt; richtiger Code → Anlage
- [ ] Werben: nach Spawn bekommen beide je 2.500 $ (Benachrichtigung); Werber offline → Gutschrift beim nächsten Spawn
- [ ] Werben: Geworbener erreicht Visum 3, 5, 8 → beide erhalten die Stufe genau einmal; UCP zeigt Fortschritt und Summe
- [ ] Werben: eigener Code, zweiter Code, Code eines Accounts vom selben PC → abgelehnt
- [ ] /settings „Spieler werben Spieler“: Betrag ändern wirkt sofort; ausgeschaltet → keine Eingabe, keine Auszahlung
- [ ] ACP „Spieler“: Suche nach Account-/Charaktername; Geld ±, Visum, Lizenz an/aus, Fraktion → online sofort sichtbar, offline in der DB
- [ ] ACP „Spieler“: Verwarnen, Zeitbann, Entbannen, Kick; gegen höherrangiges Teammitglied → abgelehnt
- [ ] ACP „Businesses“: umbenennen (doppelter Name abgelehnt), Konto ± (nicht unter 0)
- [ ] ACP „Fahrzeuge“: ausgeparktes Fahrzeug einparken; Besitzer übertragen (Schlüssel weg); löschen nur mit Grund und Bestätigung
- [ ] ACP „Fraktionen“: Rang setzen, Mitglied entfernen, Kasse buchen; Fraktions-Discord folgt
- [ ] /rechte → Kategorie „Web-ACP Verwaltung“: Recht entziehen → ACP-Bereich/Knopf verschwindet, Server lehnt ab
- [ ] Team-Seite: Kategorien in Teamfarbe; /adminrang farbe ändern → Website zeigt nach ≤ 1 Min. die neue Farbe

## 91. Regelwerk-Seite in Kategorien (18.12.2026)

- [ ] /regelwerk: vier Reiter (Allgemein, Discord, Ingame, Fraktionen); Reiter wechselt den Inhalt, Adresse ?kategorie=… bleibt beim Neuladen
- [ ] Suche (z. B. „RDM“, „Account“) zeigt Treffer aus allen Kategorien mit Nummer und Fundstelle
- [ ] Direktlink auf eine Regel (z. B. /regelwerk?kategorie=ingame#I-3.1) hebt sie hervor
- [ ] Handy-Ansicht: Reiter umbrechen, Regeln lesbar

## 92. Website auf dem VPS (Webhost, 18.12.2026)

- [ ] Update-Journal: „Website bauen … ok“; live/[islandv]/islandv/web/index.html vorhanden
- [ ] `systemctl status islandv-web` aktiv; `curl -s http://127.0.0.1:8090/api/site` liefert JSON
- [ ] https://DOMAIN öffnet die Startseite mit gültigem Zertifikat; http:// und www leiten auf https://DOMAIN um
- [ ] Discord-Login über https://DOMAIN/auth/discord führt zurück ins UCP und bleibt angemeldet
- [ ] Nach einem Update startet islandv-web von selbst neu (Journal), Anmeldung bleibt bestehen
- [ ] Port 8090 ist von außen NICHT erreichbar

## 93. Testserver, Freigabe, Wipe, Backups außer Haus (18.12.2026)

- [ ] Testserver: in FiveM `connect <Server-IP>:30130` → Login mit Testdaten (Charaktere vom Vortag), Testmodus-Hinweise im Log
- [ ] Testserver nach 06:30: `journalctl -u islandv-test-restore` zeigt den Import der neuesten Live-Sicherung; danach läuft fivem-test wieder
- [ ] Offizieller Server: nach Neustart in txAdmin läuft er vom freigegebenen Stand (`promote.sh --status` zeigt live = stable)
- [ ] Update pushen → Testserver bekommt es, offizieller Server nicht; `promote.sh` → Bot und Website starten neu, offizieller Server nach Neustart
- [ ] `promote.sh --rollback` → voriger Stand, Bot/Website starten neu
- [ ] Wipe-Generalprobe auf islandv_test: Probelauf zeigt Zahlen; `--execute` → Charaktere 0, Accounts/Häuser/Fraktionsfahrzeuge bleiben; danach ingame: neuer Charakter, Startpaket, Login-Bonus, Fraktion/Haus kaufbar
- [ ] Backups außer Haus: nach `offsite-backup-setup.sh` steht in `~/fivem/.offsite-status` „ok“; `rclone ls islandv-crypt:db/daily` zeigt die Sicherung; Wiederherstellung einmal auf den Testserver ausprobieren

## 94. Alpha-Belohnung (18.12.2026)

- [ ] Während der Alpha (/settings → Einsteiger → Alpha-Erfassung an): Spawn an zwei Kalendertagen → `account_alpha.days` = 2, keine Belohnung
- [ ] Alpha-Erfassung aus → nächster Spawn: Hinweis „Danke fürs Testen!“ mit 10.000 $ + Tage × 1.000 $, Bankauszug „Alpha-Belohnung“
- [ ] Erneuter Spawn oder zweiter Charakter desselben Accounts: keine zweite Auszahlung
- [ ] Account ohne Alpha-Teilnahme: nichts
- [ ] Werte in /settings ändern (Grundbetrag, je Tag, Höchsttage, aus) → wirkt beim nächsten noch offenen Account
- [ ] Nach dem Wipe (`wipe.sh`): `account_alpha` ist noch da, Auszahlung an den neuen Charakter
- [ ] Discord (nach Scharfschalten des Abgleichs): Rolle „Alpha-Tester“ im Haupt-Discord angelegt → Tester bekommen sie

## 95. Datenschutz: Fristen, Auskunft, Löschung (18.12.2026)

- [ ] /settings → Datenschutz: vier Fristen sichtbar (180/30/30/365), 0 schaltet einen Bereich ab
- [ ] Nach 05:00 (mit Sicherung < 24 h): Konsole „Inhalte aufräumen: …“; alte Chat-Nachrichten, gelöschte IslaPic-Beiträge, alte Anzeigen, erledigte Tickets sind weg
- [ ] Web-ACP → Spieler → Datenauskunft herunterladen: JSON-Datei mit Account, Charakteren, Inventar, Fahrzeugen, Chats …; Passwort/Code geschwärzt; Eintrag im Admin-Log
- [ ] Löschung prüfen: Zähler stimmen; Teammitglied bzw. Business-Inhaber zeigt Blocker
- [ ] Löschauftrag anlegen (Grund + Accountname): Spieler wird getrennt, Verbinden zeigt „Dein Account wird auf deinen Wunsch gelöscht …“
- [ ] Zurückziehen: Verbinden geht wieder
- [ ] Neustart mit offenem Auftrag: Sicherung „vor-loeschung“, Konsole „Löschauftrag … gelöscht“; Haus wieder kaufbar, Fahrzeuge/Charaktere weg; Logs noch da
- [ ] Danach mit demselben Discord verbinden: neuer Account, Charaktererstellung
- [ ] Gebannter Account: nach dem Neustart Charaktere weg, Account und Bann bleiben

## 96. IslaPic im IslandV-Design (18.12.2026)

- [ ] Tablet → IslaPic im alten Design: blaugraue Kopfleiste „ISLAPIC“, dunkle Flächen, IslandV-Blau statt Rosa (Links, Knöpfe, aktiver Menüpunkt)
- [ ] Herz bei Gefällt mir rot, Unternehmens-/Gruppen-Abzeichen grün, Team-Abzeichen gold
- [ ] /settings → Oberfläche → Tablet auf „Neu“: IslaPic folgt der Akzentfarbe des neuen Designs
- [ ] Beitrag schreiben, Foto hochladen, kommentieren, folgen – alles bedienbar wie vorher

## 97. Feinschliff Inventar, Handy, Tablet, Website (18.12.2026)

- [ ] Inventar (alt und neu): Leiste mit Ausweis/Lizenzen/Schlüssel/Kleidung/Geld und Leiste „Waffe wegwerfen/zerlegen“ genau so breit wie das Inventar; beim Durchsuchen „Waffe entziehen“ ebenso
- [ ] Handy → Wo ist?: keine Umschalter Spiel/Sat/Print; Karte bis zum rechten Rand; Personenleiste und Reiter über der Home-Taste, Home-Taste anklickbar
- [ ] Handy → Kalender, Staatslotterie, Wettbewerbe, Lifeinvader, Taxi, Banking: Kopfleiste rechts bündig mit dem Inhalt
- [ ] Handy (Design alt): Home-Taste ist ein einzelner Balken und führt zum Startbildschirm
- [ ] Staatslotterie: ohne „Deine Lose“ und „Gewinnchance“; Jackpot, Lospreis, Verkauf wie vorher
- [ ] Streifen-App → Übersicht: kein „Aktualisieren“ mehr; Zahlen ändern sich nach spätestens 10 s von selbst (z. B. jemand geht in den Dienst); letzte Zeile frei über der Datumsleiste
- [ ] Inventar: Geld nur mit einem Dollarzeichen
- [ ] Wo ist? und UCP: GTA-V-Karte; eigener Standort und Freunde an der richtigen Stelle (z. B. Paleto, Sandy, Flughafen prüfen)
- [ ] Website angemeldet: oben rechts Profilbild mit Anfangsbuchstaben; Menü mit UCP, ACP nur bei Adminrang/Zusatzrolle, Abmelden; Klick daneben oder Esc schließt
- [ ] Website abgemeldet: wieder „Login“; auf dem Handy-Browser stehen UCP/ACP/Abmelden im Menü
- [ ] UCP: neuer Profilkopf, Kacheln mit Symbolen, Karte (mit Datei gta5.webp: GTA-V-Karte mit Pin an der richtigen Stelle)
- [ ] Regelwerk: „§ 1.1“ usw.; Suche zeigt § und darunter die Kategorie; Link …/regelwerk#A-1.2 springt zur Regel

## 98. Discord: Einladung bei geschlossenen DMs (18.12.2026)

- [ ] Spieler mit geschlossenen DMs, der ins Team bzw. in eine Fraktion kommt: beim Spawn Hinweis „offene Einladung für den Team-/Fraktions-Discord … Direktnachrichten erlauben“
- [ ] DMs zugelassen → spätestens nach einer Stunde kommt die Einladung per DM; danach beim Spawn kein Hinweis mehr
- [ ] Spieler mit offenen DMs bekommt nie einen Hinweis

## 99. Ladebildschirm (18.12.2026)

- [ ] Beim Verbinden: Foto, IslandV-Logo, Kasten „Verbindung“ mit Prozent, Schritt 1–5 und Balken; Tipps wechseln alle 8 s
- [ ] Mit music/loading.mp3: Musik startet leise und wird lauter; Pause per Knopf und Leertaste, Stumm, Lautstärke; nach erneutem Verbinden bleibt die Einstellung
- [ ] Ohne Musikdatei: kein Musik-Kasten, Tipp-Kasten geht bis zum rechten Rand
- [ ] Mauszeiger ist auf dem Ladebildschirm sichtbar; nach dem Laden verschwindet der Ladebildschirm wie bisher

## 100. Handy: Telefon, Kontakte, Nachrichten (18.12.2026)

- [ ] Telefon: Reiter unten „Ziffernblock“ und „Anrufliste“ mit Symbolen, Leiste bündig unten; beides im alten und neuen Design
- [ ] Ziffernblock: Tasten mit Buchstaben, Löschtaste entfernt die letzte Ziffer, * und # leeren die Eingabe, grüne Taste ruft an, Enter ruft an
- [ ] „Nummer hinzufügen“ öffnet Kontakte → neuer Kontakt mit der Nummer vorausgefüllt
- [ ] Anrufliste: nicht angenommener Anruf (Anrufer legt auf oder du lehnst ab) rot „Verpasst“, Filter „Verpasst“ zeigt nur diese; Tippen ruft zurück
- [ ] Kontakte: Reiter Favoriten/Kontakte; Kontakte A–Z mit Buchstaben (Umlaute unter dem Grundbuchstaben, Zahlen unter #), „+“ nur dort
- [ ] Favoriten: Tippen ruft an, ⓘ öffnet den Kontakt, Stern im Kontakt setzt/entfernt den Favoriten
- [ ] Nachrichten: Chatliste mit Avatar/Zeit, Reiter Chats/Gruppen unten; Gruppen funktionieren wie bisher
- [ ] Chat: oben nur Löschen (zweimal tippen); „+“ → Emoji, Standort senden, Anrufen; Eingabeleiste ohne Lücken
- [ ] Emojis: alle Kategorien, Emoji wird beim Empfänger richtig angezeigt (auch nach Neuverbinden), nur Emojis = groß
- [ ] Alte Nachrichten mit :) <3 usw. zeigen weiter die Bild-Emojis; Text mit <b> erscheint als Text
- [ ] „Wo ist?“: beim Zoomen wird die Karte nicht unschärfer als das Kartenbild selbst
- [ ] Einstellungen → Hintergrundbild: 8 neue Bilder wählbar, bleiben nach Neuverbinden gesetzt
- [ ] /rechte → Zusatzrollen: „Streamingverwaltung“ vergeben/entziehen; Discord-Rolle „Streamingverwaltung“ (muss im Discord angelegt sein) wird vergeben

## 101. Freigabe aus txAdmin (18.12.2026)

- [ ] txAdmin → Live Console `freigabe status` → Test- und offizieller Stand erscheinen in der Konsole
- [ ] `freigabe` → Ausgabe des Skripts, am Ende „FERTIG – Freigabe erteilt. Du kannst den Server jetzt in txAdmin neu starten.“; Neustart → neuer Stand läuft
- [ ] `freigabe` erneut ohne neuen Teststand → „Nichts Neues …“
- [ ] `freigabe zurueck` → alter Stand aktiv, Meldung zum Neustart
- [ ] Spieler im Chat /freigabe → passiert nichts

## 102. Automatischer Neustart (18.12.2026)

- [ ] Vor 11:55 bzw. 01:55 keine Ankündigung
- [ ] 11:55 bzw. 01:55: rote Ankündigung „in 5 Minuten (12:00 Uhr)“, danach jede Minute rot (4, 3, 2, 1 Minute); Neustart um 12:00/02:00
- [ ] Nach dem Neustart um 02:00 ist der Tagesbonus zurückgesetzt
- [ ] /restart 3 → rote Ankündigung mit Uhrzeit, Neustart nach 3 Minuten
- [ ] /settings → Server: Vorwarnzeit ändern wirkt beim nächsten Mal

## 103. Army-Streifen auf der Karte (18.12.2026)

- [ ] Freigabe aktiv (z. B. DEFCON 3): SAPD-Leitstelle sieht Army-Streifenfahrzeuge als „Army · Name“ auf der Karte
- [ ] Army-Leitstelle sieht SAPD-Streifen als „SAPD · Name“
- [ ] Freigabe entzogen (DEFCON 4/5) → Partnermarker verschwinden nach kurzer Zeit, eigene bleiben
- [ ] FIB sieht keine Army-Marker

## 104. Klassisches HUD (18.12.2026)

- [ ] Links über der Minimap: Training, Essen, Trinken, Sprachreichweite, Funk, Bargeld – nichts überdeckt die Minimap (auch bei anderer Bildschirmauflösung)
- [ ] Sprachreichweite wechseln: Stufe 1–3 füllt das Feld zu ⅓/⅔/voll mit 1/2/3 Wellen; Stufe 4 voll mit Megafon
- [ ] Funk an → grünes Feld; aus → leer
- [ ] Essen/Trinken sinken → Füllstand sinkt, Farbe läuft von grün (voll) über gelb nach rot (leer); Training füllt sich in IslandV-Farbe
- [ ] Geld erhalten/ausgeben → Bargeld aktualisiert sich
- [ ] /mute bzw. Team-Mute → durchgestrichenes Mikrofon, beim Team-Mute Restzeit daneben
- [ ] /settings Design Neu → gleiche Anordnung in neuen Farben

## 105. O'Neil-Ranch und Absturzwrack (18.12.2026)

- [ ] O'Neil-Ranch bei Grapeseed (ca. 2448 / 4973): Wohnhaus, Scheunen und Deko sind da, kein Loch/keine schwebenden Teile
- [ ] /absturzadmin start maz mehrmals (alle Orte): Wrack und Kiste liegen auf dem Boden, nicht darunter
- [ ] Spieler, der später dazukommt, sieht das Wrack ebenfalls am Boden
- [ ] MAZ zeigt das große Arena-Frachtflugzeug (xs_combined2_dystplane_10); Bugräder berühren den Boden (sonst /settings → „MAZ: Wrack tiefer…“ anpassen)
- [ ] In die Lücke zwischen den Wrackteilen stellen, /absturzadmin kiste → Kiste steht dort; nächster MAZ (/absturzadmin start maz) hat die Kiste wieder in der Lücke; Kiste lässt sich aufschweißen
- [ ] Wrack hat Kollision (man läuft/fährt nicht hindurch) – falls nicht, melden
- [ ] Ab welcher Entfernung ist das Wrack sichtbar (Modell-Sichtweite laut Daten nur ca. 100 m)?
- [ ] Jeder MAZ-Ort hat genug freie Fläche (kein Wrack in Häusern, Bäumen, Straßen)

## 106. Aufzüge, Doppeltüren, Türzustand, Staatszugriff (19.12.2026)

- [ ] `/aufzug nah` an einem Gebäude zeigt die Jumppoint-IDs in der Nähe
- [ ] `/aufzug koppeln <ID> <ID>` → E an einem Ende öffnet das NativeUI „Aufzug“ mit allen Stockwerken (oben zuerst, aktuelles „(hier)“)
- [ ] Stockwerk wählen → man landet dort; Exit schließt nur das Menü
- [ ] `/aufzug name Dach` am Stockwerk → Menü zeigt „Dach“
- [ ] Nicht gekoppelter Jumppoint springt weiter direkt, ohne Menü
- [ ] L an einem Stockwerk schließt nur dieses Stockwerk ab; im Menü „– abgeschlossen“, nicht wählbar; dort E → „Der Aufzug ist hier abgeschlossen!“
- [ ] `/aufzug loesen <ID>` → Jumppoint springt wieder direkt; `/aufzug liste` zeigt alle Aufzüge
- [ ] Doppeltür (zwei Flügel nebeneinander): L schließt beide gemeinsam auf/ab; Aufbrechen öffnet beide
- [ ] Tür und Jumppoint aufschließen (auch eine aufgebrochene Tür), Server neu starten → weiterhin offen
- [ ] SAMD-Tür/Jumppoint: SAPD, FIB, GOV, Army können mit L auf-/abschließen; Zivilist nicht
- [ ] SAPD: FIB, Army, GOV ja · Army: GOV, FIB, SAPD ja · GOV: FIB, SAPD, Army ja · DMV: FIB ja
- [ ] FIB-Tür: FIB ja; SAPD/GOV/Army nur Rang 10+, darunter nein
- [ ] Staatsfraktion Rang 0: keine Tür, kein Jumppoint, keine Fraktionsgarage; Leitung stellt im Laptop „Rangrechte“ → „Zugang“ auf Rang 0 → geht sofort
- [ ] Gang Rang 0: eigene Türen/Garage weiterhin wie bisher
- [ ] Türlog (/tuerlog) zeigt Aufzug-Schließungen der eigenen Fraktion

## Bereits ingame getestet
- [x] Telefon und Funk übertragen Sprache (15.12.2026, nach pma-voice Patch 11; `/voicediag`: Soll = pma, Brücke event=0 bag=13 – nur der GlobalState-Weg kommt an)
- [x] Login, Charakterauswahl, Spawn; Charakter-Erstellung (Mann und Frau: passende Kleidung/Frisuren)
- [x] Laufstil wählen, ausloggen, einloggen – Laufstil bleibt
- [x] Hände hoch (H): geht lebend; geht nicht tot oder gefesselt
- [x] Geldautomat ein-/auszahlen, Überweisung
- [x] Shop eines Unternehmens zeigt den Unternehmensnamen
- [x] Tankstelle: Jobfahrzeug lässt sich nicht tanken (Meldung)

## 107. Jumppoints mit Fahrzeug, Aufbrechen, Sicherheitsalarm (19.12.2026)

- [ ] Serverstart: V127 (jumppoint_vehicle_break) ohne FEHLER
- [ ] `/jumppoint nah` zeigt IDs; `/jumppoint fahrzeug <ID> an` → als Fahrer am Jumppoint E → Fahrzeug steht sauber auf der anderen Seite, nicht im Boden
- [ ] Mit Mitfahrer springen: beide sitzen noch im Fahrzeug, keine „Verdacht“-Meldung
- [ ] Am Ziel in Ausfahrtrichtung stellen, `/jumppoint richtung <ID>` → Fahrzeuge kommen in dieser Richtung an
- [ ] Nicht freigegebener Jumppoint im Fahrzeug: „Hier kommst du nur zu Fuß durch.“, man bleibt im Fahrzeug; zu Fuß geht er wie bisher
- [ ] Fahrzeug steht auf der anderen Seite im Weg → „Die andere Seite ist durch ein Fahrzeug blockiert.“
- [ ] Autoaufzug: gekoppelter, freigegebener Jumppoint zeigt im Fahrzeug nur die freigegebenen Stockwerke
- [ ] Abgeschlossenen Jumppoint mit Dietrich aufbrechen → offen; SAPD im Dienst bekommt „Es wurde ein Sicherheitsalarm gemeldet“, „Route“ im Laptop führt zum Jumppoint
- [ ] Aufbrechen mit E abbrechen (Tür, Jumppoint, Haus) → kein Notruf
- [ ] Tür aufbrechen → Notruf mit Route zur Tür; Hauseinbruch fehlgeschlagen → kein Notruf, erfolgreich → Notruf mit Route zum Haus
- [ ] `/jumppoint aufbrechen <ID> aus` → Dietrich wirkt dort nicht mehr

## 108. Training 90–125, Tagesabbau, Tageslimit (19.12.2026)

- [ ] Serverstart: V128 (character_training_counters) ohne FEHLER
- [ ] Training beginnen → Essen und Trinken je 1 % weniger (HUD)
- [ ] 1. und 2. Übung: „Training abgeschlossen (1/3)“ bzw. „(2/3)“, Stand gleich; 3. Übung: „Dein neues Trainings Level“ +5
- [ ] Nach 3 Erhöhungen am selben Tag (9 Übungen): weitere Übung möglich, Meldung „heute bringt dir weiteres Training keine Punkte mehr“
- [ ] Am nächsten Tag online (Login oder stündliche Prüfung) Stand −5; nach mehreren Tagen offline beim Login nur −5; nie unter 90
- [ ] Essen oder Trinken fällt unter 10 % → Meldung, Stand −10
- [ ] Stand 100: Sprint wie normal; 125: deutlich schneller; 90: spürbar langsamer beim Laufen und Sprinten, im Fahrzeug normal
- [ ] /settings → Charakter: Training-Werte ändern wirkt sofort

## 109. Kamera drehen in Tuning- und Kleidungsmenüs (19.12.2026)

- [ ] Tuning (F10) offen: rechte Maustaste neben dem Fenster gedrückt halten und Maus bewegen → Kamera dreht ums Fahrzeug; loslassen → Maus bedient wieder das Fenster
- [ ] Rechtsklick auf das Fenster selbst → Kamera bleibt stehen
- [ ] Kleidungsladen, Umziehen, Kleidung an/aus, Friseur, Tattoostudio: gleiches Verhalten
- [ ] Lackierung, Neon, Scheinwerferfarbe, Kennzeichen: gleiches Verhalten
- [ ] Beim Drehen: kein Zielen, kein Laufen, Fahrzeug fährt nicht los
- [ ] Rechte Taste gehalten, Fenster schließt (ESC) → danach normale Steuerung, keine hängende Kamera
- [ ] Beide Designs (Alt/Neu) prüfen

## 110. Fahrzeug-Handling: Suche, handling.meta, Höchstgeschwindigkeit (19.12.2026)

- [ ] /balance → Fahrzeug-Handling: Suche „sul“ zeigt alle passenden Modelle, Klick übernimmt das Modell
- [ ] Im Fahrzeug sitzend /balance öffnen: „Dein Fahrzeug“ zeigt die handling.meta-Werte und den wirksamen Speedcap
- [ ] Höchstgeschwindigkeit 280 für das eigene Modell setzen → sofort, ohne Aussteigen: Tacho erreicht ~280, nicht mehr
- [ ] Höchstgeschwindigkeit unter dem bisherigen Speedcap (z. B. 120) → Fahrzeug fährt nur noch 120
- [ ] Wert leeren (Standard) → wieder alter Speedcap aus der Fahrzeugliste
- [ ] Motor-Endgeschwindigkeit (handling.meta, km/h) und Lenkwinkel (Grad) ändern → wirkt live und plausibel (Einheiten prüfen!)
- [ ] ACP → Balancing: Suchfeld und Modell-Vorschläge funktionieren
- [ ] Beide Designs (Alt/Neu) prüfen

## 111. Chip Tuning und OBD Scanner (19.12.2026)

- [ ] Nach dem Start: Migration V129 im Log (Items 740/741, OBD Scanner bei 4 Staatsfraktionen)
- [ ] /chiphaendler punkt add Test → NPC erscheint; /settings → Chip-Tuning zeigt den Standort
- [ ] Am Händler E: Menü mit Preis in Schwarzgeld; mit zu wenig Schwarzgeld (Bargeld reicht nicht) → Ablehnung
- [ ] Mit genug Schwarzgeld kaufen → Item Chip Tuning, Schwarzgeld abgezogen
- [ ] Beamter im Dienst am Händler → abgewiesen
- [ ] Nicht-Mechaniker benutzt Chip im Fahrzeug → „Nur ein Mechaniker…“
- [ ] Mechaniker im Fahrzeug benutzt Chip → Fortschritt 45 s, danach eingebaut; Fahrer bekommt sofort +5 km/h Speedcap
- [ ] Nach Neustart/Ausparken: Chip noch verbaut (+5 bleibt)
- [ ] Zweiter Chip in dasselbe Fahrzeug → „bereits verbaut“
- [ ] Beamter (SAPD/FIB/GOV/Army) holt OBD Scanner im Ausrüstungslager, benutzt ihn am Fahrzeug → richtige Meldung mit Kennzeichen; Scanner bleibt
- [ ] OBD Scanner außer Dienst bzw. als Zivilist → abgelehnt
- [ ] Item-Icons Chip Tuning und OBD Scanner in beiden Designs

## 112. Chat-Tasten (19.12.2026)

- [ ] T öffnen, Text tippen, Strg+A markiert alles, Strg+C kopiert, Strg+V fügt ein
- [ ] Drei Befehle senden, dann Pfeil hoch ×3 → neuester bis ältester; Pfeil runter → zurück bis zur leeren Eingabe
- [ ] Außerhalb von Eingabefeldern lässt sich weiterhin kein Oberflächentext markieren

## 113. Blitzer nur mit Blaulicht befreit (19.12.2026)

- [ ] Polizeifahrzeug mit Blaulicht (ohne Sirene) zu schnell am Blitzer → kein Blitz
- [ ] Blaulicht und Sirene an → kein Blitz
- [ ] Beamter im Dienst ohne Blaulicht zu schnell → geblitzt, Akte und Mail; keine „hätte geblitzt“-Meldung
- [ ] Zivilist in einem Fahrzeug mit Blaulicht → kein Blitz
- [ ] Admin im Admindienst → kein Blitz
- [ ] In einer anderen Dimension zu schnell am Blitzer → kein Blitz

## 114. Ausrüstungslager: Meldungen und Munitionsmenge (19.12.2026)

- [ ] Kostenloses Item holen → Meldung „Du hast 1x … aus dem Ausrüstungslager genommen.“
- [ ] Kostenpflichtiges Item (z. B. Gang) → Meldung mit Preis, Bank um den Preis weniger
- [ ] Munition wählen → Mengenfenster öffnet sich (beide Designs); 10 eintippen → 10 Stück, Preis × 10 abgebucht, Meldung mit Menge und Preis
- [ ] Ungültige Menge (0, Buchstaben, über dem Maximum) → Hinweis, nichts abgebucht
- [ ] Mengenfenster mit X schließen → nichts passiert
- [ ] /settings → Fraktionen: Höchstmenge ändern wirkt sofort

## 115. Blaulicht und Sirene auf E (19.12.2026)

- [ ] Einsatzfahrzeug als Fahrer: E tippen → Blaulicht + Sirene
- [ ] Nochmal E → Sirene aus, Blaulicht bleibt
- [ ] Nochmal E → alles aus
- [ ] E gedrückt halten → Hupe, Blaulicht ändert sich nicht
- [ ] Mitspieler hört bei „nur Blaulicht“ keine Sirene
- [ ] Normales Auto: E verhält sich wie bisher
- [ ] Q und ALT tun nichts mehr (onx-evp-b-lightbars entfernt)
## 116. Alle Waffen als Items, Beamtenwaffen mit Siegel (19.12.2026)

- [ ] Server startet mit V130 ohne Fehler; Log nennt die ergänzten Waffen-/Munitions-Items
- [ ] Neue Waffe (z. B. Pistol MK2, Heavy Sniper, Sawed-Off) per Item ausrüsten → Waffe in der Hand
- [ ] Passende Munition laden → Schuss kommen dazu
- [ ] Neue Waffe zerlegen → Waffen-Item + Munitionspackungen zurück
- [ ] Feuerlöscher/Benzinkanister ausrüsten → voll befüllt
- [ ] Rauchgranate/Leuchtfackel benutzen → 1 Stück in der Hand
- [ ] Beamtenwaffe als SAPD/FIB/GOV/Army im Dienst ausrüsten → geht
- [ ] Beamtenwaffe außer Dienst oder als Medic im Dienst → „nur SAPD, FIB, GOV und Army im Dienst“
- [ ] Zivilist: Beamtenwaffe aus Kofferraum/Boden/Lager nehmen → gesperrt mit Meldung
- [ ] Tausch: Beamten-Item an einen Zivilisten anbieten → gesperrt
- [ ] Inventar: Beamten-Items zeigen ein kleines Siegel unten links, Menge bleibt unten rechts (beide Designs)
- [ ] Neue Icons wirken im Spiel stimmig

## 117. Waffenbilder aus dem Spiel (19.12.2026)

- [ ] Einloggen, Inventar mit Waffen öffnen → Waffen zeigen das GTA-Bild statt des gezeichneten Icons
- [ ] /waffenicons (Team) → Meldung „x/85 gefunden“ und Liste der fehlenden Waffen (Liste an die Entwicklung geben)
- [ ] Waffen ohne Spielbild zeigen weiter das gezeichnete Icon
- [ ] Beamtensiegel unten links auch auf Spielbildern sichtbar
- [ ] Munition behält das Munitions-Icon
- [ ] Shop/Ausrüstungslager: Waffen zeigen ebenfalls das Spielbild

## 118. Admin-Waffen (19.12.2026)

- [ ] /adminwaffe Advancedrifle 1000 → Waffe mit 1000 Schuss, kein Anti-Cheat beim Schießen
- [ ] Vorher Advanced mit 100 Schuss, /adminwaffe Advancedrifle 1000, schießen, /adminwaffeweg Advancedrifle → wieder 100 Schuss
- [ ] /adminwaffe Pistol 250 Vorname Nachname → Spieler bekommt sie, mit Meldung
- [ ] /adminwaffe Carbinerifle 300 alle → alle bekommen sie, Ankündigung (nur mit Recht „alle“)
- [ ] /adminwaffeweg alle alle → alle Admin-Waffen weg, eigene Waffen bleiben
- [ ] Verbotene Waffe (z. B. /adminwaffe Rpg 5) → schießen ohne Bann und ohne Waffenentzug
- [ ] Admin-Waffe zerlegen → „Admin-Waffen können nicht zerlegt werden!“
- [ ] Munitions-Item auf Admin-Waffe → gesperrt
- [ ] Ausloggen/Reconnect → Admin-Waffe weg, vorheriger Stand wieder da
- [ ] Polizei beschlagnahmt Admin-Waffe → kein Lager-Item daraus
- [ ] Rechte im Rechte-Panel unter „Admin-Waffen“ einstellbar

## 119. Ausrüstungsschrank-Editor und Waffenfraktions-Prüfung (19.12.2026)

- [ ] Server startet mit V131 ohne Fehler; Tabelle `backup_fraction_weapon_v131` existiert
- [ ] Alte Schrank-Einträge (Pistole, Taser, Weste, Pylone …) sind jetzt Items; Staatsfraktionen bekommen die Beamtenversion plus Beamtenmunition
- [ ] Schrank öffnen: Items, Waffen und Munition getrennt, Kategorie passt zum Item-Typ
- [ ] /settings → „Ausrüstungsschrank“: je Fraktion eine Liste; „Item hinzufügen“ (Item, Rang, Preis, Spezialisierung) → sofort im Schrank, ohne Neustart
- [ ] Rang/Preis ändern und Eintrag entfernen → sofort sichtbar
- [ ] Bad-Fraktion (11–30): Haken „Waffenfrak-Prüfung“ setzen. Solange jemand Mitglied einer Waffenfraktion (31–50) ist, ist der Eintrag weg; ohne Haken bleibt er sichtbar
- [ ] Letztes Waffenfraktions-Mitglied entlassen → nach höchstens 30 s ist der Eintrag mit Haken wieder da
- [ ] Bei Staats- und Waffenfraktionen gibt es keinen Haken
- [ ] /schrank ohne Recht → „Deine Rechte reichen hierfür nicht aus.“; Recht im Rechte-Panel unter „Ausrüstungsschrank“
- [ ] Schlagring-Item ausrüsten → funktioniert (früher „Fehlercode #4-…“)

## 120. Waffenaufsätze (19.12.2026)

- [ ] Server startet mit V132 ohne Fehler; Konsole „Waffen mit Aufsätzen: 0 Items“
- [ ] Aufsatz-Items 1400–1404 (zivil) und 1450–1454 (Beamte, mit Siegel) zeigen ihr Icon
- [ ] Pistol in die Hand, Schalldämpfer benutzen → sichtbar an der Waffe, Schuss leiser; zweiter Schalldämpfer → „bereits ein Aufsatz“
- [ ] Je Art an einer passenden Waffe prüfen (Pistole, SMG, Carbine, Pump, Sniper): Taschenlampe, Zielfernrohr, Griff, erweitertes Magazin sitzen. Fehlt ein Teil, Waffe und Art notieren (Komponentenname falsch)
- [ ] Aufsatz an unpassender Waffe (z. B. Molotov, Messer) → „Diese Waffe nimmt keinen Aufsatz … an!“
- [ ] Reconnect und Dienst an/aus → Aufsätze bleiben an der Waffe
- [ ] Waffe mit Aufsätzen zerlegen → Item „Pistol mit Schalldämpfer“ (bzw. „… mit 2 Aufsätzen“), gleiches Bild; ausrüsten → Aufsätze wieder dran
- [ ] Item anklicken → „Aufsätze entfernen“ (altes und neues Design) → Pistol + Schalldämpfer einzeln; bei vollem Inventar Meldung, nichts geht verloren
- [ ] Waffe mit Aufsätzen in Kofferraum/Lager legen, handeln → Aufsätze bleiben
- [ ] Beamten-Aufsatz: Zivilist kann ihn nicht nehmen; SAPD außer Dienst kann ihn nicht anbringen; im Dienst geht es
- [ ] Admin-Waffe + Aufsatz → „An Admin-Waffen können keine Aufsätze angebracht werden!“
- [ ] Werkbank (Waffenfraktion, auch ID 41–50): Herstellung → „Aufsätze herstellen“ → Auftrag mit 2x Eisen + 1x Stahl, Abholung gibt den Aufsatz
- [ ] /settings → Waffenherstellung: „Aufsatz …: Preis/Dauer“ und „Aufsätze je abgeholtem Auftrag“ wirken
- [ ] Ausrüstungsschrank: Aufsatz per /settings hinzufügen → eigene Kategorie „Aufsätze“ im Schrank

## 121. Spezialdienst-Haken, Gangwar 11–50, Dealer getrennt (19.12.2026)

- [ ] /settings → Ausrüstungsschrank → SAPD: Feld heißt „Nur im SWAT-Dienst“ (FIB „Nur im HRT-Dienst“)
- [ ] SAPD: Carbine R0 mit Haken → im normalen Dienst nicht im Schrank, im SWAT-Dienst sichtbar und ausrüstbar
- [ ] FIB: Special Carbine R0 mit Haken → nur im HRT-Dienst
- [ ] Haken über „Spezialdienst an/aus“ in der Liste umschalten → sofort wirksam
- [ ] Fraktion mit ID 41–50 (Waffenfraktion): Gangwar um Gebiet/Laden möglich, Waffendealer angreifen/handeln möglich
- [ ] Waffenfraktion an einem Drogen-Dealer → F10: „Um diesen Dealer kämpft ihr nicht …“
- [ ] Bad-Fraktion (11–30) am Waffendealer → F10: dieselbe Meldung, kein Kampf
- [ ] Fraktionsverwaltung: neue Waffen-Gang bekommt eine ID bis 50

## 122. Item-Icons im alten Stil, Bass-Effekt Ladebildschirm (19.12.2026)

- [ ] /settings → Oberfläche → „Design Item-Icons“ auf „Wie Gesamtdesign“, Server-Design Alt → Inventar zeigt die Original-Icons (z. B. Burger als Foto)
- [ ] Aufsatz, Ring oder Militärkiste im Inventar → Icon im alten Stil (gedämpft, plastisch), kein leeres Feld
- [ ] „Design Item-Icons“ auf Neu → Icons wechseln sofort ohne Neuverbinden auf die flachen SVGs; auch im Laden und in der Warenübersicht
- [ ] Waffen zeigen in beiden Stilen das Bild aus dem Waffenrad
- [ ] Ladebildschirm mit Musik: Hintergrundbild pulsiert dezent mit dem Bass, kein Ruckeln, nicht störend
- [ ] Musik pausieren (Leertaste) oder stumm → Bild ruht
