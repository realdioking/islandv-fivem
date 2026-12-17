<template>
  <div class="layout">
    <div>
      <h1 class="page-title">Willkommen auf IslandV</h1>
      <p class="intro muted">Deutscher GTA-V-Roleplay-Server auf FiveM. Staatsdienst, Gang, eigenes Business oder einfach ein ruhiges Leben in Los Santos – du schreibst deine Geschichte. IslandV ist von RageMP auf FiveM umgezogen, mit allen bisherigen Systemen und vielen Neuerungen.</p>

      <section id="ueber" class="block">
        <div class="bar section-bar">IslandV | Was dich erwartet</div>
        <div class="rows">
          <article v-for="f in features" :key="f.title" class="row">
            <div class="row-icon" aria-hidden="true">{{ f.icon }}</div>
            <div>
              <h3>{{ f.title }}</h3>
              <p>{{ f.text }}</p>
            </div>
          </article>
        </div>
      </section>

      <RulesSection />
      <TeamSection />
      <GuideSection />
    </div>

    <aside>
      <div class="side-box">
        <div class="bar">Jetzt spielen</div>
        <div class="side-item column">
          <a v-if="site.connectUrl" :href="site.connectUrl" class="btn btn-primary btn-block">Mit dem Server verbinden</a>
          <a v-if="site.discordInvite" :href="site.discordInvite" class="btn btn-discord btn-block" target="_blank" rel="noopener noreferrer">Discord beitreten</a>
          <RouterLink to="/#guide" class="btn btn-ghost btn-block">So startest du</RouterLink>
        </div>
      </div>
      <div class="side-box">
        <div class="bar">Serverstatus</div>
        <div class="side-item">
          <span class="dot" :class="{ on: server.online }" />
          <div>
            {{ server.online ? 'Online' : server.loaded ? 'Gerade nicht erreichbar' : 'Wird geladen …' }}
            <small v-if="server.online">{{ server.players }} von {{ server.maxPlayers }} Spielern</small>
          </div>
        </div>
      </div>
      <div class="side-box">
        <div class="bar">Schnellzugriff</div>
        <RouterLink to="/ucp" class="side-item link">User Control Panel <small>Account und Charaktere</small></RouterLink>
        <RouterLink to="/#regelwerk" class="side-item link">Regelwerk <small>gilt im Discord und ingame</small></RouterLink>
        <RouterLink to="/acp" class="side-item link">Admin Control Panel <small>nur für das Team</small></RouterLink>
      </div>
    </aside>
  </div>
</template>

<script setup>
import RulesSection from '../components/RulesSection.vue';
import TeamSection from '../components/TeamSection.vue';
import GuideSection from '../components/GuideSection.vue';
import { useServer, useSite } from '../store';

const site = useSite();
const server = useServer();

const features = [
  { icon: '🚓', title: 'Staatsfraktionen', text: 'SAPD, FIB, SAMD, Army, Government, DMV und Newsreporter – mit Dienstsystem, Ausrüstung und eigenem Laptop.' },
  { icon: '🔫', title: 'Gangs & Organisationen', text: 'Gebiete, Labore, Waffenhandel und Raubzüge – Konflikte mit Regeln statt Chaos.' },
  { icon: '🏠', title: 'Häuser & Fahrzeuge', text: 'Immobilien, Garagen, Autohaus, Tuning und Fahrzeugschlüssel.' },
  { icon: '💼', title: 'Jobs & Wirtschaft', text: 'Farming, Jobs, Unternehmen und eine Wirtschaft, die regelmäßig ausbalanciert wird.' },
  { icon: '📱', title: 'Handy & Laptop', text: 'Anrufe, Nachrichten, Bank, Social Media und Fraktions-Apps – im alten oder neuen Design.' },
  { icon: '🎙️', title: 'Voice & Funk', text: 'Integrierter Proximity-Voice mit Funkgerät und Telefon.' },
];
</script>

<style scoped>
.intro { margin: 0 0 2rem; max-width: 820px; }
.column { flex-direction: column; align-items: stretch; gap: 0.5rem; }
.link { display: block; color: var(--text); }
.link:hover { background: var(--surface-2); color: #fff; }
.dot { width: 10px; height: 10px; border-radius: 50%; background: var(--danger); flex: 0 0 10px; }
.dot.on { background: var(--ok); box-shadow: 0 0 6px var(--ok); }
</style>
