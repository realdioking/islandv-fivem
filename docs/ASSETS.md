# Eigene Inhalte: Fahrzeuge, Kleidung, Maps (ASSETS 16.12.2026)

Entscheidung des Betreibers (16.12.2026): Eigene Spielinhalte liegen **nicht** im Code-Repository, sondern in einem
eigenen Ordner auf dem VPS. Grund: Das Update-Skript (`deploy/server/update.sh`) baut und testet bei jedem Push den
ganzen Stand; Hunderte MB Binärdateien würden Git und jeden Build aufblähen. Das Repository enthält nur die **Vorlagen**
(`deploy/assets-template/[assets]`) und diese Anleitung.

## Ordner auf dem VPS

```
~/fivem/data/resources/[assets]/
  [cars]/islandv_cars/          eigene Einzelfahrzeuge: fxmanifest.lua, stream/ (.yft/.ytd), data/ (*.meta)
  [cars]/[onx_vehicles]/…       fertige Packs mit eigenem fxmanifest.lua – einfach als Ordner hineinlegen
  [clothes]/islandv_clothes_01/ fxmanifest.lua, stream/ (.ydd/.ytd/.ymt) – ein Kleidungs-Pack
  [clothes]/<weiteres_pack>/    jedes weitere Kleidungs-Pack als eigener Ordner
  [maps]/islandv_maps/          eigene Einzel-Maps: fxmanifest.lua, stream/ (.ymap/.ytyp/.ybn/.ydr/.ytd)
  [maps]/molo_mrpd/ …           fertige Map-Packs mit eigenem fxmanifest.lua
```

**Regel für fertige Packs** (Ordner mit eigener `fxmanifest.lua`): direkt in die Kategorie legen – `[cars]`, `[maps]`
oder einen eigenen Unterordner in eckigen Klammern wie `[cars]/[onx_vehicles]`. **Nie** in einen anderen Pack-Ordner
(z. B. nicht in `islandv_cars` oder `islandv_maps`): FiveM sucht in einer Ressource nicht nach weiteren Ressourcen,
das Pack würde still nicht geladen. Ordnernamen müssen auf dem ganzen Server eindeutig sein.

## Hochladen (ASSETSYNC 16.12.2026)

Packs lokal unter `deploy/assets-template/[assets]` ablegen (gleiche Struktur wie auf dem VPS), dann in PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\assets-upload.ps1 -Server ubuntu@<VPS-IP>
```

Das Skript fragt den VPS, welche Packs (Ordner mit `fxmanifest.lua`) dort schon liegen, packt **nur die fehlenden** in
ein einziges Archiv, lädt es in einem Stück hoch und entpackt es nach `~/fivem/data/resources/`. Danach Neustart in
txAdmin. Auf dem Server wird nie etwas gelöscht.

- `-List` zeigt nur an, was lokal und auf dem Server liegt.
- `-Pack <Ordnername>` lädt ein bestimmtes Pack erneut hoch (z. B. nach einer Änderung).
- `-All` lädt alles.
- `-Sync` (16.12.2026) gleicht den Server an den lokalen Ordner an: fehlende Packs hoch, **lokal gelöschte Packs**
  wandern auf dem VPS nach `~/fivem/resources-backup/<Zeit>/` (nicht gelöscht, FiveM lädt sie nicht mehr). Das Skript
  zeigt vorher die Liste und fragt nach (`-Yes` ohne Nachfrage). **Kleidungs-Packs werden nie entfernt** (Nummern
  würden sich verschieben) – nur bewusst mit `-AllowClothes`. Ein Pack entfernen = lokalen Ordner löschen, dann:
  `powershell -ExecutionPolicy Bypass -File .\deploy\assets-upload.ps1 -Sync`, danach Neustart in txAdmin.
- Server einmalig merken: `$env:ISLANDV_VPS = 'ubuntu@<VPS-IP>'` (gilt für dieses PowerShell-Fenster), dann ohne `-Server`.

Lokale Packs bleiben außerhalb von git (`.gitignore`). `~/fivem/data/resources/[islandv]` ist der Code und wird
vom Update-Skript verwaltet – dort **nichts** ablegen.

## server.cfg (änderst du selbst)

Geändert 16.12.2026 (Betreiber: „einfach in den Ordner legen, ohne jedes Pack in der server.cfg zu nennen“): **einmalig**
diese zwei Zeilen vor `ensure islandv`, danach nie wieder anfassen:

```
ensure [cars]
ensure [maps]
ensure islandv
```

**Kleidung steht absichtlich nicht in der server.cfg** (kein `ensure [clothes]`, kein `ensure [assets]`, keine
Einzelzeilen) – IslandV startet die Kleidungs-Packs selbst in fester Reihenfolge (siehe Kleidung), per StartResource
ohne zusätzliches Recht. Eine früher eingetragene Zeile `add_ace resource.islandv command.ensure allow` wird nicht mehr
gebraucht (sie reichte nicht: `ensure` ruft intern `start` auf → „Access denied for command start“), schadet aber nicht.

**Achtung Kategorie `[maps]`:** Die FiveM-Beispielressourcen liegen ebenfalls in einem Ordner `[maps]`
(`fivem-map-hipster`, `fivem-map-skater`, `redm-map-one` unter `[gamemodes]`). `ensure [maps]` startet sie mit –
samt `basic-gamemode`. Diesen Beispielordner auf dem VPS aus `resources` herausnehmen (IslandV nutzt ihn nicht).

`ensure [kategorie]` startet jede Ressource in diesem Ordner, auch in Unterordnern mit eckigen Klammern. Neues Pack =
Ordner hineinlegen und den Server in txAdmin neu starten; Spieler laden die Dateien beim Verbinden herunter. Ob ein Pack
läuft, zeigt die txAdmin-Konsole beim Start (`Started resource …`, Fehler stehen rot darunter) – beim ersten Mal bitte
dort nachsehen. Die bisherigen Einzelzeilen (`ensure islandv_cars` usw.) können weg, doppelt schadet aber nicht.

Die Reihenfolge innerhalb einer Kategorie legt FiveM selbst fest. Bei Fahrzeugen und Maps ist das egal, bei Kleidung
nicht – deshalb startet IslandV die Kleidung selbst (CLOTHORDER, unten).

## Fahrzeuge

1. Modelle (`.yft`, `_hi.yft`, `.ytd`) nach `stream/`, Meta-Dateien nach `data/` (gern ein Unterordner je Fahrzeug).
   Die Vorlage lädt alle `handling*.meta`, `vehicles*.meta`, `carcols*.meta`, `carvariations*.meta` und
   `vehiclelayouts*.meta` unter `data/`.
2. Spawnname = `<modelName>` aus `vehicles.meta`. Neustart, dann ingame `/veh <spawnname>`.
3. Eintragen (ab Teamrang 6): `/addvehicle <Spawnname> <Preis> [Anzeigename]`, z. B.
   `/addvehicle ivsultan 85000 Karin Sultan IV`. Der Befehl prüft im Spiel, ob es das Modell gibt, und setzt alles
   Weitere selbst: Fahrzeugart (Auto/Motorrad, LKW, Boot, Heli, Flugzeug) und Kraftstoff aus der GTA-Klasse und dem
   Antrieb, Tank/Verbrauch/Kofferraum als Median vergleichbarer Bestandsmodelle, laufende Kosten = Preis ÷
   `vehicles.addPaymentDivisor` (Standard 10.000), Höchstpreis `vehicles.addMaxPrice`. Ohne Anzeigename gilt der Name
   aus dem Pack. Eigene Motorräder/Fahrräder merkt sich der Server (Spalte `vehicles.modelClass`, V111) und erzeugt sie
   als Zweirad. Danach sofort nutzbar für Gutscheine und `/sfv`; Tank/Kofferraum lassen sich bei Bedarf in der Tabelle
   nachschärfen.
   Ins Autohaus: `/addvehicleshop <Spawnname|Fahrzeug-ID> <Autohaus-ID> [Bestand]` (Bestand weglassen = unbegrenzt,
   sonst höchstens so viele verkaufte Fahrzeuge). Händler ohne Rotation zeigen es sofort, die anderen ab der nächsten
   Rotation – `/refreshveh` würfelt sofort neu, aber für **alle** Autohäuser.
4. `/assetcheck` meldet jedes `vehicles.vehicleName`, das es im Spiel nicht gibt (Tippfehler, Pack fehlt).

Tuning-Teile, Sirenen (`carcols`) und Lackierungen kommen aus den Meta-Dateien des Packs.

## Kleidung

1. Add-on-Pack für `mp_m_freemode_01` / `mp_f_freemode_01` (z. B. mit dem Durty Cloth Tool gebaut) mit allen
   `.ydd`, `.ytd` und der `.ymt` nach `stream/` von `islandv_clothes_01`.
2. **Drawable-Nummern:** FiveM hängt Add-on-Kleidung hinter die Originalkleidung (und hinter früher geladene Packs).
   IslandV speichert genau diese Nummern (`clothitem`, Outfits, `character_cloth`). Deshalb:
   - **Neue Kleidung = neues Pack als eigener Ordner in `[clothes]` legen, Server neu starten. Fertig.** IslandV
     (CLOTHORDER 16.12.2026) merkt sich jedes Pack beim ersten Start in der Tabelle `clothing_packs` mit einer festen
     Position und startet die Packs immer in dieser Reihenfolge; ein neues kommt automatisch ans Ende. Damit verschieben
     sich die Nummern bestehender Kleidung nicht. Der Ordnername ist egal (nur A–Z, 0–9, `_ . -`).
   - Ein Pack-Ordner wird **nie** gelöscht oder umbenannt, und in einem Pack wird nichts entfernt oder umsortiert.
     Fehlt ein bekanntes Pack, meldet der Server das beim Start (Konsole, `/assetcheck`) und sperrt `/addcloth`,
     bis es wieder da ist – gespeicherte Kleidung bleibt unverändert.
   - `/assetcheck` zeigt die feste Reihenfolge.
   - Auch ein Wechsel des Game-Builds (`sv_enforceGameBuild`) kann die Nummern verschieben – danach `/assetcheck`.
3. Nummer finden: ingame mit `/cc <Komponente> <Drawable> <Textur>` (Props `/cp`) durchprobieren.
4. Eintragen (ab Teamrang 6): `/addcloth <m|w|b> <Slot> <Drawable> <Textur|von-bis|alle> <Preis> <Ziel> <Name>`,
   z. B. `/addcloth m 11 392 alle 850 binco IslandV Hoodie`. Slot 0–11 Kleidung, p0–p7 Accessoire. Ziel:
   Ladenkategorie (ponsonbys, binco, suburban, discount, mask, hat, jewelry), Laden-ID (-1 = alle Läden ohne
   Kategorie), `f<Fraktions-ID>` für Fraktionskleidung oder `-` (nur anlegen). Der Befehl prüft im Spiel, ob es
   Drawable und Texturen gibt, legt je Textur ein Teil an (Name + Nummer), verwendet vorhandene Teile wieder und lädt
   die Läden ohne Neustart neu. Höchstpreis: `clothes.addMaxPrice`. Fraktionskleidung sehen Mitglieder nach dem
   nächsten Einloggen.
5. `/assetcheck` zählt die Drawables im Spiel und meldet jede `clothitem`-Zeile, deren Drawable es nicht gibt.
   Texturen prüft der Befehl nicht.

## Maps und Innenräume (MLO)

1. Alle Dateien der Map nach `stream/` (Unterordner je Map erlaubt).
2. Jede `.ytyp` im fxmanifest eintragen: `data_file 'DLC_ITYP_REQUEST' 'stream/<ordner>/<datei>.ytyp'`.
3. Türen, Eingänge, Teleporter, Marker oder Häuser dazu richten wir anschließend im Code bzw. in der Datenbank ein
   (Koordinaten mitschicken).
4. Überschneidungen: Zwei Maps am selben Ort (oder eine Map über einem Original-Innenraum) führen zu flackernden oder
   fehlenden Objekten – eine davon entfernen.

## Allgemein

- Einzelne Dateien möglichst unter **16 MB** halten (sonst Warnung „oversized asset“, Ruckler, im Extremfall Abstürze).
- Nur Inhalte mit Nutzungsrecht. Geleakte Bezahl-Packs und aus anderen Spielen entnommene Inhalte verstoßen gegen die
  Cfx-Nutzungsbedingungen. Verschlüsselte Bezahl-Assets (Escrow) laufen nur mit demselben Lizenzschlüssel, mit dem sie
  gekauft wurden.
- **Backup:** `[assets]` liegt nicht in Git – in die Sicherung außer Haus aufnehmen (siehe `deploy/server/NOTFALLPLAN.md`).

## Prüfbefehl

`/assetcheck` (Recht `welt.assetcheck`, ab Teamrang 4): Server: `src/server/admin/commands/assetcheck.ts`, Client:
`src/client/modules/asset-check.ts`. Der Client des Admins prüft alle `vehicles.vehicleName` (IsModelInCdimage,
IsModelAVehicle) und zählt die Drawables beider Freemode-Modelle mit unsichtbaren, lokalen Peds; der Server vergleicht
mit `clothitem`. Ergebnis als Benachrichtigung, im Serverlog (vollständige Liste) und im Admin-Log. Ändert nichts.
