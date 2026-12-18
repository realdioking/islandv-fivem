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
          <p class="muted">Melde dich mit dem Discord-Konto an, das mit deinem IslandV-Account verknüpft ist. Wir lesen nur deinen Discord-Namen und deine ID. Du bleibst angemeldet, bis du dich abmeldest.</p>
          <a v-if="site.loginAvailable" href="/auth/discord" class="btn btn-discord">Mit Discord anmelden</a>
          <p v-else class="notice">Der Discord-Login ist auf diesem Server noch nicht eingerichtet.</p>
        </div>
      </div>

      <div v-else-if="state === 'user'" class="ucp">
        <!-- UCP4 18.12.2026 (Betreiber: „UCP besser und moderner“): Profilkopf mit Anfangsbuchstaben wie in der Kopfzeile -->
        <div class="card profile">
          <span class="avatar-lg" aria-hidden="true">{{ ini }}</span>
          <div class="who">
            <h2>{{ name }}</h2>
            <div class="muted">Account {{ me.account.name }} (#{{ me.account.id }}) · Discord {{ me.discord.name }} · dabei seit {{ date(me.account.registered) }}</div>
            <div class="pills">
              <span v-if="me.account.rank" class="pill rank">{{ me.account.rank }}</span>
              <span v-for="r in me.account.roles" :key="r" class="pill">{{ r }}</span>
              <span class="pill" :class="{ warn: me.account.warns > 0 }">Verwarnungen: {{ me.account.warns }}</span>
            </div>
          </div>
          <div class="actions">
            <RouterLink v-if="me.account.rank || me.account.roles.length" to="/acp" class="btn btn-outline btn-sm">Zum ACP</RouterLink>
            <button class="btn btn-ghost btn-sm" @click="logout">Abmelden</button>
          </div>
        </div>

        <p v-if="me.account.ban" class="notice error">
          Dein Account ist {{ me.account.ban.until ? `gesperrt bis ${dateTime(me.account.ban.until)}` : 'dauerhaft gesperrt' }}. Bei Fragen wende dich an den Support im Discord.
        </p>

        <nav class="tabs" aria-label="UCP-Bereiche">
          <button v-for="t in TABS" :key="t.id" class="tab" :class="{ active: tab === t.id }" @click="setTab(t.id)">
            {{ t.label }}<span v-if="t.id === 'verwarnungen' && me.account.warns" class="badge">{{ me.account.warns }}</span>
          </button>
        </nav>

        <!-- Charaktere -->
        <template v-if="tab === 'charaktere'">
          <p v-if="!me.characters.length" class="notice">Du hast noch keinen Charakter – du erstellst ihn beim ersten Verbinden ingame.</p>
          <template v-else>
            <div v-if="me.characters.length > 1" class="charpick">
              <button v-for="c in me.characters" :key="c.id" class="chip" :class="{ active: c.id === selected.id }" @click="selectedId = c.id">
                {{ c.name }} <span v-if="liveOf(c)" class="online">online</span>
              </button>
            </div>

            <div class="overview">
              <article class="card">
                <div class="char-head">
                  <span class="avatar-sm" aria-hidden="true">{{ initials(selected.name) }}</span>
                  <div class="char-who">
                    <h3>{{ selected.name }}</h3>
                    <div class="muted small">{{ selected.fraction ? `${selected.fraction} · Rang ${selected.fractionRank}` : 'Zivilist' }}<template v-if="selected.job"> · {{ selected.job }}</template></div>
                  </div>
                  <span class="status-chip" :class="{ on: liveOf(selected) }">{{ liveOf(selected) ? 'online' : `zuletzt ${date(selected.lastLogin)}` }}</span>
                </div>

                <div class="level">
                  <div class="level-top">
                    <span>Visum <strong>{{ view.level }}</strong></span>
                    <span v-if="view.needed" class="muted small">{{ view.exp }} / {{ view.needed }} Erfahrung · noch {{ view.needed - view.exp }} Payday{{ view.needed - view.exp === 1 ? '' : 's' }} bis Visum {{ view.level + 1 }}</span>
                    <span v-else class="muted small">{{ view.exp }} Erfahrung</span>
                  </div>
                  <div class="bar"><span :style="{ width: `${view.needed ? Math.min(100, (view.exp / view.needed) * 100) : 0}%` }"></span></div>
                </div>

                <div class="stats">
                  <div class="stat">
                    <span class="si" v-html="ICONS.clock" />
                    <span class="k">Nächster Payday</span>
                    <span class="v">{{ duration(view.paydaySeconds) }}</span>
                    <span class="s">Spielzeit{{ liveOf(selected) ? ', läuft gerade' : ', läuft nur online' }}</span>
                  </div>
                  <div class="stat">
                    <span class="si" v-html="ICONS.star" />
                    <span class="k">Nächstes Visum</span>
                    <span class="v">{{ view.nextLevelSeconds === null ? '–' : `≈ ${duration(view.nextLevelSeconds)}` }}</span>
                    <span class="s">Spielzeit ohne Doppel-XP</span>
                  </div>
                  <div class="stat">
                    <span class="si" v-html="ICONS.wallet" />
                    <span class="k">Bargeld</span>
                    <span class="v">{{ money(selected.cash) }}</span>
                  </div>
                  <div class="stat">
                    <span class="si" v-html="ICONS.landmark" />
                    <span class="k">Bank</span>
                    <span class="v">{{ money(selected.bank) }}</span>
                  </div>
                </div>

                <dl class="facts">
                  <dt>Telefon</dt><dd>{{ selected.phone ?? '–' }}</dd>
                  <dt>Business</dt><dd>{{ selected.business ?? '–' }}</dd>
                  <dt>Verheiratet mit</dt><dd>{{ selected.partner ?? '–' }}</dd>
                  <dt>Erstellt</dt><dd>{{ date(selected.created) }}</dd>
                  <dt>Gesundheit / Essen / Trinken</dt><dd>{{ selected.status?.health ?? '–' }} / {{ selected.status?.food ?? '–' }} / {{ selected.status?.thirst ?? '–' }}</dd>
                  <dt v-if="selected.inPrison">Status</dt><dd v-if="selected.inPrison"><span class="pill warn">im Gefängnis</span></dd>
                </dl>
                <div class="lic">
                  <span class="muted small">Lizenzen</span>
                  <div class="pills">
                    <span v-for="l in selected.licenses ?? []" :key="l" class="pill">{{ l }}</span>
                    <span v-if="!(selected.licenses ?? []).length" class="muted small">keine</span>
                  </div>
                </div>
              </article>

              <article class="card">
                <h3 class="map-title"><span class="hi" v-html="ICONS.pin" />Standort</h3>
                <UcpMap :pos="view.position" :live="!!liveOf(selected)" />
              </article>
            </div>

            <div class="two">
              <article class="card">
                <h4><span class="hi" v-html="ICONS.car" />Fahrzeuge <span class="muted">({{ selected.vehicles.length }})</span></h4>
                <ul v-if="selected.vehicles.length" class="list">
                  <li v-for="(v, i) in selected.vehicles" :key="i"><span>{{ v.name }}<span v-if="v.plate" class="plate">{{ v.plate }}</span></span><span class="muted">{{ v.inGarage ? 'Garage' : 'unterwegs' }} · {{ v.km.toLocaleString('de-DE') }} km</span></li>
                </ul>
                <p v-else class="muted none">Keine eigenen Fahrzeuge</p>
              </article>
              <article class="card">
                <h4><span class="hi" v-html="ICONS.home" />Häuser <span class="muted">({{ selected.houses.length }})</span></h4>
                <ul v-if="selected.houses.length" class="list">
                  <li v-for="h in selected.houses" :key="h.relation + h.id"><span>Haus {{ h.id }}</span><span class="muted">{{ h.relation }}</span></li>
                </ul>
                <p v-else class="muted none">Kein Haus</p>
              </article>
            </div>
            <p v-if="liveError" class="muted small">{{ liveError }}</p>
          </template>
        </template>

        <!-- Werben -->
        <UcpReferral v-else-if="tab === 'werben'" />

        <!-- Verwarnungen -->
        <template v-else-if="tab === 'verwarnungen'">
          <p v-if="!me.account.warnList.length" class="muted">Keine Verwarnungen. Weiter so!</p>
          <ul v-else class="list warns card">
            <li v-for="(w, i) in me.account.warnList" :key="i" :class="{ old: !w.active }">
              <span>{{ w.reason }}</span>
              <span class="muted">{{ dateTime(w.date) }}{{ w.active ? '' : ' · aufgehoben' }}</span>
            </li>
          </ul>
        </template>
      </div>
    </div>
  </section>
</template>

<script setup>
// UCP 17./18.12.2026: Account, Charaktere (Visum, Payday, Standort, Besitz), Werben, Verwarnungen.
// Grunddaten liest die Website aus der DB; Live-Werte (Erfahrung je Stufe, Payday-Takt, Online-Standort) kommen
// über den Spielserver. Ist er nicht erreichbar, bleibt alles bis auf diese Live-Werte sichtbar.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { date, getJson, money, postJson } from '../api';
import { ICONS } from '../icons';
import { clearSession, displayName, initials, loadSession, useSession, useSite } from '../store';
import UcpMap from '../components/ucp/UcpMap.vue';
import UcpReferral from '../components/ucp/UcpReferral.vue';

const dateTime = (s) => (s ? new Date(s).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–');
function duration(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '–';
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h) return `${h} Std. ${m} Min.`;
  if (m) return `${m} Min. ${String(r).padStart(2, '0')} s`;
  return `${r} s`;
}

const ERRORS = {
  'kein-account': 'Zu diesem Discord-Konto gibt es noch keinen IslandV-Account. Verbinde dich zuerst einmal mit dem Spielserver.',
  discord: 'Discord hat die Anmeldung nicht bestätigt. Bitte versuche es erneut.',
  sitzung: 'Die Anmeldung ist abgelaufen oder wurde in einem anderen Tab gestartet. Bitte erneut anmelden.',
  abgebrochen: 'Die Anmeldung wurde abgebrochen.',
  limit: 'Zu viele Anmeldeversuche – bitte warte eine Minute.',
  'nicht-eingerichtet': 'Der Discord-Login ist auf diesem Server noch nicht eingerichtet.',
};
const TABS = [
  { id: 'charaktere', label: 'Charaktere' },
  { id: 'werben', label: 'Freunde werben' },
  { id: 'verwarnungen', label: 'Verwarnungen' },
];

const route = useRoute();
const router = useRouter();
// WEBHEAD 18.12.2026: Anmeldung kommt aus dem gemeinsamen Speicher (auch die Kopfzeile zeigt sie)
const session = useSession();
const state = computed(() => (session.state === 'idle' ? 'loading' : session.state));
const me = computed(() => session.me);
const name = computed(() => displayName(session.me));
const ini = computed(() => initials(name.value));
const live = ref(null);
const liveError = ref('');
const selectedId = ref(null);
const tick = ref(0);
const site = useSite();
const errorText = computed(() => ERRORS[route.query.fehler] || '');
const tab = computed(() => (TABS.some((t) => t.id === route.query.bereich) ? route.query.bereich : 'charaktere'));
const setTab = (id) => router.replace({ query: id === 'charaktere' ? {} : { bereich: id } });

const selected = computed(() => me.value?.characters.find((c) => c.id === selectedId.value) ?? me.value?.characters[0]);
const liveOf = (c) => live.value?.online.find((o) => o.id === c.id) ?? null;
/** Anzeige-Werte: online live, sonst DB; Payday-Countdown läuft online sekündlich herunter */
const view = computed(() => {
  const c = selected.value;
  const l = liveOf(c);
  void tick.value;
  const level = l?.level ?? c.level;
  const exp = l?.exp ?? c.exp ?? 0;
  const needed = live.value ? live.value.expPerLevel * level : null;
  const since = l ? (Date.now() - live.value.at) / 1000 : 0;
  const paydaySeconds = Math.max(0, (l?.paydaySeconds ?? c.paydaySeconds ?? 0) - since);
  const left = needed === null ? null : needed - exp;
  const nextLevelSeconds = left === null || !live.value ? null : Math.max(0, left - 1) * live.value.paydayInterval + paydaySeconds;
  return { level, exp, needed, paydaySeconds, nextLevelSeconds, position: l?.position ?? c.position ?? null };
});

async function loadLive() {
  try {
    live.value = { ...(await getJson('/api/ucp/live')), at: Date.now() };
    liveError.value = '';
  } catch (e) {
    live.value = null;
    liveError.value = e.status === 503 || e.status === 502 ? 'Spielserver gerade nicht erreichbar – Payday und Visum-Fortschritt zeigen gespeicherte Werte.' : '';
  }
}
async function load() {
  await loadSession(true);
  if (session.state === 'user') void loadLive();
}

async function logout() {
  try {
    await postJson('/auth/logout');
  } finally {
    clearSession();
    router.replace('/ucp');
  }
}

let timer = 0;
let liveTimer = 0;
onMounted(() => {
  void load();
  timer = window.setInterval(() => tick.value++, 1000);
  liveTimer = window.setInterval(() => state.value === 'user' && document.visibilityState === 'visible' && loadLive(), 60_000);
});
onBeforeUnmount(() => {
  clearInterval(timer);
  clearInterval(liveTimer);
});
</script>

<style scoped>
.login { max-width: 560px; }
.login h2 { font-size: 1.3rem; }
/* UCP4: Profilkopf als Banner in IslandV-Blau, Profilbild mit Anfangsbuchstaben */
.profile { position: relative; display: flex; gap: 1.3rem; align-items: center; flex-wrap: wrap; margin-bottom: 1.4rem; padding: 1.4rem 1.5rem; overflow: hidden; background: linear-gradient(120deg, rgba(79, 108, 130, 0.55), rgba(30, 39, 46, 0.92) 60%); border-color: rgba(79, 108, 130, 0.6); }
.profile::after { content: ""; position: absolute; right: -60px; top: -80px; width: 260px; height: 260px; border-radius: 50%; border: 1px solid rgba(175, 194, 208, 0.08); pointer-events: none; }
.profile h2 { margin: 0 0 0.15rem; font-size: 1.55rem; }
.who { min-width: 0; }
.avatar-lg, .avatar-sm { flex: none; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; color: #fff; font-weight: 700; letter-spacing: 0.04em; background: var(--bar); border: 2px solid rgba(175, 194, 208, 0.55); text-shadow: 0 1px 0 rgba(0, 0, 0, 0.5); }
.avatar-lg { width: 76px; height: 76px; font-size: 1.6rem; box-shadow: 0 8px 22px rgba(0, 0, 0, 0.4); }
.avatar-sm { width: 46px; height: 46px; font-size: 1rem; }
.actions { margin-left: auto; display: flex; gap: 0.5rem; }
.pills { display: flex; gap: 0.4rem; flex-wrap: wrap; margin-top: 0.5rem; }
.pill.rank { background: var(--accent); color: var(--on-accent); }
.pill.warn { background: var(--danger); color: #fff; }
.small { font-size: 0.86rem; font-weight: 400; }
/* WEBDESIGN2: Reiter als Leiste wie in der Spiel-UI */
.tabs { display: flex; gap: 0; margin-bottom: 1.4rem; overflow-x: auto; background: #4f6c82 linear-gradient(180deg, transparent, rgba(255, 255, 255, 0.1) 110%); border: 1px solid rgba(0, 0, 0, 0.2); border-radius: 3px; }
.tab { background: none; border: 0; border-bottom: 2px solid transparent; color: #afc2d0; font: inherit; font-size: 0.84rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; text-shadow: 0 1px 0 rgba(0, 0, 0, 0.7); padding: 0.65rem 1.1rem; cursor: pointer; white-space: nowrap; }
.tab:hover { color: #fff; }
.tab.active { color: #fff; background: rgba(0, 0, 0, 0.18); border-bottom-color: #afc2d0; }
.badge { margin-left: 0.4rem; background: var(--danger); color: #fff; font-size: 0.72rem; padding: 0 0.4rem; border-radius: 8px; }
.charpick { display: flex; gap: 0.4rem; flex-wrap: wrap; margin-bottom: 1rem; }
.chip { background: var(--surface); border: 1px solid var(--border); color: var(--text-2); font: inherit; font-size: 0.92rem; padding: 0.4rem 0.8rem; border-radius: var(--radius); cursor: pointer; }
.chip.active { border-color: var(--accent-bright); color: #fff; }
.online { color: var(--ok); font-size: 0.75rem; margin-left: 0.3rem; }
.overview { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 1rem; align-items: start; }
@media (max-width: 900px) { .overview { grid-template-columns: 1fr; } }
.char-head { display: flex; align-items: center; gap: 0.9rem; margin-bottom: 1.1rem; }
.char-who { flex: 1; min-width: 0; }
.char-head h3 { margin: 0; font-size: 1.3rem; }
.status-chip { font-size: 0.78rem; border: 1px solid var(--border); border-radius: 3px; padding: 0.1rem 0.5rem; color: var(--text-2); white-space: nowrap; }
.status-chip.on { color: var(--ok); border-color: rgba(114, 179, 86, 0.5); }
.level { margin-bottom: 1.1rem; }
.level-top { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; flex-wrap: wrap; margin-bottom: 0.4rem; }
.level-top strong { font-size: 1.3rem; }
.bar { height: 8px; background: var(--bg); border: 1px solid var(--border); border-radius: 4px; overflow: hidden; }
.bar span { display: block; height: 100%; background: var(--accent-bright); transition: width 0.6s var(--ease); }
.stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.6rem; margin-bottom: 1.1rem; }
.stat { position: relative; background: var(--bg-3); border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: var(--radius); padding: 0.7rem 0.8rem 0.7rem 3.1rem; display: flex; flex-direction: column; transition: border-color 0.2s, transform 0.2s var(--ease); }
.stat:hover { border-left-color: var(--accent-bright); transform: translateY(-1px); }
.si { position: absolute; left: 0.75rem; top: 50%; width: 1.7rem; height: 1.7rem; margin-top: -0.85rem; color: var(--accent-light); opacity: 0.85; }
.si :deep(svg), .hi :deep(svg) { width: 100%; height: 100%; display: block; }
.hi { display: inline-block; width: 1.05rem; height: 1.05rem; margin-right: 0.45rem; vertical-align: -0.15rem; color: var(--accent-light); }
.stat .k { font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-3); }
.stat .v { font-size: 1.15rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.stat .s { font-size: 0.78rem; color: var(--text-3); }
.facts { display: grid; grid-template-columns: auto 1fr; gap: 0.3rem 1rem; margin: 0 0 1rem; font-size: 0.92rem; }
.facts dt { color: var(--text-2); }
.facts dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
.lic .pills { margin-top: 0.3rem; }
.map-title { margin: 0 0 0.7rem; font-size: 1.05rem; }
.two { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 1rem; margin-top: 1rem; }
h4 { margin: 0 0 0.5rem; font-size: 1rem; }
.list { list-style: none; margin: 0; padding: 0; }
.list li { display: flex; justify-content: space-between; gap: 1rem; padding: 0.4rem 0; border-top: 1px solid var(--border); font-size: 0.92rem; }
.plate { margin-left: 0.5rem; font-family: Consolas, monospace; font-size: 0.8rem; background: #e8e8e0; color: #1a1b1f; padding: 0 0.35rem; border-radius: 2px; }
.none { margin: 0; font-size: 0.9rem; }
.warns { padding: 0.4rem 1.2rem; }
.warns li:first-child { border-top: 0; }
.warns li.old { opacity: 0.55; }
@media (prefers-reduced-motion: reduce) { .bar span { transition: none; } }
</style>
