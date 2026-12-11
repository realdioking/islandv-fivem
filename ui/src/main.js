import './externalJS/mp-shim.js' // FiveM-NUI-Brücke: stellt mp.trigger bereit und empfängt Nachrichten des Client-Skripts
import Vue from 'vue'
import App from './App.vue'

Vue.config.productionTip = false

new Vue({
  render: h => h(App),
}).$mount('#app')
