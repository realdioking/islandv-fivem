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

document.onselectstart = function () {
    return false;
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