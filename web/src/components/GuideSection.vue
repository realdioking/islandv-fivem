<template>
  <section id="guide" class="block">
    <div class="bar section-bar">Guide | In fünf Schritten auf die Insel</div>
    <p class="muted lead">Du brauchst ein GTA-V-Exemplar (Rockstar-Konto), FiveM und Discord.</p>
    <ol class="rows steps">
      <li class="row">
        <div class="row-icon">1</div>
        <div><h3>Discord beitreten</h3><p>Ohne Mitgliedschaft in unserem Discord kann kein Account erstellt werden. <a v-if="site.discordInvite" :href="site.discordInvite" target="_blank" rel="noopener noreferrer">Zum Discord</a></p></div>
      </li>
      <li class="row">
        <div class="row-icon">2</div>
        <div><h3>Regelwerk akzeptieren</h3><p>Lies das <RouterLink to="/#regelwerk">Regelwerk</RouterLink> und klicke im Discord darunter auf „Akzeptieren“.</p></div>
      </li>
      <li class="row">
        <div class="row-icon">3</div>
        <div><h3>FiveM mit Discord verbinden</h3><p>Installiere FiveM und lass die Discord-Desktop-App beim Start geöffnet – dein Account wird an Rockstar-Lizenz und Discord gebunden, ein Passwort brauchst du nicht.</p></div>
      </li>
      <li class="row">
        <div class="row-icon">4</div>
        <div><h3>Verbinden</h3><p>Beim ersten Verbinden erstellst du einen neuen Account oder verknüpfst deinen alten IslandV-Account (RageMP) einmalig mit dem alten Passwort. <a v-if="site.connectUrl" :href="site.connectUrl">Jetzt verbinden</a></p></div>
      </li>
      <li class="row">
        <div class="row-icon">5</div>
        <div><h3>Charakter erstellen</h3><p>Lege deinen Charakter an. Neue Accounts erhalten ein Startpaket und an den ersten Login-Tagen einen Bonus. Hilfe ingame: /befehle und /support.</p></div>
      </li>
    </ol>
  </section>
</template>

<script setup>
import { useSite } from '../store';

const site = useSite();
</script>

<style scoped>
.lead { margin: 0.6rem 0 0.8rem; font-size: 0.92rem; }
.steps { list-style: none; padding: 0; margin: 0; }
.steps .row-icon { font-size: 1.3rem; color: var(--accent-light); font-weight: 700; }
</style>
