import './externalJS/mp-shim.js' // FiveM-NUI-Brücke: stellt mp.trigger bereit und empfängt Nachrichten des Client-Skripts
import Vue from 'vue'
import App from './App.vue'

Vue.config.productionTip = false

/**
 * Phase 3 – Geld ohne Nachkomma: einheitliche Anzeige in ganzen Dollar mit deutschem Tausenderpunkt (12.500).
 * Kaufmännisch gerundet wie auf dem Server (x,5 von null weg).
 */
Vue.prototype.$money = function (value) {
  const n = Number(value) || 0
  const r = Math.sign(n) * Math.round(Math.round(Math.abs(n) * 100) / 100)
  return (r === 0 ? 0 : r).toLocaleString('de-DE', { maximumFractionDigits: 0 })
}

new Vue({
  render: h => h(App),
}).$mount('#app')
