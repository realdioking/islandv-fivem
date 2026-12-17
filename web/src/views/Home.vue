<template>
  <!-- Hero -->
  <section class="hero">
    <div class="container hero-inner">
      <h1 class="logo"><img src="/logo-islandv.webp" alt="IslandV" width="1000" height="452" /></h1>
      <p class="lead">Erlebe authentisches Roleplay in einer dynamischen Community. Gestalte deine eigene Geschichte in einer der führenden deutschen GTA-5-Roleplay-Welten.</p>
      <div class="cta">
        <a v-if="site.discordInvite" :href="site.discordInvite" class="btn btn-hero" target="_blank" rel="noopener noreferrer"><span class="i" v-html="ICONS.discord" />Discord beitreten</a>
        <a v-if="site.connectUrl" :href="site.connectUrl" class="btn btn-hero"><span class="i" v-html="ICONS.play" />Jetzt spielen</a>
        <RouterLink v-if="!site.discordInvite && !site.connectUrl" to="/#mitmachen" class="btn btn-hero"><span class="i" v-html="ICONS.play" />Jetzt starten</RouterLink>
      </div>
    </div>
    <RouterLink to="/#ueber" class="scroll">
      <span>Scrollen für mehr</span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 7 6 5 6-5M6 13l6 5 6-5" /></svg>
    </RouterLink>
  </section>

  <!-- Über uns -->
  <section id="ueber" class="section">
    <div class="container about">
      <div>
        <span class="tag">Über uns</span>
        <h2 class="section-title">Roleplay mit Geschichte</h2>
        <p class="muted">IslandV ist ein deutsches GTA-V-Roleplay-Projekt. Nach Jahren auf RageMP sind wir auf FiveM umgezogen – mit allen bisherigen Systemen und vielen Neuerungen.</p>
        <p class="muted">Bei uns zählt gutes Rollenspiel: staatliche Fraktionen, Gangs, Unternehmer und Zivilisten teilen sich eine Stadt mit klaren Regeln und einem Team, das ansprechbar ist.</p>
      </div>
      <div class="stats">
        <div class="stat card"><strong>{{ num(stats.accounts) }}</strong><span>Accounts</span></div>
        <div class="stat card"><strong>{{ num(stats.characters) }}</strong><span>Charaktere</span></div>
        <div class="stat card"><strong>{{ num(stats.factions) }}</strong><span>Fraktionen</span></div>
        <div class="stat card"><strong>{{ server.online ? server.players : '–' }}</strong><span>{{ server.online ? 'gerade online' : server.loaded ? 'Server offline' : 'gerade online' }}</span></div>
      </div>
    </div>
  </section>

  <!-- Features -->
  <section id="features" class="section alt">
    <div class="container">
      <div class="section-head">
        <span class="tag">Features</span>
        <h2 class="section-title">Was IslandV ausmacht</h2>
        <p class="section-lead">Viele Systeme, die zusammen eine lebendige Stadt ergeben.</p>
      </div>
      <div class="grid">
        <article v-for="f in features" :key="f.title" class="card hover">
          <div class="icon-box" v-html="ICONS[f.icon]" />
          <h3>{{ f.title }}</h3>
          <p class="muted">{{ f.text }}</p>
        </article>
      </div>
    </div>
  </section>

  <!-- Rollen -->
  <section id="rollen" class="section">
    <div class="container">
      <div class="section-head">
        <span class="tag">Rollen</span>
        <h2 class="section-title">Welcher Weg ist deiner?</h2>
        <p class="section-lead">Ob im Staatsdienst, im eigenen Betrieb oder auf der Straße – such dir aus, wer du in Los Santos sein willst.</p>
      </div>
      <div class="chips" role="tablist">
        <button v-for="(r, i) in roles" :key="r.name" role="tab" class="chip" :class="{ active: i === roleIdx }" :aria-selected="i === roleIdx" @click="roleIdx = i">
          <span class="i" v-html="ICONS[r.icon]" />{{ r.name }}
        </button>
      </div>
      <article class="role card">
        <div class="role-head">
          <div class="icon-box big" v-html="ICONS[role.icon]" />
          <div>
            <h3>{{ role.name }}</h3>
            <p class="muted">{{ role.text }}</p>
          </div>
        </div>
        <ul>
          <li v-for="p in role.points" :key="p">{{ p }}</li>
        </ul>
      </article>
    </div>
  </section>

  <!-- FAQ -->
  <section id="faq" class="section alt">
    <div class="container narrow">
      <div class="section-head">
        <span class="tag">FAQ</span>
        <h2 class="section-title">Häufige Fragen</h2>
        <p class="section-lead">Deine Frage ist nicht dabei? Unser Support hilft dir im Discord oder ingame mit /support.</p>
      </div>
      <details v-for="q in faq" :key="q.q" class="faq">
        <summary>{{ q.q }}</summary>
        <p>{{ q.a }}</p>
      </details>
    </div>
  </section>

  <!-- Mitmachen -->
  <section id="mitmachen" class="section">
    <div class="container">
      <div class="section-head">
        <span class="tag">Mitmachen</span>
        <h2 class="section-title">In vier Schritten auf die Insel</h2>
        <p class="section-lead">Du brauchst GTA V für PC (Rockstar-Konto), FiveM und Discord.</p>
      </div>
      <ol class="steps">
        <li class="card"><span class="n">1</span><h3>Discord beitreten</h3><p class="muted">Ohne Mitgliedschaft in unserem Discord kann kein Account erstellt werden.</p></li>
        <li class="card"><span class="n">2</span><h3>Regelwerk akzeptieren</h3><p class="muted">Lies das <RouterLink to="/regelwerk">Regelwerk</RouterLink> und klicke im Discord darunter auf „Akzeptieren“.</p></li>
        <li class="card"><span class="n">3</span><h3>FiveM installieren</h3><p class="muted">Installiere FiveM und lass die Discord-Desktop-App beim Start geöffnet.</p></li>
        <li class="card"><span class="n">4</span><h3>Verbinden & loslegen</h3><p class="muted">Beim ersten Verbinden entsteht dein Account – danach legst du deinen Charakter an.</p></li>
      </ol>
      <div class="cta center">
        <a v-if="site.connectUrl" :href="site.connectUrl" class="btn btn-primary"><span class="i" v-html="ICONS.play" />Jetzt spielen</a>
        <a v-if="site.discordInvite" :href="site.discordInvite" class="btn btn-discord" target="_blank" rel="noopener noreferrer"><span class="i" v-html="ICONS.discord" />Discord beitreten</a>
      </div>
    </div>
  </section>

  <!-- Zugänge -->
  <section id="zugaenge" class="section dark">
    <div class="container">
      <div class="section-head">
        <span class="tag">Zugänge</span>
        <h2 class="section-title">Alles rund um IslandV</h2>
      </div>
      <div class="grid">
        <RouterLink to="/ucp" class="card hover link-card"><div class="icon-box" v-html="ICONS.user" /><h3>User Control Panel</h3><p class="muted">Dein Account, deine Charaktere, dein Rang – Anmeldung mit Discord.</p><span class="more">Öffnen →</span></RouterLink>
        <RouterLink to="/regelwerk" class="card hover link-card"><div class="icon-box" v-html="ICONS.shield" /><h3>Regelwerk</h3><p class="muted">Die Regeln für Discord und Gameserver an einem Ort.</p><span class="more">Lesen →</span></RouterLink>
        <RouterLink to="/team" class="card hover link-card"><div class="icon-box" v-html="ICONS.users" /><h3>Unser Team</h3><p class="muted">{{ stats.ok ? `${stats.team} Teammitglieder` : 'Das Team' }} – wer für dich da ist.</p><span class="more">Ansehen →</span></RouterLink>
        <RouterLink to="/acp" class="card hover link-card"><div class="icon-box" v-html="ICONS.key" /><h3>Admin Control Panel</h3><p class="muted">Verwaltung für das Team – gleiche Funktionen wie /settings ingame.</p><span class="more">Öffnen →</span></RouterLink>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import { ICONS } from '../icons';
import { useServer, useSite, useStats } from '../store';

const site = useSite();
const server = useServer();
const stats = useStats();
const num = (n) => (stats.ok ? Number(n).toLocaleString('de-DE') : '–');

const features = [
  { icon: 'shield', title: 'Staatsfraktionen', text: 'SAPD, FIB, SAMD, Army, Government, DMV und Newsreporter – mit Dienstsystem, Ausrüstung und eigenem Laptop.' },
  { icon: 'mask', title: 'Gangs & Organisationen', text: 'Gebiete, Labore und Raubzüge – Konflikte mit Regeln statt Chaos.' },
  { icon: 'home', title: 'Häuser & Fahrzeuge', text: 'Immobilien, Garagen, Autohaus, Tuning und Fahrzeugschlüssel.' },
  { icon: 'briefcase', title: 'Jobs & Wirtschaft', text: 'Farming, Jobs und eigene Unternehmen in einer Wirtschaft, die regelmäßig ausbalanciert wird.' },
  { icon: 'phone', title: 'Handy & Laptop', text: 'Anrufe, Nachrichten, Bank, Social Media und Fraktions-Apps.' },
  { icon: 'palette', title: 'Altes oder neues Design', text: 'Jede Oberfläche gibt es im gewohnten und im neuen Look – du wählst in den Einstellungen.' },
  { icon: 'mic', title: 'Voice & Funk', text: 'Integrierter Proximity-Voice mit Funkgerät und Telefon.' },
  { icon: 'star', title: 'Events', text: 'Regelmäßige Events vom Team – vom Rennen bis zum Turnier.' },
  { icon: 'refresh', title: 'Ständige Weiterentwicklung', text: 'Jede Änderung landet im Changelog – du weißt immer, was neu ist.' },
];

const roles = [
  { name: 'Zivilist', icon: 'user', text: 'Dein Alltag, deine Regeln. Arbeite, wohne, knüpfe Kontakte und erkunde die Stadt.', points: ['Eigene Wohnung oder Haus', 'Jobs und Farming', 'Fahrzeuge kaufen und tunen', 'Kontakte über Handy und Social Media'] },
  { name: 'Unternehmer', icon: 'building', text: 'Gründe ein Unternehmen und mach dir einen Namen in Los Santos.', points: ['Unternehmen im Rathaus gründen', 'Mitglieder und Firmenkonto', 'Läden und Tankstellen betreiben', 'Waren bestellen und verkaufen'] },
  { name: 'Gangs', icon: 'mask', text: 'Das Leben auf der anderen Seite – mit Zusammenhalt, Gebieten und Risiko.', points: ['Gebiete und Einfluss', 'Labore und illegale Geschäfte', 'Einbrüche, Raubzüge und Hehler', 'Konflikte nach klaren Regeln'] },
  { name: 'SAPD', icon: 'badge', text: 'Sorge als Polizei für Ordnung in Los Santos.', points: ['Streifen und Einsätze', 'Festnahmen und Gefängnis', 'Dienstfahrzeuge und Ausrüstung', 'Eigene Laptop-Apps'] },
  { name: 'FIB', icon: 'eye', text: 'Ermittlungen dort, wo die Polizei nicht weiterkommt.', points: ['Ermittlungen gegen Organisationen', 'Dienstsystem und Ausrüstung', 'Zusammenarbeit mit SAPD und Army'] },
  { name: 'Government', icon: 'landmark', text: 'Die Regierung gestaltet Gesetze und Verwaltung der Stadt.', points: ['Gesetze und Verordnungen', 'Staatliche Verwaltung', 'Zusammenarbeit mit allen Staatsfraktionen'] },
  { name: 'SAMD', icon: 'heart', text: 'Rette Leben als Sanitäter im Rettungsdienst.', points: ['Notrufe und Einsätze', 'Behandlung und Wiederbelebung', 'Krankenhaus und Rettungsfahrzeuge'] },
  { name: 'DMV', icon: 'car', text: 'Die Fahrschule von Los Santos.', points: ['Führerscheine für Auto, LKW, Motorrad, Boot und Flugzeug', 'Prüfungen abnehmen'] },
  { name: 'Army', icon: 'shield', text: 'Schutz des Staates mit militärischer Disziplin.', points: ['Dienstsystem und Ausrüstung', 'Sondereinsätze für die Regierung'] },
  { name: 'Newsreporter', icon: 'news', text: 'Berichte über alles, was in Los Santos passiert.', points: ['Nachrichten und Berichte', 'Interviews und Reportagen'] },
];
const roleIdx = ref(0);
const role = computed(() => roles[roleIdx.value]);

const faq = [
  { q: 'Was ist IslandV?', a: 'IslandV ist ein deutscher GTA-V-Roleplay-Server. Ursprünglich auf RageMP, läuft IslandV jetzt auf FiveM – mit allen bisherigen Systemen und vielen Neuerungen.' },
  { q: 'Was brauche ich zum Spielen?', a: 'GTA V für PC mit Rockstar-Konto, den FiveM-Client und ein Discord-Konto. Du musst Mitglied in unserem Discord sein und das Regelwerk akzeptiert haben.' },
  { q: 'Brauche ich ein Passwort oder einen Website-Account?', a: 'Nein. Dein Account entsteht beim ersten Verbinden und ist an deine Rockstar-Lizenz und dein Discord-Konto gebunden. Im UCP meldest du dich mit Discord an.' },
  { q: 'Ich hatte schon einen Account auf RageMP – geht der verloren?', a: 'Nein. Beim ersten Verbinden kannst du deinen alten Account einmalig mit dem alten Passwort verknüpfen.' },
  { q: 'Wie viele Charaktere darf ich haben?', a: 'Wie viele Charaktere du anlegen kannst, siehst du im UCP. Der erste Charakter wird ingame erstellt.' },
  { q: 'Wo finde ich die Regeln?', a: 'Auf der Seite Regelwerk und in unserem Discord – beide sind gleich.' },
  { q: 'Wie bekomme ich Hilfe?', a: 'Ingame mit /support oder über den Support in unserem Discord. Eine Liste aller Befehle bekommst du ingame mit /befehle.' },
];
</script>

<style scoped>
.i { display: inline-flex; width: 18px; height: 18px; }
.i :deep(svg) { width: 18px; height: 18px; }

.hero { position: relative; min-height: 100vh; display: flex; align-items: center; text-align: center; padding: 110px 0 120px; background: linear-gradient(180deg, rgba(16, 17, 20, 0.45) 0%, rgba(16, 17, 20, 0.3) 45%, var(--bg) 100%), var(--page-image) center / cover, url(/hero-bg.webp) center / cover no-repeat, var(--bg-3); }
.hero-inner { display: flex; flex-direction: column; align-items: center; }
.logo { margin: 0 0 1.6rem; line-height: 0; }
.logo img { width: min(360px, 72vw); height: auto; filter: drop-shadow(0 8px 14px rgba(0, 0, 0, 0.55)); }
.lead { color: rgba(225, 232, 238, 0.88); font-size: clamp(1.15rem, 2.1vw, 1.65rem); line-height: 1.75; max-width: 820px; margin: 0 0 2.4rem; text-shadow: 0 2px 8px rgba(0, 0, 0, 0.6); }
.cta { display: flex; gap: 0.8rem; flex-wrap: wrap; justify-content: center; }
.cta.center { margin-top: 2.5rem; }
.btn-hero { background: rgba(30, 62, 98, 0.85); color: #9cc4ea; border: 1px solid rgba(80, 140, 200, 0.35); border-radius: 2px; padding: 0.85rem 1.8rem; text-transform: uppercase; letter-spacing: 0.12em; font-size: 0.95rem; }
.btn-hero:hover { background: rgba(36, 80, 125, 0.95); color: #fff; }
.scroll { position: absolute; left: 50%; bottom: 2.2rem; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 0.6rem; color: rgba(255, 255, 255, 0.75); font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.08em; }
.scroll svg { width: 22px; height: 22px; color: #7fb0dc; animation: bob 1.8s ease-in-out infinite; }
.scroll:hover { color: #fff; }
@keyframes bob { 50% { transform: translateY(5px); } }
@media (prefers-reduced-motion: reduce) { .scroll svg { animation: none; } }

.about { display: grid; grid-template-columns: 1.1fr 1fr; gap: 3rem; align-items: center; }
@media (max-width: 860px) { .about { grid-template-columns: 1fr; } }
.stats { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
.stat { text-align: center; padding: 1.6rem 1rem; }
.stat strong { display: block; font-size: 2.2rem; color: var(--accent-light); line-height: 1.1; }
.stat span { color: var(--text-2); font-size: 0.92rem; }

.chips { display: flex; flex-wrap: wrap; gap: 0.55rem; justify-content: center; margin-bottom: 1.8rem; }
.chip { display: inline-flex; align-items: center; gap: 0.45rem; background: var(--surface); border: 1px solid var(--border); color: var(--text-2); padding: 0.5rem 0.95rem; border-radius: var(--radius); cursor: pointer; font: inherit; font-size: 0.92rem; }
.chip:hover { color: #fff; border-color: rgba(175, 194, 208, 0.35); }
.chip.active { background: var(--bar-dark); color: #fff; border-color: transparent; }
.role { max-width: 860px; margin: 0 auto; padding: 2rem; }
.role-head { display: flex; gap: 1.2rem; align-items: flex-start; }
.role-head h3 { font-size: 1.5rem; }
.icon-box.big { width: 64px; height: 64px; flex: 0 0 64px; }
.icon-box.big :deep(svg) { width: 32px; height: 32px; }
.role ul { list-style: none; padding: 0; margin: 1.2rem 0 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 0.6rem; }
.role li { background: rgba(0, 0, 0, 0.2); padding: 0.6rem 0.9rem; border-radius: var(--radius); border-left: 3px solid var(--accent); }

.narrow { max-width: 860px; }
.faq { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); margin-bottom: 0.6rem; }
.faq summary { cursor: pointer; padding: 1rem 1.2rem; font-weight: 700; list-style: none; display: flex; justify-content: space-between; gap: 1rem; }
.faq summary::after { content: '+'; color: var(--accent-light); font-size: 1.3rem; line-height: 1; }
.faq[open] summary::after { content: '–'; }
.faq summary::-webkit-details-marker { display: none; }
.faq p { margin: 0; padding: 0 1.2rem 1.1rem; color: var(--text-2); }

.steps { list-style: none; padding: 0; margin: 0; display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); }
.steps li { position: relative; padding-top: 3.6rem; }
.n { position: absolute; top: 1.2rem; left: 1.5rem; width: 2rem; height: 2rem; border-radius: var(--radius); background: var(--bar-dark); color: #fff; font-weight: 700; display: grid; place-items: center; }
.steps h3 { font-size: 1.1rem; }
.steps p { margin: 0; }

.link-card { display: block; color: var(--text); }
.link-card h3 { font-size: 1.15rem; }
.more { color: var(--accent-light); font-weight: 700; font-size: 0.92rem; }
</style>
