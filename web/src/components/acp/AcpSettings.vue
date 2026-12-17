<template>
  <p v-if="!loaded" class="acp-muted">Lade …</p>
  <div v-else class="settings">
    <aside class="cats">
      <input v-model.trim="search" class="acp-input search" type="search" placeholder="Einstellung suchen …" aria-label="Einstellung suchen" />
      <nav v-for="a in areas" :key="a.name" class="area">
        <div class="area-name">{{ a.name }}</div>
        <button v-for="c in catsOf(a.name)" :key="c.name" class="cat" :class="{ active: !search && c.name === current }" @click="pick(c.name)">
          <span>{{ c.name }}</span><span class="count">{{ c.settings.length + c.tools.length }}</span>
        </button>
      </nav>
      <nav v-if="rankFractions.length" class="area">
        <div class="area-name">Fraktionen</div>
        <button class="cat" :class="{ active: !search && current === RANKS }" @click="pick(RANKS)"><span>{{ RANKS }}</span></button>
      </nav>
    </aside>

    <div class="list">
      <h3 class="title">{{ search ? `Suche: „${search}“` : current }}</h3>
      <AcpRanks v-if="!search && current === RANKS" :fractions="rankFractions" />
      <template v-else>
        <AcpTool v-for="t in shownTools" :key="t.key" :tool="t" @changed="reload" />
        <p v-if="!shown.length && !shownTools.length" class="acp-muted">Nichts gefunden.</p>
        <section v-for="(grp, gi) in groupsOf(shown)" :key="gi" class="acp-panel">
          <header v-if="grp.name"><h3>{{ grp.name }}</h3></header>
          <div v-for="s in grp.items" :key="s.key" class="row" :class="{ changed: s.overridden }">
            <div class="info">
              <div class="label">{{ s.short || s.label }} <span v-if="s.overridden" class="acp-chip on">geändert</span></div>
              <div v-if="s.hint" class="hint">{{ s.hint }}</div>
              <div class="meta">Standard: {{ show(s, s.default) }}<template v-if="search"> · {{ s.category }}</template></div>
            </div>
            <div class="edit">
              <label v-if="s.type === 'bool'" class="switch">
                <input type="checkbox" :checked="draft[s.key]" @change="draft[s.key] = $event.target.checked" />
                <span>{{ draft[s.key] ? 'an' : 'aus' }}</span>
              </label>
              <select v-else-if="s.type === 'choice'" v-model="draft[s.key]" class="acp-select">
                <option v-for="[v, l] in s.choices" :key="v" :value="v">{{ l }}</option>
              </select>
              <input v-else v-model="draft[s.key]" class="acp-input" type="number" :min="s.min" :max="s.max" :step="s.type === 'int' ? 1 : 'any'" />
              <button class="btn btn-primary btn-sm" :disabled="busy[s.key] || !dirty(s)" @click="save(s)">Speichern</button>
              <button v-if="s.overridden" class="btn btn-ghost btn-sm" :disabled="busy[s.key]" title="Auf Standard zurücksetzen" @click="reset(s)">Standard</button>
            </div>
            <div v-if="msg[s.key]" class="acp-msg" :class="msg[s.key].ok ? 'ok' : 'bad'">{{ msg[s.key].text }}</div>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<script setup>
// ACP: alles aus /settings – Einstellungen, Verwaltungs-Werkzeuge, Rangbezeichnungen. Der Spielserver prüft und loggt.
import { computed, onMounted, reactive, ref } from 'vue';
import { getJson, postJson } from '../../api';
import AcpRanks from './AcpRanks.vue';
import AcpTool from './AcpTool.vue';

const RANKS = 'Rangbezeichnungen';
const loaded = ref(false);
const rankFractions = ref([]);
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
  loaded.value = true;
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
const emit = defineEmits(['error']);
onMounted(() => reload().catch((e) => emit('error', e)));
</script>

<style scoped>
.settings { display: grid; grid-template-columns: 240px 1fr; gap: 1.2rem; align-items: start; }
@media (max-width: 960px) { .settings { grid-template-columns: 1fr; } }
.cats { position: sticky; top: 84px; max-height: calc(100vh - 100px); overflow: auto; padding-right: 0.3rem; }
@media (max-width: 960px) { .cats { position: static; max-height: 300px; } }
.search { width: 100%; margin-bottom: 0.8rem; }
.area { margin-bottom: 0.6rem; }
.area-name { font-size: 0.7rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-3); padding: 0.25rem 0.5rem; }
.cat { display: flex; justify-content: space-between; gap: 0.5rem; width: 100%; text-align: left; background: none; border: 0; border-left: 2px solid transparent; color: var(--text-2); padding: 0.35rem 0.5rem; font: inherit; font-size: 0.9rem; cursor: pointer; }
.cat:hover { color: #fff; background: rgba(255, 255, 255, 0.03); }
.cat.active { color: #fff; border-left-color: var(--accent-bright); background: rgba(79, 153, 195, 0.08); }
.count { color: var(--text-3); font-size: 0.78rem; font-variant-numeric: tabular-nums; }
.title { margin: 0 0 0.8rem; font-size: 1.15rem; }
.row { display: grid; grid-template-columns: 1fr auto; gap: 0.35rem 1rem; align-items: center; padding: 0.75rem 1rem; border-bottom: 1px solid var(--border); border-left: 2px solid transparent; }
.row:last-child { border-bottom: 0; }
.row.changed { border-left-color: var(--accent-bright); }
.label { font-weight: 700; display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
.hint, .meta { color: var(--text-2); font-size: 0.85rem; }
.meta { color: var(--text-3); }
.edit { display: flex; gap: 0.4rem; align-items: center; }
.edit .acp-select, .edit .acp-input { width: 170px; }
.switch { display: inline-flex; gap: 0.45rem; align-items: center; min-width: 80px; cursor: pointer; }
.switch input { width: 18px; height: 18px; accent-color: var(--accent-bright); }
.row .acp-msg { grid-column: 1 / -1; margin: 0; }
@media (max-width: 600px) { .row { grid-template-columns: 1fr; } .edit { flex-wrap: wrap; } }
</style>
