<template>
  <div class="tool acp-panel">
    <div class="head">
      <h3>{{ tool.label }}</h3>
      <span v-if="!tool.web" class="ingame">nur ingame (/settings)</span>
    </div>
    <p v-if="tool.hint" class="hint">{{ tool.hint }}</p>
    <p v-if="tool.info" class="info">{{ tool.info }}</p>
    <template v-if="tool.web">
      <div v-if="tool.actions.length" class="actions">
        <ToolAction v-for="a in tool.actions" :key="a.id" :action="a" :busy="busy" @run="(v) => run(a, v)" />
      </div>
      <div v-if="tool.listed" class="rows">
        <p v-if="!tool.rows.length" class="muted small">Keine Einträge.</p>
        <div v-for="r in tool.rows" :key="r.label" class="trow">
          <span class="rlabel">{{ r.label }}</span>
          <div class="ractions">
            <ToolAction v-for="a in r.actions" :key="a.id" :action="a" :busy="busy" small @run="(v) => run(a, v)" />
          </div>
        </div>
      </div>
    </template>
    <div v-if="result" class="msg" :class="result.ok ? 'ok' : 'bad'">{{ result.text }}</div>
  </div>
</template>

<script setup>
// ACP: Verwaltungs-Werkzeug wie in /settings. Der Server baut aus Aktion und Feldwerten den Befehl und prüft alles selbst.
import { ref } from 'vue';
import { postJson } from '../../api';
import ToolAction from './AcpToolAction.vue';

const props = defineProps({ tool: { type: Object, required: true } });
const emit = defineEmits(['changed']);
const busy = ref(false);
const result = ref(null);

async function run(a, values) {
  if (a.confirm && !window.confirm(a.confirm)) return;
  busy.value = true;
  result.value = null;
  try {
    const r = await postJson('/api/acp/tool', { key: props.tool.key, actionId: a.id, values });
    result.value = { ok: true, text: r.text };
    emit('changed');
  } catch (e) {
    result.value = { ok: false, text: e.message };
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.tool { background: var(--surface); border: 1px solid var(--border); border-top: 2px solid var(--accent); border-radius: var(--radius); padding: 1rem 1.1rem; margin-bottom: 1rem; }
.head { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5rem; }
.head h3 { margin: 0 0 0.3rem; font-size: 1.05rem; }
.ingame { font-size: 0.78rem; color: var(--text-3); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.1rem 0.45rem; white-space: nowrap; }
.hint, .info { color: var(--text-2); font-size: 0.88rem; margin: 0.2rem 0 0.6rem; }
.info { color: var(--text); }
.actions { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.8rem; }
.rows { border-top: 1px solid var(--border); }
.trow { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.4rem 1rem; padding: 0.55rem 0; border-bottom: 1px solid var(--border); }
.rlabel { font-weight: 600; }
.ractions { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.small { font-size: 0.85rem; }
.msg { margin-top: 0.7rem; font-size: 0.88rem; }
.msg.ok { color: var(--ok); }
.msg.bad { color: var(--danger); }
</style>
