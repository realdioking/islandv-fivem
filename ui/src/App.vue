<template>
  <div id="app">
    <DesignPreview v-if="designPreview" />
    <template v-else>
      <Window/>
      <Hud/>
    </template>
  </div>
</template>

<script>

/*
 * Kein Markieren von Oberflächentext – CHATKEYS 19.12.2026: außer in Eingabefeldern, sonst gingen dort Strg+A und damit
 * Strg+C nicht (Betreiber: „im chat … strg+a, strg+c und strg+v anwenden können“).
 */
document.onselectstart = function (event) {
    const el = event && event.target
    const node = el && el.nodeType === 3 ? el.parentElement : el
    if (!node) return false
    const tag = (node.tagName || '').toLowerCase()
    return tag === 'input' || tag === 'textarea' || node.isContentEditable === true
}

import Vue from "vue"
import Hud from "./components/hud/Hud.vue"
import Window from "./components/window/Window.vue"
import DesignPreview from "./components/DesignPreview.vue"
import VueOnsen from 'vue-onsenui';

Vue.component("Window", Window)
Vue.component("Hud", Hud)
Vue.component("DesignPreview", DesignPreview)
Vue.use(VueOnsen)

/*
 * Vue-3-Migration Schritt 0 (docs/specs/UI-vue3-migration.md, 14.12.2026): Options-Objekt statt
 * Klassen-Komponente (Unterklasse von Vue). Die Klasse hatte keinen @Component-Dekorator: vue-loader schrieb Render-Funktion und
 * Scope-ID deshalb in die globalen Vue.options, der Getter wirkte über den Prototyp. Gleiche Wirkung jetzt als
 * computed (window.location ändert sich zur Laufzeit nicht). Vue 3 kennt nur Options-Objekte.
 */
export default {
  name: "App",
  computed: {
    designPreview() {
      if (typeof window === 'undefined') return false
      const hasDesignParam = window.location.search.includes('design=1') || window.location.hash === '#design'
      const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      return hasDesignParam || isLocalhost
    },
  },
}
</script>

<style scoped>
  body {
      touch-action: initial !important;
  }
</style>