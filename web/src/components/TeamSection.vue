<template>
  <section id="team" class="section">
    <div class="container">
      <div class="eyebrow">Unser Team</div>
      <h2 class="section-title">Die Menschen hinter IslandV</h2>
      <p class="section-lead">Fragen, Probleme oder Ideen? Unser Team hilft dir im Discord-Support oder ingame mit /support.</p>
      <p v-if="state === 'error'" class="notice">Die Teamliste ist gerade nicht verfügbar.</p>
      <p v-else-if="state === 'loading'" class="muted">Lade Team …</p>
      <div v-else class="grid">
        <article v-for="g in groups" :key="g.rank" class="card group" :style="{ '--rank': g.color || 'var(--accent)' }">
          <h3>{{ g.rank }}</h3>
          <ul>
            <li v-for="m in g.members" :key="m">{{ m }}</li>
          </ul>
        </article>
      </div>
    </div>
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { getJson } from '../api';

const groups = ref([]);
const state = ref('loading');
onMounted(async () => {
  try {
    groups.value = await getJson('/api/team');
    state.value = 'ok';
  } catch {
    state.value = 'error';
  }
});
</script>

<style scoped>
.group { border-top: 3px solid var(--rank); }
.group h3 { color: var(--rank); font-size: 1.1rem; }
ul { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.3rem; }
li { color: var(--text); }
</style>
