<template>
  <section class="page">
    <div class="container narrow">
      <span class="tag">Regelwerk</span>
      <h1 class="page-title">Unsere Regeln</h1>
      <p class="muted">Es gilt dasselbe Regelwerk im Discord und auf dem Gameserver. Mit „Akzeptieren“ im Discord bestätigst du es – erst danach kannst du einen Account erstellen.</p>
      <p v-if="error" class="notice error">Das Regelwerk konnte nicht geladen werden. Du findest es auch in unserem Discord.</p>
      <details v-for="(s, i) in sections" v-else :key="s.title" class="rule" :open="i === 0">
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
.narrow { max-width: 900px; }
.muted { margin-bottom: 2rem; }
.rule { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); margin-bottom: 0.6rem; }
.rule summary { cursor: pointer; padding: 1rem 1.2rem; font-weight: 700; list-style: none; display: flex; justify-content: space-between; }
.rule summary::after { content: '+'; color: var(--accent-light); font-size: 1.3rem; line-height: 1; }
.rule[open] summary::after { content: '–'; }
.rule summary::-webkit-details-marker { display: none; }
.body { padding: 0 1.2rem 1.2rem; color: var(--text-2); }
.body :deep(strong) { color: var(--text); }
</style>
