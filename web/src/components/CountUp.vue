<template><span ref="el">{{ shown }}</span></template>

<script setup>
// Zählt eine echte Zahl beim Hineinscrollen hoch (keine Schätzwerte; ohne Zahl „–“).
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { reducedMotion } from '../motion';

const props = defineProps({ value: { type: Number, default: null } });
const el = ref(null);
const shown = ref('–');
const fmt = (n) => Math.round(n).toLocaleString('de-DE');
let visible = false;
let io = null;
let raf = 0;

function run() {
  cancelAnimationFrame(raf);
  if (props.value === null || props.value === undefined || Number.isNaN(props.value)) { shown.value = '–'; return; }
  if (reducedMotion || !visible) { shown.value = fmt(visible ? props.value : 0); if (reducedMotion) shown.value = fmt(props.value); return; }
  const target = props.value;
  const start = performance.now();
  const dur = 1400;
  const step = (t) => {
    const p = Math.min(1, (t - start) / dur);
    shown.value = fmt(target * (1 - Math.pow(1 - p, 3)));
    if (p < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}

onMounted(() => {
  if (typeof IntersectionObserver !== 'function') { visible = true; run(); return; }
  io = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    visible = true;
    io.disconnect();
    run();
  }, { threshold: 0.4 });
  io.observe(el.value);
  run();
});
watch(() => props.value, run);
onBeforeUnmount(() => { cancelAnimationFrame(raf); io?.disconnect(); });
</script>
