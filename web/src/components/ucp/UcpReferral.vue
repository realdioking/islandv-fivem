<template>
  <div>
    <p v-if="error" class="notice">{{ error }}</p>
    <p v-else-if="!data" class="muted">Lade …</p>
    <template v-else>
      <p v-if="!data.enabled" class="notice">Spieler werben Spieler ist derzeit ausgeschaltet.</p>
      <div class="cols">
        <section class="box">
          <h3>Dein Werbe-Code</h3>
          <div class="code-row">
            <code class="code">{{ data.code }}</code>
            <button class="btn btn-ghost btn-sm" @click="copy">{{ copied ? 'Kopiert' : 'Kopieren' }}</button>
          </div>
          <p class="muted small">Gib den Code an Freunde weiter. Sie tragen ihn beim Anlegen ihres ersten Charakters ein (oder in den ersten {{ data.entryDays }} Tagen nach der Account-Erstellung hier im UCP).</p>
          <table class="steps">
            <thead><tr><th>Wann</th><th class="num">Du</th><th class="num">Dein Freund</th></tr></thead>
            <tbody>
              <tr v-for="s in data.steps" :key="s.step">
                <td>{{ s.step === 0 ? 'Charakter erstellt' : `Visum ${s.level} erreicht` }}</td>
                <td class="num">{{ money(s.referrer) }}</td>
                <td class="num">{{ money(s.referred) }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="box">
          <h3>Geworbene Spieler <span class="muted small">({{ data.referred.length }})</span></h3>
          <div class="sum">
            <div><span class="muted small">Erhalten</span><strong>{{ money(data.earned) }}</strong></div>
            <div v-if="data.open"><span class="muted small">Offen (bis du einen Charakter hast)</span><strong>{{ money(data.open) }}</strong></div>
          </div>
          <p v-if="!data.referred.length" class="muted">Noch niemand geworben.</p>
          <ul v-else class="list">
            <li v-for="r in data.referred" :key="r.name">
              <span>{{ r.name }} <span class="muted small">· seit {{ date(r.since) }}</span></span>
              <span class="progress" :title="`${r.steps} von ${data.steps.length} Stufen`">
                <i v-for="n in data.steps.length" :key="n" :class="{ on: n <= r.steps }"></i>
                <span class="muted small">Visum {{ r.level || '–' }}</span>
              </span>
            </li>
          </ul>
        </section>
      </div>

      <section class="box enter">
        <h3>Geworben worden?</h3>
        <p v-if="data.referrer" class="muted">Du wurdest von <strong>{{ data.referrer }}</strong> geworben.</p>
        <form v-else-if="data.canEnter.ok" class="code-row" @submit.prevent="enter">
          <input v-model.trim="code" class="field" maxlength="12" placeholder="Werbe-Code eines Freundes" required aria-label="Werbe-Code" />
          <button class="btn btn-primary btn-sm" :disabled="busy">Eintragen</button>
        </form>
        <p v-else class="muted">{{ data.canEnter.reason }}</p>
        <p v-if="msg" class="small" :class="msg.ok ? 'ok' : 'bad'">{{ msg.text }}</p>
      </section>
    </template>
  </div>
</template>

<script setup>
// REFERRAL 18.12.2026: eigener Werbe-Code, Stufen, geworbene Spieler, Code nachträglich eintragen (über den Spielserver).
import { onMounted, ref } from 'vue';
import { date, getJson, money, postJson } from '../../api';

const data = ref(null);
const error = ref('');
const code = ref('');
const busy = ref(false);
const msg = ref(null);
const copied = ref(false);

async function load() {
  try {
    data.value = await getJson('/api/ucp/referral');
  } catch (e) {
    error.value = e.status === 503 || e.status === 502 ? 'Spieler werben Spieler ist gerade nicht erreichbar (Spielserver offline).' : e.message;
  }
}
async function enter() {
  busy.value = true;
  msg.value = null;
  try {
    msg.value = { ok: true, text: (await postJson('/api/ucp/referral', { code: code.value })).text };
    await load();
  } catch (e) {
    msg.value = { ok: false, text: e.message };
  } finally {
    busy.value = false;
  }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(data.value.code);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1500);
  } catch {
    /* Zwischenablage nicht erlaubt – Code ist sichtbar */
  }
}
onMounted(load);
</script>

<style scoped>
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 1rem; }
.box { background: var(--surface); border: 1px solid var(--border); border-top: 2px solid var(--accent); border-radius: var(--radius); padding: 1.1rem 1.2rem; }
.box h3 { margin: 0 0 0.8rem; font-size: 1.05rem; }
.enter { margin-top: 1rem; }
.code-row { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
.code { font: 700 1.5rem/1 ui-monospace, Consolas, monospace; letter-spacing: 0.18em; background: var(--bg); border: 1px dashed var(--accent-light); padding: 0.55rem 0.9rem; border-radius: var(--radius); color: #fff; }
.field { background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.5rem 0.7rem; font: inherit; text-transform: uppercase; letter-spacing: 0.1em; }
.field:focus { outline: none; border-color: var(--accent-bright); }
.small { font-size: 0.86rem; }
.steps { width: 100%; border-collapse: collapse; font-size: 0.9rem; margin-top: 0.6rem; }
.steps th { text-align: left; font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-3); padding: 0.35rem 0; border-bottom: 1px solid var(--border); }
.steps td { padding: 0.4rem 0; border-bottom: 1px solid var(--border); }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.sum { display: flex; gap: 2rem; margin-bottom: 0.8rem; }
.sum div { display: flex; flex-direction: column; }
.sum strong { font-size: 1.25rem; }
.list { list-style: none; margin: 0; padding: 0; }
.list li { display: flex; justify-content: space-between; gap: 1rem; padding: 0.45rem 0; border-bottom: 1px solid var(--border); flex-wrap: wrap; }
.progress { display: inline-flex; gap: 3px; align-items: center; }
.progress i { width: 14px; height: 6px; border-radius: 2px; background: var(--bg-3); border: 1px solid var(--border); }
.progress i.on { background: var(--accent-bright); border-color: var(--accent-bright); }
.progress .small { margin-left: 0.4rem; }
.ok { color: var(--ok); }
.bad { color: var(--danger); }
</style>
