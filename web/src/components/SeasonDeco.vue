<template>
  <div v-if="season" class="deco" :class="season" aria-hidden="true">
    <template v-if="season === 'weihnachten'">
      <span v-for="p in flakes" :key="p.id" class="flake" :style="p.style" />
    </template>
    <template v-else-if="season === 'halloween'">
      <svg v-for="p in bats" :key="p.id" class="bat" :style="p.style" viewBox="0 0 20 10"><path d="M0 4c2-2 4-3 6-1 .6-1.4 1.4-2 2.2-.6.4-.6 1.2-.6 1.6 0 .8-1.4 1.6-.8 2.2.6 2-2 4-1 6 1-2 0-3.4 1.4-4.4 3.4l-.8-.8-.8 1-.8-1-.8 1-.8-1-.8.8C3.4 5.4 2 4 0 4z" /></svg>
    </template>
    <template v-else-if="season === 'ostern'">
      <svg v-for="p in spring" :key="p.id" class="petal" :style="p.style" viewBox="0 0 20 20">
        <g v-if="p.egg"><ellipse cx="10" cy="11" rx="6.5" ry="8.5" :fill="p.color" /><path d="M3.8 10.5c2 1.4 4 1.4 6.2 0s4.2-1.4 6.2 0" stroke="#fff" stroke-width="1.6" fill="none" opacity="0.8" /></g>
        <g v-else :fill="p.color"><circle cx="10" cy="4.5" r="4" /><circle cx="15.2" cy="8.3" r="4" /><circle cx="13.2" cy="14.5" r="4" /><circle cx="6.8" cy="14.5" r="4" /><circle cx="4.8" cy="8.3" r="4" /><circle cx="10" cy="10" r="2.6" fill="#f3d36b" /></g>
      </svg>
    </template>
  </div>
</template>

<script setup>
// Feiertags-Deko im Einstieg (WEBSITE 17.12.2026): Schnee, Fledermäuse, Blüten und Eier.
// Feste Werte statt Zufall, reine CSS-Animationen; bei „Bewegung reduzieren“ ausgeblendet (theme.css).
defineProps({ season: { type: String, default: null } });

const flakes = Array.from({ length: 46 }, (_, i) => {
  const size = 2 + (i % 4) * 1.3;
  return { id: i, style: { left: ((i * 29) % 100) + '%', width: size + 'px', height: size + 'px', opacity: 0.45 + (i % 5) * 0.1, animationDuration: 9 + (i % 6) * 2.5 + 's, ' + (3 + (i % 3)) + 's', animationDelay: -((i * 1.3) % 15) + 's, 0s' } };
});
const bats = Array.from({ length: 7 }, (_, i) => ({
  id: i,
  style: { top: 10 + ((i * 13) % 45) + '%', width: 26 + (i % 3) * 12 + 'px', animationDuration: 16 + (i % 4) * 5 + 's, 0.35s', animationDelay: -(i * 4.3) + 's, 0s' },
}));
const COLORS = ['#f6c5d9', '#fdf1f5', '#c9e7a8', '#f9e28b', '#b8d8f2', '#e9c7f2'];
const spring = Array.from({ length: 22 }, (_, i) => ({
  id: i,
  egg: i % 4 === 0,
  color: COLORS[i % COLORS.length],
  style: { left: ((i * 31) % 100) + '%', width: (i % 4 === 0 ? 18 : 12 + (i % 3) * 3) + 'px', animationDuration: 12 + (i % 5) * 2.5 + 's, ' + (4 + (i % 3)) + 's', animationDelay: -((i * 1.9) % 18) + 's, 0s' },
}));
</script>

<style scoped>
.deco { position: absolute; inset: 0; z-index: 1; pointer-events: none; overflow: hidden; }
.flake { position: absolute; top: -10px; border-radius: 50%; background: #fff; box-shadow: 0 0 4px rgba(255, 255, 255, 0.6); animation-name: fall, sway; animation-timing-function: linear, ease-in-out; animation-iteration-count: infinite; animation-direction: normal, alternate; }
.petal { position: absolute; top: -24px; height: auto; opacity: 0.85; animation-name: fall, spin; animation-timing-function: linear, ease-in-out; animation-iteration-count: infinite; animation-direction: normal, alternate; }
.bat { position: absolute; left: -60px; height: auto; fill: #0d0d10; filter: drop-shadow(0 0 6px rgba(242, 140, 40, 0.35)); animation-name: fly, flap; animation-timing-function: linear, ease-in-out; animation-iteration-count: infinite; animation-direction: normal, alternate; }
@keyframes fall { to { transform: translateY(105vh); } }
@keyframes sway { from { margin-left: -14px; } to { margin-left: 14px; } }
@keyframes spin { from { rotate: -35deg; margin-left: -18px; } to { rotate: 35deg; margin-left: 18px; } }
@keyframes fly { 0% { translate: 0 0; } 25% { translate: 30vw -40px; } 50% { translate: 60vw 20px; } 75% { translate: 90vw -30px; } 100% { translate: calc(100vw + 120px) 0; } }
@keyframes flap { from { scale: 1 1; } to { scale: 1 0.45; } }
</style>
