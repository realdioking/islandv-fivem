<template>
  <div class="home">
  <!-- Hero -->
  <section class="hero">
    <div class="hero-bg" aria-hidden="true" />
    <SeasonDeco :season="site.season" />
    <div class="container hero-inner">
      <p v-if="greeting" class="greeting">{{ greeting }}</p>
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
      <div v-reveal>
        <h2 class="section-title left">Über uns</h2>
        <p class="muted">IslandV ist ein deutsches GTA-V-Roleplay-Projekt. Nach Jahren auf RageMP sind wir auf FiveM umgezogen, mit allen bisherigen Systemen und vielen Neuerungen.</p>
        <p class="muted">Bei uns zählt gutes Rollenspiel: staatliche Fraktionen, Gangs, Unternehmer und Zivilisten teilen sich eine Stadt mit klaren Regeln und einem Team, das ansprechbar ist.</p>
      </div>
      <div class="stats">
        <div v-reveal="0" class="stat card hover"><strong><CountUp :value="stats.ok ? stats.accounts : null" /></strong><span>Accounts</span></div>
        <div v-reveal="100" class="stat card hover"><strong><CountUp :value="stats.ok ? stats.characters : null" /></strong><span>Charaktere</span></div>
        <div v-reveal="200" class="stat card hover"><strong><CountUp :value="stats.ok ? stats.factions : null" /></strong><span>Fraktionen</span></div>
        <div v-reveal="300" class="stat card hover"><strong><span v-if="server.online" class="live" /><CountUp :value="server.online ? server.players : null" /></strong><span>{{ server.online ? 'gerade online' : server.loaded ? 'Server offline' : 'gerade online' }}</span></div>
      </div>
    </div>
  </section>

  <!-- Features -->
  <section id="features" class="section alt">
    <div class="container">
      <div v-reveal class="section-head">
        <h2 class="section-title">Features</h2>
        <p class="section-lead">Ein Auszug aus dem, was dich auf dem Server erwartet.</p>
      </div>
      <div class="features">
        <article v-for="(f, i) in features" :key="f.title" v-reveal="(i % 3) * 90" class="feature">
          <span class="fi" v-html="ICONS[f.icon]" />
          <div>
            <h3>{{ f.title }}</h3>
            <p class="muted">{{ f.text }}</p>
          </div>
        </article>
      </div>
    </div>
  </section>

  <!-- Rollen -->
  <section id="rollen" class="section">
    <div class="container">
      <div v-reveal class="section-head">
        <h2 class="section-title">Rollen</h2>
        <p class="section-lead">Staatsdienst, eigener Betrieb oder die Straße: Du entscheidest, wer du in Los Santos bist.</p>
      </div>
      <div v-reveal class="chips" role="tablist">
        <button v-for="(r, i) in roles" :key="r.name" role="tab" class="chip" :class="{ active: i === roleIdx }" :aria-selected="i === roleIdx" @click="roleIdx = i">
          <span class="i" v-html="ICONS[r.icon]" />{{ r.name }}
        </button>
      </div>
      <div v-reveal class="role-wrap">
      <Transition name="swap" mode="out-in">
      <article :key="roleIdx" class="role card">
        <div class="role-head">
          <div class="icon-box big" v-html="ICONS[role.icon]" />
          <div>
            <h3>{{ role.name }}</h3>
            <p class="muted">{{ role.text }}</p>
          </div>
        </div>
        <ul>
          <li v-for="(p, i) in role.points" :key="p" :style="{ animationDelay: i * 70 + 'ms' }">{{ p }}</li>
        </ul>
      </article>
      </Transition>
      </div>
    </div>
  </section>

  <!-- FAQ -->
  <section id="faq" class="section alt">
    <div class="container narrow">
      <div v-reveal class="section-head">
        <h2 class="section-title">Häufige Fragen</h2>
        <p class="section-lead">Deine Frage ist nicht dabei? Unser Support hilft dir im Discord oder ingame mit /support.</p>
      </div>
      <details v-for="(q, i) in faq" :key="q.q" v-reveal="i * 60" class="faq">
        <summary>{{ q.q }}</summary>
        <p>{{ q.a }}</p>
      </details>
    </div>
  </section>

  <!-- Mitmachen -->
  <section id="mitmachen" class="section">
    <div class="container">
      <div v-reveal class="section-head">
        <h2 class="section-title">So kommst du auf den Server</h2>
        <p class="section-lead">Du brauchst GTA V für PC (Rockstar-Konto), FiveM und Discord.</p>
      </div>
      <ol class="steps">
        <li v-reveal="0" class="card hover"><span class="n">1</span><h3>Discord beitreten</h3><p class="muted">Ohne Mitgliedschaft in unserem Discord kann kein Account erstellt werden.</p></li>
        <li v-reveal="120" class="card hover"><span class="n">2</span><h3>Regelwerk akzeptieren</h3><p class="muted">Lies das <RouterLink to="/regelwerk">Regelwerk</RouterLink> und klicke im Discord darunter auf „Akzeptieren“.</p></li>
        <li v-reveal="240" class="card hover"><span class="n">3</span><h3>FiveM installieren</h3><p class="muted">Installiere FiveM und lass die Discord-Desktop-App beim Start geöffnet.</p></li>
        <li v-reveal="360" class="card hover"><span class="n">4</span><h3>Verbinden & loslegen</h3><p class="muted">Beim ersten Verbinden entsteht dein Account, danach legst du deinen Charakter an.</p></li>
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
      <div v-reveal class="section-head">
        <h2 class="section-title">Weitere Seiten</h2>
      </div>
      <div class="grid">
        <RouterLink v-reveal="0" to="/ucp" class="card hover link-card"><div class="icon-box" v-html="ICONS.user" /><h3>User Control Panel</h3><p class="muted">Dein Account, deine Charaktere, dein Rang. Anmeldung mit Discord.</p><span class="more">Öffnen →</span></RouterLink>
        <RouterLink v-reveal="100" to="/regelwerk" class="card hover link-card"><div class="icon-box" v-html="ICONS.shield" /><h3>Regelwerk</h3><p class="muted">Die Regeln für Discord und Gameserver an einem Ort.</p><span class="more">Lesen →</span></RouterLink>
        <RouterLink v-reveal="200" to="/team" class="card hover link-card"><div class="icon-box" v-html="ICONS.users" /><h3>Unser Team</h3><p class="muted">{{ stats.ok ? `${stats.team} Teammitglieder sind für dich da.` : 'Das Team ist für dich da.' }}</p><span class="more">Ansehen →</span></RouterLink>
        <RouterLink v-reveal="300" to="/acp" class="card hover link-card"><div class="icon-box" v-html="ICONS.key" /><h3>Admin Control Panel</h3><p class="muted">Verwaltung für das Team mit denselben Funktionen wie /settings ingame.</p><span class="more">Öffnen →</span></RouterLink>
      </div>
    </div>
  </section>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { ICONS } from '../icons';
import CountUp from '../components/CountUp.vue';
import SeasonDeco from '../components/SeasonDeco.vue';
import { useServer, useSite, useStats } from '../store';

const site = useSite();
const server = useServer();
const stats = useStats();
const GREETINGS = { halloween: 'Happy Halloween', weihnachten: 'Frohe Weihnachten', ostern: 'Frohe Ostern' };
const greeting = computed(() => GREETINGS[site.season] || '');

const features = [
  { icon: 'shield', title: 'Staatsfraktionen', text: 'SAPD, FIB, SAMD, Army, Government, DMV und Newsreporter mit Dienstsystem, Ausrüstung und eigenem Laptop.' },
  { icon: 'mask', title: 'Gangs & Organisationen', text: 'Gebiete, Labore und Raubzüge. Konflikte laufen nach klaren Regeln.' },
  { icon: 'home', title: 'Häuser & Fahrzeuge', text: 'Immobilien, Garagen, Autohaus, Tuning und Fahrzeugschlüssel.' },
  { icon: 'briefcase', title: 'Jobs & Wirtschaft', text: 'Farming, Jobs und eigene Unternehmen in einer Wirtschaft, die regelmäßig ausbalanciert wird.' },
  { icon: 'phone', title: 'Handy & Laptop', text: 'Anrufe, Nachrichten, Bank, Social Media und Fraktions-Apps.' },
  { icon: 'palette', title: 'Altes oder neues Design', text: 'Jede Oberfläche gibt es im gewohnten und im neuen Look. Umstellen kannst du das in den Einstellungen.' },
  { icon: 'mic', title: 'Voice & Funk', text: 'Integrierter Proximity-Voice mit Funkgerät und Telefon.' },
  { icon: 'star', title: 'Events', text: 'Regelmäßige Events vom Team, vom Rennen bis zum Turnier.' },
  { icon: 'refresh', title: 'Ständige Weiterentwicklung', text: 'Jede Änderung steht im Changelog.' },
];

const roles = [
  { name: 'Zivilist', icon: 'user', text: 'Dein Alltag, deine Regeln. Arbeite, wohne, knüpfe Kontakte und erkunde die Stadt.', points: ['Eigene Wohnung oder Haus', 'Jobs und Farming', 'Fahrzeuge kaufen und tunen', 'Kontakte über Handy und Social Media'] },
  { name: 'Unternehmer', icon: 'building', text: 'Gründe ein Unternehmen und mach dir einen Namen in Los Santos.', points: ['Unternehmen im Rathaus gründen', 'Mitglieder und Firmenkonto', 'Läden und Tankstellen betreiben', 'Waren bestellen und verkaufen'] },
  { name: 'Gangs', icon: 'mask', text: 'Das Leben auf der anderen Seite, mit Zusammenhalt, Gebieten und Risiko.', points: ['Gebiete und Einfluss', 'Labore und illegale Geschäfte', 'Einbrüche, Raubzüge und Hehler', 'Konflikte nach klaren Regeln'] },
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
  { q: 'Was ist IslandV?', a: 'IslandV ist ein deutscher GTA-V-Roleplay-Server. Ursprünglich auf RageMP, läuft IslandV jetzt auf FiveM, mit allen bisherigen Systemen und vielen Neuerungen.' },
  { q: 'Was brauche ich zum Spielen?', a: 'GTA V für PC mit Rockstar-Konto, den FiveM-Client und ein Discord-Konto. Du musst Mitglied in unserem Discord sein und das Regelwerk akzeptiert haben.' },
  { q: 'Brauche ich ein Passwort oder einen Website-Account?', a: 'Nein. Dein Account entsteht beim ersten Verbinden und ist an deine Rockstar-Lizenz und dein Discord-Konto gebunden. Im UCP meldest du dich mit Discord an.' },
  { q: 'Ich hatte schon einen Account auf RageMP. Geht der verloren?', a: 'Nein. Beim ersten Verbinden kannst du deinen alten Account einmalig mit dem alten Passwort verknüpfen.' },
  { q: 'Wie viele Charaktere darf ich haben?', a: 'Wie viele Charaktere du anlegen kannst, siehst du im UCP. Der erste Charakter wird ingame erstellt.' },
  { q: 'Wo finde ich die Regeln?', a: 'Auf der Seite Regelwerk und in unserem Discord. Beide sind gleich.' },
  { q: 'Wie bekomme ich Hilfe?', a: 'Ingame mit /support oder über den Support in unserem Discord. Eine Liste aller Befehle bekommst du ingame mit /befehle.' },
];
</script>

<style scoped>
.i { display: inline-flex; width: 18px; height: 18px; }
.i :deep(svg) { width: 18px; height: 18px; }

.hero { position: relative; min-height: 100vh; display: flex; align-items: center; text-align: center; padding: 110px 0 120px; overflow: hidden; background: var(--bg-3); }
.hero-bg { position: absolute; inset: -4%; background: var(--page-image) center / cover, url(/hero-bg.webp) center / cover no-repeat; animation: kenburns 32s ease-in-out infinite alternate; }
.hero::after { content: ''; position: absolute; inset: 0; background: linear-gradient(var(--season-tint), var(--season-tint)), linear-gradient(180deg, rgba(16, 17, 20, 0.5) 0%, rgba(16, 17, 20, 0.3) 45%, var(--bg) 100%); }
.hero-inner, .scroll { position: relative; z-index: 2; }
.greeting { margin: 0 0 1rem; color: var(--accent-bright); font-size: 0.95rem; font-weight: 700; letter-spacing: 0.22em; text-transform: uppercase; text-shadow: 0 2px 6px rgba(0, 0, 0, 0.7); animation: rise 0.9s var(--ease) 0.2s both; }
.hero-inner { display: flex; flex-direction: column; align-items: center; }
.logo { margin: 0 0 1.6rem; line-height: 0; animation: logo-in 1.1s var(--ease) both; }
.logo img { width: min(380px, 74vw); height: auto; filter: drop-shadow(0 8px 14px rgba(0, 0, 0, 0.55)); }
.lead { color: rgba(225, 232, 238, 0.9); font-size: clamp(1.15rem, 2.1vw, 1.65rem); line-height: 1.75; max-width: 820px; margin: 0 0 2.4rem; text-shadow: 0 2px 8px rgba(0, 0, 0, 0.6); animation: rise 0.9s var(--ease) 0.35s both; }
.hero .cta { animation: rise 0.9s var(--ease) 0.6s both; }
.cta { display: flex; gap: 0.8rem; flex-wrap: wrap; justify-content: center; }
.cta.center { margin-top: 2.5rem; }
.btn-hero { background: rgba(79, 108, 130, 0.55); color: #fff; border: 1px solid rgba(175, 194, 208, 0.35); border-radius: 4px; padding: 0.9rem 1.9rem; text-transform: uppercase; letter-spacing: 0.14em; font-size: 0.95rem; }
.btn-hero:hover { background: var(--accent); border-color: var(--accent-light); }
.scroll { position: absolute; left: 50%; bottom: 2.2rem; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 0.6rem; color: rgba(255, 255, 255, 0.75); font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.1em; animation: fade 1s ease 1.1s both; }
.scroll svg { width: 22px; height: 22px; color: var(--accent-bright); animation: bob 1.8s ease-in-out infinite; }
.scroll:hover { color: #fff; }
@keyframes bob { 50% { transform: translateY(5px); } }
@keyframes fade { from { opacity: 0; } }
@keyframes kenburns { from { transform: scale(1) translate3d(0, 0, 0); } to { transform: scale(1.1) translate3d(-1.5%, -1%, 0); } }
@keyframes logo-in { from { opacity: 0; transform: translateY(-18px) scale(0.92); filter: blur(6px); } to { opacity: 1; transform: none; filter: none; } }

.features { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 0 2.5rem; }
.feature { display: flex; gap: 1rem; padding: 1.4rem 0; border-top: 1px solid var(--border); }
.feature h3 { font-size: 1.08rem; margin-bottom: 0.3rem; }
.feature p { margin: 0; }
.fi { flex: 0 0 28px; color: var(--accent-bright); padding-top: 2px; }
.fi :deep(svg) { width: 26px; height: 26px; }
.about { display: grid; grid-template-columns: 1.1fr 1fr; gap: 3rem; align-items: center; }
@media (max-width: 860px) { .about { grid-template-columns: 1fr; } }
.stats { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
.stat { text-align: center; padding: 1.6rem 1rem; }
.stat strong { display: flex; align-items: center; justify-content: center; gap: 0.5rem; font-size: 2.4rem; line-height: 1.1; color: #fff; font-variant-numeric: tabular-nums; }
.live { width: 10px; height: 10px; border-radius: 50%; background: var(--ok); animation: pulse 1.8s ease-out infinite; }
@keyframes pulse { 0% { box-shadow: 0 0 0 0 rgba(114, 179, 86, 0.6); } 80%, 100% { box-shadow: 0 0 0 10px transparent; } }
.stat span { color: var(--text-2); font-size: 0.92rem; }

.chips { display: flex; flex-wrap: wrap; gap: 0.55rem; justify-content: center; margin-bottom: 1.8rem; }
.chip { transition: color 0.2s, border-color 0.2s, background 0.25s, transform 0.25s var(--ease), box-shadow 0.25s; display: inline-flex; align-items: center; gap: 0.45rem; background: var(--surface); border: 1px solid var(--border); color: var(--text-2); padding: 0.5rem 0.95rem; border-radius: var(--radius); cursor: pointer; font: inherit; font-size: 0.92rem; }
.chip:hover { color: #fff; border-color: rgba(79, 153, 195, 0.45); transform: translateY(-2px); }
.chip.active { background: var(--bar-dark); color: #fff; border-color: transparent; }
.role { max-width: 860px; margin: 0 auto; padding: 2rem; }
.role-head { display: flex; gap: 1.2rem; align-items: flex-start; }
.role-head h3 { font-size: 1.5rem; }
.swap-enter-active, .swap-leave-active { transition: opacity 0.25s var(--ease), transform 0.25s var(--ease); }
.swap-enter-from { opacity: 0; transform: translateY(12px) scale(0.98); }
.swap-leave-to { opacity: 0; transform: translateY(-8px) scale(0.98); }
.icon-box.big { width: 64px; height: 64px; flex: 0 0 64px; }
.icon-box.big :deep(svg) { width: 32px; height: 32px; }
.role ul { list-style: none; padding: 0; margin: 1.2rem 0 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 0.6rem; }
.role li { animation: rise 0.45s var(--ease) both; background: rgba(0, 0, 0, 0.2); padding: 0.6rem 0.9rem; border-radius: var(--radius); border-left: 3px solid var(--accent); }

.narrow { max-width: 860px; }
.faq { transition: border-color 0.25s, background 0.25s; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); margin-bottom: 0.6rem; }
.faq summary { cursor: pointer; padding: 1rem 1.2rem; font-weight: 700; list-style: none; display: flex; justify-content: space-between; gap: 1rem; }
.faq:hover, .faq[open] { border-color: rgba(79, 153, 195, 0.4); }
.faq summary::after { content: '+'; color: var(--accent-bright); font-size: 1.4rem; line-height: 1; transition: transform 0.3s var(--ease); }
.faq[open] summary::after { transform: rotate(45deg); }
.faq[open] p { animation: rise 0.35s var(--ease) both; }
.faq summary::-webkit-details-marker { display: none; }
.faq p { margin: 0; padding: 0 1.2rem 1.1rem; color: var(--text-2); }

.steps { position: relative; list-style: none; padding: 0; margin: 0; display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); }
.steps li { position: relative; padding-top: 3.6rem; }
.n { position: absolute; top: 1.2rem; left: 1.5rem; width: 2.2rem; height: 2.2rem; border-radius: var(--radius); background: var(--accent); color: #fff; font-weight: 700; display: grid; place-items: center; }
.steps h3 { font-size: 1.1rem; }
.steps p { margin: 0; }

.link-card { display: block; color: var(--text); }
.link-card h3 { font-size: 1.15rem; }
.more { color: var(--accent-light); font-weight: 700; font-size: 0.92rem; display: inline-block; transition: transform 0.3s var(--ease), color 0.2s; }
.link-card:hover .more { transform: translateX(6px); color: #fff; }
</style>
