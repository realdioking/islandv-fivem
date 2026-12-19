/* Erzeugt von scripts/gen-testcheckliste.mjs aus docs/TESTCHECKLISTE.md – nicht von Hand ändern. */
import type { ChecklistData } from './checklist-model';

export const CHECKLIST_DATA: ChecklistData = {
 "title": "IslandV – Testcheckliste (ingame)",
 "sections": [
  {
   "title": "0. Teststufe 1 – zuerst prüfen (Geld, Inventar, Dupes, Voice)",
   "groups": [
    {
     "title": "0.1 Geld (Erwartung: Summe A+B bleibt gleich, ganze Dollar)",
     "items": [
      {
       "id": "11uwfdj",
       "text": "A gibt B 1.234 $ bar → A −1.234, B +1.234, kein Cent-Rest",
       "done": false
      },
      {
       "id": "1p5or44",
       "text": "Überweisung Bank → Bank (Handy/ATM), dann Relog beider → Stände unverändert",
       "done": false
      },
      {
       "id": "18lysdz",
       "text": "ATM ein-/auszahlen mit krummen Beträgen (z. B. 99,6 → 100) → kaufmännisch gerundet",
       "done": false
      },
      {
       "id": "1omghsi",
       "text": "Shop-Kauf mit vollem Inventar → kein Abzug ohne Ware",
       "done": false
      },
      {
       "id": "bwx0ew",
       "text": "Fraktionsbank: Einzahlen/Abheben, Tageslimit Rang 10 (> 50.000 $) wird abgelehnt",
       "done": false
      },
      {
       "id": "11xrd5w",
       "text": "Payday abwarten → Lohn/Steuer/Miete im Bank-Verlauf",
       "done": false
      },
      {
       "id": "1o6r3b7",
       "text": "Tod mit Versicherung und 10.000 $ bar → 5.000 $ + Handy bleiben; ohne Versicherung → alles weg",
       "done": false
      }
     ]
    },
    {
     "title": "0.2 Inventar",
     "items": [
      {
       "id": "1ybu6zb",
       "text": "Item an B geben, während B volles Inventar hat → Item bleibt bei A",
       "done": false
      },
      {
       "id": "1rutaap",
       "text": "Item in Kofferraum/Lager legen und herausnehmen, Relog, Server-Neustart → Mengen gleich",
       "done": false
      },
      {
       "id": "1bfiddd",
       "text": "Stack teilen/zusammenführen, Gewichtsgrenze überschreiten → abgelehnt",
       "done": false
      },
      {
       "id": "s3p78z",
       "text": "Rucksack an-/ablegen mit Inhalt → Inhalt bleibt",
       "done": false
      }
     ]
    },
    {
     "title": "0.3 Dupe-Versuche (Erwartung: keiner gelingt)",
     "items": [
      {
       "id": "1vo2y92",
       "text": "Gleiches Item zweimal schnell geben (Doppelklick/Lag) → nur einmal",
       "done": false
      },
      {
       "id": "vegiew",
       "text": "Item geben und sofort disconnecten (A) → Item genau einmal vorhanden",
       "done": false
      },
      {
       "id": "nvs4yd",
       "text": "Kofferraum: A und B gleichzeitig herausnehmen → Menge nicht verdoppelt",
       "done": false
      },
      {
       "id": "x2ydcn",
       "text": "Munition: Waffe A und B desselben Typs schießen, Relog → Munition je Typ korrekt (Revolver, Machinepistol, Mk2 gegenprüfen)",
       "done": false
      },
      {
       "id": "50xqjr",
       "text": "Fahrzeug gleichzeitig einparken und abschleppen → Meldung „passiert gerade schon etwas“, Fahrzeug nur einmal",
       "done": false
      },
      {
       "id": "u97qs6",
       "text": "Händler-Ankauf schnell mehrfach klicken → nur vorhandene Menge verkauft",
       "done": false
      },
      {
       "id": "9t2f3h",
       "text": "Kisten/Business-Ware mit vollem Inventar aufnehmen → Bestand zurückgebucht",
       "done": false
      }
     ]
    },
    {
     "title": "0.4 Voice",
     "items": [
      {
       "id": "1elauut",
       "text": "Reichweiten 3/9/27/63 m mit B auf Abstand prüfen (HUD-Anzeige passt)",
       "done": false
      },
      {
       "id": "ngquw5",
       "text": "Funk: Frequenz beitreten, senden, verlassen; Funk-Anzeige verschwindet nach Ablegen des Funkgeräts",
       "done": false
      },
      {
       "id": "4xjc0s",
       "text": "Anruf A→B, Auflegen; Tod während Anruf → Anruf beendet",
       "done": false
      },
      {
       "id": "ulj0ky",
       "text": "Tot/gefesselt: Sprechen gedämpft bzw. nach Regel; nach Wiederbelebung wieder normal",
       "done": false
      },
      {
       "id": "lryixc",
       "text": "Megafon (Dienstfahrzeug) nach Dienstende aus",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "1. Start, Konto, Betrieb",
   "groups": [
    {
     "title": "Verbinden und Login",
     "items": [
      {
       "id": "1toiks7",
       "text": "Ladebildschirm beim Verbinden (Insel bei Nacht), Prozent und Sonne steigen, Tipps wechseln; danach erscheint der Login",
       "done": false
      },
      {
       "id": "ihhne",
       "text": "Erster Login eines Altkontos: Passwort funktioniert, danach weiter mit demselben Passwort",
       "done": false
      },
      {
       "id": "9b1n9v",
       "text": "Mit Discord offen verbinden: Login-Feld zeigt automatisch den Kontonamen, der zur Discord-ID gehört (z. B. realdioji); ohne Discord wie bisher über die Lizenz",
       "done": false
      },
      {
       "id": "1rcpff9",
       "text": "Erkannter Benutzername ist gesperrt (nicht bearbeitbar) und sieht aus wie das Passwortfeld; ohne Erkennung bleibt das Feld eingebbar",
       "done": false
      },
      {
       "id": "163qpzm",
       "text": "Login mit realdioji und dem neu gesetzten Passwort klappt; danach Passwort ändern",
       "done": false
      },
      {
       "id": "zt61w9",
       "text": "Hoher Ping: Meldung „Deine Verbindung ist gerade zu langsam“ statt stillem Abbruch",
       "done": false
      },
      {
       "id": "1wennjn",
       "text": "Login-Bildschirm: kein Charakter hinter dem Fenster sichtbar",
       "done": false
      },
      {
       "id": "nehldp",
       "text": "Charakterauswahl: Charakter steht auf dem Boden (nicht schwebend) mit Kleidung, Gesicht, Gesichtszügen, Bart/Make-up, Tattoos und Accessoires wie im Spiel; Wechsel zwischen Charakteren zeigt jeweils den richtigen; nach „Einreisen“ sichtbar",
       "done": false
      }
     ]
    },
    {
     "title": "Betrieb und Datenbank",
     "items": [
      {
       "id": "1i4xg5z",
       "text": "Backup alle 4 Stunden im Ordner `Backups`; nach 14 Tagen werden alte Backups ausgedünnt",
       "done": false
      },
      {
       "id": "1s6dtdf",
       "text": "Startlog: „Backup vor Datenänderung: …_vor-migration.sql“ und Migration V019 angewendet; Datei liegt im Backup-Ordner",
       "done": false
      },
      {
       "id": "1fjj306",
       "text": "Nach dem nächsten Start: Migration V027 (`log_license_ban`) angewendet",
       "done": false
      },
      {
       "id": "joa3ue",
       "text": "Startlog V028: „13316 Kleidungsstücke angelegt“, „27480 Kategoriezuordnungen“, „165 Fahrzeugmodelle angelegt“, danach „Kategorieware (27480)“ beim Laden der Kleidungsläden",
       "done": false
      }
     ]
    },
    {
     "title": "Testserver-Schnellmodus",
     "items": [
      {
       "id": "7gdsbj",
       "text": "Mit `islandv_testserver true` + `islandv_quicktest true`: Startlog zeigt „TESTSERVER-SCHNELLMODUS AKTIV“ und die Liste",
       "done": false
      },
      {
       "id": "1orscqx",
       "text": "Ladenraub allein möglich, Gangwar ohne Gegner, Weed nach ~4 min fertig, Payday nach 2 min, Tod → Krankenhaus nach 90 s",
       "done": false
      },
      {
       "id": "1xk0fau",
       "text": "Ohne `islandv_quicktest`: alles wie vorher (Stichprobe Gangwar-Cooldown 180 min)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "2. Oberfläche und Steuerung",
   "groups": [
    {
     "title": "Design Neu/Alt",
     "items": [
      {
       "id": "1xp2v21",
       "text": "Handy → Einstellungen → Design: Neu/Alt/Standard schaltet sofort um; nach Relog bleibt die Wahl",
       "done": false
      },
      {
       "id": "1l4u0ta",
       "text": "`/design neu|alt|standard` mit Rückmeldung",
       "done": false,
       "auto": [
        "cmd:/design"
       ],
       "run": [
        "/design neu|alt|standard"
       ]
      },
      {
       "id": "1r0vy32",
       "text": "Server-Standard im Einstellungs-Panel ändern: Spieler mit „Standard“ wechseln sofort",
       "done": false
      },
      {
       "id": "1iu9f4n",
       "text": "Neu: Inventar, Shop, Garage, Geldautomat modern; alle übrigen Fenster lesbar",
       "done": false
      },
      {
       "id": "dfaji1",
       "text": "Ja/Nein-Abfrage: beide Knöpfe gleich breit, Schrift gut lesbar, Nein mit X-Symbol (auch im Design „Alt“)",
       "done": false
      },
      {
       "id": "1cm4z1y",
       "text": "Schließen-X (Garage, Haus, Lager, Tankstelle): rechts bündig, Symbol mittig, Hover rötlich",
       "done": false
      },
      {
       "id": "1pzjsxg",
       "text": "Kleidungsmenü, Geldautomat, Firmenverwaltung: keine grellen Vollflächen mehr",
       "done": false
      },
      {
       "id": "1qh9ojv",
       "text": "Roulette: Filz mit Goldlinien, Zahlen als Chips, Einsatz-Knöpfe; Setzen funktioniert wie bisher",
       "done": false
      },
      {
       "id": "57bxhw",
       "text": "Unternehmen gründen, Lifeinvader-Werbung, Taxi-Dienst: Karte mit Markenfarbe, Eingaben und Knöpfe funktionieren",
       "done": false
      },
      {
       "id": "mna6ag",
       "text": "Geldautomat: Kontobewegung neueste oben; Überweisung/Auszahlung/Einzahlung mit weißer Schrift und weißem Symbol",
       "done": false
      },
      {
       "id": "xp68zi",
       "text": "Design „Alt“: alle Fenster exakt wie bisher",
       "done": false
      }
     ]
    },
    {
     "title": "HUD und Meldungen",
     "items": [
      {
       "id": "edzddy",
       "text": "Außer Dienst: Rundmeldung, Sperrzone, Orten, Zelle, Führerschein/EH-Schein gehen nicht; im Dienst wie bisher; zweite Rundmeldung innerhalb 30 s → Hinweis",
       "done": false
      },
      {
       "id": "d3gm4j",
       "text": "Akte: eigene Einträge lassen sich nicht löschen",
       "done": false
      },
      {
       "id": "177oflb",
       "text": "SMS mit Standort: kommt genau einmal an; normale SMS und Roulette-Einsatz ebenfalls nur einmal",
       "done": false
      },
      {
       "id": "16lxqjj",
       "text": "Handy-Überweisung: Empfänger per „Vorname Nachname“ (Groß-/Kleinschreibung egal); falscher/mehrdeutiger Name oder an sich selbst → Hinweis",
       "done": false
      },
      {
       "id": "14lmrcu",
       "text": "Berg am Anwesen von Devin Weston (Tongva Hills): Gelände sichtbar, kein Durchfallen; auch Vinewood-Hills-Abschnitte ohne Lücken",
       "done": false
      },
      {
       "id": "dcq4dg",
       "text": "Schnell trennen und sofort wieder einloggen: Geld, Inventar und Position wie beim Verlassen",
       "done": false
      },
      {
       "id": "oeroye",
       "text": "Zweimal gleichzeitig mit demselben Account einloggen: einer wird getrennt",
       "done": false
      },
      {
       "id": "sikx2d",
       "text": "Verbindung genau beim Payday trennen: Abrechnung vollständig (KFZ-Steuer, Miete, Lohn im Kontoauszug)",
       "done": false
      },
      {
       "id": "1l97697",
       "text": "Auto-Restart (12:00/02:00, nur mit txAdmin): Leitstelle/Anrufe werden wie beim normalen Verlassen beendet",
       "done": false
      },
      {
       "id": "ip1efw",
       "text": "Autohaus mit Gutschein bei ausverkauftem Modell: Gutschein bleibt, Geld zurück",
       "done": false
      },
      {
       "id": "1kd59o8",
       "text": "Verwahrstelle: Abholen zieht 5000 $ ab, ohne Geld kein Abholen",
       "done": false
      },
      {
       "id": "n7kbyj",
       "text": "Handy ohne Handy-Item oder im Flugmodus: SMS/Notruf gehen nicht raus",
       "done": false
      },
      {
       "id": "ek1ydt",
       "text": "Gefesselt: Inventar/Handy/Einsteigen gesperrt; nach dem Lösen sofort wieder möglich (ohne Reconnect)",
       "done": false
      },
      {
       "id": "dds0oz",
       "text": "Slots: gewählter Einsatz bleibt nach einer Runde; zu weit weg → Meldung, Walzen stoppen",
       "done": false
      },
      {
       "id": "18q6qb",
       "text": "Tanken: nach vollem Tank/ESC keine Fehler, erneutes Tanken geht",
       "done": false
      },
      {
       "id": "1q8r522",
       "text": "Zeigen (B) im Sprung loslassen → danach wieder nutzbar",
       "done": false
      },
      {
       "id": "1x7z1ar",
       "text": "Tod (z. B. /kill oder Sturz): Charakter liegt am Boden und krümmt sich (keine Animation aus der Animationsliste); im Koma andere Liegepose (regungslos); nach Wiederbelebung/Respawn steht er normal; im RTW keine Liegeanimation",
       "done": false
      },
      {
       "id": "19xyzm",
       "text": "Admin öffnet Tablet ohne Tablet-Item: keine Tablet-Animation; mit Item wie bisher",
       "done": false
      },
      {
       "id": "5t1t8u",
       "text": "HUD oben rechts (Design Neu): Geld, Funk, Sprachreichweite, Datum/Uhrzeit, Essen/Trinken/Training mit Balken; Design Alt unverändert",
       "done": false
      },
      {
       "id": "pyzhb3",
       "text": "HUD liegt hinter offenen Fenstern (z. B. Animationen)",
       "done": false
      },
      {
       "id": "3x8mu1",
       "text": "Sprachreichweite wechseln (Flüstern/Normal/Schreien/Megafon): Kreis am Boden um den Charakter zeigt ca. 3 s die Reichweite (3/9/27/63 m), folgt beim Laufen, blendet weich aus; nach dem Einloggen kein Kreis",
       "done": false
      },
      {
       "id": "j10o6u",
       "text": "Benachrichtigungen: Erfolg grün, Fehler rot, Info gelb; Ankündigungen im neuen Design; Staats-Rundmeldung blau",
       "done": false
      },
      {
       "id": "jp6wr2",
       "text": "`/announce Test` rot, `/announce Test blue` blau (Text ohne „blue“)",
       "done": false,
       "auto": [
        "cmd:/announce"
       ],
       "run": [
        "/announce Test",
        "/announce Test blue"
       ]
      }
     ]
    },
    {
     "title": "Laufen mit offenen Fenstern",
     "items": [
      {
       "id": "ilmfzx",
       "text": "Kleidung an-/ausziehen (Inventar): man kann dabei laufen; Schuhe ausziehen färbt nur „Schuhe“, „Weste“ ändert sich erst beim eigenen Klick",
       "done": false
      },
      {
       "id": "1ygfbg7",
       "text": "F6 blendet den Mauszeiger ein und mit F6 wieder aus (auch ohne offenes Fenster und mit Handy/Tablet)",
       "done": false
      },
      {
       "id": "mrgvjg",
       "text": "Animationsmenü (N gehalten): laufen geht weiter",
       "done": false
      },
      {
       "id": "1vpaxu6",
       "text": "Handy (F2), Tablet (F3), Funk (F4), Animationen (F5) offen: laufen und sprinten geht; Maus bewegt nur den Zeiger, kein Schießen/Zielen/Springen",
       "done": false
      },
      {
       "id": "71l8aj",
       "text": "In ein Textfeld klicken: Figur bleibt stehen, Buchstaben landen nur im Feld; nach Klick daneben wieder laufen",
       "done": false
      },
      {
       "id": "xr7o7u",
       "text": "F2/F3/F4/F5 schließt das jeweilige Fenster einmal, ohne es sofort wieder zu öffnen",
       "done": false
      }
     ]
    },
    {
     "title": "GTA-Pausenmenü (ESC)",
     "items": [
      {
       "id": "1daoras",
       "text": "ESC-Menü öffnen: HUD, Island, Benachrichtigungen und offene Fenster unsichtbar; nach dem Schließen wieder da",
       "done": false
      },
      {
       "id": "1y2nrri",
       "text": "Im ESC-Menü mit Pfeiltasten blättern: Funk ändert sich nicht, keine IslandV-Taste (F2, J, N …) wirkt",
       "done": false
      },
      {
       "id": "7jmdbe",
       "text": "Funk-PTT halten, ESC öffnen, loslassen: Funk endet",
       "done": false
      },
      {
       "id": "3ljklp",
       "text": "Funken im Fraktionskanal und im Staatsfunk (100–110, 911) bzw. Spezialkanal: Name erscheint rechts im HUD; öffentlicher Kanal: kein Name",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "3. Handy",
   "groups": [
    {
     "title": "Öffnen und Dynamic Island",
     "items": [
      {
       "id": "ytbu5v",
       "text": "F2 ohne Anruf: Handy fährt ganz von unten herein, wegstecken fährt es ganz hinaus",
       "done": false
      },
      {
       "id": "bnan0o",
       "text": "F2 schnell zweimal hintereinander: Handy funktioniert danach normal (Apps laden)",
       "done": false
      },
      {
       "id": "1iw7660",
       "text": "Ohne Ereignis keine Island; ohne Handy im Inventar nie eine Island",
       "done": false
      },
      {
       "id": "pnm97c",
       "text": "SMS und Gruppennachricht: Island fährt für einige Sekunden hoch („Name: Text“, lange Texte laufen durch), dann wieder weg",
       "done": false
      },
      {
       "id": "1690g66",
       "text": "F4 bei eingestecktem Handy: Funkgerät liegt frei",
       "done": false
      },
      {
       "id": "1pj2evp",
       "text": "Darstellung bei verschiedenen Auflösungen",
       "done": false
      }
     ]
    },
    {
     "title": "Anrufe",
     "items": [
      {
       "id": "18mri3b",
       "text": "Eingehender Anruf: Island fährt hoch („Anruf: …“, „J / N“); J nimmt an, N lehnt ab",
       "done": false
      },
      {
       "id": "1e20n08",
       "text": "Ohne Anruf: J = Sirene/Helm, N = Animationsmenü wie gewohnt",
       "done": false
      },
      {
       "id": "y6yvq2",
       "text": "Laufendes Gespräch, Handy eingesteckt: Island zeigt Name/Nummer und Dauer; Gespräch läuft weiter",
       "done": false
      },
      {
       "id": "5gloto",
       "text": "Gespräch endet bei beiden: Flugmodus an, Handy wegwerfen/weitergeben, Tod",
       "done": false
      },
      {
       "id": "1qrio0m",
       "text": "Lautsprecher-Knopf: wird grün; Spieler ≤ 4 m hören den Partner und er hört sie; weiter weg hört nichts; erneuter Knopfdruck/Auflegen schaltet ab",
       "done": false
      }
     ]
    },
    {
     "title": "Gruppen",
     "items": [
      {
       "id": "si8vap",
       "text": "App „Gruppen“: Gruppe mit Name und Nummern anlegen → alle sehen sie, Ersteller ist Main-Admin",
       "done": false
      },
      {
       "id": "1eykmsc",
       "text": "Nachricht senden: andere Mitglieder bekommen Ton und sehen sie live; Flugmodus: „Kein Netz“",
       "done": false
      },
      {
       "id": "1cifmts",
       "text": "Mitglieder: Admin ernennen/entziehen, Main-Admin übertragen, entfernen (Admin nur Mitglieder), hinzufügen, umbenennen",
       "done": false
      },
      {
       "id": "1hxunbd",
       "text": "Main-Admin verlässt → dienstältester Admin wird Main-Admin; letzter verlässt → Gruppe weg",
       "done": false
      },
      {
       "id": "1qjurd3",
       "text": "Neustart: Gruppen, Rollen und Verlauf bleiben",
       "done": false
      },
      {
       "id": "ysd914",
       "text": "Gruppenanruf: andere klingeln (J tritt bei, N lehnt ab); Annehmen → alle hören sich; nach 30 s Klingeln vorbei",
       "done": false
      },
      {
       "id": "e5aidx",
       "text": "Laufendem Gruppenanruf beitreten; Auflegen bis einer übrig → Anruf endet; währenddessen 1:1 anrufen → besetzt",
       "done": false
      },
      {
       "id": "1rjfq4c",
       "text": "Lautsprecher im Gruppenanruf: Umstehende hören alle Teilnehmer und werden gehört",
       "done": false
      }
     ]
    },
    {
     "title": "Apps und Einstellungen",
     "items": [
      {
       "id": "314phc",
       "text": "Anrufen (Wähltasten rund), Nachrichten (eigene Blasen blau), Kontakte, Verlauf, Notruf, Profil, Banking im Design Neu; App-Symbole als farbige Kacheln",
       "done": false
      },
      {
       "id": "1cirngx",
       "text": "Startbildschirm mit vielen Apps: lässt sich scrollen, keine Beschriftung (z. B. „Profil“) mehr über dem Rand/Home-Balken",
       "done": false
      },
      {
       "id": "12fzq3z",
       "text": "Profil-App: Geburtstag nur als Datum (TT.MM.JJJJ), ohne Uhrzeit",
       "done": false
      },
      {
       "id": "1w9p6df",
       "text": "Nachrichten: Kontakt → SMS (noch kein Chat) → Standort-Knopf: Empfänger bekommt den Standort, Chat erscheint bei beiden; danach normale SMS im selben Chat; kein Standort landet im vorher geöffneten Chat",
       "done": false
      },
      {
       "id": "1l1lrgp",
       "text": "Hintergrundbild wählen → Startbildschirm und Apps zeigen es; nach Relog noch gewählt; „Standard“ = Verlauf (Neu) bzw. bg1 (Alt)",
       "done": false
      },
      {
       "id": "1o097in",
       "text": "Einstellungen → Blips: Kategorie aus/an wirkt sofort auf Karte und Minimap und bleibt nach Neuverbinden",
       "done": false
      },
      {
       "id": "1vkxbbg",
       "text": "Banking: 10.000 $ an andere Kontonummer → eigenes Konto −10.100 $, Empfänger +10.000 $, beide bekommen eine Meldung; Umsätze neueste oben",
       "done": false
      },
      {
       "id": "1scglko",
       "text": "Überweisung 999 $, 1.000.001 $, an eigenes Konto, ohne Deckung → abgelehnt mit Hinweis, kein Geld bewegt",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "4. Tablet und Fraktionen",
   "groups": [
    {
     "title": "Tablet allgemein",
     "items": [
      {
       "id": "10xbd9",
       "text": "F3: Tablet blendet ein, Uhr, Dock unten, Apps öffnen; Schließen blendet aus",
       "done": false
      },
      {
       "id": "zgp3ai",
       "text": "Tablet (Neu) ist breiter; Support-App und Fraktions-Apps füllen die Breite",
       "done": false
      },
      {
       "id": "1mn2srw",
       "text": "LSPD/FIB/LSMD/GOV/Army/Fahrschule/Special/Darknet/Unternehmen/Support/Fahrzeuge: Kopfzeile in Fraktionsfarbe, Kacheln, Reiter, Knöpfe lesbar, Dienststatus gut erkennbar",
       "done": false
      },
      {
       "id": "1h3tseo",
       "text": "Streifen-Reiter: Inhalt überlappt die Reiterleiste nicht",
       "done": false
      },
      {
       "id": "m5binb",
       "text": "„Neue Streife erstellen“/„Bearbeiten“: Fahrzeug per Auswahlliste (Modell – Kennzeichen, nur ausgeparkte Fraktionsfahrzeuge); belegte Fahrzeuge ausgegraut; frisch ausgeparktes Fahrzeug erscheint beim erneuten Öffnen",
       "done": false
      },
      {
       "id": "1iw3fq3",
       "text": "Mitfahrt: z. B. PD wählt „Mitfahrt bei FIB/GOV/ARMY/LSMC“ – Streife zeigt „Mitfahrt bei …“, kein Orten-Knopf, kein Leitstellen-Blip; eigene Fraktion nicht wählbar",
       "done": false
      },
      {
       "id": "zdxmny",
       "text": "Streifen-Mitglieder: Rang vor dem Namen (nur bei Online-Mitgliedern)",
       "done": false
      },
      {
       "id": "zxkyiw",
       "text": "Special Units: keine Reiter „Rundmeldungen“ und „Notrufe“ mehr; Übersicht, Streifen, Einsatz, Verwaltung wie bisher",
       "done": false
      },
      {
       "id": "6yx543",
       "text": "Keine LSC-App im Tablet",
       "done": false
      },
      {
       "id": "12axb59",
       "text": "Darknet und Fahrschule: Rang hoch/runter bleibt nach Reconnect bzw. Neustart erhalten; auch bei Offline-Mitgliedern; Fahrschule nicht unter Rang 1",
       "done": false
      },
      {
       "id": "13t887x",
       "text": "Rauswurf aus der Fraktion (Tablet-Kick oder /sf): war die Person Leitstelle, wird die Leitstelle freigegeben; sie verschwindet aus allen Streifen",
       "done": false
      },
      {
       "id": "yi365y",
       "text": "Verwalten: keine schwarzen Ecken; SWAT/FMEDIC grün wenn aktiv, rot wenn nicht; Rang+ grün, Rang−/Kick rot; Einzelrechte per Häkchen",
       "done": false
      }
     ]
    },
    {
     "title": "Staatsfraktionen",
     "items": [
      {
       "id": "1mktkam",
       "text": "Rang 10+ im Dienst: Apps der anderen Staatsfraktionen sichtbar, nur Übersicht und Streifen; Orten/Anfordern geht, Erstellen/Bearbeiten/Löschen nicht",
       "done": false
      },
      {
       "id": "5u41cb",
       "text": "Notrufe: bei mitgesendeter Nummer Telefon-Knopf (LSPD/FIB/LSMC/Army/Gov) ruft den Anrufer an; ohne Nummer kein Knopf",
       "done": false
      },
      {
       "id": "glkfw8",
       "text": "GOV/Army-Laptop: Häftlingsliste",
       "done": false
      },
      {
       "id": "v95f2v",
       "text": "Army: „Verwalten“ hat FMEDIC (ab Rang 11) wie SAPD/FIB; Feldmedic kann Defibrillator im Army-Lager nehmen und am OP-Platz wiederbeleben; GOV ohne FMEDIC",
       "done": false
      },
      {
       "id": "1nk2imx",
       "text": "Army (Sand) und GOV (Grau): gleicher Aufbau wie SAPD – Reiterfolge, fünf Kacheln, Mitgliederkarten, „Verwalten“-Fenster mit Rechten/SF bzw. SecSer/Rang/Kick",
       "done": false
      },
      {
       "id": "hftjf4",
       "text": "Sperrzone: Radius 10–500 m, Kartenkreis so groß wie der Radius; ungültiger Radius → Hinweis im Formular",
       "done": false
      },
      {
       "id": "11qxreg",
       "text": "Munition auswerten: 10 s Balken mit Animation, E bricht ab (Meldung, Beweis bleibt); danach Minigame; Reihenfolge-Spiel zeigt gleiche Tasten getrennt, „Schritt x von 3“",
       "done": false
      },
      {
       "id": "7d6ri1",
       "text": "Auswertung mit ESC/„Abbrechen“ schließen: Meldung, Beweis bleibt, nicht eingefroren, Mauszeiger weg; erneut starten klappt",
       "done": false
      }
     ]
    },
    {
     "title": "Akte und Lizenzen",
     "items": [
      {
       "id": "psme3g",
       "text": "Einsperren: Akte ist danach leer; in der Akte unter „Archiv (letzte 30 Tage)“ stehen die Einträge mit „Inhaftierung (x Min.)“, wer eingesperrt hat und wann",
       "done": false
      },
      {
       "id": "1d42n25",
       "text": "Akteneintrag löschen bzw. Bußgeld per E-Mail bezahlen: Eintrag erscheint im Archiv mit „Aus der Akte gelöscht“ bzw. „Bußgeld bezahlt“",
       "done": false
      },
      {
       "id": "8pwedd",
       "text": "Archiv-Einträge älter als ein Monat verschwinden (spätestens eine Stunde nach Ablauf bzw. zwei Minuten nach Serverstart)",
       "done": false
      },
      {
       "id": "1wc7uae",
       "text": "Lizenz vorhanden → „Entziehen“; danach „Nicht vorhanden“ + „Sperre verhängen“",
       "done": false
      },
      {
       "id": "muckjl",
       "text": "Gesperrt → „Gesperrt bis …“, „Verlängern“, „Sperre aufheben“ nur ab Rang 10; gesperrte Lizenz kann nicht ausgestellt werden (Fahrschule, Waffenschein)",
       "done": false
      },
      {
       "id": "1gwh4gq",
       "text": "Waffenschein: Knopf „Ausstellen“ in der Akte; Leitung (Rang 10+) kann, Mitglied ohne Recht nicht; nicht an sich selbst",
       "done": false
      },
      {
       "id": "lu2gxq",
       "text": "Waffenschein-Schalter am PD: kein Kauf mehr, Hinweis",
       "done": false
      }
     ]
    },
    {
     "title": "Rechte, Lager, Funk",
     "items": [
      {
       "id": "14a4ef5",
       "text": "DMV-Leitung gibt Rang 1 „LKW-Führerschein“ → Rang 1 kann LKW ausstellen; Entzug → wieder abgelehnt",
       "done": false
      },
      {
       "id": "c8xmtz",
       "text": "Gang-Leitung gibt Rang 3 „Aus dem Lager entnehmen“ → Entnahme klappt; ohne Recht nicht",
       "done": false
      },
      {
       "id": "1yj91r7",
       "text": "SAMD Rang 5 mit Erste-Hilfe-Recht kann den Schein ausstellen; Nicht-Leiter sehen den Block nicht",
       "done": false
      },
      {
       "id": "17ixshp",
       "text": "GOV/Army: Rechte im „Verwalten“-Fenster nur ab Rang 10; eigener Eintrag/gleicher Rang nicht änderbar",
       "done": false
      },
      {
       "id": "1whzaxz",
       "text": "Fraktionslager: in der Basis mit I öffnen, einlagern, ab Rang 10 entnehmen; LSPD-Lager nur mit genug Beamten",
       "done": false
      },
      {
       "id": "1d5u2hm",
       "text": "Funk-HUD im Fraktionskanal (z. B. 1001): PTT → grüner Eintrag beim anderen, loslassen → grau, nach 3 s weg; Dauerfunk blau; Rang 10+ mit ★",
       "done": false
      },
      {
       "id": "110r1yz",
       "text": "Freier Kanal (z. B. 4242) und Staatskanal 100 → kein Funk-HUD; 6 Sprecher → nur 5 angezeigt",
       "done": false
      }
     ]
    },
    {
     "title": "Radar und Abfangen (Coast Guard / Air Force)",
     "items": [
      {
       "id": "1llrs0j",
       "text": "Admin im Kontrollturm: `/radarstation add 15 Tower Zancudo`, `/radarstation list`",
       "done": false,
       "auto": [
        "cmd:/radarstation"
       ],
       "run": [
        "/radarstation add 15 Tower Zancudo",
        "/radarstation list"
       ]
      },
      {
       "id": "8qva2w",
       "text": "Spieler im Turm: Blips aller ausgeparkten Boote/Helis/Flugzeuge mit Modell und ID; außerhalb des Radius weg (≤ 5 s)",
       "done": false
      },
      {
       "id": "o4j25j",
       "text": "Spieler in Army-Heli/-Boot: gleiche Blips, alle 30 s aktualisiert; im Army-LKW oder privaten Heli keine",
       "done": false
      },
      {
       "id": "1c94fw5",
       "text": "`/abfangen` ohne Radar-Blips → Hinweis; mit Blips: alle Mitglieder sehen roten Blinker, 4× aktualisiert, nach 2 min weg",
       "done": false,
       "auto": [
        "cmd:/abfangen"
       ],
       "run": [
        "/abfangen"
       ]
      },
      {
       "id": "k2eehj",
       "text": "Erneut `/abfangen` innerhalb von 3 min: Abklingzeit; Zivilist: „nur für Fraktionen“",
       "done": false,
       "run": [
        "/abfangen"
       ]
      }
     ]
    },
    {
     "title": "Heat, Razzia, neutrale Händler",
     "items": [
      {
       "id": "mrfaom",
       "text": "Gang produziert/bestellt/kocht/verkauft → `/heat` zeigt steigenden Wert für f:<Gang>",
       "done": false,
       "run": [
        "/heat"
       ]
      },
      {
       "id": "1s9ak9d",
       "text": "Dealer-Menütitel „Dealer · Heat X (+Y %)“, Preise steigen mit der Gang-Heat",
       "done": false
      },
      {
       "id": "1a5fnt3",
       "text": "Ab 40: SAPD/FIB im Dienst bekommen „Anonymer Tipp“ mit rotem Gebiet; ab 80 „Razzia-Hinweis“",
       "done": false
      },
      {
       "id": "4tdkfg",
       "text": "„Informant bestechen“: 10.000 $, −25, zweites Mal erst nach 1 h",
       "done": false
      },
      {
       "id": "113iwqq",
       "text": "Polizist (Rang ≥ 5, mind. 4 im Dienst) drückt F10 am Gang-Händler → Razzia-Kampf",
       "done": false
      },
      {
       "id": "a49dig",
       "text": "Staat gewinnt: Händler neutral, Gang-Heat 0, „dicht gemacht … in X min“; F10 einer Gang abgelehnt",
       "done": false
      },
      {
       "id": "1shtcac",
       "text": "Nach 3 h: Gang (Rang 10) drückt F10 am neutralen Händler → gehört sofort der Gang",
       "done": false
      },
      {
       "id": "1ds3amt",
       "text": "Neustart: Heat und Schließung bleiben erhalten",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "5. Wirtschaft",
   "groups": [
    {
     "title": "Geld",
     "items": [
      {
       "id": "fddbuw",
       "text": "HUD, Inventar, Geldautomat, Handy-Banking, Fraktionsbank zeigen ganze Dollar mit Tausenderpunkt",
       "done": false
      },
      {
       "id": "1rghs1t",
       "text": "Geldautomat: 250,5 abheben → 251 $; 0,3 → abgelehnt; Shop/Kleidung/Friseur/Tankstelle rechnen ganze Dollar",
       "done": false
      },
      {
       "id": "hsv9xv",
       "text": "Payday ohne Cent; verheiratet zur Miete: Vermieter bekommt 80 %",
       "done": false
      }
     ]
    },
    {
     "title": "Farming",
     "items": [
      {
       "id": "35h31c",
       "text": "Legales Feld betreten: Hinweis „Du siehst …, die man sammeln kann“, persönlicher Sammelpunkt erscheint",
       "done": false
      },
      {
       "id": "1ws7owf",
       "text": "In den Punkt laufen startet das Sammeln automatisch (Animation blendet weich ein, Balken läuft genau so lange wie der Takt); danach nächster Punkt; Feld verlassen → Punkt weg",
       "done": false
      },
      {
       "id": "1heqxsd",
       "text": "E während des Sammelns bricht ab (weich, kein Ertrag); am selben Punkt kein zweiter Autostart, erneut E startet wieder",
       "done": false
      },
      {
       "id": "1h7hp4l",
       "text": "Punkte liegen als Runde im Feld: man läuft im Kreis, nicht hin und her",
       "done": false
      },
      {
       "id": "1333s2g",
       "text": "Sammelpunkt nur am Boden (Scheibe + Ring, kein schwebender Pfeil) und als kleiner grüner Punkt „Sammelpunkt“ auf Karte/Minimap; verschwindet beim Verlassen des Feldes",
       "done": false
      },
      {
       "id": "8qfxl9",
       "text": "Zu schnell zum Punkt (Teleport): „Nicht so schnell!“; volles Inventar oder ohne Werkzeug: keine Ernte; im Fahrzeug nicht",
       "done": false
      },
      {
       "id": "1uly3ef",
       "text": "Kokafeld betreten → „Du merkst hier etwas komisches.“ einmal; als Beamter im Dienst nicht; kein Blip",
       "done": false
      },
      {
       "id": "9pdvak",
       "text": "Karte: Feld 801, Verarbeiter 365, Verkäufer 478 in Produktfarbe (Orange orange, Wein dunkelrot, Dreck braun …); nah beieinander nur ein Blip („A / B“)",
       "done": false
      },
      {
       "id": "b08ofg",
       "text": "Keine Blips für illegale Felder, Verarbeiter und Händler (auch auf dem Testserver)",
       "done": false
      },
      {
       "id": "atc6kl",
       "text": "Wein-Verarbeiter braucht 120 s je Durchlauf, nur solange man online ist; Dreck-Käufer zahlt 3,60 $ je Stück",
       "done": false
      },
      {
       "id": "j7uwkr",
       "text": "Profil-App zeigt „Farming-Skill“ (z. B. „Orange – Stufe 1 (25 / 1.000 Ernten)“); nach 1.000 Ernten Stufe 2, nach 2.000 Stufe 3; bleibt nach Relog",
       "done": false
      },
      {
       "id": "2qtvy9",
       "text": "Mit Skill Orange woanders farmen → Profil zeigt neue Farm, Orange auf Stufenanfang zurück",
       "done": false
      },
      {
       "id": "1ca5jvi",
       "text": "Dreck sammeln: kein Skill-Fortschritt, kein Skill-Bonus",
       "done": false
      }
     ]
    },
    {
     "title": "Kleidungsläden (Kategorien)",
     "items": [
      {
       "id": "15270ap",
       "text": "Karte: Blips heißen „Ponsonbys“, „Binco“, „Suburban“, „Discount Store“, „Maskenladen“, „Hutladen“, „Juwelier“; Binco in Textile City und Vespucci",
       "done": false
      },
      {
       "id": "1ay0fau",
       "text": "Zwei Läden derselben Kategorie (z. B. Suburban Hawick und Del Perro): gleiches Angebot, gleiche Preise; Binco teurer als Discount Store",
       "done": false
      },
      {
       "id": "1tt9z72",
       "text": "Maskenladen nur Masken, Hutladen nur Hüte, Juwelier Brillen/Ohrringe/Uhren/Armbänder/Ketten; in jedem Laden die Kategorie „Körper“",
       "done": false
      },
      {
       "id": "g0jpje",
       "text": "Als Mann und als Frau je ein neues Teil kaufen (Vorschau passt, Kauf über Zahlungsfenster, danach in der Umkleide anziehbar)",
       "done": false
      },
      {
       "id": "1lisb03",
       "text": "Stichprobe neue Teile: Name verständlich, Teil sieht wie Alltagskleidung aus (keine Uniform/kein Kostüm); Auffälliges notieren",
       "done": false
      },
      {
       "id": "qm7fq2",
       "text": "Bademoden-, Casino- und Event-Läden verkaufen weiter ihr eigenes Angebot",
       "done": false
      },
      {
       "id": "8spxma",
       "text": "Neues Fahrzeug spawnen (z. B. `/veh omnisegt`, `/veh manchez3`, `/veh trailers5`): richtige Art (Auto, Motorrad, Anhänger), Elektro tankt an der Ladesäule",
       "done": false,
       "run": [
        "/veh omnisegt",
        "/veh manchez3",
        "/veh trailers5"
       ]
      }
     ]
    },
    {
     "title": "Jobs und Dienste",
     "items": [
      {
       "id": "12mgnrm",
       "text": "Rathaus: Job annehmen, Job kündigen während der Arbeit (Fahrzeug weg, Checkpoint weg)",
       "done": false
      },
      {
       "id": "rqlf43",
       "text": "Garage: X-Menü Einparken während der Fahrt → „muss stehen“; aus anderem Auto → „Steig zuerst aus“; Fahrzeug weit weg → abgelehnt",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "6. Welt und Events",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1me5yef",
       "text": "Kartenlücken: Canyon-Fluss und Vinewood-Haus sichtbar",
       "done": false
      },
      {
       "id": "14iasoo",
       "text": "Auf NPC schießen / Auto klauen → keine Sterne, keine KI-Polizei",
       "done": false
      },
      {
       "id": "1ybedod",
       "text": "Lange sprinten/schwimmen → Ausdauer nie leer",
       "done": false
      },
      {
       "id": "1h4y2kr",
       "text": "Laden-, Job- und Händler-NPC anrempeln und schlagen: bleibt stehen, reagiert nicht, wehrt sich nicht – auch nach erneutem Einstreamen; Ladenraub und Shop weiter nutzbar",
       "done": false
      },
      {
       "id": "1fg0xa9",
       "text": "/anim-Animationen: weicher Übergang; Item benutzen und mit E abbrechen: Animation läuft weich aus",
       "done": false
      },
      {
       "id": "1dygbuq",
       "text": "Sperrzone per Rundmeldung: Kreis blinkt rot/blau, nach Aufheben weg",
       "done": false
      },
      {
       "id": "4qbwfw",
       "text": "Wegpunkt setzen (Karte, Orten): Wegpunkt und Route im IslandV-Blau #4f6c82 (wie das alte Design)",
       "done": false
      },
      {
       "id": "14klcpm",
       "text": "24.12.: Schnee (XMAS) und Fußspuren; 27.12. zurück zum vorherigen Wetter; Ostereier nur Karfreitag–Ostermontag",
       "done": false
      },
      {
       "id": "h5d32p",
       "text": "`/ev create Rennen` → alle bekommen Hinweis; `/eventjoin`; `/ev tp`; `/ev back`",
       "done": false,
       "run": [
        "/ev create Rennen",
        "/eventjoin",
        "/ev tp",
        "/ev back"
       ]
      },
      {
       "id": "1m4kay1",
       "text": "`/ev points Vorname Nachname 5`, `/eventtop`; `/ev reward 1 1000` zahlt aufs Konto; `/ev end` meldet Rangliste",
       "done": false,
       "run": [
        "/ev points Vorname Nachname 5",
        "/eventtop",
        "/ev reward 1 1000",
        "/ev end"
       ]
      }
     ]
    }
   ]
  },
  {
   "title": "7. Charakter",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "11etghm",
       "text": "Elternporträts im Creator sichtbar; Farbpaletten zeigen echte Haar-/Makeup-Farben, Auswahl wirkt sofort",
       "done": false
      },
      {
       "id": "10y65i0",
       "text": "Maus dreht den Charakter flüssig, Mausrad zoomt, Kamera-Knöpfe mit weichem Übergang",
       "done": false
      },
      {
       "id": "1rmhu6j",
       "text": "Regler ziehen: live; Rückgängig nimmt den ganzen Zug zurück; „Zufall Bereich/Alles“, „Zurücksetzen“",
       "done": false
      },
      {
       "id": "gquqst",
       "text": "„Einreisen“ mit nicht angesehenen Bereichen: Hinweis, zweiter Klick reist ein; nach Relog alles gespeichert, Server-Log ohne „Creator-Paket … verworfen“",
       "done": false
      },
      {
       "id": "ljh7w9",
       "text": "Haaransatz: Übergang sichtbar, Tattoos bleiben; andere Spieler sehen ihn (auch nach Friseur)",
       "done": false
      },
      {
       "id": "dptdwe",
       "text": "Friseur: Frisur aus Liste, Farben, Preis stimmt; gekauft wird die zuletzt gewählte Auswahl; zu wenig Bargeld → Hinweis",
       "done": false
      },
      {
       "id": "16lx65v",
       "text": "Schönheitsklinik: nur erlaubte Bereiche; Regler schnell ziehen, danach stimmt das Aussehen",
       "done": false
      },
      {
       "id": "g8qntw",
       "text": "`/recreatechar`: Creator mit eigenem Aussehen, ohne Kleidung-Reiter; „Fertig“ → neues Gesicht, alte Kleidung, alter Ort/Dimension",
       "done": false,
       "run": [
        "/recreatechar"
       ]
      },
      {
       "id": "nyekj1",
       "text": "Während der Neuerstellung ausloggen → beim Login am alten Ort, Creator öffnet sich wieder; `/restorechar` holt das alte Aussehen zurück",
       "done": false,
       "run": [
        "/restorechar"
       ]
      }
     ]
    }
   ]
  },
  {
   "title": "8. Kampf und Anti-Cheat",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "7ymszb",
       "text": "Kopfschuss mit Pistole, Gewehr und Sniper macht nicht mehr Schaden als ein Körpertreffer",
       "done": false
      },
      {
       "id": "lhogzt",
       "text": "Normal spielen (laufen, fahren, fliegen, Fallschirm, Boot, Zug, getragen werden, Garage, Häuser, Jumppoints, Respawn): keine „Verdacht“-Meldungen",
       "done": false
      },
      {
       "id": "1k92h0e",
       "text": "30 s geradeaus sprinten → keine Meldung, kein Checkpoint-Prison",
       "done": false
      },
      {
       "id": "eztr1f",
       "text": "Admin: /tp, /goto, /gethere, /getveh mit Insassen, Noclip im Admindienst – keine Meldungen",
       "done": false
      },
      {
       "id": "o13t6o",
       "text": "Halloween-Event: Fahrzeug-Explosionen lösen nichts aus",
       "done": false
      },
      {
       "id": "1ilkcrf",
       "text": "Kopfschuss-Quote: mit /acinfo prüfen, ob Kopftreffer erkannt werden (`hitComponent` 20)",
       "done": false
      },
      {
       "id": "1ffpcyd",
       "text": "Godmode-Prüfung: Schusswechsel, Medikit/Weste im Kampf, Paintball – keine Erkennung",
       "done": false
      },
      {
       "id": "nvy3iy",
       "text": "Großer Geldzugang (z. B. Hausverkauf) → nur Hinweis „Geldsprung“ im Team, keine Strafe",
       "done": false
      },
      {
       "id": "1ceoqz2",
       "text": "Prison: Waffe ziehen und Inventar öffnen geht nicht; nach Entlassung Waffen wieder da",
       "done": false
      },
      {
       "id": "46cz3r",
       "text": "Checkpoint-Prison: Bereich verlassen, ins Fahrzeug steigen, Relog – jeweils zurück am Start",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "9. Admin und Support",
   "groups": [
    {
     "title": "Befehle",
     "items": [
      {
       "id": "vppp5d",
       "text": "`/veh`, `/dv`, `/fixveh`, `/getveh`, `/gotoveh`, `/revive`, `/reviveall`, `/uncuff`, `/rocket`, `/giveitem`",
       "done": false,
       "run": [
        "/veh",
        "/dv",
        "/fixveh",
        "/getveh",
        "/gotoveh",
        "/revive",
        "/reviveall",
        "/uncuff",
        "/rocket",
        "/giveitem"
       ]
      },
      {
       "id": "ddd52n",
       "text": "`/createdv` und `/refreshvehicles` (Testserver, Level 7)",
       "done": false,
       "run": [
        "/createdv",
        "/refreshvehicles"
       ]
      },
      {
       "id": "7mbc1t",
       "text": "`/warn`, `/warns`, `/unwarn`: Verwarnung beim Spieler, Liste, Zurücknehmen zählt neu",
       "done": false,
       "auto": [
        "cmd:/warn",
        "cmd:/warns",
        "cmd:/unwarn"
       ],
       "run": [
        "/warn",
        "/warns",
        "/unwarn"
       ]
      },
      {
       "id": "19s0o79",
       "text": "`/tban Vorname Nachname 1 Test`: Spieler nach 10 s getrennt, Login nennt Ablaufdatum, danach wieder möglich; `/unban` hebt auch den Zeitbann auf",
       "done": false,
       "run": [
        "/tban Vorname Nachname 1 Test",
        "/unban"
       ]
      },
      {
       "id": "rbetek",
       "text": "`/acinfo`, `/acpardon`, `/acrelease` (Prison beendet, Geld erstattet, Akte −1), `/acnote`, `/acset`; `/cpjail` mit 1–8 Checkpoints",
       "done": false,
       "run": [
        "/acinfo",
        "/acpardon",
        "/acrelease",
        "/acnote",
        "/acset",
        "/cpjail"
       ]
      },
      {
       "id": "1hcz0jv",
       "text": "`/fraktionsfahrzeuge`: Setzen (Fraktion, Garage, Modell, Menge) → Fahrzeuge in der Fraktionsgarage; Übersicht; Löschen mit Bestätigung (auch ausgeparkt verschwindet)",
       "done": false,
       "run": [
        "/fraktionsfahrzeuge"
       ]
      }
     ]
    },
    {
     "title": "Rechte und Protokoll",
     "items": [
      {
       "id": "v78mu9",
       "text": "`/rechte` (nur Projektleiter): Suche/Kategorie, Häkchen wirken sofort, Rang zurücksetzen",
       "done": false,
       "auto": [
        "cmd:/rechte"
       ],
       "run": [
        "/rechte"
       ]
      },
      {
       "id": "1qako57",
       "text": "Ohne gesetzte Häkchen darf jeder Rang genau das, was er vorher durfte (Supporter /kick ja, /ban nein)",
       "done": false
      },
      {
       "id": "10qcrq7",
       "text": "Zusatzrolle vergeben (Eventverwaltung, Gamedesign) → Meldung, Befehle erlaubt; Entziehen wirkt sofort",
       "done": false
      },
      {
       "id": "1j9s9l4",
       "text": "Admin-Log: jede Admin-Handlung erscheint, mit Rang, Ort, Dimension und Ziel-Account; Discord-Kanal `admin` bekommt sie gesammelt",
       "done": false
      }
     ]
    },
    {
     "title": "Support-Laptop (Adminpanel)",
     "items": [
      {
       "id": "zb573l",
       "text": "Spielerliste → Adminpanel: breit, Daten, Verwarnungen, letzte Admin-Aktionen, Kopfzeile sichtbar",
       "done": false
      },
      {
       "id": "1v0qssa",
       "text": "Rang 3: nur Teleport/Kick/Verwarnen/Chat; Rang 7: alles",
       "done": false
      },
      {
       "id": "hinktf",
       "text": "Geld geben/nehmen (Bar/Bank) mit Grund, Spieler bekommt Hinweis, Admin-Log mit Vorher/Nachher",
       "done": false
      },
      {
       "id": "10q4squ",
       "text": "Teleport an Koordinaten, Admin-Knast, CP-Prison, Charakter neu erstellen aus dem Fenster",
       "done": false
      },
      {
       "id": "j2fsdc",
       "text": "Zeitbann mit Dauer und Grund (ab Rang 4): Spieler wird gekickt, Login danach gesperrt",
       "done": false
      },
      {
       "id": "ebmwb3",
       "text": "Charaktere: „x von y erlaubt“ sichtbar; Anzahl setzen (ab Rang 6, in /rechte änderbar), weniger als vorhandene nicht wählbar; Admin-Log",
       "done": false
      },
      {
       "id": "1ihp65y",
       "text": "Anti-Cheat-Akte ab Rang 3; Vermerk setzen/löschen; Rang 6 „Strafe aufheben“/„Akte zurücksetzen“ erst nach zweitem Klick",
       "done": false
      },
      {
       "id": "r0dy9t",
       "text": "Reiter „Anti-Cheat“: Schwellen sichtbar; ab Rang 8 speichern, ungültige Werte abgelehnt; Admin-Log",
       "done": false
      }
     ]
    },
    {
     "title": "Einstellungen und Balancing",
     "items": [
      {
       "id": "rrfbhn",
       "text": "`/settings`: ohne Rang 8 abgelehnt; Payday-Intervall 30 min, Gangwar-Cooldown wirken; ungültige Zahl abgelehnt; „Standard“ setzt zurück; nach Neustart erhalten; Admin-Log vorher/nachher",
       "done": false,
       "auto": [
        "cmd:/settings"
       ],
       "run": [
        "/settings"
       ]
      },
      {
       "id": "6vyzxw",
       "text": "`/balance`: Rang 7 ansehen, Rang 8 ändern; Faktor Pistol 0,5 spürbar; Rückgängig; Admin-Log/Webhook mit Vorher/Nachher",
       "done": false,
       "auto": [
        "cmd:/balance"
       ],
       "run": [
        "/balance"
       ]
      },
      {
       "id": "1awkchi",
       "text": "Handling sultan `fBrakeForce`/`fInitialDriveForce` → als Fahrer sofort spürbar; leer → Standard; Neu-Einsteigen übernimmt Werte",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "10. Gesamt-Fehleranalyse (12.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1svuqxe",
       "text": "Pistole + Heavy Pistol: mit einer schießen, beide einpacken – Magazine entsprechen der tatsächlich übrigen Munition",
       "done": false
      },
      {
       "id": "17ouy1d",
       "text": "Revolver/Machinepistol/Mk2-Waffen: Munition wird beim Schießen korrekt abgezogen (Munitionstyp-Zuordnung)",
       "done": false
      },
      {
       "id": "5fj8wy",
       "text": "Fahrzeugschlüssel weitergeben, Server neu starten: Schlüsselinhaber kann auf-/abschließen und starten",
       "done": false
      },
      {
       "id": "d5gegv",
       "text": "Lagerhalle/Fahrzeug per Makler verkaufen: alte Schlüssel funktionieren nicht mehr",
       "done": false
      },
      {
       "id": "1x7yikv",
       "text": "Fraktionskasse abheben bei knappem Stand: kein Minus",
       "done": false
      },
      {
       "id": "1gen1qn",
       "text": "Im X-Menü sterben: danach Kamera frei, X/N funktionieren wieder",
       "done": false
      },
      {
       "id": "1cq4orl",
       "text": "Handy offen, aus dem Fahrzeug geworfen: Mauszeiger weg, Handy-Animation endet",
       "done": false
      },
      {
       "id": "10afcrn",
       "text": "Gefesselt mit offenem Handy: Fesselanimation bleibt",
       "done": false
      },
      {
       "id": "1ipvgys",
       "text": "Admindienst verlassen mit Noclip: Noclip und Unsichtbarkeit aus",
       "done": false
      },
      {
       "id": "nipbwe",
       "text": "Notruf annehmen/Rundmeldung außer Dienst: abgelehnt",
       "done": false
      },
      {
       "id": "2mfqtu",
       "text": "Inhaftieren, danach Bußgeld-Mail bezahlen: kein Geld abgebucht",
       "done": false
      },
      {
       "id": "6ipnui",
       "text": "Gruppenanruf, Teilnehmer stirbt: aus dem Anruf entfernt",
       "done": false
      },
      {
       "id": "1fmqynd",
       "text": "SMS an neue Nummer, sofort zweite SMS: beide kommen an",
       "done": false
      },
      {
       "id": "bk60x9",
       "text": "ATM: Betrag mit Komma („50,5“) einzahlen/überweisen funktioniert",
       "done": false
      },
      {
       "id": "1pqiqg2",
       "text": "Megafon im Dienst, Dienst beenden: Reichweite zurück auf Normal",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "11. Rekrutenrang und Fraktionssperre (12.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1blt7f0",
       "text": "SAPD/SAMD/Army einladen: neues Mitglied hat Rang 0, Laptop/Ausweis zeigen „Rekrut“; Befördern auf Rang 1 möglich, Herabstufen unter 1 nicht",
       "done": false
      },
      {
       "id": "2dmt70",
       "text": "Rekrut (Rang 0) kündigen: keine Fraktionssperre, sofort neu einladbar",
       "done": false
      },
      {
       "id": "2pgd2g",
       "text": "Rang 1 am selben Tag kündigen: 7 Tage Sperre; nach 3–7 Tagen: 3 Tage; nach mehr als 7 Tagen: keine",
       "done": false
      },
      {
       "id": "icyx6z",
       "text": "FIB/DOJ/DMV/Gang einladen: weiterhin Rang 1, alte Sperrregel",
       "done": false
      },
      {
       "id": "haz9yw",
       "text": "Support-Laptop → Spieler: „Fraktionssperre bis …“ sichtbar, „Fraktionssperre aufheben“ hebt sie auf (nur mit Recht remfs, in /rechte einstellbar)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "12. Offene Punkte und Migrationen V032–V040 (12.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "qv0a2q",
       "text": "Serverstart: Konsole zeigt V032–V040 ohne FEHLER-Zeilen (Backup vorher angelegt)",
       "done": false
      },
      {
       "id": "155wrz7",
       "text": "FIB-Einladung: neues Mitglied ist „Rekrut“; Kündigung als Rekrut ohne Sperre, ab Rang 1 gestaffelt",
       "done": false
      },
      {
       "id": "1a3mlks",
       "text": "Gang-Einladung: „Rekrut“; Kündigung als Rekrut nach 1 Tag → 7 Tage Sperre",
       "done": false
      },
      {
       "id": "1smli71",
       "text": "Darknet-Kick nach 5 Tagen → 3 Tage Sperre; Darknet-Logos sichtbar",
       "done": false
      },
      {
       "id": "12ajmfq",
       "text": "Charaktererstellung bis „Fertig“ normal durchlaufen",
       "done": false
      },
      {
       "id": "1gaq1mh",
       "text": "Fahrzeug parallel einparken und abschleppen lassen → Meldung „passiert gerade schon etwas“",
       "done": false
      },
      {
       "id": "a8c3e2",
       "text": "Labor aufbrechen: Beute 5–15 %, auch aus Lagern von Offline-Mitgliedern; nach 30 min kein Zugriff mehr",
       "done": false
      },
      {
       "id": "1s27wq4",
       "text": "Zwei Läden kurz hintereinander überfallen → zweiter Raub mit Restzeit abgelehnt",
       "done": false
      },
      {
       "id": "1m6w2qq",
       "text": "Fraktion: Chat-Sperre während Eingabefenster (chat_disable) und Freigabe danach",
       "done": false
      },
      {
       "id": "1am61ff",
       "text": "`/monitor` als Admin; Discord-Warnung bei hohem Lag (optional)",
       "done": false,
       "auto": [
        "cmd:/monitor"
       ],
       "run": [
        "/monitor"
       ]
      },
      {
       "id": "bmdzhb",
       "text": "Fraktionsbank: Rang 10 hebt über 50.000 $/Tag ab → abgelehnt mit Restlimit; Leitung bekommt Meldung ab 25.000 $",
       "done": false
      },
      {
       "id": "187k0ir",
       "text": "Items 322–376 im Inventar sichtbar (Beamtenwaffen beim Einpacken)",
       "done": false
      },
      {
       "id": "1lw9a7y",
       "text": "Szenarien Humane Labs, Staatsbank, Fleeca: Startpunkte und Lager erreichbar, Meldung an Staat",
       "done": false
      },
      {
       "id": "1x4elpz",
       "text": "Weed: Erntemenge nach Neustart unverändert",
       "done": false
      },
      {
       "id": "f39mq5",
       "text": "Fort Zancudo: Army-Fahrzeuge landen nach Kauf in „Fort Zancudo Garage Fraktion“",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "13. Neue Systeme (12.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "r9ob3c",
       "text": "Serverstart: V041–V044 ohne FEHLER; Stichprobe Umlaute (jobs: „Gärtner“), Zancudo-Tore für Army",
       "done": false
      },
      {
       "id": "lhw9jk",
       "text": "Log-Aufbewahrung: am Folgetag Konsole 05:00 „Log-Aufbewahrung“ prüfen; Backup-Datei .sql.gz vorhanden",
       "done": false
      },
      {
       "id": "1ba2jse",
       "text": "`/acstats 7` liefert Auswertung",
       "done": false,
       "auto": [
        "cmd:/acstats"
       ],
       "run": [
        "/acstats 7"
       ]
      },
      {
       "id": "otrug6",
       "text": "Trucker/Lieferfahrer/Bus: Job im Rathaus annehmen, Depot, eine Tour fahren, Lohn im Payday; Koordinaten (Depots, Haltestellen) prüfen",
       "done": false
      },
      {
       "id": "1y5xsfb",
       "text": "`/support Text` → Ticket im Support-Laptop, übernehmen, antworten, Spieler sieht Antwort, `/ticket 1 Text`",
       "done": false,
       "run": [
        "/support Text",
        "/ticket 1 Text"
       ]
      },
      {
       "id": "1mrdawc",
       "text": "Tablet → Marktplatz: Anzeige aufgeben (Gebühr), suchen, löschen; Moderation mit Grund",
       "done": false
      },
      {
       "id": "1bg1n9t",
       "text": "Neuer Charakter: Tutorial nach Intro, alle 7 Wegpunkte, Belohnung einmal; `/tutorial skip`",
       "done": false,
       "auto": [
        "cmd:/tutorial",
        "event:tutorial_skip"
       ],
       "run": [
        "/tutorial skip"
       ]
      },
      {
       "id": "t36u3y",
       "text": "`/gebiet setzen 3 13` → Kreis in Gangfarbe; Einkommen (Schnellmodus 2 min); `/gebiete`, `/schutzgeld` an Shop 13",
       "done": false,
       "run": [
        "/gebiet setzen 3 13",
        "/gebiete",
        "/schutzgeld"
       ]
      },
      {
       "id": "5tghpw",
       "text": "Mietwagen am LSIA mieten, abschließen (L), Motor (O), Rückgabe mit Kaution; `/firmenverleih`",
       "done": false,
       "run": [
        "/firmenverleih"
       ]
      },
      {
       "id": "cxrexb",
       "text": "Dietrich an NPC-Wagen: aufbrechen, im Wagen kurzschließen, beim Hehler (Gang) verkaufen; Spielerfahrzeug → Alarm + Leitstelle",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "14. Fehlerrunde (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "k10ep2",
       "text": "FIB-Mitglied im Dienst suspendieren → Dienstwaffen weg, Zivilwaffen bleiben; dasselbe bei GTF-Entzug und Army/DOJ-Kündigung",
       "done": false
      },
      {
       "id": "xeuhnu",
       "text": "Neuer Charakter: Creator abschließen, herumlaufen, reconnecten → Position gespeichert",
       "done": false
      },
      {
       "id": "m88i8n",
       "text": "Waffe nachladen/Resync (F8 `iv:weapon:resync` bzw. Waffenwechsel) → Munition bleibt gleich; Munitionsanzeige nach Schüssen korrekt (Cap je Typ)",
       "done": false
      },
      {
       "id": "1hnigp9",
       "text": "Friseur: Zahlung abbrechen → altes Aussehen, Fenster zu, beweglich",
       "done": false
      },
      {
       "id": "obvdjo",
       "text": "Rang 0: Payday-Lohn, Ausrüstung am Spind, Einzahlen in Fraktionsbank; Akteneintrag löschen verweigert",
       "done": false
      },
      {
       "id": "59wv2l",
       "text": "Paintball: kurz vor Rundenende sterben → am Eingang lebendig",
       "done": false
      },
      {
       "id": "dxwzpd",
       "text": "Kleidungsmenü (Kleidung an/aus) offen → laufen möglich",
       "done": false
      },
      {
       "id": "1knqnbs",
       "text": "Funk: Taste drücken → sofort hörbar, loslassen → sofort stumm",
       "done": false
      },
      {
       "id": "aisio",
       "text": "Firmen-Mietwagen: anderes Firmenmitglied kann nicht einsteigen/einparken; Kaution bei Rückgabe",
       "done": false
      },
      {
       "id": "143tesw",
       "text": "Routenjob: normale Tour bezahlt; Teleport zum Ziel → ohne Lohn",
       "done": false
      },
      {
       "id": "t95c9d",
       "text": "Gangwar an Ort einer dritten Gang → Gebiet bleibt beim Besitzer",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "15. Entscheidungen 13.12.2026",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "gptsc8",
       "text": "Serverstart: V045 (Jumppoint 22 → Army) und V046 ohne FEHLER",
       "done": false
      },
      {
       "id": "1gmjd20",
       "text": "Visum 3: Einladung annehmen → Rang 0; Beförderung auf Rang 1 mit Visum 3 abgelehnt (Staat ab 4, Gang ab 5)",
       "done": false
      },
      {
       "id": "1tzzxg9",
       "text": "Payday als Rekrut: 90 % des Rang-1-Lohns",
       "done": false
      },
      {
       "id": "a9wi9",
       "text": "Dritten Verarbeiter befüllen → Meldung „höchstens 2“; Gold seltener",
       "done": false
      },
      {
       "id": "c04g4k",
       "text": "Camper: Besitzer/Gang offline → kocht nicht; zwei Camper einer Gang → nur einer kocht",
       "done": false
      },
      {
       "id": "1b52f6y",
       "text": "Busfahrer ohne Personenbeförderungsschein → abgelehnt",
       "done": false
      },
      {
       "id": "y2wqzt",
       "text": "Diebstahl Spielerfahrzeug: Eigentümer + Schlüsselinhaber bekommen Wegpunkt, LSPD-Laptop Notruf „Modell (Kennzeichen)“ mit Route; teures Auto dauert länger",
       "done": false
      },
      {
       "id": "sjvy7m",
       "text": "Gestohlenes Auto in der Verwahrstelle: „kostenlos abholen“, auch nach Serverneustart",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "16. Neue Systeme und Wünsche 13.12.2026",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1veb8yq",
       "text": "Serverstart: V047–V054, V056, V058 ohne FEHLER; Index `uq_characters_dienstnummer` vorhanden",
       "done": false
      },
      {
       "id": "pkrb4s",
       "text": "Unsichtbarer Berg (Tongva Hills): GTA komplett neu starten, dann `/mapdiag` an der Stelle, Ausgabe weitergeben; `/mapdiag ipl hei_cs1_05 aus/an`; zusätzlich `/mapdiag weston an` am Anwesen (ca. -2600/1875/166): Hang und Anwesen sichtbar/begehbar? Ergebnis (Weston-Kandidaten aktiv x/15) weitergeben, danach `/mapdiag weston aus`",
       "done": false,
       "run": [
        "/mapdiag",
        "/mapdiag ipl hei_cs1_05 aus/an",
        "/mapdiag weston an",
        "/mapdiag weston aus"
       ]
      },
      {
       "id": "16jt6o4",
       "text": "Marktplatz: Klick auf fremde Nummer → Handy-Anrufansicht; Inserent nur „V. N.“; Gebühr nur vom Konto, bei zu wenig Guthaben nichts gebucht",
       "done": false
      },
      {
       "id": "18s06r6",
       "text": "Laptop-Übersicht/Mitgliederliste, Taxi-App: Nummer anklicken ruft an; Leitstellen-Notruf-Button weiter ok",
       "done": false
      },
      {
       "id": "11kbyoa",
       "text": "Sperrzone mit Kartenmarker → am Marker; ohne → an eigener Position; Farben nur minimal dunkler",
       "done": false
      },
      {
       "id": "yvdr6a",
       "text": "Support-Chat zum Ticket: Zeilen beider Seiten sofort im Ticketverlauf; App-Antwort einmal; /close, „erledigt“, Logout beenden sauber",
       "done": false
      },
      {
       "id": "twh0oa",
       "text": "Dienstnummer als R10 setzen/entfernen (auch offline), doppelte Nummer abgelehnt, unter R10 keine Box",
       "done": false
      },
      {
       "id": "1jl45n2",
       "text": "F2/F3: Handy rechts, Tablet links in der Hand, für andere sichtbar; weg bei Schließen, Tod, Fesseln, Einsteigen, Ragdoll, Disconnect",
       "done": false
      },
      {
       "id": "1wrs57m",
       "text": "Kredit: Auto/Haus finanzieren, Rate im Payday, 3 Mahnungen → Pfändung, Tilgung, Verkaufssperre",
       "done": false
      },
      {
       "id": "1csbw2s",
       "text": "Hypothek (Schnellmodus): Haus mit 3 Mahnungen → Hypothek-Meldung + Handy, roter Hinweis an der Haustür, Erinnerungen, `/kredit` auslösen bzw. `/kredit automatisch an`, ohne Auslösen nach 20 min verstaatlicht (Auszahlung, Meldung beim nächsten Login), `/hypothekverlaengern`",
       "done": false,
       "run": [
        "/kredit",
        "/kredit automatisch an",
        "/hypothekverlaengern"
       ]
      },
      {
       "id": "1qyw0vf",
       "text": "Jagd: Jagdschein (DMV), Gewehr kaufen, Tiere im Gebiet, Ausnehmen mit Messer, Wilderei-Notruf, Wildhändler; Fisch-/Rohstoffhändler führen wieder Items",
       "done": false
      },
      {
       "id": "1xoa4iv",
       "text": "Erfolge: Profil → Erfolge, Freischaltmeldung, /erfolge",
       "done": false
      },
      {
       "id": "1wf8e4v",
       "text": "Weazel News: `weazel.businessId` setzen, Artikel schreiben/veröffentlichen, Werbung buchen, Moderation im Support",
       "done": false
      },
      {
       "id": "1e5bl96",
       "text": "Lifeinvader: Kategorie, Melden, Moderation, Anzeige nach Neustart noch da; Geldfluss-Reiter",
       "done": false
      },
      {
       "id": "967c1i",
       "text": "Lotterie, Scheidung, Haftbefehl (Ausstellen, Vollstrecken über Zelle), Taxameter, Nagelband, Boombox-Ton (Sender eintragen)",
       "done": false
      },
      {
       "id": "1aazppw",
       "text": "Bau: /creategarage wirkt sofort, /buildlist, /buildmove, /buildremove mit Abhängigkeitssperre; /tuerlog als Leitung",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "17. Wünsche Runde 2 (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1rav9o",
       "text": "Megafon: B hört A bei ca. 60 m, bei ca. 70 m nicht",
       "done": false
      },
      {
       "id": "9bo2zd",
       "text": "Funk Kanal 200, kurzer PTT: Name erscheint sofort im HUD",
       "done": false
      },
      {
       "id": "1auxx8r",
       "text": "NativeUI ohne Mauszeiger: Pfeile (auch halten), Enter, ESC/Backspace; Funk und GTA-Handy reagieren nicht",
       "done": false
      },
      {
       "id": "op1bt1",
       "text": "FIB-Lobby (ca. 105/-745/45): Erdgeschoss sichtbar, Jumppoints 2 und 12; `/mapdiag` zeigt FIBlobby aktiv",
       "done": false,
       "run": [
        "/mapdiag"
       ]
      },
      {
       "id": "1ty7592",
       "text": "L außen: Auf = 2× Hupe + alle Lichter, Zu = 1× Hupe + kurzes Licht; innen nur Lichter; zweiter Spieler sieht/hört es",
       "done": false
      },
      {
       "id": "4k42mt",
       "text": "Aufschließen und sofort wieder abschließen → Abschließsignal (1× Hupe) kommt trotzdem; L schnell mehrmals → kein Hupkonzert, letztes Signal passt zum Schloss",
       "done": false
      },
      {
       "id": "1d93203",
       "text": "Akte anlegen (FIB/SAPD/DOJ/Army, Alt und Neu): Kategorien scrollen, „Vergeben“ sichtbar und wirksam",
       "done": false
      },
      {
       "id": "6hb0sz",
       "text": "Hypothek (Schnellmodus 20 min): Beginn nach 3 verpassten Raten, Erinnerungen, Login-Meldung, Auslösen, Opt-in, Verstaatlichung offline, `/hypotheken`, `/hypothekverlaengern`",
       "done": false,
       "auto": [
        "cmd:/hypotheken",
        "cmd:/hypothekverlaengern"
       ],
       "run": [
        "/hypotheken",
        "/hypothekverlaengern"
       ]
      },
      {
       "id": "1421p41",
       "text": "Flugzeugträger (Jumppoint 99) und Mount-Zonah-Untergeschoss (Jumppoint 18) prüfen",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "18. Wünsche Runde 3 (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "88v5sk",
       "text": "Funk mit Spielern verschiedener Fraktionen: Fraktionsfarben, ohne Fraktion weiß",
       "done": false
      },
      {
       "id": "1g2vq8y",
       "text": "Special-Duty funkt: Codename schwarz auf hellem Feld, Klarname nirgends",
       "done": false
      },
      {
       "id": "1nmbw21",
       "text": "PTT loslassen / Dauerfunk aus: grau, nach ca. 1,5 s ausgeblendet; Werte in /settings → Funk wirken sofort",
       "done": false
      },
      {
       "id": "220amf",
       "text": "Mehr als 5 Funker: höchstens 5 Namen, Vielredner oben",
       "done": false
      },
      {
       "id": "1nluavr",
       "text": "Zweiter Kredit wird abgelehnt (Hinweis im Finanzierungsfenster); mit loans.maxActivePerCharacter = 2 möglich",
       "done": false
      },
      {
       "id": "hno9p2",
       "text": "/settings: einige neue Werte ändern (garage.impoundFee, inventory.eatDrinkCooldownMinutes, heat.bribeCost) und Wirkung ohne Neustart prüfen; „Standard“ setzt zurück",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "19. Wünsche Runde 4 (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "z62dqu",
       "text": "Serverstart: V059–V061 ohne FEHLER",
       "done": false
      },
      {
       "id": "1nd4vn",
       "text": "Weston-Anwesen: `/mapdiag weston an` lädt Hang/Anwesen (ingame bestätigt 13.12.2026)",
       "done": true,
       "run": [
        "/mapdiag weston an"
       ]
      },
      {
       "id": "176fa3c",
       "text": "FIB „Gesucht“: Personen ab 1 HE, ab 30.000 $ und mit Haftbefehl, auch offline; Klick öffnet Akte; Liste scrollt",
       "done": false
      },
      {
       "id": "uekiqd",
       "text": "FIB R10 Verwaltung → Suspendierungen: suspendieren (Grund, Dauer/unbefristet), Ziel sofort außer Dienst, Dienst/Spezialdienst/Zivildienst gesperrt, aufheben",
       "done": false
      },
      {
       "id": "1ysmmpk",
       "text": "Lotto: Los 50.000 $, zweites abgelehnt; 19:00–19:45 gelbe Erinnerungen; 20:00 Ankündigung ohne Namen; Gewinner-Meldung",
       "done": false
      },
      {
       "id": "eq7mrb",
       "text": "Kick/Kündigung/`/sf`-Wechsel: Dienstnummer und Codename leer, Verlauf „Austritt“/„Admin /sf“",
       "done": false,
       "run": [
        "/sf"
       ]
      },
      {
       "id": "6k5w76",
       "text": "Special-Duty mit Codename funkt: Codename im HUD",
       "done": false
      },
      {
       "id": "1rq9ksk",
       "text": "Testserver: X ins Leere → eigenes Menü (fesseln/lösen, Geld geben, durchsuchen), Lizenz/Haftbefehl an sich selbst, `/ban` auf sich abgelehnt",
       "done": false,
       "run": [
        "/ban"
       ]
      },
      {
       "id": "1wkxgdr",
       "text": "Funk-Farben: FIB dunkler, GOV hellgrau, Army sandfarben",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "20. Wünsche Runde 5 (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1svfa0w",
       "text": "FIB Gesucht: nur Online-Spieler, Reiter „Ortung“ weg, „Orten“ je Zeile setzt Wegpunkt, Namensfeld oben ortet beliebige Online-Spieler, Liste scrollt (Alt/Neu)",
       "done": false
      },
      {
       "id": "t906g",
       "text": "Special Units › Verwaltung: Rang 10 / Chief setzt Codename (nur Namensteil, Präfix fest), doppelt abgelehnt (auch offline), Entfernen, Liste scrollt",
       "done": false
      },
      {
       "id": "1mxc9js",
       "text": "Suspendieren/Aufheben: E-Mail bei Betroffenem und Leitung (auch offline), Abzeichen „von X“ in Mitgliederlisten, Grund Pflicht in allen Apps",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "21. Wünsche Runde 6 (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1a7saza",
       "text": "Serverstart: V062 ohne FEHLER",
       "done": false
      },
      {
       "id": "1ncvqki",
       "text": "FIB Gesucht: „Person orten“-Feld oben wie früher, Liste darunter HE ↓ dann Bußgeld ↓",
       "done": false
      },
      {
       "id": "wo70b6",
       "text": "Special-App Verwaltung: Chief ankreuzen (ersetzt alten), Commander max. 3, Leitung-Häkchen gesperrt, Zähler stimmen",
       "done": false
      },
      {
       "id": "1ehb8k1",
       "text": "Commander/Chief: Codename ändern, in Fraktions-App Spieler in Unit aufnehmen/entfernen (Entfernen gibt Codename/Rollen frei)",
       "done": false
      },
      {
       "id": "kmhhne",
       "text": "/settings: specialUnit.maxMembers/maxChiefs; fraction.memberCap.* und memberCapBad (Einladung abgelehnt bei voll, /sf nur Hinweis)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "22. Wünsche Runde 7 (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1pgk511",
       "text": "Weston-Anwesen ohne `/mapdiag`: nach Serverneustart und GTA-Neustart Hang/Anwesen sofort da, kein Durchfallen; aus der Ferne (> 200 m) keine falschen LODs/Flackern",
       "done": false,
       "run": [
        "/mapdiag"
       ]
      },
      {
       "id": "czpfut",
       "text": "GOV Rang 1–11 im Dienst: GOV-App sichtbar, keine Rang-/Kick-Knöpfe; Army Rang 1–11 entsprechend Army-App",
       "done": false
      },
      {
       "id": "zi3al5",
       "text": "Akte: Eintrag mit Hafteinheiten löschen → keine Mail; reines Bußgeld vergeben/löschen → Bußgeld- bzw. Erlass-Mail",
       "done": false
      },
      {
       "id": "1wwknvs",
       "text": "Secret-Service-/SF-Chief oder -Commander unter Rang 12: in der eigenen App Spieler in die Unit aufnehmen/entfernen",
       "done": false
      },
      {
       "id": "h6wru0",
       "text": "FIB R10: in LSPD/LSMC/DMV/GOV-App und FIB-App → Verwaltung → Mitglied „Verwalten“ → „Suspendieren“: Grund + Dauer (Std./Tage, Schnellwahl) bzw. unbefristet, Liste zeigt danach sofort das Abzeichen; ohne Grund abgelehnt",
       "done": false
      },
      {
       "id": "242iyc",
       "text": "Suspendierten erneut öffnen: Stand „bis …/unbefristet“, „von X“, Grund sichtbar; „Aufheben“ mit/ohne Grund, Liste aktualisiert; „Neu festlegen“ ersetzt die Dauer",
       "done": false
      },
      {
       "id": "19krcab",
       "text": "FIB-Verwaltungsreiter: kein Suchfeld/Formular mehr; Übersicht „Aktuell suspendiert“ mit Aufheben und „Letzte Vorgänge“ funktioniert; Suspendieren-Knopf weiterhin nur ab fib.suspendMinRank sichtbar (Alt/Neu-Design)",
       "done": false
      },
      {
       "id": "j6j16",
       "text": "`/checkliste` auf dem Testserver öffnet das Fenster (Maus an, ESC/X schließt); ohne `islandv_testserver true` kommt „Nur auf dem Testserver verfügbar.“",
       "done": false,
       "auto": [
        "cmd:/checkliste",
        "event:checklist_opened"
       ],
       "run": [
        "/checkliste"
       ]
      },
      {
       "id": "inawnv",
       "text": "Checkliste: ok/Fehler und Notiz setzen, nach Relog noch da mit Name und Uhrzeit; zweiter Tester sieht die Änderung sofort",
       "done": false
      },
      {
       "id": "1t5p4h7",
       "text": "Checkliste: Suche, Filter, Auf-/Zuklappen, Fortschritt stimmen; „Ergebnisse kopieren“ lässt sich einfügen; Fenster öffnet ohne Verzögerung",
       "done": false
      },
      {
       "id": "10wadfd",
       "text": "Account: Bestehender Account verbindet automatisch ohne Login-Fenster; Discord-App geschlossen → Abweisung beim Verbinden mit Hinweis",
       "done": false
      },
      {
       "id": "1aehqg",
       "text": "Account: RageMP-Account einmalig mit Name + altem Passwort verknüpfen → danach automatisch",
       "done": false
      },
      {
       "id": "1hd3umk",
       "text": "Account: Neuer Spieler „Neuen Account erstellen“ → Name aus Discord; nicht im Discord → Abweisung mit Einladungslink (Bot eingerichtet, Log „Discord-Mitgliedsprüfung aktiv“)",
       "done": false
      },
      {
       "id": "m5f5ex",
       "text": "Account: zweiter Account vom selben PC → Team bekommt Multiaccount-Hinweis, kein Kick; gebannte Discord-ID mit neuer Lizenz → gebannt",
       "done": false
      },
      {
       "id": "17cm5f4",
       "text": "Account-Name: Discord-Anzeigenamen ändern, neu verbinden → Accountname (Teamchat/Admin-Meldungen, Support-Laptop) zeigt den neuen Namen; log_admin-Eintrag „Accountname“ alt → neu; Charaktername unverändert",
       "done": false
      },
      {
       "id": "usonv3",
       "text": "Account-Name: Discord-Name eines anderen Accounts annehmen → Name mit Zahl (z. B. „Max2“), beim nächsten Login bleibt er gleich; `auth.discordNameSync` aus → keine Änderung",
       "done": false
      },
      {
       "id": "1izl1sz",
       "text": "Account-Name: Bot-Token entfernt bzw. Discord nicht erreichbar → Login klappt sofort bzw. nach höchstens ca. 2 s, Name unverändert",
       "done": false
      },
      {
       "id": "8vr9i0",
       "text": "Steam: mit laufendem Steam einloggen, danach zweiten Account mit derselben Steam-ID → Team-Hinweis „Steam-ID“ (einmal, nicht bei jedem Login), kein Kick; Account mit dieser Steam-ID bannen → neuer Account mit derselben Steam-ID wird beim Verbinden abgewiesen; ohne Steam verbinden → keine Änderung",
       "done": false
      },
      {
       "id": "dh72ap",
       "text": "Charakter: neuer Account ohne Charakter → Charakterauswahl zeigt direkt das Formular „Neuer Charakter“ (Alt- und Neu-Design); Anlegen → Creator öffnet sich, nach „Fertig“ Spawn am Flughafen mit Intro, 2.500 $ bar / 6.500 $ Bank, Telefonnummer und Konto vorhanden",
       "done": false
      },
      {
       "id": "p5flzm",
       "text": "Charakter: ungültige Eingaben (Leerzeichen, Ziffern, nur Großbuchstaben, unter 18, Name schon vergeben) → rote Meldung im Formular, nichts angelegt; schneller Doppelklick legt nur einen Charakter an",
       "done": false
      },
      {
       "id": "1yxf6q5",
       "text": "Charakter: Account mit 1 Charakter und maxCharacters 1 → kein Knopf „Neuer Charakter“; im Support-Laptop auf 2 setzen, neu verbinden → Knopf da, zweiter Charakter anlegbar, danach wieder weg",
       "done": false
      },
      {
       "id": "undsko",
       "text": "Charakter: Disconnect im Creator nach der Anlage → beim nächsten Login steht der Charakter in der Auswahl und führt wieder in den Creator",
       "done": false
      },
      {
       "id": "kw6kpd",
       "text": "Lotto: `/gotopos 186.81 -893.83 30.71` – NPC steht sauber an der Gebäudefront, Blip „Lotto-Annahme Würfelpark“, E öffnet das Menü",
       "done": false,
       "run": [
        "/gotopos 186.81 -893.83 30.71"
       ]
      },
      {
       "id": "itbzx6",
       "text": "Lotto: vor 19:00 Hinweis auf Verkaufszeit; ab 19:00 Bar/Karte-Auswahl, 50.000 $ abgebucht, zweites Los abgelehnt; weggehen während der Zahlung → Geld zurück",
       "done": false
      },
      {
       "id": "4syjlt",
       "text": "Lotto: Rathaus ohne „Staatslotterie“, Handy-App ohne Kauf-Button mit Verkaufshinweis; Erinnerungen nennen den Stand",
       "done": false
      },
      {
       "id": "1qu72zl",
       "text": "/settings: Kategorienliste scrollt, nichts ragt aus dem Fenster",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "23. Gesamtprüfung (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "16ycerk",
       "text": "FIB Gesucht: kein Orten-Knopf und keine HE-Angabe je Zeile; Zeilenklick öffnet die Akte; Ortungsfeld oben funktioniert",
       "done": false
      },
      {
       "id": "1l37v52",
       "text": "Gefängnis: Häftling einsperren → bleibt die volle Haftzeit in der Zelle",
       "done": false
      },
      {
       "id": "1bug904",
       "text": "Zwei Fraktionseinladungen offen, beide schnell annehmen → nur in einer Fraktion",
       "done": false
      },
      {
       "id": "1qeq53r",
       "text": "Leitung im Dienst kündigt/befördert per Laptop; außer Dienst bzw. suspendiert erneut → Meldung, keine Änderung; Liste und Verwalten-Dialog zeigen sofort den Serverstand",
       "done": false
      },
      {
       "id": "2znoc9",
       "text": "Einsatz: Streifenmitglied im Spezialdienst (Codename) bekommt bei „Anforderung“ Wegpunkt und Text",
       "done": false
      },
      {
       "id": "h59hjk",
       "text": "FIB Rang 9 sieht in LSPD/LSMC/DMV/GOV/ARMY keinen Übersicht-Reiter, Rang 10 schon; FIB außer Dienst bekommt keine Streifen-Updates",
       "done": false
      },
      {
       "id": "yh93n4",
       "text": "Suspendierung aufheben bzw. `/unsuspend` bei nicht Suspendierten → Meldung „nicht suspendiert“, keine Mail",
       "done": false,
       "run": [
        "/unsuspend"
       ]
      },
      {
       "id": "dp4obz",
       "text": "`/dienst Vorname Nachname` auf Spieler mit Zivilwaffen, danach Dienst beenden → Zivilwaffen unverändert, nicht doppelt; log_admin-Eintrag vorhanden (ebenso `/settv`, `/setfs`, `/remfs`, `/sf`)",
       "done": false,
       "run": [
        "/dienst Vorname Nachname",
        "/settv",
        "/setfs",
        "/remfs",
        "/sf"
       ]
      },
      {
       "id": "14b97p1",
       "text": "Leitstelle halten, Spezialdienst beenden → Meldung nennt „(999)“; mit Fraktions-Leitstelle in den Spezialdienst → Fraktionsnummer",
       "done": false
      },
      {
       "id": "1ck274r",
       "text": "Linux-Server: nach dem Start-Backup liegt eine `.sql.gz` (ohne `.sql`) in `~/fivem/backups`, keine „Access to this API has been restricted“-Fehler; ältere Sicherungen werden aufgeräumt",
       "done": false
      },
      {
       "id": "1i9k91c",
       "text": "`/event halloween`: E am Export-Händler, Lotto-Stand, Rathaus funktioniert; an der Lagerhalle öffnet sich nichts",
       "done": false,
       "run": [
        "/event halloween"
       ]
      },
      {
       "id": "11g8rbf",
       "text": "Haus mit Auto in der Hausgarage über den Makler verkaufen → Verkäufer bekommt Meldung und findet das Auto in der nächsten öffentlichen Garage; Käufer kann es nicht ausparken; Mitbewohner mit Hausschlüssel kann Autos des Haushalts weiter ausparken",
       "done": false
      },
      {
       "id": "rwkvxr",
       "text": "Hausgarage mit Limit 1: eigenes Auto aus- und wieder einparken → kein „Garage voll“",
       "done": false
      },
      {
       "id": "45d0sp",
       "text": "Shop: Einkauf wählen, weggehen, dann bezahlen → „Du bist nicht mehr am Laden!“, Geld zurück",
       "done": false
      },
      {
       "id": "1y6a4ty",
       "text": "Staatslotterie im Schnellmodus über mehrere Ziehungen → keine Fehler im Log, Folgeziehung angelegt",
       "done": false
      },
      {
       "id": "v8e9if",
       "text": "Handschuhfach-Tragkraft in /settings auf 5 kg → Anzeige „/5kg“, Verschieben erlaubt 5 kg",
       "done": false
      },
      {
       "id": "1d9b6kj",
       "text": "NPC-Auto unverschlossen, Kurzschließen abbrechen, abschleppen lassen → normale Gebühr",
       "done": false
      },
      {
       "id": "nr5il3",
       "text": "Munition benutzen und währenddessen Waffe einpacken → Meldung, Packungen bleiben; Rucksack auf den Rucksack-Platz ziehen → abgelehnt",
       "done": false
      },
      {
       "id": "1xalucx",
       "text": "Paintball beenden bzw. in der Arena ausloggen, neu einloggen → Paintball-Eingang",
       "done": false
      },
      {
       "id": "92lf2e",
       "text": "Toter Medic am OP-Platz (Live-Server) → keine Behandlung; Fesseln/Durchsuchen zwischen zwei Häusern mit gleichem Interior → nicht möglich",
       "done": false
      },
      {
       "id": "h2i76h",
       "text": "Tickets am Polizeischalter bezahlen → Maus aus, Bewegung möglich; vom Server geschlossenes Fenster (Rauswurf aus Fahrzeug bei offener Tankstelle) → Maus frei; F6 einmal → Maus sofort weg",
       "done": false
      },
      {
       "id": "ff3cjp",
       "text": "Login: bei DB-/Discord-Störung „Neuen Account erstellen“ → spätestens nach 30 s Knöpfe frei bzw. Trennung mit Meldung",
       "done": false
      },
      {
       "id": "1vc13mi",
       "text": "Testcheckliste mit zwei Spielern: Änderungen kommen live; wer das Fenster geschlossen hat, bekommt keine mehr",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "24. Wünsche Runde 8 (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "626yb2",
       "text": "Server startet mit V065 ohne Fehler (Log: keine Meldung „Szenario-Ergebnisse laden fehlgeschlagen“)",
       "done": false
      },
      {
       "id": "1r0fizh",
       "text": "Staatsbank mit einer Badfraktion starten: Meldung „Cap: Staat 10 / Angreifer 10“; HUD „Staat x/10 · Angreifer y/10“ (Staat) bzw. eigener Fraktionsname (Angreifer), Alt- und Neu-Design",
       "done": false
      },
      {
       "id": "1smsno0",
       "text": "Mehr Beamte als erlaubt im Umkreis: Zahl sofort rot; nach 30 s einmal „Cap überschritten (x/y)“ und Team-Meldung, keine Wiederholung",
       "done": false
      },
      {
       "id": "1ngjgaf",
       "text": "Tresor aufbrechen, dann `/szenariocap` (Rang 3): 1 Sieg Angreifer; nächster Start dieser Fraktion: Staat 11",
       "done": false,
       "run": [
        "/szenariocap"
       ]
      },
      {
       "id": "1ewhmop",
       "text": "Starter bricht ab (E, Tod, Fesseln): Staatssieg gespeichert, nächster Start: Angreifer 11",
       "done": false
      },
      {
       "id": "108q75f",
       "text": "`/szenariocap reset <ID>`: Rang 8 → Admin-Log-Eintrag, Bilanz 0; Rang 3 → keine Berechtigung",
       "done": false,
       "run": [
        "/szenariocap reset <ID>"
       ]
      },
      {
       "id": "1ti42m3",
       "text": "Nächster Geldautomat: nach Login genau ein grüner $-Blip „Geldautomat“; zu einem anderen ATM fahren → springt nach höchstens 3 s um, kein zweiter Blip",
       "done": false
      },
      {
       "id": "xxhhu8",
       "text": "/settings `atm.nearestBlip` aus → Blip weg, an → wieder da; Handy → Einstellungen → Blips → „Nächster Geldautomat“ aus/an wirkt sofort und bleibt nach Reconnect",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "25. Neue Systeme Welle 1 (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1cwhjlp",
       "text": "Server startet mit V066–V069 ohne Fehler (Indizes auf Log-Tabellen können beim ersten Start dauern)",
       "done": false
      },
      {
       "id": "jayfwy",
       "text": "Dienstzeit: SAPD in den Dienst, ein paar Minuten laufen, abmelden → Laptop „Dienstzeiten“ zeigt den Abschnitt mit passender Dauer",
       "done": false,
       "auto": [
        "event:laptop_dutytime_open"
       ]
      },
      {
       "id": "4tdwp2",
       "text": "Dienstzeit: im Dienst länger als `dutyTime.afkMinutes` stillstehen (zum Test 1–2) → AFK wächst, gezählte Zeit nicht; im Dienst aus-/einloggen → alter Abschnitt „leave“, neuer läuft; Spezialdienst → eigener Abschnitt",
       "done": false
      },
      {
       "id": "1vu1fuz",
       "text": "Dienstzeit: Leitung (Rang ≥ 10) sortiert die Liste, öffnet Detail; `dutyTime.minHoursSapd` = 1 → Mitglieder darunter rot; Rang 3 sieht keine Mitgliederliste",
       "done": false,
       "auto": [
        "event:laptop_dutytime_detail"
       ]
      },
      {
       "id": "w7e1zl",
       "text": "Kaution: DOJ (Rang ≥ 4, im Dienst) setzt Kaution; Dritter zahlt im Laptop per Karte → Häftling sofort frei, DOJ-Kasse steigt, Aktenvermerk; `/kaution` in bar durch den Häftling; zwei gleichzeitige Zahlungen → nur einer belastet",
       "done": false,
       "auto": [
        "event:laptop_justice_setBail",
        "event:laptop_justice_payBail",
        "cmd:/kaution"
       ],
       "run": [
        "/kaution"
       ]
      },
      {
       "id": "1mrrgt1",
       "text": "Anwalt: DOJ-Leitung erteilt Zulassung an Zivilisten; Anwaltsausweis zeigen; Mandat anfragen, Mandant stimmt zu, Akte öffnen (ohne interne Notiz); Anwaltsliste für alle sichtbar",
       "done": false,
       "auto": [
        "event:laptop_justice_grantLicense",
        "event:laptop_justice_requestMandate",
        "event:yesNo_lawyerMandate",
        "event:laptop_justice_clientFile"
       ]
      },
      {
       "id": "wftyng",
       "text": "Beschluss Haus: SAPD beantragt, DOJ (Rang ≥ 6) genehmigt; abgeschlossenes Haus und Keller betreten, etwas aus dem Hauslager nehmen → Protokoll-Eintrag, Eigentümer-Mail; nach Ablauf (Schnellmodus 10 min) Abschlussmail",
       "done": false,
       "auto": [
        "event:laptop_justice_requestWarrant",
        "event:laptop_justice_decideWarrant"
       ]
      },
      {
       "id": "nbe75i",
       "text": "Beschluss Fahrzeug: `/beschluss` am Fahrzeug öffnet Schloss und Kofferraum, nach 10 min wieder verriegelt; ohne Beschluss unverändert, FIB-Brechstange funktioniert weiter; Lagerhalle mit Beschluss betretbar",
       "done": false,
       "auto": [
        "cmd:/beschluss"
       ],
       "run": [
        "/beschluss"
       ]
      },
      {
       "id": "z6gjer",
       "text": "Kalender: Team (Rang 6) legt in der Handy-App einen Termin in 5 min mit Position an → Ankündigung und Blip zum Start, nach Ende weg; Icon der App wird angezeigt (Alt/Neu)",
       "done": false,
       "auto": [
        "event:calendar_saveEntry"
       ]
      },
      {
       "id": "hmn4ht",
       "text": "Kalender: Rang 7 Doppel-Payday ×2 jetzt, `/givepayday` → verdoppelt, mit Gutschein bleibt ×2; „Bonus Jobs“ ×1,5 → Trucker-Lohn +50 %; Erinnerung 10 min → genau eine Benachrichtigung; Neustart während Effekt → wieder aktiv ohne zweite Ankündigung; `/kalender löschen <ID>` beendet sofort",
       "done": false,
       "auto": [
        "cmd:/givepayday",
        "cmd:/kalender",
        "event:calendar_setReminder"
       ],
       "run": [
        "/givepayday",
        "/kalender löschen <ID>"
       ]
      },
      {
       "id": "1pf6wv9",
       "text": "Fehlermeldungen: im NUI einen Fehler auslösen → nach ca. 15 s `/fehler` zeigt ihn, Discord meldet einmal",
       "done": false,
       "auto": [
        "cmd:/fehler"
       ],
       "run": [
        "/fehler"
       ]
      },
      {
       "id": "x6lqvh",
       "text": "Wirtschaftsbericht: `/wirtschaft neu` (Projektleitung) → plausible Summen; am Folgetag 06:00 Discord-Bericht mit Vortagsvergleich",
       "done": false,
       "auto": [
        "cmd:/wirtschaft"
       ],
       "run": [
        "/wirtschaft neu"
       ]
      },
      {
       "id": "1hpbouk",
       "text": "Support: `/support Test` im Fahrzeug neben Mitspieler → Ticket zeigt Kontext (Fahrzeug, Geld, Gebiet/Straße, Mitspieler); Spieler in anderer Dimension erscheint nicht; nach einem Tod „Letzter Tod“ mit Waffe/Täter",
       "done": false,
       "auto": [
        "cmd:/support"
       ],
       "run": [
        "/support Test"
       ]
      }
     ]
    }
   ]
  },
  {
   "title": "26. Neue Systeme Welle 2 (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "sbh0zm",
       "text": "Server startet mit V070–V075 ohne Fehler; neue Icons (Auftragsbrett, IslaPic, Rennen, Wettbewerbe, Schwarzgeld) werden angezeigt",
       "done": false
      },
      {
       "id": "1vr91sz",
       "text": "Auftragsbrett: Gang stellt Auftrag über 1.000 $ ein → Geld sofort weg; Zivilist sieht nur Decknamen, nimmt an, schreibt Nachricht; Auftraggeber bestätigt → 950 $ beim Auftragnehmer; Zurückziehen ohne Auftragnehmer → volle Erstattung; abgelaufener Auftrag mit Auftragnehmer in `/auftragsmeldungen`, `/auftrag <ID> erstatten Test` im Admin-Log",
       "done": false,
       "auto": [
        "event:laptop_contracts_open",
        "event:laptop_contracts_accept",
        "event:laptop_contracts_confirm",
        "event:laptop_contracts_withdraw",
        "cmd:/auftragsmeldungen",
        "cmd:/auftrag"
       ],
       "run": [
        "/auftragsmeldungen",
        "/auftrag <ID> erstatten Test"
       ]
      },
      {
       "id": "n4q646",
       "text": "Einbruch: Dietrich an Tür eines Hauses mit Eigentümer offline (Schnellmodus) → Balken, danach im Haus und erst dann Notruf „Es wurde ein Sicherheitsalarm gemeldet“ in der Leitstelle; mehrere Stellen mit E durchsuchen → Beute; Hauslager nicht öffnenbar; Eigentümer hat Mail",
       "done": false
      },
      {
       "id": "1095jkz",
       "text": "Geldwäsche: `/waschadmin punkt add Test`, Schwarzgeld geben, `/waschen 2000` → nach Dauer (Schnellmodus 30 s) `/waschen abholen` 1.400 $; Firma mit `/waschadmin firma <ID> an` → `/waschen 4000` am Businesskonto → 3.000 $ auf dem Firmenkonto; ohne Freischaltung abgelehnt",
       "done": false,
       "auto": [
        "cmd:/waschadmin",
        "cmd:/waschen"
       ],
       "run": [
        "/waschadmin punkt add Test",
        "/waschen 2000",
        "/waschen abholen",
        "/waschadmin firma <ID> an",
        "/waschen 4000"
       ]
      },
      {
       "id": "16wn5jo",
       "text": "Schmuggel: Vespucci-Bootsgarage `/schmuggel start`, Boot, nach Paleto → Army im Dienst sieht kurz Blip; Ankunft → 100 Bündel Schwarzgeld; Luftroute unter 80 m → kein Blip, darüber Blip; Schmuggler fesseln und Kiste nehmen → Auftrag scheitert",
       "done": false,
       "auto": [
        "cmd:/schmuggel"
       ],
       "run": [
        "/schmuggel start"
       ]
      },
      {
       "id": "1x42ut7",
       "text": "Rennen: `/strecke neu Test`, zwei `/strecke cp`, `/strecke fertig` → Blip am Start; eigenes Auto E → Countdown hält fest, Checkpoints, HUD, Zielmeldung, Zeit in der App; Aussteigen/Fahrzeugwechsel → Abbruch; Fraktionsfahrzeug abgelehnt; Lobby mit zwei Spielern → Platzierung; `/tp` während Lauf → Abbruch ohne Anti-Cheat-Eintrag",
       "done": false,
       "auto": [
        "cmd:/strecke",
        "event:races_request"
       ],
       "run": [
        "/strecke neu Test",
        "/strecke cp",
        "/strecke fertig",
        "/tp"
       ]
      },
      {
       "id": "q5q7mx",
       "text": "Wettbewerbe: Fisch fangen → Meldung „Art: x,xx kg“, App zeigt Eintrag und Platz; Tier erlegen und ausnehmen → Jagdpunkte; Schnellmodus nach 10 min → Ankündigung und Bankgutschrift (auch für ausgeloggte Gewinner beim Login); `/turnier start fisch 10` → Turnier-Reiter, Sieger nach 10 min; `/turnier abbrechen` zahlt nichts",
       "done": false,
       "auto": [
        "event:competition_request",
        "cmd:/turnier"
       ],
       "run": [
        "/turnier start fisch 10",
        "/turnier abbrechen"
       ]
      },
      {
       "id": "1505l52",
       "text": "IslaPic: Profil anlegen; gleicher @Name in anderer Schreibweise → „schon vergeben“; Beitrag mit Bild und Ort; zweiter Beitrag sofort → Wartemeldung; folgen/liken/kommentieren → Benachrichtigung (gesammelt innerhalb 1 min); `<script>` erscheint als Text; melden → Team löscht/sperrt, Admin-Log",
       "done": false
      },
      {
       "id": "ei71qk",
       "text": "Wartung: X am eigenen Auto → „Wartung“ zeigt km und nächste Wartung, Bestandsauto nicht überfällig; `maintenance.oilIntervalKm` 50 und fahren → Meldung, rotes Öl-Feld im HUD; Mechaniker-Auftrag → Halter zahlt, Anteile kommen an, Hinweis weg; Selbstbedienung an Tankstelle; wegfahren während der Arbeit → Abbruch ohne Zahlung",
       "done": false,
       "auto": [
        "event:menu_veh_maintenance",
        "event:menu_in_veh_maintenance"
       ]
      }
     ]
    }
   ]
  },
  {
   "title": "27. Neue Systeme Welle 3 – Erfolge (13.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1z06plo",
       "text": "Server startet mit V076 ohne Fehler",
       "done": false
      },
      {
       "id": "1o4gq6x",
       "text": "Zeitfahren beenden → „Ziellinie“; Lauf abbrechen → nichts; Gruppenrennen gewinnen → „Erster im Ziel“ nur für den Sieger; Wochenbestzeit holen → „Wochenbestzeit“",
       "done": false
      },
      {
       "id": "10qyf9u",
       "text": "Wochenwertung (Schnellmodus): Plätze 1–3 „Auf dem Treppchen“, Platz 1 „Wochensieger“ (Offline-Spieler sieht es nach Login in der Profil-App); Turniersieg → „Turniersieger“, abgebrochenes Turnier → nichts",
       "done": false
      },
      {
       "id": "zymfsd",
       "text": "Tier mit Jagdschein ausnehmen → „Waidmannsheil“, ohne Jagdschein nichts; bezahlte Mechaniker-Wartung an fremdem Auto → „Ölfinger“, abgelehnt/Selbstbedienung nichts",
       "done": false
      },
      {
       "id": "17snetn",
       "text": "Im Staatsdienst bewegen → Fortschritt „Im Dienst“ in Stunden, AFK kein Fortschritt",
       "done": false
      },
      {
       "id": "1gdxjbv",
       "text": "IslaPic-Beitrag → „Hallo IslaPic“; 10 Likes/Follower → Erfolg (auch offline erhalten, nach Login); Auftrag als Auftragnehmer ausgezahlt → „Auftrag erledigt“",
       "done": false
      },
      {
       "id": "1fmwo7y",
       "text": "Profil-App bei laufender Saison: Bereich „Saison …“ mit Zielen; fremdes IslaPic-Profil zeigt Abzeichen, Einstellung aus → andere sehen nichts, man selbst Hinweis „nur für dich sichtbar“",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "28. Performance- und Fehlerprüfung (14.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1le3qju",
       "text": "Server startet mit V077–V079 ohne Fehler",
       "done": false
      },
      {
       "id": "97mcpn",
       "text": "Ungelesene Mail, 5 Minuten warten → Hinweis mit richtiger Anzahl",
       "done": false
      },
      {
       "id": "rt5dxm",
       "text": "Leitstelle übernehmen, Streifenwagen fährt → Blip folgt flüssig; Leitstelle abgeben → Blips weg",
       "done": false,
       "auto": [
        "cmd:/leitstelle"
       ]
      },
      {
       "id": "dv3iix",
       "text": "Admin unsichtbar → für andere sofort unsichtbar, auch nach Wegfahren/Zurückkommen; wieder sichtbar → sofort sichtbar",
       "done": false
      },
      {
       "id": "ywnxto",
       "text": "Jemanden tragen → Springen/Einsteigen gesperrt, nach Absetzen frei; Tacho zählt flüssig, im Stand 0",
       "done": false,
       "auto": [
        "event:menu_ped_carry"
       ]
      },
      {
       "id": "4whnv2",
       "text": "Kleidungsladen: gleiche Ware in gleicher Reihenfolge; Tagesbonus kommt einmal, bleibt nach Relog",
       "done": false,
       "auto": [
        "event:clothShop_buy"
       ]
      },
      {
       "id": "1he390f",
       "text": "UI lädt nach Update vollständig (Icons, Hintergründe, Funk-Symbol im HUD)",
       "done": false
      },
      {
       "id": "90dxmt",
       "text": "Kaution festsetzen, Haft absitzen, neu einsperren → alte Kaution nicht bezahlbar, neue festsetzbar",
       "done": false,
       "auto": [
        "event:laptop_justice_setBail",
        "hook:prisonerJailed"
       ]
      },
      {
       "id": "1pzhad4",
       "text": "Badfrak startet Szenario ohne Staat und bricht ab → /szenariocap unverändert, Neustart 10 min gesperrt; mit Beamten im Umkreis abbrechen → Staatssieg",
       "done": false,
       "auto": [
        "cmd:/szenariocap"
       ]
      },
      {
       "id": "4p23an",
       "text": "Ohne Effekt-Recht Ende eines 2×-Payday-Termins ändern → Fehlermeldung; Titel ändern → klappt",
       "done": false,
       "auto": [
        "event:calendar_saveEntry"
       ]
      },
      {
       "id": "19soj6g",
       "text": "Spieler A schließt Kautionszahlung mit ESC → B kann spätestens nach 2 min zahlen, Häftling sofort per /kaution",
       "done": false,
       "auto": [
        "event:laptop_justice_payBail",
        "cmd:/kaution"
       ]
      },
      {
       "id": "137ytm2",
       "text": "Mit Beschluss ins abgeschlossene Haus/Lager, Beschluss ablaufen lassen → man kommt hinaus",
       "done": false
      },
      {
       "id": "1krwdzn",
       "text": "Schmuggel: Admin-Teleport mit Kiste → läuft weiter; Kiste weitergeben → Empfänger-Lieferung scheitert; im Boot am Start kreisen, dann Auto → „zu wenig damit unterwegs“",
       "done": false,
       "auto": [
        "cmd:/schmuggel"
       ]
      },
      {
       "id": "1vceb6z",
       "text": "Mechaniker loggt vor Zahlung aus → Anteil nach Login auf dem Konto",
       "done": false
      },
      {
       "id": "wx6sl0",
       "text": "Jagd ohne Jagdschein → keine Jagdpunkte; Auto direkt vor bewohntem Haus + Dietrich → Fahrzeugdiebstahl startet",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "29. Voice, Befehle, Saison, Wertsachen (14.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1udmytc",
       "text": "server.cfg mit pma-voice-Zeilen; Server-Log ohne „pma-voice: … fehlgeschlagen“; V080–V083 ohne Fehler",
       "done": false
      },
      {
       "id": "1jdpi5z",
       "text": "Reichweiten Flüstern/Normal/Schreien/Megafon mit zwei Spielern (3/9/27/63 m), Ring und HUD-Stufe; nach Voice-Reconnect",
       "done": false
      },
      {
       "id": "y55j0m",
       "text": "Funk-PTT in Kanal 200 und Fraktionskanal: hörbar mit Funk-Effekt, HUD zeigt Namen; ohne Recht nicht hörbar; Dauerfunk → PTT → aus",
       "done": false,
       "auto": [
        "event:funk_setFunkKanal"
       ]
      },
      {
       "id": "1ay58gm",
       "text": "Telefon 1:1, Gruppenanruf, Lautsprecher; nach Auflegen niemand mehr verbunden",
       "done": false,
       "auto": [
        "event:smartphone_call",
        "event:smartphone_callAccept"
       ]
      },
      {
       "id": "n5jixt",
       "text": "F1 bzw. /mute: nicht mehr hörbar (Nähe, Funk, Telefon), HUD „Stumm“ in beiden Designs; Tote und /spy stumm; nach Relog wieder an",
       "done": false,
       "auto": [
        "cmd:/mute",
        "event:voice_toggleMute"
       ]
      },
      {
       "id": "tjiee0",
       "text": "Handy → Einstellungen: Effekte/Stärke/Lautstärke wirken hörbar und bleiben nach Relog",
       "done": false,
       "auto": [
        "event:voice_setFx"
       ]
      },
      {
       "id": "1yzok9b",
       "text": "/befehle als Normalspieler: Fenster nur mit erlaubten Befehlen; als Admin Rang 3: Team ab Rang 1/3; Filter, Sprungmarken, Klick → Chat mit Befehl; ESC schließt, Maus weg",
       "done": false,
       "auto": [
        "cmd:/befehle"
       ]
      },
      {
       "id": "121n3n7",
       "text": "Szenario: nur Zuschauer → „Beteiligte 0/0“, nicht gewertet; Schusswechsel → Sieger nach lebenden Beteiligten im Umkreis; GOV ohne Spezialdienst kein Gefecht, mit Spezialdienst schon",
       "done": false
      },
      {
       "id": "z8k0yi",
       "text": "Saison im Kalender anlegen, Zeit fahren → 25 Punkte in Rennen-App „Saison“ und /saison; Saison mit vergangenem Ende → Auswertung einmal, „Letzte Saison“ gefüllt",
       "done": false,
       "auto": [
        "event:calendar_saveSeason",
        "cmd:/saison",
        "event:races_requestSeason"
       ]
      },
      {
       "id": "o0tref",
       "text": "Einbruch: Schmuck/Uhren als Beute mit Icon; /hehleradmin punkt add Test → NPC ohne Blip, Verkauf zahlt Schwarzgeld + Rest bar; SAPD im Dienst abgelehnt; Tageslimit",
       "done": false,
       "auto": [
        "cmd:/hehleradmin"
       ]
      },
      {
       "id": "1v673y1",
       "text": "Erfolge „Untergrund“ für Einbruch/Schmuggel/Geldwäsche zählen; Symbole sichtbar",
       "done": false,
       "auto": [
        "event:achievements_request"
       ]
      },
      {
       "id": "19nhewx",
       "text": "UI: Hintergründe (Blackout, Boombox, Laptop, Handy-Wallpaper, Login-Logo, Roulette, Slots, Hochzeit, Stempel) sehen aus wie vorher; Funk-Symbol im HUD; alle Symbole ohne Internet sichtbar",
       "done": false
      },
      {
       "id": "1jz2upm",
       "text": "Payday/Knast mit Uhr vergleichen: 5 echte Minuten = 5 Minuten abgezogen",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "30. Prüfrunde 2 (14.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "r4x8li",
       "text": "Erstes Update nach diesem Stand: `ls -l ~/fivem/live/` zeigt `[islandv] -> releases/…`; nach Neustart in txAdmin neuer Stand aktiv",
       "done": false
      },
      {
       "id": "1teai0b",
       "text": "/restart 1 mit mehreren Spielern: alle gespeichert, Konsole ohne „DATENVERLUST“",
       "done": false,
       "auto": [
        "cmd:/restart"
       ]
      },
      {
       "id": "iwxbjz",
       "text": "Schießen, Munition verbrauchen, Dienst an/ab, Waffe ablegen, reconnecten: Waffen und Munition korrekt",
       "done": false
      },
      {
       "id": "182sem2",
       "text": "Serverstart mit ausgeparkten Fahrzeugen: Kofferraum, Handschuhfach, Tuning, Schlüssel, Schäden korrekt",
       "done": false
      },
      {
       "id": "18rejx4",
       "text": "Dauerfunk: andere hören dauerhaft, auch nach Kanalwechsel und Mumble-Reconnect",
       "done": false
      },
      {
       "id": "xnwqzk",
       "text": "Türen/Haube/Fenster/Neon am Fahrzeug eines anderen sofort sichtbar; Motor an/aus greift sofort",
       "done": false
      },
      {
       "id": "ymnl7g",
       "text": "Blitzer mit 60, 150 und 300 km/h: jeweils geblitzt",
       "done": false,
       "auto": [
        "event:speedCamera_sendShot"
       ]
      },
      {
       "id": "698w9l",
       "text": "IslaPic „Folge ich“ vollständig; Like-Erfolg spätestens 30 s nach dem Like",
       "done": false
      },
      {
       "id": "11180qk",
       "text": "Normales Spielen ohne „Gesamt-Ratenlimit“ in der Konsole",
       "done": false
      },
      {
       "id": "16x3gp4",
       "text": "Export-Händler mit vollem Kofferraum/Handschuhfach: Hinweis „Räume zuerst …“; leer: Verkauf, Geld, Fahrzeug weg",
       "done": false
      },
      {
       "id": "97e19g",
       "text": "Rucksack 238 an Spieler mit Rucksack 202 geben: „Die Person hat bereits einen anderen Rucksack!“",
       "done": false,
       "auto": [
        "event:inventory_giveItem"
       ]
      },
      {
       "id": "i4zcgv",
       "text": "Essen, dann Zigarette: Hunger sinkt erst nach ~15 min",
       "done": false,
       "auto": [
        "event:inventory_useItem"
       ]
      },
      {
       "id": "1so9uoj",
       "text": "Hehler: direkt nach Fortschrittsbalken Spiel trennen → nach Login Ware weg, Geld da",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "31. Welle 4 (14.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "jzsaaw",
       "text": "Start: V085–V093 ohne Fehler; Startprotokoll „bekommen neu: Rang …“ (V085) prüfen; F8/Serverkonsole ohne Lua-Fehler von pma-voice",
       "done": false
      },
      {
       "id": "qcsmg2",
       "text": "Voice: alle Reichweiten, Funk-PTT, Dauerfunk, Telefon, Gruppenanruf, Lautsprecher wie vorher; `restart pma-voice` während Funk/Telefonat → nach ~1 s wieder da",
       "done": false
      },
      {
       "id": "e6fckb",
       "text": "/rechte: Mindestrang je Recht wirkt sofort für alle höheren Ränge; „Niemand“; Zurücksetzen je Recht/Kategorie",
       "done": false,
       "auto": [
        "cmd:/rechte",
        "event:rights_setMinRank",
        "event:rights_reset",
        "event:rights_resetCategory"
       ]
      },
      {
       "id": "7mfog5",
       "text": "/vmute <ID> 2 Test: Ziel stumm (Nähe/Funk/Telefon), HUD mit Restzeit in beiden Designs, F1 hebt nicht auf, Relog/Charakterwechsel bleibt, nach 2 min frei; gleich-/höherrangiges Ziel abgelehnt",
       "done": false,
       "auto": [
        "cmd:/vmute"
       ],
       "run": [
        "/vmute <ID> 2 Test"
       ]
      },
      {
       "id": "u9e3dj",
       "text": "Symbole (Inventar, Shop, Kleidungsladen, Laptop, Handy, XMenu, Boombox) scharf, keine fehlenden Bilder",
       "done": false
      },
      {
       "id": "17uum2n",
       "text": "/defcon 2 → Army „Streifendienst freigegeben“, Army-App zeigt Quelle; /defcon 4 → entzogen; SAPD R8 im Laptop erteilen bei DEFCON 4; Handy-Notruf ans PD erreicht Army mit Freigabe",
       "done": false,
       "auto": [
        "cmd:/defcon"
       ],
       "run": [
        "/defcon 2",
        "/defcon 4"
       ]
      },
      {
       "id": "1q9be4h",
       "text": "Mit 1 FIB im Dienst Dealer-Tipp auslösen → SAPD/Army bekommen ihn; mit 2 FIB nur FIB",
       "done": false
      },
      {
       "id": "vq4n3z",
       "text": "Heat: Einbruch +12, Ladenraub +20, Schmuggel +30, 10.000 $ Wäsche +8, Wilderei +2; Hehler 20.000 $ → Tipp „Hehlerei“; F10-Zugriff ab Rang 5 schließt den Hehler",
       "done": false,
       "auto": [
        "cmd:/heat"
       ]
      },
      {
       "id": "1truuvk",
       "text": "Profil-App „Ziele“: Ziele, Fortschritt, Tauschen; Gemeinschaftsziel per /gemeinschaftsziel setzen → Doppel-Payday startet einmal",
       "done": false,
       "auto": [
        "event:goals_request",
        "event:goals_reroll",
        "cmd:/gemeinschaftsziel"
       ]
      },
      {
       "id": "1lh66nn",
       "text": "Kontoauszug im Handy und am ATM; Firma mit Kasse/Fahrzeug schließen → Geld und Fahrzeug beim Inhaber",
       "done": false,
       "auto": [
        "event:bank_statement"
       ]
      },
      {
       "id": "1ex8u0r",
       "text": "Tausch: Bereit/Bestätigen, Änderung setzt zurück, Item während Tausch gesperrt; Abbruch bei > 5 m/Tod/Disconnect; X-Menü (12 Segmente) Beschriftungen",
       "done": false,
       "auto": [
        "event:trade_ready",
        "event:trade_confirm",
        "event:trade_cancel"
       ]
      },
      {
       "id": "xlh2o2",
       "text": "/umkleide im eigenen Haus; Besichtigung freies Haus (Countdown, Kaufen, Rückkehr); Busrunde zählt Berufserfahrung",
       "done": false,
       "auto": [
        "cmd:/umkleide",
        "event:house_view"
       ],
       "run": [
        "/umkleide"
       ]
      },
      {
       "id": "14jtou3",
       "text": "/wartung an 1 30 Test → Nicht-Team abgewiesen, Team kommt rein; /konsistenz neu; Support-Laptop „Itemfluss“",
       "done": false,
       "auto": [
        "cmd:/wartung",
        "cmd:/konsistenz",
        "event:laptop_support_itemflow_search"
       ],
       "run": [
        "/wartung an 1 30 Test",
        "/konsistenz neu"
       ]
      }
     ]
    }
   ]
  },
  {
   "title": "32. Welle 5 (14.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "10ofa1",
       "text": "Kachel Army-Streifendienst in SAPD, FIB und Army (Alt und Neu): gleiche Höhe wie DEFCON, Erteilen/Entziehen, Tooltip",
       "done": false
      },
      {
       "id": "yk3vv7",
       "text": "Verwaltung als Rang 3: nur beim eigenen Namen „Dienstzeiten“, kein „Protokoll“; als Rang 10: Dienstzeiten aller, Protokoll mit Filter und „Ältere Einträge laden“",
       "done": false
      },
      {
       "id": "qo29nn",
       "text": "Nach Dienst an/aus, Notruf, Streife, Akte bearbeiten: Einträge erscheinen im Protokoll",
       "done": false
      },
      {
       "id": "fdqfia",
       "text": "Tablet/Laptop: Maus raus → durchsichtig, Maus rein → deckend",
       "done": false
      },
      {
       "id": "1cu9lk9",
       "text": "IslaPic › Neuer Beitrag › „Foto vom PC wählen“ – Dialog öffnet, Vorschau, Feed (auch ein zweites Mal in derselben Sitzung)",
       "done": false
      },
      {
       "id": "fu4cwb",
       "text": "IslaPic › Bild mit Win+Umschalt+S kopieren, ins Upload-Feld, Strg+V – Upload startet",
       "done": false
      },
      {
       "id": "h6dgzn",
       "text": "IslaPic › Profil bearbeiten › eigenes Foto – erscheint in Navigation, Beiträgen, Kommentaren, Profil",
       "done": false
      },
      {
       "id": "h30yvk",
       "text": "Team (Rang 3): /bildloeschen <Bild-ID> <Grund> – „Bild entfernt“, Inhaber benachrichtigt, Admin-Log",
       "done": false
      },
      {
       "id": "10x5kyk",
       "text": "Startlog „Bild-Upload: Ablage …“ ohne Fehler; https://…/islandv/img/<token>.jpg öffnet im Browser",
       "done": false
      },
      {
       "id": "ml9mr9",
       "text": "/checkliste: „/defcon 2“ zweimal „Ausführen“ → DEFCON 2 aktiv; ohne Recht → Fehlermeldung",
       "done": false,
       "auto": [
        "cmd:/checkliste"
       ]
      },
      {
       "id": "ph6jgj",
       "text": "/vmute-Punkt: <ID> vorbelegt; „abc“ → „ID: nur eine Zahl erlaubt.“",
       "done": false
      },
      {
       "id": "1uqv9lg",
       "text": "Markierten Punkt auslösen (z. B. /heat) → zweiter Tester sieht „automatisch erkannt · Name · Zeit“, Punkt bleibt offen",
       "done": false
      },
      {
       "id": "10or4eg",
       "text": "3 Punkte anpinnen → HUD-Liste (Alt und Neu); 4. Pin → Fehlermeldung; Relog → da; Punkt auf ok → verschwindet",
       "done": false
      },
      {
       "id": "1769r15",
       "text": "DEFCON per Laptop: SAPD/FIB/GOV/Army Rang 10 → Knöpfe 1–5 in der DEFCON-Kachel (Alt und Neu); Klick → Bestätigung, Abbrechen ändert nichts; „DEFCON 2 ausrufen“ → Durchsage, Army-Streifendienst freigegeben, zweiter offener Laptop zeigt sofort 2; Rang 9/suspendiert/SAMD → nur Zahl",
       "done": false
      },
      {
       "id": "13svmhq",
       "text": "/defcon als Rang 10 geht, Rang 9 → „mindestens Rang 10“; gleiche Stufe → Hinweis ohne Durchsage; Protokoll zeigt „DEFCON-Stufe ausgerufen“",
       "done": false
      },
      {
       "id": "1odyn1g",
       "text": "IslaPic „Suchen“: Teil von Handle/Anzeigename, gesperrte Profile erscheinen nicht, Folgen aus der Trefferliste",
       "done": false
      },
      {
       "id": "9ceqnm",
       "text": "IslaPic: R12 wechselt auf das Fraktionskonto, postet/liked/kommentiert → Beitrag als @fraktion; R12 gibt R11 Zugriff (Verwaltung, im Dienst), Entzug beendet die Sitzung sofort",
       "done": false
      },
      {
       "id": "ox55zy",
       "text": "IslaPic: Entlassung/Austritt → nächste Aktion läuft wieder als eigenes Profil; Firma: Inhaber wechselt, gibt Mitarbeiter Zugriff; Firma schließen → Konto weg; neue Firma → @firmenname, nach Neustart keine Doppelkonten",
       "done": false
      },
      {
       "id": "10pwza6",
       "text": "Anwalt: Zulassung erteilt → „Lizenzen zeigen“ zeigt „Anwalt: Gültig bis …“/„unbefristet“; nach Neustart weiter da (Log „Anwaltszulassungen: N gültig“); Entzug → „-“; Zivildienst → „-“",
       "done": false
      },
      {
       "id": "1ndaypy",
       "text": "Akte eines Anwalts (online/offline): „Anwaltszulassung – Vorhanden (bis …)“ ohne Entziehen/Sperre; Mandantenakte zeigt den Chip; Lizenzkarte in Alt/Neu sauber",
       "done": false
      },
      {
       "id": "ckpf13",
       "text": "Checkliste: Punkt mit /ban o. ä. hat keinen „Ausführen“-Knopf",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "33. Funk-Brücke, PDM, Villen (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1x9mrbu",
       "text": "Startlog: „pma-voice Brücke aktiv: Events islandv:pma:setPlayerRadio/addChannelCheck“ und „… setPlayerCall“, keine „No such export“-Fehler mehr",
       "done": false
      },
      {
       "id": "1hi5vby",
       "text": "Funk: zwei Spieler im selben Kanal hören sich; anderer Kanal hört nichts; Kanal verlassen → Funk aus",
       "done": false
      },
      {
       "id": "drjwwh",
       "text": "Telefonat und Gruppenanruf: Sprache kommt an, nach Auflegen nicht mehr",
       "done": false
      },
      {
       "id": "16hzsfb",
       "text": "Ein-/Aussteigen erzeugt keinen Fehler „log_vehicleEnterExit doesn't exist“ mehr im Log",
       "done": false
      },
      {
       "id": "d54em",
       "text": "Premium Deluxe Motorsport: Ausstellungsraum mit Einrichtung; `/mapdiag pdm` meldet shr_int/reh_simeonfix aktiv und Entity-Set csr_beforeMission; Rolltor-Zustand passend?",
       "done": false,
       "run": [
        "/mapdiag pdm"
       ]
      },
      {
       "id": "fhn5us",
       "text": "Vinewood Residence (ca. 544/713/201) und Richman Villa (ca. -1630/471/128): Anwesen und Hang da, kein Durchfallen; aus > 200 m kein Flackern",
       "done": false
      },
      {
       "id": "1aq4gbe",
       "text": "`/mapdiag mansions an|aus`, `/mapdiag pdm aus|an` wirken nur beim eigenen Client und stehen im Admin-Log",
       "done": false,
       "run": [
        "/mapdiag mansions an|aus",
        "/mapdiag pdm aus|an"
       ]
      }
     ]
    }
   ]
  },
  {
   "title": "34. Spawn, Admin-Nametags, Streifen, Aktivität (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "11u2txh",
       "text": "Neuen Account, männlichen und weiblichen Charakter erstellen: zweiter Spieler sieht ihn, kann ihn anvisieren und schlagen; ebenso Login eines bestehenden Charakters",
       "done": false
      },
      {
       "id": "1b5seah",
       "text": "/aduty: über Spielern „Name (Spielername) [ID]“, Lebensbalken, mit Weste blauer Balken; höherrangige Admins ohne Tag; nach Dienstende weg; Höhe/Lesbarkeit ok",
       "done": false
      },
      {
       "id": "sgxxph",
       "text": "F7 (Admin 5+, ohne Dienst): Namen an/aus; über Admins im Dienst steht kein „Admindienst“ mehr (entfernt 15.12.2026); Join/Leave aktualisiert die Tags",
       "done": false
      },
      {
       "id": "1f6xtw",
       "text": "Handy → Nachrichten öffnen und Chat öffnen: kein NUI-Fehler, Chat scrollt nach unten",
       "done": false
      },
      {
       "id": "1h6ucx9",
       "text": "DEFCON 3 oder manuelle Freigabe: SAPD-Laptop › Streifen zeigt Army-Streifen (Badge „Army“, Legende), Army-Laptop zeigt SAPD-Streifen; fremde Streifen ohne Knöpfe, „nur Ansicht“",
       "done": false
      },
      {
       "id": "99i87x",
       "text": "Army ändert/legt an/löst auf → sofort im SAPD-Laptop (und umgekehrt); DEFCON 4 → fremde Streifen verschwinden sofort; altes und neues Design unterscheidbar",
       "done": false
      },
      {
       "id": "skpln5",
       "text": "Darknet-App › Verwaltung: Mitglied sieht nur eigene „Aktivität“; Leitung (Rang ≥ 10) alle + „Protokoll“; Einzelrechte und IslaPic-Zugriff sichtbar",
       "done": false
      },
      {
       "id": "pn0125",
       "text": "Unternehmens-App › Verwaltung: Mitarbeiter nur eigene Aktivität, Besitzer alle + Protokoll (Kasse, Preise, Warenkisten, Verleih, Geldwäsche erscheinen)",
       "done": false
      },
      {
       "id": "1hwzs1b",
       "text": "Aktivität: Charakterwechsel/Logout/Austritt beenden den Abschnitt (spätestens 1 min); nach Neustart kein Abschnitt „läuft“",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "35. Altes Design als Standard (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "d6owko",
       "text": "/settings → Oberfläche → Design auf „Neu“: alle verbundenen Spieler wechseln sofort; zurück auf „Alt“ ebenso",
       "done": false
      },
      {
       "id": "1arh4nr",
       "text": "Handy → Einstellungen: kein Punkt „Design der Oberfläche“; /design neu → Meldung „Das Design legt der Server fest“, nichts ändert sich",
       "done": false
      },
      {
       "id": "i9x4x5",
       "text": "/settings „Spieler dürfen Design wählen“ an: Handy zeigt die Wahl wieder, frühere eigene Wahl gilt; wieder aus → alle auf Server-Design",
       "done": false
      },
      {
       "id": "n114sz",
       "text": "Altes Design: /settings, /rechte, /balance, /checkliste im Look der alten Fenster; im neuen Design unverändert",
       "done": false
      },
      {
       "id": "2rldyc",
       "text": "Altes Design: Anruf bei eingestecktem Handy → Oberkante des alten Rahmens; Rennanzeige und Handy-Gruppen in alten Farben",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "36. Akten-Fälle und Tablet-Apps (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1lexogw",
       "text": "Akten › „Fall anlegen“ ohne Begründung gesperrt; mit „Raubüberfall Juwelier“ + 2 Delikten → Fall mit Name, Dienstnummer, Fraktion, Datum",
       "done": false
      },
      {
       "id": "4qgyf3",
       "text": "Fall als Fallüberprüfung markieren (Begründung Pflicht) → „markiert von … am …“; Einsperren → Haftzeit/Kosten ohne diesen Fall, Delikte bleiben; nur Überprüfungs-Fälle → Einsperren nicht möglich, Hinweis",
       "done": false
      },
      {
       "id": "1rcn6ze",
       "text": "Bußgeldmail eines Falls in Überprüfung → Hinweis, kein Abzug; fremden Fall mit Rang < 7 umbenennen/markieren abgelehnt, als Ersteller/ab Rang 7 möglich, eigene Akte abgelehnt",
       "done": false
      },
      {
       "id": "1oah8kz",
       "text": "Fall löschen → Einträge im Archiv „Fall gelöscht: …“; nach Update: alte Einträge im Fall „Altbestand“; Dienstprotokoll zeigt Fall-Aktionen; Justiz-Mandantenakte zeigt Fall-Titel",
       "done": false
      },
      {
       "id": "1ju53rd",
       "text": "SAPD Rang 5 im Dienst: Apps Streifen, Einsatz, Akten sichtbar; SAPD-App ohne Reiter Akte/Streifen/Einsatz",
       "done": false
      },
      {
       "id": "ycn0sd",
       "text": "FIB Rang 7: Streifen nur „FIB“; FIB Rang 8: Ansichten aller Staatsfraktionen, fremde ohne Bearbeiten, Orten/Anfordern geht",
       "done": false
      },
      {
       "id": "1kbz93q",
       "text": "SAMD/DMV: nur App Streifen; Leitung ab Rang 10 sieht alle Staatsfraktionen; kein Einsatz, keine Akten",
       "done": false
      },
      {
       "id": "1wbstae",
       "text": "Army-Freigabe: SAPD sieht Army-Streifen und umgekehrt, live; Einsatz anlegen/Glocke/Anmelden wie bisher",
       "done": false
      },
      {
       "id": "1v8lfe3",
       "text": "Akten-App für SAPD, FIB, GOV, Army: Suche, Akte, Paragraphen, Lizenzen, Fälle; FIB „Gesucht“ → Akten-App mit Akte der Person",
       "done": false
      },
      {
       "id": "14xw5ve",
       "text": "Altes und neues Design: Kopfzeile, Reiter, Fraktionsfarbe in allen drei Apps sauber; Dienst beenden bei offener Streifen-App → Liste leer",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "37. Funk P2T und Kanalwechsel (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "98fgks",
       "text": "Funk nach dem Einloggen öffnen: Knopf zeigt „P2T“; „On“ mit Kanal 200 → funkt nur beim Halten",
       "done": false
      },
      {
       "id": "r24kae",
       "text": "Im Kanal 100 „101“ eintragen, „On“: Meldung „gewechselt“, Anzeige 101; Partner in 101 hören einen, in 100 nicht mehr; Funk-HUD 100 aktualisiert sofort",
       "done": false
      },
      {
       "id": "wa97wx",
       "text": "„On“ mit demselben Kanal: keine Meldung, alles läuft weiter; gesperrter Fraktions-/Admin-Kanal → rote Meldung, man bleibt im alten Kanal",
       "done": false
      },
      {
       "id": "hyk6rb",
       "text": "Im Dauerfunk („D“) wechseln: funkt im neuen Kanal weiter; gedrücktes P2T beim Wechsel bleibt nicht hängen",
       "done": false
      },
      {
       "id": "hztwhj",
       "text": "Unternehmen: Manager sieht Aktivität aller Mitglieder und das Protokoll",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "38. Akte in Klärung, Special Units, Einsatz, Layout, Island (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "882k9n",
       "text": "Akte: Fall „In Klärung setzen“ als Rang-0-Beamter mit Begründung → „In Klärung bis …“; erneut setzen abgelehnt; aufheben geht; nach Ablauf (akte.clarifyHours testweise 1) „Klärung abgelaufen“, Fall zählt wieder",
       "done": false
      },
      {
       "id": "jursat",
       "text": "Inhaftieren mit Akte in Klärung: deren Delikte zählen nicht, bleiben in der Akte; Gesucht-Liste zeigt Person mit Vermerk „Akte in Klärung“",
       "done": false
      },
      {
       "id": "1p9v00",
       "text": "Bußgeldmail eines Falls in Klärung: Bezahlen abgelehnt; Blitzer-Mail gleichen Paragraphs bezahlbar; Strafzettel-Zahlung erscheint im Archiv „Strafzettel bezahlt“",
       "done": false
      },
      {
       "id": "xb1kac",
       "text": "Justiz-App ohne „Anwaltsausweis zeigen“; X-Menü „Lizenzen zeigen“ → „Anwalt: Gültig bis …“",
       "done": false
      },
      {
       "id": "16kj1bk",
       "text": "Special Units › Verwaltung: Rang 11 „Verwalten“ nur Codename; Rang 12 ernennt Chief/Commander (Grenzen); Chief ernennt nur Commander; Rang 9 ohne Rolle keine Dienstzeiten/Protokoll, Rang 10/Chief/Commander schon; Protokoll nur Special-Duty-Aktionen",
       "done": false
      },
      {
       "id": "gak8tb",
       "text": "Special-Mitgliederliste: Telefonnummer sichtbar, Anruf startet; Special-App ohne Reiter Streifen/Einsatz; Streifen-/Einsatz-App Ansicht „Special Units“",
       "done": false
      },
      {
       "id": "cq90p3",
       "text": "Einsatz mit Plus, Zugriff SAPD+Army: Army sieht/meldet sich an, nicht bearbeiten; FIB/GOV sehen ihn nicht. Glocke durch SAPD: Streifen grün/gelb bei SAPD, FIB, GOV, Army bekommen Meldung",
       "done": false
      },
      {
       "id": "1ovxqs3",
       "text": "DEFCON: in fremder Fraktions-App nur Anzeige, in eigener ab Rang 10 Knöpfe",
       "done": false
      },
      {
       "id": "1hmshg",
       "text": "Tablet-Kacheln (Übersicht SAPD als FIB-Leitung, Army): kein Text ragt heraus; Verwaltung › Dienstzeiten/Protokoll: Fenster im Tablet ohne dunkles Rechteck – beide Designs",
       "done": false
      },
      {
       "id": "7wp895",
       "text": "Island: schwarz, schmal, langer Name läuft durch; während Anruf Handy öffnen → Handy fährt aus der Island, Island oben sichtbar, Klick → „Aktiver Anruf“; Telefon-App während Anruf → Anruffenster; Wegstecken → zurück zur Island (beide Designs)",
       "done": false
      },
      {
       "id": "mc9dkc",
       "text": "Handy-Startbildschirm: letzte App-Reihe über dem Home-Balken",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "39. Icons, Island-Nachrichten, Einsatz-Zugriff (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "74dcac",
       "text": "Tablet (Alt und Neu): alle App-Symbole sichtbar, keins leer; GOV ≠ U.S.ARMY, Support ≠ GIFTS; lange Namen ragen nicht in Nachbarspalten; Kopfzeilen aller Apps zeigen das Symbol",
       "done": false
      },
      {
       "id": "1tl7gxr",
       "text": "Handy-Startbildschirm (Alt und Neu): neue Symbole ohne kaputte Bilder, doppelte Ränder oder Schatten; Ringle-Item-App hat ein Symbol; Home-Button unverändert",
       "done": false
      },
      {
       "id": "1w2v7tn",
       "text": "Handy offen, SMS von B (auch die erste eines neuen Chats) → Island erscheint, Klick öffnet den Chat mit B; Gruppennachricht → Klick öffnet die Gruppe; Bank-/Lotto-Nachricht → Chatliste",
       "done": false
      },
      {
       "id": "wqs0v0",
       "text": "Glocke durch SAPD: GOV im Special Duty ohne Streife bekommt Meldung; GOV-Streife ohne Special Duty nichts; SAPD/FIB/Army-Streifen grün/gelb mit J",
       "done": false
      },
      {
       "id": "355651",
       "text": "Special Units: Rang 10/11 und Chief ernennen Commander, nicht Chief; Rang 12 beides",
       "done": false
      },
      {
       "id": "1co22xb",
       "text": "Einsatz bearbeiten: Army abwählen → bei Army verschwindet der Einsatz sofort, Army-Streife ausgetragen; FIB sieht ihn weiter; Army kann Zugriff nicht ändern",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "40. PvP, Geburtsdatum, Creator-Position, Personalausweis (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "wazigv",
       "text": "Zwei Spieler: Faustschlag trifft und macht Schaden; Anvisieren (rechte Maustaste) mit Waffe zeigt den Spieler als Ziel; nach Tod/Respawn und nach Creator/Friseur weiterhin",
       "done": false
      },
      {
       "id": "1tggjvu",
       "text": "Aduty/Godmode: Admin im Dienst nimmt weiterhin keinen Schaden",
       "done": false
      },
      {
       "id": "18rlqlo",
       "text": "Neuer Charakter: Geburtsdatum zeigt „TT.MM.JJJJ“, Ziffern tippen → Punkte erscheinen; 31.02.2000 → Server meldet ungültig; zu jung → Hinweis",
       "done": false
      },
      {
       "id": "13l0pyo",
       "text": "Creator nach Charakteranlage und Schönheitsklinik: Figur steht auf dem Boden, Kopf nicht in der Decke; alle Kamerabereiche (Gesicht, Oberkörper, Ganzkörper, Schuhe) passen",
       "done": false
      },
      {
       "id": "10hiqrf",
       "text": "Personalausweis zeigen: Unterschrift „Vorname Nachname“, Einreisedatum TT.MM.JJJJ; im Zivildienst Tarnname und Tarndaten; Handy-Profil zeigt Einreisedatum TT.MM.JJJJ",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "41. Festnehmen: Animation (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1scxpny",
       "text": "Stehend von hinten festnehmen (Staat und Zivil mit Kabelbinder): Festgenommener spielt die Festnahme-Animation, danach Hände auf dem Rücken; für beide Seiten und Umstehende sichtbar",
       "done": false
      },
      {
       "id": "1vfn91z",
       "text": "Am Boden (Ragdoll/Taser/SMG) festnehmen: Boden-Animation, danach Haltung",
       "done": false
      },
      {
       "id": "ycycix",
       "text": "Gefesselt: nach Stoß/Ragdoll, Aussteigen aus dem Fahrzeug und nach dem Tragen kommt die Haltung von selbst wieder; entfesseln → Löse-Animation, Haltung kommt nicht zurück",
       "done": false
      },
      {
       "id": "1iirxl7",
       "text": "Sofort nach dem Festnehmen wieder entfesseln: keine Gefesselt-Haltung danach",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "42. Handy: Gruppenanruf, Verlauf und Gruppen als Reiter (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1d7waoo",
       "text": "Startbildschirm (Alt und Neu): keine Apps „Gruppen“ und „Anrufverlauf“ mehr; Anruf und Nachrichten vorhanden",
       "done": false
      },
      {
       "id": "15fh1vz",
       "text": "Anruf-App: Reiter „Tastatur | Verlauf“; Verlauf zeigt die Anrufe, Klick ruft an und zeigt die Anrufansicht; während eines Anrufs öffnet die App die Anrufansicht",
       "done": false
      },
      {
       "id": "1ni99k8",
       "text": "Nachrichten-App: Reiter „Chats | Gruppen“; Gruppen erstellen, öffnen, schreiben, Mitglieder verwalten wie bisher; „Zurück“ aus der Gruppe landet bei den Gruppen",
       "done": false
      },
      {
       "id": "tsutj",
       "text": "Gruppenanruf: Anrufer sieht die Leiste „Im Gruppenanruf“ mit Lautsprecher und Auflegen; Mitglied sieht „Annehmen/Ablehnen“, kann annehmen und auflegen; alle hören sich",
       "done": false
      },
      {
       "id": "lu8dja",
       "text": "Klick auf die Island bei Gruppenanruf (klingelnd und laufend) → Nachrichten-App, Reiter Gruppen, Chat der Gruppe mit Anrufleiste; bei Gruppennachricht → diese Gruppe",
       "done": false
      },
      {
       "id": "1czmp51",
       "text": "Erste Nachrichten im Gruppen-Chat werden von der Anrufleiste nicht verdeckt (Alt und Neu)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "43. Voice: Funk, Handy, Voice-Pflicht (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1klttwm",
       "text": "Zwei Spieler weit auseinander (über 100 m): Telefonanruf – beide hören sich; Gruppenanruf mit drei Spielern – alle hören sich",
       "done": false
      },
      {
       "id": "bxvo0g",
       "text": "Gleicher Funkkanal, weit auseinander: P2T (Taste halten) und Dauerfunk – Gegenseite hört; anderer Kanal hört nichts",
       "done": false
      },
      {
       "id": "95annw",
       "text": "Nähe: Flüstern/Normal/Schreien/Megafon weiter mit passender Reichweite; Megafon auf 60 m noch hörbar",
       "done": false
      },
      {
       "id": "1aonho7",
       "text": "ESC → Einstellungen → Voice-Chat aus: innerhalb von 2 s Hinweis „Voice-Chat erforderlich“, keine Bewegung/kein Angriff/kein Fahren; wieder an → Hinweis weg, Steuerung frei (Alt und Neu)",
       "done": false
      },
      {
       "id": "d93733",
       "text": "Mikrofon aus (Voice-Chat an): gleicher Hinweis, Zeile „Mikrofon“ rot",
       "done": false
      },
      {
       "id": "1rr2vep",
       "text": "Login/Charakterauswahl bei ausgeschaltetem Voice-Chat: kein Hinweis; nach dem Spawn erscheint er",
       "done": false
      },
      {
       "id": "czai00",
       "text": "txAdmin-Konsole beim Start: „[islandv] pma-voice Brücke aktiv“ (zweimal), beim Stoppen einer Ressource kein „attempt to index a function value“",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "44. Konferenz, Gruppenanruf-Fenster, Trefferreaktion, Tablet-Rand, Voice-Diagnose (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "wwmzg2",
       "text": "1:1-Anruf angenommen → Knopf „Teilnehmer hinzufügen“ (Person mit Plus) → Kontaktliste erscheint; Kontakt antippen → beim Dritten klingelt es, im Fenster „klingelt …“",
       "done": false
      },
      {
       "id": "oiqbo1",
       "text": "Dritter nimmt an → alle drei hören sich (auch weit auseinander), Fenster heißt „Konferenz“ mit Teilnehmerliste",
       "done": false
      },
      {
       "id": "1tjynj2",
       "text": "Nummer eintippen statt Kontakt; falsche Nummer/besetzt/Flugmodus → rote Meldung, Gespräch läuft weiter",
       "done": false
      },
      {
       "id": "ebzer2",
       "text": "In der Konferenz legt einer auf → die anderen bleiben verbunden; bleiben zwei und einer legt auf → Gespräch endet",
       "done": false
      },
      {
       "id": "3xbeg",
       "text": "Eingeladener lehnt ab oder nimmt 30 s nicht ab → Gespräch der anderen läuft weiter; Taste J nimmt die Einladung an",
       "done": false
      },
      {
       "id": "fr77zz",
       "text": "Lautsprecher in der Konferenz: Umstehende hören alle Teilnehmer",
       "done": false
      },
      {
       "id": "c08f9s",
       "text": "Gruppenanruf: Hörer im Gruppenchat → Anruffenster „Gruppenanruf“ mit Dauer und Teilnehmern; keine Leiste mehr im Chat",
       "done": false
      },
      {
       "id": "6cr0w6",
       "text": "Gruppenanruf eingehend: Klick auf die Dynamic Island → Anruffenster „Eingehender Gruppenanruf“, Annehmen/Ablehnen funktionieren; Lautsprecher und Auflegen im Fenster",
       "done": false
      },
      {
       "id": "hr3k1v",
       "text": "Altes Design, Tablet offen: Maus knapp links/rechts/unterhalb neben dem Gerät → Tablet wird durchsichtig; auf dem Rahmen/Bildschirm → voll sichtbar; Neues Design unverändert",
       "done": false
      },
      {
       "id": "1wyhaf3",
       "text": "`/voicediag` während Telefonat bzw. im Funk (beide Seiten, `/voicediag [ID]`): Meldungen notieren und an Claude geben",
       "done": false,
       "run": [
        "/voicediag",
        "/voicediag [ID]"
       ]
      }
     ]
    }
   ]
  },
  {
   "title": "45. Voice-Brücke, GTA-Treffer, Gruppenanruf-Teilnehmer (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "5n85sp",
       "text": "Startlog txAdmin: keine Lua-Fehler aus pma-voice server/module/phone.lua oder radio.lua",
       "done": false
      },
      {
       "id": "1sw33pv",
       "text": "Gruppenanruf: Home drücken, Anruf wieder öffnen → Teilnehmernamen weiter sichtbar",
       "done": false
      },
      {
       "id": "88gpp1",
       "text": "Gruppenanruf ablehnen, später im Gruppenchat auf den Hörer → beitreten (solange zwei im Anruf)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "46. Durchsuchen, P-Taste, Nahkampf, Entfesseln, Admin-Nametag (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "11h18y0",
       "text": "X-Menü → Durchsuchen (Person gefesselt): 10 s Abtast-Animation mit Fortschrittsbalken, danach öffnet sich das Inventar",
       "done": false
      },
      {
       "id": "9xygm5",
       "text": "Während des Durchsuchens weggehen oder die Person wird entfesselt → „Das Durchsuchen wurde abgebrochen.“, kein Inventar",
       "done": false
      },
      {
       "id": "1fz7v9a",
       "text": "Fremdes Inventar: kein Schlüssel- und kein Kleidungssymbol; im eigenen Inventar beide weiter vorhanden",
       "done": false
      },
      {
       "id": "eo7a9e",
       "text": "Taste P: Ragdoll wie bisher, das Pausenmenü öffnet sich nicht mehr (ESC öffnet es weiter)",
       "done": false
      },
      {
       "id": "3hftle",
       "text": "Faustschlag gegen anderen Spieler: normale GTA-Trefferreaktion; Leben sinkt einmal um den kleineren Wert (kein Abziehen und Zurückgeben mehr)",
       "done": false
      },
      {
       "id": "gegp6q",
       "text": "Mit Weste schlagen: Weste sinkt nur um den kleineren Wert",
       "done": false
      },
      {
       "id": "1bjxyyg",
       "text": "Paintball/Schusswechsel: Getroffener liegt bei keinem der beiden Spieler „tot“ am Boden; Leben/Weste sinken einmal um ca. 35 %",
       "done": false
      },
      {
       "id": "96737s",
       "text": "Tödlicher Schuss: Opfer stirbt bei allen gleich (Todesbildschirm, Paintball zählt den Treffer)",
       "done": false
      },
      {
       "id": "1d5o8s0",
       "text": "Gefesselte Person von hinten entfesseln: nach der Entfessel-Animation keine Hände-auf-dem-Rücken-Haltung mehr, Person läuft normal",
       "done": false
      },
      {
       "id": "j82hmg",
       "text": "Stadt: keine Fußgänger, kein fahrender Verkehr; geparkte Autos stehen weiter am Straßenrand und lassen sich mit Dietrich aufbrechen",
       "done": false
      },
      {
       "id": "1wwm0b",
       "text": "Laden-/Job-NPCs stehen weiter an ihrem Platz",
       "done": false
      },
      {
       "id": "1kbi0tf",
       "text": "Karte: keine Kreise der Gang-Gebiete mehr; `/gebiete` zeigt weiter Besitzer",
       "done": false,
       "run": [
        "/gebiete"
       ]
      },
      {
       "id": "8wj1zf",
       "text": "Admin (Admindienst oder F7): Nametag zeigt „Vorname Nachname (Accountname) [Charakter-ID] Frak X“",
       "done": false
      },
      {
       "id": "zrkydw",
       "text": "Spieler in eine Fraktion einladen/entlassen → Fraktions-ID im Admin-Nametag ändert sich sofort",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "47. Slot-Inventar Phase 1 (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1o9eife",
       "text": "Startlog: Migration V101 „inventory_slot_layout angelegt“, keine Warnung „Slot-Anordnung wird nicht gespeichert“",
       "done": false
      },
      {
       "id": "unyer7",
       "text": "Inventar benutzen wie bisher (Items aufnehmen, verschieben, wegwerfen, geben): keine Änderung im Verhalten, keine Fehler im Serverlog",
       "done": false
      },
      {
       "id": "b8bk4x",
       "text": "/settings → Inventar: Slot-Einstellungen sichtbar, „Slot-Limits durchsetzen“ steht auf aus",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "48. Funk-Namen, Ringle (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "12db7hu",
       "text": "Öffentlicher Funkkanal (z. B. 200): beim Funken kein Name im HUD",
       "done": false
      },
      {
       "id": "k9ymtm",
       "text": "Fraktionskanal: Name in Fraktionsfarbe; Staatskanal 100–110/911 mit zwei Staatsfraktionen: Namen beider sichtbar",
       "done": false
      },
      {
       "id": "15q8mzs",
       "text": "Handy offen, Pfeiltasten links/rechts: Funkmodus ändert sich nicht; Handy zu: Pfeiltasten schalten wie bisher Dauerfunk/PTT/aus",
       "done": false
      },
      {
       "id": "13tfpsu",
       "text": "Ringle: Leertaste startet, Schlange läuft gleichmäßig, Felder scharf und quadratisch, Futter erscheint nie auf der Schlange",
       "done": false
      },
      {
       "id": "8rbar6",
       "text": "Ringle: zwei schnelle Richtungstasten werden nacheinander ausgeführt, keine Umkehr in sich selbst; Biss in sich selbst → Game Over, Leertaste neu",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "49. DMV-Lizenz, Streifen-Sicht, Special Units, Übersicht (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "rdxkzu",
       "text": "DMV-Tablet → Lizenzvergabe: Liste scrollt bis Jagdschein (altes und neues Design)",
       "done": false
      },
      {
       "id": "104i637",
       "text": "Lizenz ausstellen, Person weiter als 3 m weg: Meldung „muss dir gegenüberstehen“; nah: Zahlungsfenster bei der Person (Bar/Karte), Lizenz erst nach Zahlung, Geld in der DMV-Kasse",
       "done": false
      },
      {
       "id": "s8qo3m",
       "text": "Zweites Ausstellen bei offener Zahlung bzw. vorhandener Lizenz: abgelehnt; Zahlung abbrechen: Meldung an den DMV, danach erneut möglich",
       "done": false
      },
      {
       "id": "1251y6x",
       "text": "/settings → DMV: Preis ändern wirkt sofort im Zahlungsfenster",
       "done": false
      },
      {
       "id": "1ea1yr4",
       "text": "Streifen-App: FIB (niedriger Rang) sieht alle Behörden; SAPD-/GOV-/Army-Leitung nur die eigenen Streifen",
       "done": false
      },
      {
       "id": "a2yfq9",
       "text": "Special Units: Unit-Mitglied ohne Special Duty sieht App, Streifen- und Einsatz-Ansicht „Special Units“ nicht; im Special Duty ja; SAPD/FIB/GOV/Army R10+, Chief, Commander ohne Special Duty ja",
       "done": false
      },
      {
       "id": "1c3e62x",
       "text": "FIB Rang 1 sieht die Übersicht von SAMD/SAPD/DMV/GOV/Army; SAPD R9 sieht keine fremde Übersicht, R10 schon; /settings → FIB Mindestrang ändern wirkt nach erneutem Öffnen des Tablets",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "50. Slot-Inventar: Raster-Oberfläche (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1v0mwxa",
       "text": "I-Taste: Tasche als Raster (5 Spalten, 25 Plätze), Kopf „belegt / gesamt Plätze“, die ersten drei Felder mit . , - beschriftet (altes und neues Design, /settings → Design)",
       "done": false
      },
      {
       "id": "ecvxha",
       "text": "Ziehen innerhalb der Tasche: verschieben auf leeres Feld, zusammenführen auf gleiches Item, Tausch mit anderem Item; Anordnung bleibt nach Neuöffnen und nach Relog",
       "done": false
      },
      {
       "id": "1y1uveh",
       "text": "Umschalt+Ziehen und Rechtsklick → Teilen: Mengen-Dialog, geteilter Stapel landet im Zielfeld bzw. im ersten freien Feld",
       "done": false
      },
      {
       "id": "1w181kk",
       "text": "Ziehen in Rucksack/Kofferraum/Lager/Spind/Haus/Handschuhfach auf ein bestimmtes Feld: Mengen-Dialog, Item landet genau dort; belegtes Feld mit anderem Item: „Der Platz ist belegt!“",
       "done": false
      },
      {
       "id": "1jag63m",
       "text": "Doppelklick bzw. Rechtsklick → Benutzen (nur Tasche, nur benutzbare Items); Ziehen auf „Wegwerfen“ und Rechtsklick → Wegwerfen: Mengen-Dialog, nur aus diesem Feld",
       "done": false
      },
      {
       "id": "hoiqau",
       "text": "Beweismittel (Hülsen): jedes Feld zeigt beim Überfahren seinen eigenen Beweistext",
       "done": false
      },
      {
       "id": "1seltpi",
       "text": "Durchsuchen (fremdes Inventar): Raster nur lesend, Wegwerfen/Entziehen wie bisher; Geben-Modus: Rechtsklick → Geben",
       "done": false
      },
      {
       "id": "13nqisb",
       "text": "Labor-Loot, Szenario-Lager, Staatsbank, Flecca: weiterhin Liste; Ziehen zwischen Liste und Raster funktioniert",
       "done": false
      },
      {
       "id": "a6g9um",
       "text": "Erst nach diesen Tests: /settings → Inventar → „Slot-Limits durchsetzen“ an; volle Tasche (25 Plätze) lehnt ein 26. Item ab, Überlauf-Felder rot",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "51. Slot-Inventar: Schnelltasten . , - und Admindienst-Schriftzug (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "cbsbo1",
       "text": "Bestandsspieler: Weste liegt auf Feld „.“, Verbandskasten auf „,“ (erste Anordnung); Taste . zieht die Weste an (5 s), Taste , heilt (3 s), es wird genau das Item aus dem Feld verbraucht",
       "done": false
      },
      {
       "id": "1bz072w",
       "text": "Beliebiges benutzbares Item (z. B. Essen) auf Feld „-“ ziehen, Taste - benutzt es; nicht benutzbares Item → Meldung „… kann nicht benutzt werden“",
       "done": false
      },
      {
       "id": "s26rld",
       "text": "Feld „-“ leer → Meldung „Taste „-“ ist nicht belegt“; Feld „.“/„,“ leer und Weste/Verband nur im Rucksack → wie bisher aus dem Rucksack",
       "done": false
      },
      {
       "id": "udfgn9",
       "text": "Paintball/Fraktionskampf: . und , geben Weste/Heilung ohne Item wie bisher",
       "done": false
      },
      {
       "id": "wot6t6",
       "text": "Minus bricht keine Animation mehr ab (Numpad 0 schon); Tasten in GTA-Einstellungen → FiveM als „Schnelltaste 1–3“ umlegbar, frühere Umbelegung von . und , bleibt",
       "done": false
      },
      {
       "id": "1pb9tuc",
       "text": "Bei offenem Fenster, gefesselt, tot, im Gefängnis: Schnelltasten tun nichts",
       "done": false
      },
      {
       "id": "1keqt27",
       "text": "Admin im Dienst: andere Spieler sehen keinen roten „Admindienst“-Schriftzug mehr; Admin-Nametags (Name/Leben) im Dienst und mit F7 weiterhin",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "52. Slot-Inventar: Sonderlager als Raster, Abschluss (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1xitzc5",
       "text": "Labor, Humanlabor, Staatsbank, Flecca, Labor-Loot/Szenario-Lager erscheinen als Raster („n Gegenstände“), keine Liste darunter",
       "done": false
      },
      {
       "id": "f3x05c",
       "text": "Aus diesen Rastern in die Tasche ziehen und umgekehrt: Mengen-Dialog, Items kommen an; Wegwerfen (Rechtsklick) nur bei Labor/Humanlabor/Staatsbank",
       "done": false
      },
      {
       "id": "1htwpgv",
       "text": "Rucksack, Kofferraum, Lager usw.: unter dem Raster steht keine zusätzliche Liste mehr",
       "done": false
      },
      {
       "id": "1gmdwom",
       "text": "/settings → Inventar: Slot-Anzahl je Lagerart ändern wirkt nach erneutem Öffnen",
       "done": false
      },
      {
       "id": "109gfoy",
       "text": "Danach /settings → Inventar → „Slot-Limits durchsetzen“ einschalten und volle Lager prüfen (Ablehnung „keine Plätze mehr“, kein Item-Verlust)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "53. Dealer-Verkauf: Menü zu, Sperre (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "q5azqa",
       "text": "Beim Dealer „… Verkaufen“ wählen: NativeUI schließt sich, Fortschrittsbalken läuft, laufen/springen/einsteigen geht nicht",
       "done": false
      },
      {
       "id": "s3mr7n",
       "text": "Während des Verkaufs: Funk (F4, Sprechen), Telefon (F2) und Tablet (F3) öffnen und wieder schließen – danach weiterhin gesperrt",
       "done": false
      },
      {
       "id": "1ndxrci",
       "text": "E bricht ab („Verkauf abgebrochen.“), danach sofort wieder frei; nach regulärem Ende ebenfalls frei",
       "done": false
      },
      {
       "id": "2fd1ol",
       "text": "Gleiches bei Item-Verkäufer (Rohstoffe), Labor aufbrechen, Schlösser wechseln, Reparatur-Kit/GPS/Alarmanlage/Peilsender/Detektor, Verbandskasten: Telefon/Tablet öffnen und schließen → weiterhin gesperrt; E bricht ab und gibt sofort frei",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "54. Razzia: Army im Dienst, GOV im Special Duty, Schließzeit in /settings (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "inxvb7",
       "text": "Army im Dienst oder GOV im **Special Duty** zählt bei der Razzia zur Mindestzahl (4) und als Anwesender am Dealer (Punkte); GOV im normalen Dienst zählt nicht",
       "done": false
      },
      {
       "id": "1hy4nuu",
       "text": "Army/GOV (wenn sie zählen) sehen Blip, Meldungen und Punktestand der Razzia; F10 am Dealer startet für Army/GOV keine Razzia",
       "done": false
      },
      {
       "id": "y0fxri",
       "text": "Hehler hochnehmen: Army im Dienst und GOV im Special Duty zählen zur Mindestzahl (4) und bekommen die Meldung „Hehler hochgenommen“; F10 am Hehler löst bei ihnen nichts aus",
       "done": false
      },
      {
       "id": "1cfpi9f",
       "text": "/settings → Dealer: „Dealer nach erfolgreicher Razzia geschlossen für (Stunden)“ – geänderter Wert gilt für die nächste erfolgreiche Razzia",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "55. E-Abbruch, Item-Klick, Wegwerf-Animation (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "lijtdy",
       "text": "Dealer-/Item-Verkauf, Labor, Schlosswechsel, Item-Nutzung: E bricht ab und die Aktion startet NICHT sofort neu; ein zweites E danach startet sie wieder",
       "done": false
      },
      {
       "id": "1msw3ef",
       "text": "Klick auf ein Item (ohne Ziehen) zeigt Namen + Benutzen/Teilen/Geben/Wegwerfen; Ziehen auf ein anderes Feld verschiebt wie bisher; Doppelklick benutzt (beide Designs)",
       "done": false
      },
      {
       "id": "9ju6yc",
       "text": "Wegwerfen: Charakter legt das Item ab und steht danach an derselben Stelle (kein Versatz nach links)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "56. Diebstahl-Fahrzeuge, Schmuggel- und Hehler-Standorte (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1ab0oml",
       "text": "Nach dem Neustart erscheinen über die Zeit herrenlose Fahrzeuge am Straßenrand (Log „Herrenloses Fahrzeug …“); /settings theft.spawnsPerDay testweise hochsetzen",
       "done": false
      },
      {
       "id": "8f42m2",
       "text": "Herrenloses Fahrzeug: abgeschlossen, mit Dietrich aufbrechen und kurzschließen, beim Hehler (Badfrak) verkaufen",
       "done": false
      },
      {
       "id": "4com65",
       "text": "Unberührtes Fahrzeug verschwindet nach der Lebensdauer, wenn niemand in der Nähe ist",
       "done": false
      },
      {
       "id": "1bd8c39",
       "text": "/schmuggel zeigt die neuen Routen (Paleto→Chumash, Chumash→Vespucci, LSIA→Sandy, Sandy-Heli→Cayo); Start- und Abgabepunkte erreichbar",
       "done": false
      },
      {
       "id": "81bqhp",
       "text": "Hehler-Peds an Hafen Terminal, Paleto Bay, Sandy Shores, Cypress Flats stehen auf dem Boden und nicht in Wänden (sonst /hehleradmin verschieben)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "57. Neue Item-Icons (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "13mpbzz",
       "text": "Inventar (alt + neu), Shop und Warenübersicht zeigen die neuen Icons; keine leeren/kaputten Bilder",
       "done": false
      },
      {
       "id": "6i8hvu",
       "text": "Icons sind in den Slots gut erkennbar (besonders Tuning-Kits, Medikamente, Waffen)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "58. Abstürze und Asservaten-Transport (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "gx8bf0",
       "text": "/settings → Absturz → „MAZ jetzt auslösen“: Announce an alle „Ein Militärflugzeug ist abgestürzt!“ (ohne Ort); Wrack und Kiste stehen auf dem Boden",
       "done": false
      },
      {
       "id": "1rrjt4m",
       "text": "Schweißbrenner an der Kiste (MAZ) bzw. am Wrack (Heli): Fortschritt, danach Inventar mit Beute-Bereich (Militärkisten / Langwaffen)",
       "done": false
      },
      {
       "id": "1pax33u",
       "text": "Zivilist kann die MAZ-Kiste nicht öffnen; den Heli schon",
       "done": false
      },
      {
       "id": "1mssolt",
       "text": "Militärkiste: Badfrak mit Brechstange bekommt Militärware; Staat bekommt Hinweis Asservatenkammer",
       "done": false
      },
      {
       "id": "1r6bjpl",
       "text": "Behörden-LKW (SAPD/FIB/Army, auch fremde Behörde) leer am LKW-Punkt → Bestätigung → Boxen im Kofferraum, nur so viel wie passt; Kammer der Behörde des Punkts entsprechend leerer",
       "done": false
      },
      {
       "id": "1g2foqk",
       "text": "LKW mit Waren am LKW-Punkt → Bestätigung → Waren im Fraktionslager (bis zur Lagergröße)",
       "done": false
      },
      {
       "id": "qq5zx2",
       "text": "Humane Labs: Boxen abgeben; beim nächsten Humane-Labs-Szenario liegen die Items im Lager",
       "done": false
      },
      {
       "id": "19sxml4",
       "text": "Badfrak bricht eine Beweismittelbox mit der Brechstange auf und bekommt Items aus der Kammer",
       "done": false
      },
      {
       "id": "jervuc",
       "text": "/settings: Absturzorte, Schmuggelrouten/Radarzonen, Hehler, Asservaten-Punkte anlegen/verschieben/entfernen (alt + neu, Rückfrage)",
       "done": false
      },
      {
       "id": "zev9g7",
       "text": "crash.enabled aus → in der Primetime kein automatischer Absturz",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "59. Inventar-Aktionen, NPC-Fahrzeuge, Tauchen, Seerouten (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "h38qbh",
       "text": "Klick auf ein Item: unten im Inventar Name + Benutzen/Teilen/Geben/Wegwerfen (alt + neu), Item markiert; × schließt",
       "done": false
      },
      {
       "id": "1c9u46o",
       "text": "Kein kaputtes Bild mehr im Inventar (fehlendes Icon → Original oder leer)",
       "done": false
      },
      {
       "id": "143c21g",
       "text": "Fort Zancudo: keine Panzer/Militärfahrzeuge; Strand: keine fahrenden NPC-Motorräder; Wasser: keine NPC-Boote",
       "done": false
      },
      {
       "id": "wxwb2n",
       "text": "Casino: Parkplatz und Vorfahrt ohne zufällige NPC-Fahrzeuge, auch nach 10 Minuten und nach Wegfahren/Wiederkommen",
       "done": false
      },
      {
       "id": "k5l55s",
       "text": "/settings → Welt → „Geparkte NPC-Fahrzeuge erlauben“ aus: nach höchstens 30 s nirgends mehr geparkte NPC-Autos; wieder an: sie kommen zurück",
       "done": false
      },
      {
       "id": "aosthp",
       "text": "NPC-Wächter: Laden-/Job-NPCs, Jagdtiere, Miet-, Job- und Spielerfahrzeuge erscheinen weiterhin normal",
       "done": false
      },
      {
       "id": "tgy8k1",
       "text": "Support-Laptop → Spielerliste → Adminpanel: neue Aktionen (Heilen, Weste, Entfesseln, Festsetzen, Nachricht, Item geben, Entlassen, Verwarnung zurücknehmen, Fraktionssperre aufheben)",
       "done": false
      },
      {
       "id": "1ypfk0h",
       "text": "Fraktions-Apps → Verwaltung: jede Mitgliederzeile einzeilig; Special Units: Dienstzeiten, Protokoll, Verwalten (grün) in dieser Reihenfolge",
       "done": false
      },
      {
       "id": "fpfyok",
       "text": "Dienstzeiten: Spalte „Rang“ zeigt bei allen die Zahl",
       "done": false
      },
      {
       "id": "gmfmbt",
       "text": "Geparkte NPC-Autos in der Stadt gibt es weiter (Fahrzeugdiebstahl)",
       "done": false
      },
      {
       "id": "2pr1rl",
       "text": "Unter Wasser ca. 50 Sekunden Luft; /settings → Welt → Wert ändern wirkt sofort",
       "done": false
      },
      {
       "id": "rt3ese",
       "text": "Motor mit O an/aus (und P drücken), danach tauchen → weiterhin ca. 50 Sekunden Luft, nicht nach 2 Sekunden tot",
       "done": false
      },
      {
       "id": "bjzkx",
       "text": "/schmuggel zeigt Seeroute mit Startpunkt auf offener See; Start vom Boot aus (40 m), Ziel auf offener See; Army bekommt im Seeweg „Kontakt“",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "60. Illegale Einnahmen nur Schwarzgeld (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1wz8v58",
       "text": "Schmuggel abliefern: nur Schwarzgeld (100× = 10.000 $), Bargeld unverändert",
       "done": false
      },
      {
       "id": "69ooo2",
       "text": "Dealer-Verkauf, /rob, /schutzgeld, Hauseinbruch-Bargeldfund, Hehler: nur Schwarzgeld, kein Bargeld",
       "done": false
      },
      {
       "id": "t36c67",
       "text": "Schwarzgeld beim Wäscher waschen geht weiter",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "61. Item-Icons, Beute, Verschieben, /settings-Werkzeuge (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "nmi6vt",
       "text": "Waffen, Munition, Fische, Getränke im Inventar/Shop/Wrack zeigen Icons (keine kaputten Bilder)",
       "done": false
      },
      {
       "id": "ffpz11",
       "text": "Aus Heli-/MAZ-Wrack herausnehmen: Beute-Fenster bleibt offen",
       "done": false
      },
      {
       "id": "mk5da1",
       "text": "Item zwischen Tasche und Kofferraum schieben: Charakter rückt nicht nach links",
       "done": false
      },
      {
       "id": "1pi6xpp",
       "text": "/settings → Absturz: „MAZ jetzt auslösen“/„Heli-Absturz jetzt auslösen“ oben sichtbar; Suche „heli“ findet den Button",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "62. Rangbezeichnungen (15.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "553fpj",
       "text": "/settings → Rangbezeichnungen: Fraktion wählen, Ränge 0–12 erscheinen mit aktueller Bezeichnung",
       "done": false
      },
      {
       "id": "1okwxsz",
       "text": "Bezeichnung ändern und speichern: Meldung „gespeichert“, nach erneutem Laden noch da; leeren = eingebaute Bezeichnung",
       "done": false
      },
      {
       "id": "nugfpk",
       "text": "Laptop-App der Fraktion: Übersicht und Verwaltung zeigen „Rang N · Bezeichnung“ (auch offline Mitglieder)",
       "done": false
      },
      {
       "id": "1gmfs1g",
       "text": "Rang + / Rang −: Ausführender, Betroffener und andere Mitglieder online bekommen eine Meldung mit Bezeichnung",
       "done": false
      },
      {
       "id": "1xuklgd",
       "text": "Einstellung „Rangänderung: alle Fraktionsmitglieder benachrichtigen“ aus: nur Ausführender und Betroffener",
       "done": false
      },
      {
       "id": "1eiezy0",
       "text": "Darknet Fraktion 32: Nicht-Leitung sieht keine fremden Ränge/Bezeichnungen",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "63. Item-Aktionen ohne Scrollen (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "joukbv",
       "text": "Item anklicken bei vollem Raster: Buttons erscheinen sofort unten an der Stelle von „Waffe wegwerfen“, ohne Scrollen",
       "done": false
      },
      {
       "id": "pjwtg3",
       "text": "✕ schließt die Leiste, „Waffe wegwerfen / Waffe zerlegen“ ist wieder da",
       "done": false
      },
      {
       "id": "1xp9z81",
       "text": "Altes und neues Design",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "64. Einrichtung der Safehouse-Anwesen (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1et6yq",
       "text": "The Vinewood Residence (543 / 712): innen eingerichtet (Möbel, Wände, Kunst)",
       "done": false
      },
      {
       "id": "1l0pqd8",
       "text": "Richman Villa, Rockford Hills (-1630 / 470): innen eingerichtet",
       "done": false
      },
      {
       "id": "1illp5i",
       "text": "Tongva Estate (-2601 / 1874): innen eingerichtet, Hang weiterhin begehbar",
       "done": false
      },
      {
       "id": "15jwkg6",
       "text": "/mapdiag: Entity-Sets der Anwesen mit Interior ≠ 0",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "65. Ausweis-Name, Rangbezeichnung, SAMD/SAPD/GOV (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "8u5kc6",
       "text": "Fremden Personalausweis ansehen (Durchsuchen → Ausweis bzw. gezeigt bekommen): Strg+V fügt „Vorname Nachname“ ein",
       "done": false
      },
      {
       "id": "1gybgvn",
       "text": "Dienstausweis und eigener Ausweis: nichts wird kopiert",
       "done": false
      },
      {
       "id": "13awv31",
       "text": "Fraktions-App → Übersicht: Rangbezeichnung nur einmal („Rang 7 · Sergeant“)",
       "done": false
      },
      {
       "id": "1d0rrxp",
       "text": "Nach dem Start: Log der Migration V107, Türen/Garagen/Fraktion heißen SAPD/SAMD/GOV bzw. „Government“",
       "done": false
      },
      {
       "id": "1gvheji",
       "text": "Meldungen/Laptop/Handy-Notruf zeigen SAPD, SAMD, GOV statt LSPD, LSMD, DOJ",
       "done": false
      },
      {
       "id": "f0xbg6",
       "text": "Islapic: Fraktionskonto heißt „Government“ bzw. SAPD/SAMD, Log V108",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "66. Islapic-Handles, /checkliste, /settings (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1yv3hyu",
       "text": "Nach dem Start: Log der Migration V109 („@lspd → @sapd“ usw.), Islapic-Fraktionskonten heißen @sapd, @samd, @gov",
       "done": false
      },
      {
       "id": "yl9mev",
       "text": "Islapic: Suche nach @sapd findet das Konto, Beiträge und Follower sind noch da",
       "done": false
      },
      {
       "id": "x454ic",
       "text": "/checkliste öffnet mit „Zu testen“; ein vom Server erkannter Punkt verschwindet dort und steht unter „Erledigt“",
       "done": false
      },
      {
       "id": "1cko1db",
       "text": "/checkliste: OK/Fehler/Zurücksetzen, Notiz-Knopf, „x erledigte Punkte ausgeblendet – anzeigen“, beide Designs",
       "done": false
      },
      {
       "id": "1ecgksk",
       "text": "/settings: Bereiche auf-/zuklappen, Kategorie öffnen, Gruppenüberschriften, Wert ändern und zurücksetzen",
       "done": false
      },
      {
       "id": "1fsc9dy",
       "text": "/settings: „Geändert“ zeigt nur abweichende Werte; Suche nach Kategorie (z. B. „Schmuggel“) findet sie; Rangbezeichnungen unter „Fraktionen & Staat“; beide Designs",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "67. Checkliste nur bei Erfolg, LSMC → SAMD (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "hgtuuk",
       "text": "Befehl aus der Checkliste mit falscher Eingabe ausführen (rote Meldung): Punkt bleibt unter „Zu testen“",
       "done": false
      },
      {
       "id": "3nkkaw",
       "text": "Derselbe Befehl richtig ausgeführt: Punkt wandert nach „Erledigt“ („vom Server erkannt“)",
       "done": false
      },
      {
       "id": "feto42",
       "text": "/settings: „Anteil für die SAMD-Kasse“ und „Behandlung durch SAMD“; Dienstzeiten zeigen „SAMD“; FIB-Dispatch „(SAMD)“",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "68. Streifen-App: Übersicht (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1guj9z9",
       "text": "Streifen-App öffnen: Übersicht ist die Startseite; Freigabe, DEFCON und alle sieben Behörden werden angezeigt",
       "done": false
      },
      {
       "id": "17op3z5",
       "text": "SAPD/SAMD/GOV/Army/DMV (auch Leitung): FIB und Special Units mit Leitstellen-Status, aber Dienstzahl „–“",
       "done": false
      },
      {
       "id": "jqbabd",
       "text": "FIB-Mitglied bzw. Spieler im Special Duty: Dienstzahl von FIB und Special Units sichtbar",
       "done": false
      },
      {
       "id": "1xhl5zf",
       "text": "Special-Unit-Mitglied ohne Special Duty (ohne Leitung): Dienstzahl von FIB und Special Units „–“",
       "done": false
      },
      {
       "id": "1mkgb3v",
       "text": "SAMD-/DMV-Leitung (Rang 10+): FIB-Zahl sichtbar, Special Units „–“; SAPD-/GOV-/Army-Leitung: beide sichtbar",
       "done": false
      },
      {
       "id": "lbphbf",
       "text": "/leitstelle übernehmen → „Aktualisieren“: Behörde zeigt „Aktiv“ mit Nummer; abgeben → „Inaktiv“",
       "done": false
      },
      {
       "id": "1965ui8",
       "text": "DEFCON ändern bzw. Freigabe erteilen/entziehen → „Aktualisieren“ zeigt den neuen Stand",
       "done": false
      },
      {
       "id": "t1jok2",
       "text": "„Im Dienst“ stimmt mit den Mitgliedern im Dienst überein; beide Designs",
       "done": false
      },
      {
       "id": "5dd485",
       "text": "Streifen- und Einsatz-App: IslandV-Blau (wie Support), Kopfleiste im Fraktions-Reiter in Fraktionsfarbe",
       "done": false
      },
      {
       "id": "n8ttwy",
       "text": "Special-Units-App → Verwaltung: Rang und Nummer stehen in allen Zeilen bündig, auch mit Knöpfen Verwalten/Dienstzeiten/Protokoll",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "69. /sf-Rangmeldung und Checklisten-Reset (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1cxixon",
       "text": "/sf [Spieler] [gleiche Fraktion] [höherer Rang]: Admin, Betroffener und Fraktion erhalten „befördert“ mit Rangbezeichnung",
       "done": false
      },
      {
       "id": "w6jywk",
       "text": "/sf mit niedrigerem Rang: Meldung „herabgestuft“; /sf in eine andere Fraktion: keine Rangmeldung",
       "done": false
      },
      {
       "id": "uw9l9h",
       "text": "Nach Neustart: Server-Log zeigt Backup und „V110 … alte Erkennung(en) entfernt“; /checkliste ohne alte Auto-Erkennungen",
       "done": false
      },
      {
       "id": "e3m59s",
       "text": "Tabelle test_checklist_auto_bak_v110 enthält die alten Einträge",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "70. Spielersuche in Befehlen, Chat oben mittig (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "mkdovi",
       "text": "/sf Vorname Nachname Fraktion Rang funktioniert; ebenso /sf Accountname … und /sf Spieler-ID …",
       "done": false
      },
      {
       "id": "1ywzcf2",
       "text": "Je ein Befehl mit Accountname statt Name: /heal, /goto, /setdim, /w, /giveitem, /kick (Grund mit mehreren Wörtern)",
       "done": false
      },
      {
       "id": "hzoyfq",
       "text": "/warn und /tban per Accountname; /unban, /setfs, /remfs, /unsuspend per Accountname offline",
       "done": false
      },
      {
       "id": "1rdjwvw",
       "text": "/setfs mit Accountname eines Accounts mit mehreren Charakteren: Hinweis „bitte Vor- und Nachname“",
       "done": false
      },
      {
       "id": "16ky7em",
       "text": "/kick mit unbekanntem Namen: „Spieler nicht gefunden“, keine Ansage",
       "done": false
      },
      {
       "id": "qeq65u",
       "text": "/dienstnummer, /chief, /codename, /scheidung per Accountname",
       "done": false
      },
      {
       "id": "dxztjl",
       "text": "Chat (T) öffnet oben mittig; Ansagen oben bleiben lesbar",
       "done": false
      },
      {
       "id": "1vsedxd",
       "text": "Ohne Spielerangabe gilt man selbst: /sf 2 13, /heal, /revive, /giveitem 50 2, /setdim 5, /dienstnummer 123",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "71. DEFCON und Freigabe in der Streifen-App, Akten-App blau (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1vna0c3",
       "text": "Streifen-App → Übersicht als SAPD/FIB/GOV/Army ab Rang 10: Knöpfe 1–5, Klick öffnet Bestätigung, „Ausrufen“ setzt DEFCON und Durchsage",
       "done": false
      },
      {
       "id": "9k9duu",
       "text": "Unter Rang 10 bzw. SAMD/DMV: keine Knöpfe, nur Anzeige",
       "done": false
      },
      {
       "id": "ji70fc",
       "text": "DEFCON 4/5 und Freigabe inaktiv: SAPD/FIB ab Rang 8 im Dienst sehen „Manuell erteilen“; Army erhält die Meldung",
       "done": false
      },
      {
       "id": "15kvnrn",
       "text": "Manuell erteilt: „Entziehen“ sichtbar und wirksam; bei DEFCON 1–3 statt Knopf der Hinweis „Entzug erst ab DEFCON 4“",
       "done": false
      },
      {
       "id": "qqijxh",
       "text": "Offene Übersicht eines zweiten Spielers aktualisiert sich nach Änderung (auch /defcon)",
       "done": false
      },
      {
       "id": "6z1x2v",
       "text": "Fraktions-Apps SAPD, FIB, GOV, Army, SAMD, DMV, Special Units: keine DEFCON- oder Streifendienst-Kachel mehr, Übersicht sonst unverändert",
       "done": false
      },
      {
       "id": "ybj429",
       "text": "Akten-App: IslandV-Blau, Kopfleiste in Fraktionsfarbe; beide Designs",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "72. Eigene Inhalte und /assetcheck (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "wkgttv",
       "text": "/assetcheck ohne eigene Packs: meldet Fahrzeuge und Kleidung (fehlende = Altlasten der Datenbank, Liste im Serverlog)",
       "done": false
      },
      {
       "id": "1qtguyq",
       "text": "Ein Test-Fahrzeug in islandv_cars: nach Neustart /veh <spawnname> funktioniert, /assetcheck meldet es nicht als fehlend",
       "done": false
      },
      {
       "id": "dacg7f",
       "text": "Ein Test-Kleidungs-Pack in islandv_clothes_01: /cc zeigt die neuen Drawables hinter den originalen; bestehende Outfits unverändert",
       "done": false
      },
      {
       "id": "m7mktb",
       "text": "Eine Test-Map in islandv_maps lädt ohne Flackern",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "73. Fahrzeuge per Befehl eintragen (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "19p4omn",
       "text": "Nach Neustart: Server-Log zeigt Migration V111 (Spalte vehicles.modelClass)",
       "done": false
      },
      {
       "id": "8ou385",
       "text": "/addvehicle mit unbekanntem Spawnnamen: Hinweis „gibt es im Spiel nicht“, nichts eingetragen",
       "done": false
      },
      {
       "id": "1vha05a",
       "text": "/addvehicle mit bereits eingetragenem Modell: Hinweis mit Fahrzeug-ID",
       "done": false
      },
      {
       "id": "1agk4xy",
       "text": "/addvehicle ivtest 85000 (eigenes Auto aus [assets]): Meldung mit ID, Art, Kraftstoff, Tank, Kofferraum, Kosten; /veh ivtest spawnt es",
       "done": false
      },
      {
       "id": "3il5o8",
       "text": "Eigenes Motorrad eintragen: als Gutschein/Fraktionsfahrzeug fahrbar (Zweirad, nicht Auto) – auch nach Neustart",
       "done": false
      },
      {
       "id": "1d6q454",
       "text": "/addvehicleshop ivtest <Autohaus-ID>: erscheint (sofort bzw. nach /refreshveh) im Autohaus, Kauf funktioniert",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "74. Kleidung per Befehl eintragen (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "t0ui39",
       "text": "/addcloth ohne Name oder mit falschem Slot: verständlicher Hinweis",
       "done": false
      },
      {
       "id": "18is7x0",
       "text": "/addcloth m 11 <zu hohes Drawable> 0 100 binco Test: Hinweis mit vorhandenem Bereich",
       "done": false
      },
      {
       "id": "paoe6e",
       "text": "/addcloth m 11 <Drawable> alle 100 binco Test: Teile im Binco sofort sichtbar und kaufbar",
       "done": false
      },
      {
       "id": "1p6r09p",
       "text": "Gleicher Befehl erneut: „schon vorhanden“, keine doppelten Teile",
       "done": false
      },
      {
       "id": "ehwcb8",
       "text": "/addcloth w p0 <Drawable> 0 0 f2 Mütze: nach erneutem Einloggen in der SAPD-Umkleide",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "75. Charakter-Editor, Kleidungsladen und Umkleide (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "mq3s2c",
       "text": "Neuer Mann im Editor: Männerfrisuren, unter Behaarung gibt es den Bart, Bart und Bartfarbe wirken am Charakter",
       "done": false
      },
      {
       "id": "1shnj16",
       "text": "Neue Frau im Editor: Frauenfrisuren, kein Bart",
       "done": false
      },
      {
       "id": "y77kwh",
       "text": "Eltern: Ähnlichkeit und Hautton stehen auf 50 % und wirken sofort",
       "done": false
      },
      {
       "id": "rz6xj",
       "text": "Farbauswahl (alt und neu): Farbe/Zweitfarbe umschalten, Pfeile, „Wie Farbe“, Farben stimmen mit dem Spiel überein",
       "done": false
      },
      {
       "id": "4b8klp",
       "text": "Kleidungsladen: jedes Teil steht einmal da, Klick zeigt die Farben und eine Vorschau am Charakter, Kauf nur aus der Auswahl",
       "done": false
      },
      {
       "id": "3ptakp",
       "text": "Warenkorb: „−“ entfernt genau dieses Teil, dasselbe Teil geht nicht doppelt hinein",
       "done": false
      },
      {
       "id": "vk72pl",
       "text": "Umkleide: gleiche Darstellung, „Anziehen“ zieht die gewählte Farbe an, Outfits 1–8 laufen",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "76. Juwelier-Interior und Kleidungs-Packs (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "xsp8i1",
       "text": "Juwelier Vangelico: Verkaufsraum begehbar, keine geschlossene Attrappe, Kleidungsladen dort nutzbar",
       "done": false
      },
      {
       "id": "9phtsy",
       "text": "server.cfg ohne ensure [clothes]: Konsole zeigt „Kleidungs-Packs in fester Reihenfolge: …“, kein „Access denied for command start“, Kleidung aus dem Pack sichtbar",
       "done": false
      },
      {
       "id": "1dcqn2r",
       "text": "Zweites Pack in [clothes] gelegt, Neustart: kommt hinten dazu, bestehende Kleidung sieht unverändert aus",
       "done": false
      },
      {
       "id": "bsd2sx",
       "text": "/assetcheck zeigt die Reihenfolge der Kleidungs-Packs",
       "done": false
      },
      {
       "id": "1oek4uf",
       "text": "Pack testweise herausgenommen: Warnung in Konsole und /assetcheck, /addcloth gesperrt; zurückgelegt → wieder frei",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "77. Update-Hinweis im HUD und Special-Units-Liste (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "bsezt4",
       "text": "Testserver nach einem Push: oben in der Mitte „Update verfügbar“, dann „Update wird installiert“ mit Schritt und Laufzeit",
       "done": false
      },
      {
       "id": "l37mf",
       "text": "Nach dem Bauen: grüner Hinweis „Update installiert, bitte neustarten“; nach dem Neustart in txAdmin ist er weg",
       "done": false
      },
      {
       "id": "1wrtom7",
       "text": "Fehlschlagender Stand (z. B. roter Test): roter Hinweis „Update fehlgeschlagen – nicht neustarten“",
       "done": false
      },
      {
       "id": "4smmrn",
       "text": "Live-Server (islandv_testserver false): nie ein Update-Hinweis",
       "done": false
      },
      {
       "id": "1xzkztp",
       "text": "Erstes Verbinden mit allen Asset-Packs (Cache geleert): kein Kick während des Ladebildschirms, auch wenn es länger als 5 Minuten dauert; danach läuft die Login-Frist ab dem Login-Fenster",
       "done": false
      },
      {
       "id": "akid2g",
       "text": "Startlog Testserver: „HUD-Update-Hinweis aktiv (laufender Stand <Commit>)“ (ab dem zweiten Update nach diesem Stand), keine „Filesystem permission check“-Zeilen zu update-status alle 15 s",
       "done": false
      },
      {
       "id": "18zyn50",
       "text": "Nach „Update installiert“: Countdown „Neustart in m:ss“ im HUD, Minutenmeldungen; nach Ablauf Kick mit „Serverrestart!“, txAdmin startet den Server neu, Hinweis danach weg",
       "done": false
      },
      {
       "id": "g5irp5",
       "text": "/neustartstopp während des Countdowns: Neustart bleibt aus, alle bekommen eine Meldung, HUD zeigt „Automatischer Neustart abgebrochen“",
       "done": false
      },
      {
       "id": "v041kz",
       "text": "Neuer Push während des Countdowns: Countdown bricht ab, nach dem neuen „installiert“ startet er erneut",
       "done": false
      },
      {
       "id": "owci76",
       "text": "/settings → Testserver: Auto-Neustart aus → nur Hinweis, kein Countdown; Vorwarnzeit ändern wirkt beim nächsten Update",
       "done": false
      },
      {
       "id": "bkflrn",
       "text": "Special-Units-App → Verwaltung: Namen und Rangbezeichnungen vollständig, kein „…“, Spalten bündig, wenig Leerraum",
       "done": false
      },
      {
       "id": "113v2l7",
       "text": "Ohne `add_ace resource.islandv command.quit allow`: nach dem Countdown einmal Kick, dann Log „Neustart fehlgeschlagen“, Einloggen wieder möglich, KEIN zweiter Countdown; HUD „in txAdmin neu starten“",
       "done": false
      },
      {
       "id": "u7n8y2",
       "text": "Mit der add_ace-Zeile: Countdown → Kick → txAdmin startet den Server neu",
       "done": false
      },
      {
       "id": "bhu1cp",
       "text": "Juwelier Vangelico: keine „Closed for Refurbishment“-Tafeln, Eingang offen, Verkaufsraum begehbar",
       "done": false
      },
      {
       "id": "19yammu",
       "text": "Auto ins tiefe Wasser fahren: Motor geht aus, startet nicht mehr (auch nach Rausziehen) bis zur Reparatur; gilt auch für /veh",
       "done": false
      },
      {
       "id": "f5emxg",
       "text": "Boot, Jetski, Amphibienfahrzeug: fahren im Wasser normal weiter",
       "done": false
      },
      {
       "id": "3grkey",
       "text": "Auto nur mit Rädern im flachen Wasser: fährt weiter",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "78. Fraktionsrechte und Rangrechte (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1in1x7k",
       "text": "Leitung (Rang 10) → Verwaltung → Mitglied „Verwalten“: Einzelrechte nach Gruppen, je Recht „ab Rang X“ oder „durch Rang“",
       "done": false
      },
      {
       "id": "j5i73m",
       "text": "Rang-3-Mitglied bekommt „Mitglieder einladen“ → kann einladen; nach Entzug nicht mehr",
       "done": false
      },
      {
       "id": "ct1duq",
       "text": "Reiter „Rangrechte“ nur für Rang 10+: „Mitglieder entlassen“ auf Rang 5 → Rang 5 kann niedrigere Ränge entlassen, Rang 4 nicht; „Zurück“ setzt auf Vorgabe",
       "done": false
      },
      {
       "id": "qbdli5",
       "text": "Rang 10 kann keine Schwelle über 10 setzen; Rechte mit Schwelle 11/12 sind gesperrt (auch nicht vergebbar)",
       "done": false
      },
      {
       "id": "1ew4lrl",
       "text": "Ohne Änderungen verhält sich alles wie vorher (Kasse, Lager, Garagen, Rundmeldungen, Akten, Razzia, Labor, Werkbank, Defibrillator …)",
       "done": false
      },
      {
       "id": "1ar6kuv",
       "text": "Knöpfe Rank +/−, Kick, F-Medic und Einladung erscheinen nur mit dem jeweiligen Recht; altes und neues Design",
       "done": false
      },
      {
       "id": "1012pr1",
       "text": "Gang (Darknet-App): Reiter „Rangrechte“ und Einzelrechte für Lager, Razzia/Labor/Werkbank funktionieren",
       "done": false
      },
      {
       "id": "15imf6v",
       "text": "Fremd-Apps (Übersicht/Streifen) mit Einzelrecht unter Rang 10 sichtbar; /tuerlog, /dienstnummer, /chief folgen den Rechten",
       "done": false
      },
      {
       "id": "2tdx7v",
       "text": "Waffen-Gang: Rang 3 sieht an der Werkbank nur Rezepte bis Rang 3; Einzelrecht „Werkbank: Revolver“ → Revolver und Revolver-Magazin erscheinen und lassen sich herstellen",
       "done": false
      },
      {
       "id": "1wcmx0a",
       "text": "DMV Rang 1: „Abschleppen“ im Menü → Meldung „Rang oder Recht fehlt“; mit Recht klappt es",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "79. Absturzplan verteilt (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1yrtt64",
       "text": "Server-Log „Absturzplan …“: Arten wechseln sich ab (z. B. heli, maz, heli, maz), Abstände mindestens 25 min, MAZ mindestens 2 h, Heli mindestens 1,5 h auseinander",
       "done": false
      },
      {
       "id": "l9tl7y",
       "text": "Absturzplan zeigt je Primetime genau einen MAZ und einen Heli",
       "done": false
      },
      {
       "id": "9ydw03",
       "text": "/absturzadmin start heli: großes Militärflugzeug-Wrack erscheint; Schweißbrenner rund um den Rumpf möglich, Beute öffnet sich",
       "done": false
      },
      {
       "id": "1a1lsky",
       "text": "/settings → Absturz → Wrack-Modell „Buzzard“ bzw. „klein“ → nächster Heli-Absturz nutzt das Modell (Buzzard-Wrack sichtbar?)",
       "done": false
      },
      {
       "id": "oz4amw",
       "text": "Neustart spät in der Primetime: Log „… entfällt – Mindestabstände passen nicht mehr“, verbleibende Abstürze halten die Abstände",
       "done": false
      },
      {
       "id": "1i9cl50",
       "text": "Neustart in den letzten 15 min der Primetime: Log „Absturzplan …: keiner“ (kein Absturz mehr kurz vor Ende)",
       "done": false
      },
      {
       "id": "1n4792y",
       "text": "/settings → Absturz → „Mindestabstand“ ändern → gilt ab dem nächsten Plan (nächster Primetime-Beginn bzw. Neustart in der Primetime)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "80. Handy: „Wo ist?“, Nummern blockieren, Klingeltöne (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "4oa68e",
       "text": "Server startet mit V114 ohne Fehler (Tabellen character_phone_blocks, character_location_shares, character_phone_settings)",
       "done": false
      },
      {
       "id": "1pj3biq",
       "text": "Kontakt öffnen: Avatar mit Initiale, Name, Nummer; Kacheln Anrufen/Nachricht/Favorit funktionieren, Stern bleibt nach erneutem Öffnen gesetzt; altes und neues Design",
       "done": false
      },
      {
       "id": "103bxj9",
       "text": "Kontakt → „Standort teilen“: Gegenüber bekommt Hinweis, sieht unter „Wo ist?“ → Personen die Anfrage; erst nach „Annehmen“ erscheint der Marker auf der Karte",
       "done": false
      },
      {
       "id": "zr1d1t",
       "text": "„Wo ist?“: Marker bewegt sich mit der Person (ca. alle 5 s), Chip antippen zoomt auf die Person; Spiel/Sat/Print, Zoom +/−, Mausrad und Ziehen funktionieren",
       "done": false
      },
      {
       "id": "pdx1r8",
       "text": "Teilende Person im Flugmodus oder in einem Haus → „Kein Signal“, ausgeloggt → „Offline“; wer nur selbst teilt, sieht die andere Person nicht",
       "done": false
      },
      {
       "id": "1e194no",
       "text": "„Teilen“-Reiter: Freigabe per Nummer und aus den Kontakten, „Entziehen“ (zweimal tippen) → Marker beim Gegenüber verschwindet",
       "done": false
      },
      {
       "id": "onvz3b",
       "text": "Nummer blockieren → Anruf dieser Nummer: Anrufer hört besetzt, beim Blockierenden klingelt nichts; SMS dieser Nummer kommt nicht an (Absender: „nicht zugestellt“)",
       "done": false
      },
      {
       "id": "1d4058z",
       "text": "Einstellungen → Blockierte Nummern → Entblocken → Anruf und SMS kommen wieder an",
       "done": false
      },
      {
       "id": "1mxei4i",
       "text": "Einstellungen → Klingelton/SMS-Ton: Vorhören (Play/Stopp) und Auswahl; eingehender Anruf und SMS nutzen den gewählten Ton, auch nach Relog",
       "done": false
      },
      {
       "id": "13idp5m",
       "text": "/settings → Handy: Intervall und Höchstzahlen ändern wirkt sofort",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "81. Design je Bereich: Smartphone, Tablet, Funkgerät, HUD, Benachrichtigungen, Ankündigungen (16.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "15kt59o",
       "text": "/settings → Oberfläche: sechs neue Einträge „Design Smartphone/Tablet/Funkgerät/HUD/Benachrichtigungen/Ankündigungen“, alle auf „Wie Gesamtdesign“; ohne Änderung sieht alles aus wie vorher",
       "done": false
      },
      {
       "id": "mbkrtv",
       "text": "Gesamtdesign Alt, Smartphone auf Neu → Handy im neuen Design (Island, Uhr-Widget, Apps), Tablet/Funk/HUD/Inventar bleiben alt; sofort ohne Relog",
       "done": false
      },
      {
       "id": "juwyoy",
       "text": "Gesamtdesign Neu, Tablet auf Alt → Tablet im alten Design (Rahmen, Kacheln, Apps wie Akte/Streifen), Rest neu; Ein-/Ausfahren passt zum jeweiligen Design",
       "done": false
      },
      {
       "id": "1286w16",
       "text": "Funkgerät einzeln Alt/Neu umstellen → nur das Funkgerät ändert sich",
       "done": false
      },
      {
       "id": "k2bmqx",
       "text": "HUD einzeln Alt/Neu → nur das HUD oben rechts (Geld, Funk, Uhrzeit, Essen/Trinken) wechselt",
       "done": false
      },
      {
       "id": "13udv17",
       "text": "Benachrichtigungen einzeln Alt/Neu → Meldungen rechts wechseln (Neu: Glas-Karte mit Symbol, Alt: farbige Kopfzeile), Rest bleibt",
       "done": false
      },
      {
       "id": "7y1oei",
       "text": "Ankündigungen einzeln Alt/Neu → Announce oben wechselt (Neu: dunkle Karte mit Leuchtkante, Alt: vollflächige Farbe), Rest bleibt",
       "done": false
      },
      {
       "id": "1iwr7fa",
       "text": "Mit „Spieler dürfen Design wählen“ an: Spielerwahl wirkt nur auf Bereiche mit „Wie Gesamtdesign“",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "82. Serverzeit deutsche Zeit (17.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "15t31nf",
       "text": "Serverstart: Konsole zeigt „Zeitzone Europe/Berlin (+01:00), Serverzeit HH:MM“ mit der aktuellen deutschen Uhrzeit",
       "done": false
      },
      {
       "id": "1khhme4",
       "text": "Neustart nach 22:45 deutscher Zeit: „Absturzplan …: keiner“; Neustart z. B. 19:00: Abstürze zwischen 19:00 und 22:45",
       "done": false
      },
      {
       "id": "o5bcfm",
       "text": "Automatische Neustarts kommen um 12:00 und 02:00 deutscher Zeit (Ankündigung vorher)",
       "done": false
      },
      {
       "id": "1dq8ijw",
       "text": "/absturzadmin plan bzw. Zeitangaben im Handy/Tablet (Lotto, Wettbewerbe) zeigen deutsche Uhrzeit",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "83. Inventar 4 je Reihe, Schnelltasten in Reihe 2, Shop-Bilder (17.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "11s55jz",
       "text": "Server startet mit V115 ohne Fehler (vorher automatisches Backup)",
       "done": false
      },
      {
       "id": "1kedo9t",
       "text": "Inventar: 4 Plätze pro Reihe; die Felder „. , -“ sind die ersten drei Plätze der zweiten Reihe",
       "done": false
      },
      {
       "id": "1kokrxs",
       "text": "Was vor dem Update auf „.“/„,“/„-“ lag (z. B. Weste, Verband), liegt danach wieder auf derselben Taste; Taste drücken benutzt es",
       "done": false
      },
      {
       "id": "g59lue",
       "text": "Neue Items landen zuerst in Reihe 1 bzw. hinter den Schnelltasten, die Schnelltasten-Felder erst, wenn sonst alles voll ist",
       "done": false
      },
      {
       "id": "c1z0aw",
       "text": "Teilen per Rechtsklick legt den Teil in den ersten freien normalen Platz",
       "done": false
      },
      {
       "id": "105nyq0",
       "text": "Neuer Charakter: Weste liegt auf „.“, Verband auf „,“ (Reihe 2)",
       "done": false
      },
      {
       "id": "1qabjkm",
       "text": "Shop (24/7, Waffenladen usw.): Item-Bilder sichtbar, ebenso in Warenübersichten; beide Designs",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "84. Regelwerk-Rolle, Startpaket, Login-Bonus, Closed Alpha (17.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "6w4esh",
       "text": "Server startet mit V116 und V117 ohne Fehler",
       "done": false
      },
      {
       "id": "12bx96m",
       "text": "Bot-Dienst eingerichtet (deploy/server/README.md → Discord-Bot); `journalctl -u islandv-discord-bot` zeigt „Discord-Gateway verbunden – Regelwerk-Button aktiv“",
       "done": false
      },
      {
       "id": "rm9ouj",
       "text": "Discord: Bot hat „Rollen verwalten“, steht über der Regelwerk-Rolle, darf im Regelwerk-Channel „Kanal ansehen“ + „Nachrichten senden“",
       "done": false
      },
      {
       "id": "16w6b5d",
       "text": "txAdmin-Konsole `islandv_regelwerk_button` → Log „Regelwerk-Button gepostet: …“, im Channel steht unter dem Regelwerk die Nachricht mit grünem Button „Akzeptieren“ (Befehl nur einmal ausführen)",
       "done": false
      },
      {
       "id": "1dgxj0c",
       "text": "Regelwerk im Channel: Kästen im IslandV-Blau (§1–§8), Button „Akzeptieren“ unter der letzten Nachricht; Link in der Abweisungsmeldung führt zum Anfang des Regelwerks",
       "done": false
      },
      {
       "id": "1stj7tq",
       "text": "Testaccount klickt „Akzeptieren“ → sofort Rolle + Meldung „Regelwerk angenommen …“ (nur für ihn sichtbar); erneuter Klick → „bereits angenommen“",
       "done": false
      },
      {
       "id": "f4319w",
       "text": "Neuer Spieler ohne Rolle: Account erstellen → Meldung mit Link zum Regelwerk; nach dem Klick erneut verbinden → Account wird angelegt",
       "done": false
      },
      {
       "id": "1m1pa9h",
       "text": "Team entfernt einem Spieler die Rolle per Hand → Account-Erstellung wieder abgewiesen, bis er erneut klickt",
       "done": false
      },
      {
       "id": "18pov9s",
       "text": "Server-Neustart in txAdmin: Button funktioniert auch WÄHREND des Neustarts (Bot-Dienst läuft weiter)",
       "done": false
      },
      {
       "id": "1g65gwu",
       "text": "Nach einem Update (Push): Bot startet von selbst neu (`journalctl -u islandv-discord-bot`: erneut „verbunden“)",
       "done": false
      },
      {
       "id": "1z869x",
       "text": "Bot-Dienst kurz stoppen (`sudo systemctl stop islandv-discord-bot`), klicken → „Interaktion fehlgeschlagen“, KEINE Rolle; Dienst starten, erneut klicken → Rolle",
       "done": false
      },
      {
       "id": "1dfdx2a",
       "text": "Neuer Charakter: nach dem Intro Meldung „Dein Startpaket …“; Konto +10.000 $, Items im Inventar, Auto in der angegebenen Garage",
       "done": false
      },
      {
       "id": "u7dnsl",
       "text": "Zweiter Charakter desselben Accounts bekommt kein zweites Startpaket",
       "done": false
      },
      {
       "id": "1bsx3tx",
       "text": "Bestehender Account: beim nächsten Login einmal Startpaket",
       "done": false
      },
      {
       "id": "1k55vjv",
       "text": "Login-Bonus: erster Login des Tages +1.500 $ („Tag 1 von 7“), weiterer Login am selben Tag nichts; am nächsten Tag „Tag 2 von 7“",
       "done": false
      },
      {
       "id": "wivir4",
       "text": "/settings → Einsteiger: Werte ändern (z. B. Fahrzeug „keins“) wirkt beim nächsten neuen Account",
       "done": false
      },
      {
       "id": "x5pqa8",
       "text": "Datenbank: `account_alpha` füllt sich mit Spieltagen",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "85. Discord folgt dem Spiel (17.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1wphwyx",
       "text": "Server startet mit V118 ohne Fehler; `journalctl -u islandv-discord-bot` zeigt „PROBELAUF main-Discord …“",
       "done": false
      },
      {
       "id": "1016ex2",
       "text": "Probelauf-Liste prüfen: stimmen die geplanten Rollen (+/-) und Kicks? Keine Fremdrollen (Entwickler, Booster, Bürger) in der Liste",
       "done": false
      },
      {
       "id": "1cgwes1",
       "text": "/settings → Discord → „Rollen-Abgleich scharf“ an → Einreisebeamter/Eventverwaltung werden angelegt, Rollen vergeben",
       "done": false
      },
      {
       "id": "ybh8qu",
       "text": "/sa auf Supporter → innerhalb 1 min Rollen „Supporter“ + „Team“; /sa 0 → Teamrollen weg, „Ehrenmitglied“ da",
       "done": false
      },
      {
       "id": "e41p4a",
       "text": "/setfv bzw. /settv → Rolle Fraktionsverwaltung/Teamverwaltung kommt und geht",
       "done": false
      },
      {
       "id": "hzw7xa",
       "text": "Charakter auf Fraktionsrang 10 → „Leader“ im Haupt-Discord; Rang 9 → Leader weg",
       "done": false
      },
      {
       "id": "1pzz01e",
       "text": "Team-Discord: neues Teammitglied bekommt DM mit Einladung; nach Beitritt sofort Teamrang; /sa 0 → Kick + DM",
       "done": false
      },
      {
       "id": "ye883i",
       "text": "Fraktions-Discord: Fraktionsbereich je Fraktion angelegt (Rolle, Leader-Rolle, Kategorie mit allgemein/Sprachkanal/leitung)",
       "done": false
      },
      {
       "id": "1xuf4jx",
       "text": "Fraktions-Einladung ingame → DM mit Einladung; nach Beitritt Fraktionsrolle; Uninvite → Kick (Superadministrator/Fraktionsverwaltung ohne Fraktion bleibt)",
       "done": false
      },
      {
       "id": "1nabl1n",
       "text": "/sf ändert Fraktion → Discord-Rolle folgt (ohne Relog)",
       "done": false
      },
      {
       "id": "8f2m39",
       "text": "Fraktions-Discord: Leader bekommen „Leader“, Mitglieder „Staatsfraktion“ bzw. „Badfraktion“; „United States Army [NOCH NICHT!]“ wird als Army erkannt",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "86. Fraktionen verwalten (17.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "rndpyx",
       "text": "Server startet mit V119 ohne Fehler (Spalten `fraction.archived`, `discord_fraction_map.color`)",
       "done": false
      },
      {
       "id": "1k6jkw",
       "text": "/settings → Fraktionen → „Fraktionen verwalten“: Liste aller Fraktionen; „Fraktion anlegen“ (Gang, Farbe Lila, Name) → nächste freie ID 15",
       "done": false
      },
      {
       "id": "1tkuayv",
       "text": "Neue Fraktion: /sf auf sie möglich; im Fraktions-Discord (scharf) Rolle in Lila + Kategorie „💬 | <Name>“ mit #informationen, #chat, Talk",
       "done": false
      },
      {
       "id": "yvh86y",
       "text": "Umbenennen → Name ingame sofort neu, Discord-Rolle und Kategorie folgen; doppelter Name wird abgelehnt",
       "done": false
      },
      {
       "id": "1r8rovp",
       "text": "Farbe ändern → Schutzgeld-Läden sofort in neuer Farbe, Discord-Rollenfarbe folgt",
       "done": false
      },
      {
       "id": "1pe9f30",
       "text": "Archivieren (nur Projektleiter): Mitglieder online bekommen Meldung und sind raus (Waffen weg), offline ebenso; Gebiete/Läden/Händler neutral; Discord-Rolle wird allen entzogen, Rolle und Kanäle bleiben",
       "done": false
      },
      {
       "id": "45ugsh",
       "text": "Archivieren einer Grundfraktion (1–7) und im Gangwar wird abgelehnt; /sf auf archivierte Fraktion: „gibt es nicht“",
       "done": false
      },
      {
       "id": "y46oj4",
       "text": "Wiederherstellen → Fraktion wieder da (ohne Mitglieder), Geld/Lager unverändert",
       "done": false
      },
      {
       "id": "19ukrrb",
       "text": "Ohne Recht (unter Manager, ohne Fraktionsverwaltung) kein Zugriff; Archivieren erst ab Projektleiter",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "87. Adminränge verwalten – Rangleiter (17.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "15w772j",
       "text": "Server startet mit V120 + V121 ohne Fehler; `/adminrang liste`: 7 Einreisebeamter … 1 … Projektleiter oben (Stufe 1 Einreisebeamter … 7 Projektleiter)",
       "done": false,
       "run": [
        "/adminrang liste"
       ]
      },
      {
       "id": "1e11575",
       "text": "Gamedesigner ist kein Rang mehr: /rechte → Zusatzrolle „Gamedesign“ vergeben → Spieler hat die Rechte „ab allen Teamrängen“ (z. B. /goto, /t), aber nicht /kick",
       "done": false
      },
      {
       "id": "qjl9nd",
       "text": "/settings → Server & Betrieb → Adminränge → „Rang einfügen“ über Moderator, Farbe Grün, Name „Senior Moderator“ → Stufe 4, Administrator bis Projektleiter je eine Stufe höher",
       "done": false
      },
      {
       "id": "7dv2wd",
       "text": "/sa <Name> 4 → „Senior Moderator“; hat alle Moderator-Rechte, keine Administrator-Rechte; Noclip geht (wie Moderator)",
       "done": false
      },
      {
       "id": "1x9mut7",
       "text": "/rechte: Auswahl zeigt „Senior Moderator · Stufe 4“; Recht auf „ab Senior Moderator“ stellen → Moderator verliert es, Senior Moderator und höher haben es",
       "done": false
      },
      {
       "id": "wjhhxj",
       "text": "Danach weiteren Rang unter „Senior Moderator“ einfügen → Recht bleibt bei „Senior Moderator“ (wandert mit), Stufen stimmen",
       "done": false
      },
      {
       "id": "1hl6k4k",
       "text": "Archivieren: mit Träger oder mit Recht, das auf ihn zeigt, abgelehnt; sonst archiviert, Ränge darüber rücken herunter; Wiederherstellen mit Platzwahl",
       "done": false
      },
      {
       "id": "edp9ow",
       "text": "/sa: nur unter eigener Stufe, Manager und höher nur Projektleitung; /sa <Name> 0 entfernt den Rang",
       "done": false
      },
      {
       "id": "kyj23l",
       "text": "Discord (scharf): Rolle „Senior Moderator“ in Grün im Haupt- und Team-Discord; Umbenennen/Farbe folgen; Gamedesigner-Rolle kommt über die Zusatzrolle",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "88. Website: Onepager und UCP (17.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "nx8a73",
       "text": "Lokal: `npm run build:web`, dann `npm run web -- --cfg <secrets.cfg>` → http://localhost:8090 öffnet die Startseite",
       "done": false
      },
      {
       "id": "amugpm",
       "text": "Startseite: Hero mit Serverstatus (Spielerzahl, wenn der FXServer läuft), Über uns mit echten Zahlen, Features, Rollen (Reiter klicken), FAQ aufklappbar, Mitmachen, Zugänge",
       "done": false
      },
      {
       "id": "dzgo7",
       "text": "Animationen: Abschnitte blenden beim Scrollen ein, Zahlen zählen hoch, Karten heben sich bei Maus; mit „Bewegung reduzieren“ (Windows: Animationen aus) bleibt alles ruhig",
       "done": false
      },
      {
       "id": "1ki2w8a",
       "text": "Feiertags-Design: im Dezember bis 26.12. Schnee + „Frohe Weihnachten“; Vorschau mit /?saison=halloween und /?saison=ostern; mit islandv_web_season \"aus\" keine Deko",
       "done": false
      },
      {
       "id": "15z3d8k",
       "text": "/regelwerk: gleich wie im Discord, Abschnitte aufklappbar; /team: Ränge mit Farbe, höchste oben, Gamedesigner extra",
       "done": false
      },
      {
       "id": "v3ta5c",
       "text": "„Jetzt spielen“ und „Discord beitreten“ erscheinen erst, wenn islandv_web_connect / islandv_web_discord_invite gesetzt sind",
       "done": false
      },
      {
       "id": "vepfst",
       "text": "Discord-Login (islandv_discord_client_id/_secret in secrets.cfg, Redirect-URI <öffentliche URL>/auth/callback im Developer-Portal eingetragen): Anmelden → UCP zeigt Account, Rang, Zusatzrollen, Verwarnungen, Charaktere mit Geld und Fraktion",
       "done": false
      },
      {
       "id": "36dg3d",
       "text": "Angemeldet bleiben: Browser schließen, Website neu starten → UCP öffnet ohne neues Anmelden; erst „Abmelden“ meldet ab (FXServer einmal neu gestartet, damit V122 web_session existiert)",
       "done": false
      },
      {
       "id": "1d0swz8",
       "text": "Discord-Konto ohne IslandV-Account → Hinweis „noch keinen IslandV-Account“; Abmelden → UCP fragt wieder nach Login",
       "done": false
      },
      {
       "id": "zlkhvx",
       "text": "Handy-Ansicht: Menü über ☰, alle Abschnitte lesbar",
       "done": false
      },
      {
       "id": "1w8cku4",
       "text": "UCP: je Charakter Fahrzeuge (Kennzeichen, Garage/unterwegs, km) und Häuser (Eigentümer/Schlüssel/Mieter); Verwarnungen mit Datum (aufgehobene blass); gesperrter Account zeigt Hinweis mit Datum",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "89. Web-ACP über den Spielserver (17.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1m6pg83",
       "text": "ACP „Team“: Testaccount per Rang setzen (Stufe 1) und wieder auf 0 → ingame sofort, Discord-Rolle folgt; als Supporter nicht sichtbar",
       "done": false
      },
      {
       "id": "x0zeh1",
       "text": "ACP „Rechte“: Mindestrang eines Rechts ändern und „Standard“ → ingame /rechte zeigt dasselbe; nur Projektleiter sieht den Bereich",
       "done": false
      },
      {
       "id": "6bb9la",
       "text": "ACP „Balancing“: Waffenfaktor ändern, „Letzte Änderung zurücknehmen“ → ingame /balance zeigt dasselbe",
       "done": false
      },
      {
       "id": "mmkwic",
       "text": "ACP „Anti-Cheat“: Akte eines Spielers öffnen, Vermerk speichern; Schwelle ändern; Auswertung 7 Tage",
       "done": false
      },
      {
       "id": "1fjwk4l",
       "text": "ACP „Admin-Log“: Einträge aus dem ACP tragen „(ACP)“, Suche und Blättern funktionieren",
       "done": false
      },
      {
       "id": "tf60tz",
       "text": "ACP „Adminränge“: Testrang einfügen, umbenennen, Farbe ändern, archivieren → ingame /adminrang liste zeigt dasselbe, Admin-Log mit „(ACP)“",
       "done": false
      },
      {
       "id": "1dvbgw",
       "text": "ACP „Fraktionen“: Testfraktion anlegen und archivieren → Mitglieder raus, Discord folgt; Grundfraktionen 1–7 lassen sich nicht archivieren",
       "done": false
      },
      {
       "id": "1jzdlfu",
       "text": "ACP „Rangbezeichnungen“: Fraktion wählen, Rang umbenennen → ingame sofort sichtbar; Feld leeren = Standard",
       "done": false
      },
      {
       "id": "14h12jz",
       "text": "Supporter ohne /settings-Recht: ACP verweigert Werkzeuge und Rangbezeichnungen",
       "done": false
      },
      {
       "id": "drofq0",
       "text": "`islandv_acp_secret` (gleicher Wert, mind. 32 Zeichen) in der secrets.cfg; FXServer neu starten → Konsole „ACP-Brücke aktiv“; Website neu starten",
       "done": false
      },
      {
       "id": "1gds8dm",
       "text": "Ohne Login: /acp zeigt „Zum Login“; mit Login ohne Recht: Hinweis „fehlen dir die Rechte“",
       "done": false
      },
      {
       "id": "xek09u",
       "text": "Projektleiter: /acp zeigt dieselben Bereiche und Kategorien wie /settings; Suche findet Einstellungen",
       "done": false
      },
      {
       "id": "16jozfl",
       "text": "Wert ändern → „Gespeichert – gilt ab sofort“; ingame /settings zeigt sofort den neuen Wert; Admin-Log/Webhook: „… (ACP) hat …“",
       "done": false
      },
      {
       "id": "19dqeyx",
       "text": "Ungültiger Wert (außerhalb der Grenzen) → Fehlermeldung, nichts geändert; „Standard“ setzt zurück",
       "done": false
      },
      {
       "id": "1xbta76",
       "text": "Spielserver aus → ACP meldet „Spielserver nicht erreichbar“; falsches Geheimnis → „Geheimnis prüfen“, FXServer-Log „ACP-Anfrage abgelehnt“",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "90. UCP-Ausbau, Spieler werben Spieler, ACP-Verwaltung (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "6aw199",
       "text": "UCP „Charaktere“: Visum-Balken, „noch X Paydays“, Payday-Countdown läuft online sekündlich, offline steht „läuft nur online“",
       "done": false
      },
      {
       "id": "5rkqhx",
       "text": "UCP-Karte: Punkt an der richtigen Stelle (z. B. Legion Square → „Los Santos“, Sandy Shores), online aktueller Standort",
       "done": false
      },
      {
       "id": "10g1cqn",
       "text": "UCP: Lizenzen, Job, Business, Telefon, Ehepartner stimmen mit ingame überein",
       "done": false
      },
      {
       "id": "jau59e",
       "text": "Werben: eigener Code im UCP sichtbar, „Kopieren“ legt ihn in die Zwischenablage",
       "done": false
      },
      {
       "id": "1uee90",
       "text": "Werben: neuer Account gibt beim ersten Charakter einen falschen Code ein → Meldung, Charakter wird nicht angelegt; richtiger Code → Anlage",
       "done": false
      },
      {
       "id": "1tg1s6t",
       "text": "Werben: nach Spawn bekommen beide je 2.500 $ (Benachrichtigung); Werber offline → Gutschrift beim nächsten Spawn",
       "done": false
      },
      {
       "id": "fu9mk5",
       "text": "Werben: Geworbener erreicht Visum 3, 5, 8 → beide erhalten die Stufe genau einmal; UCP zeigt Fortschritt und Summe",
       "done": false
      },
      {
       "id": "1ah4cyg",
       "text": "Werben: eigener Code, zweiter Code, Code eines Accounts vom selben PC → abgelehnt",
       "done": false
      },
      {
       "id": "jixykr",
       "text": "/settings „Spieler werben Spieler“: Betrag ändern wirkt sofort; ausgeschaltet → keine Eingabe, keine Auszahlung",
       "done": false
      },
      {
       "id": "mfra50",
       "text": "ACP „Spieler“: Suche nach Account-/Charaktername; Geld ±, Visum, Lizenz an/aus, Fraktion → online sofort sichtbar, offline in der DB",
       "done": false
      },
      {
       "id": "eiyezf",
       "text": "ACP „Spieler“: Verwarnen, Zeitbann, Entbannen, Kick; gegen höherrangiges Teammitglied → abgelehnt",
       "done": false
      },
      {
       "id": "1at7h42",
       "text": "ACP „Businesses“: umbenennen (doppelter Name abgelehnt), Konto ± (nicht unter 0)",
       "done": false
      },
      {
       "id": "1pb3154",
       "text": "ACP „Fahrzeuge“: ausgeparktes Fahrzeug einparken; Besitzer übertragen (Schlüssel weg); löschen nur mit Grund und Bestätigung",
       "done": false
      },
      {
       "id": "1iycrc6",
       "text": "ACP „Fraktionen“: Rang setzen, Mitglied entfernen, Kasse buchen; Fraktions-Discord folgt",
       "done": false
      },
      {
       "id": "19etc35",
       "text": "/rechte → Kategorie „Web-ACP Verwaltung“: Recht entziehen → ACP-Bereich/Knopf verschwindet, Server lehnt ab",
       "done": false
      },
      {
       "id": "1c9tuy0",
       "text": "Team-Seite: Kategorien in Teamfarbe; /adminrang farbe ändern → Website zeigt nach ≤ 1 Min. die neue Farbe",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "91. Regelwerk-Seite in Kategorien (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "llfqcj",
       "text": "/regelwerk: vier Reiter (Allgemein, Discord, Ingame, Fraktionen); Reiter wechselt den Inhalt, Adresse ?kategorie=… bleibt beim Neuladen",
       "done": false
      },
      {
       "id": "1r2i8we",
       "text": "Suche (z. B. „RDM“, „Account“) zeigt Treffer aus allen Kategorien mit Nummer und Fundstelle",
       "done": false
      },
      {
       "id": "un18kx",
       "text": "Direktlink auf eine Regel (z. B. /regelwerk?kategorie=ingame#I-3.1) hebt sie hervor",
       "done": false
      },
      {
       "id": "1jwo14q",
       "text": "Handy-Ansicht: Reiter umbrechen, Regeln lesbar",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "92. Website auf dem VPS (Webhost, 18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "cxxgdv",
       "text": "Update-Journal: „Website bauen … ok“; live/[islandv]/islandv/web/index.html vorhanden",
       "done": false
      },
      {
       "id": "1m3olwp",
       "text": "`systemctl status islandv-web` aktiv; `curl -s http://127.0.0.1:8090/api/site` liefert JSON",
       "done": false
      },
      {
       "id": "f7vfrk",
       "text": "https://DOMAIN öffnet die Startseite mit gültigem Zertifikat; http:// und www leiten auf https://DOMAIN um",
       "done": false
      },
      {
       "id": "1jfiqz9",
       "text": "Discord-Login über https://DOMAIN/auth/discord führt zurück ins UCP und bleibt angemeldet",
       "done": false
      },
      {
       "id": "ui0zfa",
       "text": "Nach einem Update startet islandv-web von selbst neu (Journal), Anmeldung bleibt bestehen",
       "done": false
      },
      {
       "id": "1dwnq51",
       "text": "Port 8090 ist von außen NICHT erreichbar",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "93. Testserver, Freigabe, Wipe, Backups außer Haus (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "10q8ly4",
       "text": "Testserver: in FiveM `connect <Server-IP>:30130` → Login mit Testdaten (Charaktere vom Vortag), Testmodus-Hinweise im Log",
       "done": false
      },
      {
       "id": "6a5crp",
       "text": "Testserver nach 06:30: `journalctl -u islandv-test-restore` zeigt den Import der neuesten Live-Sicherung; danach läuft fivem-test wieder",
       "done": false
      },
      {
       "id": "a00d4u",
       "text": "Offizieller Server: nach Neustart in txAdmin läuft er vom freigegebenen Stand (`promote.sh --status` zeigt live = stable)",
       "done": false
      },
      {
       "id": "c06t79",
       "text": "Update pushen → Testserver bekommt es, offizieller Server nicht; `promote.sh` → Bot und Website starten neu, offizieller Server nach Neustart",
       "done": false
      },
      {
       "id": "bcoxsq",
       "text": "`promote.sh --rollback` → voriger Stand, Bot/Website starten neu",
       "done": false
      },
      {
       "id": "72a4vb",
       "text": "Wipe-Generalprobe auf islandv_test: Probelauf zeigt Zahlen; `--execute` → Charaktere 0, Accounts/Häuser/Fraktionsfahrzeuge bleiben; danach ingame: neuer Charakter, Startpaket, Login-Bonus, Fraktion/Haus kaufbar",
       "done": false
      },
      {
       "id": "mnswa5",
       "text": "Backups außer Haus: nach `offsite-backup-setup.sh` steht in `~/fivem/.offsite-status` „ok“; `rclone ls islandv-crypt:db/daily` zeigt die Sicherung; Wiederherstellung einmal auf den Testserver ausprobieren",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "94. Alpha-Belohnung (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "aumzdg",
       "text": "Während der Alpha (/settings → Einsteiger → Alpha-Erfassung an): Spawn an zwei Kalendertagen → `account_alpha.days` = 2, keine Belohnung",
       "done": false
      },
      {
       "id": "eo5qmt",
       "text": "Alpha-Erfassung aus → nächster Spawn: Hinweis „Danke fürs Testen!“ mit 10.000 $ + Tage × 1.000 $, Bankauszug „Alpha-Belohnung“",
       "done": false
      },
      {
       "id": "1k3rzhs",
       "text": "Erneuter Spawn oder zweiter Charakter desselben Accounts: keine zweite Auszahlung",
       "done": false
      },
      {
       "id": "1ry1fjd",
       "text": "Account ohne Alpha-Teilnahme: nichts",
       "done": false
      },
      {
       "id": "o7fsco",
       "text": "Werte in /settings ändern (Grundbetrag, je Tag, Höchsttage, aus) → wirkt beim nächsten noch offenen Account",
       "done": false
      },
      {
       "id": "4dcuge",
       "text": "Nach dem Wipe (`wipe.sh`): `account_alpha` ist noch da, Auszahlung an den neuen Charakter",
       "done": false
      },
      {
       "id": "3f1gfl",
       "text": "Discord (nach Scharfschalten des Abgleichs): Rolle „Alpha-Tester“ im Haupt-Discord angelegt → Tester bekommen sie",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "95. Datenschutz: Fristen, Auskunft, Löschung (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1iyvi02",
       "text": "/settings → Datenschutz: vier Fristen sichtbar (180/30/30/365), 0 schaltet einen Bereich ab",
       "done": false
      },
      {
       "id": "1fvyq9a",
       "text": "Nach 05:00 (mit Sicherung < 24 h): Konsole „Inhalte aufräumen: …“; alte Chat-Nachrichten, gelöschte IslaPic-Beiträge, alte Anzeigen, erledigte Tickets sind weg",
       "done": false
      },
      {
       "id": "18v65va",
       "text": "Web-ACP → Spieler → Datenauskunft herunterladen: JSON-Datei mit Account, Charakteren, Inventar, Fahrzeugen, Chats …; Passwort/Code geschwärzt; Eintrag im Admin-Log",
       "done": false
      },
      {
       "id": "12efx6j",
       "text": "Löschung prüfen: Zähler stimmen; Teammitglied bzw. Business-Inhaber zeigt Blocker",
       "done": false
      },
      {
       "id": "1vitsbu",
       "text": "Löschauftrag anlegen (Grund + Accountname): Spieler wird getrennt, Verbinden zeigt „Dein Account wird auf deinen Wunsch gelöscht …“",
       "done": false
      },
      {
       "id": "sa2oj0",
       "text": "Zurückziehen: Verbinden geht wieder",
       "done": false
      },
      {
       "id": "n9bx1u",
       "text": "Neustart mit offenem Auftrag: Sicherung „vor-loeschung“, Konsole „Löschauftrag … gelöscht“; Haus wieder kaufbar, Fahrzeuge/Charaktere weg; Logs noch da",
       "done": false
      },
      {
       "id": "1g5tsr4",
       "text": "Danach mit demselben Discord verbinden: neuer Account, Charaktererstellung",
       "done": false
      },
      {
       "id": "e7qk5r",
       "text": "Gebannter Account: nach dem Neustart Charaktere weg, Account und Bann bleiben",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "96. IslaPic im IslandV-Design (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "i10w05",
       "text": "Tablet → IslaPic im alten Design: blaugraue Kopfleiste „ISLAPIC“, dunkle Flächen, IslandV-Blau statt Rosa (Links, Knöpfe, aktiver Menüpunkt)",
       "done": false
      },
      {
       "id": "xcrcc",
       "text": "Herz bei Gefällt mir rot, Unternehmens-/Gruppen-Abzeichen grün, Team-Abzeichen gold",
       "done": false
      },
      {
       "id": "1j0nzay",
       "text": "/settings → Oberfläche → Tablet auf „Neu“: IslaPic folgt der Akzentfarbe des neuen Designs",
       "done": false
      },
      {
       "id": "1wkfld4",
       "text": "Beitrag schreiben, Foto hochladen, kommentieren, folgen – alles bedienbar wie vorher",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "97. Feinschliff Inventar, Handy, Tablet, Website (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "j65rjp",
       "text": "Inventar (alt und neu): Leiste mit Ausweis/Lizenzen/Schlüssel/Kleidung/Geld und Leiste „Waffe wegwerfen/zerlegen“ genau so breit wie das Inventar; beim Durchsuchen „Waffe entziehen“ ebenso",
       "done": false
      },
      {
       "id": "1x6cfzt",
       "text": "Handy → Wo ist?: keine Umschalter Spiel/Sat/Print; Karte bis zum rechten Rand; Personenleiste und Reiter über der Home-Taste, Home-Taste anklickbar",
       "done": false
      },
      {
       "id": "16hx0ex",
       "text": "Handy → Kalender, Staatslotterie, Wettbewerbe, Lifeinvader, Taxi, Banking: Kopfleiste rechts bündig mit dem Inhalt",
       "done": false
      },
      {
       "id": "188nb2p",
       "text": "Handy (Design alt): Home-Taste ist ein einzelner Balken und führt zum Startbildschirm",
       "done": false
      },
      {
       "id": "1o5e697",
       "text": "Staatslotterie: ohne „Deine Lose“ und „Gewinnchance“; Jackpot, Lospreis, Verkauf wie vorher",
       "done": false
      },
      {
       "id": "k92ura",
       "text": "Streifen-App → Übersicht: kein „Aktualisieren“ mehr; Zahlen ändern sich nach spätestens 10 s von selbst (z. B. jemand geht in den Dienst); letzte Zeile frei über der Datumsleiste",
       "done": false
      },
      {
       "id": "hrjlif",
       "text": "Inventar: Geld nur mit einem Dollarzeichen",
       "done": false
      },
      {
       "id": "1j9zfuz",
       "text": "Wo ist? und UCP: GTA-V-Karte; eigener Standort und Freunde an der richtigen Stelle (z. B. Paleto, Sandy, Flughafen prüfen)",
       "done": false
      },
      {
       "id": "ivkwcc",
       "text": "Website angemeldet: oben rechts Profilbild mit Anfangsbuchstaben; Menü mit UCP, ACP nur bei Adminrang/Zusatzrolle, Abmelden; Klick daneben oder Esc schließt",
       "done": false
      },
      {
       "id": "siy1g",
       "text": "Website abgemeldet: wieder „Login“; auf dem Handy-Browser stehen UCP/ACP/Abmelden im Menü",
       "done": false
      },
      {
       "id": "zsz935",
       "text": "UCP: neuer Profilkopf, Kacheln mit Symbolen, Karte (mit Datei gta5.webp: GTA-V-Karte mit Pin an der richtigen Stelle)",
       "done": false
      },
      {
       "id": "1kbpqu2",
       "text": "Regelwerk: „§ 1.1“ usw.; Suche zeigt § und darunter die Kategorie; Link …/regelwerk#A-1.2 springt zur Regel",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "98. Discord: Einladung bei geschlossenen DMs (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1vioeyu",
       "text": "Spieler mit geschlossenen DMs, der ins Team bzw. in eine Fraktion kommt: beim Spawn Hinweis „offene Einladung für den Team-/Fraktions-Discord … Direktnachrichten erlauben“",
       "done": false
      },
      {
       "id": "9qa65m",
       "text": "DMs zugelassen → spätestens nach einer Stunde kommt die Einladung per DM; danach beim Spawn kein Hinweis mehr",
       "done": false
      },
      {
       "id": "15ly6cr",
       "text": "Spieler mit offenen DMs bekommt nie einen Hinweis",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "99. Ladebildschirm (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1ovx48b",
       "text": "Beim Verbinden: Foto, IslandV-Logo, Kasten „Verbindung“ mit Prozent, Schritt 1–5 und Balken; Tipps wechseln alle 8 s",
       "done": false
      },
      {
       "id": "1sf0xvd",
       "text": "Mit music/loading.mp3: Musik startet leise und wird lauter; Pause per Knopf und Leertaste, Stumm, Lautstärke; nach erneutem Verbinden bleibt die Einstellung",
       "done": false
      },
      {
       "id": "y6ouso",
       "text": "Ohne Musikdatei: kein Musik-Kasten, Tipp-Kasten geht bis zum rechten Rand",
       "done": false
      },
      {
       "id": "1nm7vof",
       "text": "Mauszeiger ist auf dem Ladebildschirm sichtbar; nach dem Laden verschwindet der Ladebildschirm wie bisher",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "100. Handy: Telefon, Kontakte, Nachrichten (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "gg7xkg",
       "text": "Telefon: Reiter unten „Ziffernblock“ und „Anrufliste“ mit Symbolen, Leiste bündig unten; beides im alten und neuen Design",
       "done": false
      },
      {
       "id": "1i7q094",
       "text": "Ziffernblock: Tasten mit Buchstaben, Löschtaste entfernt die letzte Ziffer, * und # leeren die Eingabe, grüne Taste ruft an, Enter ruft an",
       "done": false
      },
      {
       "id": "1ml5us1",
       "text": "„Nummer hinzufügen“ öffnet Kontakte → neuer Kontakt mit der Nummer vorausgefüllt",
       "done": false
      },
      {
       "id": "16a8xfa",
       "text": "Anrufliste: nicht angenommener Anruf (Anrufer legt auf oder du lehnst ab) rot „Verpasst“, Filter „Verpasst“ zeigt nur diese; Tippen ruft zurück",
       "done": false
      },
      {
       "id": "206759",
       "text": "Kontakte: Reiter Favoriten/Kontakte; Kontakte A–Z mit Buchstaben (Umlaute unter dem Grundbuchstaben, Zahlen unter #), „+“ nur dort",
       "done": false
      },
      {
       "id": "6b9muv",
       "text": "Favoriten: Tippen ruft an, ⓘ öffnet den Kontakt, Stern im Kontakt setzt/entfernt den Favoriten",
       "done": false
      },
      {
       "id": "1962kcu",
       "text": "Nachrichten: Chatliste mit Avatar/Zeit, Reiter Chats/Gruppen unten; Gruppen funktionieren wie bisher",
       "done": false
      },
      {
       "id": "1o6bt7z",
       "text": "Chat: oben nur Löschen (zweimal tippen); „+“ → Emoji, Standort senden, Anrufen; Eingabeleiste ohne Lücken",
       "done": false
      },
      {
       "id": "16cxwq5",
       "text": "Emojis: alle Kategorien, Emoji wird beim Empfänger richtig angezeigt (auch nach Neuverbinden), nur Emojis = groß",
       "done": false
      },
      {
       "id": "1dnd1ia",
       "text": "Alte Nachrichten mit :) <3 usw. zeigen weiter die Bild-Emojis; Text mit <b> erscheint als Text",
       "done": false
      },
      {
       "id": "1keqp7v",
       "text": "„Wo ist?“: beim Zoomen wird die Karte nicht unschärfer als das Kartenbild selbst",
       "done": false
      },
      {
       "id": "11au8wq",
       "text": "Einstellungen → Hintergrundbild: 8 neue Bilder wählbar, bleiben nach Neuverbinden gesetzt",
       "done": false
      },
      {
       "id": "1dn89t6",
       "text": "/rechte → Zusatzrollen: „Streamingverwaltung“ vergeben/entziehen; Discord-Rolle „Streamingverwaltung“ (muss im Discord angelegt sein) wird vergeben",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "101. Freigabe aus txAdmin (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "hbsrdk",
       "text": "txAdmin → Live Console `freigabe status` → Test- und offizieller Stand erscheinen in der Konsole",
       "done": false
      },
      {
       "id": "1mazqih",
       "text": "`freigabe` → Ausgabe des Skripts, am Ende „FERTIG – Freigabe erteilt. Du kannst den Server jetzt in txAdmin neu starten.“; Neustart → neuer Stand läuft",
       "done": false
      },
      {
       "id": "pv53fj",
       "text": "`freigabe` erneut ohne neuen Teststand → „Nichts Neues …“",
       "done": false
      },
      {
       "id": "wxw634",
       "text": "`freigabe zurueck` → alter Stand aktiv, Meldung zum Neustart",
       "done": false
      },
      {
       "id": "a4tv63",
       "text": "Spieler im Chat /freigabe → passiert nichts",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "102. Automatischer Neustart (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "130mwjy",
       "text": "Vor 11:55 bzw. 01:55 keine Ankündigung",
       "done": false
      },
      {
       "id": "iyzkma",
       "text": "11:55 bzw. 01:55: rote Ankündigung „in 5 Minuten (12:00 Uhr)“, danach jede Minute rot (4, 3, 2, 1 Minute); Neustart um 12:00/02:00",
       "done": false
      },
      {
       "id": "1nathhq",
       "text": "Nach dem Neustart um 02:00 ist der Tagesbonus zurückgesetzt",
       "done": false
      },
      {
       "id": "1n1o43c",
       "text": "/restart 3 → rote Ankündigung mit Uhrzeit, Neustart nach 3 Minuten",
       "done": false
      },
      {
       "id": "y4edm5",
       "text": "/settings → Server: Vorwarnzeit ändern wirkt beim nächsten Mal",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "103. Army-Streifen auf der Karte (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "eevvzb",
       "text": "Freigabe aktiv (z. B. DEFCON 3): SAPD-Leitstelle sieht Army-Streifenfahrzeuge als „Army · Name“ auf der Karte",
       "done": false
      },
      {
       "id": "eqn79u",
       "text": "Army-Leitstelle sieht SAPD-Streifen als „SAPD · Name“",
       "done": false
      },
      {
       "id": "16cfjp1",
       "text": "Freigabe entzogen (DEFCON 4/5) → Partnermarker verschwinden nach kurzer Zeit, eigene bleiben",
       "done": false
      },
      {
       "id": "1p9r3pd",
       "text": "FIB sieht keine Army-Marker",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "104. Klassisches HUD (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "123ilux",
       "text": "Links über der Minimap: Training, Essen, Trinken, Sprachreichweite, Funk, Bargeld – nichts überdeckt die Minimap (auch bei anderer Bildschirmauflösung)",
       "done": false
      },
      {
       "id": "1dg1vox",
       "text": "Sprachreichweite wechseln: Stufe 1–3 füllt das Feld zu ⅓/⅔/voll mit 1/2/3 Wellen; Stufe 4 voll mit Megafon",
       "done": false
      },
      {
       "id": "1eewt9w",
       "text": "Funk an → grünes Feld; aus → leer",
       "done": false
      },
      {
       "id": "c13flv",
       "text": "Essen/Trinken sinken → Füllstand sinkt, Farbe läuft von grün (voll) über gelb nach rot (leer); Training füllt sich in IslandV-Farbe",
       "done": false
      },
      {
       "id": "1x58dh3",
       "text": "Geld erhalten/ausgeben → Bargeld aktualisiert sich",
       "done": false
      },
      {
       "id": "1ytbxub",
       "text": "/mute bzw. Team-Mute → durchgestrichenes Mikrofon, beim Team-Mute Restzeit daneben",
       "done": false
      },
      {
       "id": "36byli",
       "text": "/settings Design Neu → gleiche Anordnung in neuen Farben",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "105. O'Neil-Ranch und Absturzwrack (18.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1ka03kf",
       "text": "O'Neil-Ranch bei Grapeseed (ca. 2448 / 4973): Wohnhaus, Scheunen und Deko sind da, kein Loch/keine schwebenden Teile",
       "done": false
      },
      {
       "id": "19kbk18",
       "text": "/absturzadmin start maz mehrmals (alle Orte): Wrack und Kiste liegen auf dem Boden, nicht darunter",
       "done": false
      },
      {
       "id": "13phw95",
       "text": "Spieler, der später dazukommt, sieht das Wrack ebenfalls am Boden",
       "done": false
      },
      {
       "id": "1bt2qk7",
       "text": "MAZ zeigt das große Arena-Frachtflugzeug (xs_combined2_dystplane_10); Bugräder berühren den Boden (sonst /settings → „MAZ: Wrack tiefer…“ anpassen)",
       "done": false
      },
      {
       "id": "klu3ma",
       "text": "In die Lücke zwischen den Wrackteilen stellen, /absturzadmin kiste → Kiste steht dort; nächster MAZ (/absturzadmin start maz) hat die Kiste wieder in der Lücke; Kiste lässt sich aufschweißen",
       "done": false
      },
      {
       "id": "14b6o20",
       "text": "Wrack hat Kollision (man läuft/fährt nicht hindurch) – falls nicht, melden",
       "done": false
      },
      {
       "id": "6jb08u",
       "text": "Ab welcher Entfernung ist das Wrack sichtbar (Modell-Sichtweite laut Daten nur ca. 100 m)?",
       "done": false
      },
      {
       "id": "e5hbrk",
       "text": "Jeder MAZ-Ort hat genug freie Fläche (kein Wrack in Häusern, Bäumen, Straßen)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "106. Aufzüge, Doppeltüren, Türzustand, Staatszugriff (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "l297ez",
       "text": "`/aufzug nah` an einem Gebäude zeigt die Jumppoint-IDs in der Nähe",
       "done": false,
       "run": [
        "/aufzug nah"
       ]
      },
      {
       "id": "1lwxlma",
       "text": "`/aufzug koppeln <ID> <ID>` → E an einem Ende öffnet das NativeUI „Aufzug“ mit allen Stockwerken (oben zuerst, aktuelles „(hier)“)",
       "done": false,
       "run": [
        "/aufzug koppeln <ID> <ID>"
       ]
      },
      {
       "id": "4uqf5q",
       "text": "Stockwerk wählen → man landet dort; Exit schließt nur das Menü",
       "done": false
      },
      {
       "id": "18rjt5l",
       "text": "`/aufzug name Dach` am Stockwerk → Menü zeigt „Dach“",
       "done": false,
       "run": [
        "/aufzug name Dach"
       ]
      },
      {
       "id": "1xsyry9",
       "text": "Nicht gekoppelter Jumppoint springt weiter direkt, ohne Menü",
       "done": false
      },
      {
       "id": "uk3shz",
       "text": "L an einem Stockwerk schließt nur dieses Stockwerk ab; im Menü „– abgeschlossen“, nicht wählbar; dort E → „Der Aufzug ist hier abgeschlossen!“",
       "done": false
      },
      {
       "id": "9kyos9",
       "text": "`/aufzug loesen <ID>` → Jumppoint springt wieder direkt; `/aufzug liste` zeigt alle Aufzüge",
       "done": false,
       "run": [
        "/aufzug loesen <ID>",
        "/aufzug liste"
       ]
      },
      {
       "id": "1vyne8f",
       "text": "Doppeltür (zwei Flügel nebeneinander): L schließt beide gemeinsam auf/ab; Aufbrechen öffnet beide",
       "done": false
      },
      {
       "id": "1b0a8ho",
       "text": "Tür und Jumppoint aufschließen (auch eine aufgebrochene Tür), Server neu starten → weiterhin offen",
       "done": false
      },
      {
       "id": "za7er4",
       "text": "SAMD-Tür/Jumppoint: SAPD, FIB, GOV, Army können mit L auf-/abschließen; Zivilist nicht",
       "done": false
      },
      {
       "id": "7an10m",
       "text": "SAPD: FIB, Army, GOV ja · Army: GOV, FIB, SAPD ja · GOV: FIB, SAPD, Army ja · DMV: FIB ja",
       "done": false
      },
      {
       "id": "1ilkwdt",
       "text": "FIB-Tür: FIB ja; SAPD/GOV/Army nur Rang 10+, darunter nein",
       "done": false
      },
      {
       "id": "1hlt2qn",
       "text": "Staatsfraktion Rang 0: keine Tür, kein Jumppoint, keine Fraktionsgarage; Leitung stellt im Laptop „Rangrechte“ → „Zugang“ auf Rang 0 → geht sofort",
       "done": false
      },
      {
       "id": "ytgo87",
       "text": "Gang Rang 0: eigene Türen/Garage weiterhin wie bisher",
       "done": false
      },
      {
       "id": "orgup5",
       "text": "Türlog (/tuerlog) zeigt Aufzug-Schließungen der eigenen Fraktion",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "Bereits ingame getestet",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1rv2g2l",
       "text": "Telefon und Funk übertragen Sprache (15.12.2026, nach pma-voice Patch 11; `/voicediag`: Soll = pma, Brücke event=0 bag=13 – nur der GlobalState-Weg kommt an)",
       "done": true,
       "run": [
        "/voicediag"
       ]
      },
      {
       "id": "t2acbu",
       "text": "Login, Charakterauswahl, Spawn; Charakter-Erstellung (Mann und Frau: passende Kleidung/Frisuren)",
       "done": true
      },
      {
       "id": "1tnuh5d",
       "text": "Laufstil wählen, ausloggen, einloggen – Laufstil bleibt",
       "done": true
      },
      {
       "id": "12wiqf1",
       "text": "Hände hoch (H): geht lebend; geht nicht tot oder gefesselt",
       "done": true
      },
      {
       "id": "1ey08ig",
       "text": "Geldautomat ein-/auszahlen, Überweisung",
       "done": true
      },
      {
       "id": "1ezlbcg",
       "text": "Shop eines Unternehmens zeigt den Unternehmensnamen",
       "done": true
      },
      {
       "id": "81s3os",
       "text": "Tankstelle: Jobfahrzeug lässt sich nicht tanken (Meldung)",
       "done": true
      }
     ]
    }
   ]
  },
  {
   "title": "107. Jumppoints mit Fahrzeug, Aufbrechen, Sicherheitsalarm (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "hh1966",
       "text": "Serverstart: V127 (jumppoint_vehicle_break) ohne FEHLER",
       "done": false
      },
      {
       "id": "1arxpw9",
       "text": "`/jumppoint nah` zeigt IDs; `/jumppoint fahrzeug <ID> an` → als Fahrer am Jumppoint E → Fahrzeug steht sauber auf der anderen Seite, nicht im Boden",
       "done": false,
       "run": [
        "/jumppoint nah",
        "/jumppoint fahrzeug <ID> an"
       ]
      },
      {
       "id": "hqx0f5",
       "text": "Mit Mitfahrer springen: beide sitzen noch im Fahrzeug, keine „Verdacht“-Meldung",
       "done": false
      },
      {
       "id": "sjrd6t",
       "text": "Am Ziel in Ausfahrtrichtung stellen, `/jumppoint richtung <ID>` → Fahrzeuge kommen in dieser Richtung an",
       "done": false,
       "run": [
        "/jumppoint richtung <ID>"
       ]
      },
      {
       "id": "1i0hqay",
       "text": "Nicht freigegebener Jumppoint im Fahrzeug: „Hier kommst du nur zu Fuß durch.“, man bleibt im Fahrzeug; zu Fuß geht er wie bisher",
       "done": false
      },
      {
       "id": "1hyb1ai",
       "text": "Fahrzeug steht auf der anderen Seite im Weg → „Die andere Seite ist durch ein Fahrzeug blockiert.“",
       "done": false
      },
      {
       "id": "1540ewm",
       "text": "Autoaufzug: gekoppelter, freigegebener Jumppoint zeigt im Fahrzeug nur die freigegebenen Stockwerke",
       "done": false
      },
      {
       "id": "115nvnc",
       "text": "Abgeschlossenen Jumppoint mit Dietrich aufbrechen → offen; SAPD im Dienst bekommt „Es wurde ein Sicherheitsalarm gemeldet“, „Route“ im Laptop führt zum Jumppoint",
       "done": false
      },
      {
       "id": "1rmwne0",
       "text": "Aufbrechen mit E abbrechen (Tür, Jumppoint, Haus) → kein Notruf",
       "done": false
      },
      {
       "id": "1pigyg9",
       "text": "Tür aufbrechen → Notruf mit Route zur Tür; Hauseinbruch fehlgeschlagen → kein Notruf, erfolgreich → Notruf mit Route zum Haus",
       "done": false
      },
      {
       "id": "15295cp",
       "text": "`/jumppoint aufbrechen <ID> aus` → Dietrich wirkt dort nicht mehr",
       "done": false,
       "run": [
        "/jumppoint aufbrechen <ID> aus"
       ]
      }
     ]
    }
   ]
  },
  {
   "title": "108. Training 90–125, Tagesabbau, Tageslimit (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1cor8nq",
       "text": "Serverstart: V128 (character_training_counters) ohne FEHLER",
       "done": false
      },
      {
       "id": "1hoe3qh",
       "text": "Training beginnen → Essen und Trinken je 1 % weniger (HUD)",
       "done": false
      },
      {
       "id": "cwitd1",
       "text": "1. und 2. Übung: „Training abgeschlossen (1/3)“ bzw. „(2/3)“, Stand gleich; 3. Übung: „Dein neues Trainings Level“ +5",
       "done": false
      },
      {
       "id": "149ccwa",
       "text": "Nach 3 Erhöhungen am selben Tag (9 Übungen): weitere Übung möglich, Meldung „heute bringt dir weiteres Training keine Punkte mehr“",
       "done": false
      },
      {
       "id": "15kmyed",
       "text": "Am nächsten Tag online (Login oder stündliche Prüfung) Stand −5; nach mehreren Tagen offline beim Login nur −5; nie unter 90",
       "done": false
      },
      {
       "id": "i5kkpv",
       "text": "Essen oder Trinken fällt unter 10 % → Meldung, Stand −10",
       "done": false
      },
      {
       "id": "9ww5b8",
       "text": "Stand 100: Sprint wie normal; 125: deutlich schneller; 90: spürbar langsamer beim Laufen und Sprinten, im Fahrzeug normal",
       "done": false
      },
      {
       "id": "1aajmy9",
       "text": "/settings → Charakter: Training-Werte ändern wirkt sofort",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "109. Kamera drehen in Tuning- und Kleidungsmenüs (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "18x6xz1",
       "text": "Tuning (F10) offen: rechte Maustaste neben dem Fenster gedrückt halten und Maus bewegen → Kamera dreht ums Fahrzeug; loslassen → Maus bedient wieder das Fenster",
       "done": false
      },
      {
       "id": "kqlkua",
       "text": "Rechtsklick auf das Fenster selbst → Kamera bleibt stehen",
       "done": false
      },
      {
       "id": "ua0dli",
       "text": "Kleidungsladen, Umziehen, Kleidung an/aus, Friseur, Tattoostudio: gleiches Verhalten",
       "done": false
      },
      {
       "id": "nvrs9w",
       "text": "Lackierung, Neon, Scheinwerferfarbe, Kennzeichen: gleiches Verhalten",
       "done": false
      },
      {
       "id": "4x1jhu",
       "text": "Beim Drehen: kein Zielen, kein Laufen, Fahrzeug fährt nicht los",
       "done": false
      },
      {
       "id": "140oq4s",
       "text": "Rechte Taste gehalten, Fenster schließt (ESC) → danach normale Steuerung, keine hängende Kamera",
       "done": false
      },
      {
       "id": "1avqifr",
       "text": "Beide Designs (Alt/Neu) prüfen",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "110. Fahrzeug-Handling: Suche, handling.meta, Höchstgeschwindigkeit (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "psu43j",
       "text": "/balance → Fahrzeug-Handling: Suche „sul“ zeigt alle passenden Modelle, Klick übernimmt das Modell",
       "done": false
      },
      {
       "id": "1ty6ukf",
       "text": "Im Fahrzeug sitzend /balance öffnen: „Dein Fahrzeug“ zeigt die handling.meta-Werte und den wirksamen Speedcap",
       "done": false
      },
      {
       "id": "1s70np3",
       "text": "Höchstgeschwindigkeit 280 für das eigene Modell setzen → sofort, ohne Aussteigen: Tacho erreicht ~280, nicht mehr",
       "done": false
      },
      {
       "id": "zuo795",
       "text": "Höchstgeschwindigkeit unter dem bisherigen Speedcap (z. B. 120) → Fahrzeug fährt nur noch 120",
       "done": false
      },
      {
       "id": "waxxm",
       "text": "Wert leeren (Standard) → wieder alter Speedcap aus der Fahrzeugliste",
       "done": false
      },
      {
       "id": "1yv82vz",
       "text": "Motor-Endgeschwindigkeit (handling.meta, km/h) und Lenkwinkel (Grad) ändern → wirkt live und plausibel (Einheiten prüfen!)",
       "done": false
      },
      {
       "id": "zl6gj1",
       "text": "ACP → Balancing: Suchfeld und Modell-Vorschläge funktionieren",
       "done": false
      },
      {
       "id": "1avqifr-2",
       "text": "Beide Designs (Alt/Neu) prüfen",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "111. Chip Tuning und OBD Scanner (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "19n5tdg",
       "text": "Nach dem Start: Migration V129 im Log (Items 740/741, OBD Scanner bei 4 Staatsfraktionen)",
       "done": false
      },
      {
       "id": "11de0p0",
       "text": "/chiphaendler punkt add Test → NPC erscheint; /settings → Chip-Tuning zeigt den Standort",
       "done": false
      },
      {
       "id": "18kmzxs",
       "text": "Am Händler E: Menü mit Preis in Schwarzgeld; mit zu wenig Schwarzgeld (Bargeld reicht nicht) → Ablehnung",
       "done": false
      },
      {
       "id": "1j0nfyx",
       "text": "Mit genug Schwarzgeld kaufen → Item Chip Tuning, Schwarzgeld abgezogen",
       "done": false
      },
      {
       "id": "1pe5nvn",
       "text": "Beamter im Dienst am Händler → abgewiesen",
       "done": false
      },
      {
       "id": "1jsitvn",
       "text": "Nicht-Mechaniker benutzt Chip im Fahrzeug → „Nur ein Mechaniker…“",
       "done": false
      },
      {
       "id": "jgt46s",
       "text": "Mechaniker im Fahrzeug benutzt Chip → Fortschritt 45 s, danach eingebaut; Fahrer bekommt sofort +5 km/h Speedcap",
       "done": false
      },
      {
       "id": "1yo080e",
       "text": "Nach Neustart/Ausparken: Chip noch verbaut (+5 bleibt)",
       "done": false
      },
      {
       "id": "1g79bxy",
       "text": "Zweiter Chip in dasselbe Fahrzeug → „bereits verbaut“",
       "done": false
      },
      {
       "id": "113o5b4",
       "text": "Beamter (SAPD/FIB/GOV/Army) holt OBD Scanner im Ausrüstungslager, benutzt ihn am Fahrzeug → richtige Meldung mit Kennzeichen; Scanner bleibt",
       "done": false
      },
      {
       "id": "wphaes",
       "text": "OBD Scanner außer Dienst bzw. als Zivilist → abgelehnt",
       "done": false
      },
      {
       "id": "77ogf3",
       "text": "Item-Icons Chip Tuning und OBD Scanner in beiden Designs",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "112. Chat-Tasten (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1do6p4z",
       "text": "T öffnen, Text tippen, Strg+A markiert alles, Strg+C kopiert, Strg+V fügt ein",
       "done": false
      },
      {
       "id": "1lostmz",
       "text": "Drei Befehle senden, dann Pfeil hoch ×3 → neuester bis ältester; Pfeil runter → zurück bis zur leeren Eingabe",
       "done": false
      },
      {
       "id": "1xzb3so",
       "text": "Außerhalb von Eingabefeldern lässt sich weiterhin kein Oberflächentext markieren",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "113. Blitzer nur mit Blaulicht befreit (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "tbt3t6",
       "text": "Polizeifahrzeug mit Blaulicht (ohne Sirene) zu schnell am Blitzer → kein Blitz",
       "done": false
      },
      {
       "id": "fjzj8l",
       "text": "Blaulicht und Sirene an → kein Blitz",
       "done": false
      },
      {
       "id": "jvtyvk",
       "text": "Beamter im Dienst ohne Blaulicht zu schnell → geblitzt, Akte und Mail; keine „hätte geblitzt“-Meldung",
       "done": false
      },
      {
       "id": "1w2hotk",
       "text": "Zivilist in einem Fahrzeug mit Blaulicht → kein Blitz",
       "done": false
      },
      {
       "id": "l4zatc",
       "text": "Admin im Admindienst → kein Blitz",
       "done": false
      },
      {
       "id": "tftjcu",
       "text": "In einer anderen Dimension zu schnell am Blitzer → kein Blitz",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "114. Ausrüstungslager: Meldungen und Munitionsmenge (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "tfki77",
       "text": "Kostenloses Item holen → Meldung „Du hast 1x … aus dem Ausrüstungslager genommen.“",
       "done": false
      },
      {
       "id": "17wh44q",
       "text": "Kostenpflichtiges Item (z. B. Gang) → Meldung mit Preis, Bank um den Preis weniger",
       "done": false
      },
      {
       "id": "10u26iu",
       "text": "Munition wählen → Mengenfenster öffnet sich (beide Designs); 10 eintippen → 10 Stück, Preis × 10 abgebucht, Meldung mit Menge und Preis",
       "done": false
      },
      {
       "id": "946g66",
       "text": "Ungültige Menge (0, Buchstaben, über dem Maximum) → Hinweis, nichts abgebucht",
       "done": false
      },
      {
       "id": "99yr5i",
       "text": "Mengenfenster mit X schließen → nichts passiert",
       "done": false
      },
      {
       "id": "ynxt41",
       "text": "/settings → Fraktionen: Höchstmenge ändern wirkt sofort",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "115. Blaulicht und Sirene auf E (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "14mqla5",
       "text": "Einsatzfahrzeug als Fahrer: E tippen → Blaulicht + Sirene",
       "done": false
      },
      {
       "id": "11q811h",
       "text": "Nochmal E → Sirene aus, Blaulicht bleibt",
       "done": false
      },
      {
       "id": "1m6t8js",
       "text": "Nochmal E → alles aus",
       "done": false
      },
      {
       "id": "wzl3di",
       "text": "E gedrückt halten → Hupe, Blaulicht ändert sich nicht",
       "done": false
      },
      {
       "id": "zhd5c6",
       "text": "Mitspieler hört bei „nur Blaulicht“ keine Sirene",
       "done": false
      },
      {
       "id": "1ypcu02",
       "text": "Normales Auto: E verhält sich wie bisher",
       "done": false
      },
      {
       "id": "1govb0",
       "text": "Q und ALT tun nichts mehr (onx-evp-b-lightbars entfernt)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "116. Alle Waffen als Items, Beamtenwaffen mit Siegel (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "13ranus",
       "text": "Server startet mit V130 ohne Fehler; Log nennt die ergänzten Waffen-/Munitions-Items",
       "done": false
      },
      {
       "id": "m6x2q4",
       "text": "Neue Waffe (z. B. Pistol MK2, Heavy Sniper, Sawed-Off) per Item ausrüsten → Waffe in der Hand",
       "done": false
      },
      {
       "id": "1xqjhcr",
       "text": "Passende Munition laden → Schuss kommen dazu",
       "done": false
      },
      {
       "id": "6epq06",
       "text": "Neue Waffe zerlegen → Waffen-Item + Munitionspackungen zurück",
       "done": false
      },
      {
       "id": "mlyyiu",
       "text": "Feuerlöscher/Benzinkanister ausrüsten → voll befüllt",
       "done": false
      },
      {
       "id": "ik1u4w",
       "text": "Rauchgranate/Leuchtfackel benutzen → 1 Stück in der Hand",
       "done": false
      },
      {
       "id": "1mswf5p",
       "text": "Beamtenwaffe als SAPD/FIB/GOV/Army im Dienst ausrüsten → geht",
       "done": false
      },
      {
       "id": "txksqd",
       "text": "Beamtenwaffe außer Dienst oder als Medic im Dienst → „nur SAPD, FIB, GOV und Army im Dienst“",
       "done": false
      },
      {
       "id": "1mjh1a7",
       "text": "Zivilist: Beamtenwaffe aus Kofferraum/Boden/Lager nehmen → gesperrt mit Meldung",
       "done": false
      },
      {
       "id": "1fa58ie",
       "text": "Tausch: Beamten-Item an einen Zivilisten anbieten → gesperrt",
       "done": false
      },
      {
       "id": "tncogk",
       "text": "Inventar: Beamten-Items zeigen ein kleines Siegel unten links, Menge bleibt unten rechts (beide Designs)",
       "done": false
      },
      {
       "id": "16nn705",
       "text": "Neue Icons wirken im Spiel stimmig",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "117. Waffenbilder aus dem Spiel (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1nsj018",
       "text": "Einloggen, Inventar mit Waffen öffnen → Waffen zeigen das GTA-Bild statt des gezeichneten Icons",
       "done": false
      },
      {
       "id": "n8w66v",
       "text": "/waffenicons (Team) → Meldung „x/85 gefunden“ und Liste der fehlenden Waffen (Liste an die Entwicklung geben)",
       "done": false
      },
      {
       "id": "1y1i0lo",
       "text": "Waffen ohne Spielbild zeigen weiter das gezeichnete Icon",
       "done": false
      },
      {
       "id": "kon3zt",
       "text": "Beamtensiegel unten links auch auf Spielbildern sichtbar",
       "done": false
      },
      {
       "id": "1858u6f",
       "text": "Munition behält das Munitions-Icon",
       "done": false
      },
      {
       "id": "16r5y5p",
       "text": "Shop/Ausrüstungslager: Waffen zeigen ebenfalls das Spielbild",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "118. Admin-Waffen (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1m0towu",
       "text": "/adminwaffe Advancedrifle 1000 → Waffe mit 1000 Schuss, kein Anti-Cheat beim Schießen",
       "done": false
      },
      {
       "id": "e0hqa9",
       "text": "Vorher Advanced mit 100 Schuss, /adminwaffe Advancedrifle 1000, schießen, /adminwaffeweg Advancedrifle → wieder 100 Schuss",
       "done": false
      },
      {
       "id": "120ucjx",
       "text": "/adminwaffe Pistol 250 Vorname Nachname → Spieler bekommt sie, mit Meldung",
       "done": false
      },
      {
       "id": "1bpqfko",
       "text": "/adminwaffe Carbinerifle 300 alle → alle bekommen sie, Ankündigung (nur mit Recht „alle“)",
       "done": false
      },
      {
       "id": "ku7r2w",
       "text": "/adminwaffeweg alle alle → alle Admin-Waffen weg, eigene Waffen bleiben",
       "done": false
      },
      {
       "id": "1cslxs8",
       "text": "Verbotene Waffe (z. B. /adminwaffe Rpg 5) → schießen ohne Bann und ohne Waffenentzug",
       "done": false
      },
      {
       "id": "xmh920",
       "text": "Admin-Waffe zerlegen → „Admin-Waffen können nicht zerlegt werden!“",
       "done": false
      },
      {
       "id": "1wjs3lm",
       "text": "Munitions-Item auf Admin-Waffe → gesperrt",
       "done": false
      },
      {
       "id": "elxl18",
       "text": "Ausloggen/Reconnect → Admin-Waffe weg, vorheriger Stand wieder da",
       "done": false
      },
      {
       "id": "o7u3tx",
       "text": "Polizei beschlagnahmt Admin-Waffe → kein Lager-Item daraus",
       "done": false
      },
      {
       "id": "x0na8k",
       "text": "Rechte im Rechte-Panel unter „Admin-Waffen“ einstellbar",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "119. Ausrüstungsschrank-Editor und Waffenfraktions-Prüfung (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "lt5uqv",
       "text": "Server startet mit V131 ohne Fehler; Tabelle `backup_fraction_weapon_v131` existiert",
       "done": false
      },
      {
       "id": "1g4rtc1",
       "text": "Alte Schrank-Einträge (Pistole, Taser, Weste, Pylone …) sind jetzt Items; Staatsfraktionen bekommen die Beamtenversion plus Beamtenmunition",
       "done": false
      },
      {
       "id": "5a4rgp",
       "text": "Schrank öffnen: Items, Waffen und Munition getrennt, Kategorie passt zum Item-Typ",
       "done": false
      },
      {
       "id": "uow5lr",
       "text": "/settings → „Ausrüstungsschrank“: je Fraktion eine Liste; „Item hinzufügen“ (Item, Rang, Preis, Spezialisierung) → sofort im Schrank, ohne Neustart",
       "done": false
      },
      {
       "id": "zzfe3n",
       "text": "Rang/Preis ändern und Eintrag entfernen → sofort sichtbar",
       "done": false
      },
      {
       "id": "b4rudx",
       "text": "Bad-Fraktion (11–30): Haken „Waffenfrak-Prüfung“ setzen. Solange jemand Mitglied einer Waffenfraktion (31–50) ist, ist der Eintrag weg; ohne Haken bleibt er sichtbar",
       "done": false
      },
      {
       "id": "1s74num",
       "text": "Letztes Waffenfraktions-Mitglied entlassen → nach höchstens 30 s ist der Eintrag mit Haken wieder da",
       "done": false
      },
      {
       "id": "8hjoh2",
       "text": "Bei Staats- und Waffenfraktionen gibt es keinen Haken",
       "done": false
      },
      {
       "id": "64o9u3",
       "text": "/schrank ohne Recht → „Deine Rechte reichen hierfür nicht aus.“; Recht im Rechte-Panel unter „Ausrüstungsschrank“",
       "done": false
      },
      {
       "id": "ojf2ex",
       "text": "Schlagring-Item ausrüsten → funktioniert (früher „Fehlercode #4-…“)",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "120. Waffenaufsätze (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1xa38r2",
       "text": "Server startet mit V132 ohne Fehler; Konsole „Waffen mit Aufsätzen: 0 Items“",
       "done": false
      },
      {
       "id": "1jl9jea",
       "text": "Aufsatz-Items 1400–1404 (zivil) und 1450–1454 (Beamte, mit Siegel) zeigen ihr Icon",
       "done": false
      },
      {
       "id": "f7mk06",
       "text": "Pistol in die Hand, Schalldämpfer benutzen → sichtbar an der Waffe, Schuss leiser; zweiter Schalldämpfer → „bereits ein Aufsatz“",
       "done": false
      },
      {
       "id": "1wnz0ik",
       "text": "Je Art an einer passenden Waffe prüfen (Pistole, SMG, Carbine, Pump, Sniper): Taschenlampe, Zielfernrohr, Griff, erweitertes Magazin sitzen. Fehlt ein Teil, Waffe und Art notieren (Komponentenname falsch)",
       "done": false
      },
      {
       "id": "e0tj83",
       "text": "Aufsatz an unpassender Waffe (z. B. Molotov, Messer) → „Diese Waffe nimmt keinen Aufsatz … an!“",
       "done": false
      },
      {
       "id": "5b3p7j",
       "text": "Reconnect und Dienst an/aus → Aufsätze bleiben an der Waffe",
       "done": false
      },
      {
       "id": "14fi56t",
       "text": "Waffe mit Aufsätzen zerlegen → Item „Pistol mit Schalldämpfer“ (bzw. „… mit 2 Aufsätzen“), gleiches Bild; ausrüsten → Aufsätze wieder dran",
       "done": false
      },
      {
       "id": "1r54mub",
       "text": "Item anklicken → „Aufsätze entfernen“ (altes und neues Design) → Pistol + Schalldämpfer einzeln; bei vollem Inventar Meldung, nichts geht verloren",
       "done": false
      },
      {
       "id": "wmf93h",
       "text": "Waffe mit Aufsätzen in Kofferraum/Lager legen, handeln → Aufsätze bleiben",
       "done": false
      },
      {
       "id": "2o6oa5",
       "text": "Beamten-Aufsatz: Zivilist kann ihn nicht nehmen; SAPD außer Dienst kann ihn nicht anbringen; im Dienst geht es",
       "done": false
      },
      {
       "id": "1l8lph2",
       "text": "Admin-Waffe + Aufsatz → „An Admin-Waffen können keine Aufsätze angebracht werden!“",
       "done": false
      },
      {
       "id": "nfo7vb",
       "text": "Werkbank (Waffenfraktion, auch ID 41–50): Herstellung → „Aufsätze herstellen“ → Auftrag mit 2x Eisen + 1x Stahl, Abholung gibt den Aufsatz",
       "done": false
      },
      {
       "id": "1qttit0",
       "text": "/settings → Waffenherstellung: „Aufsatz …: Preis/Dauer“ und „Aufsätze je abgeholtem Auftrag“ wirken",
       "done": false
      },
      {
       "id": "1objarf",
       "text": "Ausrüstungsschrank: Aufsatz per /settings hinzufügen → eigene Kategorie „Aufsätze“ im Schrank",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "121. Spezialdienst-Haken, Gangwar 11–50, Dealer getrennt (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1ai98af",
       "text": "/settings → Ausrüstungsschrank → SAPD: Feld heißt „Nur im SWAT-Dienst“ (FIB „Nur im HRT-Dienst“)",
       "done": false
      },
      {
       "id": "tzt16i",
       "text": "SAPD: Carbine R0 mit Haken → im normalen Dienst nicht im Schrank, im SWAT-Dienst sichtbar und ausrüstbar",
       "done": false
      },
      {
       "id": "1wztfv",
       "text": "FIB: Special Carbine R0 mit Haken → nur im HRT-Dienst",
       "done": false
      },
      {
       "id": "1j8styr",
       "text": "Haken über „Spezialdienst an/aus“ in der Liste umschalten → sofort wirksam",
       "done": false
      },
      {
       "id": "1vpng7b",
       "text": "Fraktion mit ID 41–50 (Waffenfraktion): Gangwar um Gebiet/Laden möglich, Waffendealer angreifen/handeln möglich",
       "done": false
      },
      {
       "id": "x86q0x",
       "text": "Waffenfraktion an einem Drogen-Dealer → F10: „Um diesen Dealer kämpft ihr nicht …“",
       "done": false
      },
      {
       "id": "qnqctm",
       "text": "Bad-Fraktion (11–30) am Waffendealer → F10: dieselbe Meldung, kein Kampf",
       "done": false
      },
      {
       "id": "enrf03",
       "text": "Fraktionsverwaltung: neue Waffen-Gang bekommt eine ID bis 50",
       "done": false
      }
     ]
    }
   ]
  },
  {
   "title": "122. Item-Icons im alten Stil, Bass-Effekt Ladebildschirm (19.12.2026)",
   "groups": [
    {
     "title": "",
     "items": [
      {
       "id": "1aylj5i",
       "text": "/settings → Oberfläche → „Design Item-Icons“ auf „Wie Gesamtdesign“, Server-Design Alt → Inventar zeigt die Original-Icons (z. B. Burger als Foto)",
       "done": false
      },
      {
       "id": "1ip2o11",
       "text": "Aufsatz, Ring oder Militärkiste im Inventar → Icon im alten Stil (gedämpft, plastisch), kein leeres Feld",
       "done": false
      },
      {
       "id": "l85164",
       "text": "„Design Item-Icons“ auf Neu → Icons wechseln sofort ohne Neuverbinden auf die flachen SVGs; auch im Laden und in der Warenübersicht",
       "done": false
      },
      {
       "id": "12u6rfv",
       "text": "Waffen zeigen in beiden Stilen das Bild aus dem Waffenrad",
       "done": false
      },
      {
       "id": "1yjme2w",
       "text": "Ladebildschirm mit Musik: Hintergrundbild pulsiert dezent mit dem Bass, kein Ruckeln, nicht störend",
       "done": false
      },
      {
       "id": "hnwvcw",
       "text": "Musik pausieren (Leertaste) oder stumm → Bild ruht",
       "done": false
      }
     ]
    }
   ]
  }
 ]
};
