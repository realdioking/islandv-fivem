<template>
  <section id="guide" class="section alt">
    <div class="container">
      <div class="eyebrow">Guide</div>
      <h2 class="section-title">In fünf Schritten auf die Insel</h2>
      <p class="section-lead">Du brauchst ein GTA-5-Exemplar (Rockstar-Konto), FiveM und Discord.</p>
      <ol class="steps">
        <li class="card">
          <h3>Discord beitreten</h3>
          <p class="muted">Ohne Mitgliedschaft in unserem Discord kann kein Account erstellt werden.
            <a v-if="site.discordInvite" :href="site.discordInvite" target="_blank" rel="noopener noreferrer">Zum Discord</a></p>
        </li>
        <li class="card">
          <h3>Regelwerk akzeptieren</h3>
          <p class="muted">Lies das <RouterLink to="/#regelwerk">Regelwerk</RouterLink> und klicke im Discord darunter auf „Akzeptieren“.</p>
        </li>
        <li class="card">
          <h3>FiveM mit Discord verbinden</h3>
          <p class="muted">Installiere FiveM und lass die Discord-Desktop-App beim Start geöffnet – dein Account wird an Rockstar-Lizenz und Discord gebunden, ein Passwort brauchst du nicht.</p>
        </li>
        <li class="card">
          <h3>Verbinden</h3>
          <p class="muted">Beim ersten Verbinden erstellst du einen neuen Account oder verknüpfst deinen alten IslandV-Account (RageMP) einmalig mit dem alten Passwort.
            <a v-if="site.connectUrl" :href="site.connectUrl">Jetzt verbinden</a></p>
        </li>
        <li class="card">
          <h3>Charakter erstellen</h3>
          <p class="muted">Lege deinen Charakter an. Neue Accounts erhalten ein Startpaket und an den ersten Login-Tagen einen Bonus. Hilfe ingame: /befehle und /support.</p>
        </li>
      </ol>
    </div>
  </section>
</template>

<script setup>
defineProps({ site: { type: Object, required: true } });
</script>

<style scoped>
.steps { list-style: none; padding: 0; margin: 0; counter-reset: step; display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
.steps li { counter-increment: step; position: relative; padding-top: 3.2rem; }
.steps li::before { content: counter(step); position: absolute; top: 1.1rem; left: 1.4rem; width: 1.8rem; height: 1.8rem; border-radius: 50%; background: var(--accent); color: var(--on-accent); font-weight: 800; display: grid; place-items: center; }
.steps h3 { font-size: 1.05rem; }
.steps p { margin: 0; }
</style>
