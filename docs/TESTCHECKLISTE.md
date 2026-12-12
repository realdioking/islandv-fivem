# IslandV – Testcheckliste (ingame)

Alles, was im Code fertig und automatisch getestet ist, aber **noch nicht im Spiel** geprüft wurde.
Abgehakte Punkte werden entfernt (und gelten dann als „ingame getestet“). Neue Funktionen kommen unten dazu.

## Grundfunktionen
- [ ] Login, Charakterauswahl, Spawn; Charakter-Erstellung (Mann und Frau: passende Kleidung/Frisuren)
- [ ] Laufstil wählen, ausloggen, einloggen – Laufstil bleibt
- [ ] Hände hoch (H): geht lebend; geht nicht tot oder gefesselt
- [ ] Hoher Ping: Meldung „Deine Verbindung ist gerade zu langsam“ statt stillem Abbruch

## Wirtschaft & Welt
- [ ] Geldautomat ein-/auszahlen, Überweisung
- [ ] Shop eines Unternehmens zeigt den Unternehmensnamen
- [ ] Payday (verheiratet zur Miete: Vermieter bekommt 80 %)
- [ ] Rathaus: Job annehmen, Job kündigen während der Arbeit (Fahrzeug weg, Checkpoint weg)
- [ ] Tankstelle: Jobfahrzeug lässt sich nicht tanken (Meldung)
- [ ] Kartenlücken: Canyon-Fluss und Vinewood-Haus sichtbar

## Fraktionen
- [ ] Fraktionslager: in der Basis mit I öffnen, einlagern, ab Rang 10 entnehmen; LSPD-Lager nur mit genug Beamten
- [ ] GOV/Army-Laptop: Häftlingsliste
- [ ] Telefonat endet beim Tod und beim Wegwerfen des Handys

## Admin
- [ ] `/veh`, `/dv`, `/fixveh`, `/getveh`, `/gotoveh`, `/revive`, `/reviveall`, `/uncuff`, `/rocket`, `/giveitem`
- [ ] `/createdv` und `/refreshvehicles` (Testserver, Level 7)
- [ ] Admin-Log: jede Admin-Handlung erscheint im Log (auch für frühere Ausnahme-Accounts)

## Betrieb
- [ ] Backup alle 4 Stunden im Ordner `Backups`; nach 14 Tagen werden alte Backups ausgedünnt
- [ ] Erster Login eines Altkontos: Passwort funktioniert, danach weiter mit demselben Passwort
