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
        <template v-if="session.state === 'user'">
          <RouterLink to="/ucp" class="pg mobile-only">UCP</RouterLink>
          <RouterLink v-if="acp" to="/acp" class="pg mobile-only">ACP</RouterLink>
          <a href="#" class="mobile-only" @click.prevent="logout">Abmelden</a>
        </template>
        <RouterLink v-else to="/ucp" class="btn btn-cta btn-sm login mobile-only">Login</RouterLink>
      </nav>
      <!-- WEBHEAD 18.12.2026 (Betreiber): angemeldet statt „Login“ ein Profilbild mit den Anfangsbuchstaben und ein Menü (UCP, ggf. ACP) -->
      <div v-if="session.state === 'user'" ref="acctEl" class="acct desktop-only">
        <button class="avatar" :aria-expanded="menu" aria-haspopup="menu" :title="name" @click="menu = !menu">{{ ini }}</button>
        <Transition name="menu">
          <div v-if="menu" class="menu" role="menu" @click="menu = false">
            <div class="menu-head">
              <span class="avatar sm" aria-hidden="true">{{ ini }}</span>
              <div class="menu-who"><strong>{{ name }}</strong><span>{{ session.me.account.name }} · Account #{{ session.me.account.id }}</span></div>
            </div>
            <RouterLink to="/ucp" role="menuitem"><span class="mi" v-html="ICONS.user" />UCP<small>Charaktere, Werben, Verwarnungen</small></RouterLink>
            <RouterLink v-if="acp" to="/acp" role="menuitem"><span class="mi" v-html="ICONS.shield" />ACP<small>Admin Control Panel</small></RouterLink>
            <button type="button" role="menuitem" class="out" @click="logout"><span class="mi" v-html="ICONS.logout" />Abmelden</button>
          </div>
        </Transition>
      </div>
      <RouterLink v-else to="/ucp" class="btn btn-cta btn-sm login desktop-only">Login</RouterLink>
    </div>
    <div class="progress" :style="{ transform: 'scaleX(' + progress + ')' }" aria-hidden="true" />
  </header>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { postJson } from '../api';
import { ICONS } from '../icons';
import { canAcp, clearSession, displayName, initials, useSession } from '../store';

const route = useRoute();
const router = useRouter();
const open = ref(false);
const session = useSession();
const menu = ref(false);
const acctEl = ref(null);
const name = computed(() => displayName(session.me));
const ini = computed(() => initials(name.value));
const acp = computed(() => canAcp(session.me));
watch(() => route.fullPath, () => (menu.value = false));
const onDocClick = (e) => {
  if (menu.value && acctEl.value && !acctEl.value.contains(e.target)) menu.value = false;
};
const onKey = (e) => {
  if (e.key === 'Escape') menu.value = false;
};
async function logout() {
  menu.value = false;
  try {
    await postJson('/auth/logout');
  } catch {
    /* abgemeldet wird lokal trotzdem */
  }
  clearSession();
  router.push('/');
}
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
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll);
  document.removeEventListener('click', onDocClick);
  document.removeEventListener('keydown', onKey);
});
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
/* WEBHEAD: Profilbild mit Anfangsbuchstaben und Menü */
.acct { justify-self: end; position: relative; }
.avatar { width: 40px; height: 40px; border-radius: 50%; border: 2px solid rgba(175, 194, 208, 0.55); background: var(--bar); color: #fff; font: 700 0.92rem/1 var(--font); letter-spacing: 0.04em; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; text-shadow: 0 1px 0 rgba(0, 0, 0, 0.5); transition: border-color 0.2s, transform 0.2s var(--ease); }
.avatar:hover, .avatar[aria-expanded="true"] { border-color: #afc2d0; transform: translateY(-1px); }
.avatar.sm { width: 38px; height: 38px; flex: none; cursor: default; transform: none; }
.menu { position: absolute; right: 0; top: calc(100% + 12px); width: 270px; background: #1e272e; border: 1px solid #4f6c82; border-radius: var(--radius); box-shadow: 0 18px 40px rgba(0, 0, 0, 0.55); overflow: hidden; z-index: 60; }
.menu::before { content: ""; position: absolute; right: 14px; top: -6px; width: 10px; height: 10px; background: #4f6c82; transform: rotate(45deg); }
.menu-head { position: relative; display: flex; gap: 0.7rem; align-items: center; padding: 0.85rem 1rem; background: #4f6c82 linear-gradient(180deg, transparent, rgba(255, 255, 255, 0.1) 110%); }
.menu-who { display: flex; flex-direction: column; min-width: 0; }
.menu-who strong { color: #fff; font-size: 0.95rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.menu-who span { color: #d5e0e8; font-size: 0.76rem; }
.menu a, .menu .out { display: grid; grid-template-columns: 22px 1fr; column-gap: 0.7rem; align-items: center; width: 100%; padding: 0.7rem 1rem; background: none; border: 0; border-top: 1px solid rgba(175, 194, 208, 0.08); color: #e6ebef; font: 700 0.86rem/1.3 var(--font); text-transform: uppercase; letter-spacing: 0.06em; text-align: left; cursor: pointer; }
.menu a small { grid-column: 2; font-size: 0.74rem; font-weight: 400; text-transform: none; letter-spacing: 0; color: var(--text-3); }
.menu a:hover, .menu .out:hover { background: rgba(79, 108, 130, 0.25); }
.menu .out { color: #e57368; }
.mi { grid-row: span 2; width: 20px; height: 20px; color: #afc2d0; }
.menu .out .mi { grid-row: auto; color: #e57368; }
.mi :deep(svg) { width: 20px; height: 20px; }
.menu-enter-active, .menu-leave-active { transition: opacity 0.16s, transform 0.16s var(--ease); }
.menu-enter-from, .menu-leave-to { opacity: 0; transform: translateY(-6px); }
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
