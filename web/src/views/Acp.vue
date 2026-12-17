<template>
  <section class="page">
    <div class="container">
      <span class="tag">ACP</span>
      <h1 class="page-title">Admin Control Panel</h1>

      <p v-if="state === 'loading'" class="muted">Lade …</p>
      <div v-else-if="state === 'guest'" class="card narrow">
        <h2>Anmelden</h2>
        <p class="muted">Das ACP nutzt denselben Discord-Login wie das UCP. Welche Bereiche du siehst, hängt von deinem Adminrang und deinen Rechten ab, genau wie ingame.</p>
        <RouterLink to="/ucp" class="btn btn-primary">Zum Login</RouterLink>
      </div>
      <p v-else-if="state === 'error'" class="notice error">{{ errorText }}</p>
      <p v-else-if="state === 'denied'" class="notice">Angemeldet als {{ me.name }}. Für das ACP fehlen dir die Rechte. Freigegeben wird es wie /settings ingame (Rechte-Panel /rechte).</p>

      <div v-else-if="state === 'ready'" class="acp">
        <aside class="side">
          <input v-model.trim="search" class="search" type="search" placeholder="Einstellung suchen …" aria-label="Einstellung suchen" />
          <nav v-for="a in areas" :key="a.name" class="area">
            <div class="area-name">{{ a.name }}</div>
            <button v-for="c in catsOf(a.name)" :key="c.name" class="cat" :class="{ active: !search && c.name === current }" @click="pick(c.name)">
              {{ c.name }} <span class="count">{{ c.settings.length + c.tools.length }}</span>
            </button>
          </nav>
          <nav v-if="rankFractions.length" class="area">
            <div class="area-name">Fraktionen</div>
            <button class="cat" :class="{ active: !search && current === RANKS }" @click="pick(RANKS)">{{ RANKS }}</button>
          </nav>
        </aside>

        <div class="main">
          <div class="bar">
            <h2>{{ search ? `Suche: „${search}“` : current }}</h2>
            <span class="muted small">Angemeldet als {{ me.name }} · Änderungen gelten sofort auf dem Server und stehen im Admin-Log.</span>
          </div>
          <AcpRanks v-if="!search && current === RANKS" :fractions="rankFractions" />
          <template v-else>
          <AcpTool v-for="t in shownTools" :key="t.key" :tool="t" @changed="reload" />
          <p v-if="!shown.length && !shownTools.length" class="muted">Keine Einstellung gefunden.</p>
          <template v-for="(grp, gi) in groupsOf(shown)" :key="gi">
            <h3 v-if="grp.name" class="group">{{ grp.name }}</h3>
            <div v-for="s in grp.items" :key="s.key" class="row" :class="{ changed: s.overridden }">
              <div class="info">
                <div class="label">{{ s.short || s.label }}</div>
                <div v-if="s.hint" class="hint">{{ s.hint }}</div>
                <div class="meta">Standard: {{ show(s, s.default) }}<template v-if="search"> · {{ s.category }}</template></div>
              </div>
              <div class="edit">
                <label v-if="s.type === 'bool'" class="switch">
                  <input type="checkbox" :checked="draft[s.key]" @change="draft[s.key] = $event.target.checked" />
                  <span>{{ draft[s.key] ? 'an' : 'aus' }}</span>
                </label>
                <select v-else-if="s.type === 'choice'" v-model="draft[s.key]">
                  <option v-for="[v, l] in s.choices" :key="v" :value="v">{{ l }}</option>
                </select>
                <input v-else v-model="draft[s.key]" type="number" :min="s.min" :max="s.max" :step="s.type === 'int' ? 1 : 'any'" />
                <button class="btn btn-primary btn-sm" :disabled="busy[s.key] || !dirty(s)" @click="save(s)">Speichern</button>
                <button v-if="s.overridden" class="btn btn-ghost btn-sm" :disabled="busy[s.key]" title="Auf Standard zurücksetzen" @click="reset(s)">Standard</button>
              </div>
              <div v-if="msg[s.key]" class="msg" :class="msg[s.key].ok ? 'ok' : 'bad'">{{ msg[s.key].text }}</div>
            </div>
          </template>
          </template>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
// ACP 17.12.2026 (ADR-049): Einstellungen wie /settings ingame. Alles läuft signiert über den Spielserver, der Rechte
// prüft, Werte kontrolliert und ins Admin-Log schreibt. Werkzeuge (Adminränge, Fraktionen …) und Rangbezeichnungen
// laufen über dieselbe Logik wie ingame; Werkzeuge mit Spielerposition zeigt das ACP als „nur ingame“.
import { computed, onMounted, reactive, ref } from 'vue';
import { getJson, postJson } from '../api';
import AcpRanks from '../components/AcpRanks.vue';
import AcpTool from '../components/AcpTool.vue';

const RANKS = 'Rangbezeichnungen';
const rankFractions = ref([]);

const state = ref('loading');
const errorText = ref('');
const me = ref(null);
const areas = ref([]);
const categories = ref([]);
const current = ref('');
const search = ref('');
const draft = reactive({});
const busy = reactive({});
const msg = reactive({});

const catsOf = (area) => categories.value.filter((c) => c.area === area);
const all = computed(() => categories.value.flatMap((c) => c.settings.map((s) => ({ ...s, category: c.name }))));
const shown = computed(() => {
  const q = search.value.toLowerCase();
  if (q) return all.value.filter((s) => `${s.label} ${s.hint} ${s.key} ${s.category}`.toLowerCase().includes(q)).slice(0, 80);
  return all.value.filter((s) => s.category === current.value);
});
const shownTools = computed(() => {
  const q = search.value.toLowerCase();
  const tools = categories.value.flatMap((c) => c.tools.map((t) => ({ ...t, category: c.name })));
  if (q) return tools.filter((t) => `${t.label} ${t.hint} ${t.category}`.toLowerCase().includes(q));
  return tools.filter((t) => t.category === current.value);
});
function groupsOf(list) {
  const out = [];
  for (const s of list) {
    const name = search.value ? '' : s.group || '';
    const last = out[out.length - 1];
    if (last && last.name === name) last.items.push(s);
    else out.push({ name, items: [s] });
  }
  return out;
}
const show = (s, v) => (s.type === 'bool' ? (v ? 'an' : 'aus') : s.type === 'choice' ? (s.choices.find(([c]) => c === v)?.[1] ?? v) : String(v));
const dirty = (s) => String(draft[s.key]) !== String(s.value);
function pick(name) {
  current.value = name;
  search.value = '';
}

function apply(data) {
  areas.value = data.areas;
  categories.value = data.categories.map((c) => ({ ...c, tools: c.tools ?? [] }));
  rankFractions.value = data.rankEditor?.fractions ?? [];
  for (const c of data.categories) for (const s of c.settings) draft[s.key] = s.value;
  if (current.value !== RANKS && !categories.value.some((c) => c.name === current.value)) current.value = categories.value[0]?.name ?? '';
}
async function reload() {
  apply(await getJson('/api/acp/settings'));
}
async function send(s, value) {
  busy[s.key] = true;
  msg[s.key] = null;
  try {
    await postJson('/api/acp/settings', { key: s.key, value });
    await reload();
    msg[s.key] = { ok: true, text: 'Gespeichert – gilt ab sofort.' };
  } catch (e) {
    msg[s.key] = { ok: false, text: e.message };
  } finally {
    busy[s.key] = false;
  }
}
const save = (s) => send(s, s.type === 'bool' ? (draft[s.key] ? 'true' : 'false') : String(draft[s.key]));
const reset = (s) => send(s, null);

onMounted(async () => {
  try {
    me.value = await getJson('/api/acp/me');
    if (!me.value.rights?.settings) return (state.value = 'denied');
    await reload();
    state.value = 'ready';
  } catch (e) {
    if (e.status === 401) state.value = 'guest';
    else {
      errorText.value = e.message;
      state.value = 'error';
    }
  }
});
</script>

<style scoped>
.narrow { max-width: 560px; }
.acp { display: grid; grid-template-columns: 270px 1fr; gap: 1.5rem; align-items: start; }
@media (max-width: 860px) { .acp { grid-template-columns: 1fr; } }
.side { background: var(--surface); border: 1px solid var(--border); border-top: 2px solid var(--accent); border-radius: var(--radius); padding: 0.8rem; position: sticky; top: 84px; max-height: calc(100vh - 100px); overflow: auto; }
@media (max-width: 860px) { .side { position: static; max-height: 320px; } }
.search, select, input[type='number'] { width: 100%; background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.5rem 0.65rem; font: inherit; }
.search { margin-bottom: 0.8rem; }
.search:focus, select:focus, input:focus { outline: none; border-color: var(--accent-bright); }
.area { margin-bottom: 0.7rem; }
.area-name { font-size: 0.72rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-3); padding: 0.3rem 0.4rem; }
.cat { display: flex; justify-content: space-between; width: 100%; text-align: left; background: none; border: 0; color: var(--text-2); padding: 0.4rem 0.55rem; border-radius: var(--radius); font: inherit; font-size: 0.92rem; cursor: pointer; }
.cat:hover { background: rgba(255, 255, 255, 0.04); color: #fff; }
.cat.active { background: var(--accent); color: #fff; }
.count { color: var(--text-3); font-size: 0.8rem; }
.cat.active .count { color: var(--accent-light); }
.bar { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.5rem; margin-bottom: 1rem; }
.bar h2 { margin: 0; }
.small { font-size: 0.85rem; }
.group { font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--accent-light); margin: 1.4rem 0 0.5rem; }
.row { display: grid; grid-template-columns: 1fr auto; gap: 0.4rem 1rem; align-items: center; background: var(--surface); border: 1px solid var(--border); border-left: 3px solid transparent; border-radius: var(--radius); padding: 0.75rem 1rem; margin-bottom: 0.5rem; }
.row.changed { border-left-color: var(--accent-bright); }
.label { font-weight: 700; }
.hint, .meta { color: var(--text-2); font-size: 0.85rem; }
.meta { color: var(--text-3); }
.edit { display: flex; gap: 0.4rem; align-items: center; }
.edit select, .edit input[type='number'] { width: 170px; }
.switch { display: inline-flex; gap: 0.45rem; align-items: center; min-width: 80px; cursor: pointer; }
.switch input { width: 18px; height: 18px; accent-color: var(--accent-bright); }
.msg { grid-column: 1 / -1; font-size: 0.85rem; }
.msg.ok { color: var(--ok); }
.msg.bad { color: var(--danger); }
@media (max-width: 600px) { .row { grid-template-columns: 1fr; } .edit { flex-wrap: wrap; } }
</style>
