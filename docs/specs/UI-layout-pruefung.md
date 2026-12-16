# UI-Layoutprüfung Tablet/Handy und DEFCON nur in der eigenen Fraktions-App (15.12.2026)

Status: **Code implementiert, Syntax geprüft, Tests erfolgreich, in der Vorschau (Vite-Dev-Server, `?design=1`) in beiden
Designs bei 2000×1125, 1280×720 und 1600×1200 geprüft. Nicht ingame getestet.**

## 1. Betreibermeldung (wörtlich)

> „Überprüf nochmal alle kacheln/fenster im tablet und im handy da stören mich paar dinge … paar texte ragen raus das muss
> behoben werden, bei verwaltung egal welchen button beim spieler man anklickt öffnet sich so ein großes schwarzes etwas
> transparentes fenster. Defcon stufen sollen nur in der eigenen fraktionsapp änderbar sein.“

## 2. Methode

- Vorschau `?design=1&w=Laptop` bzw. `w=Smartphone`, jede App über das Komponentenregister geöffnet, mit Beispieldaten
  (lange Namen, angenommene Notrufe, 5–25 Mitglieder, Army-Streifendienst-Kachel, Fremd- und Eigenansicht) befüllt und
  jeder Reiter angeklickt. Ein Prüfskript meldete je Element: Kind ragt aus einem Elternteil mit `overflow: visible`,
  abgeschnittener Inhalt bei `overflow: hidden`, waagrechtes Scrollen. Beide Designs (alt/neu), 2000×1125, 1280×720,
  1600×1200 (4:3).
- Statisch: feste Höhen (`height: Nvh`) an Kacheln mit Text, `white-space: nowrap` ohne Überlaufbehandlung, px-Schriften in
  vh-Behältern, Summe der Bootstrap-Spalten je Zeile.

## 3. Funde und Behebung

| # | Ort | Fund | Behebung |
|---|---|---|---|
| 1 | Übersicht LSPD/FIB/ARMY/GOV/LSMC/DRIVING/DARKNET/COMPANY/SUPPORT (`*_comp_db_tile`, `*_comp_db_sideinfo`) | Kachel fest 6vh; zweizeilige Beschriftung („Beamte außer Dienst“, „Mitglieder außer Dienst“, Leitstellenname) ragte unten heraus | `height: auto; min-height: 6vh; overflow-wrap: break-word` – Reihe wächst gleichmäßig (Flex-Stretch), Seitenleiste wächst mit |
| 2 | Mitgliederkacheln (`*_comp_db_tile_member`) | feste 9–10vh, lange Namen/Rangnamen ragten heraus | Mindesthöhe statt fester Höhe, Umbruch |
| 3 | Kachel „Army-Streifendienst“ (LSPD/FIB/ARMY, `lspd_patrol_row`) | „Nicht freigegeben“ + „Erteilen“ ohne Umbruch, zentriert → links abgeschnitten; Zusatzzeile auf 1px gequetscht | `flex-wrap: wrap`; Zusatzzeile hat durch #1 wieder Platz |
| 4 | Notrufe (LSPD/FIB/LSMC/ARMY/GOV): angenommener Notruf 2+6+2+1+1+1 = 13 Spalten | „Beenden“ ragte rechts heraus | Textspalten `flex-shrink: 1; min-width: 0`, Knopfspalten (`col-1`, `col-auto`) `min-width: min-content` – in allen `*_emergency_sub` |
| 5 | LSMC › Verwaltung (5+2+3 + Knöpfe) | „Verwalten“ rechts abgeschnitten, waagrechte Bildlaufleiste | wie #4 |
| 6 | Verwaltung › „Dienstzeiten“/„Protokoll“/„Aktivität“ (StaffRecords.vue, alle Fraktions-Apps, Darknet, Unternehmen) | Overlay `position: fixed` mit 35 % Schwarz; `.lap_pos` hat `transform` → „fixed“ bezog sich auf das ganze Gerät inkl. Rahmen → großes dunkles Rechteck über das Tablet hinaus; Box in px (760px, bei 720p höher als der Bildschirm) | Overlay `position: absolute` über `#laptop` (nur Bildschirm), 12 % wie die Bestands-Modals, Box 72vh breit, max. 94 % hoch, Inhalt scrollt; DUTYTIME/SERVICELOG-Maße px → vh (bei 1080p unverändert) |
| 7 | Bestands-Modals `*_modal_overlay` (Verwalten, Suspendieren, DEFCON-Bestätigung, Darknet, Unternehmen) | gleiches „fixed“-Problem (hellere Abdunklung ebenfalls über den Rahmen hinaus); Box ohne Höhenbegrenzung | `position: absolute; border-radius: inherit`, Box `max-height: 94%; overflow-y: auto` |
| 8 | Handy › Quiz Fight | Knöpfe „Neues Spiel starten“/„Neue Fragen erstellen“ ohne Schriftgröße (16px) in 20vh-Knopf → bei 720p umgebrochen und abgeschnitten; Spielknöpfe 4,8vh fest, dritte Zeile knapp abgeschnitten | `font-size: 1.5vh`; Spielknopf Mindesthöhe |

Geprüft ohne Befund (nach Behebung): alle Reiter von LSPD, FIB, ARMY, GOVERMENT, LSMC, DRIVING, DARKNET, COMPANY, SUPPORT,
VEHICLES, EMAIL, GIFTS, MARKET, JUSTICE, CONTRACTS, SOCIAL, STREIFENAPP, EINSATZAPP, AKTEAPP (mit leeren Daten, soweit
nicht befüllbar) und alle Handy-Apps (phoneCall … races) in beiden Designs und drei Auflösungen.

Nicht geändert (Bestand, kein Fehler): Handy-Listen `sp_phone_content_sub` sind `overflow: hidden` mit Ziehen-zum-Scrollen
(`v-dragscroll`, RageMP-Verhalten); Handy-Kopfzeilen 3vh mit Titel-Innenabstand (nur Polster abgeschnitten, Text sichtbar);
`#laptop`-App-Wurzel ist 100vh hoch (Bestand, unsichtbar).

## 4. DEFCON nur in der eigenen Fraktions-App

- Server `fraction/defcon.ts`: `DEFCON_APP_FRACTION` (LSPD→2, FIB→3, GOVERMENT→6, ARMY→7), `canSetDefconInApp(c, appFraktion)`.
  **Abgelöst durch STREIFENDEFCON 16.12.2026:** nur noch `DEFCON_APP = 'STREIFENAPP'` (Streifen-App, Übersicht).
  Übersichten (`laptop/lspd.ts`, `laptop/fib.ts`, `laptop/state-app.ts`) liefern `canSetDefcon` nur, wenn die App-Fraktion
  die eigene ist → Leitung anderer Staatsfraktionen sieht in fremden Apps nur die Zahl (Einsicht bleibt).
- Event `laptop_defcon_set(level, app)` – **Signatur erweitert** (zweiter Wert App-Kennung, `arg.str(16)`); fremde,
  unbekannte oder fehlende Kennung → abgelehnt mit „Die DEFCON-Stufe kannst du nur in der App deiner eigenen Fraktion
  ändern.“ (ohne Kennung verwirft bereits die Event-Validierung). Rang-, Suspendierungs- und Sperrprüfung unverändert.
- UI: `confirmDefcon` in LSPD/FIB/GOVERMENT/ARMY.vue sendet die eigene App-Kennung. Client `forward('laptop_defcon_set')`
  reicht alle Werte durch – keine Client-Änderung nötig.
- `/defcon` (Befehl) unverändert.

## 5. Tests

- `tests/defcon-laptop.test.ts`: bestehende Aufrufe mit App-Kennung; neu: fremde/unbekannte/fehlende Kennung abgelehnt,
  Zuordnung, Übersicht fremder Apps `canSetDefcon: false`, UI sendet Kennung.
- `tests/ui-layout.test.ts` (neu): Kacheln, Zeilenspalten, Streifendienst-Umbruch, Modals ohne `fixed`, StaffRecords,
  DUTYTIME/SERVICELOG in vh, Quiz-Knöpfe.
- `node scripts/gen-ui-theme.mjs --check` grün (neu erzeugt: DUTYTIME.css, SERVICELOG.css).
- Ingame offen (TESTCHECKLISTE).
