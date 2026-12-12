import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Laufzeit-Abdeckung der NUI-Auslöser: lädt den kompletten Client (main.ts) mit gestubbten Natives, sammelt alle
 * registrierten Event-Handler (auch dynamisch erzeugte wie die Laptop-Weiterleitungen) und prüft, welche
 * mp.trigger-Aufrufe der Oberfläche keinen Empfänger haben. Präfix-Auslöser ("laptop_lspd_" + x) zählen als
 * abgedeckt, wenn ein Handler mit diesem Präfix existiert.
 */
const registered = new Set<string>();
function deep(): unknown {
  const fn = function () {
    return deep();
  };
  return new Proxy(fn, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : deep()),
    apply: () => deep(),
    set: () => true,
  });
}
const stubs: Record<string, unknown> = {
  onNet: (n: string) => registered.add(n),
  on: (n: string) => registered.add(n),
  AddEventHandler: (n: string) => registered.add(n),
  RegisterNetEvent: () => undefined,
  RegisterNuiCallback: () => undefined,
  RegisterNuiCallbackType: () => undefined,
  RegisterCommand: () => undefined,
  RegisterKeyMapping: () => undefined,
  setTick: () => 0,
  clearTick: () => undefined,
  exports: deep(),
  GetCurrentResourceName: () => 'islandv',
};
const realGlobal = globalThis as Record<string, unknown>;
for (const [k, v] of Object.entries(stubs)) realGlobal[k] = v;
const base = Object.getPrototypeOf(globalThis) as object;
Object.setPrototypeOf(
  globalThis,
  new Proxy(base, {
    has: (t, k) => (typeof k === 'string' && /^[A-Z]/.test(k) ? true : Reflect.has(t, k)),
    get: (t, k, r) => (typeof k === 'string' && /^[A-Z]/.test(k) && !Reflect.has(t, k) ? deep() : Reflect.get(t, k, r)),
  }),
);

/**
 * Auslöser, die auch im Original ins Leere liefen (kein Client- oder kein Server-Empfänger) – kein Funktionsverlust.
 */
const DEAD_IN_ORIGINAL = new Map<string, string>([
  ['clothShop_showBody', 'keybind/index.js ruft es lokal auf, niemand registriert es'],
  ['clothShop_unshowBody', 'dito'],
  ['notification_show', 'FIB.vue – kein Empfänger im Original'],
  ['login_kick', 'Login.vue – kein Empfänger im Original'],
  ['shoprob_sendText', 'Shoprob.vue – kein Empfänger im Original'],
  ['quizfight_requestMainscreen', 'kein Empfänger im Original'],
  ['quizfight_requestToplist', 'Client leitete weiter, Server ohne RemoteEvent'],
  ['smartphone_requestNumber', 'service.vue – kein Empfänger im Original'],
  ['tattoo_rem', 'Client leitete weiter, Server ohne RemoteEvent'],
  ...['extra_', 'requestParagraph', 'giveCrime', 'requestVehicleData', 'sendMessage', 'sendNotification', 'removeCrime', 'removeLicense', 'addMember', 'kick', 'uprank', 'downrank', 'gtf', 'fmedic', 'saveDetails'].map(
    (a) => [`laptop_special_${a}`, 'SPECIAL.vue – im Original ohne Client-/Server-Empfänger'] as [string, string],
  ),
]);
/** Noch zu portieren (PLY-04 Animationsmenü) */
const PENDING = new Set(['animation_playAnim', 'animation_bindkey', 'animation_request']);

const walk = (d: string, ext: string[]): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p, ext) : ext.some((e) => p.endsWith(e)) ? [p] : [];
  });

describe('NUI-Auslöser zur Laufzeit', () => {
  it('jeder mp.trigger der Oberfläche hat einen Client-Empfänger', async () => {
    await import('../../src/client/main');
    const ui = new Map<string, string>();
    for (const f of walk('ui/src', ['.vue', '.js', '.ts'])) {
      for (const m of readFileSync(f, 'utf8').matchAll(/mp\.trigger\(\s*['"]([\w:.-]+)['"]/g)) if (!ui.has(m[1]!)) ui.set(m[1]!, f.replace(/\\/g, '/'));
    }
    const ignore = new Set(['player_chat', ...DEAD_IN_ORIGINAL.keys()]);
    const all = [...registered];
    const missing = [...ui].filter(([n]) => !ignore.has(n) && !registered.has(n) && !(n.endsWith('_') && all.some((r) => r.startsWith(n))));
    if (missing.length) console.log(missing.map(([n, f]) => `fehlt: ${n} (${f})`).join('\n'));
    console.log(`Laufzeit-Abdeckung: ${ui.size - missing.length}/${ui.size}, registrierte Client-Events: ${registered.size}`);
    expect(registered.size).toBeGreaterThan(100);
    expect(missing.map(([n]) => n).filter((n) => !PENDING.has(n))).toEqual([]);
  });
});
