<template>
  <div class="design-preview">
    <div class="design-preview__hud">
      <Announce :preview="true" />
      <Notification :preview="true" />
      <XMenu />
    </div>
  </div>
</template>

<script>
import Announce from "./hud/Announce.vue";
import Notification from "./hud/Notification.vue";
import XMenu from "./window/XMenu.vue";

export default {
  name: "DesignPreview",
  components: { Announce, Notification, XMenu }
};
</script>

<style scoped>
.design-preview {
  min-height: 100vh;
  background: linear-gradient(135deg, #707070 0%, #707070 100%);
  position: relative;
}
.design-preview__label {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  padding: 0.75rem 1rem;
  background: rgba(0, 0, 0, 0.6);
  color: #8ab4f8;
  font-size: 0.9rem;
  z-index: 9999;
  text-align: center;
}
.design-preview__hud {
  position: relative;
  width: 100%;
  min-height: 100vh;
  padding-top: 2.5rem;
  /* vh-Einheiten wie im Spiel */
  font-size: 16px;
}
</style>
