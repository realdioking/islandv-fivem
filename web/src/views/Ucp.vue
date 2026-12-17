<template>
  <section class="section page">
    <div class="container">
      <div class="eyebrow">User Control Panel</div>
      <h1 class="section-title">UCP</h1>

      <p v-if="errorText" class="notice error">{{ errorText }}</p>

      <p v-if="state === 'loading'" class="muted">Lade …</p>

      <div v-else-if="state === 'guest'" class="card login">
        <h2>Anmelden</h2>
        <p class="muted">Melde dich mit dem Discord-Konto an, das mit deinem IslandV-Account verknüpft ist. Wir lesen nur deinen Discord-Namen und deine ID.</p>
        <a v-if="site.loginAvailable" href="/auth/discord" class="btn btn-discord">Mit Discord anmelden</a>
        <p v-else class="notice">Der Discord-Login ist auf diesem Server noch nicht eingerichtet.</p>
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
          <button class="btn btn-ghost logout" @click="logout">Abmelden</button>
        </div>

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
          </article>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { date, getJson, money, postJson } from '../api';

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
const site = reactive({ loginAvailable: false });
const errorText = computed(() => ERRORS[route.query.fehler] || '');

async function load() {
  try {
    Object.assign(site, await getJson('/api/site'));
  } catch {
    /* ohne Login-Button */
  }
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
.page { padding-top: 120px; min-height: 80vh; }
.login { max-width: 520px; }
.login h2 { font-size: 1.3rem; }
.head { display: flex; gap: 1.2rem; align-items: center; flex-wrap: wrap; margin-bottom: 2rem; }
.head img { border-radius: 50%; }
.head h2 { margin: 0; }
.logout { margin-left: auto; }
.pills { display: flex; gap: 0.4rem; flex-wrap: wrap; margin-top: 0.5rem; }
.pill.rank { background: var(--accent); color: var(--on-accent); }
.pill.warn { background: var(--danger); color: #fff; }
.sub { font-size: 1.3rem; }
.small { font-size: 0.9rem; font-weight: 400; }
.char h3 { font-size: 1.15rem; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 0.25rem 1rem; margin: 0; }
dt { color: var(--text-2); }
dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
</style>
