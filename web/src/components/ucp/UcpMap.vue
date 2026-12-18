<template>
  <figure class="map">
    <!-- UCP4 18.12.2026 (Betreiber: „da sollte es auch die GTA 5 Map sein“): Kartenbild /map/gta5.webp mit Standort-Pin;
         fehlt die Datei, bleibt die schematische Karte -->
    <div v-if="!imgFailed" class="img-wrap" :class="{ ready: imgOk }">
      <img :src="MAP_IMG" alt="" draggable="false" @load="imgOk = true" @error="imgFailed = true" />
      <span v-if="pos && imgOk" class="pin" :style="{ left: `${px(pos.x)}%`, top: `${py(pos.y)}%` }"><span class="halo" /><span class="dot" /></span>
    </div>
    <svg v-else :viewBox="`0 0 ${W} ${H}`" role="img" :aria-label="label">
      <rect :width="W" :height="H" class="sea" />
      <g class="grid">
        <line v-for="x in gridX" :key="'x' + x" :x1="sx(x)" :x2="sx(x)" y1="0" :y2="H" />
        <line v-for="y in gridY" :key="'y' + y" :y1="sy(y)" :y2="sy(y)" x1="0" :x2="W" />
      </g>
      <polygon :points="landPoints" class="land" />
      <ellipse :cx="sx(1300)" :cy="sy(4150)" :rx="900 * k" :ry="430 * k" class="lake" />
      <g class="places">
        <g v-for="p in PLACES" :key="p.name">
          <circle :cx="sx(p.x)" :cy="sy(p.y)" r="2.2" />
          <text :x="sx(p.x) + 5" :y="sy(p.y) + 3">{{ p.name }}</text>
        </g>
      </g>
      <g v-if="pos" class="me" :transform="`translate(${sx(pos.x)} ${sy(pos.y)})`">
        <circle r="12" class="halo" />
        <circle r="5" class="dot" />
      </g>
    </svg>
    <figcaption>
      <template v-if="pos">
        <strong>{{ near.name }}</strong> <span class="muted">· {{ near.dist }} · {{ live ? 'jetzt (online)' : 'letzter gespeicherter Standort' }}</span>
      </template>
      <span v-else class="muted">Noch kein Standort gespeichert.</span>
    </figcaption>
  </figure>
</template>

<script setup>
// UCP3 18.12.2026: letzter Standort auf einer Karte von San Andreas. UCP4 18.12.2026 (Betreiber): GTA-V-Kartenbild
// web/public/map/gta5.webp mit Pin; solange die Datei fehlt, die schematische Zeichnung. Orte sind ungefähre
// Spielkoordinaten; angezeigt wird der nächstgelegene.
import { computed, ref } from 'vue';

const props = defineProps({ pos: { type: Object, default: null }, live: Boolean });

/** GTA-V-Karte: Bildränder in Spielkoordinaten (dieselben Werte wie „Wo ist?“ im Handy, ui/public/map/whereis.webp) */
const MAP_IMG = '/map/gta5.webp';
const IMG = { minX: -4040, maxX: 5000, minY: -5060, maxY: 8500 };
const imgOk = ref(false);
const imgFailed = ref(false);
const clamp = (v) => Math.min(100, Math.max(0, v));
const px = (x) => clamp(((x - IMG.minX) / (IMG.maxX - IMG.minX)) * 100);
const py = (y) => clamp(((IMG.maxY - y) / (IMG.maxY - IMG.minY)) * 100);

// Weltausschnitt (Spielkoordinaten) → SVG
const MIN_X = -4200, MAX_X = 4600, MIN_Y = -4200, MAX_Y = 8000;
const W = 300;
const k = W / (MAX_X - MIN_X);
const H = Math.round((MAX_Y - MIN_Y) * k);
const sx = (x) => (x - MIN_X) * k;
const sy = (y) => (MAX_Y - y) * k;
const gridX = [-4000, -2000, 0, 2000, 4000];
const gridY = [-4000, -2000, 0, 2000, 4000, 6000, 8000];

const LAND = [
  [-1900, -3400], [1300, -3600], [1700, -2600], [2600, -1500], [3000, -200], [3500, 1500], [3900, 3200], [3900, 4800],
  [3300, 6200], [1800, 6600], [500, 7400], [-300, 6800], [-1100, 6200], [-2300, 5200], [-2900, 3800], [-3400, 2200],
  [-3300, 800], [-2600, -300], [-2100, -1300], [-2500, -2400],
];
const landPoints = LAND.map(([x, y]) => `${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join(' ');

const PLACES = [
  { name: 'Los Santos', x: 195, y: -935 },
  { name: 'Flughafen', x: -1037, y: -2737 },
  { name: 'Vespucci', x: -1350, y: -1400 },
  { name: 'Hafen', x: 900, y: -3000 },
  { name: 'Mirror Park', x: 1100, y: -600 },
  { name: 'Vinewood Hills', x: 700, y: 1200 },
  { name: 'Chumash', x: -3150, y: 1100 },
  { name: 'Harmony', x: 500, y: 2700 },
  { name: 'Fort Zancudo', x: -2300, y: 3100 },
  { name: 'Sandy Shores', x: 1850, y: 3700 },
  { name: 'Grapeseed', x: 1900, y: 4900 },
  { name: 'Mount Chiliad', x: 500, y: 5600 },
  { name: 'Paleto Bay', x: -150, y: 6400 },
  { name: 'Humane Labs', x: 3550, y: 3700 },
];

const near = computed(() => {
  if (!props.pos) return null;
  let best = PLACES[0], d = Infinity;
  for (const p of PLACES) {
    const dd = Math.hypot(p.x - props.pos.x, p.y - props.pos.y);
    if (dd < d) [best, d] = [p, dd];
  }
  return { name: d < 600 ? best.name : `bei ${best.name}`, dist: d < 600 ? 'im Ort' : `ca. ${(d / 1000).toFixed(1).replace('.', ',')} km entfernt` };
});
const label = computed(() => (props.pos ? `Karte: Standort ${near.value.name}` : 'Karte ohne Standort'));
</script>

<style scoped>
.map { margin: 0; }
.img-wrap { position: relative; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; background: #394a52; /* Meeresfarbe des Kartenbilds */ line-height: 0; }
.img-wrap img { display: block; width: 100%; height: auto; max-height: 520px; object-fit: contain; opacity: 0; transition: opacity 0.4s; user-select: none; }
.img-wrap.ready img { opacity: 1; }
.pin { position: absolute; width: 0; height: 0; }
.pin .dot { position: absolute; left: -6px; top: -6px; width: 12px; height: 12px; border-radius: 50%; background: #4f99c3; border: 2px solid #fff; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.6); }
.pin .halo { position: absolute; left: -16px; top: -16px; width: 32px; height: 32px; border-radius: 50%; background: rgba(79, 153, 195, 0.3); animation: pulse 2.2s ease-out infinite; }
@media (prefers-reduced-motion: reduce) { .pin .halo { animation: none; } }
svg { display: block; width: 100%; height: auto; max-height: 440px; border: 1px solid var(--border); border-radius: var(--radius); background: #12202b; }
.sea { fill: #142531; }
.grid line { stroke: rgba(175, 194, 208, 0.06); stroke-width: 0.6; }
.land { fill: #2a333b; stroke: #4f6c82; stroke-width: 1; }
.lake { fill: #142531; stroke: #4f6c82; stroke-width: 0.7; }
.places circle { fill: var(--accent-light); }
.places text { fill: var(--text-3); font-size: 7.5px; font-family: var(--font); }
.me .dot { fill: #4f99c3; stroke: #fff; stroke-width: 1.5; }
.me .halo { fill: rgba(79, 153, 195, 0.25); animation: pulse 2.2s ease-out infinite; transform-origin: center; transform-box: fill-box; }
@keyframes pulse { 0% { transform: scale(0.5); opacity: 1; } 100% { transform: scale(1.8); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .me .halo { animation: none; } }
figcaption { margin-top: 0.5rem; font-size: 0.88rem; }
</style>
