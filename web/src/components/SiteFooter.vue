<template>
  <footer class="footer">
    <div class="container cols">
      <div class="about">
        <RouterLink to="/" class="brand"><img src="/logo-islandv-small.webp" alt="IslandV Roleplay" width="177" height="80" /></RouterLink>
        <p class="muted">Deutscher GTA-V-Roleplay-Server auf FiveM.</p>
      </div>
      <div>
        <h4>Seiten</h4>
        <RouterLink to="/#ueber">Über uns</RouterLink>
        <RouterLink to="/regelwerk">Regelwerk</RouterLink>
        <RouterLink to="/team">Unser Team</RouterLink>
        <RouterLink to="/#mitmachen">Mitmachen</RouterLink>
      </div>
      <div>
        <h4>Zugänge</h4>
        <RouterLink to="/ucp">User Control Panel</RouterLink>
        <RouterLink to="/acp">Admin Control Panel</RouterLink>
      </div>
      <div>
        <h4>Support</h4>
        <a v-if="site.discordInvite" :href="site.discordInvite" target="_blank" rel="noopener noreferrer">Discord</a>
        <span class="muted">Ingame: /support</span>
      </div>
    </div>
    <div class="container legal">
      <span>© {{ year }} IslandV Roleplay</span>
      <span>Kein offizielles Angebot von Rockstar Games oder Take-Two Interactive.</span>
    </div>
  </footer>
</template>

<script setup>
import { useSite } from '../store';

const site = useSite();
const year = new Date().getFullYear();
</script>

<style scoped>
/* WEBDESIGN2: Fußbereich wie im Forum (#263038, Leiste #1e272e) mit blauer Oberkante */
.footer { background: #263038; border-top: 2px solid #4f6c82; padding: 3.5rem 0 0; }
.cols { display: grid; grid-template-columns: 2fr repeat(3, 1fr); gap: 2rem; }
@media (max-width: 760px) { .cols { grid-template-columns: 1fr 1fr; } .about { grid-column: 1 / -1; } }
.brand { display: inline-block; margin-bottom: 0.6rem; }
.brand img { height: 44px; width: auto; }
h4 { margin: 0 0 0.8rem; color: #afc2d0; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.08em; text-shadow: 0 1px 0 rgba(0, 0, 0, 0.7); padding-bottom: 0.5rem; border-bottom: 2px solid rgba(175, 194, 208, 0.15); }
.cols a, .cols span { display: block; margin-bottom: 0.45rem; font-size: 0.93rem; }
.cols a { color: var(--text-2); }
.cols a:hover { color: #fff; }
.legal { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem; background: #1e272e; box-shadow: 0 0 0 100vmax #1e272e; clip-path: inset(0 -100vmax); margin-top: 2.5rem; padding: 1.1rem 0; color: var(--text-3); font-size: 0.82rem; }
</style>
