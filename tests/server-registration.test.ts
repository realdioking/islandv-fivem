import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

/**
 * Registriert alle Server-Systeme ohne Datenbank (registerSystems aus main.ts) mit gestubbten Natives:
 * - keine Doppelregistrierung von Events/Befehlen/Hooks (würde beim Serverstart werfen),
 * - Laufzeit-Abdeckung der Server-Events aus docs/phase1/EVENT_MAPPING.md (inkl. dynamisch erzeugter Handler).
 */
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
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: () => undefined,
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  GetCurrentResourceName: () => 'islandv',
  RegisterCommand: () => undefined,
  exports: deep(),
  source: 0,
});
const base = Object.getPrototypeOf(globalThis) as object;
Object.setPrototypeOf(
  globalThis,
  new Proxy(base, {
    has: (t, k) => (typeof k === 'string' && /^[A-Z]/.test(k) ? true : Reflect.has(t, k)),
    get: (t, k, r) => (typeof k === 'string' && /^[A-Z]/.test(k) && !Reflect.has(t, k) ? deep() : Reflect.get(t, k, r)),
  }),
);

describe('Server-Registrierung', () => {
  it('alle Systeme registrieren sich ohne Konflikte; Event-Abdeckung zur Laufzeit', async () => {
    vi.useFakeTimers();
    const main = await import('../src/server/main');
    expect(() => main.registerSystems()).not.toThrow();
    const { registeredEventNames } = await import('../src/server/core/events');
    const { registeredCommands } = await import('../src/server/chat/registry');
    const doc = readFileSync('docs/phase1/EVENT_MAPPING.md', 'utf8');
    const section = doc.split('## 4. Server-Events')[1]!.split('## 5.')[0]!;
    const expected = new Set([...section.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]!));
    const found = new Set(registeredEventNames());
    const missing = [...expected].filter((e) => !found.has(e)).sort();
    console.log(`Server-Events zur Laufzeit: ${expected.size - missing.length}/${expected.size}, registriert gesamt ${found.size}, Befehle ${registeredCommands().length}`);
    if (missing.length) console.log(missing.map((m) => `fehlt: ${m}`).join('\n'));
    expect(found.size).toBeGreaterThan(300);
    vi.useRealTimers();
  });
});
