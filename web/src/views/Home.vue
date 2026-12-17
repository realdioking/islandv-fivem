<template>
  <section class="hero">
    <div class="container hero-inner">
      <img src="/logo.png" alt="IslandV" class="hero-logo" width="96" height="96" />
      <div class="eyebrow">Deutscher GTA-V-Roleplay-Server · FiveM</div>
      <h1>Dein Leben auf <span>IslandV</span></h1>
      <p class="lead">Staatsdienst, Gang, eigenes Business oder einfach ein ruhiges Leben in Los Santos – du schreibst deine Geschichte.</p>
      <div class="cta">
        <a v-if="site.connectUrl" :href="site.connectUrl" class="btn btn-primary">Jetzt spielen</a>
        <a v-if="site.discordInvite" :href="site.discordInvite" class="btn btn-discord" target="_blank" rel="noopener noreferrer">Discord beitreten</a>
        <RouterLink to="/#guide" class="btn btn-ghost">So startest du</RouterLink>
      </div>
      <div class="status" :class="{ on: server.online }">
        <span class="dot" />
        <template v-if="server.online">{{ server.players }} / {{ server.maxPlayers }} Spieler online</template>
        <template v-else-if="server.loaded">Server gerade nicht erreichbar</template>
        <template v-else>Serverstatus wird geladen …</template>
      </div>
    </div>
  </section>

  <section id="ueber" class="section">
    <div class="container">
      <div class="eyebrow">Über uns</div>
      <h2 class="section-title">Was dich auf IslandV erwartet</h2>
      <p class="section-lead">IslandV ist ein deutsches Roleplay-Projekt, das von RageMP auf FiveM umgezogen ist – mit allen bisherigen Systemen und vielen Neuerungen.</p>
      <div class="grid">
        <article v-for="f in features" :key="f.title" class="card feature">
          <div class="icon" aria-hidden="true">{{ f.icon }}</div>
          <h3>{{ f.title }}</h3>
          <p class="muted">{{ f.text }}</p>
        </article>
      </div>
    </div>
  </section>

  <RulesSection />
  <TeamSection />
  <GuideSection :site="site" />
</template>

<script setup>
import { onMounted, reactive } from 'vue';
import { getJson } from '../api';
import RulesSection from '../components/RulesSection.vue';
import TeamSection from '../components/TeamSection.vue';
import GuideSection from '../components/GuideSection.vue';

const site = reactive({ connectUrl: '', discordInvite: '', loginAvailable: false });
const server = reactive({ online: false, players: 0, maxPlayers: 0, loaded: false });

const features = [
  { icon: '🚓', title: 'Staatsfraktionen', text: 'SAPD, FIB, SAMD, Army, Government, DMV und Newsreporter – mit Dienstsystem, Ausrüstung und eigenem Laptop.' },
  { icon: '🔫', title: 'Gangs & Organisationen', text: 'Gebiete, Labore, Waffenhandel und Raubzüge – Konflikte mit Regeln statt Chaos.' },
  { icon: '🏠', title: 'Häuser & Fahrzeuge', text: 'Immobilien, Garagen, Autohaus, Tuning und Fahrzeugschlüssel.' },
  { icon: '💼', title: 'Jobs & Wirtschaft', text: 'Farming, Jobs, Unternehmen und eine Wirtschaft, die regelmäßig ausbalanciert wird.' },
  { icon: '📱', title: 'Handy & Laptop', text: 'Anrufe, Nachrichten, Bank, Social Media und Fraktions-Apps – im alten oder neuen Design.' },
  { icon: '🎙️', title: 'Voice & Funk', text: 'Integrierter Proximity-Voice mit Funkgerät und Telefon.' },
];

onMounted(async () => {
  try {
    Object.assign(site, await getJson('/api/site'));
  } catch {
    /* Seite bleibt ohne Buttons nutzbar */
  }
  try {
    Object.assign(server, await getJson('/api/server'));
  } catch {
    /* offline */
  }
  server.loaded = true;
});
</script>

<style scoped>
.hero { min-height: 92vh; display: flex; align-items: center; padding: 120px 0 80px; background: radial-gradient(1100px 560px at 78% 18%, rgba(79, 108, 130, 0.35), transparent 62%), linear-gradient(180deg, rgba(31, 33, 39, 0.4), var(--bg)), url(/cover.webp) center / cover, var(--bg-2); }
.hero h1 { font-size: clamp(2.4rem, 6vw, 4.4rem); max-width: 820px; }
.hero h1 span { color: var(--accent-light); }
.hero-logo { width: 96px; height: 96px; margin-bottom: 1.2rem; }
.lead { font-size: 1.2rem; color: var(--text-2); max-width: 620px; margin: 0 0 2rem; }
.cta { display: flex; gap: 0.8rem; flex-wrap: wrap; }
.status { margin-top: 2rem; display: inline-flex; align-items: center; gap: 0.6rem; color: var(--text-2); font-weight: 600; background: var(--surface); border: 1px solid var(--border); padding: 0.5rem 1rem; border-radius: 999px; }
.dot { width: 10px; height: 10px; border-radius: 50%; background: var(--danger); }
.status.on .dot { background: var(--ok); box-shadow: 0 0 10px var(--ok); }
.feature .icon { font-size: 1.8rem; margin-bottom: 0.6rem; }
.feature h3 { font-size: 1.15rem; }
.feature p { margin: 0; }
</style>
