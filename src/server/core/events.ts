import { RateLimiter } from '../../shared/ratelimit';
import { parseArgs, ValidationError, type ArgSpec, type ParsedArgs } from '../../shared/validation';
import { createLogger } from './logger';
import { players, type IvPlayer } from './player';

/**
 * Netzwerk-Event-Schicht (Ersatz für [RemoteEvent("name")]).
 * Eventnamen bleiben unverändert (ADR-007). Jeder Handler bekommt den aufrufenden Spieler und
 * validierte Argumente; Fehler werden protokolliert und brechen den Server nie ab.
 */
const log = createLogger('events');
const limiter = new RateLimiter(40, 20);
const registered = new Set<string>();

export interface ClientEventOptions {
  /** Nur nach erfolgreichem Login erlaubt (Standard: true). */
  requireLogin?: boolean;
  /** Nur aufrufbar, wenn der Server das Event zuvor mit expectCallback() freigegeben hat (dynamische Callbacks). */
  requireExpectation?: boolean;
  /** Eigenes Ratenlimit-Gewicht (Standard 1). */
  cost?: number;
}

export function onClient<S extends readonly ArgSpec<unknown>[]>(
  name: string,
  specs: S,
  handler: (player: IvPlayer, ...args: ParsedArgs<S>) => void | Promise<void>,
  opts: ClientEventOptions = {},
): void {
  if (registered.has(name)) throw new Error(`Event "${name}" ist bereits registriert`);
  registered.add(name);
  const { requireLogin = true, requireExpectation = false, cost = 1 } = opts;
  onNet(name, async (...raw: unknown[]) => {
    const src = source;
    // Kein Anlegen hier: Events nach playerDropped dürfen keinen neuen Registereintrag erzeugen.
    const player = players.find(src);
    if (!player) return;
    if (!limiter.take(`${src}:${name}`, cost)) {
      log.warn(`Ratenlimit: ${name} von Spieler ${src}`);
      return;
    }
    if (requireLogin && player.accountId === null) {
      log.debug(`${name} von nicht eingeloggtem Spieler ${src} verworfen`);
      return;
    }
    if (requireExpectation && !consumeExpectation(player, name)) {
      log.warn(`Unerwarteter Callback ${name} von Spieler ${src} verworfen`);
      return;
    }
    try {
      const args = parseArgs(specs, raw);
      await handler(player, ...args);
    } catch (e) {
      if (e instanceof ValidationError) log.warn(`Ungültige Daten für ${name} von Spieler ${src}: ${e.message}`);
      else log.error(`Fehler in ${name} (Spieler ${src})`, e);
    }
  });
}

/* ---------- Dynamische Callbacks (NativeUI, YesNo, Amount, Payment, X-Menü) ---------- */

const expectations = new Map<string, number>();
const key = (p: IvPlayer, name: string) => `${p.id}|${name}`;

/** Erlaubt einem Spieler, das Event `name` innerhalb von ttlMs einmal aufzurufen. */
export function expectCallback(player: IvPlayer, name: string, ttlMs = 5 * 60_000): void {
  expectations.set(key(player, name), Date.now() + ttlMs);
}
function consumeExpectation(player: IvPlayer, name: string): boolean {
  const k = key(player, name);
  const until = expectations.get(k);
  expectations.delete(k);
  return until !== undefined && until >= Date.now();
}

/** Erwartung zurückziehen (z. B. Minigame abgebrochen) – ein später nachgeschobenes Ergebnis zählt dann nicht mehr. */
export function cancelCallback(player: IvPlayer, name: string): boolean {
  return expectations.delete(key(player, name));
}

export function clearPlayerEventState(player: IvPlayer): void {
  limiter.clear(`${player.id}:`);
  for (const k of expectations.keys()) if (k.startsWith(`${player.id}|`)) expectations.delete(k);
}

/* ---------- Server → Client ---------- */

export function emitAll(name: string, ...args: unknown[]): void {
  emitNet(name, -1, ...args);
}
export function emitTo(targets: readonly IvPlayer[], name: string, ...args: unknown[]): void {
  for (const p of targets) p.triggerEvent(name, ...args);
}

export function registeredEventNames(): string[] {
  return [...registered];
}
