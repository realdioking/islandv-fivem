<template>
  <div class="ranks">
    <p class="muted small">Eigene Bezeichnungen je Rang. Leer lassen = Standard. Gilt sofort ingame, steht im Admin-Log.</p>
    <select v-model.number="fraction" aria-label="Fraktion" @change="load">
      <option :value="0" disabled>Fraktion wählen …</option>
      <option v-for="[id, name] in fractions" :key="id" :value="id">{{ id }}: {{ name }}</option>
    </select>
    <p v-if="loading" class="muted">Lade …</p>
    <form v-else-if="rows.length" @submit.prevent="save">
      <div v-for="r in rows" :key="r.rank" class="rrow">
        <span class="rank">Rang {{ r.rank }}</span>
        <input v-model="names[r.rank]" type="text" maxlength="32" :placeholder="r.default" />
      </div>
      <button class="btn btn-primary btn-sm" :disabled="busy">Speichern</button>
    </form>
    <div v-if="result" class="msg" :class="result.ok ? 'ok' : 'bad'">{{ result.text }}</div>
  </div>
</template>

<script setup>
// ACP: Rangbezeichnungen wie in /settings (RANKNAMES); der Spielserver prüft und speichert.
import { reactive, ref } from 'vue';
import { getJson, postJson } from '../../api';

defineProps({ fractions: { type: Array, required: true } });
const fraction = ref(0);
const rows = ref([]);
const names = reactive({});
const loading = ref(false);
const busy = ref(false);
const result = ref(null);

async function load() {
  loading.value = true;
  result.value = null;
  try {
    const r = await getJson(`/api/acp/ranks?fraktion=${fraction.value}`);
    rows.value = r.ranks;
    for (const k of Object.keys(names)) delete names[k];
    for (const x of r.ranks) names[x.rank] = x.custom ? x.name : '';
  } catch (e) {
    result.value = { ok: false, text: e.message };
    rows.value = [];
  } finally {
    loading.value = false;
  }
}
async function save() {
  busy.value = true;
  try {
    const r = await postJson('/api/acp/ranks', { fractionId: fraction.value, names: { ...names } });
    await load();
    result.value = { ok: true, text: r.text };
  } catch (e) {
    result.value = { ok: false, text: e.message };
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
select, input { background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.5rem 0.65rem; font: inherit; }
select { width: 100%; max-width: 380px; margin-bottom: 1rem; }
select:focus, input:focus { outline: none; border-color: var(--accent-bright); }
.rrow { display: grid; grid-template-columns: 90px 1fr; align-items: center; gap: 0.8rem; margin-bottom: 0.45rem; max-width: 520px; }
.rank { color: var(--text-2); font-weight: 600; }
.small { font-size: 0.85rem; }
.msg { margin-top: 0.7rem; font-size: 0.88rem; }
.msg.ok { color: var(--ok); }
.msg.bad { color: var(--danger); }
</style>
