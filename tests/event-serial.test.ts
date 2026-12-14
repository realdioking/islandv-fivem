import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Serialisierung je Spieler (13.12.2026): asynchrone Client-Events eines Spielers laufen nacheinander,
 * andere Spieler parallel; Ausnahmen per serial:false; Zeitlimit gegen Blockaden; Aufräumen beim Verlassen.
 */
const handlers = new Map<string, (...a: unknown[]) => unknown>();
const g = globalThis as Record<string, unknown>;
Object.assign(g, {
  on: () => undefined,
  onNet: (n: string, f: (...a: unknown[]) => unknown) => handlers.set(n, f),
  emitNet: () => undefined,
  GetConvar: (_n: string, fb: string) => fb,
  source: 0,
});

let E: typeof import('../src/server/core/events');
let players: typeof import('../src/server/core/player').players;
const log: string[] = [];

/** Steuerbares Promise: Handler warten darauf, der Test löst es auf. */
function gate() {
  let open!: () => void;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
}

function fire(src: number, name: string, ...args: unknown[]): Promise<void> | undefined {
  g.source = src;
  return handlers.get(name)!(...args) as Promise<void> | undefined;
}
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

const gates = new Map<string, ReturnType<typeof gate>>();
function waitGate(key: string): Promise<void> {
  const gt = gate();
  gates.set(key, gt);
  return gt.promise;
}

beforeAll(async () => {
  E = await import('../src/server/core/events');
  ({ players } = await import('../src/server/core/player'));
  const { arg } = await import('../src/shared/validation');
  for (const id of [1, 2, 3]) players.get(id).accountId = id * 10;

  E.onClient('t_slow', [arg.str(20)], async (p, tag) => {
    log.push(`${p.id}:${tag}:start`);
    await waitGate(`${p.id}:${tag}`);
    log.push(`${p.id}:${tag}:end`);
  });
  E.onClient('t_sync', [arg.str(20)], (p, tag) => {
    log.push(`${p.id}:${tag}:sync`);
  });
  E.onClient('t_free', [arg.str(20)], (p, tag) => {
    log.push(`${p.id}:${tag}:free`);
  }, { serial: false });
  E.onClient('t_throw', [], async (p) => {
    log.push(`${p.id}:throw`);
    await Promise.resolve();
    throw new Error('absichtlich');
  });
  E.onClient('t_hang', [], (p) => {
    log.push(`${p.id}:hang`);
    return new Promise<void>(() => undefined);
  });
  E.onClient('t_heavy', [], () => undefined, { cost: 50 });
  for (const n of ['t_q0', 't_q1', 't_q2']) E.onClient(n, [arg.str(20)], (p, tag) => void log.push(`${p.id}:${tag}:q`));
});

beforeEach(() => {
  log.length = 0;
  gates.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Serialisierung je Spieler', () => {
  it('Doppelklick: zweites Event startet erst nach dem ersten (auch über await hinweg)', async () => {
    const a = fire(1, 't_slow', 'a');
    const b = fire(1, 't_slow', 'b');
    // Erster Handler startet synchron wie ohne Warteschlange
    expect(log).toEqual(['1:a:start']);
    expect(E.serialQueueState(1)).toEqual({ running: 't_slow', waiting: 1 });
    await flush();
    expect(log).toEqual(['1:a:start']);
    gates.get('1:a')!.open();
    await a;
    await flush();
    expect(log).toEqual(['1:a:start', '1:a:end', '1:b:start']);
    gates.get('1:b')!.open();
    await b;
    expect(log).toEqual(['1:a:start', '1:a:end', '1:b:start', '1:b:end']);
    // leere Schlange hinterlässt keinen Eintrag
    expect(E.serialQueueState(1)).toEqual({ running: null, waiting: 0 });
  });

  it('verschiedene Events desselben Spielers in Eingangsreihenfolge', async () => {
    const a = fire(1, 't_slow', 'a');
    const s = fire(1, 't_sync', 's');
    expect(log).toEqual(['1:a:start']);
    gates.get('1:a')!.open();
    await Promise.all([a, s]);
    expect(log).toEqual(['1:a:start', '1:a:end', '1:s:sync']);
  });

  it('andere Spieler laufen parallel', async () => {
    const a = fire(1, 't_slow', 'a');
    const b = fire(2, 't_slow', 'b');
    expect(log).toEqual(['1:a:start', '2:b:start']);
    gates.get('2:b')!.open();
    gates.get('1:a')!.open();
    await Promise.all([a, b]);
  });

  it('serial:false läuft sofort, auch während ein Handler desselben Spielers wartet', async () => {
    const a = fire(1, 't_slow', 'a');
    fire(1, 't_free', 'f');
    expect(log).toEqual(['1:a:start', '1:f:free']);
    gates.get('1:a')!.open();
    await a;
  });

  it('Fehler im Handler (Ausnahme oder ungültige Daten) gibt die Warteschlange frei', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const t = fire(1, 't_throw');
    const bad = fire(1, 't_sync', 12345); // ungültig: Zahl statt Text
    const ok = fire(1, 't_sync', 'ok');
    await Promise.all([t, bad, ok]);
    expect(log).toEqual(['1:throw', '1:ok:sync']);
    expect(E.serialQueueState(1)).toEqual({ running: null, waiting: 0 });
  });

  it('hängender Handler: Zeitlimit gibt die Schlange mit Warnung frei, kein Deadlock', async () => {
    vi.useFakeTimers();
    const out: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((m: unknown) => void out.push(String(m)));
    fire(1, 't_hang');
    const next = fire(1, 't_sync', 'danach');
    expect(log).toEqual(['1:hang']);
    vi.advanceTimersByTime(E.SERIAL_TIMEOUT_MS - 1);
    expect(log).toEqual(['1:hang']);
    vi.advanceTimersByTime(1);
    await next;
    expect(log).toEqual(['1:hang', '1:danach:sync']);
    expect(out.some((m) => m.includes('t_hang von Spieler 1 läuft seit über 10 s'))).toBe(true);
    expect(E.serialQueueState(1)).toEqual({ running: null, waiting: 0 });
  });

  it('Handler wartet auf ein späteres Event desselben Spielers: nach dem Zeitlimit läuft es, beide werden fertig', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const a = fire(1, 't_slow', 'a');
    // „Antwort“ des Clients, die den ersten Handler freigeben soll – steht hinter ihm in der Schlange
    let answered = false;
    const answer = fire(1, 't_sync', 'antwort')!.then(() => {
      answered = true;
      gates.get('1:a')!.open();
    });
    await flush();
    expect(answered).toBe(false);
    vi.advanceTimersByTime(E.SERIAL_TIMEOUT_MS);
    await answer;
    await a;
    expect(log).toEqual(['1:a:start', '1:antwort:sync', '1:a:end']);
  });

  it('kein Zeitgeber ohne wartende Events (lange Handler allein blockieren niemanden)', async () => {
    vi.useFakeTimers();
    const a = fire(1, 't_slow', 'a');
    expect(vi.getTimerCount()).toBe(0);
    gates.get('1:a')!.open();
    await a;
  });

  it('Verlassen: wartende Events werden verworfen (nicht ausgeführt), ihre Promises erfüllt', async () => {
    const a = fire(3, 't_slow', 'a');
    const b = fire(3, 't_sync', 'b');
    const c = fire(3, 't_sync', 'c');
    E.clearPlayerEventState(players.get(3));
    await Promise.all([b, c]);
    expect(E.serialQueueState(3)).toEqual({ running: null, waiting: 0 });
    gates.get('3:a')!.open();
    await a;
    await flush();
    expect(log).toEqual(['3:a:start', '3:a:end']);
  });

  it('Überlauf: mehr als MAX_PENDING_PER_PLAYER wartende Events werden verworfen', async () => {
    const out: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((m: unknown) => void out.push(String(m)));
    const a = fire(2, 't_slow', 'x');
    // Ratenlimit (40 je Event) nicht treffen: auf drei Eventnamen verteilen
    const all: (Promise<void> | undefined)[] = [];
    for (let i = 0; i < E.MAX_PENDING_PER_PLAYER + 5; i++) all.push(fire(2, `t_q${i % 3}`, `n${i}`));
    expect(E.serialQueueState(2).waiting).toBe(E.MAX_PENDING_PER_PLAYER);
    expect(out.filter((m) => m.includes('Warteschlange voll'))).toHaveLength(5);
    gates.get('2:x')!.open();
    await a;
    await Promise.all(all);
    expect(log.filter((l) => l.endsWith(':q'))).toHaveLength(E.MAX_PENDING_PER_PLAYER);
  });

  it('Gesamtprüfung 13.12.2026 (Perf.): Gesamt-Bucket je Spieler über alle Eventnamen – verwerfen und gedrosselt loggen, kein Kick', () => {
    const out: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((m: unknown) => void out.push(String(m)));
    let ran = 0;
    for (let i = 0; i < 10; i++) E.onClient(`t_many${i}`, [], () => void ran++, { serial: false });
    players.get(9).accountId = 90;
    // 10 Eventnamen × 30 = 300 Events am Stück: je Event unter dem 40er-Limit, insgesamt weit über der Spitze
    for (let n = 0; n < 30; n++) for (let i = 0; i < 10; i++) fire(9, `t_many${i}`);
    expect(ran).toBeGreaterThanOrEqual(E.PLAYER_EVENT_BURST);
    expect(ran).toBeLessThanOrEqual(E.PLAYER_EVENT_BURST + 1);
    const warns = out.filter((m) => m.includes('Gesamt-Ratenlimit'));
    expect(warns).toHaveLength(1); // gedrosselt: eine Meldung, Rest gezählt
    expect(players.find(9)).toBeDefined(); // nicht gekickt
    // anderer Spieler unberührt
    ran = 0;
    fire(2, 't_many0');
    expect(ran).toBe(1);
    // Verlassen setzt den Bucket zurück
    E.clearPlayerEventState(players.get(9));
    ran = 0;
    fire(9, 't_many1');
    expect(ran).toBe(1);
  });

  it('Ratenlimit greift weiterhin vor der Warteschlange', () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(fire(1, 't_heavy')).toBeUndefined();
    expect(E.serialQueueState(1)).toEqual({ running: null, waiting: 0 });
  });
});
