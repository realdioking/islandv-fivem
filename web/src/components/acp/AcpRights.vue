<template>
  <p v-if="!data" class="acp-muted">Lade …</p>
  <template v-else>
    <p class="acp-hint">Jedes Recht gilt ab dem gewählten Rang aufwärts. „Niemand“ heißt: nur {{ data.ownerName }}. Änderungen wirken sofort, ingame wie im ACP, und stehen im Admin-Log.</p>
    <div class="acp-row bar">
      <input v-model.trim="search" class="acp-input grow" type="search" placeholder="Recht suchen (Name, Schlüssel, Kategorie) …" aria-label="Recht suchen" />
      <span v-if="msg" class="acp-msg" :class="msg.ok ? 'ok' : 'bad'">{{ msg.text }}</span>
    </div>

    <section v-for="cat in categories" :key="cat.name" class="acp-panel">
      <header>
        <h3>{{ cat.name }} <span class="acp-muted">· {{ cat.items.length }}</span></h3>
        <button v-if="cat.items.some(changed)" class="btn btn-ghost btn-sm" :disabled="busy" @click="reset('category', cat.name)">Kategorie auf Standard</button>
      </header>
      <div class="acp-body flush">
        <table class="acp-table">
          <tbody>
            <tr v-for="r in cat.items" :key="r.key">
              <td>
                <div class="rlabel">{{ r.label }}</div>
                <div class="acp-muted">{{ r.key }}<template v-if="r.roles.length"> · auch mit Rolle: {{ r.roles.map(roleName).join(', ') }}</template></div>
              </td>
              <td class="nowrap pick">
                <select class="acp-select" :value="r.minRank" :disabled="busy" @change="setMin(r, Number($event.target.value))">
                  <option v-for="x in data.ranks" :key="x.rank" :value="x.rank">ab {{ x.name }}</option>
                  <option :value="data.nobodyRank">niemand (nur {{ data.ownerName }})</option>
                </select>
              </td>
              <td class="nowrap std">
                <span v-if="!changed(r)" class="acp-muted">Standard</span>
                <button v-else class="btn btn-ghost btn-sm" :disabled="busy" @click="reset('right', r.key)">Standard</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="acp-panel">
      <header><h3>Zusatzrollen</h3></header>
      <div class="acp-body">
        <p class="acp-hint">Rollen geben Rechte unabhängig vom Adminrang (z. B. Gamedesigner, Team- oder Fraktionsverwaltung).</p>
        <form class="acp-row" @submit.prevent="role(true)">
          <input v-model.trim="target" class="acp-input" placeholder="Accountname oder Vorname Nachname" required maxlength="64" />
          <select v-model="roleKey" class="acp-select" required>
            <option v-for="(label, key) in data.roles" :key="key" :value="key">{{ label }}</option>
          </select>
          <button class="btn btn-primary btn-sm" :disabled="busy">Vergeben</button>
          <button type="button" class="btn btn-ghost btn-sm" :disabled="busy || !target" @click="role(false)">Entziehen</button>
        </form>
      </div>
      <div class="acp-body flush">
        <table class="acp-table">
          <thead><tr><th>Account</th><th>Rollen</th></tr></thead>
          <tbody>
            <tr v-if="!data.holders.length"><td colspan="2" class="acp-muted">Niemand hat eine Zusatzrolle.</td></tr>
            <tr v-for="h in data.holders" :key="h.accountId">
              <td>{{ h.username }}</td>
              <td class="chips"><span v-for="r in h.roles" :key="r" class="acp-chip on">{{ roleName(r) }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </template>
</template>

<script setup>
// ACP: Rechte-Panel wie /rechte (nur Projektleiter). Der Spielserver prüft erneut und loggt.
import { computed, onMounted, ref } from 'vue';
import { getJson, postJson } from '../../api';

const emit = defineEmits(['error']);
const data = ref(null);
const search = ref('');
const busy = ref(false);
const msg = ref(null);
const target = ref('');
const roleKey = ref('');

const roleName = (r) => data.value?.roles?.[r] ?? r;
const changed = (r) => r.minRank !== r.defaultMinRank;
const categories = computed(() => {
  const q = search.value.toLowerCase();
  const map = new Map();
  for (const r of data.value?.rights ?? []) {
    if (q && !`${r.label} ${r.key} ${r.category}`.toLowerCase().includes(q)) continue;
    if (!map.has(r.category)) map.set(r.category, []);
    map.get(r.category).push(r);
  }
  return [...map].sort(([a], [b]) => a.localeCompare(b, 'de')).map(([name, items]) => ({ name, items }));
});

async function load() {
  data.value = await getJson('/api/acp/rights');
  if (!roleKey.value) roleKey.value = Object.keys(data.value.roles)[0] ?? '';
}
async function run(path, body) {
  busy.value = true;
  msg.value = null;
  try {
    const r = await postJson(path, body);
    msg.value = { ok: true, text: r.text };
    await load();
  } catch (e) {
    msg.value = { ok: false, text: e.message };
    await load().catch(() => undefined);
  } finally {
    busy.value = false;
  }
}
const setMin = (r, minRank) => run('/api/acp/rights/set', { key: r.key, minRank });
const reset = (scope, value) => run('/api/acp/rights/reset', { scope, value });
async function role(grant) {
  await run('/api/acp/rights/role', { target: target.value, role: roleKey.value, grant });
  if (msg.value?.ok) target.value = '';
}
onMounted(() => load().catch((e) => emit('error', e)));
</script>

<style scoped>
.bar { margin-bottom: 1rem; }
.grow { flex: 1 1 280px; }
.bar .acp-msg { margin: 0; }
.rlabel { font-weight: 600; }
.pick { width: 1%; }
.pick .acp-select { width: 300px; max-width: 46vw; }
.std { width: 1%; text-align: right; }
.chips { display: flex; flex-wrap: wrap; gap: 0.3rem; }
</style>
