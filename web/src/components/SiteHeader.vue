<template>
  <header>
    <div class="navbar">
      <button class="burger" :aria-expanded="open" aria-label="Menü" @click="open = !open"><span /><span /><span /></button>
      <nav :class="{ open }" @click="open = false">
        <RouterLink to="/" exact-active-class="active">Startseite</RouterLink>
        <RouterLink to="/#regelwerk">Regelwerk</RouterLink>
        <RouterLink to="/#team">Unser Team</RouterLink>
        <RouterLink to="/#guide">Guide</RouterLink>
        <a v-if="site.discordInvite" :href="site.discordInvite" target="_blank" rel="noopener noreferrer">Discord</a>
        <RouterLink to="/ucp" active-class="active">UCP</RouterLink>
        <RouterLink to="/acp" active-class="active">ACP</RouterLink>
      </nav>
    </div>
    <RouterLink to="/" class="logo-head" aria-label="IslandV – Startseite">
      <span class="wordmark">Island</span><img src="/logo.png" alt="V" width="150" height="150" />
    </RouterLink>
    <div class="bar crumbs">
      <span>IslandV Roleplay<template v-if="crumb"> · {{ crumb }}</template></span>
      <span class="status" :class="{ on: server.online }" :title="server.online ? 'Server online' : 'Server offline'">
        <span class="dot" />{{ server.online ? `${server.players} / ${server.maxPlayers} online` : server.loaded ? 'offline' : '…' }}
      </span>
    </div>
  </header>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useServer, useSite } from '../store';

const route = useRoute();
const open = ref(false);
const site = useSite();
const server = useServer();
const crumb = computed(() => ({ '/ucp': 'User Control Panel', '/acp': 'Admin Control Panel' })[route.path] ?? '');
</script>

<style scoped>
.navbar { background: var(--bar); border-radius: var(--radius) var(--radius) 0 0; display: flex; align-items: stretch; min-height: 50px; position: sticky; top: 0; z-index: 20; }
nav { display: flex; align-items: stretch; flex-wrap: wrap; }
nav a { color: rgba(255, 255, 255, 0.85); padding: 0 1.1rem; display: flex; align-items: center; border-right: 1px solid rgba(0, 0, 0, 0.12); text-shadow: 0 1px 1px rgba(0, 0, 0, 0.3); }
nav a:hover, nav a.active { color: #fff; background: rgba(0, 0, 0, 0.1); }
nav a.active { font-weight: 700; }
.logo-head { display: flex; justify-content: center; align-items: flex-end; gap: 0; background: var(--head-panel); margin-top: 10px; padding: 2.2rem 1rem 1.6rem; text-decoration: none; }
.wordmark { font-family: Impact, 'Arial Black', Haettenschweiler, sans-serif; font-size: clamp(3rem, 8vw, 5.6rem); line-height: 0.95; text-transform: uppercase; letter-spacing: 0.02em; color: #f2f4f6; background: linear-gradient(160deg, #ffffff 0%, #d9dee3 40%, #aab3bc 60%, #f5f7f9 100%); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 3px 2px rgba(0, 0, 0, 0.6)); margin-bottom: 0.25rem; }
.logo-head img { width: clamp(80px, 12vw, 150px); height: auto; margin-left: -0.6rem; filter: drop-shadow(0 4px 4px rgba(0, 0, 0, 0.5)); }
.crumbs { margin-top: 10px; font-size: 0.9rem; }
.status { display: inline-flex; align-items: center; gap: 0.45rem; font-size: 0.85rem; }
.dot { width: 9px; height: 9px; border-radius: 50%; background: var(--danger); }
.status.on .dot { background: var(--ok); box-shadow: 0 0 6px var(--ok); }
.burger { display: none; background: none; border: 0; padding: 12px 14px; cursor: pointer; }
.burger span { display: block; width: 22px; height: 2px; background: #fff; margin: 5px 0; }
@media (max-width: 820px) {
  .burger { display: block; }
  .navbar { flex-direction: column; }
  nav { display: none; flex-direction: column; }
  nav.open { display: flex; }
  nav a { padding: 0.75rem 1.1rem; border-right: 0; border-top: 1px solid rgba(0, 0, 0, 0.12); }
}
</style>
