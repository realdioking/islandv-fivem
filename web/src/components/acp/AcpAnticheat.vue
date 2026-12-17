<template>
  <p v-if="!data" class="acp-muted">Lade …</p>
  <template v-else>
    <section class="acp-panel">
      <header><h3>Akte eines Spielers</h3></header>
      <div class="acp-body">
        <form class="acp-row" @submit.prevent="open">
          <input v-model.trim="target" class="acp-input name" placeholder="Accountname oder Vorname Nachname" maxlength="64" required aria-label="Spieler" />
          <button class="btn btn-primary btn-sm" :disabled="busy">Akte öffnen</button>
        </form>
        <div v-if="msg" class="acp-msg" :class="msg.ok ? 'ok' : 'bad'">{{ msg.text }}</div>
      </div>
      <template v-if="file">
        <div class="acp-body case">
          <dl class="acp-kv">
            <dt>Spieler</dt><dd>{{ file.target.name }} <span class="acp-muted">(Acc {{ file.target.accountId }})</span></dd>
            <dt>Bestätigte Verstöße</dt><dd><span class="acp-chip" :class="file.case.offences ? 'bad' : ''">{{ file.case.offences }}</span></dd>
            <dt>Bewährung</dt><dd>{{ file.case.probation ? `bis ${file.case.probation}` : 'keine' }}</dd>
            <dt>Letzte Rückbuchung</dt><dd>{{ file.case.lastRefund ? `$${file.case.lastRefund}` : '–' }}</dd>
            <dt>Vermerk</dt><dd>{{ file.case.note || '–' }}</dd>
          </dl>
          <div class="acp-row actions">
            <button v-if="data.can.release" class="btn btn-ghost btn-sm" :disabled="busy" @click="act('release', 'Letzte Auto-Strafe aufheben, aus dem Prison entlassen und Rückbuchung erstatten?')">Letzte Strafe aufheben</button>
            <button v-if="data.can.pardon" class="btn btn-danger btn-sm" :disabled="busy" @click="act('pardon', 'Anti-Cheat-Akte vollständig zurücksetzen?')">Akte zurücksetzen</button>
          </div>
          <form v-if="data.can.note" class="acp-row" @submit.prevent="act('note')">
            <input v-model="note" class="acp-input name" placeholder="Vermerk / Einspruch („-“ löscht)" maxlength="500" />
            <button class="btn btn-ghost btn-sm" :disabled="busy">Vermerk speichern</button>
          </form>
        </div>
        <div class="acp-body flush acp-scroll">
          <table class="acp-table">
            <thead><tr><th>Zeit</th><th>Prüfung</th><th>Stärke</th><th>Details</th></tr></thead>
            <tbody>
              <tr v-if="!file.case.detections.length"><td colspan="4" class="acp-muted">Keine Erkennungen gespeichert.</td></tr>
              <tr v-for="(d, i) in file.case.detections" :key="i">
                <td class="nowrap">{{ d.time }}</td>
                <td class="nowrap">{{ d.label }}</td>
                <td><span class="acp-chip" :class="d.confirmed ? 'bad' : 'warn'">{{ d.severity }}{{ d.confirmed ? ' · bestätigt' : '' }}</span></td>
                <td>{{ d.details }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>

    <section class="acp-panel">
      <header><h3>Schwellen</h3></header>
      <div class="acp-body flush">
        <table class="acp-table">
          <tbody>
            <tr v-for="s in data.settings" :key="s.key">
              <td><div class="slabel">{{ s.label }}</div><div class="acp-muted">{{ s.key }} · {{ s.min }}–{{ s.max }}</div></td>
              <td class="nowrap right">
                <input v-model="sdraft[s.key]" class="acp-input small" type="number" :step="s.int ? 1 : 'any'" :min="s.min" :max="s.max" :disabled="!data.can.set" />
                <button v-if="data.can.set" class="btn btn-primary btn-sm" :disabled="busy || String(sdraft[s.key]) === String(s.value)" @click="setValue(s)">Speichern</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="data.can.stats" class="acp-panel">
      <header>
        <h3>Auswertung</h3>
        <div class="acp-row">
          <select v-model.number="days" class="acp-select" aria-label="Zeitraum">
            <option v-for="d in [1, 3, 7, 14, 30, 90]" :key="d" :value="d">letzte {{ d }} Tage</option>
          </select>
          <button class="btn btn-ghost btn-sm" :disabled="busy" @click="stats">Auswerten</button>
        </div>
      </header>
      <pre v-if="statLines" class="acp-pre">{{ statLines.join('\n') }}</pre>
    </section>
  </template>
</template>

<script setup>
// ACP: Anti-Cheat wie /acinfo, /acpardon, /acrelease, /acnote, /acset, /acstats (Stufenmodell ohne Auto-Bann, ADR-019).
import { onMounted, reactive, ref } from 'vue';
import { getJson, postJson } from '../../api';

const emit = defineEmits(['error']);
const data = ref(null);
const target = ref('');
const file = ref(null);
const note = ref('');
const sdraft = reactive({});
const days = ref(7);
const statLines = ref(null);
const busy = ref(false);
const msg = ref(null);

async function load() {
  data.value = await getJson('/api/acp/ac');
  for (const s of data.value.settings) sdraft[s.key] = s.value;
}
async function guarded(fn) {
  busy.value = true;
  msg.value = null;
  try {
    await fn();
  } catch (e) {
    msg.value = { ok: false, text: e.message };
  } finally {
    busy.value = false;
  }
}
const open = () =>
  guarded(async () => {
    file.value = await getJson(`/api/acp/ac/case?ziel=${encodeURIComponent(target.value)}`);
    note.value = '';
  });
const act = (action, confirmText) => {
  if (confirmText && !window.confirm(confirmText)) return;
  return guarded(async () => {
    const r = await postJson('/api/acp/ac/action', { target: target.value, action, note: note.value });
    file.value = await getJson(`/api/acp/ac/case?ziel=${encodeURIComponent(target.value)}`);
    msg.value = { ok: true, text: r.text };
  });
};
const setValue = (s) =>
  guarded(async () => {
    const r = await postJson('/api/acp/ac/set', { key: s.key, value: String(sdraft[s.key]) });
    await load();
    msg.value = { ok: true, text: `${s.label}: ${r.text}` };
  });
const stats = () =>
  guarded(async () => {
    statLines.value = (await getJson(`/api/acp/ac/stats?tage=${days.value}`)).lines;
  });
onMounted(() => load().catch((e) => emit('error', e)));
</script>

<style scoped>
.name { flex: 1 1 260px; }
.case { border-top: 1px solid var(--border); display: grid; gap: 0.9rem; }
.actions { gap: 0.4rem; }
.small { width: 110px; }
.right { text-align: right; }
.slabel { font-weight: 600; }
</style>
