<template>
  <p v-if="!data" class="acp-muted">Lade …</p>
  <template v-else>
    <section class="acp-panel">
      <header><h3>Rang oder Verwaltung setzen</h3></header>
      <div class="acp-body">
        <p class="acp-hint">Wie /sa, /settv und /setfv ingame. Ränge vergibst du nur unter deinem eigenen (Stufe {{ data.myStage }}); Manager und höher vergibt nur die Projektleitung. Discord folgt automatisch.</p>
        <div class="acp-row">
          <input v-model.trim="target" class="acp-input name" placeholder="Accountname oder Vorname Nachname" maxlength="64" aria-label="Ziel" />
          <template v-if="data.can.rank">
            <select v-model.number="stage" class="acp-select" aria-label="Stufe">
              <option v-for="s in data.stages" :key="s.stage" :value="s.stage" :disabled="!allowed(s.stage)">{{ s.stage }} · {{ s.name }}</option>
            </select>
            <button class="btn btn-primary btn-sm" :disabled="busy || !target" @click="setStage(target, stage)">Rang setzen</button>
          </template>
          <template v-if="data.can.teamver">
            <button class="btn btn-ghost btn-sm" :disabled="busy || !target" @click="setVer(target, 'teamver', true)">+ Teamverwaltung</button>
            <button class="btn btn-ghost btn-sm" :disabled="busy || !target" @click="setVer(target, 'teamver', false)">− Teamverwaltung</button>
          </template>
          <template v-if="data.can.frakver">
            <button class="btn btn-ghost btn-sm" :disabled="busy || !target" @click="setVer(target, 'frakver', true)">+ Fraktionsverwaltung</button>
            <button class="btn btn-ghost btn-sm" :disabled="busy || !target" @click="setVer(target, 'frakver', false)">− Fraktionsverwaltung</button>
          </template>
        </div>
        <div v-if="msg" class="acp-msg" :class="msg.ok ? 'ok' : 'bad'">{{ msg.text }}</div>
      </div>
    </section>

    <section class="acp-panel">
      <header>
        <h3>Team <span class="acp-muted">· {{ data.members.length }}</span></h3>
        <input v-model.trim="filter" class="acp-input" type="search" placeholder="Filtern …" aria-label="Team filtern" />
      </header>
      <div class="acp-body flush acp-scroll">
        <table class="acp-table">
          <thead><tr><th class="num">Stufe</th><th>Account</th><th>Rang</th><th>Verwaltung</th><th></th></tr></thead>
          <tbody>
            <tr v-for="m in members" :key="m.accountId">
              <td class="num">{{ m.stage }}</td>
              <td>{{ m.name }}</td>
              <td>{{ m.rank }}</td>
              <td class="chips">
                <span v-if="m.teamver" class="acp-chip on">Team</span>
                <span v-if="m.frakver" class="acp-chip on">Fraktion</span>
              </td>
              <td class="nowrap right"><button class="btn btn-ghost btn-sm" @click="target = m.name">Auswählen</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </template>
</template>

<script setup>
// ACP: Teamränge wie /sa, /settv, /setfv. Gleiche Funktionen und Prüfungen wie ingame.
import { computed, onMounted, ref } from 'vue';
import { getJson, postJson } from '../../api';

const props = defineProps({ owner: Boolean });
const emit = defineEmits(['error']);
const data = ref(null);
const target = ref('');
const stage = ref(0);
const filter = ref('');
const busy = ref(false);
const msg = ref(null);

/** Vorab-Filter für die Auswahl; der Server prüft trotzdem selbst */
const allowed = (s) => props.owner || s < data.value.myStage;
const members = computed(() => {
  const q = filter.value.toLowerCase();
  return (data.value?.members ?? []).filter((m) => !q || `${m.name} ${m.rank}`.toLowerCase().includes(q));
});

async function load() {
  data.value = await getJson('/api/acp/team');
}
async function run(path, body) {
  busy.value = true;
  msg.value = null;
  try {
    msg.value = { ok: true, text: (await postJson(path, body)).text };
    await load();
  } catch (e) {
    msg.value = { ok: false, text: e.message };
  } finally {
    busy.value = false;
  }
}
const setStage = (t, s) => run('/api/acp/team/stage', { target: t, stage: s });
const setVer = (t, kind, grant) => run('/api/acp/team/ver', { target: t, kind, grant });
onMounted(() => load().catch((e) => emit('error', e)));
</script>

<style scoped>
.name { flex: 1 1 240px; }
.chips { display: flex; gap: 0.3rem; flex-wrap: wrap; }
.right { text-align: right; }
</style>
