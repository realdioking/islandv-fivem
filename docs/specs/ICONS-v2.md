# ICONS-v2 – neue App-Symbole für Handy und Tablet

Stand 15.12.2026. Betreiberwunsch: „Mir gefallen die app icons vom handy nicht und tablet könnte auch eine überarbeitung
der icons vertragen … ich will passenderes und etwas mehr detail.“ Ergänzung: „die apps/Icons im tablet sind auch finde
ich viel zu groß.“

Status (Betreiberfreigabe „du kannst die Icons gerne einbauen“): **Tablet eingebunden** (Code implementiert, Typen
geprüft, Tests erfolgreich, Vite-Vorschau 1920×1080 in beiden Designs gesichtet). Handy: SVGs vorhanden, Einbau durch
gesonderten Schritt. SPECIAL.vue-Kopfzeile noch alt (s. 4). **Ingame nicht getestet.**

## 1. Ablage und Erzeugung
- `ui/public/icons/v2/smartphone/<Basisname>.svg` (20 Dateien), `ui/public/icons/v2/laptop/<Basisname>.svg` (36 Dateien).
  Basisname = bisheriger Dateiname ohne Endung; beim Umstellen ändern sich nur Präfix (`icons/v2/…`) und Endung (`.svg`).
- Quelle: `scripts/gen-icons-v2.mjs` (ohne Abhängigkeiten; `node scripts/gen-icons-v2.mjs`). Rahmen (Verlauf, Glanz,
  Innenkante, Schatten) ist je Gerät eine Funktion, die Motive stehen als Liste darunter. Änderungen am Stil dort, dann
  neu erzeugen – die SVGs nicht von Hand auseinanderlaufen lassen.
- `.gitignore`: `ui/public/icons/**` ist ignoriert; Ausnahme `!ui/public/icons/v2/` und `!ui/public/icons/v2/**`
  (geprüft mit `git check-ignore -v`).
- `scripts/optimize-icons.mjs` (postbuild) fasst SVG nicht an; Gesamtgröße aller 56 SVGs ≈ 124 KB.

## 2. Gestaltung
- **Handy**: abgerundetes Quadrat (rx 54/242), diagonaler Farbverlauf, weicher Lichtfleck, Glanzbogen oben, Motiv mit
  Schlagschatten, helle Innenkante.
- **Tablet**: einheitliche Kachel (rx 44/242), senkrechter Verlauf, feine Diagonalstruktur, Lichtkante, doppelte
  Innenkante, Motiv mit kräftigerem Schatten. Motive bewusst kräftig/flächig, damit sie auch bei ≈ 60 % der heutigen
  Größe (≈ 4,6 vh) lesbar bleiben.
- **Fraktionen**: eigene Embleme in Fraktionsfarben mit Kürzel-Band – keine echten Behördensiegel/Markenlogos.
  GOV (Kapitol, violett/gold) ≠ U.S.ARMY (Stern im Lorbeer, oliv/khaki); Support (Headset) ≠ GIFTS (Geschenk).
- Gruppierungen LCN/LSV/FYB/HR: Wappenschild in den bisherigen Platzhalterfarben, je mit eigenem Motiv
  (Rose, Krone, Stern, Würfel).

## 3. Zuordnung Basisname → App
### Handy (Quelle `src/server/phone/apps.ts` appList)
| Basis | App | Basis | App |
|---|---|---|---|
| contact | Kontakte | lottery | Lotto |
| call | Anruf | weazelnews | Weazel News |
| messages | Nachrichten | calendar | Kalender |
| groups | Gruppen | races | Rennen |
| history | Anrufverlauf | competitions | Wettbewerbe |
| service | Service (Notruf/Anfrage) | ringle | Ringle (Snake) |
| banking | Banking | snake | Ringle-Item-Modus (Snake), Datei `snake.png` fehlt bisher ganz |
| lifeinvader | Lifeinvader | taxi | Taxi (nur Taxi-Job im Dienst) |
| navigation | Navigation | settings | Einstellungen |
| vehicle | Fahrzeug Orten | profil | Profil |

### Tablet (Quelle `src/server/laptop/core.ts` laptopApps, `laptop/service-apps.ts`)
| Basis | App | Basis | App |
|---|---|---|---|
| lsmc | SAMD | company | Firma |
| lspd | SAPD | support | Support Computer |
| fib | FIB | **gifts** (neu) | GIFTS (bisher `support.png`) |
| dmv | DMV | email | E-Mail |
| **goverment** | GOV (bisher `usms.png`) | vehicles | Fahrzeuge |
| **army** (neu) | U.S.ARMY (bisher `usms.png`) | vbay | Marktplatz |
| hacker | Special Units | justice | Justiz |
| streifen | Streifen | contracts | Auftragsbrett |
| einsatz | Einsatz | islapic | IslaPic |
| akten | Akten | darknet | Gruppierung ohne eigenes Abzeichen |
| LCN / LSV / FYB / highroll | Gruppierungen 12 / 13 / 14 / 31 | | |

Zusätzlich gezeichnet (Dateien liegen im alten Ordner, derzeit keiner App zugewiesen): lizenzen, lsc, lifeinvader,
lifeinvader_team, announce, locate, service, settings, calculator, internet, car, velo.
Nicht neu gezeichnet: `usms` (wird nach Umstellung nicht mehr gebraucht), `home_button.png` (kein App-Symbol),
`test.png`, `smartphone/quiz.png`, `smartphone/weazelnews.png` (unbenutzt), `laptop/apps/*` (altes hud/Laptop.vue).

## 4. Umstellung
**Tablet – umgesetzt (15.12.2026):** einziger Abbildungsort ist `ui/src/components/window/laptopApps/laptop-icon.js`
(`laptopIcon(name)` → `icons/v2/laptop/<Basisname>.svg`; Endung egal, nur `[A-Za-z0-9_-]`, sonst Ersatzsymbol
`darknet.svg`). Server (`laptop/core.ts`) liefert durchgängig `.svg`-Namen inkl. `goverment.svg`/`army.svg`/`gifts.svg`;
`laptop/service-apps.ts` liefert noch `akten.png` (fremder Bereich) – wird über den Basisnamen korrekt abgebildet.
Laptop.vue `path()`/`iconFallback` und alle `laptopApps/*.vue`-Kopfzeilen nutzen `laptopIcon`, **außer SPECIAL.vue**
(`path('hacker.png')` Z. 9, `return 'icons/laptop/'+img` Z. 542 – anderer Helfer). Test: `tests/client/laptop-icons-v2.test.ts`.

Ursprünglicher Plan (Handy weiterhin offen):
1. `ui/src/components/window/Smartphone.vue` `path(img)` (derzeit Z. 168) wird auch für `home_button.png` (Z. 6) benutzt →
   eigene Methode für App-Symbole (Z. 52): `'icons/v2/smartphone/' + img.replace(/\.(png|svg)$/, '.svg')`.
   Hinweis: Im Design „Neu“ zeigt Z. 49–51 statt der Bilder FontAwesome-Kacheln (`APP_ICONS`, Z. 73); die SVGs
   erscheinen dort nur, wenn das so entschieden wird (Betreiberentscheidung, s. 6).
2. `ui/src/components/window/Laptop.vue` `path()` (Z. 121–123) und Fallback `darknet.png` (Z. 125–128) → v2/.svg.
3. `src/server/laptop/core.ts`: GOV (Z. 52, 70) → `goverment.svg`, U.S.ARMY (Z. 53, 71) → `army.svg`,
   GIFTS (Z. 105) → `gifts.svg`; übrige Namen nur Endung, falls die Endung serverseitig statt in `path()` getauscht wird.
   Test `tests/laptop-tabletapps.test.ts` (Z. 208–210) prüft Symbolnamen.
4. Kopfzeilen der Tablet-Apps (`laptopApps/*.vue`, je `path()` + `path('<name>.png')` in Z. 7–9):
   ARMY.vue nutzt `goverment.png` → `army.svg`; GIFTS.vue `support.png` → `gifts.svg`; SOCIAL.vue Z. 5 fester Pfad;
   `smartphoneApps/messages.vue` Z. 192 fester Pfad `navigation.png`.

## 5. Kleinere Tablet-Kacheln (umgesetzt; gemessen: Alt 8 statt 6 Spalten, Neu 11 statt 9 bei 16:9 – das Raster im
Design „Neu“ ist 112vh breit, nicht 90vh; Spaltenzahl ergibt sich aus der Breite, kein festes 8er-Raster)
Ursprünglicher Vorschlag (umgesetzt ohne `display:grid`, da `.tab_grid` Bootstraps `d-flex` mit !important trägt;
Spaltenbreite 8vh statt 6.4vh, damit Namen lesbar bleiben):
Design „Neu“ (`Laptop.vue`): `.tab_grid` Z. 273 `gap: 2.6vh 3.4vh` → `display:grid; grid-template-columns:repeat(8, 6.4vh);
gap: 2vh 2.4vh;` · `.lap_laptop_app_spacer` Z. 274 `width: 9vh` → `6.4vh` · `.lap_laptop_icon` Z. 280 `7.6vh` → `4.6vh`,
`border-radius 1.9vh` → `1.15vh`, Schatten `0 0.4vh 1vh` · `.lap_laptop_icon_text` Z. 290 `font-size 1.3vh` → `1.05vh`,
`margin-top 0.55vh`, `max-width 6.4vh; overflow:hidden; text-overflow:ellipsis`.
Design „Alt“ (`ui/src/style/laptop.css`): `.lap_laptop_icon` Z. 100 `12.3vh` → `7.4vh` · `.lap_laptop_icon_text` Z. 104
`font-size 1.2vh` → `1.05vh`, `width 100%` beibehalten · `.lap_laptop_app_spacer` Z. 130 `margin 2vh 2.2vh` →
`1.2vh 1.3vh`, zusätzlich `width 9vh` (gleich breite Spalten).

## 6. Offene Punkte / Entscheidungen
- Umstellung der Pfade (Abschnitt 4) und Kachelgrößen (Abschnitt 5) – andere Dateien, gesonderter Schritt.
- Handy-Design „Neu“: FontAwesome-Kacheln behalten oder durch die SVGs ersetzen? Empfehlung: SVGs in beiden Designs.
- Ingame-Sichtprüfung (CEF-Schriftdarstellung der Kürzel „SAMD“, „SPECIAL“ usw.) steht aus.
