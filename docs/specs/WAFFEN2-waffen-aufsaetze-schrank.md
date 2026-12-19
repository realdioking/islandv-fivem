# WAFFEN2 – alle Waffen als Items, Beamtenwaffen, Admin-Waffen, Aufsätze, Ausrüstungsschrank-Editor

Stand 19.12.2026. Betreiberauftrag (Chat 19.12.2026), zusammengefasst; Umsetzung in Etappen, jede Etappe einzeln
getestet, dokumentiert und gepusht.

## Anforderungen (Betreiber)

1. Alle GTA-V-Waffen als Items. **Ausgeschlossen** (Betreiberauswahl): Werfer & Raketen (RPG, Granatwerfer + Rauch,
   Homing-, Compact-, EMP-Werfer, Feuerwerk, Railgun, Minigun), Ray-/Alien-Waffen (Ray-Pistole, Ray-Karabiner,
   Widowmaker), Sprengstoff (Granate, Haftbombe, Annäherungsmine, Rohrbombe). **Items werden** auch MG, Combat MG,
   Combat MG Mk2 und Marksman Rifle Mk2.
2. Jede Waffe und jede Munition zusätzlich als **Beamtenversion**: gleiches Icon + Beamtensiegel; benutzbar nur von
   SAPD, FIB, Army, GOV **im Dienst**; für alle anderen nicht zugänglich (nicht nehmen, nicht handeln, nicht benutzen).
3. **Admin-Waffen**: Befehl, sich, einem Spieler oder allen eine Waffe (mit Munition) zu setzen; Anti-Cheat ignoriert sie.
   Befehl zum Abnehmen genau dieser Waffe stellt den vorherigen Stand her (Advanced 100 Schuss → Admin setzt 1000 →
   abnehmen → wieder 100). Admin-Waffen gehen beim Verlassen verloren und lassen sich nicht zerlegen.
4. **Ausrüstungsschränke** in /settings live bearbeiten: Einträge hinzufügen/entfernen, Kategorie automatisch nach
   ItemType (Items / Waffen / Munition / Aufsätze). Das alte Funktionsnamen-System entfällt.
5. **Aufsätze** (GTA-Components) für alle Waffen als Items (auch Beamtenversionen), eigener ItemType mit eigener
   Schrank-Kategorie. Aufsätze speichern sich an der Waffe, bleiben beim Zerlegen auf dem Waffen-Item; im Inventar
   „Aufsätze entfernen“ gibt sie als Items zurück.
6. **Waffenfraktionen** (ID 31–50) stellen auch Aufsätze her.
7. **Bad-Fraktionen** (ID 11–30) kaufen Waffen/Munition aus ihrem Schrank nur, wenn **kein Spieler Mitglied einer
   Waffenfraktion** ist (Mitgliedschaft, nicht online). Haken je Schrank-Eintrag „gilt für diese Prüfung“ – ohne Haken
   (z. B. Nahkampf, Pistole) immer kaufbar.

## Befund (Analyse 19.12.2026)

- 102 Waffennamen bekannt (weapons/hashes.ts WEAPON_NAMES), 46 davon als Item (37 zivil, 19 Beamte, Munition 24 + 17).
- Waffen im Besitz: `character_weapons` (Name, Munition, Satz normal/Dienst/Sonderdienst), dauerhaft.
- Zerlegen: ausgerüstete Waffe → 1 Waffen-Item + volle Magazine (weapons/pack.ts).
- Inventar kennt **keine Stückdaten**: Taschen/Lager sind (Besitzer, Item, Menge), Slots (Item, Menge).
- Beamten-Items sind heute nur über den Namen „Beamten“ + `c.duty` gesperrt, frei handel- und verschiebbar.
- Ausrüstungsschrank live: 73 Einträge, **alle** mit altem Funktionsnamen ohne Handler → wirkungslos (OPEN-F1).
- Anti-Cheat: Whitelist nur über `allowTemporaryWeapon` (weapons/index.ts) – passend für Admin-Waffen.

## Architekturentscheidung: Aufsätze am Waffen-Item (Etappe 4)

Aufsätze müssen am einzelnen Waffen-Item hängen (bleiben beim Zerlegen drauf). Gewählt: **Varianten-Items statt
Stückdaten im ganzen Inventar.** Eine Waffe mit Aufsätzen wird beim Zerlegen zu einem Item-Exemplar mit eigener ID aus
einer Tabelle `weapon_variant` (Basis-Item, Aufsatzliste); das Exemplar ist nicht stapelbar (wie Item 375 über
NON_STACKABLE) und trägt die Aufsätze über alle Lager/Handel/Fahrzeuge hinweg, ohne dass jede Inventar-Tabelle eine
Datenspalte braucht. Waffen ohne Aufsätze bleiben normale, stapelbare Items. Details werden vor Etappe 4 im
Code geprüft; falls die Varianten-ID nicht durch alle Wege trägt, wird das hier nachgetragen.

**Umgesetzt (19.12.2026), mit zwei Präzisierungen:**
- Ein Varianten-Item je **Kombination** (Basis-Item + sortierte Aufsatzliste), nicht je Exemplar: zwei Pistolen mit
  gleichem Schalldämpfer sind dasselbe Item und daher stapelbar – NON_STACKABLE ist nicht nötig, item_list wächst nur um
  tatsächlich vorkommende Kombinationen. Die Zeile in item_list ist eine Kopie der Basis-Waffe (gleiches Bild, gleicher
  value_one, Name „… mit …“), dazu weapon_variant (item_id, base_item, attachments). weapons/variants.ts.
- Aufsatz-Items je **Art** (Schalldämpfer, Waffen-Taschenlampe, Zielfernrohr, Griff, erweitertes Magazin – wie bei
  Ammu-Nation), zivil 1400+ und Beamte 1450+. Welche GTA-Komponente die Art an einer Waffe ist, steht in
  shared/weapon-attachments.ts (WEAPON_COMPONENTS, 47 Waffen). Je Art höchstens ein Aufsatz pro Waffe.
- Angebracht wird per „Benutzen“ an die Waffe in der Hand; gespeichert in character_weapons.attachments (V132). Admin-
  Waffen nehmen keine Aufsätze. Herstellung: Munitionsmaschine der Werkbank (createammu, Kennung „Aufsatz_<Art>“).

## Etappen

1. **Ausrüstungsschrank neu** (behebt den Live-Fehler zuerst): Einträge nur noch mit Item; /settings-Werkzeug je
   Fraktion (hinzufügen per Item-ID/Name, Rang, Preis, GTF/Feldmedic, Haken „Waffenfraktion-Prüfung“, entfernen), live.
   Kategorie aus ItemType. Migration: alte Funktions-Einträge sichern (Backup-Tabelle) und – soweit ein Item existiert
   – umstellen; Rest erst nach Etappe 2. Bad-Fraktion-Regel (Waffenfraktion-Mitglieder) mit Haken.
2. **Alle Waffen + Munition als Items** inkl. Beamtenversionen und Icons (Siegel), Beamten-Sperre (Fraktion 2/3/6/7 im
   Dienst; nicht nehmen/handeln/benutzen für andere). Danach restliche Schrank-Einträge umstellen.
3. **Admin-Waffen**: /adminwaffe geben/abnehmen (Spieler, alle), temporär, Anti-Cheat-frei, Vorher-Stand merken.
4. **Aufsätze** als Items (eigener ItemType 7), Beamtenversionen, Anbringen an die ausgerüstete Waffe (gespeichert in
   `character_weapons`), Zerlegen behält Aufsätze (Varianten), „Aufsätze entfernen“ im Inventar (beide Designs).
5. **Waffenfraktion stellt Aufsätze her** (fraction/weapon-crafting.ts erweitert).
