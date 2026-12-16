# UI-ALT – Altes Design als Server-Standard, Design serverweit über /settings (15.12.2026)

Status: **Code implementiert, Syntax geprüft, Tests erfolgreich, Vorschau (Vite-Dev-Server, `?design=1`) gesichtet. Nicht ingame getestet.**

## 1. Betreiberentscheidung (wörtlich)

> „ich überlege doch beim alten UI zu bleiben deshalb lass es in /settings drin das man es ändern kann nimm es erstmal
> aus dem handy raus und alle fenster, apps und so weiter welche nur das neue UI haben sollen das alte bekommen, ich will
> das alte so wie es war, immer wenn du dann neue fenster, apps oder sonst was machen erstelle es sowohl für das alte ui
> als auch für das neue das falls ich doch das neue auf dem server übernehmen will über /settings switchen kann.“

Ersetzt den Teil „Spieler wählen Neu/Alt selbst“ aus ADR-029 / Phase-2-Entscheidungen (Server-Standard bleibt).

## 2. Design serverweit

| Einstellung (/settings, Kategorie „Oberfläche“) | Typ | Standard | Wirkung |
|---|---|---|---|
| `ui.defaultTheme` „Oberfläche: Design (serverweit)“ | Auswahl alt/neu | `old` | Design für alle Spieler, sofort |
| `ui.playerChoice` „Oberfläche: Spieler dürfen Design wählen“ (neu) | an/aus | aus | aus = alle sehen das Server-Design; an = altes Verhalten (Handy-Wahl und `/design` wirken) |

- Server `src/server/ui/theme.ts`: `preferenceOf()` liefert ohne Freigabe immer „Standard“, `themeFor()` damit das
  Server-Design. `storedPreferenceOf()` liefert die gespeicherte Wahl.
- Event `ui_setTheme(theme, preference, choice)` – dritter Wert neu. Client `src/client/core/nui.ts` reicht ihn an
  `uiTheme.set(current, preference, choice)` (`ui/src/main.js`) weiter; `$theme.choice` blendet die Design-Wahl im
  Handy (`smartphoneApps/settings.vue`) ein/aus.
- Jede Änderung von `ui.defaultTheme` **oder** `ui.playerChoice` sendet sofort an alle verbundenen Spieler (auch
  Login-Bildschirm). Bisher nur an Spieler mit „Standard“.
- Ohne Freigabe: `ui_setThemePreference` (Handy) und `/design neu|alt|standard` schreiben nichts in die DB; der Spieler
  bekommt „Das Design legt der Server fest (Alt/Neu).“ `/design` ohne Argument zeigt das Server-Design.
  `/design` bleibt registriert (keine Funktion entfernt) und wirkt wieder, sobald `ui.playerChoice` an ist.
- **Gespeicherte Spielerwahlen** (`account_setting`, Schlüssel `ui.theme`) werden **nicht gelöscht** und weiter beim
  Charakterladen gelesen (nur Speicher, kein Schreiben). Begründung: Löschen wäre eine nicht umkehrbare Datenänderung
  ohne Nutzen; schaltet der Betreiber `ui.playerChoice` wieder ein, gelten die Wahlen sofort wieder (CLAUDE.md §6:
  keine Daten ohne Sicherung löschen).
- Keine Migration nötig (`server_setting` speichert nur Abweichungen; ohne Eintrag gilt der Code-Standard).

### 2a. Design je Bereich (UIAREA, 16.12.2026)

Betreiberwunsch: „bei settings - oberfläche … Smartphone, Tablet und Funkgerät einzeln auf alt und neu design umstellen
… sowie HUD“.

| Einstellung (/settings, „Oberfläche“) | Auswahl | Standard |
|---|---|---|
| `ui.theme.phone` „Oberfläche: Design Smartphone“ | Wie Gesamtdesign / Alt / Neu | Wie Gesamtdesign |
| `ui.theme.tablet` „Oberfläche: Design Tablet“ | Wie Gesamtdesign / Alt / Neu | Wie Gesamtdesign |
| `ui.theme.radio` „Oberfläche: Design Funkgerät“ | Wie Gesamtdesign / Alt / Neu | Wie Gesamtdesign |
| `ui.theme.hud` „Oberfläche: Design HUD“ | Wie Gesamtdesign / Alt / Neu | Wie Gesamtdesign |
| `ui.theme.notify` „Oberfläche: Design Benachrichtigungen“ (UIAREA2) | Wie Gesamtdesign / Alt / Neu | Wie Gesamtdesign |
| `ui.theme.announce` „Oberfläche: Design Ankündigungen“ (UIAREA2) | Wie Gesamtdesign / Alt / Neu | Wie Gesamtdesign |

- „Wie Gesamtdesign“ folgt dem wirksamen Design des Spielers (`ui.defaultTheme` bzw. – mit `ui.playerChoice` – seiner
  Wahl). Alt/Neu gilt fest für alle Spieler und geht der Spielerwahl vor. Ohne Änderung in /settings bleibt alles wie bisher.
- Server `areaThemesFor(accountId)` (ui/theme.ts) → vierter Wert von `ui_setTheme` (`{ phone, tablet, radio, hud }`);
  jede Änderung wird sofort an alle gesendet.
- UI: `uiTheme.set(current, preference, choice, areas)` setzt je Bereich `theme-new-<bereich>` am <body> und
  `$theme.areas.<bereich>`. Fehlt der vierte Wert, folgen alle Bereiche dem Gesamtdesign.
- Zuordnung Komponente → Bereich: `ui/src/theme-areas.mjs` (Smartphone: Smartphone.vue, smartphoneApps/, PhoneIsland;
  Tablet: Laptop.vue, laptopApps/, hud/Laptop; Funkgerät: Funk.vue, FunkHud, RadioIcon; HUD: Stats.vue = HUD oben rechts; UIAREA2: Benachrichtigungen: hud/Notification.vue, Ankündigungen: hud/Announce.vue).
  Chat und alle anderen Fenster folgen weiter dem Gesamtdesign.
- Styles: `scripts/gen-ui-theme.mjs` setzt für Stylesheets, die nur Komponenten eines Bereichs einbinden, und für die
  Blöcke dieser Komponenten `body.theme-new-<bereich>` statt `body.theme-new`; Handdateien (windows/smartphone.css,
  windows/radio.css, laptop-apps.css, alt/phone-island.css, alt/groups.css, style/laptop_*.css) und die Blöcke in den
  Komponenten sind entsprechend umgestellt. Gemeinsame Grundlagen (`theme/base.css`: Schrift, Felder, Scrollbalken)
  nehmen die Bereichs-Wurzeln `.sp_pos/.pi_wrap`, `.lap_pos`, `.radio_pos` aus (Schrift zusätzlich
  `.notification_pos`, `.announce_bg`) und gelten dort nur mit der
  Bereichsklasse (Spezifität über `:where` unverändert).
- Event: `ui_setTheme` vierter Wert `{ phone, tablet, radio, hud, notify, announce }`.
- Window.vue: Ein-/Ausfahren von Handy und Tablet richtet sich nach `theme-new-<data-slide>`.
- Test: `tests/ui-theme.test.ts` (UIAREA): Einstellungen, Weitergabe, keine bloße `.theme-new`-Regel und kein
  `$theme.current` in Bereichs-Komponenten und -Stylesheets.

## 3. Inventar: Oberflächen, die im Design „Alt“ neu aussahen

Methode: (a) Vergleich `ui/src/components` (152 .vue) mit `IslandV-Frontend/src/components` (114 .vue) → 38 neue
Port-Komponenten; (b) Skript über alle Komponenten: Regeln außerhalb von `body.theme-new`, die Theme-Variablen
(`var(--iv-*)`, `:root` gilt in beiden Designs!) nutzen; Farbanteil Bestandspalette vs. fremde Farben; `$theme`-Zweige;
(c) alle Selektoren unter `ui/src/style/theme/` auf `theme-new`; (d) Sichtprüfung in der Vorschau (`?design=1&w=…&theme=old`).

### 3a. Behoben (eigene Alt-Variante, `ui/src/style/theme/alt/`)

| Oberfläche | Befund im Design „Alt“ | Alt-Variante |
|---|---|---|
| `/settings` SettingsPanel.vue | moderner Look (px-Radien, Blau #3b6fd8, Gold) | `alt/admin-panels.css` |
| `/rechte` RightsPanel.vue | dto. | `alt/admin-panels.css` |
| `/balance` BalancePanel.vue | dto. | `alt/admin-panels.css` |
| `/checkliste` TestChecklist.vue | komplett mit `--iv-*` gebaut → sah 1:1 wie „Neu“ aus | `alt/testchecklist.css` (Variablen am Fenster auf Bestandspalette) |
| HUD Handy-Oberkante PhoneIsland.vue | neues Handygehäuse + schwarze Island in beiden Designs | `alt/phone-island.css` (Oberkante des alten Rahmens `phone.png`) |
| HUD Rennanzeige RaceHud.vue | Rahmen in Neu-Akzentfarbe rgba(79,140,255) | `alt/racehud.css` |
| Handy-App Gruppen groups.vue | Rollen/Knöpfe/Anrufleiste in Material-Farben | `alt/groups.css` |

Technik: Die Komponenten-Styles bleiben unverändert das Aussehen für „Neu“. Die Alt-Datei legt nur Regeln mit
`body:not(.theme-new) …` darüber (immer höhere Spezifität als die Komponentenregel) und wird je Komponente
`<style scoped src>` eingebunden → kein Übergreifen auf gleichnamige Klassen anderer Fenster. Die Dateien liegen unter
`style/theme/`, damit der Theme-Generator (ADR-029) sie nicht als „alte“ Stylesheets verarbeitet (`SKIP theme/`).
Maße und Aufbau bleiben; geändert werden Farben, Radien, Schriftbild (Großbuchstaben-Titel, Kopf #4f6c82 mit Verlauf,
Fläche rgba(38,40,47), Schrift #afc2d0, Grün #4f826f, Rot #824f4f, Gelb #fec627) – Vorlage `style/fractionvehicles.css`,
`style/garage.css`, `style/yesno.css`.

### 3b. Geprüft, bereits im alten Stil bzw. ohne Design-Abhängigkeit (keine Änderung)

- Alt-Stil vorhanden: CommandHelp, FractionVehicles, Trade, FinancePanel (`finance.css`), Tutorial (`tutorial.css`),
  Laptop-Apps CONTRACTS/JUSTICE/MARKET (`laptop_support.css`), DUTYTIME, SERVICELOG, WARRANTS, FibSuspensions,
  SuspendDialog, IslapicAccessButton, MemberRights, MemberServiceNumber, MemberStaffButtons, StaffRecords,
  Handy bankStatement/bankTransfer (Alt-Variante eingebaut), lottery, calendar, competitions, races, weazelNews
  (alte Handy-Klassen + Marken-/Spielfarben), PhoneLink.
- Neutrale HUD-Overlays (schwarze Kästen, keine Neu-Palette): FunkHud, ChecklistPins, Taximeter; ohne Optik:
  BoomboxAudio, RadioIcon.
- Eigenes Markendesign (wie Lifeinvader im Bestand): Laptop-App SOCIAL.
- Bestandsfenster mit Neu-Zweig: Barber, CreateChar, Stats (HUD), Notification, Smartphone, Laptop, banking –
  der Alt-Zweig ist das RageMP-Markup; alle Neu-Regeln hängen an Neu-Klassen (`bbn-*`, `ccn-*`, `hud_n`, `spn_*`,
  `tab_*`, `bkn`) oder `body.theme-new`. Alle Selektoren unter `style/theme/` (außer `alt/`) greifen nur mit
  `theme-new` (`hud_n` wird nur im Neu-Zweig gerendert).

### 3c. Hinweise für den Betreiber (keine Design-, sondern Verhaltensänderungen gegenüber RageMP, nicht geändert)

- Laptop: wird in **beiden** Designs halbdurchsichtig, wenn die Maus das Gerät verlässt (`lap_faded`).
- Handy: Hintergrundbilder wirken jetzt auch im Design „Alt“ (im Bestand wegen falscher Dateinamen ohne Wirkung).
- Neue Bedienelemente in Bestandsfenstern (Charakter-Editor: Zufall/Zurücksetzen/Rückgängig/Kamera; Banking:
  Überweisung, Kontoauszug) sind im Alt-Design in Bestandsfarben vorhanden – das Fenster ist damit nicht pixelgleich
  mit RageMP, die Funktionen sind aber Teil des Ports und wurden nicht entfernt.
- Laptop-App `LSC.vue` (RageMP) existiert im Port nicht (vor dieser Aufgabe; siehe EVENT_MAPPING) – nicht Teil dieser
  Aufgabe.
- Fremde Dateien (anderer Helfer): LSPD.vue, FIB.vue, ARMY.vue, DARKNET.vue, COMPANY.vue, AKTE.vue, STREIFEN.vue,
  Einsatz-Komponenten – sind RageMP-Bestandsfenster mit alten Stylesheets; für sie ist keine Alt-Anpassung nötig,
  solange neue Teile darin die alten Laptop-Klassen bzw. Bestandsfarben nutzen (Regel in Abschnitt 4).

## 4. Regel für neue Oberflächen (Vorschlag ADR)

Jede neue Oberfläche (Fenster, App, HUD-Teil, Laptop-App) wird in **beiden** Designs gebaut:
1. Grundstil = Design „Alt“ in Bestandspalette und -formen (alte Klassen wiederverwenden, sonst eigene Datei unter
   `ui/src/style/<name>.css` wie `fractionvehicles.css`; der Generator erzeugt daraus automatisch die Neu-Farben,
   handgestaltete Neu-Regeln in `style/theme/windows/`), **oder**
2. ist der Grundstil modern/`--iv-*`-basiert, eine Alt-Datei `style/theme/alt/<name>.css` nur mit
   `body:not(.theme-new)`-Selektoren, scoped eingebunden.
- Theme-Variablen (`--iv-*`) nie außerhalb von `body.theme-new` ohne Alt-Gegenstück nutzen (sie gelten global).
- Prüfung: Vorschau `?design=1&w=<Fenster>&theme=old` und `theme=new`; Test in `tests/ui-theme.test.ts` (Liste `ALT`).

## 5. Tests

- `tests/ui-theme.test.ts`: Server-Design für alle (Standard alt, Spielerwahl aus), gespeicherte Wahl bleibt in DB und
  wird überstimmt, Umstellen in /settings sendet an alle sofort (inkl. Freigabe an → gespeicherte Wahl gilt), ohne
  Freigabe schreiben Handy-Event und `/design` nichts; bestehende Tests auf Freigabe angepasst; Alt-Stylesheets nur
  `body:not(.theme-new)`, Einbindung je Komponente, Handy-Eintrag an `$theme.choice` gebunden.
- `node scripts/gen-ui-theme.mjs --check` grün; SFC-Template-Compile der geänderten .vue fehlerfrei; tsc
  server/client/tests/tests-client fehlerfrei.
- Ingame offen (TESTCHECKLISTE).
