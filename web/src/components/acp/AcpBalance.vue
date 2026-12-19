<template>
  <p v-if="!data" class="acp-muted">Lade …</p>
  <template v-else>
    <div class="acp-row bar">
      <span class="acp-hint">Wirkt sofort ohne Neustart. Jede Änderung steht im Admin-Log und lässt sich zurücknehmen.</span>
      <button v-if="data.can.weapons || data.can.vehicles" class="btn btn-ghost btn-sm" :disabled="busy" @click="undo">Letzte Änderung zurücknehmen</button>
    </div>
    <div v-if="msg" class="acp-msg top" :class="msg.ok ? 'ok' : 'bad'">{{ msg.text }}</div>

    <section class="acp-panel">
      <header>
        <h3>Waffenschaden</h3>
        <input v-model.trim="wfilter" class="acp-input" type="search" placeholder="Waffe suchen …" aria-label="Waffe suchen" />
      </header>
      <div class="acp-body flush acp-scroll">
        <table class="acp-table">
          <thead><tr><th>Waffe</th><th class="num">Faktor</th><th></th></tr></thead>
          <tbody>
            <tr v-for="w in weapons" :key="w.name">
              <td>{{ w.name }} <span v-if="w.factor !== null" class="acp-chip on">angepasst</span></td>
              <td class="num">
                <input v-model="wdraft[w.name]" class="acp-input small" type="number" step="0.01" :min="data.factorRange.min" :max="data.factorRange.max" :placeholder="String(data.defaultFactor)" :disabled="!data.can.weapons" />
              </td>
              <td class="nowrap right">
                <template v-if="data.can.weapons">
                  <button class="btn btn-primary btn-sm" :disabled="busy || String(wdraft[w.name] ?? '') === String(w.factor ?? '')" @click="setWeapon(w.name, wdraft[w.name])">Speichern</button>
                  <button v-if="w.factor !== null" class="btn btn-ghost btn-sm" :disabled="busy" @click="setWeapon(w.name, null)">Standard</button>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="acp-body acp-muted">Faktor {{ data.factorRange.min }}–{{ data.factorRange.max }}; leer = Standard {{ data.defaultFactor }}.</div>
    </section>

    <section class="acp-panel">
      <header>
        <h3>Fahrzeug-Handling</h3>
        <input v-model.trim="vfilter" class="acp-input" type="search" placeholder="Fahrzeug suchen …" aria-label="Fahrzeug suchen" />
      </header>
      <div class="acp-body">
        <form v-if="data.can.vehicles" class="acp-row" @submit.prevent="setHandling(model, field, value)">
          <label class="acp-field">Modell<input v-model.trim="model" class="acp-input" placeholder="z. B. sultan" pattern="[A-Za-z0-9_]{1,32}" list="acp-handling-models" required /></label>
          <datalist id="acp-handling-models"><option v-for="m in data.models || []" :key="m.name" :value="m.name" /></datalist>
          <label class="acp-field">Wert
            <select v-model="field" class="acp-select" required>
              <option v-for="f in data.fields" :key="f.key" :value="f.key">{{ f.label }} ({{ f.min }}–{{ f.max }})</option>
            </select>
          </label>
          <label class="acp-field">Neu<input v-model="value" class="acp-input small" type="number" step="any" placeholder="leer = Standard" /></label>
          <button class="btn btn-primary btn-sm end" :disabled="busy">Speichern</button>
        </form>
        <p v-else class="acp-muted">Ansehen erlaubt, Ändern nicht.</p>
      </div>
      <div class="acp-body acp-muted">Werte in handling.meta-Einheiten; sie überschreiben die handling.meta des Modells und wirken sofort für alle Fahrer.</div>
      <div class="acp-body flush acp-scroll">
        <table class="acp-table">
          <thead><tr><th>Modell</th><th>Angepasste Werte</th></tr></thead>
          <tbody>
            <tr v-if="!vehicles.length"><td colspan="2" class="acp-muted">{{ vfilter ? 'Kein Fahrzeug gefunden.' : 'Noch keine Fahrzeuge angepasst.' }}</td></tr>
            <tr v-for="v in vehicles" :key="v.model">
              <td class="nowrap"><button class="acp-chip clickable" :disabled="!data.can.vehicles" title="Zum Bearbeiten übernehmen" @click="model = v.model">{{ v.model }}</button></td>
              <td class="chips">
                <span v-if="!Object.keys(v.values).length" class="acp-muted">handling.meta</span>
                <button v-for="(val, k) in v.values" :key="k" class="acp-chip on clickable" :title="data.can.vehicles ? 'Zum Bearbeiten übernehmen' : ''" @click="pick(v.model, k, val)">{{ fieldLabel(k) }}: {{ val }}</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </template>
</template>

<script setup>
// ACP: Balancing wie /balance (Waffenschaden, Fahrzeug-Handling, Zurücknehmen).
import { computed, onMounted, reactive, ref } from 'vue';
import { getJson, postJson } from '../../api';

const emit = defineEmits(['error']);
const data = ref(null);
const wdraft = reactive({});
const wfilter = ref('');
const vfilter = ref('');
const model = ref('');
const field = ref('');
const value = ref('');
const busy = ref(false);
const msg = ref(null);

const weapons = computed(() => {
  const q = wfilter.value.toLowerCase();
  return (data.value?.weapons ?? []).filter((w) => !q || w.name.toLowerCase().includes(q));
});
// HANDLING2 19.12.2026: ohne Suche die angepassten Fahrzeuge, mit Suche alle passenden Modelle (höchstens 80)
const vehicles = computed(() => {
  const adjusted = data.value?.vehicles ?? [];
  const q = vfilter.value.toLowerCase();
  if (!q) return adjusted;
  const values = Object.fromEntries(adjusted.map((v) => [v.model, v.values]));
  const names = new Set([...(data.value?.models ?? []).map((m) => m.name), ...adjusted.map((v) => v.model)]);
  return [...names].filter((n) => n.includes(q)).sort().slice(0, 80).map((n) => ({ model: n, values: values[n] ?? {} }));
});
const fieldLabel = (k) => data.value?.fields.find((f) => f.key === k)?.label ?? k;
function pick(m, k, v) {
  model.value = m;
  field.value = k;
  value.value = String(v);
}

async function load() {
  data.value = await getJson('/api/acp/balance');
  for (const w of data.value.weapons) wdraft[w.name] = w.factor ?? '';
  if (!field.value) field.value = data.value.fields[0]?.key ?? '';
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
const setWeapon = (weapon, v) => run('/api/acp/balance/weapon', { weapon, value: v === null || v === '' ? null : String(v) });
const setHandling = (m, f, v) => run('/api/acp/balance/handling', { model: m, field: f, value: v === '' ? null : String(v) });
const undo = () => run('/api/acp/balance/undo', {});
onMounted(() => load().catch((e) => emit('error', e)));
</script>

<style scoped>
.bar { justify-content: space-between; margin-bottom: 0.6rem; }
.bar .acp-hint { margin: 0; }
.top { margin: 0 0 0.8rem; }
.small { width: 110px; }
.right { text-align: right; }
.end { align-self: flex-end; }
.chips { display: flex; flex-wrap: wrap; gap: 0.3rem; }
.clickable { cursor: pointer; font: inherit; font-size: 0.74rem; font-weight: 700; }
</style>
