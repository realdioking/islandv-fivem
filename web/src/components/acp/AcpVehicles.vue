<template>
  <section class="acp-panel">
    <header>
      <h3>Fahrzeuge</h3>
      <form class="acp-row" @submit.prevent="search">
        <input v-model.trim="q" class="acp-input wide" type="search" placeholder="Kennzeichen, Fahrzeug-ID oder Besitzer" maxlength="48" aria-label="Fahrzeug suchen" />
        <button class="btn btn-ghost btn-sm" :disabled="busy">Suchen</button>
      </form>
    </header>
    <p v-if="msg" class="acp-body acp-msg" :class="msg.ok ? 'ok' : 'bad'">{{ msg.text }}</p>
    <div v-if="list.length" class="acp-body flush acp-scroll">
      <table class="acp-table">
        <thead><tr><th>ID</th><th>Fahrzeug</th><th>Besitzer</th><th>Status</th><th class="num">km</th><th v-if="manage.vehicleEdit || manage.vehicleDelete"></th></tr></thead>
        <tbody>
          <tr v-for="v in list" :key="v.id">
            <td class="num">{{ v.id }}</td>
            <td>{{ v.model }} <span v-if="v.plate" class="plate">{{ v.plate }}</span></td>
            <td>{{ v.owner ?? '–' }}<span v-if="v.fractionId" class="acp-chip">Fraktion {{ v.fractionId }}</span><span v-if="v.businessId" class="acp-chip">Business {{ v.businessId }}</span></td>
            <td>
              <span v-if="v.spawned" class="acp-chip on">ausgeparkt</span>
              <span v-else class="acp-chip">{{ v.inGarage ? 'Garage' : 'abgestellt' }}</span>
            </td>
            <td class="num">{{ v.km.toLocaleString('de-DE') }}</td>
            <td v-if="manage.vehicleEdit || manage.vehicleDelete" class="acp-row tight end">
              <button v-if="manage.vehicleEdit && (v.spawned || !v.inGarage)" class="btn btn-ghost btn-sm" :disabled="busy" @click="act(v, { action: 'park' })">Einparken</button>
              <button v-if="manage.vehicleEdit && !v.fractionId && !v.businessId" class="btn btn-ghost btn-sm" :disabled="busy" @click="transfer(v)">Übertragen</button>
              <button v-if="manage.vehicleDelete" class="btn btn-danger btn-sm" :disabled="busy" @click="remove(v)">Löschen</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup>
// ACPEDIT 18.12.2026: Fahrzeuge suchen, einparken, Besitzer übertragen, löschen (Rechte aus /rechte).
import { ref } from 'vue';
import { getJson, postJson } from '../../api';

const props = defineProps({ owner: Boolean, manage: { type: Object, default: () => ({}) } });
const manage = props.manage;
const q = ref('');
const list = ref([]);
const busy = ref(false);
const msg = ref(null);

async function search() {
  busy.value = true;
  msg.value = null;
  try {
    list.value = (await getJson(`/api/acp/verwaltung/fahrzeuge?suche=${encodeURIComponent(q.value)}`)).list;
    if (!list.value.length) msg.value = { ok: false, text: 'Kein Fahrzeug gefunden.' };
  } catch (e) {
    msg.value = { ok: false, text: e.message };
  } finally {
    busy.value = false;
  }
}
async function act(v, body) {
  busy.value = true;
  msg.value = null;
  try {
    msg.value = { ok: true, text: (await postJson('/api/acp/verwaltung/fahrzeuge', { ...body, vehicleId: v.id })).text };
    if (body.action === 'delete') list.value = list.value.filter((x) => x.id !== v.id);
    else list.value = (await getJson(`/api/acp/verwaltung/fahrzeuge?suche=${encodeURIComponent(q.value || String(v.id))}`)).list;
  } catch (e) {
    msg.value = { ok: false, text: e.message };
  } finally {
    busy.value = false;
  }
}
function transfer(v) {
  const id = window.prompt(`${v.model} (${v.plate}) übertragen an – Charakter-ID des neuen Besitzers (Schlüssel werden entzogen):`);
  if (id && /^\d+$/.test(id.trim())) void act(v, { action: 'owner', characterId: Number(id.trim()) });
}
function remove(v) {
  const reason = window.prompt(`${v.model} (${v.plate}) endgültig löschen – samt Kofferraum, Handschuhfach und Schlüsseln. Grund:`);
  if (reason && window.confirm('Wirklich löschen? Das lässt sich nicht rückgängig machen.')) void act(v, { action: 'delete', reason, confirm: true });
}
</script>

<style scoped>
.wide { width: 320px; max-width: 100%; }
.tight { gap: 0.3rem; }
.end { justify-content: flex-end; }
.plate { margin-left: 0.4rem; font-family: Consolas, monospace; font-size: 0.8rem; background: #e8e8e0; color: #1a1b1f; padding: 0 0.35rem; border-radius: 2px; }
.acp-chip { margin-left: 0.3rem; }
</style>
