<template>
  <header class="header" :class="{ solid: scrolled || route.path !== '/' || open }">
    <div class="container bar">
      <RouterLink to="/" class="brand" @click="open = false">
        <img src="/logo.png" alt="" width="36" height="36" />
        <span>Island<b>V</b></span>
      </RouterLink>
      <button class="burger" :aria-expanded="open" aria-label="Menü" @click="open = !open"><span /><span /><span /></button>
      <nav :class="{ open }" @click="open = false">
        <RouterLink to="/#ueber">Über uns</RouterLink>
        <RouterLink to="/#features">Features</RouterLink>
        <RouterLink to="/#rollen">Rollen</RouterLink>
        <RouterLink to="/#faq">FAQ</RouterLink>
        <RouterLink to="/regelwerk" class="pg">Regelwerk</RouterLink>
        <RouterLink to="/team" class="pg">Unser Team</RouterLink>
        <RouterLink to="/ucp" class="btn btn-primary btn-sm login">UCP</RouterLink>
      </nav>
    </div>
  </header>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

const route = useRoute();
const open = ref(false);
const scrolled = ref(false);
const onScroll = () => (scrolled.value = window.scrollY > 30);
onMounted(() => {
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
});
onBeforeUnmount(() => window.removeEventListener('scroll', onScroll));
</script>

<style scoped>
.header { position: fixed; inset: 0 0 auto; z-index: 50; border-bottom: 1px solid transparent; transition: background 0.2s, border-color 0.2s; }
.header.solid { background: rgba(22, 23, 27, 0.94); backdrop-filter: blur(10px); border-color: var(--border); }
.bar { display: flex; align-items: center; justify-content: space-between; height: 66px; }
.brand { display: flex; align-items: center; gap: 0.55rem; color: #fff; font-weight: 700; font-size: 1.25rem; }
.brand b { color: var(--accent-light); }
nav { display: flex; align-items: center; gap: 1.6rem; }
nav a:not(.btn) { color: var(--text-2); font-size: 0.95rem; }
nav a:not(.btn):hover, nav a.pg.router-link-active { color: #fff; }
.login { margin-left: 0.4rem; }
.burger { display: none; background: none; border: 0; padding: 8px; cursor: pointer; }
.burger span { display: block; width: 22px; height: 2px; background: #fff; margin: 5px 0; }
@media (max-width: 900px) {
  .burger { display: block; }
  nav { position: absolute; top: 66px; left: 0; right: 0; flex-direction: column; align-items: stretch; gap: 0; background: var(--bg-2); border-bottom: 1px solid var(--border); padding: 0.5rem 1.25rem 1.2rem; display: none; }
  nav.open { display: flex; }
  nav a:not(.btn) { padding: 0.7rem 0; border-bottom: 1px solid var(--border); }
  .login { margin: 0.9rem 0 0; }
}
</style>
