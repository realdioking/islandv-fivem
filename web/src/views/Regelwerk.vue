<template>
  <section class="page">
    <div class="container narrow">
      <span class="tag">Regelwerk</span>
      <h1 class="page-title">Unsere Regeln</h1>
      <p class="muted lead">Mit „Akzeptieren“ im Discord bestätigst du das gesamte Regelwerk – erst danach kannst du einen Account erstellen. Unwissenheit schützt nicht vor Strafe.</p>
      <p v-if="error" class="notice error">Das Regelwerk konnte nicht geladen werden. Du findest es auch in unserem Discord.</p>
      <template v-else-if="book.length">
        <nav class="cats" aria-label="Regelwerk-Kategorien">
          <button v-for="c in book" :key="c.id" class="cat" :class="{ active: c.id === current.id && !query }" @click="pick(c.id)">
            {{ c.title }}
          </button>
        </nav>
        <input v-model.trim="query" class="search field" type="search" placeholder="Regelwerk durchsuchen (z. B. RDM, Doppelaccount)" aria-label="Regelwerk durchsuchen" />

        <template v-if="query">
          <p class="muted small">{{ hits.length }} Treffer für „{{ query }}“</p>
          <ul class="rules card">
            <li v-for="h in hits" :key="h.no"><span class="no">{{ h.no }}</span><span v-html="rulesHtml(h.text)" /><span class="where">{{ h.where }}</span></li>
          </ul>
        </template>
        <template v-else>
          <p class="intro">{{ current.intro }}</p>
          <section v-for="(s, si) in current.sections" :key="s.title" class="block">
            <h2 class="iv-bar block-title"><span class="no">§ {{ si + 1 }}</span>{{ s.title }}</h2>
            <ol class="rules">
              <li v-for="(r, ri) in s.rules" :key="ri" :id="`${current.short}-${si + 1}.${ri + 1}`">
                <span class="no">§ {{ si + 1 }}.{{ ri + 1 }}</span>
                <!-- rulesHtml escaped zuerst, dann nur **fett** und Zeilenumbrüche -->
                <span v-html="rulesHtml(r)" />
              </li>
            </ol>
          </section>
        </template>
      </template>
      <p v-else class="muted">Lade …</p>
    </div>
  </section>
</template>

<script setup>
// REGELWERK2 18.12.2026: Regelwerk in vier Kategorien (Allgemein, Discord, Ingame, Fraktionen), Kategorie über
// ?kategorie=, nummerierte Regeln zum Zitieren (z. B. „I-3.2“) und Suche über alle Kategorien.
// UIFIX 18.12.2026 (Betreiber: „Statt das A soll da § sein“): angezeigt wird „§ 3.2“ (die Kategorie steht im Reiter bzw.
// bei Suchtreffern darunter); die Sprungmarken (#I-3.2) behalten den Kategoriebuchstaben, damit sie eindeutig bleiben.
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getJson, rulesHtml } from '../api';

const route = useRoute();
const router = useRouter();
const book = ref([]);
const error = ref(false);
const query = ref('');

const current = computed(() => book.value.find((c) => c.id === route.query.kategorie) ?? book.value[0]);
const pick = (id) => {
  query.value = '';
  router.replace({ query: { kategorie: id } });
};
const plain = (s) => s.replace(/\*\*/g, '').toLowerCase();
const hits = computed(() => {
  const q = query.value.toLowerCase();
  const out = [];
  for (const c of book.value)
    c.sections.forEach((s, si) =>
      s.rules.forEach((r, ri) => {
        if (plain(r).includes(q) || s.title.toLowerCase().includes(q)) out.push({ no: `§ ${si + 1}.${ri + 1}`, text: r, where: `${c.title} · ${s.title}` });
      }),
    );
  return out;
});

onMounted(async () => {
  try {
    book.value = await getJson('/api/rules');
  } catch {
    error.value = true;
  }
});
</script>

<style scoped>
.narrow { max-width: 960px; }
.lead { margin-bottom: 1.6rem; }
.cats { display: flex; flex-wrap: wrap; gap: 0; border: 1px solid rgba(0, 0, 0, 0.3); border-radius: var(--radius); overflow: hidden; background: var(--bg-2); margin-bottom: 0.8rem; }
.cat { flex: 1 1 auto; background: none; border: 0; border-right: 1px solid rgba(0, 0, 0, 0.3); color: var(--text-2); font: inherit; font-size: 0.84rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.07em; padding: 0.8rem 1rem; cursor: pointer; text-shadow: 0 1px 0 rgba(0, 0, 0, 0.7); }
.cat:last-child { border-right: 0; }
.cat:hover { color: #fff; background: rgba(255, 255, 255, 0.03); }
.cat.active { background: #4f6c82 linear-gradient(180deg, transparent, rgba(255, 255, 255, 0.1) 110%); color: #fff; }
.search { width: 100%; padding: 0.65rem 0.9rem; border-radius: var(--radius); color: var(--text); font: inherit; margin-bottom: 1.6rem; }
.intro { color: var(--text-2); margin: 0 0 1.4rem; }
.small { font-size: 0.88rem; }
.block { margin-bottom: 1.4rem; background: rgba(38, 40, 47, 0.9); border: 1px solid rgba(0, 0, 0, 0.35); border-left: 1px solid var(--accent); border-right: 1px solid var(--accent); border-radius: var(--radius); }
.block-title { margin: -1px -1px 0; padding: 0.6rem 1rem; font-size: 0.88rem; text-transform: uppercase; letter-spacing: 0.08em; display: flex; gap: 0.7rem; align-items: center; }
.block-title .no { color: #fff; opacity: 0.8; }
.rules { list-style: none; margin: 0; padding: 0.3rem 0; }
.rules li { display: grid; grid-template-columns: 4.2rem 1fr; gap: 0.8rem; padding: 0.6rem 1rem; border-bottom: 1px solid var(--border); color: var(--text-2); line-height: 1.55; }
.rules li:last-child { border-bottom: 0; }
.rules li:target { background: rgba(79, 153, 195, 0.12); }
.rules :deep(strong) { color: var(--text); }
.no { font: 700 0.8rem/1.9 ui-monospace, Consolas, monospace; color: var(--accent-light); white-space: nowrap; }
.card.rules { padding: 0.3rem 0; }
.card.rules li { grid-template-columns: 4.2rem 1fr; }
.where { grid-column: 2; font-size: 0.78rem; color: var(--text-3); margin-top: -0.4rem; }
@media (max-width: 600px) { .rules li { grid-template-columns: 1fr; gap: 0.2rem; } .where { grid-column: 1; } .cat { flex-basis: 50%; } }
</style>
