<template>
  <!-- Hero -->
  <section class="hero">
    <div class="container hero-inner">
      <span class="tag">GTA-V-Roleplay auf FiveM</span>
      <p class="welcome">Willkommen auf</p>
      <h1 class="logo" aria-label="IslandV"><span class="word" aria-hidden="true">Island</span><img src="/logo.png" alt="" width="170" height="170" /></h1>
      <p class="lead">Schreib deine eigene Geschichte in Los Santos – als Polizist, Sanitäter, Unternehmer oder auf der anderen Seite des Gesetzes. Seit RageMP-Zeiten dabei, jetzt neu auf FiveM.</p>
      <div class="cta">
        <a v-if="site.connectUrl" :href="site.connectUrl" class="btn btn-primary"><span class="i" v-html="ICONS.play" />Jetzt spielen</a>
        <RouterLink v-else to="/#mitmachen" class="btn btn-primary"><span class="i" v-html="ICONS.play" />Jetzt starten</RouterLink>
        <RouterLink to="/regelwerk" class="btn btn-outline">Regelwerk lesen</RouterLink>
        <a v-if="site.discordInvite" :href="site.discordInvite" class="btn btn-discord" target="_blank" rel="noopener noreferrer"><span class="i" v-html="ICONS.discord" />Discord beitreten</a>
      </div>
      <div class="status" :class="{ on: server.online }">
        <span class="dot" />
        <template v-if="server.online">Server online · {{ server.players }} / {{ server.maxPlayers }} Spieler</template>
        <template v-else-if="server.loaded">Server gerade nicht erreichbar</template>
        <template v-else>Serverstatus wird geladen …</template>
      </div>
    </div>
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
        <div class="stat card"><strong>{{ server.online ? server.players : '–' }}</strong><span>gerade online</span></div>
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

.hero { position: relative; min-height: 100vh; display: flex; align-items: center; text-align: center; padding: 120px 0 90px; background: radial-gradient(900px 480px at 50% 35%, rgba(79, 108, 130, 0.38), transparent 65%), linear-gradient(180deg, rgba(22, 23, 27, 0.2), var(--bg) 92%), var(--page-image) center / cover, url(/cover.webp) center / cover, var(--bg-3); }
.hero-inner { display: flex; flex-direction: column; align-items: center; }
.welcome { margin: 0; font-size: clamp(1.4rem, 3.4vw, 2.6rem); font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
.logo { display: flex; align-items: flex-end; justify-content: center; margin: 0.3rem 0 1.2rem; }
.word { font-family: Impact, 'Arial Black', Haettenschweiler, sans-serif; font-weight: 400; font-size: clamp(3.4rem, 11vw, 8rem); line-height: 0.95; text-transform: uppercase; background: linear-gradient(160deg, #ffffff 0%, #d9dee3 40%, #aab3bc 60%, #f5f7f9 100%); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 4px 3px rgba(0, 0, 0, 0.6)); margin-bottom: 0.4rem; }
.logo img { width: clamp(90px, 15vw, 170px); height: auto; margin-left: -0.8rem; filter: drop-shadow(0 6px 6px rgba(0, 0, 0, 0.5)); }
.lead { color: var(--text-2); font-size: clamp(1.05rem, 2vw, 1.25rem); max-width: 680px; margin: 0 0 2rem; }
.cta { display: flex; gap: 0.8rem; flex-wrap: wrap; justify-content: center; }
.cta.center { margin-top: 2.5rem; }
.status { margin-top: 2.2rem; display: inline-flex; align-items: center; gap: 0.6rem; color: var(--text-2); font-size: 0.92rem; background: rgba(0, 0, 0, 0.3); border: 1px solid var(--border); padding: 0.45rem 1rem; border-radius: var(--radius); }
.dot { width: 9px; height: 9px; border-radius: 50%; background: var(--danger); }
.status.on .dot { background: var(--ok); box-shadow: 0 0 8px var(--ok); }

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
