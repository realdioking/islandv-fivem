<template>
  <section id="regelwerk" class="section alt">
    <div class="container">
      <div class="eyebrow">Regelwerk</div>
      <h2 class="section-title">Unsere Regeln</h2>
      <p class="section-lead">Es gilt dasselbe Regelwerk wie im Discord. Mit „Akzeptieren“ im Discord bestätigst du es – erst danach kannst du einen Account erstellen.</p>
      <p v-if="error" class="notice error">Das Regelwerk konnte nicht geladen werden. Du findest es auch in unserem Discord.</p>
      <div v-else class="rules">
        <details v-for="(s, i) in sections" :key="s.title" class="rule" :open="i === 0">
          <summary>{{ s.title }}</summary>
          <!-- rulesHtml escaped zuerst, dann nur **fett** und Zeilenumbrüche -->
          <div class="body" v-html="rulesHtml(s.text)" />
        </details>
      </div>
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
.rules { display: grid; gap: 0.7rem; }
.rule { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); }
.rule summary { cursor: pointer; padding: 1rem 1.3rem; font-weight: 700; list-style: none; display: flex; justify-content: space-between; }
.rule summary::after { content: '+'; color: var(--accent); font-size: 1.3rem; line-height: 1; }
.rule[open] summary::after { content: '–'; }
.rule summary::-webkit-details-marker { display: none; }
.body { padding: 0 1.3rem 1.2rem; color: var(--text-2); }
.body :deep(strong) { color: var(--text); }
</style>
