<template>
  <div class="design-preview" :class="{ 'design-preview--window': !!w }">
    <!-- Phase 4: Fenster-Vorschau für das neue Design (nur localhost bzw. ?design=1, nie im Spiel) -->
    <div class="design-preview__bar">
      <select v-model="selected" @change="go()">
        <option value="">– Startseite (HUD) –</option>
        <option v-for="n in names" :key="n" :value="n">{{ n }}</option>
      </select>
      <button :class="{ on: theme === 'old' }" @click="setTheme('old')">Alt</button>
      <button :class="{ on: theme === 'new' }" @click="setTheme('new')">Neu</button>
      <span class="design-preview__hint">Beispieldaten aus den Server-Tests (ui/src/preview/fixtures.json)</span>
    </div>
    <template v-if="w">
      <Window />
      <Hud />
    </template>
    <div v-else class="design-preview__hud">
      <Announce :preview="true" />
      <Notification :preview="true" />
      <XMenu />
      <UpdateNotice :preview="true" />
    </div>
  </div>
</template>

<script>
import Announce from "./hud/Announce.vue";
import Notification from "./hud/Notification.vue";
import XMenu from "./window/XMenu.vue";
import UpdateNotice from "./hud/UpdateNotice.vue";
import fixtures from "../preview/fixtures.json";

const params = new URLSearchParams(window.location.search);

export default {
  name: "DesignPreview",
  components: { Announce, Notification, XMenu, UpdateNotice },
  data() {
    return {
      w: params.get("w") || "",
      selected: params.get("w") || "",
      theme: params.get("theme") === "new" ? "new" : "old",
      names: Object.keys(fixtures).sort(),
    };
  },
  methods: {
    url(w, theme) {
      const q = new URLSearchParams({ design: "1", theme });
      if (w) q.set("w", w);
      return "?" + q.toString();
    },
    go() { window.location.search = this.url(this.selected, this.theme); },
    setTheme(t) { window.location.search = this.url(this.w, t); },
  },
  mounted() {
    window.uiTheme.set(this.theme, this.theme);
    if (!this.w) return;
    const f = fixtures[this.w] || { kind: "window", data: null };
    // Fensterregister ist nach dem Mount von <Window>/<Hud> befüllt
    this.$nextTick(() => {
      const reg = window.components || {};
      if (f.kind === "hud") reg.Hud && reg.Hud.show(this.w, f.data || undefined);
      else reg.Windows && reg.Windows.show(this.w, f.data || undefined);
    });
  },
};
</script>

<style scoped>
.design-preview {
  min-height: 100vh;
  background: linear-gradient(135deg, #3b4a5a 0%, #6f7f8f 55%, #2e3a46 100%);
  position: relative;
}
.design-preview__bar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 6px 10px;
  background: rgba(0, 0, 0, 0.6);
  color: #8ab4f8;
  font-size: 12px;
  z-index: 99999;
}
.design-preview__bar button { background: #333; color: #ddd; border: 1px solid #555; border-radius: 4px; padding: 2px 10px; }
.design-preview__bar button.on { background: #1a73e8; color: #fff; }
.design-preview__hint { opacity: 0.6; margin-left: auto; }
.design-preview__hud {
  position: absolute;
  inset: 0;
}
</style>
