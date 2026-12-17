<template>
  <div>
    <section class="acp-panel">
      <header>
        <h3>Businesses</h3>
        <form class="acp-row" @submit.prevent="load">
          <input v-model.trim="q" class="acp-input" type="search" placeholder="Name oder ID" maxlength="48" aria-label="Business suchen" />
          <button class="btn btn-ghost btn-sm" :disabled="busy">Suchen</button>
        </form>
      </header>
      <p v-if="error" class="acp-body acp-msg bad">{{ error }}</p>
      <div class="acp-body flush acp-scroll short">
        <table class="acp-table">
          <thead><tr><th>ID</th><th>Name</th><th>Besitzer</th><th class="num">Mitglieder</th><th class="num">Konto</th></tr></thead>
          <tbody>
            <tr v-if="!busy && !list.length"><td colspan="5" class="acp-muted">Keine Businesses.</td></tr>
            <tr v-for="b in list" :key="b.id" class="pick" :class="{ sel: detail?.business.id === b.id }" @click="open(b.id)">
              <td class="num">{{ b.id }}</td>
              <td>{{ b.name }}</td>
              <td class="acp-muted">{{ b.owner ?? '–' }}</td>
              <td class="num">{{ b.members }}</td>
              <td class="num">{{ money(b.money) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section v-if="detail" class="acp-panel">
      <header>
        <h3>{{ detail.business.name }} <span class="acp-muted">· #{{ detail.business.id }} · {{ money(detail.business.money) }}</span></h3>
      </header>
      <div class="acp-body forms">
        <form v-if="manage.businessEdit" class="acp-row" @submit.prevent="act({ action: 'rename', name: f.name })">
          <input v-model.trim="f.name" class="acp-input" maxlength="32" placeholder="Neuer Name" aria-label="Neuer Name" />
          <button class="btn btn-ghost btn-sm" :disabled="busy">Umbenennen</button>
        </form>
        <form v-if="manage.businessMoney" class="acp-row" @submit.prevent="act({ action: 'money', amount: f.amount, reason: f.reason })">
          <input v-model.number="f.amount" class="acp-input small" type="number" placeholder="± Betrag" aria-label="Betrag" />
          <input v-model.trim="f.reason" class="acp-input" maxlength="200" placeholder="Grund" aria-label="Grund" />
          <button class="btn btn-ghost btn-sm" :disabled="busy">Buchen</button>
        </form>
        <p v-if="msg" class="acp-msg" :class="msg.ok ? 'ok' : 'bad'">{{ msg.text }}</p>
      </div>
      <div class="acp-body flush cols">
        <table class="acp-table">
          <thead><tr><th>Mitglied</th><th>Rolle</th></tr></thead>
          <tbody>
            <tr v-if="!detail.members.length"><td colspan="2" class="acp-muted">Keine Mitglieder.</td></tr>
            <tr v-for="m in detail.members" :key="m.characterId">
              <td>{{ m.name }} <span v-if="m.online" class="acp-chip on">online</span></td>
              <td>{{ m.role }}</td>
            </tr>
          </tbody>
        </table>
        <table class="acp-table">
          <thead><tr><th>Letzte Buchungen</th><th class="num">Betrag</th></tr></thead>
          <tbody>
            <tr v-if="!detail.moneyLog.length"><td colspan="2" class="acp-muted">Keine Buchungen.</td></tr>
            <tr v-for="(l, i) in detail.moneyLog" :key="i">
              <td>{{ l.text }} <span class="acp-muted">· {{ when(l.time) }}</span></td>
              <td class="num" :class="l.amount < 0 ? 'neg' : ''">{{ money(l.amount) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<script setup>
// ACPEDIT 18.12.2026: Businesses ansehen, umbenennen und das Konto buchen (Rechte aus /rechte, Prüfung im Spielserver).
import { onMounted, reactive, ref } from 'vue';
import { getJson, money, postJson } from '../../api';

const props = defineProps({ owner: Boolean, manage: { type: Object, default: () => ({}) } });
const manage = props.manage;
const q = ref('');
const list = ref([]);
const detail = ref(null);
const busy = ref(false);
const error = ref('');
const msg = ref(null);
const f = reactive({ name: '', amount: null, reason: '' });
const when = (iso) => (iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–');

async function load() {
  busy.value = true;
  error.value = '';
  try {
    list.value = (await getJson(`/api/acp/verwaltung/business?suche=${encodeURIComponent(q.value)}`)).list;
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
async function open(id, keep = false) {
  if (!keep) msg.value = null;
  try {
    detail.value = await getJson(`/api/acp/verwaltung/business/detail?id=${id}`);
    f.name = detail.value.business.name;
  } catch (e) {
    msg.value = { ok: false, text: e.message };
  }
}
async function act(body) {
  busy.value = true;
  msg.value = null;
  try {
    msg.value = { ok: true, text: (await postJson('/api/acp/verwaltung/business', { ...body, businessId: detail.value.business.id })).text };
    f.amount = null;
    f.reason = '';
    await Promise.all([open(detail.value.business.id, true), load()]);
  } catch (e) {
    msg.value = { ok: false, text: e.message };
  } finally {
    busy.value = false;
  }
}
onMounted(load);
</script>

<style scoped>
.short { max-height: 320px; }
.small { width: 110px; }
.pick { cursor: pointer; }
.pick.sel td { background: rgba(79, 153, 195, 0.1); }
.forms { display: flex; flex-direction: column; gap: 0.6rem; border-bottom: 1px solid var(--border); }
.cols { display: grid; grid-template-columns: 1fr 1fr; }
.cols > table + table { border-left: 1px solid var(--border); }
@media (max-width: 1000px) { .cols { grid-template-columns: 1fr; } }
.neg { color: var(--danger); }
</style>
