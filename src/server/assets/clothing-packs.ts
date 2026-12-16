import type { Queryable } from '../core/db';
import { createLogger } from '../core/logger';

/**
 * CLOTHORDER 16.12.2026 (Betreiber: „so einfach wie jetzt – Pack in den Ordner legen –, aber ohne dass sich die Nummern
 * verschieben“).
 *
 * Problem: FiveM hängt Add-on-Kleidung in der Startreihenfolge der Ressourcen hinter die Originalkleidung. IslandV
 * speichert die so entstehenden Drawable-Nummern (clothitem, Outfits, character_cloth, Fraktionskleidung). Mit
 * `ensure [clothes]` legt FiveM die Reihenfolge selbst fest – ein neues Pack kann sich vor ein altes schieben.
 *
 * Lösung: Die Kleidungs-Packs stehen NICHT in der server.cfg. IslandV startet sie in der Ladephase selbst, in einer
 * festen, gespeicherten Reihenfolge (Tabelle clothing_packs, V112):
 *   - jedes Pack in `[assets]/[clothes]` (auch Unterordner in eckigen Klammern) wird gefunden,
 *   - bekannte Packs starten in ihrer gespeicherten Reihenfolge,
 *   - neue Packs bekommen die nächste Position (mehrere neue: alphabetisch) und starten danach,
 *   - fehlt ein bekanntes Pack, verschieben sich alle späteren Nummern → laute Warnung, /addcloth gesperrt, bis es
 *     wieder da ist (gespeicherte Daten bleiben unverändert, nur die Anzeige wäre falsch).
 * Die Ladephase läuft vor dem Annehmen von Verbindungen, also hat jeder Spieler dieselbe Reihenfolge.
 * Gestartet wird mit dem Server-Native StartResource (PACKSTART 16.12.2026: `ensure` per ExecuteCommand scheiterte
 * auf dem VPS an „Access denied for command start“ – ensure ruft intern start auf; StartResource braucht kein ACE-Recht,
 * die add_ace-Zeile in der server.cfg entfällt).
 */
const log = createLogger('clothing-packs');

export const CLOTHES_CATEGORY = '[clothes]';
/** zulässige Ordnernamen für Kleidungs-Packs (kein Leerzeichen, kein Semikolon …) */
export const SAFE_PACK_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
/** merkt über einen Neustart der islandv-Ressource hinweg, dass IslandV die Packs gestartet hat */
export const STARTED_FLAG = 'ivClothingPacksStarted';

export interface ResourceInfo {
  name: string;
  path: string;
  state: string;
}
export interface PackEnv {
  list(): ResourceInfo[];
  /** Ressource starten (FiveM: StartResource) */
  start(name: string): void;
  state(name: string): string;
  /** true, wenn IslandV die Packs in dieser Serverlaufzeit schon gestartet hat */
  startedBefore(): boolean;
  markStarted(): void;
}

/** liegt die Ressource in einem `[clothes]`-Ordner? (Windows- und Linux-Pfade) */
export function isClothesPath(path: string): boolean {
  return `${String(path).replace(/\\/g, '/')}/`.includes(`/${CLOTHES_CATEGORY}/`);
}

export interface PackPlan {
  /** Startreihenfolge */
  order: string[];
  /** neu erkannt, ans Ende gehängt */
  added: string[];
  /** gespeichert, aber nicht mehr vorhanden */
  missing: string[];
}
/** Reihenfolge aus gespeicherter Liste (nach Position) und gefundenen Packs */
export function planPackOrder(known: readonly string[], present: readonly string[]): PackPlan {
  const have = new Set(present);
  const knownSet = new Set(known);
  const added = present.filter((n) => !knownSet.has(n)).sort((a, b) => a.localeCompare(b, 'en'));
  return { order: [...known.filter((n) => have.has(n)), ...added], added, missing: known.filter((n) => !have.has(n)) };
}

export interface PackStatus {
  order: string[];
  missing: string[];
  /** von außen (server.cfg) gestartet – Reihenfolge nicht unter Kontrolle */
  foreign: string[];
  /** konnte nicht gestartet werden (fxmanifest kaputt, Abhängigkeit fehlt …) */
  failed: string[];
  /** ungültiger Ordnername, nicht gestartet */
  invalid: string[];
}
let status: PackStatus = { order: [], missing: [], foreign: [], failed: [], invalid: [] };
export const clothingPackStatus = (): PackStatus => status;

/** Grund, warum neue Kleidung gerade nicht eingetragen werden darf (null = in Ordnung) */
export function clothingOrderProblem(s: PackStatus = status): string | null {
  if (s.missing.length) return `Kleidungs-Pack fehlt: ${s.missing.join(', ')} – alle späteren Nummern sind verschoben. Pack wieder in [clothes] legen und neu starten.`;
  if (s.foreign.length) return `Kleidungs-Packs wurden von der server.cfg gestartet (${s.foreign.join(', ')}) – Reihenfolge nicht gesichert. „ensure [clothes]“/Einzelzeilen aus der server.cfg entfernen.`;
  if (s.failed.length) return `Kleidungs-Packs nicht gestartet: ${s.failed.join(', ')} – Fehler darüber in der Konsole prüfen (fxmanifest.lua, Abhängigkeiten).`;
  return null;
}

function fivemEnv(): PackEnv {
  const g = globalThis as unknown as {
    GetNumResources: () => number;
    GetResourceByFindIndex: (i: number) => string;
    GetResourcePath: (n: string) => string;
    GetResourceState: (n: string) => string;
    StartResource: (n: string) => boolean;
    GlobalState?: { [k: string]: unknown; set?: (k: string, v: unknown, r: boolean) => void };
  };
  return {
    list() {
      const out: ResourceInfo[] = [];
      for (let i = 0; i < g.GetNumResources(); i++) {
        const name = g.GetResourceByFindIndex(i);
        if (name) out.push({ name, path: g.GetResourcePath(name) ?? '', state: g.GetResourceState(name) });
      }
      return out;
    },
    start: (name) => void g.StartResource(name),
    state: (name) => g.GetResourceState(name),
    startedBefore: () => g.GlobalState?.[STARTED_FLAG] === true,
    markStarted: () => g.GlobalState?.set?.(STARTED_FLAG, true, false),
  };
}

/** Ladeschritt: Reihenfolge sichern und Packs starten. Rückgabe = Logzeile. */
export async function loadClothingPacks(q: Queryable, env: PackEnv = fivemEnv()): Promise<string> {
  const all = env.list().filter((r) => isClothesPath(r.path));
  const invalid = all.filter((r) => !SAFE_PACK_NAME.test(r.name)).map((r) => r.name);
  const valid = all.filter((r) => SAFE_PACK_NAME.test(r.name));
  const rows = await q.query<{ name: string }>('SELECT `name` FROM `clothing_packs` ORDER BY `position`');
  const plan = planPackOrder(
    rows.map((r) => String(r.name)),
    valid.map((r) => r.name),
  );
  for (const name of plan.added) await q.execute('INSERT IGNORE INTO `clothing_packs` (`name`) VALUES (?)', [name]);

  // Beim ersten Start dieser Serverlaufzeit darf noch kein Pack laufen – sonst hat die server.cfg sie gestartet.
  const foreign = env.startedBefore() ? [] : valid.filter((r) => r.state === 'started' || r.state === 'starting').map((r) => r.name);
  const failed: string[] = [];
  for (const name of plan.order) {
    if (env.state(name) === 'started') continue;
    env.start(name);
    const s = env.state(name);
    if (s !== 'started' && s !== 'starting') failed.push(name);
  }
  env.markStarted();
  status = { order: plan.order, missing: plan.missing, foreign, failed, invalid };

  if (invalid.length) log.warn(`Kleidungs-Pack mit ungültigem Ordnernamen nicht gestartet (nur A–Z, 0–9, _ . -): ${invalid.join(', ')}`);
  if (plan.added.length) log.info(`Neue Kleidungs-Packs hinten angehängt: ${plan.added.join(', ')}`);
  const problem = clothingOrderProblem();
  if (problem) log.error(`ACHTUNG Kleidungsnummern: ${problem}`);
  return plan.order.length ? `Kleidungs-Packs in fester Reihenfolge: ${plan.order.join(' → ')}` : 'Kleidungs-Packs: keine in [clothes]';
}
