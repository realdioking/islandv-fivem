/**
 * PHONE2 16.12.2026 – eigene Klingel- und SMS-Töne für das Handy (Einstellungen → Klingelton/SMS-Ton).
 *
 * Erzeugt die Töne synthetisch (Sinus/Rechteck mit Hüllkurve) als WAV (22.050 Hz, 16 Bit, mono) nach
 * ui/public/sounds/tones/. Keine fremden Aufnahmen – alles entsteht hier aus Formeln. Die Kennungen stehen in
 * src/server/phone/tones.ts. Klingeltöne laufen in der Schleife (sound_play … loop) und enden deshalb mit einer Pause.
 *
 * Aufruf: node scripts/gen-phone-tones.mjs          → schreibt die Dateien
 *         node scripts/gen-phone-tones.mjs --check  → Exit 1, wenn eine Datei fehlt oder abweicht (Test)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 22050;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'ui', 'public', 'sounds', 'tones');

const sine = (f, t) => Math.sin(2 * Math.PI * f * t);
const square = (f, t) => (sine(f, t) >= 0 ? 1 : -1) * 0.6;
/** Hüllkurve: kurzer Anstieg, exponentielles Abklingen */
const env = (t, len, attack = 0.005, decay = 6) => (t < 0 || t > len ? 0 : Math.min(1, t / attack) * Math.exp(-decay * t));
/** gleichmäßige Hüllkurve mit weichem Ein-/Ausblenden */
const flat = (t, len, fade = 0.01) => (t < 0 || t > len ? 0 : Math.min(1, t / fade, (len - t) / fade));

/** Ein Ton = Liste von Ereignissen { at, len, voice(t) }; Summe, begrenzt */
function render(seconds, events, gain = 0.5) {
  const n = Math.round(seconds * RATE);
  const out = new Float64Array(n);
  for (const e of events) {
    const from = Math.max(0, Math.floor(e.at * RATE));
    const to = Math.min(n, Math.ceil((e.at + e.len) * RATE));
    for (let i = from; i < to; i++) out[i] += e.voice(i / RATE - e.at);
  }
  const pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) pcm[i] = Math.round(Math.max(-1, Math.min(1, out[i] * gain)) * 32767);
  return pcm;
}

function wav(pcm) {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const NOTE = { C5: 523.25, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, E6: 1318.51, G6: 1567.98, B6: 1975.53 };
/** Marimba-artig: Grundton + Oberton, schnell abklingend */
const mallet = (f) => (t) => env(t, 0.5, 0.003, 7) * (sine(f, t) + 0.35 * sine(f * 4, t) * Math.exp(-20 * t));
const bell = (f) => (t) => env(t, 0.9, 0.002, 4.5) * (sine(f, t) + 0.5 * sine(f * 2.76, t) * Math.exp(-6 * t));

export const TONES = {
  /** klassische Telefonklingel: zwei Töne im schnellen Wechsel, 2 × 0,9 s, dann Pause */
  ring_classic: () =>
    render(3.2, [0, 1.2].map((at) => ({ at, len: 0.9, voice: (t) => flat(t, 0.9) * (Math.floor(t * 25) % 2 ? sine(1150, t) : sine(900, t)) })), 0.42),
  /** Marimba-Arpeggio */
  ring_marimba: () =>
    render(
      3,
      ['C5', 'E5', 'G5', 'C6', 'G5', 'E5', 'G5', 'C6'].map((k, i) => ({ at: i * 0.22, len: 0.5, voice: mallet(NOTE[k]) })),
      0.45,
    ),
  /** digitale Pieptöne: 4 × kurz, Pause, 4 × kurz */
  ring_digital: () =>
    render(
      2.6,
      [0, 0.12, 0.24, 0.36, 0.9, 1.02, 1.14, 1.26].map((at) => ({ at, len: 0.08, voice: (t) => flat(t, 0.08, 0.004) * square(1400, t) })),
      0.38,
    ),
  /** weiche Pulse mit steigender Tonhöhe */
  ring_pulse: () =>
    render(
      3,
      [0, 0.45, 0.9, 1.35].map((at, i) => ({ at, len: 0.35, voice: (t) => flat(t, 0.35, 0.05) * sine(600 + i * 90 + t * 300, t) })),
      0.5,
    ),
  /** SMS: zwei Glockentöne */
  sms_chime: () => render(1.3, [{ at: 0, len: 0.9, voice: bell(NOTE.E6) }, { at: 0.18, len: 0.9, voice: bell(NOTE.B6) }], 0.4),
  /** SMS: zwei aufsteigende „Blasen“ */
  sms_bubble: () =>
    render(
      0.55,
      [0, 0.2].map((at) => ({ at, len: 0.14, voice: (t) => flat(t, 0.14, 0.01) * sine(500 + t * 6000, t) })),
      0.45,
    ),
  /** SMS: zwei kurze Pieptöne */
  sms_beep: () => render(0.5, [0, 0.2].map((at) => ({ at, len: 0.1, voice: (t) => flat(t, 0.1, 0.005) * sine(2000, t) })), 0.4),
};

const check = process.argv.includes('--check');
let stale = 0;
mkdirSync(OUT, { recursive: true });
for (const [name, make] of Object.entries(TONES)) {
  const file = join(OUT, `${name}.wav`);
  const buf = wav(make());
  if (check) {
    if (!existsSync(file) || !readFileSync(file).equals(buf)) {
      console.error(`veraltet: ${file}`);
      stale++;
    }
  } else writeFileSync(file, buf);
}
if (check && stale) process.exit(1);
if (!check) console.log(`${Object.keys(TONES).length} Töne geschrieben nach ${OUT}`);
