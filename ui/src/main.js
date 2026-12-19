import './externalJS/mp-shim.js' // FiveM-NUI-Brücke: stellt mp.trigger bereit und empfängt Nachrichten des Client-Skripts
import Vue from 'vue'
import App from './App.vue'
import PhoneLink from './components/PhoneLink.vue'
import { memberRows } from './components/memberRows.js'
import { THEME_AREAS } from './theme-areas.mjs'
import { itemIconFallback, setGameIcons, useGameIconStore, useIconTheme } from './components/window/inventory/item-icon.js'
import './style/theme/index.css'
import './style/member_rows.css'

Vue.config.productionTip = false

/*
 * OPS 13.12.2026: Fehler in Vue-Komponenten (Render, Watcher, Lifecycle, Event-Handler) zusätzlich gebündelt an den
 * Server melden (window.ivReportError aus der Brücke src/ui-bridge/error-report.ts). Die Konsolenausgabe bleibt.
 */
Vue.config.errorHandler = function (err, vm, info) {
  console.error(err)
  const name = vm && vm.$options ? (vm.$options.name || vm.$options._componentTag || '') : ''
  if (typeof window.ivReportError === 'function') window.ivReportError(`vue ${info || ''}${name ? ' in ' + name : ''}`, err)
}

/**
 * Phase 3 – Geld ohne Nachkomma: einheitliche Anzeige in ganzen Dollar mit deutschem Tausenderpunkt (12.500).
 * Kaufmännisch gerundet wie auf dem Server (x,5 von null weg).
 */
Vue.prototype.$money = function (value) {
  const n = Number(value) || 0
  const r = Math.sign(n) * Math.round(Math.round(Math.abs(n) * 100) / 100)
  return (r === 0 ? 0 : r).toLocaleString('de-DE', { maximumFractionDigits: 0 })
}

/**
 * 13.12.2026 (Betreiberwunsch): Telefonnummer eines Spielers in einer Übersicht anrufen – eine Stelle für alle
 * Oberflächen. Der Client (modules/phone.ts phone_dial) wählt wie die Telefon-App und zeigt die Anrufansicht;
 * Handy, Flugmodus usw. prüft der Server. <phone-link :number="…"> (components/PhoneLink.vue) nutzt beides.
 */
Vue.prototype.$phoneCallable = function (value) {
  const text = String(value == null ? '' : value).trim()
  return /^\d{1,10}$/.test(text) && Number(text) > 0 && Number(text) <= 2147483647
}
Vue.prototype.$callPhone = function (value) {
  if (this.$phoneCallable(value)) mp.trigger('phone_dial', Number(String(value).trim()))
}
Vue.component('phone-link', PhoneLink)
Vue.directive('member-rows', memberRows)

/**
 * Phase 4 – Design Neu/Alt (ADR-029): Der Client ruft uiTheme.set(theme, preference) auf (Server ui/theme.ts).
 * Neu = Klasse `theme-new` am <body>; die neuen Styles in style/theme greifen nur dann, die alten bleiben unverändert.
 */
// UI-ALT 15.12.2026: choice = Spielerwahl in /settings freigegeben (ui.playerChoice); aus → Design-Wahl im Handy ausgeblendet
// UIAREA 16.12.2026: areas = Design je Bereich (Smartphone, Tablet, Funkgerät, HUD; theme-areas.mjs) → Klasse theme-new-<bereich>
const theme = Vue.observable({ current: 'old', preference: 'default', choice: false, areas: Object.fromEntries(Object.keys(THEME_AREAS).map((a) => [a, 'old'])) })
Vue.prototype.$theme = theme
// WAFFEN2 19.12.2026: Waffenbilder aus den GTA-Texturen (client/modules/game-icons.ts → itemGameIcons.set)
useGameIconStore(Vue.observable({ map: {} }))
// ICONALT 19.12.2026: Item-Icons folgen dem Bereich „items“ (Alt = Original-/plastische Bilder, Neu = flaches SVG-Set)
useIconTheme(theme)
// Fehlt ein Item-Bild (z. B. PNG-Original nicht auf dem Server), für alle Fenster zentral auf die nächste Fassung wechseln
document.addEventListener('error', itemIconFallback, true)
window.itemGameIcons = { set: setGameIcons }

window.uiTheme = {
  set(current, preference, choice, areas) {
    theme.current = current === 'new' ? 'new' : 'old'
    theme.preference = ['new', 'old'].includes(preference) ? preference : 'default'
    theme.choice = choice === true
    document.body.classList.toggle('theme-new', theme.current === 'new')
    for (const a of Object.keys(THEME_AREAS)) {
      const v = areas && (areas[a] === 'new' || areas[a] === 'old') ? areas[a] : theme.current
      theme.areas[a] = v
      document.body.classList.toggle('theme-new-' + a, v === 'new')
    }
  },
}

/*
 * Textfeld-Fokus an den Client melden (core/nui.ts ui_textFocus): Mit Handy, Tablet und Funk läuft der Spieler weiter,
 * solange er nicht tippt – sonst kämen die Buchstaben auch im Spiel an.
 */
;(function () {
    let typing = false
    const isText = (el) => !!el && (el.isContentEditable === true || ["input", "textarea", "select"].includes((el.tagName || "").toLowerCase()))
    const update = () => {
        const now = isText(document.activeElement)
        if (now === typing) return
        typing = now
        if (window.mp) mp.trigger("ui_textFocus", now)
    }
    document.addEventListener("focusin", update)
    // nach focusout steht das neue activeElement erst im nächsten Takt fest
    document.addEventListener("focusout", () => setTimeout(update, 0))
})()

/*
 * F6 bei sichtbarem Mauszeiger (Betreiberwunsch 12.12.2026): Mit NUI-Fokus kommt die Taste nicht im Spiel an, der Zeiger
 * ließ sich deshalb nicht mehr ausblenden. Der Client entscheidet (core/nui.ts), ob er die Meldung braucht.
 */
document.addEventListener("keydown", (e) => {
    if (e.key !== "F6" && e.keyCode !== 117) return
    e.preventDefault()
    if (!e.repeat && window.mp) mp.trigger("ui_toggleCursor")
})

new Vue({
  render: h => h(App),
}).$mount('#app')
