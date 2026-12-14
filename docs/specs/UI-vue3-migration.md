# UI – Migration Vue 2 → Vue 3 (Spezifikation, NICHT umgesetzt)

Stand 14.12.2026 (Gesamtprüfung 13.12.2026, Architektur-Fund S2 in `docs/reviews/2026-12-14-architektur.md`).
Dieses Dokument plant die Migration; es wurde **nichts migriert**. Zahlen per Volltextsuche in `ui/src` ermittelt
(ohne `externalJS/`), Stand dieses Tages.

Status: Code analysiert. Plan erstellt. Keine Umsetzung, keine Tests der Migration.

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
| Klassen-Komponente | `export default class App extends Vue` (Getter, ohne Dekorator) | 1 (`App.vue`) | als Options-Objekt (`computed`) neu schreiben | klein |
| Lebenszyklus | `beforeDestroy` | 22 in 21 Dateien | `beforeUnmount` (compat: Warnung) | mechanisch |
| | `destroyed` | 13 in 13 Dateien | `unmounted` | mechanisch |
| | **`Components.register` setzt `component.beforeDestroy`** (Abmelden aus `global.components`) | 1 zentral | muss `beforeUnmount` setzen, sonst bleiben tote Instanzen im Register → `callComponent` trifft ausgehängte Fenster | **kritisch** |
| Reaktivität | `this.$set` | 12 in 8 Dateien | direkte Zuweisung (Proxy) | mechanisch |
| | `this.$delete` | 3 in 2 Dateien | `delete obj[key]` | mechanisch |
| | `watch` mit `deep: true` | 1 (`GIFTS.vue`) | Arrays: in Vue 3 nur mit `deep` bei Mutation – prüfen | gering |
| Templates | `v-if` + `v-for` am selben Element | 4 in 2 Dateien (`ClothChange.vue`, `laptopApps/AKTE.vue`) | **Vorrang kehrt sich um** (Vue 3: `v-if` zuerst) → umbauen | Verhaltensrisiko |
| | `<template v-for>` mit `key` an Kindern | 3 Dateien | `key` an `<template>` | mechanisch |
| | `ref` in `v-for` (`$refs.x` als Array) | 88 `$refs`-Zugriffe in 16 Dateien – Anteil in `v-for` je Datei prüfen | Vue 3 füllt keine Arrays mehr automatisch | prüfen |
| | `this.$el` | 6 in 2 Dateien (`NativeUI.vue`, `window/Smartphone.vue`) | bei mehreren Wurzelknoten Textknoten → Wurzel prüfen | gering |
| | `this.$parent` | 1 (`windows.js` `dismiss` → `Window.show(null)`) | bleibt, aber Elternkette prüfen (Transition) | gering |
| | `v-model` | 249 – nur an `<input>`/`<select>`/`<textarea>`, **0** an Komponenten | unverändert | – |
| Übergänge | `<transition>` | 3 Dateien | Klasse `*-enter` → `*-enter-from`: 1 Fundstelle (`style/announce.css` `.announce-list-enter`) | klein |
| | `<transition-group tag="div">` | 1 (`Announce.vue`) | `tag` vorhanden → unverändert | – |
| Ereignisse | `$emit` | 43 in 8 Dateien | `emits`-Option ergänzen (sonst fallen Listener als Attribut auf die Wurzel) | mechanisch |
| Scoped CSS | `>>>`/`::v-deep` | 2 | `:deep()` | klein |
| | Slots | **0** `<slot>` | Vue-3-Slot-Scope (`-s`) irrelevant | – |
| Nicht verwendet (geprüft, 0) | filters, `$listeners`, `$scopedSlots`, Event-Bus `$on/$off/$once`, `.sync`, `.native`, `slot`/`slot-scope`, KeyCode-Modifier, `functional`, `$children`, `Vue.extend`, Mixins, eigene Direktiven, `inline-template`, `$attrs`/`inheritAttrs` | 0 | – | – |
| Webpack-Eigenheiten (Vite) | `require('@/assets/…')` in Templates/Skripten | 38 in 17 Dateien | `import`/`new URL(…, import.meta.url)` | mechanisch |
| | `index.html` mit `<%= BASE_URL %>`/`htmlWebpackPlugin` | 1 | Vite-`index.html` (Modul-Skript, `base: './'`) | klein |
| | `@import` in scoped-Style (`Window.vue` lädt bootstrap/fontawesome/core global) | 11 in 3 Dateien | **Verhalten in Vite prüfen**: Die importierten Dateien müssen unscoped bleiben (sonst fehlen HUD-Symbole) – ggf. in `main.js` global importieren | Verhaltensrisiko |

## 4. Bibliotheken

| Bibliothek | Befund | Vorschlag |
|---|---|---|
| `vue-onsenui`/`onsenui` | registriert, aber kein `<v-ons-*>` in `ui/src`; lädt trotzdem Onsen-JS (Teil von `chunk-vendors`, 0,45 MB) | Vor der Migration klären, ob Onsen-CSS/JS irgendwo indirekt wirkt (Sichtprüfung). Wenn nicht: beim Umstieg weglassen (**Betreiberzustimmung nötig – Entfernen**). Sonst vue-onsenui-Version für Vue 3 prüfen. |
| `vue-dragscroll` | 33 Verwendungen in 20 Dateien | Vue-3-fähige Hauptversion prüfen (Direktiven-Hooks heißen in Vue 3 anders); notfalls kleine eigene Direktive (gleiches Verhalten, keine neue Abhängigkeit) |
| `vue-class-component` | installiert, nicht importiert | entfällt nach Umbau von `App.vue` |
| `sass`/`sass-loader` | 0 Nutzung | entfällt mit vue-cli |
| `core-js` + Babel-Preset | Polyfills für „> 1 %, last 2 versions“ | CEF ist ein aktuelles Chromium → Vite-Ziel `chrome103` o. ä.; core-js entfällt |

## 5. Weg (empfohlen: vier Schritte, jeder einzeln lauffähig und prüfbar)

**Schritt 0 – Vorbereitung im Bestand (Vue 2.6, keine sichtbare Änderung):** `App.vue` als Options-Objekt;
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
