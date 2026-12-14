# UI – Migration Vue 2 → Vue 3 (Spezifikation; Schritt 0 umgesetzt, Schritte 1–4 offen)

Stand 14.12.2026 (Gesamtprüfung 13.12.2026, Architektur-Fund S2 in `docs/reviews/2026-12-14-architektur.md`).
Dieses Dokument plant die Migration. Zahlen per Volltextsuche in `ui/src` ermittelt (ohne `externalJS/`), Stand dieses
Tages; Korrekturen aus Schritt 0 sind in Abschnitt 3 als „(Schritt 0: …)“ vermerkt.

Status: Code analysiert. Plan erstellt. **Schritt 0 (Vorbereitung in Vue 2.6) umgesetzt** – Build erfolgreich,
CSS-Ausgabe bis auf Scope-Hash-Umbenennung gleich, Tests erfolgreich (Abschnitt 5a). Nicht ingame getestet.
Schritte 1–4: nicht begonnen; Paketliste für die Freigabe in Abschnitt 5b.

## 1. Anlass und Ziel

- Vue 2 ist seit 31.12.2023 ohne Sicherheitsupdates (EOL). vue-cli 4.5 / webpack 4.47 laufen nur noch mit
  `NODE_OPTIONS=--openssl-legacy-provider`; jede Node-Aktualisierung (VPS: `engines.node >= 22`) wird riskanter.
- Ziel: Vue 3 + Vite, **ohne sichtbare Änderung** in beiden Designs (Alt/Neu, ADR-029) und ohne Funktionsverlust.
  TypeScript in der UI ist ausdrücklich **nicht** Teil dieser Migration (eigener späterer Schritt).

## 2. Ist-Stand

| Punkt | Stand |
|---|---|
| Vue | 2.6.14 (`vue`, `vue-template-compiler` fest auf 2.6.14) |
| Build | `@vue/cli-service` ~4.5, `vue-loader` 15.11, `webpack` 4.47.0 (per `overrides` fest), Babel (`@vue/cli-plugin-babel`), `cache-loader`, `sass`/`sass-loader` (installiert, **0** `lang="scss"`) |
| Node-Workaround | `cross-env NODE_OPTIONS=--openssl-legacy-provider` in `serve` und `build` |
| Ausgabe | `../resources/[islandv]/islandv/html`, `publicPath './'`, Hash-Dateinamen, `--no-clean`; `postbuild` → `scripts/prune-ui-bundles.mjs` (Muster `app|chunk-vendors.[8 hex].js/css`) |
| CSS-Nachbearbeitung | `ui/build/merge-scoped-css.js` (webpack-`emit`-Plugin, Gesamtprüfung 13.12.2026) + `ui/build/scope-graph.js` (Scope-Hash wie vue-loader 15) |
| Komponenten | **145** `.vue` (36.545 Zeilen), davon 130 über `Components.register`/`Windows.register` (`components/components.js`, `windows.js`); 9 eigene `.js` (u. a. `window/index.js`, 1.375 Zeilen – NUI-Nachrichten → `callComponent`) |
| Styles | 143 Dateien mit `<style scoped>` (406 Blöcke, meist `src="…"`), 3 Dateien mit `@import` im Style (11×, u. a. `Window.vue` lädt bootstrap/fontawesome/core **global** über `@import` im scoped-Block) |
| Design Neu/Alt | `scripts/gen-ui-theme.mjs` erzeugt `style/theme/gen/**` und fügt `<style … src="…/theme/gen/…">` in Komponenten ein; `body.theme-new` (ADR-029) |
| Bibliotheken mit Vue-2-Bindung | `vue-onsenui` 2.7.2 + `onsenui` 2.12.9 (per `Vue.use` registriert, **0** `<v-ons-*>`-Verwendungen), `vue-dragscroll` 3.0.1 (Direktive `v-dragscroll`, 33× in 20 Dateien), `vue-class-component` 7.2.5 (installiert, **nicht importiert**) |
| Sonstiges | `externalJS/mp-shim.js` (esbuild-Bündel aus `src/ui-bridge`), `howler.min.js`; Font Awesome 5 lokal |

## 3. Verwendete Vue-2-Features und Breaking Changes (mit Fundstellen)

| Kategorie | Vue 2 im Bestand | Fundstellen | Vue 3 | Aufwand |
|---|---|---:|---|---|
| App-Start | `new Vue({ render }).$mount('#app')` | 1 (`main.js`) | `createApp(App).mount('#app')` | klein |
| Globale API | `Vue.prototype.$money/$phoneCallable/$callPhone/$theme` | 4 (`main.js`) | `app.config.globalProperties` | klein |
| | `Vue.component(...)` | 4 (`main.js`, `App.vue`) | `app.component(...)` | klein |
| | `Vue.use(VueOnsen)` | 1 (`App.vue`) | entfällt oder vue-onsenui 3 (siehe 4.) | Entscheidung |
| | `Vue.observable` | 1 (`main.js`, Theme-Zustand) | `reactive()` | klein |
| | `Vue.config.errorHandler`, `productionTip` | 2 (`main.js`) | `app.config.errorHandler`; `productionTip` entfällt | klein |
| Klassen-Komponente | `export default class App extends Vue` (Getter, ohne Dekorator) | 1 (`App.vue`) | als Options-Objekt (`computed`) neu schreiben | **erledigt (Schritt 0)** |
| Lebenszyklus | `beforeDestroy` | 22 in 21 Dateien | `beforeUnmount` (compat: Warnung) | mechanisch |
| | `destroyed` | 13 in 13 Dateien | `unmounted` | mechanisch |
| | **`Components.register` setzt `component.beforeDestroy`** (Abmelden aus `global.components`) | 1 zentral | muss `beforeUnmount` setzen, sonst bleiben tote Instanzen im Register → `callComponent` trifft ausgehängte Fenster | **erledigt (Schritt 0)**: beide Hooks, idempotent |
| Reaktivität | `this.$set` | 12 in 8 Dateien | direkte Zuweisung (Proxy) | mechanisch |
| | `this.$delete` | 3 in 2 Dateien | `delete obj[key]` | mechanisch |
| | `watch` mit `deep: true` | 1 (`GIFTS.vue`) | Arrays: in Vue 3 nur mit `deep` bei Mutation – prüfen | gering |
| Templates | `v-if` + `v-for` am selben Element | 5 in 3 Dateien (`ClothChange.vue`, `laptopApps/AKTE.vue`, `Inventory.vue` – Schritt 0: die Volltextsuche hatte `Inventory.vue` wegen `>` im Attributwert übersehen) | **Vorrang kehrt sich um** (Vue 3: `v-if` zuerst) → umbauen | **erledigt (Schritt 0)** |
| | `<template v-for>` mit `key` an Kindern | 3 Dateien | `key` an `<template>` | mechanisch |
| | `ref` in `v-for` (`$refs.x` als Array) | 88 `$refs`-Zugriffe in 16 Dateien – Anteil in `v-for` je Datei prüfen | Vue 3 füllt keine Arrays mehr automatisch | prüfen |
| | `this.$el` | 6 in 2 Dateien (`NativeUI.vue`, `window/Smartphone.vue`) | bei mehreren Wurzelknoten Textknoten → Wurzel prüfen | gering |
| | `this.$parent` | 1 (`windows.js` `dismiss` → `Window.show(null)`) | bleibt, aber Elternkette prüfen (Transition) | gering |
| | `v-model` | 249 – nur an `<input>`/`<select>`/`<textarea>`, **0** an Komponenten | unverändert | – |
| Übergänge | `<transition>` | 3 Dateien | Klasse `*-enter` → `*-enter-from`: 1 Fundstelle (`style/announce.css` `.announce-list-enter`) | klein |
| | `<transition-group tag="div">` | 1 (`Announce.vue`) | `tag` vorhanden → unverändert | – |
| Ereignisse | `$emit` | 43 in 8 Dateien | `emits`-Option ergänzen (sonst fallen Listener als Attribut auf die Wurzel) | **erledigt (Schritt 0)** |
| Scoped CSS | `>>>`/`::v-deep` | 0 (Schritt 0: in `.vue`/`.css` unter `ui/src` keine Fundstelle mehr) | `:deep()` | – |
| | Slots | **0** `<slot>` | Vue-3-Slot-Scope (`-s`) irrelevant | – |
| Nicht verwendet (geprüft, 0) | filters, `$listeners`, `$scopedSlots`, Event-Bus `$on/$off/$once`, `.sync`, `.native`, `slot`/`slot-scope`, KeyCode-Modifier, `functional`, `$children`, `Vue.extend`, Mixins, eigene Direktiven, `inline-template`, `$attrs`/`inheritAttrs` | 0 | – | – |
| Webpack-Eigenheiten (Vite) | `require('@/assets/…')` in Templates/Skripten | 38 in 17 Dateien (37 statisch in 15 `.vue`, 1 dynamisch in `smartphoneApps/wallpapers.js`) | `import`/`new URL(…, import.meta.url)` | statische **erledigt (Schritt 0)**; dynamische offen (5a) |
| | `index.html` mit `<%= BASE_URL %>`/`htmlWebpackPlugin` | 1 | Vite-`index.html` (Modul-Skript, `base: './'`) | klein |
| | `@import` in scoped-Style (`Window.vue` lädt bootstrap/fontawesome/core global) | 11 in 3 Dateien | **Verhalten in Vite prüfen**: Die importierten Dateien müssen unscoped bleiben (sonst fehlen HUD-Symbole) – ggf. in `main.js` global importieren | Verhaltensrisiko |

## 4. Bibliotheken

| Bibliothek | Befund | Vorschlag |
|---|---|---|
| `vue-onsenui`/`onsenui` | registriert, aber kein `<v-ons-*>` in `ui/src`; lädt trotzdem Onsen-JS (Teil von `chunk-vendors`, 0,45 MB) | Vor der Migration klären, ob Onsen-CSS/JS irgendwo indirekt wirkt (Sichtprüfung). Wenn nicht: beim Umstieg weglassen (**Betreiberzustimmung nötig – Entfernen**). Sonst vue-onsenui-Version für Vue 3 prüfen. |
| `vue-dragscroll` | 34 Verwendungen in 19 Dateien (alle `smartphoneApps/`, je lokal `directives: { dragscroll }`) | **Schritt 0 geprüft: die installierte 3.0.1 enthält bereits die Vue-3-Direktive** (`export { directiveNext as dragscrollNext }`, Hooks `mounted`/`updated`/`unmounted`, `node_modules/vue-dragscroll/src/directive-next.js`). In Schritt 2 nur den Import tauschen: `import { dragscrollNext as dragscroll } from 'vue-dragscroll'` – **kein neues Paket, kein eigener Ersatz nötig** |
| `vue-class-component` | installiert (7.2.6), seit Schritt 0 auch nicht mehr genutzt (App.vue war eine Klasse ohne Dekorator) | Deinstallation in Schritt 1 (**Betreiberzustimmung**, Abschnitt 5b) |
| `sass`/`sass-loader` | 0 Nutzung | entfällt mit vue-cli |
| `core-js` + Babel-Preset | Polyfills für „> 1 %, last 2 versions“ | CEF ist ein aktuelles Chromium → Vite-Ziel `chrome103` o. ä.; core-js entfällt |

## 5. Weg (empfohlen: vier Schritte, jeder einzeln lauffähig und prüfbar)

**Schritt 0 – Vorbereitung im Bestand (Vue 2.6, keine sichtbare Änderung) – umgesetzt 14.12.2026, siehe 5a:** `App.vue` als Options-Objekt;
`v-if`/`v-for` am selben Element entflechten (gleiche Wirkung wie Vue-2-Vorrang); `Components.register` so umbauen,
dass es *beide* Hooks (`beforeDestroy` und `beforeUnmount`) bedient; `require(asset)` → `import` (geht auch mit
webpack 4). Jeweils `npm --prefix ui run build`, CSS-Gleichheit über `node ui/build/merge-scoped-css.js` prüfbar.

**Schritt 1 – Vite mit Vue 2.7 (Zwischenschritt, entfernt webpack 4 und OpenSSL-Legacy):** Vue 2.6.14 → 2.7.16
(letzte 2.x, gleiche API; `vue-template-compiler` entfällt), Vite + `@vitejs/plugin-vue2`. Anpassen:
`index.html`, `base: './'`, `build.outDir` wie bisher, Dateinamen-Muster → `scripts/prune-ui-bundles.mjs` (Regex `HASHED`)
und `deploy/server/update.sh` (Dateiprüfung `html/index.html` bleibt), `ui/build/merge-scoped-css.js` als Vite-Plugin
(`generateBundle`) – **der Scope-Hash von plugin-vue2 wird anders berechnet** als von vue-loader 15 → `scope-graph.js`
anpassen; solange nicht angepasst, bleibt die Zusammenführung aus (unbekannte Scopes gelten als verwandt → es wird
nichts verschoben, Aussehen bleibt sicher gleich, CSS wieder ~2,16 MB).
Nutzen schon nach Schritt 1: aktueller Build-Stack, schnellere Builds, Node-Updates unkritisch. Vue selbst bleibt EOL.

**Schritt 2 – Vue 3 mit `@vue/compat` (MODE 2):** `vue@3`, `@vue/compat`, `@vitejs/plugin-vue` (mit
`compilerOptions.compatConfig`). Globale API (Abschnitt 3) umstellen, Bibliotheken (Abschnitt 4). Danach läuft die
Oberfläche im Kompatibilitätsmodus; Compat-Warnungen in der Konsole zeigen die Restarbeiten je Komponente.

**Schritt 3 – Fenster für Fenster auf MODE 3, dann `@vue/compat` entfernen.** Je Gruppe: Warnungen beheben,
`compatConfig: { MODE: 3 }` in der Komponente, Build + Tests + Ingame-Sichtprüfung in **beiden** Designs.

| Reihenfolge | Gruppe | Komponenten (Beispiele) | Grund |
|---|---|---|---|
| 1 | Kern | `main.js`, `App.vue`, `components.js`, `windows.js`, `window/index.js`, `Window.vue`, `hud/Hud.vue` | alles andere hängt daran (`callComponent`, Register) |
| 2 | HUD klein | `Stats`, `RadioIcon`, `Notification`, `Progressbar`, `Announce`, `FunkHud`, `PhoneIsland`, `YesNo` … | dauerhaft sichtbar, wenig Logik – frühe Rückmeldung |
| 3 | Einfache Fenster | `Amount`, `Payment`, `PaymentSelection`, `Eject`, `InformationText`, `Slots`, `XMenu` … | kurz, eigenständig |
| 4 | Große Fenster | `Inventory` (2.108 Z.), `CreateChar`, `ClothShop`/`ClothChange` (`v-if`+`v-for`), `Garage`, `House`, `Tuning` | hohe Nutzung, viele `$refs` |
| 5 | Handy | `window/Smartphone.vue` + 19 Apps (`$el`, gemeinsames `smartphone.css`) | dynamische Komponenten |
| 6 | Laptop | `window/Laptop.vue` + Fraktions-Apps (Unter-Apps STREIFEN/EINSATZ/AKTE …), `hud/Laptop.vue` | verschachtelt, gemeinsame Styles |
| 7 | Rest | `TestChecklist`, `DesignPreview`, `BusinessControl`, Casino … | |

## 5a. Schritt 0 – Umsetzung (14.12.2026)

Status: Code implementiert. Syntax/Build geprüft. Tests erfolgreich. **Nicht ingame getestet** (Sichtprüfung siehe unten).

### Änderungen

| Datei | Änderung | Warum verhaltensgleich |
|---|---|---|
| `ui/src/App.vue` | `class App extends Vue` (ohne `@Component`) → Options-Objekt `{ name: 'App', computed: { designPreview } }`; `Vue.component`/`Vue.use` unverändert | Der Getter lief bisher über den Klassen-Prototyp; `window.location` ändert sich zur Laufzeit nicht, `computed` liefert denselben Wert. **Nebenbefund:** Ohne Dekorator schrieb vue-loader Render-Funktion und Scope-ID der App in die *globalen* `Vue.options`; die beiden Komponenten ohne eigenes `<style scoped>` (`hud/BoomboxAudio.vue`, `laptopApps/LIFEINVADER.vue`) erbten dadurch das Scope-Attribut der App. Die einzige App-Regel ist `body[data-v-…]` – trifft kein von Vue gerendertes Element, also keine sichtbare Wirkung. |
| `ui/src/components/components.js` | `Components.register` meldet in `beforeDestroy` **und** `beforeUnmount` ab (gemeinsame Funktion, nur wenn das Register noch genau diese Instanz enthält); eigene `beforeUnmount` der Komponente wird wie `beforeDestroy` mitgeführt | Vue 2.6 ignoriert die unbekannte Option `beforeUnmount`; Vue 3 ruft nur `beforeUnmount`, `@vue/compat` beide – der zweite Aufruf findet die Instanz nicht mehr und tut nichts. `windows.js` nutzt `Components.register` und ist damit abgedeckt. |
| `ui/src/components/window/ClothChange.vue` (2×) | `<div v-for v-if="cloth…">` → `<template v-for>` + inneres `<div v-if>` | Bedingung hängt am Eintrag; Filter bleibt innerhalb der Schleife wie beim Vue-2-Vorrang. Keine Keys vorhanden (wie bisher). |
| `ui/src/components/window/laptopApps/AKTE.vue` (2×) | `<div v-if="(!)crimeSubmenu" v-for … :key>` → `<template v-if>` außen, `v-for` mit unverändertem `:key` innen | Bedingung hängt nicht am Eintrag → gleiche sichtbare Einträge; nur leere Kommentar-Platzhalter je Eintrag entfallen. |
| `ui/src/components/window/Inventory.vue` (1×) | `v-if="playerData.inventoryItems.length > 0"` + `v-for … :key="item.id"` → `<template v-if>` außen | wie AKTE |
| 15 `.vue` (`hud/DutyID`, `hud/PersonalID`, `hud/LaptopApps/Settings`, `window/Atm`, `CharacterClothMenu`, `CreateCompany`, `Fractionbank`, `Lifeinvader`, `Login`, `Roulette`, `Shoprob`, `smartphoneApps/history`, `Taxi`, `Tuning`, `Wedding`) | 37× `:src="require('@/assets/…')"` → statisches `src="@/assets/…"` (bzw. `../../assets/…` in `Wedding.vue`) | vue-loader 15 übersetzt statische Asset-URLs mit `@`/`.` (transformAssetUrls) in genau denselben `require()`-Aufruf; `@vitejs/plugin-vue(2)` übersetzt dieselbe Schreibweise in einen `import` – damit ist die Stelle für Schritt 1 schon fertig und braucht keine `data`-Felder. Geprüft: dieselben 31 Asset-Verweise (Dateinamen/Data-URIs) im Bundle vor und nach. |
| `window/finance/FinancePanel.vue`, `laptopApps/AKTE`, `EINSATZ`, `KENNZEICHEN`, `NOTIFICATION`, `RUNDMELDUNG`, `STREIFEN`, `SuspendDialog` | `emits: [...]` mit allen per `$emit('…')` ausgelösten Ereignissen (alle wörtlich, keine dynamischen Namen) | Vue 2.6 wertet `emits` nicht aus. In Vue 3 verhindert die Deklaration, dass Listener dieser Ereignisse zusätzlich als DOM-Listener auf dem Wurzelelement landen – also genau das Vue-2-Verhalten. (`NOTIFICATION.vue` wird derzeit nirgends eingebunden und ist nicht im Bundle.) |
| `tests/client/ui-components.test.ts` | neuer Block „Vue-3-Vorbereitung (Schritt 0)“: kein `v-if`/`v-else-if` + `v-for` am selben Element (Tag-Parser, versteht `>` in Attributwerten, prüft sich am früheren Inventory-Fall selbst), `Components.register` bedient beide Hooks (Laufzeittest: Abmelden über jeden Hook, doppelter Aufruf harmlos, neue Instanz gleichen Namens bleibt, eigene Hooks je einmal), `App.vue` ohne Klassen-Komponente, keine statischen `require()` von Assets mehr | – |

### Prüfungen

- `node scripts/gen-ui-theme.mjs` + `--check`: Theme aktuell (93 Dateien, 1310 Regeln), nichts neu geschrieben.
- `npm --prefix ui run build`: erfolgreich (dieselben 3 Größenwarnungen wie vorher). Vor der Änderung wurde neu gebaut
  (Ausgabe identisch zum eingecheckten Stand: `app.2c48c5be.css`, `app.aeea60d3.js`, `chunk-vendors.3922a732.js`).
- CSS-Gleichheit: `css/app.*.css` vorher/nachher je 1.835.685 Bytes; nach Ersetzen aller `data-v-xxxxxxxx` durch einen
  Platzhalter **byte-gleich**; die Zuordnung alte → neue Scope-IDs ist über alle 16.317 Vorkommen eindeutig (bijektiv,
  139 Scopes, 24 geänderte Hashes = geänderte Quelldateien, da vue-loader den Quelltext in den Hash nimmt).
  MergeScopedCss: unverändert „3587 Kopien in 683 Regeln zusammengeführt“.
- JS: `app.*.js` 1.333.241 → 1.335.229 Bytes (+1.988: `emits`-Listen, zweiter Hook, `computed`), `chunk-vendors` unverändert (gleicher Hash).
- `npx vitest run tests/client/ui-components.test.ts`: 5/5. Gesamtlauf `npm run verify`: siehe Bericht dieses Tages.

### Ingame-Sichtprüfung (offen, Betreiber/Tester; beide Designs Alt/Neu)

Kleidungswechsel (`ClothChange`: Kategorie wählen, Suche) zeigt dieselben Einträge; Laptop-Akte → Tatbestände
(Kategorien ↔ Unterpunkte, „Zurück“); Inventar mit und ohne Gegenstände; Bilder in Ausweis/Dienstausweis, ATM, Login-Logo,
Laptop-Einstellungen (Hintergründe), Handy-Anrufliste, Taxi, Tuning, Hochzeit; Fenster schließen und gleich wieder
öffnen (Register-Abmeldung), Handy schnell zu/auf; Design-Vorschau (`?design=1`) unverändert.

### Verbleibende Punkte je Datei (nicht in Schritt 0 umstellbar, ohne Vue-2-Verhalten zu ändern)

| Datei(en) | Punkt | Schritt |
|---|---|---|
| `smartphoneApps/wallpapers.js` | **dynamisches** `require('@/assets/window/Smartphone/bg/' + f)` (webpack-Kontext). Vite kennt kein `require`: Ersatz durch 6 statische `import`s (Dateiliste steht fest, Reihenfolge = Server-`WALLPAPER_COUNT`) – empfohlen, da gleiche gehashte URLs; `import.meta.glob` nur nötig, wenn die Liste dynamisch werden soll | 1 |
| 21 Dateien mit `beforeDestroy` (22×), 13 mit `destroyed` | in Vue 2.6 nicht umbenennbar (`beforeUnmount`/`unmounted` liefen dort nicht) | 3 (compat warnt) |
| `hud/Stats.vue` | **Befund:** eigener Hook heißt bereits `beforeUnmount` → läuft in Vue 2.6 nie; die beiden Intervalle (`timerInterval`, `dateInterval`) würden beim Aushängen nicht gestoppt. Praktisch ohne Folge, weil `Stats` nie aus `Hud.huds` entfernt wird (Client nutzt nur `setVisible`). Mit Vue 3 korrekt; nicht geändert (Betreiberentscheidung, ob vorher als `beforeDestroy` ergänzt werden soll) | 2/3 |
| 8 Dateien, 12× `$set`, 2 Dateien 3× `$delete` | bleiben (Ersatz würde in Vue 2 Reaktivität verlieren) | 3 |
| `laptopApps/SPECIAL.vue`, `RightsPanel.vue`, `TestChecklist.vue` | `<template v-for>` mit `key` an den Kindern – Vue 2 verbietet `key` an `<template>` | 3 |
| `hud/Notification.vue` (`ref="cardRef"` in `v-for`, nutzt `$refs.cardRef` als Array), `window/CommandHelp.vue` (`:ref="'group_' + g.name"` in `v-for`, Vue 2 liefert Array) | Vue 3 füllt keine Arrays – Funktions-`ref` nötig (in 2.6 nicht verfügbar). Weitere `$refs` in `v-for` je Gruppe prüfen | 3 |
| `window/NativeUI.vue`, `window/Smartphone.vue` | `this.$el` – Wurzel prüfen | 3 |
| `style/announce.css` | `.announce-list-enter` → zusätzlich `.announce-list-enter-from` (würde jetzt CSS-Ausgabe ändern) | 2 |
| `main.js`, `App.vue` | globale API (`new Vue`, `Vue.prototype`, `Vue.observable`, `Vue.component`, `Vue.use(VueOnsen)`, `Vue.config`) | 2 |
| 19 `smartphoneApps/*.vue` | Import `dragscroll` → `dragscrollNext as dragscroll` (gleiches Paket) | 2 |
| Eltern mit `@ereignis` an Kindkomponenten | Listener auf Ereignisse, die das Kind **nicht** auslöst, würden in Vue 3 als DOM-Listener auf dessen Wurzel landen (heute wirkungslos). Mit compat-Warnungen in Schritt 2 prüfen | 2 |
| `Window.vue` u. a. | `@import` im scoped-Style (Vite-Verhalten, Abschnitt 9) | 1 |
| `public/index.html` | `<%= BASE_URL %>`/htmlWebpackPlugin → Vite-`index.html` | 1 |
| geprüft, **0 Fundstellen** | Template-Filter (Pipe-Syntax in `{{ }}`), `.native`, `$listeners`, `$attrs`/`inheritAttrs`, `$scopedSlots`, `slot-scope`, `.sync`, KeyCode-Modifier (`@keyup.13`), `>>>`/`::v-deep` | – |

## 5b. Paketliste für Schritt 1 und 2 (zur Download-Freigabe durch den Betreiber)

Nichts davon ist installiert. Versionen nach Stand des Wissens (Ende 2026 ggf. neuere Patch-Stände); **vor der Freigabe**
Version, Lizenz und Größe mit `npm view <paket>@<version> version license dist.unpackedSize dependencies` bestätigen
(reine Registry-Abfrage, kein Download). Größen sind Größenordnungen aus Erfahrung, **nicht gemessen**. Alle Pakete
dieser Liste stehen unter MIT, sofern nicht anders vermerkt.

**Schritt 1 – Vite + Vue 2.7** (`ui/package.json`)

| Paket | Version (Vorschlag) | Art | Lizenz | Größenordnung | Hinweis |
|---|---|---|---|---|---|
| `vue` | `2.7.16` (exakt, letzte 2.x) | ersetzt 2.6.14 | MIT | einige MB (enthält `compiler-sfc`) | gleiche API; zieht `@vue/compiler-sfc@2.7.16` und `csstype` nach |
| `vite` | `^6.3` | neu (dev) | MIT | ~3 MB + `esbuild` (plattformspezifisches Binärpaket `@esbuild/win32-x64` bzw. `linux-x64`, ~10 MB) + `rollup` (mit Binärpaket `@rollup/rollup-*`, einige MB) | Vite 6 statt 7, weil `@vitejs/plugin-vue2` laut Peer-Angaben bis Vite 6 reicht; Node: lokal 20.19.6, VPS ≥ 22 – beides passend. Weitere Abhängigkeiten u. a. `postcss` (bereits 8.5.x vorhanden), `picomatch`/`tinyglobby`/`fdir`, `source-map-js` (BSD-3-Clause) |
| `@vitejs/plugin-vue2` | `^2.3` | neu (dev) | MIT | klein (< 100 KB) | Peer: `vue ^2.7`, `vite` bis 6 |
| entfällt (**Betreiberzustimmung – Entfernen**) | | | | | `vue-template-compiler`, `@vue/cli-service`, `@vue/cli-plugin-babel`, `vue-loader`, `webpack` (+ `overrides`), `cache-loader`, `babel.config.js`, `sass`/`sass-loader` (0 Nutzung), `vue-class-component` (0 Nutzung), ggf. `core-js` (Vite-Ziel `chrome…`) und `cross-env` (nur für `--openssl-legacy-provider` nötig) |

Folgearbeit Schritt 1 (kein Paket): `ui/build/merge-scoped-css.js` lädt `hash-sum` heute aus `vue-loader` – ohne
`vue-loader` schlägt das Laden fehl und der Build läuft wie vorgesehen **ohne** Zusammenführung weiter (CSS ~2,16 MB statt
1,84 MB, Aussehen gleich), bis der Scope-Hash von plugin-vue2 in `scope-graph.js` nachgebildet ist.

**Schritt 2 – Vue 3 mit `@vue/compat`**

| Paket | Version (Vorschlag) | Art | Lizenz | Größenordnung | Hinweis |
|---|---|---|---|---|---|
| `vue` | `^3.5` (exakt dieselbe Version wie `@vue/compat`) | ersetzt 2.7.16 | MIT | einige MB inkl. `@vue/compiler-*`, `@vue/runtime-*`, `@vue/reactivity`, `@vue/shared` | |
| `@vue/compat` | exakt = `vue` (z. B. `3.5.x`) | neu, **vorübergehend** (Schritt 4 entfernt) | MIT | ~1–2 MB | Alias `vue → @vue/compat` in `vite.config`, `compilerOptions.compatConfig: { MODE: 2 }` |
| `@vitejs/plugin-vue` | `^5.2` (für Vite 6) | ersetzt `@vitejs/plugin-vue2` | MIT | klein | ab Vite 7 `^6` |
| `vue-dragscroll` | **bleibt 3.0.1** | – | MIT | – | enthält `dragscrollNext` (Vue 3) – **kein Ersatzpaket nötig** |
| `vue-onsenui` / `onsenui` | – | Entscheidung | vue-onsenui: Lizenzfeld fehlt im Lock, onsenui: Apache-2.0 | – | 0 `<v-ons-*>`; Empfehlung: beim Umstieg nicht mehr registrieren (**Betreiberzustimmung – Entfernen**, nach Sichtprüfung, ob Onsen-CSS/JS indirekt wirkt) |


## 6. Theme-Generator und CSS-Nachbearbeitung

- `scripts/gen-ui-theme.mjs` arbeitet auf CSS-Quellen und fügt `<style … src>`-Zeilen ein – unabhängig von der
  Vue-Version. `@vitejs/plugin-vue(2)` unterstützt `<style scoped src>`; die Spezifitätsannahme
  (`body.theme-new .x[data-v-…]` schlägt `.x[data-v-…]`) gilt unverändert, weil auch der Vue-3-Compiler das
  Scope-Attribut an den letzten Teilselektor hängt. `--check` bleibt Pflicht in `verify`.
- `ui/build/merge-scoped-css.js`: Die Gleichheitsprüfung (Atome, Kaskadenreihenfolge) ist versionsunabhängig. Neu zu
  belegen sind (a) der Scope-Hash je Datei und (b) die Scope-Vererbung der Vue-3-Laufzeit (`setScopeId`: Wurzel-Kette
  über `subTree`, Slot-Scopes mit Endung `-s`). Bis das belegt ist: Plugin aus, Ausgabe unverändert.

## 7. Tests

Bestehend und weiter Pflicht: `tests/client/ui-components.test.ts` (Register-Namen, `callComponent`-Ziele, liest
`Components.register({ name })` statisch – Muster beibehalten), `tests/client/ui-runtime-coverage.test.ts`,
`scripts/ui-coverage.mjs`, `tests/client/walk-windows.test.ts`, `checklist-view`, `funk-hud`, `tests/laptop-ui-static.test.ts`,
`tests/ui-theme.test.ts` (Generator), `tests/prune-ui-bundles.test.ts` (neues Dateinamen-Muster!),
`tests/client/ui-css-merge.test.ts`, `tests/client/ui-icons.test.ts`.
Seit Schritt 0 (im selben Testfile, Block „Vue-3-Vorbereitung“): kein `v-if`+`v-for` am selben Element, `Components.register` bedient `beforeDestroy` und `beforeUnmount`, `App.vue` ohne Klassen-Komponente, keine statischen Asset-`require()`.
Neu je Schritt: Build-Test (`vite build` ohne Warnungen der Kategorie „compat“ ab Schritt 3 je migrierter Gruppe),
statischer Test „kein `beforeDestroy`/`destroyed`/`$set`/`$delete` mehr“ für MODE-3-Komponenten. Ein Render-Test mit
`@vue/test-utils` wäre wertvoll, ist aber eine neue Abhängigkeit (Betreiberentscheidung).
Ingame (nicht automatisierbar): je Gruppe alle Fenster in Alt und Neu öffnen, Eingaben, Schließen/Neu-Öffnen
(Register-Abmeldung!), Handy/Laptop-Apps wechseln.

## 8. Aufwandsschätzung

| Schritt | Inhalt | Personentage |
|---|---|---:|
| 0 | Vorbereitung im Bestand | 1 |
| 1 | Vue 2.7 + Vite + plugin-vue2, Assets, index.html, Prune/Deploy, CSS-Plugin | 2–3 |
| 2 | Vue 3 + compat, globale API, Bibliotheken | 2–3 |
| 3 | 145 Komponenten in 7 Gruppen auf MODE 3 (überwiegend mechanisch) | 4–6 |
| 3b | Ingame-Sichtprüfung beider Designs je Gruppe (Betreiber/Tester) | 2–3 |
| 4 | compat entfernen, Aufräumen, Doku | 1 |
| | **Summe** | **12–17** |

## 9. Risiken

| Risiko | Folge | Gegenmaßnahme |
|---|---|---|
| `Components.register` hängt an `beforeDestroy` | Fenster bleiben nach Schließen im Register, Server-Aufrufe landen in toten Instanzen | in Schritt 0 auf beide Hooks umstellen, Test in `ui-components.test.ts` |
| `v-if`/`v-for`-Vorrang | Listen zeigen andere Einträge (Kleidungswechsel, Akten) | Schritt 0 entflechten, Sichtprüfung |
| `@import` in scoped-Style unter Vite | bootstrap/Font Awesome würden scoped → Symbole/Layout im HUD fehlen | CSS-Vergleich vor/nach (Skript in `ui/build/merge-scoped-css.js` erweitern), notfalls globale Imports in `main.js` |
| Scope-Hash/-Vererbung anders | CSS-Zusammenführung nicht mehr beweisbar | Plugin aus, bis neu belegt (Aussehen bleibt gleich, nur größer) |
| Bibliotheken (Onsen, dragscroll) | Verhalten weicht ab | Ersatz klein halten; Entfernen nur mit Zustimmung |
| CEF-Version des Spielerclients | Vite-Ausgabe nutzt neuere JS-Syntax | Ziel `build.target` passend zur FiveM-CEF-Version setzen und ingame prüfen |
| Großer Diff über 145 Dateien | schwer prüfbar | Schritt für Schritt, Zwischenstände je Gruppe, compat als Sicherheitsnetz |

## 10. ADR-Entwurf (für `docs/phase2/DECISIONS.md` – noch NICHT eingetragen)

> ## ADR-0xx · NUI: Vue 3 + Vite, schrittweise über Vue 2.7 und @vue/compat (Entwurf 14.12.2026)
> - Vue 2.6 ist EOL, vue-cli 4/webpack 4 brauchen `--openssl-legacy-provider`. Ein Neuschreiben (React/Svelte) wäre ein
>   Bruch mit ADR-006/ADR-029 und ein Funktionsrisiko; Vue 3 ist der kleinste gleichwertige Schritt.
> - Reihenfolge: (0) Vorbereitung im Bestand ohne sichtbare Änderung, (1) Vue 2.7 + Vite + plugin-vue2 als lauffähiger
>   Zwischenstand, (2) Vue 3 mit `@vue/compat`, (3) Fenster für Fenster auf Vue-3-Verhalten, danach compat entfernen.
>   Jeder Schritt ist einzeln baubar, getestet und ingame in beiden Designs geprüft.
> - Der Theme-Generator (ADR-029) bleibt unverändert; die CSS-Zusammenführung (Gesamtprüfung 13.12.2026) wird erst
>   wieder eingeschaltet, wenn Scope-Hash und Scope-Vererbung für Vue 3 belegt sind.
> - Keine Funktionen fallen weg; nicht genutzte Bibliotheken (vue-onsenui, vue-class-component, sass) entfallen nur mit
>   Zustimmung des Betreibers. TypeScript in der UI ist ein eigener, späterer Schritt.
