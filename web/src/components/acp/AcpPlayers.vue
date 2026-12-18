<template>
  <div>
    <section class="acp-panel">
      <header>
        <h3>Spieler suchen</h3>
        <form class="acp-row" @submit.prevent="search">
          <input v-model.trim="q" class="acp-input wide" type="search" placeholder="Accountname, Charaktername oder Account-ID" maxlength="48" aria-label="Spieler suchen" />
          <button class="btn btn-ghost btn-sm" :disabled="busy">Suchen</button>
        </form>
      </header>
      <p v-if="listError" class="acp-body acp-msg bad">{{ listError }}</p>
      <div v-if="list.length" class="acp-body flush acp-scroll short">
        <table class="acp-table">
          <thead><tr><th>ID</th><th>Account</th><th>Charaktere</th><th>Status</th></tr></thead>
          <tbody>
            <tr v-for="p in list" :key="p.id" class="pick" :class="{ sel: detail?.account.id === p.id }" @click="open(p.id)">
              <td class="num">{{ p.id }}</td>
              <td>{{ p.name }}</td>
              <td class="acp-muted">{{ p.characters || '–' }}</td>
              <td class="acp-row tight">
                <span v-if="p.online" class="acp-chip on">online</span>
                <span v-if="p.banned" class="acp-chip bad">gesperrt</span>
                <span v-if="p.warns" class="acp-chip warn">{{ p.warns }} Verw.</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <template v-if="detail">
      <section class="acp-panel">
        <header>
          <h3>{{ detail.account.name }} <span class="acp-muted">· Account #{{ detail.account.id }}</span></h3>
          <div class="acp-row tight">
            <span v-if="detail.account.online" class="acp-chip on">online</span>
            <span v-if="detail.account.banned" class="acp-chip bad">dauerhaft gebannt</span>
            <span v-else-if="detail.account.timeban" class="acp-chip bad">gesperrt bis {{ when(detail.account.timeban) }}</span>
            <span v-if="detail.account.adminLevel >= 2" class="acp-chip">Team, Stufe {{ detail.account.adminLevel }}</span>
          </div>
        </header>
        <div class="acp-body">
          <dl class="acp-kv">
            <dt>Registriert</dt><dd>{{ when(detail.account.registered) }}</dd>
            <dt>Discord-ID</dt><dd>{{ detail.account.discord ?? '–' }}</dd>
            <dt>Verwarnungen</dt><dd>{{ detail.account.warns }} aktiv</dd>
          </dl>
          <div class="acp-row actions">
            <template v-if="manage.warn">
              <input v-model.trim="f.warnReason" class="acp-input" placeholder="Grund der Verwarnung" maxlength="200" />
              <button class="btn btn-ghost btn-sm" :disabled="busy" @click="act({ action: 'warn', reason: f.warnReason })">Verwarnen</button>
            </template>
            <template v-if="manage.kick && detail.account.online">
              <button class="btn btn-ghost btn-sm" :disabled="busy" @click="ask('kick')">Kicken</button>
            </template>
          </div>
          <div v-if="manage.tban || manage.ban || manage.unban" class="acp-row actions">
            <template v-if="manage.tban">
              <input v-model.number="f.hours" class="acp-input small" type="number" min="1" max="8760" aria-label="Stunden" />
              <span class="acp-muted">Std.</span>
            </template>
            <input v-if="manage.tban || manage.ban" v-model.trim="f.banReason" class="acp-input" placeholder="Grund der Sperre" maxlength="200" />
            <button v-if="manage.tban" class="btn btn-ghost btn-sm" :disabled="busy" @click="act({ action: 'tban', hours: f.hours, reason: f.banReason })">Zeitbann</button>
            <button v-if="manage.ban" class="btn btn-danger btn-sm" :disabled="busy" @click="confirmThen('Dauerhaft bannen?', { action: 'ban', reason: f.banReason })">Dauerhaft bannen</button>
            <button v-if="manage.unban && (detail.account.banned || detail.account.timeban)" class="btn btn-ghost btn-sm" :disabled="busy" @click="act({ action: 'unban' })">Entbannen</button>
          </div>
          <p v-if="msg" class="acp-msg" :class="msg.ok ? 'ok' : 'bad'">{{ msg.text }}</p>
        </div>
      </section>

      <section v-for="c in detail.characters" :key="c.id" class="acp-panel">
        <header>
          <h3>{{ c.name }} <span class="acp-muted">· Charakter #{{ c.id }}</span></h3>
          <div class="acp-row tight">
            <span v-if="c.online" class="acp-chip on">online</span>
            <span v-if="c.inPrison" class="acp-chip warn">Gefängnis</span>
            <span class="acp-muted">zuletzt {{ when(c.lastLogin) }}</span>
          </div>
        </header>
        <div class="acp-body grid">
          <div>
            <dl class="acp-kv">
              <dt>Visum</dt><dd>{{ c.level }} <span class="acp-muted">({{ c.exp }} EP)</span></dd>
              <dt>Bargeld</dt><dd>{{ money(c.cash) }}</dd>
              <dt>Bank</dt><dd>{{ money(c.bank) }}</dd>
              <dt>Fraktion</dt><dd>{{ c.fraction ? `${c.fraction} · Rang ${c.fractionRank}` : '–' }}</dd>
              <dt>Business</dt><dd>{{ c.business ?? '–' }}</dd>
            </dl>
            <div v-if="manage.playerLicenses" class="lic">
              <span class="acp-muted">Lizenzen (Klick schaltet um)</span>
              <div class="acp-row tight">
                <button v-for="[k, label] in detail.licenseNames" :key="k" class="acp-chip toggle" :class="{ on: c.licenses[k] }" :disabled="busy" @click="act({ action: 'license', characterId: c.id, license: k, value: !c.licenses[k] })">{{ label }}</button>
              </div>
            </div>
            <div v-else class="lic acp-row tight">
              <span v-for="[k, label] in detail.licenseNames.filter(([k]) => c.licenses[k])" :key="k" class="acp-chip on">{{ label }}</span>
            </div>
          </div>
          <div class="forms">
            <form v-if="manage.playerMoney" class="acp-row" @submit.prevent="act({ action: 'money', characterId: c.id, kind: cf(c).kind, amount: cf(c).amount, reason: cf(c).reason })">
              <select v-model="cf(c).kind" class="acp-select" aria-label="Art"><option value="bank">Bank</option><option value="hand">Bargeld</option></select>
              <input v-model.number="cf(c).amount" class="acp-input small" type="number" placeholder="± Betrag" aria-label="Betrag" />
              <input v-model.trim="cf(c).reason" class="acp-input" placeholder="Grund" maxlength="200" aria-label="Grund" />
              <button class="btn btn-ghost btn-sm" :disabled="busy">Buchen</button>
            </form>
            <form v-if="manage.playerLevel" class="acp-row" @submit.prevent="act({ action: 'level', characterId: c.id, level: cf(c).level, exp: cf(c).exp })">
              <span class="acp-muted lbl">Visum</span>
              <input v-model.number="cf(c).level" class="acp-input small" type="number" min="1" max="500" aria-label="Visum" />
              <span class="acp-muted lbl">EP</span>
              <input v-model.number="cf(c).exp" class="acp-input small" type="number" min="0" aria-label="Erfahrung" />
              <button class="btn btn-ghost btn-sm" :disabled="busy">Setzen</button>
            </form>
            <form v-if="manage.playerFraction" class="acp-row" @submit.prevent="act({ action: 'fraction', characterId: c.id, fractionId: cf(c).fractionId, rank: cf(c).rank })">
              <select v-model.number="cf(c).fractionId" class="acp-select" aria-label="Fraktion">
                <option v-for="x in detail.fractions" :key="x.id" :value="x.id">{{ x.id ? `${x.id} · ${x.name}` : x.name }}</option>
              </select>
              <span class="acp-muted lbl">Rang</span>
              <input v-model.number="cf(c).rank" class="acp-input small" type="number" min="0" max="20" aria-label="Rang" />
              <button class="btn btn-ghost btn-sm" :disabled="busy">Setzen</button>
            </form>
          </div>
        </div>
      </section>

      <section class="acp-panel">
        <header><h3>Verwarnungen</h3></header>
        <div class="acp-body flush">
          <table class="acp-table">
            <tbody>
              <tr v-if="!detail.warnList.length"><td class="acp-muted">Keine Verwarnungen.</td></tr>
              <tr v-for="w in detail.warnList" :key="w.id" :class="{ old: w.revoked }">
                <td class="nowrap">{{ w.created }}</td>
                <td>{{ w.reason }}</td>
                <td class="nowrap acp-muted">{{ w.admin }}{{ w.revoked ? ' · aufgehoben' : '' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-if="manage.privacyExport || manage.privacyErase" class="acp-panel">
        <header><h3>Datenschutz (DSGVO)</h3></header>
        <div class="acp-body">
          <p class="acp-muted">Nur auf Anfrage der Person selbst (Ticket „Datenschutz“ oder E-Mail). Jeder Schritt steht im Admin-Log.</p>
          <div v-if="manage.privacyExport" class="acp-row actions">
            <button class="btn btn-ghost btn-sm" :disabled="busy" @click="downloadExport">Datenauskunft herunterladen (JSON)</button>
            <span class="acp-muted">alle gespeicherten Daten des Accounts und seiner Charaktere</span>
          </div>
          <template v-if="manage.privacyErase">
            <div class="acp-row actions">
              <button class="btn btn-ghost btn-sm" :disabled="busy" @click="loadPlan">Löschung prüfen</button>
            </div>
            <div v-if="plan" class="plan">
              <p v-if="plan.pending" class="acp-msg bad">
                Offener Löschauftrag seit {{ when(plan.pending.requestedAt) }} ({{ plan.pending.reason }}) – wird beim nächsten Serverneustart ausgeführt.
                <button class="btn btn-ghost btn-sm" :disabled="busy" @click="act({ action: 'eraseCancel' }).then(loadPlan)">Zurückziehen</button>
              </p>
              <template v-else>
                <dl class="acp-kv">
                  <dt>Charaktere</dt><dd>{{ plan.characters.map((c) => c.name).join(', ') || '–' }}</dd>
                  <dt>Wird gelöscht</dt><dd>{{ plan.counts.vehicles }} Fahrzeuge, {{ plan.counts.chats }} Chats, {{ plan.counts.posts }} IslaPic-Beiträge, {{ plan.counts.tickets }} Tickets, Inventare, Kontakte, Akten …</dd>
                  <dt>Wird freigegeben</dt><dd>{{ plan.counts.houses }} Häuser, {{ plan.counts.storages }} Lagerhallen</dd>
                  <dt>Bleibt</dt><dd>Protokolle bis zu ihrer automatischen Löschung{{ plan.keepAccount ? '; der Account mit Kennungen und Verwarnungen (gebannt)' : '' }}; Sicherungen bis zu ihrem Ablauf</dd>
                </dl>
                <p v-for="b in plan.blockers" :key="b" class="acp-msg bad">{{ b }}</p>
                <form v-if="!plan.blockers.length" class="acp-row actions" @submit.prevent="erase">
                  <input v-model.trim="f.eraseReason" class="acp-input" placeholder="Grund, z. B. Ticket #123" maxlength="200" aria-label="Grund" />
                  <input v-model.trim="f.eraseName" class="acp-input" :placeholder="`Zur Bestätigung: ${detail.account.name}`" maxlength="64" aria-label="Accountname zur Bestätigung" />
                  <button class="btn btn-danger btn-sm" :disabled="busy || f.eraseName !== detail.account.name">Löschauftrag anlegen</button>
                </form>
                <p v-if="!plan.blockers.length" class="acp-muted small-note">Der Spieler wird sofort getrennt und kann sich nicht mehr verbinden. Gelöscht wird beim nächsten Serverneustart (vorher wird gesichert).</p>
              </template>
            </div>
          </template>
          <p v-if="privacyMsg" class="acp-msg" :class="privacyMsg.ok ? 'ok' : 'bad'">{{ privacyMsg.text }}</p>
        </div>
      </section>
    </template>
  </div>
</template>

<script setup>
// ACPEDIT 18.12.2026: Spieler suchen, Account und Charaktere ansehen und – je nach Recht aus /rechte – bearbeiten.
// Der Spielserver prüft jede Aktion erneut (Recht und Zielschutz) und schreibt sie ins Admin-Log.
import { reactive, ref } from 'vue';
import { getJson, money, postJson } from '../../api';

const props = defineProps({ owner: Boolean, manage: { type: Object, default: () => ({}) } });
const manage = props.manage;

const q = ref('');
const list = ref([]);
const listError = ref('');
const detail = ref(null);
const busy = ref(false);
const msg = ref(null);
const f = reactive({ warnReason: '', banReason: '', hours: 24, eraseReason: '', eraseName: '' });
const plan = ref(null);
const privacyMsg = ref(null);
const forms = reactive({});
const when = (iso) => (iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–');

/** Formularwerte je Charakter (vorbelegt mit den aktuellen Werten) */
function cf(c) {
  if (!forms[c.id]) forms[c.id] = { kind: 'bank', amount: null, reason: '', level: c.level, exp: c.exp, fractionId: c.fractionId, rank: c.fractionRank };
  return forms[c.id];
}

async function search() {
  listError.value = '';
  busy.value = true;
  try {
    list.value = (await getJson(`/api/acp/verwaltung/spieler?suche=${encodeURIComponent(q.value)}`)).list;
    if (!list.value.length) listError.value = 'Niemand gefunden.';
  } catch (e) {
    listError.value = e.message;
  } finally {
    busy.value = false;
  }
}
async function open(id, keepMsg = false) {
  if (!keepMsg) msg.value = null;
  try {
    detail.value = await getJson(`/api/acp/verwaltung/spieler/detail?id=${id}`);
    if (plan.value && plan.value.account.id !== id) plan.value = null;
    if (!keepMsg) privacyMsg.value = null;
    for (const k of Object.keys(forms)) delete forms[k];
  } catch (e) {
    msg.value = { ok: false, text: e.message };
  }
}
async function act(body) {
  if (!detail.value) return;
  busy.value = true;
  msg.value = null;
  try {
    const r = await postJson('/api/acp/verwaltung/spieler', { ...body, targetAccountId: detail.value.account.id });
    msg.value = { ok: true, text: r.text };
    f.warnReason = '';
    await open(detail.value.account.id, true);
  } catch (e) {
    msg.value = { ok: false, text: e.message };
  } finally {
    busy.value = false;
  }
}
// PRIVACY 18.12.2026: Datenauskunft als Datei, Löschauftrag mit Vorschau und Namensbestätigung
async function downloadExport() {
  busy.value = true;
  privacyMsg.value = null;
  try {
    const r = await getJson(`/api/acp/verwaltung/spieler/datenauskunft?id=${detail.value.account.id}`);
    const blob = new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `islandv-datenauskunft-${detail.value.account.id}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    privacyMsg.value = { ok: true, text: `Datenauskunft erstellt (${Object.keys(r.data.tabellen).length} Tabellen).` };
  } catch (e) {
    privacyMsg.value = { ok: false, text: e.message };
  } finally {
    busy.value = false;
  }
}
async function loadPlan() {
  privacyMsg.value = null;
  try {
    plan.value = await getJson(`/api/acp/verwaltung/spieler/loeschung?id=${detail.value.account.id}`);
  } catch (e) {
    privacyMsg.value = { ok: false, text: e.message };
  }
}
async function erase() {
  if (!window.confirm(`Löschauftrag für ${detail.value.account.name} anlegen? Beim nächsten Serverneustart werden Charaktere und Spielinhalte endgültig gelöscht.`)) return;
  await act({ action: 'erase', reason: f.eraseReason, confirmName: f.eraseName });
  if (msg.value?.ok) {
    f.eraseReason = '';
    f.eraseName = '';
  }
  await loadPlan();
}
function confirmThen(question, body) {
  if (window.confirm(`${question} ${detail.value.account.name}`)) void act(body);
}
function ask(action) {
  const reason = window.prompt('Grund für den Kick:');
  if (reason) void act({ action, reason });
}
</script>

<style scoped>
.wide { width: 320px; max-width: 100%; }
.small { width: 96px; }
.short { max-height: 300px; }
.pick { cursor: pointer; }
.pick.sel td { background: rgba(79, 153, 195, 0.1); }
.tight { gap: 0.3rem; }
.actions { margin-top: 0.8rem; }
.grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 1.2rem; }
@media (max-width: 1000px) { .grid { grid-template-columns: 1fr; } }
.forms { display: flex; flex-direction: column; gap: 0.6rem; }
.lbl { font-size: 0.8rem; }
.lic { margin-top: 0.8rem; display: flex; flex-direction: column; gap: 0.35rem; }
.toggle { cursor: pointer; background: none; font: inherit; font-size: 0.74rem; font-weight: 700; }
.toggle:disabled { cursor: wait; }
tr.old td { opacity: 0.55; }
.plan { margin-top: 0.8rem; display: flex; flex-direction: column; gap: 0.5rem; }
.small-note { font-size: 0.8rem; }
</style>
