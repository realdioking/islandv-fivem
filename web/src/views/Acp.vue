<template>
  <section class="acp-page">
    <p v-if="state === 'loading'" class="container acp-muted pad">Lade …</p>
    <div v-else-if="state === 'guest'" class="container pad">
      <div class="acp-panel narrow">
        <header><h3>Admin Control Panel</h3></header>
        <div class="acp-body">
          <p class="acp-hint">Das ACP nutzt denselben Discord-Login wie das UCP. Welche Bereiche du siehst, hängt von deinem Adminrang und deinen Rechten ab, genau wie ingame.</p>
          <RouterLink to="/ucp" class="btn btn-primary btn-sm">Zum Login</RouterLink>
        </div>
      </div>
    </div>
    <p v-else-if="state === 'error'" class="container pad notice error">{{ errorText }}</p>
    <p v-else-if="state === 'denied'" class="container pad notice">Angemeldet als {{ me.name }}. Für das ACP fehlen dir die Rechte. Freigegeben wird es wie ingame über das Rechte-Panel (/rechte).</p>

    <div v-else class="shell">
      <aside class="nav">
        <div class="who">
          <div class="who-name">{{ me.name }}</div>
          <div class="acp-muted">{{ me.stage ? `Stufe ${me.stage}` : 'Zusatzrolle' }}</div>
        </div>
        <nav>
          <button v-for="s in sections" :key="s.id" class="item" :class="{ active: s.id === current }" @click="go(s.id)">{{ s.label }}</button>
        </nav>
        <RouterLink to="/ucp" class="back">← Zum UCP</RouterLink>
      </aside>

      <main class="content">
        <header class="head">
          <div>
            <div class="crumb">ACP</div>
            <h1>{{ active.label }}</h1>
          </div>
          <p class="acp-muted">{{ active.text }}</p>
        </header>
        <p v-if="sectionError" class="notice error">{{ sectionError }}</p>

        <div v-if="current === 'start'" class="tiles">
          <button v-for="s in sections.filter((x) => x.id !== 'start')" :key="s.id" class="tile" @click="go(s.id)">
            <span class="tile-title">{{ s.label }}</span>
            <span class="tile-text">{{ s.text }}</span>
          </button>
        </div>
        <KeepAlive v-else>
          <component :is="active.component" :key="current" :owner="me.rights.rights" v-bind="active.right?.startsWith('manage.') ? { manage: me.rights.manage ?? {} } : {}" @error="(e) => (sectionError = e.message)" />
        </KeepAlive>
      </main>
    </div>
  </section>
</template>

<script setup>
// ACP 17./18.12.2026 (ADR-049): Verwaltung im Browser mit denselben Funktionen, Rechten und Logs wie ingame.
// Jeder Bereich erscheint nur mit dem passenden Recht; der Spielserver prüft bei jeder Anfrage erneut.
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getJson } from '../api';
import '../acp.css';
import AcpAnticheat from '../components/acp/AcpAnticheat.vue';
import AcpBalance from '../components/acp/AcpBalance.vue';
import AcpLog from '../components/acp/AcpLog.vue';
import AcpRights from '../components/acp/AcpRights.vue';
import AcpSettings from '../components/acp/AcpSettings.vue';
import AcpTeam from '../components/acp/AcpTeam.vue';
import AcpPlayers from '../components/acp/AcpPlayers.vue';
import AcpBusinesses from '../components/acp/AcpBusinesses.vue';
import AcpVehicles from '../components/acp/AcpVehicles.vue';
import AcpFractions from '../components/acp/AcpFractions.vue';

const ALL = [
  { id: 'start', label: 'Übersicht', text: 'Alle Bereiche, die dein Rang freigibt.', right: null },
  // ACPEDIT 18.12.2026: Verwaltung – sichtbar mit dem jeweiligen Ansehen-Recht (Aktionen je eigenes Recht)
  { id: 'spieler', label: 'Spieler', text: 'Suchen, Account und Charaktere ansehen, Geld, Visum, Lizenzen, Fraktion, Verwarnung und Sperre.', right: 'manage.playerView', component: AcpPlayers },
  { id: 'business', label: 'Businesses', text: 'Unternehmen, Mitglieder und Konto.', right: 'manage.businessView', component: AcpBusinesses },
  { id: 'fahrzeuge', label: 'Fahrzeuge', text: 'Suchen nach Kennzeichen oder Besitzer, einparken, übertragen, löschen.', right: 'manage.vehicleView', component: AcpVehicles },
  { id: 'fraktionen', label: 'Fraktionen', text: 'Mitglieder, Ränge und Fraktionskasse.', right: 'manage.fractionView', component: AcpFractions },
  { id: 'einstellungen', label: 'Einstellungen', text: 'Werte, Werkzeuge und Rangbezeichnungen wie /settings.', right: 'settings', component: AcpSettings },
  { id: 'team', label: 'Team', text: 'Adminränge, Team- und Fraktionsverwaltung wie /sa, /settv, /setfv.', right: 'team', component: AcpTeam },
  { id: 'rechte', label: 'Rechte', text: 'Ab welchem Rang ein Recht gilt, und Zusatzrollen wie /rechte.', right: 'rights', component: AcpRights },
  { id: 'balancing', label: 'Balancing', text: 'Waffenschaden und Fahrzeug-Handling wie /balance.', right: 'balance', component: AcpBalance },
  { id: 'anticheat', label: 'Anti-Cheat', text: 'Akten, Strafen aufheben, Schwellen und Auswertung.', right: 'anticheat', component: AcpAnticheat },
  { id: 'log', label: 'Admin-Log', text: 'Wer hat wann was geändert, ingame und im ACP.', right: 'log', component: AcpLog },
];

const route = useRoute();
const router = useRouter();
const state = ref('loading');
const errorText = ref('');
const sectionError = ref('');
const me = ref(null);

const hasRight = (path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), me.value?.rights) === true;
const sections = computed(() => ALL.filter((s) => !s.right || hasRight(s.right)));
const current = computed(() => {
  const want = String(route.query.bereich ?? 'start');
  return sections.value.some((s) => s.id === want) ? want : 'start';
});
const active = computed(() => sections.value.find((s) => s.id === current.value) ?? ALL[0]);
const go = (id) => router.replace({ query: id === 'start' ? {} : { bereich: id } });
watch(current, () => (sectionError.value = ''));

onMounted(async () => {
  try {
    me.value = await getJson('/api/acp/me');
    state.value = sections.value.length > 1 ? 'ready' : 'denied';
  } catch (e) {
    if (e.status === 401) state.value = 'guest';
    else {
      errorText.value = e.message;
      state.value = 'error';
    }
  }
});
</script>

<style scoped>
.acp-page { min-height: 100vh; padding-top: 69px; }
.pad { padding-top: 4rem; padding-bottom: 4rem; }
.narrow { max-width: 560px; }
.shell { display: grid; grid-template-columns: 230px minmax(0, 1fr); min-height: calc(100vh - 69px); }
.nav { background: var(--bg-2); border-right: 1px solid var(--border); padding: 1.2rem 0.8rem; position: sticky; top: 69px; height: calc(100vh - 69px); display: flex; flex-direction: column; gap: 1rem; }
.who { padding: 0 0.5rem 1rem; border-bottom: 1px solid var(--border); }
.who-name { font-weight: 700; }
.item { display: block; width: 100%; text-align: left; background: none; border: 0; border-left: 2px solid transparent; color: var(--text-2); padding: 0.5rem 0.7rem; font: inherit; font-size: 0.94rem; cursor: pointer; border-radius: 0 var(--radius) var(--radius) 0; }
.item:hover { color: #fff; background: rgba(255, 255, 255, 0.03); }
.item.active { color: #fff; border-left-color: var(--accent-bright); background: rgba(79, 153, 195, 0.1); font-weight: 600; }
.back { margin-top: auto; font-size: 0.86rem; color: var(--text-3); padding: 0 0.5rem; }
.back:hover { color: var(--text); }
.content { padding: 1.6rem 2rem 3rem; min-width: 0; }
.head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 0.4rem 2rem; margin-bottom: 1.4rem; padding-bottom: 1rem; border-bottom: 1px solid var(--border); }
.head h1 { margin: 0; font-size: 1.6rem; }
.head p { margin: 0; max-width: 520px; }
.crumb { font-size: 0.72rem; font-weight: 700; letter-spacing: 0.1em; color: var(--accent-light); text-transform: uppercase; }
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 0.8rem; }
.tile { text-align: left; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 1rem 1.1rem; color: var(--text); font: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 0.35rem; transition: border-color 0.15s, transform 0.15s; }
.tile:hover { border-color: var(--accent-bright); transform: translateY(-1px); }
.tile-title { font-weight: 700; }
.tile-text { color: var(--text-2); font-size: 0.88rem; }
@media (max-width: 900px) {
  .shell { grid-template-columns: 1fr; }
  .nav { position: static; height: auto; flex-direction: column; padding: 0.8rem; }
  .nav nav { display: flex; flex-wrap: wrap; gap: 0.3rem; }
  .item { width: auto; border-left: 0; border-bottom: 2px solid transparent; border-radius: var(--radius); }
  .item.active { border-bottom-color: var(--accent-bright); }
  .back { margin-top: 0; }
  .content { padding: 1.2rem 1rem 2.5rem; }
}
@media (prefers-reduced-motion: reduce) { .tile { transition: none; } }
</style>
