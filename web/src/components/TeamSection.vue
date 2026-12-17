<template>
  <section id="team" class="block">
    <div class="bar section-bar">Unser Team</div>
    <p class="muted lead">Fragen, Probleme oder Ideen? Unser Team hilft dir im Discord-Support oder ingame mit /support.</p>
    <p v-if="state === 'error'" class="notice">Die Teamliste ist gerade nicht verfügbar.</p>
    <p v-else-if="state === 'loading'" class="muted">Lade Team …</p>
    <div v-else class="grid">
      <article v-for="g in groups" :key="g.rank" class="group" :style="{ '--rank': g.color || 'var(--accent-light)' }">
        <h3>{{ g.rank }}</h3>
        <div v-for="m in g.members" :key="m" class="member">
          <span class="avatar" :style="{ background: g.color || 'var(--accent)' }">{{ m.slice(0, 2).toUpperCase() }}</span>
          <span>{{ m }}</span>
        </div>
      </article>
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
.lead { margin: 0.6rem 0 0.8rem; font-size: 0.92rem; }
.group { background: var(--surface); padding: 0.9rem 1rem; border-top: 2px solid var(--rank); }
.group h3 { color: var(--rank); font-size: 1rem; margin-bottom: 0.6rem; }
.member { display: flex; align-items: center; gap: 0.6rem; padding: 0.3rem 0; }
</style>
