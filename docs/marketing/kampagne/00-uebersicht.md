# Release-Kampagne: wöchentliche Posts bis zum Release

Stand 18.12.2026. Jede Woche erscheinen drei Posts **gleichzeitig** (z. B. jeden Freitag um 18:00):

1. **Changelog** in #changelog: ein Themenpaket mit echten Funktionen des Servers.
2. **Sneak Peeks** in #sneak-peek: **3 Bilder pro Woche**, jeweils passend zum Changelog, als **Bild** posten (fertige PNGs in [sneakpeeks/](sneakpeeks/), 1920×1080, aus den echten Spieloberflächen im alten Design), dazu nur die kurze Bildunterschrift. Neu erzeugen: `node --experimental-websocket scripts/marketing/shoot.mjs` (UI-Vorschau und Website müssen lokal laufen).
3. **Ankündigung** in #ankündigungen. Die Themen wechseln sich ab: Release-Countdown, Belohnungen, Teamsuche, Fraktionssuche.

Alle Texte stehen in Code-Blöcken zum Kopieren. Jede Nachricht hat höchstens 2.000 Zeichen (Discord-Grenze).
Platzhalter in eckigen Klammern ersetzt ihr vor dem Posten: `[RELEASE-DATUM]`, `[CODE]`, `@Rolle`, Channel-Links wie `#changelog`.
Inhaltlich steht nur drin, was im Server wirklich eingebaut ist. Die Werte entsprechen den Standard-Einstellungen in /settings.
Wenn ihr Werte ändert, passt sie hier mit an.

## Plan

| Woche | Changelog-Thema | Sneak Peeks (3 Bilder) | Ankündigung |
|---|---|---|---|
| 1 | IslandV ist zurück – Fundament | Der neue Charakter-Editor · Deine Charaktere · Funk direkt im Spiel | Startschuss + „Niemand startet bei 0“ |
| 2 | Inventar & Items | Ordnung im Rucksack · Sicher tauschen · 366 neue Item-Icons | Teamsuche |
| 3 | Handy & Tablet | Wo ist? · IslaPic · Kalender | Fraktionssuche Staat |
| 4 | Staat & Justiz | Streifen-Übersicht · Justiz-App · Dienstzeiten | Freunde werben |
| 5 | Untergrund | Abgestürzt. · Auftragsbrett · Die Beute ist im Kofferraum | Fraktionssuche Gangs & Unternehmen |
| 6 | Wirtschaft & Freizeit | Rundenzeit läuft · Staatslotterie · Angeln & Jagd | Teamsuche (2. Runde) + Countdown |
| 7 | Community, Website & Discord | Dein Account im Browser · Regelwerk auf der Website · Support mit Live-Chat | Release-Datum + alle Belohnungen |
| 8 | Feinschliff & Release-Woche | Tutorial in 7 Schritten · Startpaket · Willkommen zurück auf IslandV | Countdown „noch 3 Tage“ |
| Release | – | – | Release-Post (`release-tag.md`) |

Bleibt bis zum Release weniger Zeit, legt ihr Wochen zusammen, z. B. 5+6. Bleibt mehr Zeit, kommen die Fehlerbehebungen
aus der Alpha als eigener Changelog dazwischen.

## Belohnungen – immer gleich nennen

Diese Zahlen kommen in mehreren Posts vor. Bitte überall einheitlich halten:

- **Startpaket** (einmal je Account): 10.000 $ aufs Konto, eigenes Auto (Declasse Asea), Verbandskasten, 5× Wasser,
  5× Burger. Dazu wie immer Startgeld (2.500 $ bar, 6.500 $ Bank) und Smartphone.
- **Login-Bonus:** an den ersten 7 Spieltagen je 1.500 $ (zusammen 10.500 $).
- **Tutorial:** einmalig 500 $.
- **Freunde werben:** Beide Seiten werden belohnt.

  | Stufe | Werber | Neuer Spieler |
  |---|---|---|
  | Charakter erstellt | 2.500 $ | 2.500 $ |
  | Visum 3 | 5.000 $ | 2.500 $ |
  | Visum 5 | 7.500 $ | 5.000 $ |
  | Visum 8 | 15.000 $ | 7.500 $ |
  | **Zusammen** | **30.000 $ je geworbenem Spieler** | **17.500 $** |

- **Startwert eines geworbenen Neulings:** rund 47.500 $ plus eigenes Auto.
- **Gift-Codes:** Das Team verteilt zu Events und zum Release Gutscheincodes (`/redeem CODE`) mit Geld, Items oder
  Fahrzeugen. Inhalt und Code legt ihr im Laptop an (GIFTS).
- **Alpha-Belohnung** (beschlossen 18.12.2026): 10.000 $ + 1.000 $ je Spieltag in der Alpha, höchstens 14 Tage
  (= 24.000 $), einmal beim ersten Spawn nach dem Wipe, sobald die Alpha-Erfassung aus ist. Dazu die Discord-Rolle
  „Alpha-Tester“ (im Haupt-Discord angelegt am 18.12.2026; vergeben wird sie, sobald der Rollen-Abgleich scharf ist).

**Ohne Alpha und Wipe** (direkter Release): Streicht die Alpha-Sätze und nehmt stattdessen den Release-Gift-Code
(„Alle, die in der ersten Woche einloggen, bekommen …“).
