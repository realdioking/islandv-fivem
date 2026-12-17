<template>
  <footer class="footer">
    <div class="container cols">
      <div class="about">
        <RouterLink to="/" class="brand"><img src="/logo.png" alt="" width="32" height="32" /><span>Island<b>V</b> Roleplay</span></RouterLink>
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
.footer { background: var(--bg-2); border-top: 1px solid var(--border); padding: 3.5rem 0 1.5rem; }
.cols { display: grid; grid-template-columns: 2fr repeat(3, 1fr); gap: 2rem; }
@media (max-width: 760px) { .cols { grid-template-columns: 1fr 1fr; } .about { grid-column: 1 / -1; } }
.brand { display: flex; align-items: center; gap: 0.55rem; color: #fff; font-weight: 700; }
.brand b { color: var(--accent-light); }
h4 { margin: 0 0 0.8rem; color: #fff; font-size: 0.95rem; text-transform: uppercase; letter-spacing: 0.05em; }
.cols a, .cols span { display: block; margin-bottom: 0.45rem; font-size: 0.93rem; }
.cols a { color: var(--text-2); }
.cols a:hover { color: #fff; }
.legal { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem; border-top: 1px solid var(--border); margin-top: 2.5rem; padding-top: 1.2rem; color: var(--text-3); font-size: 0.82rem; }
</style>
