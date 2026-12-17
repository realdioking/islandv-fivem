<template>
  <header class="header" :class="{ solid: scrolled || route.path !== '/' }">
    <div class="container bar">
      <RouterLink to="/" class="brand" @click="open = false">
        <img src="/logo.png" alt="" width="36" height="36" />
        <span>Island<b>V</b></span>
      </RouterLink>
      <button class="burger" :aria-expanded="open" aria-label="Menü" @click="open = !open"><span /><span /><span /></button>
      <nav :class="{ open }" @click="open = false">
        <RouterLink to="/#ueber">Über uns</RouterLink>
        <RouterLink to="/#regelwerk">Regelwerk</RouterLink>
        <RouterLink to="/#team">Unser Team</RouterLink>
        <RouterLink to="/#guide">Guide</RouterLink>
        <RouterLink to="/ucp" class="btn btn-ghost">UCP</RouterLink>
        <RouterLink to="/acp" class="btn btn-ghost">ACP</RouterLink>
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
const onScroll = () => (scrolled.value = window.scrollY > 40);
onMounted(() => {
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
});
onBeforeUnmount(() => window.removeEventListener('scroll', onScroll));
</script>

<style scoped>
.header { position: fixed; inset: 0 0 auto; z-index: 50; transition: background 0.2s, border-color 0.2s; border-bottom: 1px solid transparent; }
.header.solid { background: rgba(31, 33, 39, 0.95); backdrop-filter: blur(10px); border-color: var(--border); }
.bar { display: flex; align-items: center; justify-content: space-between; height: 64px; }
.brand { display: flex; align-items: center; gap: 0.6rem; color: var(--text); font-weight: 800; font-size: 1.3rem; text-decoration: none; }
.brand b { color: var(--accent-light); }
nav { display: flex; align-items: center; gap: 1.4rem; }
nav a:not(.btn) { color: var(--text-2); font-weight: 600; font-size: 0.95rem; }
nav a:not(.btn):hover { color: var(--text); text-decoration: none; }
nav .btn { padding: 0.45rem 1rem; }
.burger { display: none; background: none; border: 0; padding: 8px; cursor: pointer; }
.burger span { display: block; width: 22px; height: 2px; background: var(--text); margin: 5px 0; }
@media (max-width: 820px) {
  .burger { display: block; }
  nav { position: absolute; top: 64px; left: 0; right: 0; flex-direction: column; align-items: stretch; gap: 0; background: var(--bg-2); border-bottom: 1px solid var(--border); display: none; padding: 0.5rem 1.25rem 1rem; }
  nav.open { display: flex; }
  nav a { padding: 0.7rem 0; }
  nav .btn { margin-top: 0.5rem; justify-content: center; }
}
</style>
