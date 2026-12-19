# IslandV – Changelog

## 19.12.2026 – Item-Icons im alten Stil, Bass-Effekt auf dem Ladebildschirm

- Neu: /settings → Oberfläche → „Design Item-Icons“ (Wie Gesamtdesign / Alt / Neu), wirkt sofort für alle.
  - Alt: die Original-Icons aus RageMP (plastische Bilder, graue Waffen). 65 Items haben kein Original (u. a. Aufsätze, neue Waffen, Schmuck, Kisten); für sie gibt es eigene Icons im alten Stil: gedämpfte Farben, feiner Umriss, Licht und Schatten, Waffen in Grau (ui/public/icons/items-alt, scripts/gen-item-icons-alt.mjs).
  - Neu: das bisherige eigene SVG-Set (flach, kräftiger Umriss).
  - Waffenbilder aus dem Spiel (Waffenrad) gelten in beiden Stilen.
- Neu: Ladebildschirm: Das Hintergrundbild pulsiert sanft mit dem Bass der Musik (höchstens 1,2 % Zoom und 5 % Helligkeit, schneller Anstieg, langsames Abklingen). Bei Pause oder Stumm ruht das Bild.
- Geändert: Das alte Design zeigte bisher ebenfalls das neue SVG-Set. Standard ist jetzt „Wie Gesamtdesign“, also im alten Design die Original-Icons.
- Geändert: Fehlt ein Item-Bild, greift für alle Fenster eine gemeinsame Ersatzkette: alter Stil → SVG → PNG → leeres Feld. Bisher galt das nur im Raster-Inventar.

## 19.12.2026 – Spezialdienst-Haken, Gangwar bis Fraktion 50, Dealer getrennt

- Neu: Ausrüstungsschrank der Staatsfraktionen: Haken „Nur im Spezialdienst“. In /settings heißt er je Fraktion „Nur im SWAT-Dienst“ (SAPD), „Nur im HRT-Dienst“ (FIB), „Nur im Secret Service-Dienst“ (GOV) oder „Nur im Special Forces-Dienst“ (Army). Ein Eintrag mit Haken ist nur im Spezialdienst sichtbar und ausrüstbar, z. B. Carbine ab Rang 0 nur für SWAT.
- Geändert: Gangwar, Gebiete, Schutzgeld, Dealer-Kämpfe und Heat gelten für alle Fraktionen 11–50 (bisher 11–40).
- Geändert: Bad-Fraktionen (11–30) kämpfen nur um Drogen-Dealer, Waffenfraktionen (31–50) nur um den Waffendealer. Vorher konnten Bad-Fraktionen auch den Waffendealer angreifen.
- Geändert: Die Fraktionsverwaltung vergibt Waffen-Gang-IDs von 31 bis 50. Die Drogenverarbeitung der Gangs und die Saison-Belohnung für Waffenfraktionen gelten ebenfalls bis 50.

## 19.12.2026 – Waffenaufsätze

- Neu: Aufsätze als Items: Schalldämpfer, Waffen-Taschenlampe, Zielfernrohr, Griff und erweitertes Magazin, jeweils auch als Beamtenversion mit Siegel.
- Neu: Waffe in die Hand nehmen und den Aufsatz benutzen bringt ihn an. Er bleibt an der Waffe gespeichert, auch nach Neuverbindung und Dienstwechsel.
- Neu: Zerlegst du eine Waffe mit Aufsätzen, bleiben sie auf dem Waffen-Item („Pistol mit Schalldämpfer“). Ausrüsten bringt sie wieder an.
- Neu: Inventar → Item anklicken → „Aufsätze entfernen“ gibt die Waffe und die Aufsätze einzeln zurück (beide Designs).
- Neu: Waffenfraktionen stellen Aufsätze an der Werkbank her (Herstellung → Aufsätze herstellen; 2x Eisen + 1x Stahl). Preis, Dauer und Abholmenge stehen in /settings → Waffenherstellung, das Recht „Werkbank: Waffenaufsätze“ gilt ab Rang 3.
- Neu: Aufsätze haben im Ausrüstungsschrank eine eigene Kategorie.
- Geändert: Die Werkbank steht allen Waffenfraktionen 31–50 offen (bisher 31–40).
- Beamten-Aufsätze benutzen nur SAPD, FIB, GOV und Army im Dienst. Admin-Waffen nehmen keine Aufsätze.

## 19.12.2026 – Ausrüstungsschrank-Editor

- Neu: /settings → „Ausrüstungsschrank“: je Fraktion Items hinzufügen, Rang/Preis ändern und Einträge entfernen. Die Änderung gilt sofort, ohne Neustart.
- Neu: Die Kategorie im Schrank (Items, Waffen, Munition, Aufsätze) kommt automatisch aus dem Item-Typ.
- Neu: Bad-Fraktionen (ID 11–30): Haken „gilt für die Waffenfraktions-Prüfung“ je Eintrag. Mit Haken ist der Eintrag weg, solange jemand Mitglied einer Waffenfraktion (31–50) ist. Ohne Haken (z. B. Nahkampf, Pistole) bleibt er immer kaufbar.
- Neu: /schrank (Team, Recht „Ausrüstungsschrank“ ab Rang 7) für dieselben Änderungen im Chat.
- Geändert: Die alten Schrank-Funktionen (Pistole, Taser, Weste, Pylone, Flare, Defi …) sind jetzt echte Items. Staatsfraktionen bekommen die Beamtenversion samt Beamtenmunition. Die alte Tabelle wird vorher gesichert.
- Geändert: Ein Schrank-Eintrag zeigt den Namen des Items mit Rang und Preis.
- Geändert: Der Schlagring kann als Item ausgerüstet werden (früher „Fehlercode #4-…“).

## 19.12.2026 – Admin-Waffen

- Neu: /adminwaffe <Waffe> <Munition> [Vorname Nachname | Accountname | alle] gibt dir, einem Spieler oder allen eine Waffe.
- Neu: /adminwaffeweg <Waffe | alle> [Spieler | alle] nimmt genau die Admin-Waffen wieder ab, der vorherige Stand kommt zurück. Beispiel: Advanced mit 100 Schuss, Admin gibt 1000, Abnehmen → wieder 100.
- Admin-Waffen werden nie gespeichert und sind beim Verlassen des Servers weg, auch nach einem Absturz.
- Admin-Waffen kann man nicht zerlegen und keine Munition darauf laden. Fallenlassen nimmt sie ab, eine Beschlagnahme erzeugt kein Lager-Item.
- Der Anti-Cheat ignoriert Admin-Waffen, auch verbotene wie RPG oder Minigun.
- Neu: Rechte-Gruppe „Admin-Waffen“: geben und abnehmen ab Rang 5, an alle ab Rang 6.

## 19.12.2026 – Waffenbilder aus dem Spiel, Siegel unten links

- Neu: Waffen zeigen im Inventar und in Shops das Bild aus deinem eigenen GTA. Es wird nichts heruntergeladen oder verteilt.
- Gibt es für eine Waffe kein Spielbild, bleibt das gezeichnete Icon. Das gilt auch auf der Website, im ACP und wenn ein Bild nicht lädt.
- Neu: /waffenicons (Team) zeigt, wie viele Waffenbilder aus dem Spiel gefunden wurden und welche fehlen.
- Geändert: Das Beamtensiegel sitzt jetzt klein unten links, die Stückzahl bleibt unten rechts.

## 19.12.2026 – Alle Waffen als Items, Beamtenwaffen mit Siegel

- Neu: Alle GTA-Waffen gibt es jetzt als Item, auch Pistol MK2, SNS, AP Pistol, Sawed-Off, Heavy Sniper, MG, Combat MG MK2, Marksman Rifle MK2, Rauchgranate, Feuerlöscher und viele mehr. Ausgenommen sind Werfer und Raketen, Ray-/Alien-Waffen und Sprengstoff.
- Neu: Jede Waffe und jede Munition gibt es zusätzlich als Beamtenversion („Beamten …“).
- Neu: Beamten-Items zeigen im Inventar ein kleines Beamtensiegel unten links (beide Designs).
- Neu: 37 neue Waffen-Icons im Stil der vorhandenen.
- Geändert: Beamtenwaffen und -munition benutzen nur noch SAPD, FIB, GOV und Army im Dienst (bisher jeder im Dienst).
- Geändert: Andere Spieler kommen an Beamten-Items nicht mehr heran: kein Aufnehmen aus Kofferraum, Boden oder Lager, kein Tausch.
- Neu: Alle Waffen lassen sich zerlegen; die Munition kommt als Packungen zurück.
- Behoben: Einige Beamtenwaffen (z. B. Military Rifle, Combat MG) hatten ein falsches Bild.

## 19.12.2026 – Blaulicht und Sirene auf E

- Neu: Als Fahrer eines Einsatzfahrzeugs schaltet kurzes Tippen auf E der Reihe nach: Blaulicht + Sirene → nur Blaulicht → aus. E gedrückt halten hupt weiter.
- Der Sirenenton (stumm/laut) ist für alle Mitspieler gleich. J schaltet den Ton wie bisher zusätzlich um.
- Hinweis: Das Fahrzeug-Pack onx-evp-b-lightbars (Q/ALT) nimmt der Betreiber vom Server.

## 19.12.2026 – Ausrüstungslager-Meldungen, Munitionsmenge, Blitzer in Dimensionen

- Neu: Wer etwas aus dem Ausrüstungslager holt, bekommt immer eine Meldung mit Menge und Itemname, z. B. „Du hast 1x OBD Scanner aus dem Ausrüstungslager genommen.“ Kostet es Geld, steht der Preis dabei: „Du hast 10x Pistolenmunition für 50 $ gekauft.“
- Neu: Bei Munition aus dem Ausrüstungslager tippt man die Menge ein (1 bis 250, einstellbar unter /settings → Fraktionen). Der Preis gilt je Stück und wird von der Bank abgebucht.
- Geändert: In anderen Dimensionen wird niemand mehr geblitzt.

## 19.12.2026 – Blitzer: nur Blaulicht befreit

- Geändert: Blitzer lösen nicht aus, solange am Fahrzeug das Blaulicht an ist – mit oder ohne Sirene, egal wer fährt.
- Geändert: Staatsfraktionen im Dienst werden ohne Blaulicht ganz normal geblitzt (Strafe, Akte, Mail).
- Entfernt: Die Meldung „Der Beamte … hätte geblitzt werden sollen!“ an SAPD/FIB fällt weg.
- Admins im Admindienst werden weiterhin nicht geblitzt.

## 19.12.2026 – Handling-Suche, Höchstgeschwindigkeit, Chip Tuning, OBD Scanner, Chat-Tasten

- Neu: Das Fahrzeug-Handling (/balance und ACP) hat eine Suchleiste über alle Fahrzeugmodelle. Ein Klick auf ein Modell übernimmt es ins Eingabefeld.
- Neu: Ingame zeigt das Panel die handling.meta-Werte deines aktuellen Fahrzeugs und den wirksamen Speedcap.
- Neu: Feld „Höchstgeschwindigkeit (km/h, Speedcap)“ im Handling. Ein eingetragener Wert (z. B. 280) ersetzt den Speedcap des Modells für alle Fahrer sofort. Das Fahrzeug fährt dann genau so schnell; reicht der Motor nicht, wird er so weit angehoben.
- Geändert: Handling-Werte werden in handling.meta-Einheiten eingegeben und überschreiben die handling.meta des Modells live (Endgeschwindigkeit in km/h, Lenkwinkel in Grad).
- Neu: Item „Chip Tuning“ (illegal). Es gibt ihn nur beim Chip-Tuning-Händler und nur gegen Schwarzgeld (Standard 25.000 $, /settings → Chip-Tuning). Händler-Standorte setzt das Team mit /chiphaendler oder in /settings; ohne Kartenpunkt.
- Neu: Nur ein Mechaniker kann den Chip im Fahrzeug sitzend einbauen (45 s). Danach liegt der Speedcap des Fahrzeugs 5 km/h höher (einstellbar). Der Chip bleibt dauerhaft im Fahrzeug.
- Neu: Item „OBD Scanner“ für SAPD, FIB, GOV und Army (Ausrüstungslager, kostenlos). Im Dienst am Fahrzeug benutzen → Meldung mit Kennzeichen, ob ein Chip-Tuning verbaut ist.
- Behoben: Im Chat (T) funktionieren Strg+A, Strg+C und Strg+V wieder; Markieren war in der ganzen Oberfläche gesperrt.
- Behoben: Pfeil runter im Chat-Verlauf übersprang einen Eintrag. Jetzt geht Pfeil hoch zu älteren Befehlen und Pfeil runter Schritt für Schritt zurück bis zur leeren Eingabe.

## 19.12.2026 – Kamera drehen in Tuning- und Kleidungsmenüs

- Neu: In Tuning (auch Lackierung, Neon, Scheinwerferfarbe, Kennzeichen), Kleidungsladen, Umziehen, Kleidung an/aus, Friseur und Tattoostudio dreht man mit gedrückter rechter Maustaste neben dem Fenster die Kamera. Auf dem Fenster selbst passiert dabei nichts. Gilt für beide Designs.
- Während des Drehens ist nur die Kamera frei: Man zielt nicht, läuft nicht und lenkt nicht.

## 19.12.2026 – Schließsignal am Fahrzeug

- Behoben: Fahrzeug aufschließen: 2× Hupe und Lichter an, abschließen: 1× Hupe und kurzes Licht. Vorher war es genau umgekehrt.
- Behoben: Wer direkt nach dem Aufschließen wieder abschloss, bekam kein Abschließsignal, weil das Aufschließsignal noch lief. Jetzt ersetzt das neue Signal das laufende sofort. Schnelles L-Drücken erzeugt weiterhin kein Hupkonzert: Höchstens ein Signal je 0,3 s, das letzte zeigt immer den tatsächlichen Zustand.

## 19.12.2026 – Training: 90–125, Tagesabbau, Tageslimit

- Geändert: Der Trainingsstand liegt zwischen 90 und 125 und ändert sich in 5er-Schritten. Bei 100 sprintet man so schnell wie normal in GTA, darüber schneller und darunter langsamer (90 = 10 % langsamer).
- Geändert: Für je 3 abgeschlossene Übungen gibt es +5 Punkte, höchstens 3-mal am Tag. Danach kann man weiter trainieren, bekommt an dem Tag aber keine Punkte mehr. Nach jeder Übung steht der Fortschritt da (z. B. 2/3).
- Neu: Jeder Übungsbeginn kostet 1 % Essen und 1 % Trinken.
- Geändert: Statt −10 pro Stunde über 100 % verliert man jetzt 5 Punkte an jedem Tag, an dem man online ist, bis höchstens 90. Tage, an denen man offline war, zählen nicht.
- Neu: Fällt Essen oder Trinken unter 10 %, sinkt der Trainingsstand um 10 Punkte (je Bedürfnis einmal pro Unterschreitung).
- Neu: Alle Werte sind in /settings → Charakter einstellbar. Die alte Einstellung „Abbau über 100 % je Stunde“ entfällt.

## 19.12.2026 – Adminpanel neu, Mitgliederlisten einzeilig, Rang als Zahl

- Geändert: Das Adminpanel im Support-Laptop sieht aus wie das Fenster „Dienstzeiten“, mit kleineren Knöpfen und Kacheln für Geld, Fraktion, Gesundheit und Status.
- Neu im Adminpanel: Heilen, Weste, Entfesseln, Festsetzen/Lösen, Dimension 0, aus Admin-Knast bzw. CP-Prison holen, Verwarnung zurücknehmen, Item geben und Nachricht an den Spieler. Es gelten die Rechte der jeweiligen Befehle; die Nachricht hat ein eigenes Recht (Standard Rang 3).
- Behoben: „Fraktionssperre aufheben“ im Adminpanel wurde immer als unbekannte Aktion abgelehnt.
- Geändert: Mitgliederlisten in SAPD, FIB, GOV, Army, SAMD, DMV, Darknet und Unternehmen sind einzeilig, lange Rangnamen brechen nicht mehr um.
- Geändert: Special-Units-App: Dienstzeiten, Protokoll und das grüne „Verwalten“ stehen wie in den Fraktions-Apps.
- Geändert: Special-Units-App: Vor dem Namen steht bei der Leitung (R10+) „Directorate“, sonst „SWAT/HRT/SF/SS Chief“ bzw. „… Commander“, normale Mitglieder haben nichts. Die eigene Chief-/Commander-Spalte entfällt.
- Geändert: Dienstausweis im Special Duty: Dienstgrad wie in der Special-Units-App (Directorate, „SWAT Chief“, „SWAT Commander“ …), normale Mitglieder SWAT Officer, HRT Agent, SS Beamter, SF Soldat (vorher „Unknown“).
- Geändert: Dienstzeiten und Aktivität zeigen den Rang als Zahl (Name beim Drüberfahren). Unternehmen zeigen weiter die Rolle.

## 19.12.2026 – Casino-Parkplatz frei, NPC-Wächter

- Behoben: Auf dem Casino-Parkplatz erscheinen keine zufälligen NPC-Fahrzeuge mehr.
- Neu: NPC-Wächter – der Server lehnt Zufalls-NPCs zusätzlich selbst ab und räumt Reste alle 30 Sekunden weg (/settings → Welt). Feste NPCs und Jagdtiere bleiben.
- Neu: Einstellung „Geparkte NPC-Fahrzeuge erlauben“ (/settings → Welt, Standard an). Aus = keine geparkten NPC-Fahrzeuge mehr auf der ganzen Karte.

## 19.12.2026 – Jumppoints mit Fahrzeug, Aufbrechen, Sicherheitsalarm

- Neu: Freigegebene Jumppoints lassen sich mit Fahrzeug nutzen: Als Fahrer am Jumppoint (bis 4 m) E drücken, das Fahrzeug springt mit allen Insassen. Gilt auch für Aufzüge (Autoaufzug: im Fahrzeug erscheinen nur freigegebene Stockwerke).
- Neu: Team-Befehl /jumppoint (nah, fahrzeug <ID> an|aus, richtung <ID> [aus], liste). Standard ist „nur zu Fuß“.
- Neu: Abgeschlossene Jumppoints und Aufzug-Stockwerke lassen sich wie Türen aufbrechen – Vorgabe Dietrich, 60 Sekunden; je Jumppoint einstellbar mit /jumppoint aufbrechen <ID> dietrich|schweissbrenner|aus [Sekunden].
- Neu: Aufgebrochene Türen, Jumppoints und Häuser lösen den Notruf „Es wurde ein Sicherheitsalarm gemeldet“ beim SAPD aus; die Route führt zum Standort.
- Geändert: Beim Hauseinbruch kommt der Notruf erst nach erfolgreichem Aufbrechen, nicht mehr schon beim Ansetzen. Die Einstellung „stiller Alarm nach“ entfällt.
- Geändert: An nicht freigegebenen Jumppoints und Aufzügen passiert im Fahrzeug nichts mehr außer einem Hinweis; vorher wurde man aus dem Fahrzeug gezogen.

## 19.12.2026 – Schlüsselzugriff angepasst, Rangschwelle für Türen und Garagen

- Geändert: Zugriff auf Türen und Jumppoints: SAMD → SAPD, FIB, GOV, Army · SAPD → FIB, Army, GOV · Army → GOV, FIB, SAPD · GOV → FIB, SAPD, Army · DMV → FIB · FIB → nur FIB, von SAPD, GOV und Army nur die Leitung (Rang 10+).
- Neu: Im öffentlichen Dienst (SAMD, SAPD, FIB, DMV, GOV, Army) haben Rang 0 standardmäßig keinen Zugriff mehr auf Türen, Jumppoints und Fraktionsgaragen. Die Leitung stellt im Fraktions-Laptop unter „Rangrechte“ → „Zugang“ ein, ab welchem Rang (z. B. ab Rang 0 oder ab Rang 1); Einzelrechte gehen auch.

## 19.12.2026 – Aufzüge, Doppeltüren, Türzustand, Staatszugriff

- Neu: Aufzüge – gekoppelte Jumppoints öffnen mit E ein Menü mit allen Stockwerken. Einzelne Jumppoints springen weiter direkt. Team-Befehl /aufzug (nah, koppeln, loesen, name, liste).
- Neu: Abschließen je Stockwerk mit L; abgeschlossene Stockwerke sind im Menü nicht wählbar.
- Neu: Doppeltüren – nebeneinanderliegende Türflügel (bis 3 m, gleiche Fraktion oder Flügel ohne Fraktion) werden immer gemeinsam auf- und abgeschlossen, auch beim Aufbrechen.
- Geändert: Türen und Jumppoints behalten ihren Zustand über einen Neustart – jetzt auch aufgebrochene, wieder verschlossene und von der Asservatenkammer verschlossene Türen.
- Geändert: Staatsfraktionen haben gegenseitigen Schlüsselzugriff: SAMD → SAPD, FIB, GOV, Army · SAPD → FIB, Army, GOV · Army → GOV, FIB · GOV → FIB · FIB-Türen wie bisher FIB und GOV. Gilt für Türen und Jumppoints.

## 18.12.2026 – MAZ: Wrack tiefer, Kiste in der Lücke

- Geändert: Das MAZ-Frachtflugzeug sinkt 2 m tiefer in den Boden, damit auch die Bugräder aufliegen (einstellbar in /settings → Absturz, „MAZ: Wrack tiefer in den Boden setzen“).
- Neu: /absturzadmin kiste (auch als Knopf in /settings → Absturz) – in die Lücke zwischen den Wrackteilen stellen, Befehl eingeben: Die Kiste springt dorthin, und die Lage gilt für jeden weiteren MAZ.

## 18.12.2026 – Ladebildschirm: neue Musikdatei

- Geändert: Neue Fassung von „Flower In A Hurricane“ (GTA-VI-Soundtrack) auf dem Ladebildschirm, vom Betreiber bereitgestellt; Datei 3,7 MB statt 9,2 MB, Start weiterhin bei 0:33.

## 18.12.2026 – MAZ: großes Arena-Frachtflugzeug

- Behoben: Das große Frachtflugzeug-Wrack erschien beim MAZ nicht – es ist nur Teil der GTA-Karte und kann nicht frei platziert werden. Der MAZ zeigt jetzt fest das abgestürzte viermotorige Frachtflugzeug aus der Arena (xs_combined2_dystplane_10, ca. 260 × 93 m), sauber auf den Boden gesetzt; die Kiste steht seitlich am Rumpf. Die Auswahl „MAZ: Wrack-Modell“ in /settings entfällt.

## 18.12.2026 – Ladebildschirm-Musik ab 0:33

- Geändert: Die Musik auf dem Ladebildschirm beginnt bei 0:33 und springt am Ende wieder dorthin zurück.

## 18.12.2026 – O'Neil-Ranch und Absturzwrack am Boden

- Behoben: Die Gebäude der O'Neil-Ranch bei Grapeseed fehlten (FiveM lädt sie nicht von sich aus) – werden jetzt beim Start geladen.
- Geändert: Der Militärflugzeug-Absturz (MAZ) zeigt jetzt ein großes, zerbrochenes Frachtflugzeug (ca. 160 × 90 m) statt des kleinen Jet-Wracks; die Militärkiste steht neben dem Rumpf. Das alte Wrack ist in /settings (Absturz: „MAZ: Wrack-Modell“) wählbar.
- Behoben: Das Wrack eines Absturzes konnte unter der Map landen, wenn der Boden höher lag als die hinterlegte Höhe des Absturzortes. Der Client sucht den Boden jetzt von oben und setzt Wrack und Kiste darauf.

## 18.12.2026 – Klassisches IslandV-HUD über der Minimap

- Geändert: Das HUD sitzt wieder wie im originalen IslandV links über der Minimap, von oben nach unten: Training, Essen, Trinken, Sprachreichweite, Funk, Bargeld. Jede Kachel füllt sich von unten: Training in der IslandV-Farbe, Essen und Trinken stufenlos von grün (100 %) über gelb bis rot (0 %), Funk grün bzw. orange.
- Neu: Sprachreichweite – das Feld füllt sich mit den Stufen 1–3, der Lautsprecher zeigt dabei 1, 2 bzw. 3 Schallwellen; auf Stufe 4 bleibt es voll und zeigt ein Megafon. Stumm/Team-Mute wie bisher (durchgestrichenes Mikrofon, Restzeit daneben).
- Geändert: Funk zeigt wie im alten HUD ein Mikrofon. Beide Designs (Alt/Neu) mit eigenen Farben.
- Entfernt: Datum/Uhrzeit im HUD und die bisherige Geldbox oben rechts samt Statusreihe (auf Wunsch des Betreibers ersetzt).

## 18.12.2026 – Army-Streifendienst: Streifen auf der Karte

- Neu: Bei aktiver Army-Streifendienst-Freigabe sehen SAPD und Army auf der Karte auch die Streifenfahrzeuge der jeweils anderen Fraktion (Marker „Army · …“ bzw. „SAPD · …“, Farbe nach Status). Wer Marker sieht, bleibt gleich (Leitstelle bzw. Recht „Fahrzeugmarker“, im Dienst). In der Laptop-Streifenliste gab es das schon.

## 18.12.2026 – Sneak Peeks Inventar

- Behoben: Sneak Peek #2.1 (Inventar) zeigt den Kofferraum jetzt wie im Spiel mit Slot-Raster.
- Geändert: Sneak Peek #5.3 war ein zweites Inventar-Bild und zeigt jetzt das Hehler-Menü (woche-05-3-hehler.png); Collage in Woche 8 neu erzeugt.

## 18.12.2026 – Automatischer Neustart pünktlich um 02:00 und 12:00

- Geändert: Der automatische Neustart passiert jetzt genau um 02:00 und 12:00 Uhr (bisher begann der 5-Minuten-Countdown erst zur vollen Stunde, Neustart also 02:05/12:05).
- Neu: 5 Minuten vorher rote Ankündigung an alle, danach jede Minute erneut rot bis zum Neustart (mit Uhrzeit). Die Vorwarnzeit ist in /settings (Kategorie Server) einstellbar.
- Neu: Auch /restart und der Update-Neustart kündigen sich rot an.

## 18.12.2026 – Freigabe aus der txAdmin-Konsole

- Neu: Konsolenbefehl `freigabe` (txAdmin → Live Console): gibt den Testserver-Stand für den offiziellen Server frei und meldet am Ende „FERTIG – … jetzt in txAdmin neu starten“ oder „FEHLGESCHLAGEN“. Dazu `freigabe status` und `freigabe zurueck`. Nur aus der Konsole nutzbar, nicht von Spielern.
- Geändert: Die Freigabe zeigt den Teststand an und weist darauf hin, wenn der Testserver gerade einen neueren Stand baut.

## 18.12.2026 – Handy: Telefon, Kontakte und Nachrichten im iOS-Aufbau

- Geändert: Die Reiter in Telefon, Kontakte und Nachrichten liegen jetzt unten als Leiste mit Symbolen (wie beim iPhone), bündig mit dem Bildschirmrand – in beiden Designs.
- Geändert: Telefon – Reiter „Ziffernblock“ (vorher „Tastatur“) und „Anrufliste“ (vorher „Verlauf“). Ziffernblock mit großer Nummer, „Nummer hinzufügen“ (öffnet neuen Kontakt mit der Nummer), runden Tasten mit Buchstaben, grüner Anruftaste und Löschtaste für die letzte Ziffer.
- Neu: Anrufliste mit Umschalter „Alle / Verpasst“; nicht angenommene Anrufe stehen rot als „Verpasst“. Zeiten wie beim Handy: heute Uhrzeit, „Gestern“, Wochentag, sonst Datum.
- Geändert: Kontakte mit Reitern „Favoriten“ (Tippen ruft an, ⓘ öffnet den Kontakt) und „Kontakte“ (nach Alphabet mit Buchstaben-Überschriften, „+“ für neuen Kontakt); runde Avatare mit Anfangsbuchstaben.
- Geändert: Nachrichten – Chatliste mit Avatar, Name und Zeit, Reiter „Chats / Gruppen“ unten. Chat mit Sprechblasen, oben nur noch Löschen (zweimal tippen); „+“ unten öffnet Emoji, Standort senden und Anrufen.
- Neu: Emoji-Auswahl mit allen Standard-Emojis (1.648, 9 Kategorien wie bei WhatsApp); Nachrichten nur aus Emojis werden groß angezeigt. Ältere Bild-Emojis in alten Nachrichten werden weiter angezeigt.
- Behoben: Die Eingabeleiste im Chat hatte links, rechts und unten Lücken.
- Behoben: Nachrichtentext anderer Spieler wurde ungefiltert als HTML angezeigt; er wird jetzt als Text dargestellt.
- Geändert: „Wo ist?“-Karte wird beim Zoomen in voller Auflösung des Kartenbilds gezeichnet statt hochskaliert.
- Neu: 8 neue Handy-Hintergründe (Einstellungen → Hintergrundbild, jetzt 14 Bilder + Standard).
- Neu: Zusatzrolle „Streamingverwaltung“ (Rechte-Panel /rechte, Web-ACP, Discord-Rolle gleichen Namens).

## 18.12.2026 – Neuer Ladebildschirm

- Geändert: Der Ladebildschirm vor dem Verbinden ist im IslandV-Design: Foto von Los Santos, IslandV-Logo und Kästen wie im Spiel (Verbindung mit Fortschritt und Schritt 1–5, wechselnde Tipps, Musik).
- Neu: Musik auf dem Ladebildschirm mit Titelanzeige, Pause (auch Leertaste), Stumm und Lautstärke; die Einstellung bleibt gespeichert, die Musik wird sanft eingeblendet. Aktiv, sobald die Datei `music/loading.mp3` vorliegt.
- Neu: Musikdatei des Betreibers (`music/loading.mp3`) hinzugefügt – der Musik-Kasten ist damit aktiv.

## 18.12.2026 – Spickzettel für den Betrieb

- Neu: deploy/server/SPICKZETTEL.md – alle Befehle für Verbindung, Freigabe, Testserver, Discord-Bot, Sicherungen, Assets und Ingame-Admin auf einer Seite.

## 18.12.2026 – Discord-Einladung bei geschlossenen DMs

- Neu: Hinweis beim Spawn, wenn der Bot eine Einladung in den Team- oder Fraktions-Discord nicht per Privatnachricht zustellen konnte: Der Spieler soll in Discord Direktnachrichten von Server-Mitgliedern zulassen. Sobald die Einladung ankommt, kommt auch kein Hinweis mehr.
- Geändert: Kam eine Einladung nicht an, versucht der Bot es nach einer Stunde erneut (zugestellte Einladungen weiter erst nach „Einladung erneut nach“ Tagen).

## 18.12.2026 – Serverliste und Discord-Abgleich

- Neu: Server-Icon für die FiveM-Serverliste (deploy/server/islandv_icon.png, 96 × 96) und fertige Angaben für Name, Beschreibung, Tags und Sprache (deploy/server/README.md, Abschnitt „Serverliste“).
- Neu: Discord-Rolle „Alpha-Tester“ im Haupt-Discord angelegt.
- Geändert: Rollen-Abgleich Spiel → Discord ist scharf geschaltet (Betreiber-Freigabe). Die Rangänderung bei zwei Accounts während des ersten Laufs war gewollt; der Bot hat ihre Teamrollen richtig entzogen. Im Team- und Fraktions-Discord muss die Rolle des Bots über den Team- und Fraktionsrollen stehen, sonst kann er dort keine Rollen vergeben.

## 18.12.2026 – GTA-V-Karte, Streifen-Übersicht live, ein Dollarzeichen

- Neu: „Wo ist?“ im Handy und die Standortkarte im UCP zeigen jetzt die GTA-V-Karte (vom Betreiber gestellt). Die Positionen sind an Paleto Bay, Sandy-Shores-Flugplatz, Flughafen, Hafen, Vespucci und Chumash ausgerichtet. Das Bild ist klein (452 × 678): Beim starken Hineinzoomen wird es unscharf.
- Geändert: Die Streifen-Übersicht aktualisiert sich alle 10 Sekunden selbst, solange sie offen ist. Der Knopf „Aktualisieren“ ist weg, und die letzte Zeile (Special Units) liegt nicht mehr unter der Datumsleiste des Tablets.
- Behoben: Unter dem Inventar standen zwei Dollarzeichen (Symbol und „$ 2.500“). Jetzt sind Symbol und Betrag ein Feld.

## 18.12.2026 – Feinschliff an Inventar, Handy, Tablet und Website

- Geändert: Die beiden Leisten unter dem Inventar (Ausweis, Lizenzen, Schlüssel, Kleidung, Geld bzw. „Waffe wegwerfen“/„Waffe zerlegen“) sind jetzt genau so breit wie das Inventar.
- Geändert: „Wo ist?“ hat nur noch eine Karte – die Umschalter Spiel/Sat/Print sind weg. Die Karte reicht bis zum rechten Rand, und Personenleiste und Reiter liegen über der Home-Taste statt darunter. Als Kartenbild nutzt die App die GTA-V-Karte (Datei ui/public/map/whereis.webp); fehlt sie, erscheint wie bisher ein Raster.
- Behoben: Die farbigen Kopfleisten mancher Handy-Apps (z. B. Kalender, Staatslotterie, Wettbewerbe, Lifeinvader, Taxi, Banking) hatten rechts mehr Abstand als die Karten darunter.
- Behoben: Die Home-Taste des Handys im alten Design bestand aus zwei übereinanderliegenden Balken.
- Entfernt: In der Staatslotterie im Handy die Zeilen „Deine Lose“ und „Gewinnchance je Ziehung“ (Betreiberwunsch).
- Behoben: In der Streifen-App lag „Aktualisieren“ fast hinter der Datumsleiste des Tablets; die Leiste steht jetzt oben über den Karten.
- Neu: Website – wer angemeldet ist, sieht oben rechts statt „Login“ ein Profilbild mit den Anfangsbuchstaben von Vor- und Nachname. Ein Klick öffnet ein Menü mit UCP, ACP (nur mit Adminrang oder Zusatzrolle) und Abmelden; auf dem Handy stehen die Punkte im Menü.
- Geändert: Das UCP ist moderner – Profilkopf mit großem Profilbild, Charakter mit Anfangsbuchstaben, Kacheln mit Symbolen für Payday, Visum, Bargeld und Bank, Symbole bei Standort, Fahrzeugen und Häusern. Die Standortkarte zeigt die GTA-V-Karte (Datei web/public/map/gta5.webp); fehlt sie, bleibt die schematische Karte.
- Geändert: Regelwerk auf der Website mit § statt Kategoriebuchstaben (z. B. „§ 1.2“ statt „A-1.2“). Links auf einzelne Regeln (#A-1.2) funktionieren weiter.
- Geändert: Die betroffenen Sneak-Peek-Bilder sind neu aufgenommen.

## 18.12.2026 – IslaPic im IslandV-Design, Kampagne mit 3 Sneak Peeks pro Woche

- Geändert: IslaPic (Tablet) sieht im alten Design jetzt aus wie die übrigen IslandV-Apps: blaugraue Kopfleiste, Flächen in den Forum-Tönen und IslandV-Blau statt Rosa. Im neuen Design folgt IslaPic der Akzentfarbe des Designs. Aufbau und Bedienung bleiben gleich.
- Geändert: Die Release-Kampagne hat jetzt drei Sneak-Peek-Bilder pro Woche, jeweils passend zum Changelog der Woche (24 Bilder aus der echten Spiel-UI und der Website). Die Changelogs zu Inventar, Handy & Tablet und Website/Discord sind ergänzt, unter anderem um einen Abschnitt „Deine Daten“.

## 18.12.2026 – Datenschutz: Aufbewahrungsfristen, Datenauskunft und Löschung

- Neu: Aufbewahrungsfristen für Inhalte. Handy-Nachrichten werden nach 180 Tagen gelöscht. Gelöschte IslaPic-Beiträge und -Kommentare werden nach 30 Tagen endgültig entfernt, abgelaufene oder gelöschte Kleinanzeigen nach 30 Tagen, erledigte Support-Tickets nach einem Jahr. Die Fristen stehen in /settings → Datenschutz (0 = nie löschen). Das Aufräumen läuft täglich um 05:00 zusammen mit den Logs und nur, wenn eine Sicherung jünger als 24 Stunden vorhanden ist.
- Neu: Web-ACP → Spieler → „Datenschutz (DSGVO)“.
  - „Datenauskunft herunterladen“ erzeugt eine JSON-Datei mit allen gespeicherten Daten eines Accounts und seiner Charaktere. Passwörter und Codes sind darin geschwärzt.
  - „Löschauftrag anlegen“ zeigt vorher, was gelöscht und was freigegeben wird. Zur Bestätigung müssen ein Grund und der Accountname eingegeben werden.
  - Rechte: acp.privacyExport und acp.privacyErase, Standard ist Stufe 8. Jeder Schritt steht im Admin-Log.
- Neu: Ein Löschauftrag trennt den Spieler sofort und sperrt das Verbinden. Ausgeführt wird er beim nächsten Serverneustart, vor dem Laden der Spielwelt und nach einer Sicherung.
  - Häuser und Lagerhallen werden dabei freigegeben, eigene Fahrzeuge, Chats, Beiträge, Tickets und Charaktere werden gelöscht.
  - Protokolle bleiben bis zu ihrer normalen Frist.
  - Bei gebannten Accounts bleiben der Account und die Verwarnungen bestehen, damit der Bann weiter greift.
  - Teammitglieder und Business-Inhaber können erst nach Übertragung gelöscht werden.
  - Migration V125 legt die Tabelle für die Löschaufträge an.
- Geändert: Die Datenschutzerklärung (Nachricht 4) nennt jetzt auch die Fristen für Inhalte.

## 18.12.2026 – Alpha-Belohnung

- Neu: Alpha-Belohnung nach Spieltagen. Wer in der Closed Alpha gespielt hat, bekommt nach dem Release-Wipe beim ersten Spawn einmal 10.000 $ + 1.000 $ je Spieltag (höchstens 14 Tage, also bis zu 24.000 $) aufs Konto, mit Hinweis „Danke fürs Testen!“.
  - Ausgezahlt wird erst, wenn in /settings → Einsteiger „Closed Alpha: Teilnahme vermerken“ aus ist.
  - Grundbetrag, Betrag je Tag, Höchstzahl der Tage und An/Aus stehen in /settings.
  - Doppelte Auszahlung ist ausgeschlossen (Sperre in der Datenbank, Migration V124).
- Neu: Discord-Rolle „Alpha-Tester“ im Haupt-Discord für alle, die in der Alpha gespielt haben. Sie wird über den Rollen-Abgleich vergeben, sobald dieser scharf geschaltet ist. Die Rolle muss im Discord angelegt sein.
- Geändert: Woche 7 der Release-Kampagne nennt jetzt die Alpha-Belohnung statt eines Platzhalters.

## 18.12.2026 – Testserver, offizieller Server, Wipe, Backups außer Haus, Sneak-Peek-Bilder, Impressum/Datenschutz

- Neu: Dauerhafter Testserver auf demselben VPS (Port 30130, nicht in der Serverliste, eigene Datenbank `islandv_test`).
  - Läuft ohne txAdmin als systemd-Dienst `fivem-test` mit CPU- und Speichergrenze, damit er den offiziellen Server nicht ausbremst.
  - Lädt jeden Morgen um 06:30 die neueste Sicherung des offiziellen Servers in seine Datenbank (`islandv-test-restore.timer`).
  - Bekommt jedes Update sofort (Auto-Update), Testmodus und Schnellmodus sind an.
  - Einrichtung: `deploy/server/test/setup.sh`
- Neu: Offizieller Server mit Freigabe (`deploy/server/promote.sh`). Der offizielle Server, der Discord-Bot und die Website laufen vom freigegebenen Stand `~/fivem/stable`. Ein Update landet zuerst nur auf dem Testserver; `promote.sh` gibt es frei, `promote.sh --rollback` springt auf den vorigen Stand zurück.
- Neu: Wipe-Skript für den Release (`deploy/server/wipe/wipe.sh`).
  - Entfernt Charaktere und alles, was ihnen gehört: Geld, Inventare, Fahrzeuge, Häuser, Lager, Businesses, Fraktionsmitgliedschaften und -kassen, Handy-Daten, Spieler-Logs.
  - Accounts, Fraktionen, Fraktionsfahrzeuge, Häuser selbst, Einstellungen und Team-Protokolle bleiben.
  - Vom Betreiber bestätigt: Fraktionsfahrzeuge bleiben, Fraktionskassen auf Standard, Werbe-Belohnungen zählen neu, eingelöste Geschenkcodes bleiben eingelöst, Hausausbauten bleiben.
  - Standard ist ein Probelauf. Ausführen nur mit `--execute`, frischer Sicherung (≤ 30 Min.) und Eintippen des Datenbanknamens, alles in einer Transaktion.
- Neu: Backups außer Haus (`deploy/server/offsite-backup.sh`). Nächtlich 04:30 verschlüsselt (rclone crypt) in einen OVH-Object-Storage in einer anderen Region:
  - Datenbank täglich (30 Tage) und monatlich (400 Tage)
  - Konfiguration (90 Tage)
  - sonntags die Assets
  - Einrichtung durch den Betreiber: `offsite-backup-setup.sh`
- Neu: Sneak-Peek-Bilder für die Release-Kampagne (`docs/marketing/kampagne/sneakpeeks/`, 8 PNGs in 1920×1080) aus den echten Spieloberflächen.
  - Im alten Design (Standard im Spiel); das neue Design gibt es mit `ISLANDV_PEEK_THEME=new`.
  - Neu erzeugen mit `scripts/marketing/shoot.mjs` (unsichtbarer Edge, keine neue Abhängigkeit).
  - In den Wochenplänen steht jetzt das Bild statt einer Aufnahme-Anleitung.
- Neu: Impressum und Datenschutzerklärung für den Discord-Channel #impressum-datenschutz (`docs/legal/impressum-datenschutz.md`). Sie beruhen auf einer Bestandsaufnahme dessen, was der Server tatsächlich speichert. Name und Anschrift trägt der Betreiber ein.
- Behoben: Die Angabe vom 13.12.2026, Fehler würden „anonymisiert“ gemeldet, stimmte nicht. Fehlerberichte enthalten Charakter- und Accountnamen, damit das Team den Fall nachvollziehen kann. Datenschutztext und Kampagne beschreiben das jetzt richtig.

## 18.12.2026 – Release-Kampagne

- Neu: docs/marketing/kampagne/ mit Posts für 8 Wochen bis zum Release:
  - je Woche ein Changelog zu einem Themenbereich (Fundament, Inventar, Handy/Tablet, Staat, Untergrund, Wirtschaft, Website/Discord, Feinschliff)
  - ein passender Sneak Peek mit Aufnahme-Anleitung
  - eine Ankündigung (Release, Teamsuche, Fraktionssuche, Freunde werben, Belohnungen)
  - dazu der Release-Tag-Post
  Alle Nachrichten liegen unter dem Discord-Limit von 2.000 Zeichen, die Belohnungswerte entsprechen den Standard-Einstellungen.

## 18.12.2026 – Release-Plan

- Neu: docs/RELEASE_PLAN.md: Vorschlag für den Weg zum Release mit Phase 0 (Alpha vorbereiten), Closed Alpha, Release-Vorbereitung, Release-Tag und erste zwei Wochen.

## 18.12.2026 – Website auf dem VPS (Webhost vorbereitet)

- Neu: Die Website läuft als eigener Dienst `islandv-web` auf dem VPS. Nach außen geht nur Caddy (HTTPS mit automatischem Let's-Encrypt-Zertifikat).
  - Vorlagen: `deploy/server/islandv-web.service`, `islandv-web-reload.path/.service` (Neustart nach jedem Update), `Caddyfile`
  - Einrichtung in `deploy/server/README.md` → „Website (Webhost)“
- Geändert: Das Auto-Update baut die Website mit. Das Frontend liegt jetzt in `resources/[islandv]/islandv/web` neben `dist/web.js` und geht mit dem atomaren Live-Stand live.
- Geändert: Das Ratenlimit der Website erkennt hinter dem Proxy die echte Besucher-IP. X-Forwarded-For wird nur von 127.0.0.1 angenommen, gezählt wird nur der letzte Eintrag.

## 18.12.2026 – Regelwerk in Kategorien

- Neu: Die Regelwerk-Seite hat vier Kategorien: Allgemeines Regelwerk, Discord-Regelwerk, Ingame-Regelwerk und Fraktions-Regelwerk.
  - Gängige Regeln aus dem bisherigen Regelwerk, ergänzt um weitere übliche RP-Regeln (Safezones, Charaktertod, Staatsfraktionen, Gangs). Feinschliff folgt.
  - Jede Regel hat eine Nummer zum Zitieren (z. B. I-3.2) und lässt sich direkt verlinken.
  - Suche über alle Kategorien.
- Offen: Die Discord-Regelwerk-Nachricht zeigt künftig nur noch einen Link zur Regelwerk-Seite mit kurzem Text, darunter weiterhin „Akzeptieren“. Umgestellt wird erst, wenn die Website über den Webhost öffentlich erreichbar ist.

## 18.12.2026 – Website-Design nach Forum und Spiel-UI

- Geändert: Die Website übernimmt Bausteine aus dem alten Forum und der Spieloberfläche, der Aufbau bleibt gleich:
  - bläuliche Dunkeltöne des Forums
  - blaue Kopfleisten mit hellblauer Großschrift wie die Spielfenster (ACP-Kästen, UCP-Reiter, Hauptknöpfe)
  - Pfeil-Tags und Karten mit Lichtkante beim Überfahren wie im Forum
  - Kopfmenü und Fußbereich in Forumfarben
  Vom Betreiber abgenommen und übernommen.

## 18.12.2026 – UCP-Ausbau, Spieler werben Spieler, ACP-Verwaltung, Teamfarben

- Neu: UCP mit Reitern Charaktere, Freunde werben und Verwarnungen. Je Charakter:
  - Visum mit Fortschrittsbalken und „noch X Paydays bis Visum Y“
  - Countdown bis zum nächsten Payday (läuft online live mit) und geschätzte Spielzeit bis zum nächsten Visum
  - letzter Standort auf einer eigenen Übersichtskarte von San Andreas mit dem nächstgelegenen Ort (online: aktueller Standort)
  - Telefon, Job, Business, Ehepartner, Gesundheit/Essen/Trinken, Gefängnis, Lizenzen, Fahrzeuge, Häuser
- Neu: Spieler werben Spieler. Jeder Account hat einen festen Werbe-Code (im UCP mit Kopieren-Knopf).
  - Eingabe beim Anlegen des ersten Charakters (neues Feld „Werbe-Code“) oder nachträglich im UCP (Standard: 7 Tage, vor der ersten Visumstufe).
  - Beide werden belohnt: Charakter erstellt (2.500 $ / 2.500 $), Visum 3 (5.000 $ / 2.500 $), Visum 5 (7.500 $ / 5.000 $), Visum 8 (15.000 $ / 7.500 $) – Werber / Geworbener.
  - Alle Beträge und Visumstufen unter /settings → „Spieler werben Spieler“; dort auch ein/aus.
  - Schutz: nicht der eigene Code, kein Code von einem Account mit derselben Geräte-Kennung, jede Stufe nur einmal.
  - Hat der Werber noch keinen Charakter, wird sein Anteil beim nächsten Spawn nachgezahlt.
- Neu: ACP-Verwaltung mit vier Bereichen:
  - Spieler: suchen; Geld buchen, Visum/Erfahrung setzen, Lizenzen an/aus, Fraktion/Rang, Verwarnen, Zeitbann, Bann, Entbannen, Kick
  - Businesses: umbenennen, Konto buchen, Mitglieder und letzte Buchungen
  - Fahrzeuge: suchen nach Kennzeichen/Besitzer, einparken, Besitzer übertragen, löschen
  - Fraktionen: Mitglieder, Rang setzen/entfernen, Fraktionskasse buchen
  Jede Aktion hat ein eigenes Recht unter /rechte (Kategorie „Web-ACP Verwaltung“). Wo es ingame schon ein Recht gibt (Verwarnen, Zeitbann, Kick, Bann, Entbannen, /sf), gilt dasselbe.
- Neu: Team-Seite zeigt jede Teamkategorie in ihrer Teamfarbe (Überschrift, Balken, Karten). Grundränge haben Standardfarben, /adminrang farbe überschreibt sie.
- Geändert: Verwarnen, Zeitbann und /sf nutzen ingame und im ACP denselben Ablauf (gleiche Prüfungen, gleiches Admin-Log).

## 18.12.2026 – ACP komplett

- Neu: Das Web-ACP hat jetzt alle Verwaltungsbereiche von ingame:
  - Einstellungen
  - Team (Ränge wie /sa, Team- und Fraktionsverwaltung)
  - Rechte (wie /rechte, nur Projektleiter)
  - Balancing (wie /balance)
  - Anti-Cheat (Akte, Strafe aufheben, Vermerk, Schwellen, Auswertung)
  - Admin-Log zum Durchsuchen
  Jeder Bereich erscheint nur mit dem passenden Recht.
- Neu: Recht „Web-ACP: Admin-Log ansehen“ (acp.adminlog), Standard ab Manager; einstellbar in /rechte.
- Geändert: Das ACP hat ein neues, ruhigeres Design: Seitenleiste mit Bereichen, Tabellen und klare Zustände statt Karten mit Effekten.
- Geändert: /sa, /settv, /setfv, /rechte, /balance und die Anti-Cheat-Befehle nutzen jetzt intern dieselben Funktionen wie das ACP. Verhalten und Texte ingame bleiben gleich.

Für die Community: was neu ist, was angepasst, behoben oder entfernt wurde. Neueste Einträge oben.
Jeder Eintrag beginnt mit **Neu**, **Geändert**, **Behoben** oder **Entfernt** – jede Änderung am Server bekommt hier einen Eintrag.
Was ingame noch geprüft werden muss, steht in `docs/TESTCHECKLISTE.md`.








## 17.12.2026 – Discord folgt dem Spiel

- Neu: Im Web-ACP lassen sich jetzt Adminränge und Fraktionen verwalten (einfügen, umbenennen, Farbe, archivieren, wiederherstellen) und Rangbezeichnungen bearbeiten. Es gelten dieselben Rechte, Prüfungen und Admin-Log-Einträge wie bei /settings ingame; im Log steht der Zusatz „(ACP)“.
- Neu: Werkzeuge, die eine Spielerposition brauchen (z. B. Absturz-, Asservaten-, Hehler- und Schmuggelorte), zeigt das ACP an, aber mit dem Hinweis „nur ingame (/settings)“.
- Geändert: Wer sich auf der Website mit Discord anmeldet, bleibt angemeldet, bis er sich abmeldet, auch über Neustarts hinweg. Nur wer die Seite über 400 Tage nicht öffnet, muss sich neu anmelden.
- Neu: Admin Control Panel auf der Website (erster Teil): Alle Einstellungen aus /settings lassen sich im Browser suchen, ändern und auf Standard zurücksetzen. Es gelten dieselben Rechte wie ingame, jede Änderung wirkt sofort und steht im Admin-Log mit dem Vermerk „(ACP)“. Das ACP läuft über den Spielserver und funktioniert nur, wenn er läuft.
- Neu: Das UCP zeigt jetzt je Charakter die eigenen Fahrzeuge (Kennzeichen, Garage, Kilometer) und Häuser (Eigentum, Schlüssel, Miete), dazu deine Verwarnungen mit Datum und eine aktive Sperre.
- Behoben: Das UCP zeigte die Zusatzrollen Teamverwaltung und Fraktionsverwaltung nie an.
- Geändert: Die Website nutzt überall das Original-IslandV-Blau aus Spieloberfläche und Forum (#4f6c82, hell #afc2d0, Akzent #4f99c3), auch für Login- und Discord-Knopf.
- Neu: Website-Animationen: Abschnitte blenden beim Scrollen ein, Zahlen zählen hoch, der Hintergrund zoomt langsam, Karten heben sich leicht, eine Fortschrittsleiste läuft in der Kopfzeile und Seiten wechseln weich. Bei „Bewegung reduzieren“ im System bleibt alles ruhig.
- Neu: Feiertags-Designs auf der Website schalten sich automatisch ein: Halloween (20.10.–01.11.) mit Fledermäusen und Orange, Weihnachten (01.12.–26.12.) mit Schnee und Rot, Ostern (Palmsonntag bis Ostermontag) mit Blüten, Eiern und Grün, jeweils mit Gruß im Einstieg. Mit `islandv_web_season` lässt sich das abschalten (aus) oder ein Design erzwingen; `?saison=halloween` zeigt eine Vorschau.
- Geändert: Das Website-Logo ist jetzt das Original mit der Skyline im V (ohne den alten „Open Beta“-Schriftzug), und das Design ist schlichter: keine Verläufe in Überschriften, kein Leuchten und keine Lichteffekte mehr, Features als Liste statt Kachelraster, eigene Überschriften.
- Geändert: Die Website ist jetzt ein Onepager im IslandV-Design mit dem Original-Logo „ISLAND V“ und den Farben aus dem alten Forum. Er hat einen großen Einstieg mit „Jetzt spielen“ und Serverstatus, dazu „Über uns“ mit echten Zahlen (Accounts, Charaktere, Fraktionen, gerade online), Features, Rollen zum Durchklicken, FAQ, „In vier Schritten auf die Insel“ und Zugänge zu UCP, ACP, Regelwerk und Team. Regelwerk und Team sind eigene Seiten.
- Neu: Website (erste Fassung, läuft lokal): Startseite mit Über uns, Regelwerk, Unser Team und Guide; Serverstatus mit Spielerzahl. Im UCP meldest du dich mit Discord an und siehst deinen Account, Rang, Verwarnungen und deine Charaktere. Das ACP folgt, das endgültige IslandV-Design ebenfalls.
- Neu: Der Discord-Bot gibt im Discord dieselben Ränge wie ingame (Supporter bis Projektleiter, Team, Teamverwaltung, Fraktionsverwaltung, Eventverwaltung, Gamedesigner). Fraktionsleitung ab Rang 10 bekommt „Leader“, ehemalige Teammitglieder „Ehrenmitglied“.
- Neu: Team-Discord und Fraktions-Discord: Wer ins Team bzw. in eine Fraktion kommt, bekommt eine Einladung per Privatnachricht und nach dem Beitritt automatisch seine Rollen. Jede Fraktion hat einen eigenen Bereich mit Fraktions- und Leader-Rolle. Wer nicht mehr dazugehört, wird entfernt (Fraktionsverwaltung und ab Superadministrator bleiben auf dem Fraktions-Discord).
- Neu: /settings → Discord: Abgleich scharf schalten (zuerst läuft er als Probelauf und ändert nichts), Abstand, Ausnahme-Rang, Einladungs-Abstand.
- Geändert: /sf speichert Fraktion und Rang sofort und nimmt nur noch Fraktionen an, die es gibt.
- Neu: Team- und Fraktions-Discord sind angebunden. Im Fraktions-Discord gibt es zusätzlich „Staatsfraktion“ bzw. „Badfraktion“ und die allgemeine Rolle „Leader“.
- Neu: /settings → Fraktionen → „Fraktionen verwalten“ (auch /fraktionadmin): Fraktion anlegen (Typ, Farbe, Name), umbenennen, Farbe ändern, archivieren und wiederherstellen. Der Fraktions-Discord folgt automatisch, neue Rollen bekommen die Fraktionsfarbe.
- Neu: Archivieren statt Löschen. Alle Mitglieder verlassen die Fraktion (ingame und auf Discord), Gebiete, Läden und Händler werden neutral. Geld, Lager und Fahrzeuge bleiben, und die Fraktion lässt sich wiederherstellen. Die Grundfraktionen 1–7 sind geschützt.
- Neu: /settings → Adminränge (auch /adminrang, nur Projektleiter): Ein neuer Rang wird mit Name und Farbe „über“ einem bestehenden eingefügt. Alle Ränge darüber rücken eine Stufe hoch, und die Rechte im Rechte-Panel wandern mit. Ränge lassen sich umbenennen, umfärben, archivieren und wiederherstellen, aber nie löschen. Im Haupt- und Team-Discord entsteht automatisch eine Rolle in der Rangfarbe.
- Geändert: Gamedesigner ist kein Adminrang mehr, sondern ein Zusatzrang wie Team- und Fraktionsverwaltung (/rechte). Er behält alle Rechte, die für das ganze Team gelten. Bisherige Gamedesign-Accounts werden automatisch umgestellt.
- Geändert: /sa nimmt die Stufe in der Rangleiter (Einreisebeamter 1, Supporter 2 … Projektleiter 7; aktuell mit /adminrang liste). Die Befehlsübersicht gruppiert nach „alle Teamränge“ und „ab Stufe …“.
- Geändert: Der Bot löscht nie Rollen oder Kanäle. Verlieren auf einmal ungewöhnlich viele Mitglieder Rollen, entzieht er zur Sicherheit nichts und meldet es.

## 17.12.2026 – Closed Alpha, Regelwerk und Startpaket

- Neu: Wer im Discord unter dem Regelwerk auf „Akzeptieren“ klickt, bekommt sofort die Regelwerk-Rolle und eine kurze Bestätigung.
- Neu: Unser Bot postet die Nachricht mit dem Button „Akzeptieren“ selbst unter das Regelwerk (Server-Konsole: `islandv_regelwerk_button`).
- Neu: Vollständiges Regelwerk für Discord und Gameserver (§1 Allgemeines bis §8 Accounts & Sanktionen, mit den gängigen Discord- und RP-Regeln wie RDM, VDM, Metagaming, Powergaming, New-Life-Rule). Der Bot postet es als übersichtliche Kästen im IslandV-Blau, der Button „Akzeptieren“ steht ganz unten.
- Geändert: Der Link in der Meldung „Regelwerk nicht angenommen“ führt jetzt zum Anfang des neuen Regelwerks.
- Geändert: Der Discord-Bot läuft als eigener Dienst dauerhaft auf dem VPS – der Button funktioniert auch während Server-Neustarts.
- Geändert: Zeigt Discord beim Klick „Interaktion fehlgeschlagen“, gilt das Regelwerk nicht als angenommen und es gibt keine Rolle; einfach erneut klicken. Kurze Störungen bei Discord versucht der Bot vorher selbst noch einmal.
- Behoben: Wer gerade auf „Akzeptieren“ geklickt hat, kann sich sofort einen Account erstellen (vorher bis zu 1 Minute Verzögerung möglich).
- Geändert: Einen IslandV-Account kann man nur noch mit der Regelwerk-Rolle erstellen. Bestehende Accounts sind nicht betroffen.
- Neu: Startpaket für jeden Account (einmalig): 10.000 $ aufs Konto, ein Starterfahrzeug in der nächsten Garage am Flughafen, Verbandskasten, Wasser und Burger. Auch bestehende Accounts bekommen es einmal beim nächsten Login.
- Neu: Login-Bonus an den ersten 7 Spieltagen: je 1.500 $ aufs Konto.
- Neu: Die Teilnahme an der Closed Alpha wird je Account gespeichert – Grundlage für die Alpha-Belohnung zum Release.
- Neu: Alle Werte (Startpaket, Login-Bonus, Alpha-Erfassung, Regelwerk-Pflicht) lassen sich in /settings ändern.

## 17.12.2026 – Inventar und Shop

- Geändert: Im Inventar sind es jetzt 4 Plätze pro Reihe (vorher 5).
- Geändert: Die Schnelltasten „.“, „,“ und „-“ liegen jetzt in der zweiten Reihe (Plätze 5–7) statt in der ersten. Was bisher auf einer Schnelltaste lag, bleibt auf derselben Taste.
- Behoben: Im Shop (und in der Warenübersicht) fehlten die Item-Bilder.

## 17.12.2026 – Serverzeit

- Behoben: Der Server rechnete in UTC, eine Stunde hinter der deutschen Zeit. Primetime (Abstürze), Neustarts, Ladenöffnungszeiten, Payday, Lotto und Wettbewerbe laufen jetzt nach deutscher Zeit (Sommer-/Winterzeit automatisch).
- Geändert: Bereits gespeicherte Zeitpunkte (z. B. Ende eines Zeitbanns) verschieben sich dadurch einmalig um eine Stunde nach vorne.

## 17.12.2026 – Tauchen

- Behoben: Wer den Motor mit O an- oder ausgemacht hatte, hatte danach unter Wasser nur noch etwa 2 Sekunden Luft und ertrank sofort. Jetzt gilt immer die Einstellung „Luft unter Wasser“ (/settings → Welt, Standard 50 Sekunden).

## 16.12.2026 – Absturz kurz vor Primetime-Ende

- Behoben: Nach einem Neustart in den letzten 15 Minuten der Primetime wurde trotzdem noch ein Absturz kurz vor Ende geplant. Jetzt ist für diesen Abend dann nichts mehr geplant.

## 16.12.2026 – Design je Bereich

- Neu: /settings → Oberfläche: Smartphone, Tablet, Funkgerät und HUD lassen sich einzeln auf das alte oder neue Design stellen („Wie Gesamtdesign“, „Alt“, „Neu“). Standard bleibt „Wie Gesamtdesign“, es ändert sich also nichts, bis du umstellst. Die Umstellung gilt sofort für alle Spieler.
- Neu: Benachrichtigungen und Ankündigungen (Announce) lassen sich ebenso einzeln auf Alt oder Neu stellen.

## 16.12.2026 – Handy: „Wo ist?“, Nummern blockieren, Klingeltöne

- Neu: Handy-App „Wo ist?“ – Karte mit den Personen, die ihren Standort mit dir teilen (Umschalter Spiel/Sat/Print, Zoomen und Verschieben, Personenleiste unten), Reiter „Personen“ (Anfragen annehmen/ablehnen, Personen entfernen) und „Teilen“ (wem du deinen Standort freigibst, Freigabe entziehen, neue Freigabe per Nummer oder aus den Kontakten).
- Neu: Standort teilen geht nur, wenn beide es wollen: Die andere Person sieht dich erst, nachdem sie angenommen hat. Ohne Handy, im Flugmodus oder in Gebäuden erscheint „Kein Signal“.
- Neu: Nummern blockieren – Anrufe und SMS einer blockierten Nummer werden abgelehnt (der Anrufer hört „nicht erreichbar“, eine SMS gilt als nicht zugestellt). Entblocken unter Handy → Einstellungen → Blockierte Nummern.
- Neu: Klingelton und SMS-Ton in den Handy-Einstellungen wählbar, mit Vorhören; gilt je Charakter für eingehende Anrufe, Konferenz- und Gruppenanrufe sowie SMS.
- Neu: /settings → Handy: Aktualisierung der „Wo ist?“-Standorte (Standard alle 5 s), höchstens Freigaben je Charakter (20) und höchstens blockierte Nummern (50).
- Geändert: Neues Design nutzt das IslandV-Blau #4f6c82 des alten Designs statt #4f8cff (Akzent, Ladebildschirm, Wegpunkt, HUD, Laptop, Handy).
- Geändert: Kontakt-Detailansicht neu aufgebaut – großer Avatar mit Initiale, Kacheln Anrufen/Nachricht/Favorit (der Favoriten-Stern funktioniert jetzt), Karten für Standort teilen, Standort per SMS, Bearbeiten, Nummer blockieren und Löschen (Löschen mit Rückfrage). Beide Designs.

## 16.12.2026 – Leere Asset-Vorlagen entfernt

- Entfernt: Leer-Vorlagen `islandv_cars` und `islandv_maps` unter `deploy/assets-template/[assets]` (Betreiber: absichtlich; Fahrzeuge und Maps kommen als fertige Packs). Die Kleidungs-Vorlage bleibt.

## 16.12.2026 – Abstürze gleichmäßiger über den Abend verteilt
- Geändert: Je Primetime gibt es standardmäßig nur noch einen MAZ- und einen Heli-Absturz (vorher 1–2 bzw. 2–3; in /settings → Absturz änderbar).
- Geändert: Der Heli-Absturz zeigt standardmäßig ein großes Militärflugzeug-Wrack statt des kleinen Heli-Teils; Schweißen und Plündern rund um den Rumpf (12 m). Neue Auswahl „Heli-Absturz: Wrack-Modell“ (großes Wrack, Buzzard-Wrack, kleines Wrack).

- Geändert: Heli- und MAZ-Abstürze wechseln sich jetzt ab und bekommen je einen eigenen Zeitabschnitt der Primetime – zwei Abstürze gleicher Art liegen dadurch weit auseinander (bisher z. B. MAZ 21:59 und 22:36).
- Neu: Einstellung „Mindestabstand zwischen zwei Abstürzen (Minuten)“ in /settings → Absturz (Standard 25).
- Neu: Mindestabstand je Art – MAZ mindestens 2 Stunden, Heli mindestens 1,5 Stunden auseinander (/settings → Absturz). Passt ein Absturz nicht mehr in die restliche Primetime (z. B. Serverstart um 21 Uhr), entfällt er statt zu nah zu liegen.

## 16.12.2026 – Fraktionsrechte: Einzelrechte für alles und Reiter „Rangrechte“

- Neu: Die Leitung (ab Rang 10) kann im „Verwalten“-Fenster eines Mitglieds jetzt fast alles einzeln freigeben, was Fraktionsmitglieder können – rund 50 Rechte in Gruppen (Verwaltung, Lager & Kasse, Fahrzeuge, Laptop & Akten, Einsatz & Leitstelle, Special Units, Justiz, Kriminalität …), z. B. Einladen, Entlassen, Ränge ändern, Kasse, Lager, Garagen, Rundmeldungen, Akten-Sperren, Razzien, Labor, Werkbank.
- Neu: Reiter „Rangrechte“ in allen Fraktions-Apps (SAPD, FIB, SAMD, DMV, GOV, Army, Darknet): je Recht „ab Rang X“ für die eigene Fraktion einstellen oder auf die Vorgabe zurücksetzen. Ohne Änderung gilt alles wie bisher.
- Geändert: Rechte über dem eigenen Rang kann die Leitung weder vergeben noch ändern; Rangschwellen gehen höchstens bis zum eigenen Rang. Die Rechtevergabe selbst bleibt immer ab Rang 10. Entlassen und Befördern geht weiterhin nur bei niedrigerem Rang.
- Geändert: Auch die Leitung braucht jetzt die Rangschwelle eines Rechts (vorher hatte sie pauschal alle Einzelrechte) – bei den Vorgaben ändert sich dadurch nichts.
- Neu: Werkbank der Waffen-Gangs – je Waffe ein eigenes Recht (gilt für Waffe und Magazin, Vorgabe = bisheriger Rang des Rezepts), z. B. „Werkbank: Revolver“ einzeln an Rang 5 vergeben.
- Geändert: Special-Units-App ohne Special Duty bleibt bewusst kein Einzelrecht – fest für SAPD, FIB, GOV und Army ab Rang 10 (sonst Special Duty, Chief oder Commander).
- Geändert: Lager-Entnahme ist jetzt für alle Fraktionen ein Recht (vorher nur Gangs), Vorgabe weiterhin Rang 10. Der Menüpunkt „Abschleppen“ erscheint allen DMV-Mitgliedern, der Server prüft das Recht.

## 16.12.2026 – Neustart-Schleife behoben

- Behoben: Konnte sich der Server beim Neustart nicht beenden („Access denied for command quit“), startete der Update-Hinweis alle 2 Minuten einen neuen Countdown mit Kick, und Verbindungen blieben gesperrt. Jetzt: nach 15 s Fehlermeldung im Log, Verbindungen wieder offen, kein neuer Countdown für denselben Stand; das HUD sagt „in txAdmin neu starten“. Gilt auch für /restart und den täglichen Neustart.
- Geändert: Für Neustarts aus dem Spiel braucht die server.cfg einmalig `add_ace resource.islandv command.quit allow` (deploy/server/README.md).

## 16.12.2026 – Juwelier ohne Bauzaun, Fahrzeuge gehen unter Wasser aus

- Behoben: Juwelier Vangelico zeigte „Closed for Refurbishment“ und war nicht begehbar – die Bauzaun-Fassade `bh1_16_refurb` wurde fälschlich geladen und wird jetzt entfernt.
- Behoben: Fahrzeuge gingen unter Wasser nicht kaputt (auch normale, nicht nur /veh). Der Motor wurde jede Frame wieder eingeschaltet; jetzt geht ein Landfahrzeug mit Wasser über dem Motor aus und braucht eine Reparatur. Boote, U-Boote und Amphibienfahrzeuge sind ausgenommen.

## 16.12.2026 – Asset-Packs abgleichen, Legion-Map entfernt

- Neu: `deploy/assets-upload.ps1` gleicht den VPS an den lokalen Ordner an – fehlende Packs hoch, lokal entfernte Packs werden auf dem VPS gelöscht (Betreiberentscheidung; Liste und Nachfrage j/n vorher, `-Yes` ohne). Kleidungs-Packs werden nie gelöscht (nur mit `-AllowClothes`), `-Pack` löscht nichts. Das Skript nutzt ausdrücklich das Windows-`tar`.
- Entfernt: Map-Pack `cfx-nteam-legion2` (mit `cfx-nteam-mapdata`) auf Wunsch des Betreibers – Clients blieben damit bei „Preloading collisions“ hängen (per `stop` in der txAdmin-Konsole eingegrenzt). Gesichert lokal unter `deploy/assets-template/_backup_2026-12-16/legion2-entfernt` und auf dem VPS unter `~/fivem/resources-backup/2026-12-16_16-59-26`.

## 16.12.2026 – Update-Hinweis liest im eigenen Ressourcenordner

- Behoben: Der Update-Hinweis konnte seine Dateien nicht lesen („laufender Stand unbekannt“) und erzeugte alle 15 s eine Logzeile „Filesystem permission check … no device found“ – die FiveM-Sandbox blockiert Node-Lesezugriffe außerhalb der Ressourcen-Ordner. `update.sh` schreibt den Zustand jetzt als `update-status.txt` in den Ressourcenordner `islandv` des aktiven Release und legt in jedes Release `release-commit.txt`; der Server liest beides mit `LoadResourceFile`.
- Geändert: Ohne bekannten eigenen Stand startet der Server nie automatisch neu (Schutz vor einer Neustart-Schleife).

## 16.12.2026 – Kein Kick mehr während des Ladebildschirms

- Behoben: Spieler wurden beim langen ersten Laden (neue Asset-Packs, ~1,4 GB) mit „Du hast dich nicht in der vorgegebenen Zeit eingeloggt“ getrennt – die 5-Minuten-Login-Frist lief schon während des Ladebildschirms. Jetzt gilt bis zum fertigen Laden eine eigene Frist (Standard 30 Minuten, /settings → Server „Anmeldung: Kick, wenn das Laden länger dauert als“), die Login-Frist beginnt erst mit dem Login-Fenster.

## 16.12.2026 – Startlog-Fehler vom VPS behoben

- Behoben: Kleidungs-Packs starteten nicht („Access denied for command start“) – `ensure` ruft intern `start` auf, das Recht fehlte. IslandV startet die Packs jetzt mit `StartResource`, die `add_ace`-Zeile in der server.cfg wird nicht mehr gebraucht.
- Behoben: Der HUD-Update-Hinweis meldete „Kein Deploy-Ordner gefunden“, weil der Ressourcenpfad auf dem VPS nicht aufgelöst wurde. Der Basisordner kommt jetzt auch aus `…/fivem/data/resources/…`, der laufende Stand aus dem Symlink `live/[islandv]`.
- Geändert: ASSETS.md weist darauf hin, dass `ensure [maps]` auch die FiveM-Beispielmaps aus `[gamemodes]/[maps]` mitstartet (samt basic-gamemode).

## 16.12.2026 – Update-Hinweis im HUD (Testserver)

- Neu: Auf dem Testserver zeigt das HUD oben in der Mitte den Stand des automatischen Updates: „Update verfügbar“, „Update wird installiert“ (mit aktuellem Schritt und Laufzeit), „Update installiert, bitte neustarten“ und bei roten Tests „Update fehlgeschlagen – nicht neustarten“. Nach dem Neustart mit dem neuen Stand verschwindet der Hinweis. Auf dem Live-Server erscheint nie etwas.
- Neu: Automatischer Neustart nach fertigem Update (nur Testserver): Countdown im HUD („Neustart in m:ss“), danach läuft der normale Neustart-Ablauf wie bei /restart (speichern, kicken, beenden – txAdmin startet neu). Abbrechen mit `/neustartstopp` (Recht welt.neustartstopp, ab Rang 1). Ein neuerer Push während des Countdowns schiebt den Neustart bis zu dessen Fertigstellung. Einstellungen in /settings → Testserver: an/aus (Standard an) und Vorwarnzeit (Standard 2 Minuten).
- Geändert: `deploy/server/update.sh` schreibt seinen Zustand nach `~/fivem/.update-status` (atomar; ein Abbruch mitten im Lauf wird als fehlgeschlagen gemeldet).

## 16.12.2026 – Special-Units-Mitgliederliste kompakter

- Neu: `deploy/wait-deploy.ps1` wartet nach einem Push, bis der Commit auf dem VPS gebaut, getestet und live ist (`~/fivem/live/.deployed-commit`), zeigt die verstrichene Zeit und meldet „jetzt in txAdmin neu starten“. Scheitern Build oder Tests auf dem VPS, meldet es „nicht neu starten“.
- Geändert: In der Mitgliederliste der Special-Units-App ist jede Spalte so breit wie ihr längster Eintrag. Namen und Rangbezeichnungen stehen jetzt vollständig da statt gekürzt („…“), es bleibt weniger Leerraum, und leere Spalten (z. B. ohne Codename) fallen weg.

## 16.12.2026 – Assets mit einem Befehl hochladen

- Neu: deploy/assets-upload.ps1 lädt neue Packs (Fahrzeuge, Maps, Kleidung) mit einem PowerShell-Befehl auf den VPS. Nur Packs, die dort noch fehlen, als ein einziges Archiv statt tausender Einzeldateien. Optionen: -List, -Pack, -All.

## 16.12.2026 – Juwelier-Interior, Kleidungs-Packs in fester Reihenfolge

- Behoben: Das Interior des Juweliers (Vangelico, Rockford Hills) wird geladen. Bisher stand dort nur die geschlossene Attrappe.
- Neu: Kleidungs-Packs legst du einfach als eigenen Ordner in [clothes]. IslandV startet sie selbst in fester, gespeicherter Reihenfolge, neue kommen ans Ende. So verschieben sich die Nummern bestehender Kleidung nie. Fehlt ein Pack, warnt der Server und sperrt /addcloth. /assetcheck zeigt die Reihenfolge. Einmalig nötig in der server.cfg: add_ace resource.islandv command.ensure allow (ensure [clothes] dafür entfernen).

## 16.12.2026 – Assets ohne Einzelzeilen in der server.cfg

- Geändert: Fahrzeuge, Maps und Kleidung laden über `ensure [cars]`, `ensure [maps]` und `ensure [clothes]`. Neue Packs musst du nur noch in den Ordner legen und den Server neu starten. Kleidung bleibt in einer einzigen Ressource, damit die Nummern stabil bleiben (docs/ASSETS.md).

## 16.12.2026 – Charakter-Editor, Kleidungsladen und Umkleide

- Behoben: Im Charakter-Editor bekamen Männer die Frauen-Frisurenliste und keinen Bart (Geschlecht vertauscht). Der Bart steht jetzt wieder unter Behaarung.
- Geändert: Neue Farbauswahl im Charakter-Editor für Haare, Augenbrauen, Bart, Makeup und Lippenstift, in beiden Designs: Umschalter Farbe/Zweitfarbe, große Vorschau mit Nummer und Pfeilen, „Wie Farbe“, größere Farbfelder. Im alten Design ersetzt sie die Schieberegler 0–63.
- Geändert: Ähnlichkeit und Hautton der Eltern stehen bei neuen Charakteren auf 50/50 statt 0/0 und werden sofort auf den Charakter angewendet.
- Geändert: Kleidungsladen und Umkleide zeigen jedes Kleidungsstück nur einmal. Ein Klick auf das Teil öffnet seine Farben (Texturen) mit Vorschau. Erst dort legst du es in den Warenkorb bzw. ziehst es an. Die Suche filtert sofort beim Tippen.
- Behoben: Im Kleidungsladen nahm „−“ im Warenkorb immer das letzte Teil heraus, und dasselbe Teil ließ sich mehrfach hineinlegen.
- Behoben: Die Umkleide konnte vor dem Laden der Outfits abstürzen (Standard kannte nur Outfit 1–4).
- Geändert: Asset-Vorlage – hineinkopierte Packs (Fahrzeuge, Maps) werden von git ausgeschlossen. Nur die Vorlagendateien sind versioniert.

## 16.12.2026 – Kleidung per Befehl eintragen

- Neu: Team-Befehl /addcloth trägt Kleidung (auch aus eigenen Packs) ein und ordnet sie einer Ladenkategorie, einem Laden oder einer Fraktion zu. Er prüft im Spiel, ob es das Kleidungsstück und die Texturen gibt, und legt je Textur ein Teil an. Läden zeigen es sofort. Höchstpreis in /settings (Läden).

## 16.12.2026 – Fahrzeuge per Befehl eintragen

- Neu: Team-Befehl /addvehicle <Spawnname> <Preis> [Anzeigename] trägt ein neues (auch eigenes) Fahrzeugmodell ein. Er prüft im Spiel, ob es das Modell gibt, und setzt Fahrzeugart, Kraftstoff, Tank, Verbrauch, Kofferraum und laufende Kosten automatisch passend zu vergleichbaren Fahrzeugen. Höchstpreis und Kostenteiler in /settings (Fahrzeuge).
- Neu: Team-Befehl /addvehicleshop <Spawnname|Fahrzeug-ID> <Autohaus-ID> [Bestand] nimmt ein Modell in ein Autohaus auf.
- Behoben: Eigene Motorräder und Fahrräder würden als Auto erzeugt (nicht fahrbar) – der Server merkt sich jetzt die Fahrzeugklasse (Migration V111, nur neue Spalte).

## 16.12.2026 – Eigene Fahrzeuge, Kleidung und Maps vorbereitet

- Neu: Vorlagen für eigene Inhalte (deploy/assets-template/[assets]: Fahrzeuge, Kleidung, Maps) und Anleitung docs/ASSETS.md. Die Inhalte selbst liegen auf dem VPS unter resources/[assets], nicht im Code-Repository.
- Neu: Team-Befehl /assetcheck prüft, ob alle Fahrzeugmodelle und Kleidungsstücke der Datenbank im Spiel vorhanden sind, und meldet fehlende (z. B. nach dem Einspielen oder Entfernen eines Packs).

## 16.12.2026 – DEFCON und Army-Streifendienst nur noch in der Streifen-App, Akten-App im IslandV-Blau

- Neu: Streifen-App, Übersicht: DEFCON-Stufe ausrufen (Knöpfe 1–5 mit Bestätigung) – SAPD, FIB, GOV und Army ab Rang 10 (Einstellung defcon.laptopMinRank), wie bisher.
- Neu: Streifen-App, Übersicht: Army-Streifendienst „Manuell erteilen“ / „Entziehen“ – SAPD und FIB ab Rang 8 im Dienst (Einstellung armyPatrol.manualMinRank), wie bisher. Hält DEFCON 1–3 die Freigabe, ist Entziehen gesperrt (Hinweis „Entzug erst ab DEFCON 4“).
- Geändert: Die Übersicht der Streifen-App aktualisiert sich bei jeder Änderung von DEFCON oder Freigabe sofort (auch durch /defcon und die Uhrzeit-Automatik).
- Geändert: Die Akten-App nutzt das IslandV-Blau wie Streifen-, Einsatz-, Support-App; die Kopfleiste bleibt in Fraktionsfarbe.
- Entfernt: DEFCON-Kachel in den Fraktions-Apps SAPD, FIB, GOV, Army, SAMD, DMV und Special Units (Anzeige und Auswahl) – DEFCON steht in der Streifen-App.
- Entfernt: Kachel „Army-Streifendienst“ in den Fraktions-Apps SAPD, FIB und Army (Anzeige und Erteilen/Entziehen) – steht in der Streifen-App.

## 16.12.2026 – Befehle: ohne Spielerangabe gilt man selbst

- Neu: Lässt man den Spieler weg, gilt der Befehl für einen selbst, z. B. `/sf 2 13` (Fraktion 2, Rang 13). Gilt für /sf, /heal, /armor, /kill, /revive, /uncuff, /nuke, /setdim, /giveitem, /setfs, /remfs, /unsuspend, /dienstnummer, /codename, /chief, /infect und /ev points (/dienst, /specialdienst, /setped, /remped konnten das schon). Nicht bei Befehlen gegen andere wie /kick, /ban, /warn, /tban, /w, /goto, /gethere und nicht bei Rechtevergabe (/sa, /settv, /setfv).

## 16.12.2026 – Befehle: Spieler per Vor- und Nachname ODER Accountname, Chat oben mittig

- Behoben: /sf fand Spieler nicht per Vor- und Nachname (nur Accountname/Spieler-ID).
- Geändert: Alle Befehle, die einen Spieler verlangen, akzeptieren jetzt einheitlich „Vorname Nachname“ oder „Accountname“ (gemeinsame Suche character/lookup.ts): /sf (zusätzlich Spieler-ID), /sa, /settv, /setfv, /setfs, /remfs, /dienst, /specialdienst, /unsuspend, /unban, /kick, /ban, /warn, /tban, /giveitem, /heal, /armor, /kill, /revive, /uncuff, /setped, /remped, /afreeze, /gethere, /goto, /stp, /setdim, /w, /nuke, /dienstnummer, /chief, /codename, /infect, /ev points, /scheidung, /tausch (zusätzlich ID). Bereits beides konnten: /ajail, /uajail, /cpjail, /ucpjail, /warns, /acinfo, /acnote, /acpardon, /acrelease, /recreatechar, /restorechar. Offline-Befehle suchen auch in der Datenbank; hat ein Account mehrere Charaktere, verlangen charakterbezogene Befehle (/setfs, /remfs, /dienst, /unsuspend) Vor- und Nachname.
- Geändert: /kick und /ban melden „Spieler nicht gefunden“, statt einen Kick/Bann anzusagen, der nicht stattfand; der Grund darf aus mehreren Wörtern bestehen.
- Geändert: /setped und /remped mit Ziel treffen genau den gefundenen Spieler (vorher alle Online-Charaktere mit gleichem Namen).
- Geändert: Die Chat-Eingabe (T) erscheint oben mittig statt oben links.

## 16.12.2026 – Special Duty für Dienstzahl, /sf meldet Rangänderung, Checklisten-Erkennungen zurückgesetzt

- Geändert: Streifen-App, Übersicht: Special-Unit-Mitglieder sehen die Dienstzahl von FIB und Special Units nur noch im Special Duty (Unit-Mitgliedschaft allein reicht nicht mehr). FIB-Mitglieder und die Leitungen wie zuvor.
- Neu: Admin-Befehl /sf meldet eine reine Rangänderung (gleiche Fraktion, anderer Rang) wie Befördern/Degradieren im Laptop: Admin, Betroffener und – je nach Einstellung – die Fraktion bekommen die Meldung mit Rangbezeichnung. Ein Fraktionswechsel wird nicht als Rangänderung gemeldet.
- Entfernt: Alle bisherigen automatischen Erkennungen der Testcheckliste (Migration V110). Sie stammten aus der Zeit, in der schon das Auslösen zählte. Vorher wird ein vollständiges DB-Backup erstellt und die Tabelle nach test_checklist_auto_bak_v110 kopiert. Manuelle Status und HUD-Pins bleiben.

## 16.12.2026 – Streifen-Übersicht: Leitung sieht FIB/Special Units

- Geändert: Streifen-App, Übersicht: Die Dienstzahl des FIB sieht zusätzlich jede Leitung (Rang 10+), die Dienstzahl der Special Units zusätzlich die Leitung von SAPD, FIB, GOV und Army. FIB- und Special-Unit-Mitglieder sehen beide wie bisher.

## 16.12.2026 – Streifen-Übersicht angepasst, IslandV-Blau, Special-Units-Liste

- Geändert: Streifen-App, Reiter „Übersicht“: Die Spalte „Online“ entfällt, je Behörde steht nur noch die Anzahl im Dienst. Alle sehen jetzt alle Behörden inklusive Leitstellen-Status von FIB und Special Units. Nur die Dienstzahl von FIB und Special Units sehen ausschließlich FIB-Mitglieder und Special-Unit-Mitglieder (Unit-Mitglied oder Special Duty); alle anderen sehen dort „–“. Vorher waren FIB und Special Units für alle außer Special Duty und Leitung ganz ausgeblendet.
- Geändert: Die Übersicht ist die Startseite der Streifen-App.
- Geändert: Streifen-App und Einsatz-App nutzen das IslandV-Blau wie Support, Marktplatz und Justiz statt des SAPD-Blaus. Die Kopfleiste bleibt in der Fraktionsfarbe des gewählten Reiters, in der Übersicht ist sie IslandV-Blau.
- Behoben: Special-Units-App, Mitgliederliste: Rang und Telefonnummer standen versetzt, wenn eine Zeile die Knöpfe Verwalten/Dienstzeiten/Protokoll hatte. Die Knopfspalte ist jetzt in allen Zeilen gleich breit.

## 16.12.2026 – Übersicht in der Streifen-App

- Neu: Die Streifen-App hat einen Reiter **Übersicht**: Streifendienstfreigabe (erteilt/nicht erteilt, durch wen bzw. welche DEFCON-Stufe, seit wann), aktuelle DEFCON-Stufe und je Behörde die Leitstelle (aktiv/inaktiv mit Nummer) sowie Mitglieder online und im Dienst. FIB und Special Units sehen nur Special Duty und Leitung (Rang 10+); die eigene Fraktion sieht jeder. Aktualisierung beim Öffnen des Reiters und per Knopf. Beide Designs.

## 16.12.2026 – Checkliste erkennt nur Erfolge, LSMC → SAMD

- Geändert (Betreiber: „es soll wirklich funktioniert haben“): Die /checkliste hakt einen Punkt nur noch automatisch ab, wenn der Befehl bzw. das Event ohne Fehlermeldung durchgelaufen ist. Bekommt der Spieler dabei eine rote Meldung (Fehler, fehlende Rechte, falsche Eingabe, Benutzungshinweis), bleibt der Punkt unter „Zu testen“. Vorher reichte das Auslösen.
- Geändert: Verbliebene sichtbare „LSMC“-Texte heißen jetzt SAMD: /settings „Schönheitsklinik: Anteil für die SAMD-Kasse“ und „Behandlung durch SAMD: Gutschrift Fraktionskasse“, Dienstzeiten-Name „SAMD“ (vorher „SAMD/LSMC“), FIB-Dispatch-Liste „(SAMD)“. Interne Kennungen (App „LSMC“, Dateinamen) bleiben.

## 16.12.2026 – Islapic-Handles, übersichtliche /checkliste und /settings

- Geändert (Betreiber: „ich will die @handle auch umstellen“): Migration V109 stellt die @Handles der Islapic-Fraktionskonten um: @lspd → @sapd, @lsmd → @samd, @doj → @gov. Eigene Zusätze bleiben (z. B. @lspd_academy → @sapd_academy). Ist das neue Handle schon vergeben, wird „_2“ usw. angehängt. Vorher wird die Datenbank gesichert. Alte @-Namen im Text alter Beiträge bleiben als Text stehen.
- Geändert: /checkliste öffnet mit der Ansicht **Zu testen** (offene Punkte und Fehler). Punkte, die der Server erkannt hat, zählen jetzt als erledigt und verschwinden aus „Zu testen“ – ebenso Punkte mit OK oder „erledigt (Doku)“. Unter **Erledigt** bleiben sie sichtbar und lassen sich weiter auf Fehler setzen.
- Geändert: /checkliste übersichtlicher: Kennzahlen oben (zu testen, Fehler, erledigt, vom Server erkannt), Filter mit Anzahl, Bereiche mit „x offen“ / „x Fehler“, OK/Fehler-Knöpfe mit Symbol, Zurücksetzen nur wenn etwas gesetzt ist, Notizfeld nur bei Notiz, Fehler oder über den Notiz-Knopf, Hinweis auf ausgeblendete erledigte Punkte.
- Geändert: /settings übersichtlicher: Die Kategorien stehen unter sieben Hauptbereichen (Server & Betrieb, Spieler & Charakter, Fraktionen & Staat, Kriminalität, Wirtschaft & Jobs, Fahrzeuge, Welt & Events; Unbekanntes unter „Sonstiges“), die sich auf- und zuklappen lassen. Einstellungen sind in Gruppen (z. B. „Weed“, „Camper“) mit kurzer Bezeichnung, Kopfzeile mit Bereich, Kategorie und Anzahl, Hinweis und Standardwert klarer. Neu: Filter **Geändert** zeigt alle vom Standard abweichenden Werte über alle Kategorien; die Suche findet auch Kategorie und Gruppe. Rangbezeichnungen stehen unter „Fraktionen & Staat“.

## 16.12.2026 – Ausweis-Name kopieren, Rangbezeichnung, SAMD/SAPD/GOV

- Neu: Wird der Personalausweis einer anderen Person angezeigt (Durchsuchen, gezeigt bekommen), kopiert das UI Vor- und Nachname in die Zwischenablage. Gilt nicht für den Dienstausweis und nicht für den eigenen Ausweis. Gemeinsame Hilfsfunktion `ui/src/components/clipboard.js` (auch TestChecklist).
- Behoben: In der Übersicht der Fraktions-Apps (Army, FIB, GOV, LSPD, Special) stand die Rangbezeichnung doppelt (neben dem Rang und in einer eigenen Zeile) – die eigene Zeile ist entfernt.
- Geändert: Sichtbare Namen LSMD/Los Santos Medical Department → SAMD/San Andreas Medical Department, LSPD → SAPD, DOJ/Department of Justice → GOV/Government – in Meldungen, Einstellungen, Laptop- und Handy-Texten (66 Stellen) und per Migration V107 in den Bestandsdaten (Türen, Garagen, Kleidung, Fahrzeuge, Jumppoints, Shops, Peds, Blips, Fraktionsname). Technische Kennungen (Fraction.DOJ, App-IDs „LSPD“/„GOVERMENT“, Events laptop_lspd_*, Dateinamen) bleiben unverändert.
- Geändert (Betreiber: „Ja, mit umbenennen“): Migration V108 benennt auch bestehende Islapic-Fraktionskonten um (nur Anzeigename; das @Handle bleibt, damit Erwähnungen und Links gültig bleiben).

## 16.12.2026 – Einrichtung der Safehouse-Anwesen

- Behoben: The Vinewood Residence, Richman Villa (Rockford Hills) und Tongva Estate („A Safehouse in the Hills“) waren innen leer. Die Gebäude-IPLs laden nur die Hülle; die Einrichtung sind Entity-Sets. Jetzt wird beim Start die Standard-Einrichtung laut bob74_ipl gesetzt: Stil „cali“, Wallpaper „deco“, Tönung „cream“, Assistent, Katze und Hundenapf.

## 16.12.2026 – Item-Aktionen ohne Scrollen

- Geändert: Die Buttons des angeklickten Items (Benutzen, Teilen, Geben, Wegwerfen) stehen nicht mehr unter dem Raster im Scrollbereich, sondern fest an der Stelle der Leiste „Waffe wegwerfen / Waffe zerlegen“. Diese Leiste ist ausgeblendet, solange ein Item gewählt ist, und kommt mit ✕ zurück. Beide Designs.

## 15.12.2026 – Rangbezeichnungen und Rang-Meldungen

- Neu: /settings → **Rangbezeichnungen**: Fraktion wählen, alle Ränge 0–12 mit aktueller Bezeichnung werden geladen, bearbeiten, speichern (leer = eingebaute Bezeichnung). Gilt sofort, steht im Admin-Log (Migration V106 `fraction_rank_name`).
- Neu: In den Fraktions-Apps (Übersicht und Verwaltung: SAPD, FIB, SAMD, DMV, GOV, Army, Special, Darknet) steht die Bezeichnung neben dem Rang, z. B. „Rang 7 · Sergeant“ – auch für Offline-Mitglieder. Dienstmeldungen und Ausweis nutzen die eigenen Bezeichnungen ebenfalls.
- Neu: Bei Beförderung/Herabstufung bekommen Ausführender und Betroffener eine Meldung mit Rangbezeichnung, alle anderen Mitglieder der Fraktion online ebenfalls (Einstellung `fraction.rankChangeNotifyMembers`, Standard an).

## 15.12.2026 – Item-Icons, Beute-Fenster, Verschieben-Animation, /settings-Werkzeuge oben

- Behoben: Item-Icons fehlten im Spiel. Die Bildpfade der Datenbank (z. B. `weapons/assaultRifle.png`) passten nicht zu den Ordnern (`weapon/assaultrifle.svg`); der Linux-Server unterscheidet Groß-/Kleinschreibung. Das UI löst jetzt jeden Pfad auf (Ordner-Alias, Schreibweise, Namens-Alias, Platzhalter „SOON“ per Item-ID). 14 fehlende Icons neu gezeichnet. Alle 318 Datenbank-Items haben ein Icon (Test).
- Behoben: Beim Herausnehmen aus Wrack-/Labor-Beute schloss sich das Beute-Fenster – die Aktualisierung enthält die Beute jetzt.
- Behoben: Beim Verschieben zwischen Inventaren rückte der Charakter nach links (alte Schneeball-Animation) – jetzt dieselbe Ablege-Animation wie beim Wegwerfen.
- Geändert: /settings zeigt die Werkzeuge (z. B. „MAZ jetzt auslösen“, „Heli-Absturz jetzt auslösen“) oben in der Kategorie und findet sie auch über die Suche.

## 15.12.2026 – Illegale Einnahmen nur noch als Schwarzgeld

- Geändert: Schmuggel, Dealer-Verkäufe, Ladenraub, Schutzgeld, Hauseinbruch und Hehler zahlen ausschließlich Schwarzgeld (Bündel à 100 $, kaufmännisch gerundet) – kein Bargeld-Anteil mehr. Schwarzgeld muss gewaschen werden.
- Entfernt (auf Betreiberwunsch): die Schalter „… zahlt Schwarzgeld“ für Dealer, Ladenraub, Schutzgeld und „Belohnung als Schwarzgeld“ beim Schmuggel in /settings.
- Klarer: Beim Schmuggel steht jetzt z. B. „100× Schwarzgeld (Wert 10.000 $) – wasche es“ (die 100 Bündel sind die 10.000 $, nicht zusätzlich).

## 15.12.2026 – Inventar-Aktionen, NPC-Fahrzeuge, Tauchen, Seerouten

- Geändert: Ein Klick auf ein Item zeigt Name und Buttons (Benutzen, Teilen, Geben, Wegwerfen) jetzt unten im Inventar – dort, wo beim Ziehen das Wegwerfen-Feld erscheint – statt in einem schwebenden Menü. Das gewählte Item ist markiert.
- Behoben: Fehlt ein Item-Icon, erscheint das Original-Bild oder ein leeres Feld statt eines kaputten Bildes.
- Behoben: In der Army-Basis standen Panzer, am Strand fuhren NPC-Motorräder, auf dem Wasser fuhren NPC-Boote. Fahrende NPC-Fahrzeuge, Militärfahrzeuge und Boote erscheinen nicht mehr; geparkte Autos für den Fahrzeugdiebstahl bleiben.
- Geändert: Mehr Luft unter Wasser (Standard 50 Sekunden, Höchstwert von GTA; /settings → Welt).
- Geändert: Schmuggel-Seerouten starten und enden jetzt auf offener See (Übergabepunkte 1–2 km vor der Küste) statt an den Bootsgaragen; Startradius auf See 40 m. Zwei neue Radarzonen auf den Seewegen.

## 15.12.2026 – Abstürze und Asservaten: Anpassungen, Verwaltung in /settings

- Geändert: Abstürze werden allen Spielern nur noch per Announce gemeldet („Ein Militärflugzeug/Helikopter ist abgestürzt!“) – ohne Ort oder Gebiet auf der Karte.
- Neu: Abstürze lassen sich in /settings → Absturz sofort auslösen oder der automatische Plan abschalten.
- Geändert: SAPD, FIB und Army haben jeweils ihre eigene Asservatenkammer (ihr Fraktionslager) mit eigenem LKW-Punkt. Die drei Behörden können ihre LKW gegenseitig nutzen; ein LKW nimmt nur so viel mit, wie in den Kofferraum passt.
- Geändert: Beweismittel kommen nicht mehr nach Fort Zancudo, sondern ins Humane-Labs-Lager – beim nächsten Humane-Labs-Überfall liegen sie zusätzlich zur Beute im Lager.
- Neu: Absturzorte, Schmuggelrouten, Radarzonen, Hehler-Standorte und Asservaten-Punkte können jetzt auch direkt in /settings verwaltet werden (die Befehle bleiben).

## 15.12.2026 – Flugzeug- und Helikopterabstürze, Asservaten-Transport

- Neu: In der Primetime (18–23 Uhr) stürzt mindestens einmal ein Militärflugzeug (MAZ) und mindestens zweimal ein Helikopter an zufälligen Orten ab. Mit dem Schweißbrenner öffnet man die Transportkiste bzw. das Wrack: beim MAZ liegen Militärkisten darin (nur Staat im Dienst und Badfraks), beim Heli illegale Langwaffen.
- Neu: Badfraks brechen Militärkisten mit der Brechstange auf und bekommen Militärware. Der Staat lagert sie in der Asservatenkammer.
- Neu: Asservaten-Transport – am LKW-Punkt hinter dem Mission Row PD leert ein Staats-LKW (mit Bestätigung) die Asservatenkammer in Beweismittelboxen und bringt sie zur Vernichtung nach Fort Zancudo. Badfraks können den LKW überfallen und Boxen aufbrechen. Ein LKW mit sichergestellter Ware lagert sie dort in die Asservatenkammer ein.
- Admin: /absturzadmin (Orte verwalten, Absturz auslösen, Plan ansehen). Alle Werte in /settings → Absturz.

## 15.12.2026 – Neue Item-Icons

- Neu: Alle Items haben ein einheitliches, selbst gezeichnetes Icon-Set (366 SVG-Icons im gleichen Stil) – in beiden Designs, im Inventar, im Shop und in der Warenübersicht. Die bisherigen Bilder bleiben als Original erhalten.

## 15.12.2026 – Diebstahl-Fahrzeuge am Straßenrand, Schmuggel- und Hehler-Standorte

- Neu: Über den Tag verteilt stehen herrenlose Fahrzeuge am Straßenrand, die man mit dem Dietrich aufbrechen kann (Standard 30 pro Tag; Anzahl, Lebensdauer, Abstand und Klassenanteile in /settings → Fahrzeugdiebstahl). Sie erscheinen in der Nähe von Spielern irgendwo auf der Karte.
- Neu: Vier weitere Schmuggelrouten (2 See, 2 Luft) und – falls noch keine gesetzt sind – vier Hehler-Standorte (Hafen, Paleto Bay, Sandy Shores, Cypress Flats). Verschieben mit /schmuggeladmin bzw. /hehleradmin.

## 15.12.2026 – E-Abbruch, Item-Klick, Wegwerf-Animation

- Behoben: E brach eine laufende Aktion ab, startete sie aber im selben Tastendruck sofort neu (Verkauf, Labor, Sammeln …). Nach einem Abbruch wird E jetzt kurz ignoriert.
- Neu: Ein Klick auf ein Item im Inventar zeigt den Namen und die Aktionen (Benutzen, Teilen, Geben, Wegwerfen); Ziehen funktioniert wie bisher.
- Behoben: Beim Wegwerfen rückte der Charakter am Ende ein Stück zur Seite (neue Ablege-Animation).

## 15.12.2026 – Razzia: Army und GOV (Special Duty), Schließzeit einstellbar

- Bei einer Razzia zählen jetzt auch die Army im Dienst und GOV im Special Duty (Mindestzahl, Anwesende am Dealer, Meldungen). Starten dürfen weiterhin nur SAPD/FIB ab Rang 5.
- Gleiches beim „Hehler hochnehmen“: Army im Dienst und GOV im Special Duty zählen zur Mindestzahl und bekommen die Meldung; den Zugriff ordnen weiterhin SAPD/FIB an.
- Die Schließzeit eines Dealers nach erfolgreicher Razzia steht jetzt in /settings → Dealer (Standard 3 Stunden).

## 15.12.2026 – Sperre bei Aktionen mit Fortschrittsbalken

- Behoben: Bei Item-Verkäufer, Labor-Aufbruch, Schlosswechsel und Item-Nutzungen mit Fortschrittsbalken (Reparatur-Kit, GPS, Alarmanlage, Peilsender, Verbandskasten …) hob das Schließen von Telefon, Tablet oder Funk die Bewegungssperre auf. Jetzt bleibt sie bis zum Ende; E bricht ab und gibt sofort frei.

## 15.12.2026 – Dealer-Verkauf

- Geändert: Beim Verkauf an einen Dealer schließt sich das Menü. Bis zum Ende kannst du dich nicht bewegen; E bricht ab, Funk, Telefon und Tablet gehen weiter.
- Behoben: Das Schließen eines Fensters (z. B. Telefon) während des Verkaufs hob die Sperre auf.

## 15.12.2026 – Slot-Inventar Phase 5 (Abschluss)

- Neu: Labor, Humanlabor, Staatsbank, Flecca und Labor-Loot werden ebenfalls als Raster gezeigt; Ziehen und Wegwerfen funktionieren dort wie bisher.
- Behoben: Unter den Rastern von Rucksack, Kofferraum, Lager usw. stand zusätzlich noch die alte Liste.
- Das Slot-Inventar ist damit vollständig umgesetzt. Die Platz-Grenzen schaltest du nach dem Test in /settings → Inventar → „Slot-Limits durchsetzen“ ein.

## 15.12.2026 – Slot-Inventar Phase 4 (Schnelltasten) und Admindienst-Schriftzug

- Neu: Die Tasten . , - benutzen das Item auf dem ersten, zweiten bzw. dritten Feld der Tasche. Weste und Verbandskasten laufen wie bisher (Animation, Fortschritt); andere benutzbare Items werden normal benutzt.
- Ist das Feld leer, ziehen . und , wie bisher Weste bzw. Verband aus Tasche oder Rucksack; in Paintball und Fraktionskampf gibt es beides weiter ohne Item.
- Geändert: Minus bricht keine Animation mehr ab (Numpad 0 weiterhin).
- Entfernt: Der rote Schriftzug „Admindienst“ über Admins im Dienst.

## 15.12.2026 – Slot-Inventar Phase 3 (Raster-Oberfläche)

- Neu: Das Inventar zeigt Tasche, Rucksack, Kofferraum, Lager, Spinde, Haus, Werkbank und Handschuhfach als Raster mit Plätzen (altes und neues Design).
- Ziehen verschiebt, stapelt zusammen oder tauscht; Umschalt+Ziehen oder Rechtsklick teilt; Doppelklick benutzt; Ziehen auf „Wegwerfen“ wirft weg.
- Die ersten drei Taschenplätze tragen die Schnelltasten . , - (Tasten selbst folgen mit Phase 4).
- Die Platz-Grenzen sind noch aus; einschalten in /settings → Inventar → „Slot-Limits durchsetzen“, sobald das Raster ingame geprüft ist.

## 15.12.2026 – Slot-Inventar Phase 2 (Slot-Events)

- Neu (noch nicht sichtbar): Der Server versteht jetzt Slot-Vorgänge: verschieben, teilen, zusammenführen und tauschen in einen bestimmten Slot, wegwerfen und benutzen aus einem bestimmten Slot. Alle bisherigen Prüfungen gelten weiter (offenes Lager, Gewicht, Fesseln, Tausch-Reservierungen usw.). Die Oberfläche dazu kommt mit Phase 3.

## 15.12.2026 – DMV-Lizenzvergabe, Streifen-Sicht, Special-Unit-Zugriff, Übersicht der Staatsfraktions-Apps

- Behoben: Die Lizenzvergabe im DMV-Tablet war nicht scrollbar (Jagdschein abgeschnitten). Jetzt scrollt die Liste, in beiden Designs.
- Geändert: Eine Lizenz wird nur ausgestellt, wenn die Person gegenübersteht (Standard 3 m, gleiche Dimension). Keine Doppelvergabe: Vorhandene Lizenzen und Lizenzen mit offener Zahlung werden abgelehnt. Die Person wählt im Zahlungsfenster Bar oder Karte, erst danach wird die Lizenz eingetragen. Das Geld geht in die DMV-Kasse.
- Neu in /settings → DMV: Lizenzgebühren je Lizenz (PKW 5.000 $, Motorrad 4.000 $, LKW 8.000 $, Boot 7.500 $, Personenbeförderung 6.000 $, Jagd 10.000 $, Flugschein A 15.000 $, Flugschein B 25.000 $; 0 = kostenlos), höchster Abstand und Anteil für die DMV-Kasse (Standard 100 %).
- Geändert: Fremde Streifen sieht nur noch das FIB, in jedem Rang (alle Behörden außer Special Units). Die Leitungen der anderen Staatsfraktionen sehen nur noch die eigenen Streifen; die Partnerstreifen SAPD ↔ Army bei Freigabe bleiben.
- Geändert: Special-Units-App sowie die Streifen- und Einsatz-Ansicht „Special Units“ nur im Special Duty. Ohne Special Duty nur für SAPD, FIB, GOV und Army ab Rang 10 sowie Chiefs und Commander. Vorher reichte für Streife/Einsatz die Unit-Mitgliedschaft im normalen Dienst.
- Geändert: Die Übersicht fremder Staatsfraktions-Apps sehen nur Leitungen ab Rang 10; das FIB ab Rang 1 (neu in /settings → FIB: „Mindestrang für die Übersicht aller Staatsfraktions-Apps“). Vorher sah das FIB sie erst ab Rang 10.

## 15.12.2026 – Funk-Namen nur in gesicherten Kanälen, Ringle überarbeitet

- Geändert: Die Namensanzeige im Funk-HUD erscheint nur noch in gesicherten Kanälen – Fraktionskanäle, Staatskanäle 100–110 und 911, die Staatsnetze, die Staatsfraktionen gegenseitig betreten dürfen, Spezialkanäle 990–999 und Admin-Kanal. Öffentliche Kanäle sind anonym; die Einstellung „Sprechernamen auch in öffentlichen Kanälen“ entfällt.
- Behoben: Bei offenem Handy wechselten die Pfeiltasten links/rechts den Funkmodus (Dauerfunk, PTT, aus). Bei offenem Handy gehören die Pfeiltasten jetzt dem Handy.
- Geändert: Ringle (Snake) läuft flüssig: gleichmäßiger Takt über die Bildwiederholung, scharfe quadratische Felder, Eingabe-Puffer ohne versehentliche Umkehr, Futter nie auf der Schlange. Biss in den eigenen Körper zeigt jetzt „Game Over“ (vorher setzte sich die Länge still auf 5 zurück), Leertaste startet neu. Geschwindigkeit wie bisher.

## 15.12.2026 – Slot-Inventar Phase 1 (Server-Kern)

- Neu (noch nicht sichtbar): Slot-Anordnung für alle Inventare. Die Anordnung wird ab jetzt gepflegt und gespeichert (Tabelle `inventory_slot_layout`, Migration V101, rein additiv – bestehende Inventardaten bleiben unverändert). Beim ersten Laden kommen Schutzweste und Verbandskasten auf die Schnelltasten-Slots `.` und `,`.
- Slot-Limits (Tasche 25, +5 je Stufe der Gewichts-Tasche, Rucksack 20/25, Kofferraum 30 usw.) stehen in `/settings` → Inventar und werden erst mit der neuen Oberfläche durchgesetzt (Schalter „Slot-Limits durchsetzen“, Standard aus).

## 15.12.2026 – Durchsuchen mit Fortschrittsbalken, P-Taste, Nahkampfschaden, Entfesseln, Admin-Nametag

- Geändert: Durchsuchen über das X-Menü dauert 10 Sekunden mit Abtast-Animation und Fortschrittsbalken. Danach wird erneut geprüft (Person noch gefesselt oder tot und in Reichweite), erst dann öffnet sich das Inventar.
- Geändert: Beim Durchsuchen einer anderen Person sind Schlüssel- und Kleidungssymbol ausgeblendet (nur im eigenen Inventar).
- Behoben: Taste P (Ragdoll) öffnete zusätzlich das GTA-Pausenmenü. Das Pausenmenü bleibt auf ESC.
- Behoben: Nach Treffern (z. B. Paintball) sah jeder Spieler den anderen „tot“ am Boden liegen, obwohl er stand. Ursache: Der Server brach jeden Treffer zwischen Spielern ab und zog den Schaden selbst ab – der Client des Schützen hatte den Treffer aber schon auf seine Kopie des Opfers angewendet. Treffer gehen jetzt nativ durch; der Balancing-Faktor (Standard 35 %) gilt über den Schadensfaktor je Waffe direkt beim Schützen. Nur Ausreißer über dem Höchstschaden je Treffer laufen weiter über den Server.
- Geändert: Nahkampf und Schüsse – das Opfer verliert nicht mehr erst den vollen Schaden und bekommt einen Teil zurück; GTA-Trefferreaktion jetzt auch bei Schüssen. Hinweis: Der Faktor gilt damit auch für Treffer gegen NPCs.
- Behoben: Nach dem Entfesseln lief die Haltung „Hände auf dem Rücken“ weiter, obwohl die Person sich bewegen konnte.
- Entfernt (Betreiberwunsch): Gebietskreise der Gang-Gebiete auf der Karte. Besitz und Status zeigt weiter `/gebiete`; Laden-Blips in der Farbe der Schutzgeld-Fraktion bleiben.
- Geändert: Keine Open-World-Fußgänger und kein fahrender NPC-Verkehr mehr (wie in RageMP; Betreiberentscheidung). Geparkte NPC-Fahrzeuge bleiben für den Fahrzeugdiebstahl. Keine Müllwagen, Zufallsboote und Zufallszüge. Feste NPCs (Läden, Jobs) sind nicht betroffen.
- Geändert: Admin-Nametag zeigt statt des FiveM-Namens den Accountnamen aus der Datenbank und zusätzlich die Fraktions-ID; ändert sich die Fraktion, aktualisiert sich der Nametag sofort.

## 15.12.2026 – Voice-Brücke, GTA-Treffer im Nahkampf, Gruppenanruf-Teilnehmer

- Behoben (Verdacht, ingame zu bestätigen): Telefon und Funk ohne Ton. `/voicediag` zeigte auf dem VPS: IslandV erwartet ein Gespräch, pma-voice hat nie eins gesetzt – die Kanäle kamen bei pma-voice nicht an. Die Kanäle gehen jetzt zusätzlich über den serverseitigen GlobalState (nur Server, nicht an Clients verteilt) an pma-voice (pma-voice Patch 11). `/voicediag` zeigt, über welchen Weg pma etwas empfangen hat.
- Behoben: `/voicediag` meldete „Mumble getrennt“, obwohl der Client verbunden war (Rückgabewert 1 statt true).
- Geändert: Nahkampf – statt der eigenen Animation spielt jetzt die normale GTA-Trefferreaktion. Nicht tödliche Schläge gehen dafür nativ durch; die 35-%-Regel bleibt (das Opfer bekommt den Überschuss sofort zurück, Weste zuerst). Tödliche Schläge laufen wie bisher über den Server (genaue 35 %). Das Kamerawackeln bei Schüssen ist wieder entfernt.
- Behoben: Gruppenanruf – nach Home und erneutem Öffnen fehlten die Namen der Teilnehmer. Abgelehnte oder vorher nicht erreichbare Mitglieder können weiter beitreten, solange mindestens zwei im Anruf sind (Hörer im Gruppenchat).

## 15.12.2026 – Konferenz, Gruppenanruf im Anruffenster, Trefferreaktion, Voice-Diagnose

- Neu: Im laufenden Anruf gibt es neben „Lautsprecher“ den Knopf „Teilnehmer hinzufügen“ – Kontakt antippen oder Nummer eintippen. Beim Eingeladenen klingelt es wie bei einem normalen Anruf. Bis zu 6 Teilnehmer; das Anruffenster zeigt alle (auch „klingelt …“). Wer in einer Konferenz auflegt, verlässt nur selbst das Gespräch. Die Leitstelle kann nicht zugeschaltet werden.
- Geändert: Der Gruppenanruf läuft im selben Anruffenster wie ein normaler Anruf (Annehmen/Ablehnen, Dauer, Teilnehmer, Lautsprecher, Auflegen). Die Leiste „Im Gruppenanruf“ im Gruppenchat ist weg; der Hörer im Chat startet bzw. öffnet den Anruf. Ein Klick auf die Dynamic Island öffnet bei einem Gruppenanruf das Anruffenster.
- Neu: Wer im Nahkampf getroffen wird, taumelt zurück (Trefferreaktion); bei Schüssen wackelt kurz die Kamera. Keine Reaktion im Fahrzeug, tot, gefesselt oder während einer Animation.
- Behoben: Das alte Tablet wurde erst weit neben dem Gerät durchsichtig (der durchsichtige Rand des Tablet-Bilds zählte mit). Jetzt genau am Rand des Geräts.
- Neu (Admin, ab Rang 4): `/voicediag [ID]` misst Telefon/Funk im Spiel – IslandV-Soll, pma-Zustand, Gesprächs-/Funkteilnehmer, tatsächlich gesetzte Sprachziele, Convars – und meldet Auffälligkeiten (pma-voice Patch 10).

## 15.12.2026 – Voice: Funk und Handy, Voice-Pflicht

- Behoben: Funk und Telefon übertrugen keine Sprache, nur die Nähe funktionierte. IslandV setzte selbst die Hördistanz (63 m) – damit schnitt Mumble auch weiter entfernte Funk- und Gesprächspartner ab. pma-voice verbietet genau das. Die Einstellung ist entfernt.
- Neu: Voice-Chat ist Pflicht. Wer in den FiveM-Einstellungen „Voice-Chat aktiviert“ oder „Mikrofon aktiviert“ ausschaltet, sieht einen Hinweis über dem Spiel und kann sich nicht bewegen, bis beides wieder an ist.
- Behoben (pma-voice): Ein Fehler beim Beenden anderer Ressourcen („attempt to index a function value“) im Funk-Modul.

## 15.12.2026 – Handy: Gruppenanruf repariert, Verlauf und Gruppen zusammengelegt

- Behoben: Gruppenanruf konnte nicht angenommen, abgelehnt oder aufgelegt werden – die Anrufleiste im Gruppen-Chat lag verdeckt unter dem Nachrichtenbereich. Sie sitzt jetzt sichtbar unter der Kopfzeile.
- Behoben: Klick auf die Dynamic Island bei einem Gruppenanruf öffnet jetzt den Chat der Gruppe mit der Anrufleiste (vorher nur die Gruppenliste).
- Geändert: Die App „Anrufverlauf“ ist jetzt der Reiter „Verlauf“ in der Anruf-App (neben „Tastatur“).
- Geändert: Die App „Gruppen“ ist jetzt der Reiter „Gruppen“ in der Nachrichten-App (neben „Chats“). Klick auf eine Gruppennachricht in der Island öffnet dort die Gruppe.

## 15.12.2026 – Festnehmen: Animation des Festgenommenen

- Behoben: Beim Festnehmen spielte der Festgenommene keine Animation. Festnahme- und Gefesselt-Animation wurden gleichzeitig geschickt und überschrieben sich je nach Ladezeit. Jetzt erst die Festnahme, danach die Haltung „Hände auf dem Rücken“.
- Neu: Gefesselte nehmen die Haltung automatisch wieder ein, wenn sie unterbrochen wurde (nicht tot, getragen, im Fahrzeug oder im Ragdoll).

## 15.12.2026 – PvP, Geburtsdatum TT.MM.JJJJ, Creator-Position, Personalausweis

- Behoben: Spieler konnten sich nicht anvisieren oder schlagen – FiveM behandelt Spieler standardmäßig als befreundet (RageMP nicht). Friendly Fire ist an, jeder Ped darf andere Spieler angreifen (auch nach Modellwechsel/Respawn).
- Geändert: Geburtsdatum bei „Neuer Charakter“ im deutschen Format TT.MM.JJJJ; Punkte werden beim Tippen automatisch gesetzt (vorher Browser-Datumsfeld mit mm/dd/yyyy).
- Behoben: Im Charakter-Creator und in der Schönheitsklinik stand die Figur zu hoch (Kopf in der Decke); sie wird jetzt auf den Boden gestellt.
- Geändert: Personalausweis – Unterschrift mit Vor- und Nachname (vorher nur Nachname); Einreisedatum im Format TT.MM.JJJJ wie das Geburtsdatum (auch im Handy-Profil).

## 15.12.2026 – Neue App-Icons, Island bei Nachrichten, Einsatz-Zugriff änderbar

- Neu: überarbeitete, detailreichere App-Symbole für Handy und Tablet (selbst gezeichnet, `ui/public/icons/v2`, Generator `scripts/gen-icons-v2.mjs`), in beiden Designs; eigene Abzeichen je Fraktion, GOV ≠ Army, Support ≠ GIFTS; Ringle-Item hat ein Symbol. Tablet-Symbole ca. 60 % kleiner (Alt 8, Neu 11 je Reihe).
- Neu: Klick auf die Dynamic Island bei einer SMS öffnet den Chat mit dem Absender, bei einer Gruppennachricht die Gruppe; Systemnachrichten die Chatliste.
- Behoben: SMS über „Neue SMS“ (auch die erste eines neuen Chats) lösten beim Empfänger keinen Hinweis/keine Island aus (auch im RageMP-Original).
- Geändert: Einsatz-Glocke alarmiert bei GOV nur Mitglieder im Special Duty (SAPD, FIB, Army wie bisher).
- Geändert: Special Units – Commander ernennen ab Rang 10 und als Chief (`specialUnit.commanderAssignMinRank`), Chief ab Rang 12.
- Neu: Zugriff der Staatsfraktionen beim Bearbeiten eines Einsatzes änderbar; Fraktionen ohne Zugriff verlieren den Einsatz, ihre Streifen werden ausgetragen (Special-Streifen ausgenommen).

## 15.12.2026 – Akte in Klärung, Special Units, Einsatz behördenübergreifend, Layout, Dynamic Island

- Geändert: „Fallüberprüfung“ heißt „Akte in Klärung“. Jeder Beamte der Behörde im Dienst darf sie setzen/aufheben (Begründung Pflicht, eigene Akte ausgeschlossen); befristet (`akte.clarifyHours` 72 h, `akte.clarifyMaxTimes` 1×, nicht verlängerbar; Ablauf ohne Tick). Person bleibt auf der Gesucht-Liste (Vermerk „Akte in Klärung“). V100 (mit Sicherung).
- Geändert: Bußgeldmail gehört genau zu ihrem Akteneintrag (`character_emails.crime_id`) – nur Bußgelder außerhalb einer Akte in Klärung zahlbar (Blitzer, Strafzettel, andere Fälle normal); Strafzettel-Schalter erledigt je Eintrag genau eine Mail und archiviert.
- Entfernt: alter Eintragsweg `laptop_<p>_giveCrime` (Einträge ohne Fall/Begründung; keine Oberfläche mehr). Justiz: „Anwaltsausweis zeigen“ entfernt – Zulassung mit Gültigkeit unter „Lizenzen“ (X-Menü).
- Neu: Special Units › Verwaltung – „Verwalten“ je Mitglied (Chief/Commander ernennen/entziehen ab Rang 12 `specialUnit.roleAssignMinRank`, Chief ernennt Commander; Codename); „Dienstzeiten“ (nur Special Duty) und „Protokoll“ (nur Special-Duty-Aktionen) ab Rang 10, Chief, Commander.
- Geändert: Special-Streifen und -Einsätze in den Apps „Streifen“/„Einsatz“ (Ansicht „Special Units“); Reiter aus der Special-App entfernt.
- Neu: Einsatz behördenübergreifend – Glocke alarmiert SAPD, FIB, GOV und Army; beim Anlegen Zugriff für Staatsfraktionen wählbar (eigene immer).
- Geändert: DEFCON nur in der App der eigenen Fraktion änderbar (auch serverseitig).
- Behoben: Texte ragten aus Tablet-Kacheln („außer Dienst“, „Nicht freigegeben“), Knöpfe „Beenden“/„Verwalten“ rechts abgeschnitten, Special-Mitgliederzeile (Telefon/Anruf) zu breit; Verwaltungsfenster (Dienstzeiten/Protokoll/Aktivität) erzeugte großes dunkles Rechteck über das Tablet hinaus; Handy-Quiz-Knöpfe.
- Geändert: Dynamic Island schmaler und immer schwarz, Lauftext rechts→links nur bei Überlänge; bleibt bei offenem Handy während eines Anrufs sichtbar und öffnet per Klick das Anruffenster; Telefon-App zeigt während eines Anrufs sofort das Anruffenster; Handy fährt aus der Island heraus (keine doppelte Island); Handy-Apps nicht mehr unter dem Home-Balken.

## 15.12.2026 – Funk P2T/Kanalwechsel, Firmen-Manager

- Geändert: Das Funkgerät steht beim ersten Öffnen auf „P2T“ (Push-to-Talk) statt „D“ (Dauerfunk); die zuletzt gewählte Einstellung gilt bis zum Ausloggen.
- Geändert: Funkkanal direkt wechseln – im Kanal neuen Kanal eintragen und „On“ drücken, ohne vorher „Off“ (gesperrte Kanäle bleiben gesperrt, man bleibt dann im alten Kanal). Meldung „Du hast in Funkkanal N gewechselt!“.
- Geändert: In Unternehmen sehen jetzt auch Manager Aktivität aller Mitglieder und das Protokoll (`orgActivity.businessManagersLead`, Standard an).

## 15.12.2026 – Akten als Fälle, Streifen/Einsatz/Akten als eigene Tablet-Apps

- Neu: Akten werden als „Fall“ angelegt – Pflicht-Begründung (z. B. „Raubüberfall Juwelier“, max. 80 Zeichen), Beamter (Name/Dienstnummer), Fraktion, Datum; die Personenakte zeigt Fälle als aufklappbare Gruppen mit Summen und Status (Offen/Fallüberprüfung/Erledigt/Altbestand).
- Neu: „Fallüberprüfung“ (mit Begründung, wer/wann sichtbar): Delikte zählen beim Inhaftieren weder zur Haftzeit noch zu den Kosten und bleiben in der Akte; Bußgeldmail nicht zahlbar; Gesucht-Liste und Zwangsvollstreckung zählen sie nicht. Verwalten: Ersteller oder ab Rang `akte.caseManageMinRank` (Standard 7).
- Neu: Delikte zu bestehendem Fall hinzufügen, Fall umbenennen/löschen (Einträge ins Archiv), einzelne Einträge gezielt löschen. Bisherige Einträge stehen je Person im Fall „Altbestand (vor Einführung der Fälle)“ (V099, mit Sicherung, nichts gelöscht). Justiz-Mandantenakte zeigt Fall-Titel und Überprüfung.
- Geändert: Streifen, Einsatz und Akten sind eigene Tablet-Apps statt Reiter in den Fraktions-Apps. Sichtbarkeit unverändert: eigene Fraktion; FIB ab Rang 8 alle Streifen; Leitung ab Rang 10 die anderen Staatsfraktionen; bei Army-Freigabe SAPD↔Army gegenseitig. In „Streifen“ oben die Ansicht wählen. FIB „Gesucht“ öffnet die Akte in der App „Akten“.
- Behoben: Streifenliste einer Fraktions-App konnte sich kurz leeren, wenn sich Streifen einer anderen Fraktion änderten.

## 15.12.2026 – Altes Design als Server-Standard

- Geändert: Das Oberflächen-Design gilt für alle Spieler gleich und wird in /settings festgelegt (Standard: altes Design, „Oberfläche: Design (serverweit)“). Die Design-Auswahl im Handy ist ausgeblendet; /design zeigt nur das aktuelle Design. Mit „Oberfläche: Spieler dürfen Design wählen“ kommt die Spielerwahl zurück; gespeicherte Wahlen bleiben erhalten.
- Geändert: /settings, /rechte, /balance, die Testcheckliste, die Handy-Oberkante bei Anruf/Nachricht, die Rennanzeige und die Handy-App Gruppen haben im alten Design jetzt den Look der alten Fenster (vorher nur neuer Look).

## 15.12.2026 – Spawn-Fix, Admin-Nametags, Streifen SAPD↔Army, Aktivität/Protokoll für Gangs und Firmen

- Behoben: Neu erstellte Charaktere spawnten unsichtbar und waren für andere nicht anvisierbar oder schlagbar (Login-Bildschirm blendete den Ped aus; bei Neuanlage ohne Vorschau wurde er nie wieder eingeblendet). Jetzt nach jedem Charakterladen sichtbar.
- Neu/behoben: Im Admindienst (und mit F7-Namen) stehen über Spielern wieder Name, Spielername, Charakter-ID, Lebens- und Rüstungsbalken (wie im Bestand, nur Spieler mit Rang ≤ eigenem). Spieler sehen über Admins im Dienst „Admindienst“ (nicht bei /spy).
- Behoben: Fehlermeldung „scrollHeight“ beim Öffnen der Nachrichten-App im Handy.
- Neu: Bei aktiver Army-Streifendienst-Freigabe zeigt der Streifen-Reiter im SAPD-Laptop auch die Army-Streifen und im Army-Laptop die SAPD-Streifen – farbig gekennzeichnet mit Legende, nur zur Ansicht; endet die Freigabe, verschwinden sie sofort.
- Behoben: Army-Laptop – nicht geschlossenes Wurzelelement in der Vorlage.
- Neu: Gangs (Darknet-App) und Unternehmen haben je Mitglied den Knopf „Aktivität“ (Online-Zeit heute/Woche/letzte Woche/Monat + Verlauf; jeder sieht seine eigene, die Leitung alle) und „Protokoll“ für die Leitung (Gang ab Rang 10, Firmenbesitzer): Mitglieder, Kasse, Lager-Entnahmen, Kämpfe, Schutzgeld, Preise, Käufe, Verleih, Geldwäsche; 30 Tage.
- Neu: Im Dienstprotokoll der Staatsfraktionen erscheinen auch Fraktionsbank-Ein-/Auszahlungen und Lager-Entnahmen.
- Behoben: Im Verwalten-Fenster der Darknet-App fehlten Einzelrechte und IslaPic-Zugriff.

## 15.12.2026 – Funk-Brücke, Log-Tabelle, PDM und Villen

- Behoben: Funk und Telefon-Sprache gingen auf dem VPS nicht („No such export … in resource pma-voice“). IslandV läuft mit der Node-22-Laufzeit; Exporte von pma-voice (Lua) kamen dort nicht an. Die Anbindung läuft jetzt über lokale Server-Events (pma-voice IslandV-Patch 8), die Kanalprüfung macht pma selbst. Startlog zeigt „pma-voice Brücke aktiv“.
- Behoben: Ein-/Aussteige-Log schrieb in `log_vehicleEnterExit` – die Tabelle heißt `log_vehicleenterexit`; unter Linux unterscheidet MariaDB die Schreibweise (ER_NO_SUCH_TABLE). Ebenso `log_breakLock` → `log_breaklock` (Szenario). Neuer Test prüft alle Tabellennamen gegen das Schema.
- Behoben: Premium Deluxe Motorsport hat wieder seine Inneneinrichtung (IPL shr_int + reh_simeonfix, Entity-Set csr_beforeMission; Quelle bob74_ipl).
- Behoben: Vinewood Residence und Richman Villa („A Safehouse in the Hills“) werden wie das Tongva-Anwesen beim Start geladen – kein Durchfallen mehr. Neu: `/mapdiag mansions an|aus`, `/mapdiag pdm [an|aus]`.

## 14.12.2026 – Welle 5: Dienstprotokoll, Bild-Upload, Checkliste mit Automatik

- Neu: Fraktions-Laptops (SAPD, FIB, Army, LSMC, Regierung, Fahrschule): Reiter „Dienstzeiten“ ersetzt durch die Knöpfe „Dienstzeiten“ (eigene immer, fremde ab Rang 10) und „Protokoll“ (ab Rang 10) je Mitglied in der Verwaltung.
- Neu: Dienstprotokoll (30 Tage): Dienst an/aus, Notrufe, Akten/Strafen, Streifen, Einsatz, Rundmeldungen, Haftbefehle, Häftlinge, Kaution, Durchsuchungsbeschlüsse, Suspendierung, Leitstelle, Streifenfreigabe, Kennzeichen, Scheine, Ränge/Einstellen/Entlassen. Keine Akten-Notizen, keine Decknamen. Einstellungen dutyTime.viewOthersMinRank, serviceLog.minRank, serviceLog.retentionDays.
- Behoben: Kachel „Army-Streifendienst“ (SAPD/FIB/Army) lief aus dem Rahmen – jetzt so hoch wie DEFCON/Leitstelle, Status farbig, Details im Tooltip.
- Neu: Tablet/Laptop wird leicht durchsichtig, solange die Maus außerhalb ist.
- Neu: IslaPic – eigene Fotos vom PC für Beiträge und Profilbild (Foto wählen oder Strg+V). Bilder werden verkleinert, GPS- und andere eingebettete Daten entfernt; die feste Bildauswahl bleibt. Team: „Foto löschen“ bzw. /bildloeschen <Bild-ID> <Grund>. Braucht die Daten-Ressource islandv_uploads und eine https-Adresse (siehe docs/specs/UPLOAD-bilder.md).
- Neu: Ab Rang 10 können SAPD, FIB, Regierung und Army die DEFCON-Stufe in der Übersicht ihres Laptops ausrufen (Knöpfe 1–5, mit Bestätigung); offene Laptops zeigen die neue Stufe sofort. /defcon gilt jetzt ebenso ab Rang 10 (vorher 11) und nicht für Suspendierte. Dieselbe Stufe erneut → nur Hinweis statt Durchsage. Eintrag im Dienstprotokoll.
- Neu: IslaPic-Profilsuche; automatische Konten für jede Fraktion, Gang und jedes Unternehmen mit „Konto wechseln“ (Fraktion ab Rang 12 bzw. Firmeninhaber, Vergabe in der Verwaltung, Verfall bei Austritt/Rangverlust); wer als Konto postet, wird intern festgehalten. Firma schließen löst ihr Konto auf.
- Neu: Die Anwaltszulassung steht bei den Lizenzen – Lizenzen-Dokument („Anwalt: Gültig bis …/unbefristet“), Polizei-/Justiz-Akte und Mandantenakte. Der Anwaltsausweis bleibt.
- Neu (Testserver): Gefährliche Admin-Befehle (/ban, /recreatechar, /reviveall, /givepayday, /giveitem, /rechte, /settings, /wartung, /restart u. a.) sind in der Checkliste nicht per Knopf ausführbar (im Chat weiter normal).
- Behoben: Im Lizenzen-Dokument saß die Fußzeile seit dem Jagdschein falsch verschachtelt.
- Neu (Testserver): Testcheckliste – Befehle per Knopf ausführen (gleiche Rechte wie getippt, zweiter Klick), „automatisch erkannt“ bei markierten Punkten (Hinweis, keine Abnahme), bis zu 3 Punkte im HUD anpinnen.

## 14.12.2026 – Welle 4: Team-Mute, Army-Streifendienst, Heat, Ziele, Tausch und mehr

**Team und Rechte**
- /rechte: Je Recht wird nur noch ein Mindestrang gewählt – alle höheren Adminränge haben es automatisch; „Niemand“ = nur Projektleiter. Bisherige Einstellungen übernommen (niedrigster Rang mit dem Recht).
- Neu: /vmute, /vunmute, /vmutes – Team-Mute auf Zeit (bleibt nach Relog/Charakterwechsel, HUD „Vom Team stummgeschaltet (noch X min)“, nicht per F1 aufhebbar, Admin-Log). Recht im /rechte-Panel.
- Neu: Wartungsmodus /wartung, Datenkonsistenz-Check /konsistenz (nachts, Bereinigung nur mit Code und Sicherung), Itemfluss im Support-Laptop, Dupe-Frühwarnung im Tagesbericht, optionaler Heartbeat (islandv_heartbeat_url).

**Staat**
- Neu: Army-Streifendienst-Freigabe – DEFCON 1–3 erteilt sie automatisch, DEFCON 4/5 entzieht sie; SAPD/FIB ab Rang 8 im Dienst können sie im Laptop erteilen/entziehen. Die Army-App zeigt, ob und von wem. Mit Freigabe bekommt die Army im Dienst Notrufe und Meldungen des PD und kann PD-Notrufe annehmen.
- Neu: FIB-Aufgaben (Drogen-/Waffen-Tipps, Geldwäsche-Verdacht, Hehlerei, Schmuggel) gehen zuerst ans FIB; sind weniger als 2 FIB im Dienst, zusätzlich an SAPD und (mit Freigabe) Army.
- Geändert: Die DEFCON-Stufe bleibt nach einem Neustart erhalten.
- Neu: Einbruch, Ladenraub, Schmuggel, Geldwäsche, Wilderei und Hehler-Verkäufe erzeugen Heat; Tipps nennen die Art („Hinweis auf Hehlerei“, „Einbruchsserie“ …), nie Namen. SAPD/FIB ab Rang 5 können einen Hehler bei aktivem Hinweis mit F10 hochnehmen (6 h zu, danach ggf. Umzug).

**Spieler**
- Neu: Tages- und Wochenziele in der Profil-App (/ziele) mit Erfahrung und Erfolgen; Gemeinschaftsziel der Woche mit Top 10 – erreicht, startet automatisch ein Doppel-Payday.
- Neu: Kontoauszug der letzten 30 Tage im Handy-Banking und am Geldautomaten.
- Neu: Sicherer Tausch Zug um Zug (/tausch oder X-Menü „Tauschen“) – alles oder nichts, angebotene Items gesperrt.
- Neu: Firma schließen zahlt die Kasse an den Inhaber und überträgt die Firmenfahrzeuge.
- Neu: /umkleide im eigenen Haus/Keller; Hausbesichtigung freier Häuser (2 min, direkt kaufen); Berufserfahrung für Trucker, Lieferfahrer und Bus (bis Stufe 5, bis +8 % Lohn).

**Technik und Behebungen**
- Technik: Die Spieloberfläche wird jetzt mit Vite und Vue 2.7 statt vue-cli/webpack 4 gebaut (Vue-3-Migration Schritt 1) – kein OpenSSL-Legacy-Workaround mehr. Aussehen unverändert bis auf den Todesbildschirm: Titel und Ladelinie pulsieren jetzt wie im Quelltext vorgesehen (vorher vom alten Build entfernt). CSS vorübergehend 2,2 statt 1,8 MB (Zusammenführung aus). Nicht ingame getestet.
- Behoben: Zwei Tests scheiterten nur auf dem VPS (Mietwagen-Takt zeitabhängig, Löschtabellen-Prüfung brauchte das lokale Basisschema) und blockierten das Update.
- Intern: Vue-3-Migration Schritt 0 – Oberfläche in Vue 2.6 vorbereitet (App als Options-Objekt, Fenster-Register meldet für Vue 2 und 3 ab, v-if/v-for entflochten in Kleidungswechsel/Akte/Inventar, Bildpfade statisch, emits deklariert); keine sichtbare Änderung, CSS gleich.
- Behoben: `setr voice_defaultCycle ""`/`voice_defaultRadio ""` scheiterten in der server.cfg („Argument count mismatch“) – jetzt `none` (pma-Patch 7, keine F11-/Links-Alt-Belegung).
- Voice: pma-voice gepatcht – Stimmen gehen nur noch an die Spieler, die sie hören sollen; Mithören über Kanäle ist geschlossen; Kanalwechsel nur durch den Server (Versuche → Anti-Cheat).
- Symbole werden beim Bauen auf Anzeigegröße verkleinert: Download ca. 35 MB kleiner (Oberfläche 53 → 18 MB).
- Behoben: Der UI-Build brach seit dem 14.12. ab, weil der Theme-Generator eine Stil-Einbindung stehen ließ (Generator bereinigt das jetzt selbst).
- Behoben: Mitglied aus Firma entfernen (Laptop) scheiterte am Datenbank-Fremdschlüssel; Hehler-Rückfall zahlt Schwarzgeld statt Bankgeld.

## 14.12.2026 – Prüfrunde 2: Performance und Fehler

**Performance**
- Neustart speichert Spieler parallel (max. 8, Frist 60 s), Fahrzeuge parallel (max. 4, Frist 30 s); bei DB-Ausfall kein minutenlanges Hängen, nicht gespeicherte Charaktere werden geloggt.
- Waffen/Munition: nur geänderte Einträge als ein Upsert; 10-s-Speicherlauf mit 6 Charakteren parallel.
- Fahrzeuge beim Start in Blöcken à 200 geladen, Details 8 parallel.
- Dauerfunk meldet nur noch bei Zustandswechsel (vorher alle 5 s an den ganzen Kanal).
- Client: Fahrzeug-State-Bags je Schlüssel, Motorzustand gecacht, Blitzer in JS (250 ms, ab 90 km/h 100 ms).
- Szenario-Cap-Anzeige nur bei Änderung; IslaPic-Feed mit Index (V084), Like-Erfolge gebündelt (≤ 30 s); /befehle-Katalog gecacht; Ranglisten Single-Flight.
- Gesamt-Ratenlimit je Spieler (60/s, Spitze 120; verwerfen + Log, kein Kick); minütliche Serveraufgaben zeitlich versetzt.

**Fehler behoben**
- Export-Händler: Verkauf erst bei leerem Kofferraum/Handschuhfach/Camper-Lager, Auszahlung erst nach vollständiger Löschung; Fraktionsfahrzeuge werden vollständig gelöscht (gemeinsame Routine `vehicles/delete-records.ts`).
- Rucksack-Übergabe an jemanden mit anderem Rucksack wird abgelehnt (vorher steckte er im Rucksack fest).
- Zigarette nach dem Essen verkürzt die Hungerpause nicht mehr (Fehler aus dem Original).
- Hehler: Ausloggen während eines Verkaufs verliert weder Ware noch Erlös.
- Fehlermeldungen werden auch im Textlog geschwärzt (kein Webhook-Token mehr im txAdmin-Log).
- Server-Update: neuer Stand wird vorbereitet und in einem Schritt umgeschaltet (`live/[islandv]` → `releases/…`, vorheriger Stand bleibt als Rückfall); Netzstörungen erst nach 15 min erneut.

## 14.12.2026 – Voice, Befehle, Saison, Wertsachen, Performance

**Voice (pma-voice, ADR-005 umgesetzt)**
- Sprachchat läuft jetzt über pma-voice: Reichweiten (3/9/27/63 m), Ring, Funk, Telefon, Gruppenanruf und Lautsprecher wie gewohnt, technisch stabiler; Funk- und Telefon-Effekt (Rauschen/Bandpass).
- Neu: Mikrofon stummschalten mit F1 oder `/mute` (serverseitig erzwungen, auch Funk und Telefon); das HUD zeigt ein durchgestrichenes Mikrofon und „Stumm“. Endet beim Relog.
- Neu: Handy → Einstellungen: Funk- und Telefon-Effekt (an/aus, leicht/normal/stark) und Lautstärke.
- Funk-Push-to-Talk sendet jetzt direkt, ohne zusätzlich die Sprechtaste zu halten.
- **server.cfg:** `ensure pma-voice` vor `islandv` und neue `voice_*`-Zeilen (siehe docs/specs/VOICE-pma.md).

**Befehle**
- Neu: `/befehle` öffnet ein Fenster mit allen Befehlen, die du gerade nutzen darfst – scrollbare Liste, Gruppen links, Filter oben; Klick schreibt den Befehl in den Chat. Teamränge und Zusatzrollen wirken sofort.
- Adminbefehle verraten Spielern ohne Berechtigung keine Syntax mehr.

**Szenarien**
- Wer ein Szenario gewinnt, entscheidet das Gefecht: Es zählen nur Beteiligte (wer die Gegenseite trifft oder von ihr getroffen wird); Sieger ist die Seite mit mehr lebenden Beteiligten im Umkreis. Ohne Gefecht wird nicht gewertet (einstellbar). DOJ/Regierung zählen nur im Spezialdienst. Deutliche Siege können per /settings stärker gewichtet werden (Standard aus). `/szenariocap` zeigt die letzten 5 Szenarien.

**Saison, Untergrund**
- Saison-Wertung für Rennen (Punkte je Strecke) und Wettbewerbe über die Kalender-Saison, automatische Auswertung am Saisonende, „Letzte Saison“ in den Apps, `/saison`.
- Einbruchsbeute: Halskette, Ring, Armbanduhr, Luxusuhr. Geheimer Hehler für alle (Schwarzgeld, Tageslimit, `/hehleradmin`); Gang-Hehler „Goldhandel“ kauft auch Schmuck/Uhren.
- Neue Erfolge in „Untergrund“ für Einbruch, Schmuggel und Geldwäsche.

**Performance und Betrieb**
- Payday-, Knast- und Komazeit laufen auch unter Last in echter Zeit; ein hängender Spieler bremst die anderen nicht mehr.
- Oberfläche: 12 große Bilder als WebP (12,5 → 2,4 MB), Schriften nur woff2/woff (−2,7 MB), doppelte CSS-Regeln zusammengefasst (2,16 → 1,81 MB, Gleichheit maschinell bewiesen), Funk-Symbol lokal, kein externer CDN-Link mehr.
- Updates gehen auf dem Server nur live, wenn Typprüfung, alle Tests, Build und Smoke-Test bestehen (Notschalter `~/fivem/.skip-tests`).
- Intern: Serverstart über ein zentrales Modul-Manifest (`src/server/modules.ts`, ADR-037) statt Handliste in `main.ts`; Reihenfolge und Fehlerverhalten gleich, Tests melden vergessene Systeme oder veränderte Startreihenfolge.
- Serverprotokoll optional als JSON (`islandv_log_format`), Event-Fehler mit Spieler/Charakter, langsame Handler (> 200 ms) werden gemeldet, Geheimnisse geschwärzt.

## 14.12.2026 – Performance- und Fehlerprüfung der neuen Systeme

Berichte: `docs/reviews/2026-12-14-performance.md`, `docs/reviews/2026-12-14-architektur.md`.

**Performance**
- E-Mails: Index auf `character_emails` (V077); die Ungelesen-Erinnerung fragt alle Spieler mit einer Abfrage statt einzeln ab. Text und Takt gleich.
- Leitstelle: Fahrzeugblips je Fraktion einmal berechnet und nur bei Änderung gesendet, 4× pro Sekunde (einstellbar: /settings „Leitstelle: Fahrzeugblips aktualisieren alle (ms)“, 100–500).
- Client: Unsichtbarkeit und Tragen werden über State-Bag-Änderungen statt jeden Frame gelesen; Tacho höchstens 10× pro Sekunde an die Oberfläche.
- Kleidungsläden laden beim Start schneller; Tagesbonus speichert mit einer gemeinsamen Anweisung; Tastendruck-Protokoll wird gesammelt alle 10 s geschrieben (Zeitpunkt bleibt exakt).
- UI-Build räumt auch alte Bilder und Schriften auf.

**Fehler behoben (Systeme vom 13.12.)**
- Kaution gilt nur noch für die Haft, für die sie festgesetzt wurde (V078); alte Kautionen verfallen bei Entlassung oder neuer Einweisung.
- Szenario: Selbstabbruch ohne Staat in der Nähe zählt nicht mehr als Staatssieg für das Cap; nach Abbruch kurze Sperre (`szenario.abortCooldownMinutes`, Standard 10).
- Kalender: Ohne Effekt-Recht lassen sich Zeiten/Wiederholung von Effekt-Terminen (2×-Payday, Event-Modus) nicht mehr ändern.
- Kaution: Ein weggeklicktes Zahlungsfenster sperrt eine fremde Kaution höchstens 2 Minuten; der Häftling kann immer zahlen. Zahlung während des Logins geht nicht mehr verloren.
- Beamte mit Durchsuchungsbeschluss kommen nach Ablauf des Beschlusses aus Haus/Lager wieder heraus.
- Großer Wirtschafts-Tagesbericht wird für Discord auf mehrere Nachrichten verteilt.
- Schmuggel: Teleport lässt die Lieferung platzen (Anti-Cheat-Log, V079, kein Strike); als Strecke zählt nur echte Annäherung ans Ziel; weitergegebene Zweitkiste lässt die Lieferung scheitern; Kisten verschwinden auch nach schnellem Neu-Einloggen.
- Schmuggel- und Einbruchsbeute betragsgenau (volle 100-$-Bündel Schwarzgeld, Rest bar).
- Wartung: Mechaniker-Anteil wird auch offline aufs Bankkonto gutgeschrieben.
- Auftragsbrett: kein Streitfall ohne Auftragnehmer mehr bei gleichzeitigem Zurückgeben/Ablauf.
- Jagd: Wilderei zählt nicht mehr für die Jagd-Wertung.
- Dietrich vor einer Haustür bricht ein Auto in Reichweite auf, wenn ein Einbruch dort nicht möglich ist.
- Erfolge: Fortschritt beim Ein-/Ausloggen geht nicht mehr verloren; `/turnier ende` wartet auf die Wochenabrechnung.

**Projekt**
- Migrationstest leitet die Versionsliste selbst ab; `.gitignore` schließt lokale Bundles, `.vitest/` und `update.ps1` aus.

## 13.12.2026 – Neue Systeme Welle 3: Erfolge

- **Erfolge erweitert:** 33 neue Erfolge für Rennen, Angel- und Jagd-Wettbewerbe, die Jagd, Mechaniker-Wartungen, Dienststunden, IslaPic und das Auftragsbrett, mit den neuen Kategorien Sport, Gemeinschaft und Untergrund. Weiterhin ohne Geld- oder Item-Belohnung.
- **Saison:** Die Profil-App zeigt während einer Saison eigene Saison-Ziele.
- **IslaPic:** Im Profil siehst du, wie viele Erfolge jemand hat und welche zuletzt dazukamen – abschaltbar unter „Erfolge öffentlich zeigen“.

## 13.12.2026 – Neue Systeme Welle 2

- **Auftragsbrett (neue Tablet-App):** Aufträge anonym unter einem Decknamen einstellen und annehmen (Gangs/Mafia, Zivilisten per Einstellung). Die Belohnung wird beim Einstellen sicher hinterlegt und erst ausgezahlt, wenn der Auftraggeber die Erledigung bestätigt (5 % Gebühr). Zurückziehen ohne Auftragnehmer erstattet voll; bei Streit entscheidet das Team; unpassende Aufträge lassen sich melden.
- **Hauseinbruch:** Mit dem Dietrich in Häuser, deren Bewohner offline sind, oder in leere Häuser einbrechen. Stiller Alarm an die Polizei, im Haus an mehreren Stellen nach Beute suchen (Rohstoffe, selten Wertsachen, mit Chance Schwarzgeld). Das Hauslager der Bewohner bleibt tabu, der Eigentümer bekommt nur eine Mail.
- **Schwarzgeld und Geldwäsche:** Schwarzgeld als Item (Bündel à 100 $). Waschen über eine dafür freigeschaltete Firma (Geld aufs Firmenkonto) oder bei einem Geldwäscher (Abholung nach Wartezeit), mit Gebühr, Tageslimit und kleinem Risiko einer FIB-Meldung (`/waschen`). Bestehende Auszahlungen (Drogen, Ladenraub, Schutzgeld) bleiben normales Geld, umschaltbar in /settings.
- **Schmuggel:** Mit `/schmuggel` eine Kiste holen und per Boot oder Heli/Flugzeug zum Ziel bringen. Das Army-Radar ortet Schmuggler in Küsten- und Luftraumzonen – tief fliegen macht unsichtbar. Belohnung als Schwarzgeld.
- **Rennstrecken:** Am Startpunkt (Blip) mit dem eigenen Fahrzeug E → Zeitfahren, kein Startgeld; Gruppenrennen mit Lobby (bis 8 Fahrer). Handy-App „Rennen“ mit Top 10 gesamt/Woche und eigener Bestzeit, kleines Renn-HUD. Das Team legt Strecken mit `/strecke` im Spiel an.
- **Angel- und Jagdwettbewerbe:** Jeder Fisch hat ein Gewicht, jedes Tier gibt Jagdpunkte. Handy-App „Wettbewerbe“ mit Wochen-, Saison- und Allzeit-Ranglisten; Wochensieger bekommen automatisch Geld (auch offline). Das Team kann Turniere starten (`/turnier`).
- **IslaPic (neue Tablet-App):** Profil mit @Namen, Beiträge mit Text, Bild aus einer Auswahl und Ort, Likes, Kommentare, Folgen, Benachrichtigungen; Melden an das Team, Team kann löschen und sperren.
- **Fahrzeugwartung:** Ölwechsel alle 2.000 km und Reifen alle 5.000 km. Überfällig: Hinweis im Fahrzeug-HUD und etwas mehr Spritverbrauch – kaputt geht nichts. Mechaniker machen es als Auftrag (Halter zahlt, Mechaniker und Werkstattfirma bekommen Anteile), sonst Selbstbedienung an Tankstellen/Werkstätten. X-Menü „Wartung“ und „Info“ zeigen Kilometer- und Wartungsstand.

## 13.12.2026 – Neue Systeme Welle 1

- **Dienstzeiten:** SAMD, SAPD, FIB, DMV, DOJ/GOV und Army erfassen ihre Dienstzeit automatisch. Im Laptop zeigt der Reiter „Dienstzeiten“ die eigenen Stunden (diese Woche, letzte Woche, Monat). Die Leitung (ab Rang 10) sieht alle Mitglieder sortierbar mit den letzten Dienstabschnitten. Längeres Stillstehen (Standard 15 min) zählt nicht. Wochen-Mindeststunden je Fraktion einstellbar – darunter wird rot angezeigt, keine Strafe.
- **Justiz (neue Laptop-App „Justiz“):** Liste aller zugelassenen Anwälte mit Telefonnummer, offene Kautionen, Durchsuchungsbeschlüsse.
  - **Kaution:** Das DOJ setzt für Häftlinge eine Kaution fest; jeder kann sie im Laptop bezahlen, Häftlinge selbst mit `/kaution`. Danach sofort frei.
  - **Anwälte:** Das DOJ erteilt Anwaltszulassungen (auch an Zivilisten). Anwälte zeigen ihren Anwaltsausweis und sehen nach Zustimmung die Akte ihrer Mandanten.
  - **Durchsuchungsbeschluss:** SAPD/FIB beantragen ihn für Häuser, Fahrzeuge oder Lagerhallen, das DOJ genehmigt. Mit Beschluss dürfen Beamte im Dienst abgeschlossene Häuser und Hallen betreten, das Hauslager öffnen und mit `/beschluss` Fahrzeuge öffnen. Alles wird protokolliert, der Eigentümer bekommt eine Mail. Ohne Beschluss bleibt alles wie bisher.
- **Kalender (neue Handy-App):** Saison und alle Termine der Woche – Team-Events, Lotto-Ziehungen, Feiertagsaktionen – mit eigener Erinnerung. Events werden beim Start angekündigt, am Ort erscheint ein Kartensymbol, „Route setzen“ führt hin. Das Team kann zu Terminen Doppel-Payday, Bonus auf Nebenjob-Lohn oder den Halloween-Modus schalten (größter Bonus gilt, nie addiert). `/kalender` zeigt die nächsten Termine.
- **Support:** Tickets zeigen dem Team automatisch Ort, Fahrzeug, Zustand, letzte Todesursache und Spieler in der Nähe – weniger Rückfragen.
- **Betrieb:** Fehler in Oberfläche und Spiel-Skripten werden automatisch und anonymisiert an das Team gemeldet (`/fehler`). Täglicher Wirtschaftsbericht für die Projektleitung (Discord 06:00, ingame `/wirtschaft`).

## 13.12.2026 – Wünsche Runde 8

- **Szenarien – dynamisches Cap:** Die Personenzahl je Seite ist jetzt begrenzt (Standard Staat 10 / Angreifer 10, in /settings → Szenarien). Verliert der Staat öfter gegen eine Fraktion, darf er bei deren nächsten Überfällen mit mehr Leuten kommen; gewinnt der Staat öfter, darf die Fraktion mehr mitbringen (Bilanz der letzten 5 Überfälle dieser Fraktion, +1 je Überhang, höchstens +5). Tresor aufgebrochen = Sieg Angreifer, Abbruch (Tod, Fesseln, E, Disconnect des Starters) = Sieg Staat.
- **Szenarien – Anzeige:** Die Cap-Anzeige zeigt „anwesend/erlaubt“, über der Grenze rot. Beim Start erfahren Angreifer und Staat die geltenden Grenzen. Der Staat sieht „Angreifer“, die Angreifer ihren Fraktionsnamen (umstellbar). Wer länger als 30 s über der Grenze liegt, bekommt einen Hinweis, das Team wird informiert – keine automatische Strafe.
- **Team:** `/szenariocap` (ab Rang 3) zeigt Bilanz und aktuelle Caps je Fraktion; `/szenariocap reset <Fraktions-ID>` (Projektleitung) setzt die Bilanz zurück (wird protokolliert).
- **Geldautomat:** Der nächstgelegene Geldautomat erscheint als grüner $-Blip auf der Karte; fährt man woanders hin, springt er zum dann nächsten (ein Blip). Ausblendbar im Handy unter Einstellungen → Blips → „Nächster Geldautomat“, serverweit in /settings → Wirtschaft.
- **Betrieb:** Notfallplan für den Ausfall des Betreiber-PCs (`deploy/server/NOTFALLPLAN.md`).

## 13.12.2026 – Gesamtprüfung aller Systeme

Sieben Bereiche wurden auf Fehler geprüft (Laptop, Fraktionen, Wirtschaft/Häuser, Fahrzeuge/Inventar, Admin/Login/Kern, Charakter/Welt/Tod, Client/Oberfläche). Kein Geld- oder Item-Dupe gefunden; folgende Fehler sind behoben:

- **FIB Gesucht (Wunsch):** Kein „Orten“-Knopf und keine „HE“-Angabe mehr je Zeile. Klick auf die Zeile öffnet die Akte, das Ortungsfeld oben bleibt, ein aktiver Haftbefehl wird weiter genannt.
- **Gefängnis:** Eingesperrte konnten in seltenen Fällen sofort wieder aus der Zelle kommen.
- **Fraktionen:** Zwei gleichzeitig angenommene Einladungen trugen in zwei Fraktionen ein. Leitung außer Dienst oder suspendiert konnte über den Laptop weiter einladen, kündigen, befördern, Rechte, Dienstnummern, Zivildienst und Suspendierungen verwalten – das geht jetzt nur im Dienst und nicht suspendiert (Gangs/Darknet ohne Dienstpflicht). Mitgliederliste und Rang aktualisieren sich nach Kick/Rangänderung sofort mit dem Serverstand. „Einheiten anfordern“ erreicht Spezialkräfte mit Codename. FIB Rang 9 sieht in fremden Apps keinen leeren Übersicht-Reiter mehr (ab Rang 10 wie serverseitig). Gesucht-Liste und Streifen-Updates nur noch im Dienst. „Suspendierung aufheben“/`/unsuspend` bei nicht Suspendierten schreibt keine Einträge und Mails mehr. Leitstellen-Freigabe nennt die richtige Nummer. Gang-Lagerausbau nicht mehr doppelt auslösbar. Heat geht nach einem Datenbankfehler nicht mehr verloren.
- **Admin:** `/dienst`, `/specialdienst` und `/sf` verdoppeln keine Waffensätze mehr. `/settv`, `/setfs`, `/remfs`, `/dienst`, `/specialdienst` und `/sf` stehen im Admin-Log. `/sa` nimmt nur Level 0–8 und meldet, wenn nichts geändert wurde.
- **Anti-Cheat:** Gefälschte Client-Meldungen lösen keine Serie von Strafen, Team-Meldungen und Discord-Posts mehr aus (je Art höchstens eine Meldung in 30 s, keine zweite Strafe innerhalb 15 min bzw. während eines laufenden Prisons).
- **Backup:** Auf dem Linux-Server klappen Komprimieren, Aufräumen alter Sicherungen und das Erkennen der letzten Sicherung trotz FXServer-Sandbox. Eine abgebrochene Sicherung bleibt nicht mehr als halbe Datei liegen.
- **Login:** Bei einem Serverfehler beim Anmelden wird man mit Meldung getrennt statt 5 Minuten festzuhängen; Login-Knöpfe sind nach 30 s ohne Antwort wieder frei. Eine Rockstar-Lizenz kann nicht mehr an zwei Accounts hängen. Nach dem 3. falschen Passwort wird nichts mehr geprüft.
- **Charakter:** Kann ein neuer Charakter nicht geladen werden, erscheint wieder die Auswahl. Beim Ausloggen wird das Speichern bei einer kurzen Datenbankstörung bis zu zweimal wiederholt.
- **Halloween:** Bei aktivem Halloween-Event funktionierten viele E-Interaktionen nicht (Händler, Lotto-Stand, Casino, Rathaus).
- **Hausgarage:** Nach Hausverkauf, Verkauf an den Staat oder Verstaatlichung stehen Autos Haushaltsfremder jetzt in der nächsten öffentlichen Garage. Aus der Hausgarage ausparken dürfen Haushaltsmitglieder (Eigentümer, Hausschlüssel) sowie wer Schlüssel/Fraktions- oder Firmenrecht am Auto hat – der neue Besitzer kann die Autos des Vorbesitzers nicht mehr mitnehmen. „Garage voll“ beim Zurückparken des eigenen Autos ist behoben, gleichzeitiges Einparken überschreitet das Limit nicht mehr.
- **Läden:** Bei einem Datenbankfehler konnte man Ware behalten und Geld zurückbekommen. Wer vor dem Bezahlen weggeht oder zu Ladenschluss zahlt, bekommt das Geld zurück.
- **Lotterie:** Ein schon belegter Ziehungstermin ließ die Lotterie hängen.
- **Überweisungen:** An Spieler, die sich gerade ausloggen, werden Überweisungen abgelehnt statt verloren zu gehen.
- **Fahrzeuge/Inventar:** Handschuhfach zeigt die eingestellte Tragkraft statt fest 3 kg. Ein abgebrochener Kurzschlussversuch ließ das Auto als gestohlen gelten. Waffe einpacken/fallen lassen während des Munitionsladens vernichtete die Packungen. Ein Rucksack ließ sich in sich selbst legen.
- **Tod/Interaktion:** Ein toter oder gefesselter Medic konnte behandeln. Fesseln, Durchsuchen und Behandeln wirkten über Dimensionen hinweg (z. B. zwei Häuser mit gleichem Interior). Ausloggen in der Paintball-Arena setzte beim nächsten Login in die Arena.
- **Maus/Fenster:** Nach dem Bezahlen von Tickets oder wenn der Server ein Fenster schloss, blieb die Maus aktiv und man konnte sich nicht bewegen. Der erste F6-Druck war wirkungslos.
- **Testcheckliste:** Live-Änderungen gingen an Spieler ohne offenes Fenster; gleichzeitiges Neu laden und Speichern konnte eine Änderung verlieren.

## 13.12.2026 – Wünsche Runde 7

- **Charakteranlage:** Neue Charaktere bekommen ein Smartphone als Startitem (änderbar in /settings).
- **Lotto:** Lose gibt es nur noch am Lotto-Stand am Würfelpark (NPC mit Blip „Lotto-Annahme Würfelpark“), von der ersten Erinnerung bis zur Ziehung (Standard 19:00–20:00), bezahlt wird bar oder mit Karte. Rathaus und Handy-App verkaufen keine Lose mehr; die App zeigt Jackpot, Termin, eigene Lose und den Verkaufshinweis. Bestehende Lose bleiben gültig.
- **/settings:** Die Kategorienliste scrollt im Fenster und ragt nicht mehr heraus.
- **Account:** Anmeldung ohne Passwort über Rockstar-Lizenz und Discord. Discord muss in FiveM verknüpft sein. Neue Spieler legen beim ersten Verbinden einen Account mit ihrem Discord-Namen an, dafür ist die Mitgliedschaft im IslandV-Discord Pflicht. Alte Accounts werden einmalig mit Name und altem Passwort verknüpft. Gleiche Geräte-Kennungen melden einen Hinweis ans Team, es gibt keine Sperre. Bans gelten auch über die Discord-ID.
- **Account-Name:** Der Accountname folgt jetzt dem Discord-Namen. Ändert jemand seinen Namen in Discord, wird der Accountname beim nächsten Login angepasst (ist der Name vergeben, mit angehängter Zahl). Das gilt auch für alte RageMP-Accounts mit verknüpftem Discord. Ist Discord gerade nicht erreichbar, bleibt der alte Name und der Login läuft normal. Abschaltbar in /settings (Server → „Accountname beim Login an den Discord-Namen angleichen“).
- **Steam:** Steam bleibt freiwillig. Wer mit Steam verbindet, bekommt die Steam-ID mit dem Account gespeichert: Bans gelten dann auch über die Steam-ID, und taucht dieselbe Steam-ID bei einem anderen Account auf, bekommt das Team einmalig einen Multiaccount-Hinweis (keine Sperre).
- **Testserver:** `/checkliste` öffnet die Testcheckliste im Spiel. Bereiche lassen sich einklappen, es gibt Suche und Filter, und je Punkt „ok“ oder „Fehler“ mit Notiz. Alle Tester sehen denselben Stand mit Name und Uhrzeit. „Ergebnisse kopieren“ legt alles in die Zwischenablage. Nur auf dem Testserver verfügbar.
- **Laptop:** GOV sieht die GOV-App und die Army die Army-App jetzt in jedem Rang (vorher erst ab Rang 12). Leitungsknöpfe (Rang, Kick, Rechte) bleiben der Leitung vorbehalten; Unit-Chiefs und -Commander können so Mitglieder in ihre Unit aufnehmen.
- **Akten:** Die „Akte erlassen“-Mail kommt nur noch bei reinen Bußgeld-Paragraphen. Wird ein Eintrag mit Hafteinheiten gelöscht, gibt es keine Mail mehr (wie schon bei der Vergabe).
- **Karte:** Hang und Anwesen am früheren Devin-Weston-Anwesen (Tongva Estate) werden jetzt für alle automatisch geladen – man fällt dort nicht mehr durch.
- **Charaktere:** In der Charakterauswahl gibt es „Neuer Charakter“, solange der Account noch Plätze frei hat (Standard 1, im Support-Laptop erhöhbar). Vorname, Nachname, Geburtsdatum und Geschlecht eingeben, danach geht es direkt in die Charaktererstellung (Aussehen). Namen nur aus Buchstaben, ohne Leerzeichen, jeder Name nur einmal; Mindestalter 18 Jahre. Startgeld 2.500 $ bar und 6.500 $ auf dem Konto, Telefonnummer und Konto gibt es nach dem Aussehen. Mindest-/Höchstalter und bis zu drei Startitems sind in /settings (Kategorie „Charakter“) einstellbar.
- **Suspendierung:** Suspendiert und aufgehoben wird jetzt direkt beim Spieler: Fraktions-App → Verwaltung → „Verwalten“ → „Suspendieren“ (FIB-Leitung, in allen Staats-Apps). Das Fenster zeigt den aktuellen Stand (bis wann, von wem, Grund) und bietet Grund, Dauer in Stunden/Tagen, Schnellwahl und „unbefristet“ statt des Datumsfelds. Die Namenssuche in der FIB-Verwaltung ist entfernt; dort bleibt die Übersicht der Suspendierten mit „Aufheben“ und den letzten Vorgängen. Nach dem Speichern aktualisiert sich die Mitgliederliste der offenen App.

## 13.12.2026 – Wünsche Runde 6

- **FIB Gesucht:** Ortungsfeld wie im früheren Reiter oben, Liste darunter nach offener HE, dann Bußgeld sortiert.
- **Special Units:** Leitung (Rang 10+) kreuzt Chief(s) und Commander an; Chief kreuzt Commander an; Leitung selbst kann nicht Chief/Commander sein; Codename ändern auch Commander; Unit-Aufnahme/-Entfernung durch Leitung, Chief, Commander; Obergrenzen in /settings (Chiefs, Commander, Mitglieder – Leitung zählt nicht).
- **Fraktionen:** Mitgliederobergrenze je Staatsfraktion und gemeinsam für Gangs/Mafien in /settings (0 = unbegrenzt); Admin-/sf darf überschreiten.

## 13.12.2026 – Wünsche Runde 5

- **FIB Gesucht:** nur Online-Spieler; Knopf „Orten“ je Zeile und Namensfeld oben ersetzen den Reiter „Ortung“; Liste scrollt im Tablet.
- **Special Units:** Rang 10+ oder Unit-Chief vergibt Codenamen der eigenen Fraktion im Laptop; Präfix fest (SWAT_, HRT_, SECRSERV_, SF_); `/codename` nutzt denselben Weg.
- **Suspendierung:** E-Mail an Betroffenen und Fraktionsleitung (Grund, Dauer, Aussteller, Zeit), auch beim Aufheben; Mitgliederlisten zeigen „von X“ und Grund (nur Leitung); Grund überall Pflicht; „unbefristet“ statt 31.12.9999.

## 13.12.2026 – Wünsche Runde 4

- **FIB:** Reiter „Gesucht“ zeigt alle mit offener Haftzeit, ab 30.000 $ offenen Bußgeldern oder mit Haftbefehl – auch offline. FIB-Leitung (ab Rang 10) kann Beamte mit Grund und Dauer suspendieren; Suspendierte können nicht in den Dienst.
- **Lotto:** Ziehung täglich um 20:00, ein Los für 50.000 $; ab 19:00 alle 15 Minuten eine gelbe Erinnerung, die Auslosung wird ohne Namen angekündigt.
- **Fraktionen:** Dienstnummer und Codename werden beim Verlassen der Fraktion freigegeben; der Codename erscheint überall einheitlich.
- **Funk:** FIB etwas dunkler, GOV hellgrau, Army sandfarben.
- **Testserver:** Fast alle Aktionen gehen auch an einem selbst.
- **Behoben:** `/codename … none` löschte nicht in der Datenbank; Codename konnte doppelt vergeben werden; Abmelden vom Dienst war bei Suspendierung gesperrt; Selbst-Bann möglich.

## 13.12.2026 – Wünsche Runde 3

- **Funk-HUD:** Namen in Fraktionsfarbe; Special-Duty zeigt den Codename in Schwarz; nach dem Funken wird der Name grau und blendet aus; höchstens 5 Namen, Vielredner zuerst.
- **Kredite:** nur noch ein laufender Kredit je Person (einstellbar).
- **Einstellungen:** Viele Preise, Limits, Abklingzeiten und Anteile (Wirtschaft, Fraktionen, Fahrzeuge, Häuser, Handy, Support u. a.) sind jetzt unter `/settings` live änderbar.

## 13.12.2026 – Wünsche Runde 2

- **Voice:** Megafon reicht 63 m (war real nur 40 m). Funk-HUD zeigt Sprechernamen sofort, auch in offenen Kanälen (abschaltbar: `funk.hudNamesOpenChannels`).
- **Menüs:** NativeUI mit Pfeiltasten, Enter und ESC/Backspace bedienbar.
- **FIB HQ:** Erdgeschoss-Lobby ist wieder da.
- **Fahrzeuge:** Aufschließen hupt einmal und alle Lichter leuchten auf, Abschließen hupt zweimal mit kurzem Aufleuchten (im Auto nur Lichter).
- **Akte:** Kategorien scrollen, Knopf „Vergeben“ immer sichtbar (alle Behörden-Laptops).
- **Hauskredit:** Bei Zahlungsausfall kommt das Haus 30 Tage in die Hypothek (bewohnbar, nicht verkaufbar), Erinnerungen 14/7/3/1 Tag vorher, beim Login und Payday, rote Anzeige an der Tür, Handy-Nachricht; `/kredit auslösen`, optional automatisch. Erst danach Verstaatlichung.

## 13.12.2026 – Neue Systeme und Wünsche

- **Neu:** Kredite beim Autohaus und für Häuser (`/kredit`; bei 3 verpassten Raten Pfändung), Jagd mit Jagdschein (DMV) und Wildhändler, Erfolge in der Profil-App (`/erfolge`), Staatslotterie (Handy-App, `/lotto`, Ziehung Sonntag 20:00), Haftbefehle mit Kopfgeld (DOJ), Scheidung beim DOJ (`/scheidung`), Weazel News als Firma (Artikel-App und Werbeplätze).
- **Lifeinvader:** Kategorien, Ablaufzeit, Melden; Anzeigen überleben Neustarts.
- **Boombox** spielt echten Ton (Sender trägt die Leitung ein), **Taxameter** (`/taxameter`), **Nagelband** zerstört Reifen.
- **Marktplatz:** Klick auf die Nummer ruft an, Inserenten nur als Initialen, Gebühr immer vom Bankkonto. Telefonnummern in Laptop-Übersichten sind anklickbar.
- **Sperrzonen** am gesetzten Kartenmarker, etwas dunklere Blink-Farben.
- **Support:** Chat-Nachrichten landen im Ticket und erscheinen live im Laptop; Geldfluss-Auswertung; Moderation für Lifeinvader und Weazel.
- **Fraktionen:** Dienstnummern im Verwaltungs-Tab (ab Rang 10, keine doppelten), Türprotokoll `/tuerlog`.
- **Handy und Tablet** sind beim Öffnen in der Hand zu sehen.
- **Admin:** Bau-Befehle wirken sofort, `/buildlist`, `/buildremove`, `/buildmove`, `/mapdiag`.
- **Behoben:** Item-Händler (Fisch, Rohstoffe, Munition, Casino) führten keine Items; `/dienstnummer … none` löschte nicht; Support-Chat blieb hängen; HTML in Lifeinvader-Anzeigen.

## 13.12.2026 – Entscheidungen: Visum, Balancing, Diebstahl

- **Fraktionen:** Einladung als Rekrut ab Visum 3; Rang 1 und höher erst ab Visum 4 (Staat) bzw. 5 (Gangs/Darknet). Rekruten verdienen 90 % des Rang-1-Lohns.
- **Wirtschaft:** höchstens 2 Verarbeiter gleichzeitig; weniger Gold aus der Mine; Camper kocht nur, wenn jemand aus der Gang (bzw. der Besitzer) online ist, und nur einer je Gang; Heat-Aufschlag beim Händler nur noch für Drogen und Gold.
- **Jobs:** Busfahrer brauchen den Personenbeförderungsschein.
- **Army:** Rettungsbunker-Zugang am Fort gehört jetzt der Army.
- **Diebstahl:** Teure Autos brauchen länger zum Aufbrechen. Eigentümer und Schlüsselbesitzer bekommen sofort eine Meldung mit Wegpunkt, die Polizei einen Notruf (Modell + Kennzeichen) mit Route. Gestohlene Autos holt der Eigentümer kostenlos aus der Verwahrstelle.

## 13.12.2026 – Fehlerrunde über alle Systeme

- **Sicherheit/Dupes:** Dienstwaffen bleiben bei Suspendierung, GTF-Entzug und Kündigung nicht mehr im Zivilsatz; Munition vermehrt sich nicht mehr beim Waffen-Neuladen; Rucksack mit Inhalt lässt sich nicht mehr übergeben; Tattoo nicht mehr doppelt kaufbar; Marktplatz-Limit nicht mehr durch schnelles Klicken umgehbar.
- **Charakter:** Neue Charaktere speichern Position und Werte schon in der ersten Sitzung; Friseur schließt bei Zahlungsabbruch sauber (ohne Gratis-Frisur); Mauszeiger nach dem Spawn ausgeblendet.
- **Fraktionen:** Rekruten (Rang 0) erhalten Lohn und Ausrüstung wie Rang 1, dürfen einzahlen, aber keine Akteneinträge löschen; Einladung prüft Sperre und Level beim Annehmen; Labor-Plünderung zieht offline nicht doppelt ab; Tageslimit der Fraktionsbank auch bei Log-Fehlern.
- **Gangs:** Gebiete wechseln nur durch Kämpfe der beteiligten Gangs und nur mit Punkten; Schutzgeld geht bei Buchungsfehlern nicht verloren.
- **Jobs:** Teleport-Schutz für Trucker/Lieferfahrer/Bus; Anhänger abgeschlossen; Abladen-Marker verschwindet erst nach der Arbeitszeit.
- **Fahrzeuge:** Firmen-Mietwagen nur für den Mieter; Kaution korrekt auch bei Fehlern; gestohlene NPC-Wagen werden aufgeräumt; Eigentümer beendet Diebstahl per L.
- **Support:** Ticket-Rechte auch über alte Wege; Anfragen ohne Ticket sichtbar; kein überschriebener Chat.
- **Restprüfung:** Admin-Fahrzeuge nicht mehr doppelt bei schnellem /aveh bzw. /veh; Befreien mit Dietrich bricht ab, wenn das Ziel weggebracht wurde; Taxi-Rufe verfallen bei Kündigung/Logout; Oster- und Adventsfortschritt geht bei Ladefehlern nicht verloren bzw. doppelt; Bau-Befehle melden unbekannte IDs.
- **Sonstiges:** Paintball-Tod kurz vor Rundenende; Laufen im Kleidungsmenü; Handy-Gruppen ohne doppelten Main-Admin; Funk reagiert schneller; Tutorial überspringt keinen Schritt; fehlgeschlagene Backups werden gelöscht.

## 12.12.2026 – Neue Systeme: Jobs, Tickets, Marktplatz, Tutorial, Gebiete, Mietwagen, Diebstahl

- **Datenbank:** V041 Fort Zancudo (Türen, Umkleide, Equip, Jumppoint) → Army; V042 Primärschlüssel acp_questions/server_informations; V043 kaputte Umlaute repariert; V044 Tabellen gang_territory, support_tickets(+_messages), market_ads, business_rental_fleet, Spalte characters.tutorialStep.
- **Aufräumen:** tote Events (SaltyChat/YaCA, ungenutzte Anfrage/Antwort-Paare) entfernt.
- **Betrieb:** Log-Aufbewahrung täglich 05:00 (Admin/AC 90, Geld/Items 30, Funktions-Logs 7, Rest 1 Tag; einstellbar), Backups gzip und optional gespiegelt (`islandv_backup_copy_dir`), `/acstats`.
- **Jobs:** Trucker (Hafen LS), Lieferfahrer (La Mesa), Busfahrer (Linie 1).
- **Support:** Tickets mit Status, Zuweisung, Verlauf, internen Notizen; Spieler antworten mit `/ticket`.
- **Tablet:** Marktplatz (Kleinanzeigen, 5 aktiv, 7 Tage, 50 $ Gebühr).
- **Einsteiger:** Tutorial in 7 Schritten, `/tutorial`, einmalig 500 $.
- **Gangs:** Gebiete mit Schutzgeld, `/gebiete`, `/schutzgeld`, `/gebiet setzen` (Admin).
- **Fahrzeuge:** Mietwagen am LSIA, `/firmenverleih`; Diebstahl mit Dietrich, Hehler Rogers Salvage.

## 12.12.2026 – Offene Punkte, Monitoring, Migrationen V032–V040

- **Fraktionen:** Alle Fraktionen stellen mit Rang 0 „Rekrut“ ein. Staffel: < 3 Tage → 7, Tag 3–7 → 3, danach keine Sperre, auch im Darknet (vorher pauschal 7 Tage). Kündigung als Rekrut ist nur im öffentlichen Dienst (SAMD, SAPD, FIB, DMV, DOJ, Army) sperrfrei; bei Gangs gilt die Staffel auch für Rang 0.
- **Charaktererstellung:** Speichern vor Weltwechsel; scheitert es, öffnet sich der Creator erneut, „Fertig“ ist wiederholbar.
- **Fahrzeuge:** Händlergutschrift erst nach gespeichertem Fahrzeug; gemeinsame Sperre je Fahrzeug für Einparken, Abschleppen, Ausparken und Verwahrstelle.
- **LSMC:** Rangwechsel über die gemeinsame Funktion `changeMemberRank`.
- **Labor-Aufbruch:** 5–15 % (zufällig) jedes Mitgliederlagers, auch offline (atomar); Beutezugriff 30 min.
- **Ladenraub:** Laden 2 h gesperrt mit Restzeit-Meldung; serverweit mind. 20 min zwischen Raubstarts (`shoprob.globalGap`).
- **Client:** Empfänger für `chat_enable`/`chat_disable`, `hud_setFunk`, `player_syncHealth`; neuer Test prüft alle Server→Client-Events.
- **Monitoring:** `core/monitoring.ts` (Loop-Lag, DB-Latenz, Speicher, Fehlerrate), Discord-Warnungen mit Cooldown (Convar `islandv_webhook_monitoring`, sonst Admin-Webhook), Befehl `/monitor`.
- **Fraktionsbank:** Tageslimit je Rang (10: 50.000 $, 11: 150.000 $, 12: ohne), Meldung an Leitung ab 25.000 $ – alles einstellbar.
- **Darknet:** Abzeichen LCN, LSV, FYB, Highroll als SVG.
- **Migrationen:** V032 Weed-Ertrag, V033 Items 322–376, V034 Szenarien, V035 Händler, V036 Primärschlüssel, V037 utf8mb4, V038 `0000-00-00` → NULL, V039 Fort Zancudo → Army, V040 Index Fraktionskasse.

## 12.12.2026 – Rekrutenrang und Fraktionssperre
- **SAMD, SAPD und Army** stellen neue Mitglieder als **Rekrut (Rang 0)** ein. Wer als Rekrut kündigt oder gekündigt wird, bekommt keine Fraktionssperre.
- Sperre ab Rang 1 nach Zeit seit der Einstellung: **unter 3 Tagen 7 Tage**, **Tag 3 bis 7 drei Tage**, **nach 7 Tagen keine** Sperre.
- Teammitglieder mit dem Recht „/remfs und Admin-Panel – Fraktionssperre aufheben“ (einstellbar unter /rechte) sehen die Sperre im Spielerfenster des Support-Laptops und können sie dort aufheben.

## 12.12.2026 – Gesamt-Fehleranalyse
- **Munition:** Waffen mit gleicher Munitionsart teilen sich den Vorrat – Verschießen wird richtig abgezogen, Einpacken zahlt keine doppelten Magazine mehr aus.
- **Fahrzeuge:** Weitergegebene Schlüssel funktionieren nach Neustart/Ausparken wieder. Fehler beim Ausparken oder an der Verwahrstelle erstatten Geld. Limitierte Fahrzeuge lassen sich nicht mehr doppelt kaufen, Probefahrt kostet nur mit Fahrzeug. Asservaten-Verbrennung nur einmal.
- **Geld:** Fraktionskasse kann nicht mehr ins Minus. Shop-Anteile, Firmengründung, Kistenabholung, Hausausbau und Firmenkauf-Limit gegen Doppelklicks abgesichert. Tattoo kostet nichts, wenn man es schon hat.
- **Makler:** Beim Verkauf von Lagerhalle oder Fahrzeug gelten alte Schlüssel nicht mehr.
- **Fraktionen:** Rauswurf beendet laufenden Fraktionskampf und Megafon; Megafon endet mit dem Dienst. Rundmeldungen, Sperrzonen und Notrufe nur im Dienst. Kick/Rang finden bei mehreren Charakteren den richtigen. Bußgeld-Mails nach der Haft kosten nichts mehr.
- **Spieler:** Tote, Verletzte und Gefesselte können niemanden fesseln, durchsuchen oder tragen. Tote sind am Handy nicht erreichbar, Anrufe enden beim Tod.
- **Admin:** Admindienst-Ende schaltet Noclip, Unsichtbarkeit und Spy aus. Admin-/CP-Knast und /sa nur gegen niedrigere Ränge.
- **Oberfläche:** X-/N-Menü bleibt nach Tod nicht mehr gesperrt; schließt der Server Handy/Laptop/Funk, verschwinden Mauszeiger und Animation. ATM-/Fraktionsbank-Beträge mit Komma, Taxi-Preis pro km, SMS im neuen Chat, Kontakte, Ölpumpe und mehrere Meldungen korrigiert.

## 12.12.2026 – Kleidungsläden mit Kategorien, neue Kleidung und Fahrzeuge
- Kleidungsläden gibt es jetzt in vier Kategorien: **Ponsonbys** (hochwertig), **Binco** (günstig), **Suburban** (Streetwear) und **Discount Store** (sehr günstig). Alle Läden einer Kategorie haben dasselbe Angebot. Die bisherigen Discount Stores in Textile City und Vespucci sind jetzt Binco.
- Maskenladen verkauft nur Masken, Hutladen nur Hüte, der Juwelier alle Accessoires (Brillen, Ketten, Uhren, Ohrringe, Armbänder). Körper (Arme/Handschuhe) gibt es in jedem Laden.
- Rund 13.300 neue Kleidungsstücke aus GTA für Männer und Frauen – nur Alltagskleidung, keine Uniformen, Einsatzausrüstung oder Kostüme.
- 165 neue Fahrzeugmodelle (bis zum aktuellen GTA-Update) mit passenden Werten für Typ, Kraftstoff, Tank und Kofferraum. Einsatz-, Militär- und bewaffnete Fahrzeuge, Züge und Anhänger sind nicht kaufbar; neue Flugzeuge sind wie die bisherigen deaktiviert.

## 12.12.2026 – Geld ohne Nachkomma, Balancing, Testserver-Schnellmodus
- Streifen mit Fahrzeug-Auswahlliste, Mitfahrt bei anderer Fraktion (nicht ortbar) und Rang der Mitglieder; Funk-HUD-Namen im Staatsfunk; Berg am Weston-Anwesen wieder da.
- Aktenarchiv (1 Monat) beim Einsperren, Löschen und Bußgeld; Darknet-/Fahrschul-Ränge gespeichert; Rauswurf räumt Leitstelle und Streifen auf.
- Special Units ohne Rundmeldungen/Notrufe, LSC-Tablet-App entfernt; SMS-Standort nicht mehr doppelt (doppelte Klick-Handler), Handy-Überweisung per Name.
- Sicherer Spielstand bei schnellem Reconnect, Auto-Restart und Payday-Abbruch; kein Doppel-Login mehr.
- Gesamtanalyse Teil 3: Akte, Dienstprüfungen, Abbuchungen nur bei Deckung, Gutschein, Stabilisieren, RTW, Verwahrstelle, Blitzer, Login-Frist, Handy-Prüfung, Lifeinvader.
- Sprachreichweiten 3/9/27/54 m; im Animationsmenü (N) weiterlaufen.
- Gesamtanalyse Teil 2: Fesseln-Status am Client, Zeigen, Helicam, Slots, Tankstelle, Inventar-Speicherleck, Item-Dupe beim Geben.
- Tod/Koma mit Liegeposen, Tablet ohne Item ohne Animation, Kleidung im Laufen, Weste-Knopf, F6 blendet den Zeiger wieder aus.
- Gesamtanalyse Teil 1: Anti-Cheat-Fehlalarme, Geld-/Item-Races (Fraktionskasse, Taxi, Probefahrt, Firma, Laden, Waffenherstellung), Hausverkauf, Rangprüfung bei Teambefehlen, Funkkanal-Zugang.
- Farming-Sammelpunkt am Boden und auf der Karte; Army mit Feldmedic (FMEDIC, Defibrillator im Lager, V030).
- Login ohne sichtbaren Charakter; Charakterauswahl mit vollem Aussehen und am Boden.
- Handy: Standort per SMS auch im neuen Chat; kein Versand mehr in den vorher geöffneten Chat.
- Handy: Startbildschirm scrollbar, Geburtstag ohne Uhrzeit; Sprachreichweite als Kreis um den Charakter.
- Farming: Autostart am Punkt, E bricht ab, Runde statt Hin und Her, Balken passt zur Dauer, weiche Animation; Skill-Stufen 1.000/2.000.
- Laptop: Army (Sand) und GOV (Grau) im SAPD-Aufbau.
- Sperrzonen: Kartenkreis in echter Größe, Radius 10–500 m.
- Login: erkannter Benutzername ist fest und im Stil des Passwortfelds.
- Adminpanel: erlaubte Charakteranzahl je Account festlegen (Recht in /rechte).
- Login: Der Kontoname wird beim Verbinden über deine Discord-ID vorbelegt.
- Farming von Punkt zu Punkt statt Dauerernte mit Fortschrittsbalken; Blipfarbe passend zum Produkt; illegale Orte ohne Blip; Dreck ohne Skill; Hinweis beim Betreten eines Feldes.
- Handy → Einstellungen: Blip-Kategorien ein- und ausblenden.
- Notrufe im Tablet: Anrufer direkt anrufen.
- Admin: Zeitbann im Panel; neues Fenster /fraktionsfahrzeuge.
- Akte: Lizenzsperre verhängen und (ab Rang 10) aufheben.
- Neues HUD oben rechts (Design Neu).
- Im GTA-Pausenmenü (ESC) ist die IslandV-Oberfläche ausgeblendet und keine IslandV-Taste wirkt (z. B. kein Funkwechsel mit den Pfeiltasten).
- Eingehende Anrufe mit J annehmen oder mit N ablehnen, ohne das Handy zu öffnen; Flugmodus beendet Anrufe.
- Die Dynamic Island erscheint nur noch bei Nachrichten (kurz), beim Klingeln und während eines Anrufs.
- Handy und Dynamic Island sind ein Objekt: Die Island bleibt leer, Uhrzeit und Netz stehen wie im geöffneten Handy daneben.
- Mit offenem Handy, Tablet, Funk oder Animationsfenster kann man laufen – außer beim Tippen in einem Textfeld.
- Sperrzonen blinken auf der Karte rot/blau; der Wegpunkt hat die IslandV-Farbe.
- Benachrichtigungen: Gutes grün, Schlechtes rot, Neutrales gelb, mit neuem Design; Ankündigungen im neuen Design.
- Staats-Rundmeldungen sind blau; `/announce <text> [farbe]` ist ohne Farbangabe rot (Farbe jetzt am Ende statt am Anfang).
- Leitung ab Rang 10 der Staatsfraktionen sieht im Dienst Übersicht und Streifen der anderen Staats-Apps (orten, anfordern).
- Tablet: Verwalten mit Häkchen für Einzelrechte und farbigen Knöpfen; Streifen-Reiter überlappt nicht mehr.
- Die Statusanzeige oben rechts liegt hinter offenen Fenstern.
- NPCs an Läden, Jobs und Händlern stehen wieder fest: kein Wegschubsen, kein Zurückschlagen.
- Farming auf der Karte: eigene Symbole für Felder, Verarbeiter und Verkäufer; nah beieinander liegende Felder haben nur noch einen Blip.
- Neu: Überweisungen in der Banking-App des Handys – an die Kontonummer eines Spielers, 1.000 bis 1.000.000 $, Gebühr 1 %.
- Behoben: Der Anti-Cheat hielt längeres Sprinten für Noclip und schickte Spieler ins Checkpoint-Prison.
- Handy: neue App-Symbole, das Handy fährt aus der Dynamic Island heraus und wieder hinein; die Profil-App bleibt im Bildschirm.
- Geldautomat: neueste Kontobewegung oben, Schrift und Symbole weiß. Adminpanel deutlich breiter.
- Alle Handy-Apps, die Fraktions- und Firmen-Apps im Tablet sowie Roulette, „Unternehmen gründen“, Lifeinvader-Werbung und Taxi-Dienst haben jetzt den Look des neuen Designs. Banking zeigt Kontostand und Umsätze übersichtlich.
- Das Handy-Hintergrundbild lässt sich jetzt wirklich wählen (7 Motive) und bleibt gespeichert.
- Charakter-Creator, Schönheitsklinik und Friseur im neuen Design: Bereiche mit Symbolen, Fortschritt, große Regler, echte Farbpaletten, Elternporträts, Frisurensuche.
- Tablet breiter – mehr Platz im Support-/Adminpanel und in den Fraktions-Apps.
- Munition auswerten: erst 10 Sekunden Vorbereitung (mit E abbrechbar), dann das Minigame. Beim Reihenfolge-Spiel siehst du jetzt jeden Schritt einzeln – auch wenn dieselbe Taste mehrmals hintereinander kommt.
- Abbrechen einer Item-Nutzung mit E beendet die Animation jetzt weich, der Balken blendet sanft aus.
- Neues Smartphone und Tablet im Design „Neu“: modernes Gehäuse, Uhr auf dem Startbildschirm, das Handy gleitet beim Herausholen hoch und beim Wegstecken runter. Die Dynamic Island ist breiter und verschwindet hinter dem Funkgerät.
- Behoben: Wer bei offenem Laptop oder Handy zur Neuerstellung des Aussehens geschickt wurde, landete ohne Creator und ohne Mauszeiger im Creator-Raum.
- Neuer Ladebildschirm: Sonnenaufgang über der Insel als Ladefortschritt, dazu Tipps zu den wichtigsten Tasten.
- Weniger Datenbanklast: Spielerstände werden alle 10 s nur noch bei Änderungen geschrieben (jede Minute vollständig).
- Neues Design ruhiger: farbige Knöpfe getönt statt grell, Schließen-X überall gleich, bessere Lesbarkeit (Ja/Nein, Kleidungsmenü, Boombox, Funk).
- Charakter-Creator: Änderungen gehen erst beim Abschluss als ein Paket an den Server (weniger Netzlast).
- Team: `/settings` – Server-Einstellungen (Payday, Todeszeiten, Ladenraub, Gangwar, Labor, Weed, Design-Standard) ingame ohne Neustart ändern.
- Munitionsauswertung: jederzeit mit ESC oder „Abbrechen“ beenden, der Beweis bleibt erhalten.
- Neu: Oberfläche im neuen Design, wählbar im Handy unter Einstellungen → Design (oder `/design`); das alte Design bleibt erhalten.
- Support-Laptop: Anti-Cheat-Akte im Spielerfenster und Reiter „Anti-Cheat“ mit allen Schwellen.
- Aussehen: natürliche Haaransätze je Frisur; Lautsprecher-State-Bags gegen Client-Manipulation geschützt.
- Charakter-Creator: freie Kamera mit Zoom und Bereichen, Zufall, Zurücksetzen und Rückgängig.
- Handy: Lautsprecher auch im Gruppenanruf.
- Handy: Dynamic Island – eingestecktes Handy zeigt Anrufe und Nachrichten am Bildschirmrand.
- Radar: /abfangen erst, wenn man die Radar-Blips auf der Karte hat, und nur für dort angezeigte Kontakte; Kontrollturm bleibt.
- Handy: Gruppenanrufe in der App „Gruppen“.
- Handy: neue App „Gruppen“ mit Main-Admin, Admins und Mitgliedern.
- Radar für alle in Army-Booten/-Luftfahrzeugen; `/abfangen` markiert einen Kontakt 2 min für die eigene Fraktion.
- Heat ist wieder ein System (Produktion + Verkauf); Händler zahlen nach der Heat des Verkäufers mehr; Händler-Heat entfernt.
- Produktions-Heat wieder aktiv (Testbetrieb) – zusätzlich zur Händler-Heat.
- Army-Radar: Boote und Luftfahrzeuge als Blips mit Modell und ID für Army in Army-Boot/-Luftfahrzeug oder im Kontrollturm.
- Handy: Lautsprecher im Anruf – Umstehende hören mit und reden mit.
- Feiertage automatisch (Ostern nach echtem Datum, Halloween-/Weihnachtswetter); Admin-Event-Framework mit Anmeldung, Teleport, Punkten, Preisen.
- Heat für Drogen-/Waffenproduktion: Tipps und Razzia-Hinweise an die Polizei, Bestechung, Standortwechsel, Luftfilter.
- Heat gehört jetzt dem Händler: mehr Heat = bessere Preise; Razzia des Staats macht Händler neutral und schließt ihn 3 h; neutrale Händler per Erpressung übernehmen. Produktions-Heat entfernt.
- Farming: Ernten 1,5× schneller, Verarbeiten 1,5× länger (nur online), Dreck 3,60 $, Farming-Skill mit 3 Stufen in der Profil-App.
- Farming: sichtbare Feldpunkte, farbige Blips je legaler Route, Hinweis beim Betreten illegaler Felder.
- Funk-HUD: zeigt im Fraktionskanal bis zu 5 Sprecher (Dauerfunk, Leitungssymbol).
- Welt: keine Wanted-Sterne und KI-Polizei, unbegrenzte Ausdauer, Welt-NPCs wehren sich, weichere Animationsübergänge.
- Fraktionsverwaltung: Leitung vergibt Einzelrechte (Waffenschein, Erste Hilfe, DMV-Lizenzarten, Gang-Lager) im Verwalten-Fenster.
- Garage: Einparken per X-Menü nur zu Fuß oder im stehenden Fahrzeug direkt an der Garage.
- Waffenschein nicht mehr kaufbar; SAPD/FIB/DOJ/Army stellen ihn in der Akte aus (Einzelrecht, Protokoll).
- Support-Laptop: Adminpanel je Spieler mit Übersicht, Verwarnungen, Admin-Verlauf und allen Aktionen nach Rang (inkl. Geld geben/nehmen, Teleport an Position, Knast, CP-Prison, Charakter neu erstellen).
- Geld wird überall in ganzen Dollar gebucht und angezeigt (kaufmännisch gerundet); V019 stellt 44 Spalten auf BIGINT um, vorher automatisches Vollbackup.
- `/balance`: Waffenschaden je Waffe und Fahrzeug-Handling je Modell live einstellbar, mit Verlauf und Rückgängig (V018).
- Testserver-Schnellmodus `islandv_quicktest` (nur mit `islandv_testserver`): kurze Timer, keine Mindestanzahlen.

## 12.12.2026 – Anti-Cheat Teil 2

### Neu
- Das Anti-Cheat erkennt jetzt auch Godmode (Treffer ohne Lebensverlust) und eine auffällige Kopfschuss-Quote.
- Ungewöhnlich große Geld- oder Item-Zugänge werden dem Team als Hinweis gemeldet (keine Strafe).
- Team: `/acrelease` hebt eine Fehlstrafe komplett auf und erstattet zurückgebuchtes Geld, `/acnote` speichert einen Einspruch, `/acset` stellt die Anti-Cheat-Schwellen ein.

## 12.12.2026 – Rechteverwaltung, Verwarnungen, Zeitbann

### Neu
- Der Projektleiter legt mit `/rechte` für jeden Teamrang fest, welche Befehle erlaubt sind. Bis jemand etwas ändert, gelten genau die bisherigen Rechte.
- Zusatzrollen: Eventverwaltung und Gamedesign können unabhängig vom Teamrang vergeben werden (dazu wie bisher Team- und Fraktionsverwaltung).
- Verwarnungen: `/warn`, `/warns`, `/unwarn`.
- Zeitbann: `/tban Vorname Nachname Stunden Grund`.

### Angepasst
- Das Admin-Log hält zusätzlich Rang, Ort, betroffenen Spieler und Vorher/Nachher fest und meldet alles im Discord-Admin-Kanal.

## 12.12.2026 – Charakter neu erstellen, Prison-Sperren

### Neu
- Das Team kann dich bitten, das Aussehen deines Charakters neu zu erstellen. Du startest mit deinem aktuellen Aussehen, Kleidung, Telefonnummer und Konto bleiben. Das alte Aussehen wird gesichert und kann wiederhergestellt werden.

### Angepasst
- Charakter-Creator reagiert flüssiger: Drehen passiert sofort, Schieberegler belasten den Server deutlich weniger.
- Im Admin-Knast und Checkpoint-Prison sind Waffen und Inventar gesperrt (deine Waffen bleiben dir erhalten).

### Behoben
- Bodyshot abgesichert: Kopfschüsse machen keinen zusätzlichen Schaden (kein Kopfschuss-Oneshot).
- Wer in der Schönheitsklinik die Verbindung verlor, spawnte danach im Creator-Raum – jetzt am Klinik-Ausgang.

## 12.12.2026 – Neues Anti-Cheat

### Neu
- Neues Anti-Cheat, das auf dem Server prüft statt im Spiel: Teleport, Noclip, Speedhack, Godmode, zu viel Leben/Weste, Aimbot-Muster, Explosionen ohne Waffe, verbotene Waffen und Munitions-Tricks.
- Ein einzelner Verdacht bestraft niemanden – das Team wird informiert. Erst wenn sich der Verdacht bestätigt, geht es automatisch ins Checkpoint-Prison; bei Wiederholung länger, danach Bewährung. Ercheatetes Geld wird zurückgebucht.

### Angepasst
- Keine automatischen Banns mehr: Auch verbotene Waffen, Munitions-Manipulation und zu schnelles Checkpoint-Prison führen jetzt ins Prison statt zum Bann. Banns vergibt nur noch das Team.
- Checkpoint-Prison ist ausbruchsicher: Wer den Bereich, die Dimension verlässt oder in ein Fahrzeug steigt, steht sofort wieder am Start. Längere Strafen werden in Runden gelaufen.

## 12.12.2026 – Umzug auf FiveM abgeschlossen, erste Verbesserungen

### Neu
- IslandV läuft jetzt auf FiveM. Alle Systeme des alten Servers sind übernommen (alle 716 Server-Funktionen, alle 97 Chat-Befehle).
- Laufstil wird gespeichert, deutlich mehr Laufstile zur Auswahl.
- Fraktionslager erscheint im Inventar (in der eigenen Basis bzw. am LSPD-Lager).
- GOV und Army: Häftlingsliste im Laptop, Feldmedic vergeben.
- Automatische Datenbank-Sicherung beim Start und alle 4 Stunden.

### Angepasst
- Payday: Wer verheiratet zur Miete wohnt, zahlt 80 % – und genau dieser Betrag geht jetzt auch an den Vermieter.
- Bei sehr hohem Ping bekommst du jetzt eine Meldung, statt dass Geldautomat, Inventar oder Geld geben einfach nichts tun.
- Passwörter werden nur noch mit einem modernen, sicheren Verfahren gespeichert.
- Shops, die einem Unternehmen gehören, zeigen den Namen des Unternehmens.
- Anrufe enden, wenn du stirbst oder dein Handy nicht mehr dabei hast.

### Behoben
- Hände hoch ging auch tot oder gefesselt.
- Charakter-Erstellung: Frauen bekamen die Kleidungs- und Frisurenlisten der Männer.
- Rathaus: Beim Kündigen lief der Job (Fahrzeug, Checkpoint) weiter.
- Fehlende Kartenteile (Canyon-Fluss, Haus in Vinewood) werden geladen, zwei störende Objekte ausgeblendet.
- Viele Sicherheitslücken des alten Servers (z. B. negative Beträge an Bank/Automat, Preise vom Client, SQL-Injection über den Chat).
- Admin-Befehle: `/reviveall` belebte nur einen Spieler, `/uncuff` entfesselte nicht, `/chief` setzte bei Tippfehlern den Chief ab, Feuerwerk von `/rocket` führte zum Bann.

### Entfernt
- Doppelte „Zusatzzahlung“ für Partner beim Payday (der Partnerbetrag kam doppelt).
- Ein unsichtbarer Börsendaten-Abruf im Laptop-Browser (hatte keine Funktion, enthielt einen Zugangsschlüssel).
