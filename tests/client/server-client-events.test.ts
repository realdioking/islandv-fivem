import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Abdeckung Server → Client (12.12.2026): lädt den kompletten Client (main.ts) mit gestubbten Natives, sammelt alle
 * registrierten Event-Handler und prüft, ob jedes Event, das der Server per triggerEvent/emitAll/emitTo/emitNet
 * an Clients schickt, dort einen Empfänger hat. Ein Event ohne Empfänger verpufft in FiveM still – genau das
 * soll dieser Test verhindern. Vorlagen-Namen (`laptop_${x}_…`) zählen als abgedeckt, wenn ein Handler mit dem
 * statischen Präfix existiert.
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
 * Server-Events, die bewusst keinen Client-Empfänger haben – mit Begründung. Jeder Eintrag muss im Servercode
 * noch vorkommen (sonst veraltet und zu löschen).
 */
const NO_RECEIVER = new Map<string, string>([
  // Voice: Bestand nutzte SaltyChat/YaCA-Plugins; jetzt FiveM-Mumble (modules/voice.ts schaltet Tote über state.dead stumm)
  ['SaltyChat_PlayerDied', 'SaltyChat-Plugin-Event (PlayerDeath.cs) – Mumble regelt Tod über den dead-State'],
  ['yaca:setAlive', 'YaCA-Plugin-Event (CharacterHandler.cs) – Mumble regelt Tod/Revive über den dead-State'],
  // Antworten auf Anfragen, die weder der Bestands-Client noch die Oberfläche je gesendet hat
  ['atm_responseData', 'Antwort auf atm_requestData – kein Client/UI fragt an; Atm-Fenster bekommt Daten per window_show'],
  ['clothShop_responseData', 'Antwort auf clothShop_requestData – kein Client/UI fragt an; ClothShop lädt per clothShop_requestClothItem'],
  ['fuelstation_responseData', 'Antwort auf fuelstation_request – Bestands-Empfänger erreichte das Fenster nie, Fuelstation.vue hat kein setData'],
  ['login_getUsername', 'Antwort auf login_getUsername – kein Client/UI fragt an; Vorbelegung kommt mit dem Login-Fenster (loginPrefill)'],
  // Träger-Seite: Animation setzt der Server, Anheften steuert der Getragene (player_carried_start) bzw. State-Bag „carry“
  ['player_carry_start', 'im Bestand ohne Empfänger; Tragen läuft über State-Bag carry + player_carried_start'],
]);

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });

/** Alle Eventnamen, die der Server an Clients sendet (Name → erste Fundstelle). */
function serverToClientEvents(): Map<string, string> {
  const out = new Map<string, string>();
  const patterns = [
    /\.triggerEvent\(\s*(['"`])([^'"`]+)\1/g,
    /\bemitAll\(\s*(['"`])([^'"`]+)\1/g,
    /\bemitTo\([^,]+,\s*(['"`])([^'"`]+)\1/g,
    /\bemitNet\(\s*(['"`])([^'"`]+)\1/g,
    /\beventToTable\(\s*(['"`])([^'"`]+)\1/g,
  ];
  for (const f of walk('src/server')) {
    const src = readFileSync(f, 'utf8');
    for (const re of patterns) {
      for (const m of src.matchAll(re)) {
        const line = src.slice(0, m.index).split('\n').length;
        if (!out.has(m[2]!)) out.set(m[2]!, `${f.replace(/\\/g, '/')}:${line}`);
      }
    }
  }
  return out;
}

describe('Server → Client-Events zur Laufzeit', () => {
  it('jedes vom Server gesendete Event hat einen Client-Empfänger (oder eine begründete Ausnahme)', async () => {
    await import('../../src/client/main');
    const sent = serverToClientEvents();
    const all = [...registered];
    const covered = (n: string): boolean => {
      if (registered.has(n)) return true;
      const i = n.indexOf('${');
      if (i < 0) return false;
      const prefix = n.slice(0, i);
      return prefix.length > 0 && all.some((r) => r.startsWith(prefix));
    };
    const missing = [...sent].filter(([n]) => !NO_RECEIVER.has(n) && !covered(n));
    if (missing.length) console.log(missing.map(([n, f]) => `ohne Empfänger: ${n} (${f})`).join('\n'));
    console.log(`Server→Client-Abdeckung: ${sent.size - missing.length}/${sent.size}`);
    expect(sent.size).toBeGreaterThan(100);
    expect(missing.map(([n]) => n)).toEqual([]);
  });

  it('Ausnahmeliste enthält nur Events, die der Server tatsächlich noch sendet', () => {
    const sent = serverToClientEvents();
    expect([...NO_RECEIVER.keys()].filter((n) => !sent.has(n))).toEqual([]);
  });
});
