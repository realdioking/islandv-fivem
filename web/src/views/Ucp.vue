<template>
  <section class="page">
    <div class="container">
      <span class="tag">UCP</span>
      <h1 class="page-title">User Control Panel</h1>

      <p v-if="errorText" class="notice error">{{ errorText }}</p>

      <p v-if="state === 'loading'" class="muted">Lade …</p>

      <div v-else-if="state === 'guest'" class="login">
        <div class="card">
          <h2>Anmelden</h2>
        <p class="muted">Melde dich mit dem Discord-Konto an, das mit deinem IslandV-Account verknüpft ist. Wir lesen nur deinen Discord-Namen und deine ID.</p>
        <a v-if="site.loginAvailable" href="/auth/discord" class="btn btn-discord">Mit Discord anmelden</a>
        <p v-else class="notice">Der Discord-Login ist auf diesem Server noch nicht eingerichtet.</p>
        </div>
      </div>

      <div v-else-if="state === 'user'" class="ucp">
        <div class="card head">
          <img v-if="me.discord.avatar" :src="me.discord.avatar" alt="" width="64" height="64" />
          <div>
            <h2>{{ me.account.name }}</h2>
            <div class="muted">Discord: {{ me.discord.name }} · Account #{{ me.account.id }} · seit {{ date(me.account.registered) }}</div>
            <div class="pills">
              <span v-if="me.account.rank" class="pill rank">{{ me.account.rank }}</span>
              <span v-for="r in me.account.roles" :key="r" class="pill">{{ r }}</span>
              <span class="pill" :class="{ warn: me.account.warns > 0 }">Verwarnungen: {{ me.account.warns }}</span>
            </div>
          </div>
          <div class="actions">
            <RouterLink v-if="me.account.rank" to="/acp" class="btn btn-outline btn-sm">Zum ACP</RouterLink>
            <button class="btn btn-ghost btn-sm" @click="logout">Abmelden</button>
          </div>
        </div>

        <p v-if="me.account.ban" class="notice error">
          Dein Account ist {{ me.account.ban.until ? `gesperrt bis ${dateTime(me.account.ban.until)}` : 'dauerhaft gesperrt' }}. Bei Fragen wende dich an den Support im Discord.
        </p>

        <h2 class="sub">Charaktere <span class="muted small">({{ me.characters.length }} / {{ me.account.maxCharacters }})</span></h2>
        <p v-if="!me.characters.length" class="notice">Du hast noch keinen Charakter – du erstellst ihn beim ersten Verbinden ingame.</p>
        <div class="grid">
          <article v-for="c in me.characters" :key="c.id" class="card char">
            <h3>{{ c.name }}</h3>
            <dl>
              <dt>Level</dt><dd>{{ c.level }}</dd>
              <dt>Bargeld</dt><dd>{{ money(c.cash) }}</dd>
              <dt>Bank</dt><dd>{{ money(c.bank) }}</dd>
              <dt>Fraktion</dt><dd>{{ c.fraction ? `${c.fraction} (Rang ${c.fractionRank})` : '–' }}</dd>
              <dt>Erstellt</dt><dd>{{ date(c.created) }}</dd>
              <dt>Zuletzt</dt><dd>{{ date(c.lastLogin) }}</dd>
            </dl>
            <h4>Fahrzeuge <span class="muted">({{ c.vehicles.length }})</span></h4>
            <ul v-if="c.vehicles.length" class="list">
              <li v-for="(v, i) in c.vehicles" :key="i"><span>{{ v.name }}<span v-if="v.plate" class="plate">{{ v.plate }}</span></span><span class="muted">{{ v.inGarage ? 'Garage' : 'unterwegs' }} · {{ v.km.toLocaleString('de-DE') }} km</span></li>
            </ul>
            <p v-else class="muted none">Keine eigenen Fahrzeuge</p>
            <h4>Häuser <span class="muted">({{ c.houses.length }})</span></h4>
            <ul v-if="c.houses.length" class="list">
              <li v-for="h in c.houses" :key="h.relation + h.id"><span>Haus {{ h.id }}</span><span class="muted">{{ h.relation }}</span></li>
            </ul>
            <p v-else class="muted none">Kein Haus</p>
          </article>
        </div>

        <h2 class="sub">Verwarnungen <span class="muted small">({{ me.account.warns }} aktiv)</span></h2>
        <p v-if="!me.account.warnList.length" class="muted">Keine Verwarnungen. Weiter so!</p>
        <ul v-else class="list warns card">
          <li v-for="(w, i) in me.account.warnList" :key="i" :class="{ old: !w.active }">
            <span>{{ w.reason }}</span>
            <span class="muted">{{ dateTime(w.date) }}{{ w.active ? '' : ' · aufgehoben' }}</span>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { date, getJson, money, postJson } from '../api';

const dateTime = (s) => (s ? new Date(s).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–');
import { useSite } from '../store';

const ERRORS = {
  'kein-account': 'Zu diesem Discord-Konto gibt es noch keinen IslandV-Account. Verbinde dich zuerst einmal mit dem Spielserver.',
  discord: 'Discord hat die Anmeldung nicht bestätigt. Bitte versuche es erneut.',
  sitzung: 'Die Anmeldung ist abgelaufen oder wurde in einem anderen Tab gestartet. Bitte erneut anmelden.',
  abgebrochen: 'Die Anmeldung wurde abgebrochen.',
  limit: 'Zu viele Anmeldeversuche – bitte warte eine Minute.',
  'nicht-eingerichtet': 'Der Discord-Login ist auf diesem Server noch nicht eingerichtet.',
};

const route = useRoute();
const router = useRouter();
const state = ref('loading');
const me = ref(null);
const site = useSite();
const errorText = computed(() => ERRORS[route.query.fehler] || '');

async function load() {
  try {
    me.value = await getJson('/api/me');
    state.value = 'user';
  } catch {
    state.value = 'guest';
  }
}

async function logout() {
  try {
    await postJson('/auth/logout');
  } finally {
    me.value = null;
    state.value = 'guest';
    router.replace('/ucp');
  }
}

onMounted(load);
</script>

<style scoped>
.login { max-width: 560px; }
.login h2 { font-size: 1.3rem; }
.head { display: flex; gap: 1.2rem; align-items: center; flex-wrap: wrap; margin-bottom: 2rem; }
.head img { border-radius: 50%; }
.head h2 { margin: 0; }
.actions { margin-left: auto; display: flex; gap: 0.5rem; }
.pills { display: flex; gap: 0.4rem; flex-wrap: wrap; margin-top: 0.5rem; }
.pill.rank { background: var(--accent); color: var(--on-accent); }
.pill.warn { background: var(--danger); color: #fff; }
.sub { font-size: 1.3rem; margin-top: 1rem; }
.small { font-size: 0.9rem; font-weight: 400; }
.char h3 { font-size: 1.15rem; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 0.25rem 1rem; margin: 0; }
dt { color: var(--text-2); }
dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
h4 { margin: 1.1rem 0 0.4rem; font-size: 0.95rem; }
.list { list-style: none; margin: 0; padding: 0; }
.list li { display: flex; justify-content: space-between; gap: 1rem; padding: 0.4rem 0; border-top: 1px solid var(--border); font-size: 0.92rem; }
.plate { margin-left: 0.5rem; font-family: Consolas, monospace; font-size: 0.8rem; background: #e8e8e0; color: #1a1b1f; padding: 0 0.35rem; border-radius: 2px; }
.none { margin: 0; font-size: 0.9rem; }
.warns { padding: 0.4rem 1.2rem; }
.warns li:first-child { border-top: 0; }
.warns li.old { opacity: 0.55; }
</style>
