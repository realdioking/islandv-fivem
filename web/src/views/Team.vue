<template>
  <section class="page">
    <div class="container">
      <span class="tag">Unser Team</span>
      <h1 class="page-title">Die Menschen hinter IslandV</h1>
      <p class="muted lead">Fragen, Probleme oder Ideen? Unser Team hilft dir im Discord-Support oder ingame mit /support.</p>
      <p v-if="state === 'error'" class="notice">Die Teamliste ist gerade nicht verfügbar.</p>
      <p v-else-if="state === 'loading'" class="muted">Lade Team …</p>
      <div v-for="g in groups" v-else :key="g.rank" class="group">
        <h2 :style="{ color: g.color || 'var(--accent-light)' }">{{ g.rank }} <span class="count">{{ g.members.length }}</span></h2>
        <div class="members">
          <div v-for="m in g.members" :key="m" class="card hover member" :style="{ borderTopColor: g.color || 'var(--accent)' }">
            <span class="avatar" :style="{ background: g.color || 'var(--accent)' }">{{ m.slice(0, 2).toUpperCase() }}</span>
            <div>
              <strong>{{ m }}</strong>
              <small>{{ g.rank }}</small>
            </div>
          </div>
        </div>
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
.lead { margin-bottom: 2.5rem; }
.group { margin-bottom: 2.2rem; }
.group h2 { font-size: 1.3rem; display: flex; align-items: center; gap: 0.6rem; }
.count { font-size: 0.8rem; background: var(--surface-2); color: var(--text-2); padding: 0.1rem 0.5rem; border-radius: var(--radius); }
.members { display: grid; gap: 0.8rem; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
.member { display: flex; align-items: center; gap: 0.8rem; padding: 1rem; border-top: 3px solid; }
.member small { display: block; color: var(--text-3); }
</style>
