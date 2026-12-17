<template>
  <header class="header" :class="{ solid: scrolled || route.path !== '/' || open }">
    <div class="container bar">
      <RouterLink to="/" class="brand" aria-label="IslandV – Startseite" @click="open = false">
        <img src="/logo-v.png" alt="" width="44" height="44" />
      </RouterLink>
      <button class="burger" :aria-expanded="open" aria-label="Menü" @click="open = !open"><span /><span /><span /></button>
      <nav :class="{ open }" @click="open = false">
        <RouterLink to="/#ueber">Über uns</RouterLink>
        <RouterLink to="/#features">Features</RouterLink>
        <RouterLink to="/#rollen">Rollen</RouterLink>
        <RouterLink to="/#faq">FAQ</RouterLink>
        <RouterLink to="/#mitmachen">Mitmachen</RouterLink>
        <RouterLink to="/regelwerk" class="pg">Regelwerk</RouterLink>
        <RouterLink to="/team" class="pg">Team</RouterLink>
        <RouterLink to="/ucp" class="btn btn-cta btn-sm login mobile-only">Login</RouterLink>
      </nav>
      <RouterLink to="/ucp" class="btn btn-cta btn-sm login desktop-only">Login</RouterLink>
    </div>
    <div class="progress" :style="{ transform: 'scaleX(' + progress + ')' }" aria-hidden="true" />
  </header>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

const route = useRoute();
const open = ref(false);
const scrolled = ref(false);
const progress = ref(0);
const onScroll = () => {
  scrolled.value = window.scrollY > 30;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  progress.value = max > 0 ? Math.min(1, window.scrollY / max) : 0;
};
onMounted(() => {
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
});
onBeforeUnmount(() => window.removeEventListener('scroll', onScroll));
</script>

<style scoped>
.header { position: fixed; inset: 0 0 auto; z-index: 50; border-bottom: 1px solid transparent; transition: background 0.35s, border-color 0.35s, box-shadow 0.35s; animation: drop 0.7s var(--ease) both; }
@keyframes drop { from { transform: translateY(-100%); opacity: 0; } }
.progress { position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; transform-origin: 0 50%; background: var(--accent-bright); }
/* WEBDESIGN2: Leiste wie Forum-Kopfmenü (#1e272e) mit blauer Unterkante wie die Spiel-UI-Fenster */
.header.solid { background: rgba(30, 39, 46, 0.94); backdrop-filter: blur(10px); border-color: #4f6c82; box-shadow: 0 10px 30px -18px rgba(0, 0, 0, 0.8); }
.bar { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; height: 68px; }
.brand { display: flex; align-items: center; justify-self: start; }
.brand img { height: 44px; width: auto; transition: transform 0.4s var(--ease), filter 0.3s; }
.brand:hover img { transform: scale(1.05); }
nav { display: flex; align-items: center; gap: 1.6rem; }
nav a:not(.btn) { position: relative; transition: color 0.2s; color: rgba(255, 255, 255, 0.82); font-size: 0.86rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; text-shadow: 0 1px 0 rgba(0, 0, 0, 0.7); }
nav a:not(.btn):hover, nav a.pg.router-link-active { color: #afc2d0; }
nav a:not(.btn)::after { content: ""; position: absolute; left: 0; right: 0; bottom: -6px; height: 2px; border-radius: 2px; background: var(--accent-bright); transform: scaleX(0); transition: transform 0.3s var(--ease); }
nav a:not(.btn):hover::after, nav a.pg.router-link-active::after { transform: scaleX(1); }
.login { justify-self: end; }
.mobile-only { display: none; }
.burger { display: none; background: none; border: 0; padding: 8px; cursor: pointer; justify-self: end; }
.burger span { display: block; width: 22px; height: 2px; background: #fff; margin: 5px 0; }
@media (max-width: 960px) {
  .bar { grid-template-columns: 1fr auto; }
  .burger { display: block; }
  .desktop-only { display: none; }
  .mobile-only { display: inline-flex; margin-top: 0.9rem; }
  nav { position: absolute; top: 68px; left: 0; right: 0; flex-direction: column; align-items: stretch; gap: 0; background: var(--bg-2); border-bottom: 1px solid var(--border); padding: 0.5rem 1.25rem 1.2rem; display: none; }
  nav.open { display: flex; }
  nav a:not(.btn) { padding: 0.75rem 0; border-bottom: 1px solid var(--border); }
  nav a:not(.btn)::after { display: none; }
  nav.open { animation: rise 0.3s var(--ease) both; }
}
</style>
