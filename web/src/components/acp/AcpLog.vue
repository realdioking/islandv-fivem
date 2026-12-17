<template>
  <section class="acp-panel">
    <header>
      <h3>Admin-Log</h3>
      <form class="acp-row" @submit.prevent="go(0)">
        <input v-model.trim="search" class="acp-input" type="search" placeholder="Typ, Text oder Admin …" maxlength="64" aria-label="Log durchsuchen" />
        <button class="btn btn-ghost btn-sm" :disabled="busy">Suchen</button>
      </form>
    </header>
    <p v-if="error" class="acp-body acp-msg bad">{{ error }}</p>
    <div class="acp-body flush acp-scroll">
      <table class="acp-table">
        <thead><tr><th>Zeit</th><th>Admin</th><th>Typ</th><th>Eintrag</th></tr></thead>
        <tbody>
          <tr v-if="!busy && !entries.length"><td colspan="4" class="acp-muted">Keine Einträge.</td></tr>
          <tr v-for="e in entries" :key="e.id">
            <td class="nowrap">{{ when(e.time) }}</td>
            <td class="nowrap">{{ e.admin }}</td>
            <td><span class="acp-chip" :class="{ on: e.text.includes('(ACP)') }">{{ e.type }}</span></td>
            <td>{{ e.text }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="acp-body acp-row pager">
      <button class="btn btn-ghost btn-sm" :disabled="busy || page === 0" @click="go(page - 1)">Neuere</button>
      <span class="acp-muted">Seite {{ page + 1 }}</span>
      <button class="btn btn-ghost btn-sm" :disabled="busy || !more" @click="go(page + 1)">Ältere</button>
    </div>
  </section>
</template>

<script setup>
// ACP: Admin-Log lesen und durchsuchen (Recht acp.adminlog). Einträge aus dem ACP sind blau markiert.
import { onMounted, ref } from 'vue';
import { getJson } from '../../api';

const entries = ref([]);
const page = ref(0);
const more = ref(false);
const search = ref('');
const busy = ref(false);
const error = ref('');
const when = (iso) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

async function go(p) {
  busy.value = true;
  error.value = '';
  try {
    const r = await getJson(`/api/acp/log?seite=${p}&suche=${encodeURIComponent(search.value)}`);
    entries.value = r.entries;
    more.value = r.more;
    page.value = r.page;
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
onMounted(() => go(0));
</script>

<style scoped>
.pager { justify-content: center; border-top: 1px solid var(--border); }
</style>
