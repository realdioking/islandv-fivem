<template>
  <div>
    <section class="acp-panel">
      <header><h3>Fraktionen</h3><span class="acp-muted">Anlegen, umbenennen, Farbe und Archiv unter „Einstellungen“ (wie /fraktionadmin)</span></header>
      <p v-if="error" class="acp-body acp-msg bad">{{ error }}</p>
      <div class="acp-body flush acp-scroll short">
        <table class="acp-table">
          <thead><tr><th>ID</th><th>Name</th><th class="num">Mitglieder</th><th class="num">Online</th><th class="num">Kasse</th></tr></thead>
          <tbody>
            <tr v-for="x in list" :key="x.id" class="pick" :class="{ sel: detail?.fraction.id === x.id }" @click="open(x.id)">
              <td class="num">{{ x.id }}</td>
              <td>{{ x.name }}</td>
              <td class="num">{{ x.members }}</td>
              <td class="num">{{ x.online }}</td>
              <td class="num">{{ money(x.money) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="detail" class="acp-panel">
      <header><h3>{{ detail.fraction.name }} <span class="acp-muted">· Kasse {{ money(detail.fraction.money) }}</span></h3></header>
      <div v-if="manage.fractionMoney" class="acp-body forms">
        <form class="acp-row" @submit.prevent="book">
          <input v-model.number="f.amount" class="acp-input small" type="number" placeholder="± Betrag" aria-label="Betrag" />
          <input v-model.trim="f.reason" class="acp-input" maxlength="200" placeholder="Grund" aria-label="Grund" />
          <button class="btn btn-ghost btn-sm" :disabled="busy">Kasse buchen</button>
        </form>
      </div>
      <p v-if="msg" class="acp-body acp-msg" :class="msg.ok ? 'ok' : 'bad'">{{ msg.text }}</p>
      <div class="acp-body flush acp-scroll">
        <table class="acp-table">
          <thead><tr><th>Mitglied</th><th class="num">Rang</th><th>Status</th><th v-if="manage.playerFraction"></th></tr></thead>
          <tbody>
            <tr v-if="!detail.members.length"><td colspan="4" class="acp-muted">Keine Mitglieder.</td></tr>
            <tr v-for="m in detail.members" :key="m.characterId">
              <td>{{ m.name }}</td>
              <td class="num">
                <input v-if="manage.playerFraction" v-model.number="ranks[m.characterId]" class="acp-input tiny" type="number" min="0" max="20" :aria-label="`Rang ${m.name}`" />
                <template v-else>{{ m.rank }}</template>
              </td>
              <td>
                <span v-if="m.online" class="acp-chip on">{{ m.duty ? 'im Dienst' : 'online' }}</span>
                <span v-else class="acp-muted">zuletzt {{ when(m.lastLogin) }}</span>
              </td>
              <td v-if="manage.playerFraction" class="acp-row tight end">
                <button class="btn btn-ghost btn-sm" :disabled="busy || ranks[m.characterId] === m.rank" @click="setMember(m, detail.fraction.id, ranks[m.characterId])">Rang setzen</button>
                <button class="btn btn-danger btn-sm" :disabled="busy" @click="removeMember(m)">Entfernen</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<script setup>
// ACPEDIT 18.12.2026: Fraktionen, Mitglieder, Rang setzen/entfernen (Recht von /sf) und Fraktionskasse buchen.
import { onMounted, reactive, ref } from 'vue';
import { getJson, money, postJson } from '../../api';

const props = defineProps({ owner: Boolean, manage: { type: Object, default: () => ({}) } });
const manage = props.manage;
const list = ref([]);
const detail = ref(null);
const ranks = reactive({});
const busy = ref(false);
const error = ref('');
const msg = ref(null);
const f = reactive({ amount: null, reason: '' });
const when = (iso) => (iso ? new Date(iso).toLocaleDateString('de-DE') : '–');

async function load() {
  try {
    list.value = (await getJson('/api/acp/verwaltung/fraktionen')).list;
  } catch (e) {
    error.value = e.message;
  }
}
async function open(id, keep = false) {
  if (!keep) msg.value = null;
  try {
    detail.value = await getJson(`/api/acp/verwaltung/fraktionen/detail?id=${id}`);
    for (const k of Object.keys(ranks)) delete ranks[k];
    for (const m of detail.value.members) ranks[m.characterId] = m.rank;
  } catch (e) {
    msg.value = { ok: false, text: e.message };
  }
}
async function run(fn) {
  busy.value = true;
  msg.value = null;
  try {
    msg.value = { ok: true, text: (await fn()).text };
    await Promise.all([open(detail.value.fraction.id, true), load()]);
  } catch (e) {
    msg.value = { ok: false, text: e.message };
  } finally {
    busy.value = false;
  }
}
const book = () =>
  run(async () => {
    const r = await postJson('/api/acp/verwaltung/fraktionen', { action: 'money', fractionId: detail.value.fraction.id, amount: f.amount, reason: f.reason });
    f.amount = null;
    f.reason = '';
    return r;
  });
const setMember = (m, fractionId, rank) =>
  run(() => postJson('/api/acp/verwaltung/spieler', { action: 'fraction', targetAccountId: m.accountId, characterId: m.characterId, fractionId, rank }));
function removeMember(m) {
  if (window.confirm(`${m.name} aus der Fraktion nehmen?`)) void setMember(m, 0, 0);
}
onMounted(load);
</script>

<style scoped>
.short { max-height: 320px; }
.small { width: 110px; }
.tiny { width: 64px; text-align: right; }
.pick { cursor: pointer; }
.pick.sel td { background: rgba(79, 153, 195, 0.1); }
.forms { border-bottom: 1px solid var(--border); }
.tight { gap: 0.3rem; }
.end { justify-content: flex-end; }
</style>
