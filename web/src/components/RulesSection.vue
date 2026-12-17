<template>
  <section id="regelwerk" class="block">
    <div class="bar section-bar">Regelwerk</div>
    <p class="muted lead">Es gilt dasselbe Regelwerk wie im Discord. Mit „Akzeptieren“ im Discord bestätigst du es – erst danach kannst du einen Account erstellen.</p>
    <p v-if="error" class="notice error">Das Regelwerk konnte nicht geladen werden. Du findest es auch in unserem Discord.</p>
    <div v-else class="rows">
      <details v-for="(s, i) in sections" :key="s.title" class="rule" :open="i === 0">
        <summary>{{ s.title }}</summary>
        <!-- rulesHtml escaped zuerst, dann nur **fett** und Zeilenumbrüche -->
        <div class="body" v-html="rulesHtml(s.text)" />
      </details>
    </div>
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { getJson, rulesHtml } from '../api';

const sections = ref([]);
const error = ref(false);
onMounted(async () => {
  try {
    sections.value = await getJson('/api/rules');
  } catch {
    error.value = true;
  }
});
</script>

<style scoped>
.lead { margin: 0.6rem 0 0.8rem; font-size: 0.92rem; }
.rule { background: var(--surface); }
.rule summary { cursor: pointer; padding: 0.85rem 1.1rem; list-style: none; display: flex; justify-content: space-between; color: var(--text); }
.rule summary:hover { background: var(--surface-2); }
.rule summary::after { content: '+'; color: var(--accent-light); font-size: 1.2rem; line-height: 1; }
.rule[open] summary::after { content: '–'; }
.rule summary::-webkit-details-marker { display: none; }
.body { padding: 0 1.1rem 1.1rem; color: var(--text-2); font-size: 0.93rem; }
.body :deep(strong) { color: var(--text); }
</style>
