import { parseIdentifiers, type PlayerIdentifiers } from '../../shared/identity';

/**
 * Spieler-Adapter: bildet die in der RageMP-Codebasis genutzte Player-API (GTANetworkAPI.Player)
 * auf FiveM-Natives ab, damit die Geschäftslogik strukturgleich portiert werden kann.
 *
 * RAGE → FiveM:
 *   player.Position      → GetEntityCoords/SetEntityCoords auf GetPlayerPed(src)
 *   player.Dimension     → Routing Bucket (SetPlayerRoutingBucket)
 *   player.TriggerEvent  → emitNet(name, src, …)
 *   player.SetSharedData → Player(src).state.set(key, value, true)
 *   player.SetData/GetData → serverseitige Map (ohne Netzwerk)
 *   player.Kick          → DropPlayer
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export class IvPlayer {
  /** Serverseitige, nicht replizierte Daten (Ersatz für SetData/GetData). */
  readonly data = new Map<string, unknown>();
  /** Account-ID nach erfolgreichem Login (Ersatz für Account.getAccountID(player)). */
  accountId: number | null = null;
  /** Account-Benutzername nach Login (in RAGE war das player.Name). */
  accountName: string | null = null;

  constructor(readonly id: number) {}

  get src(): string {
    return String(this.id);
  }
  get ped(): number {
    return GetPlayerPed(this.src);
  }
  /** Angezeigter FiveM-Name (frei wählbar – NICHT als Account-Schlüssel verwenden). */
  get displayName(): string {
    return GetPlayerName(this.src);
  }
  get exists(): boolean {
    return GetPlayerName(this.src) != null && GetPlayerName(this.src) !== '';
  }

  get position(): Vec3 {
    const [x = 0, y = 0, z = 0] = GetEntityCoords(this.ped);
    return { x, y, z };
  }
  set position(p: Vec3) {
    this.lastServerMove = Date.now();
    SetEntityCoords(this.ped, p.x, p.y, p.z, false, false, false, false);
  }
  /**
   * Zeitpunkt der letzten vom Server veranlassten Ortsänderung (Teleport, Dimensionswechsel, Modellwechsel mit Ziel,
   * Einsetzen in ein Fahrzeug). Das Anti-Cheat wertet Bewegungen kurz danach nicht als Teleport.
   */
  lastServerMove = 0;
  /** Phase 1b Teil 2: letzte Heilung/Weste durch den Server (Godmode-Prüfung über Schaden) */
  lastServerHeal = 0;
  markServerMove(): void {
    this.lastServerMove = Date.now();
  }
  get heading(): number {
    return GetEntityHeading(this.ped);
  }
  set heading(h: number) {
    SetEntityHeading(this.ped, h);
  }
  /** RAGE-Dimension = FiveM-Routing-Bucket. */
  get dimension(): number {
    return GetPlayerRoutingBucket(this.src);
  }
  set dimension(bucket: number) {
    this.lastServerMove = Date.now();
    SetPlayerRoutingBucket(this.src, bucket);
  }
  get armor(): number {
    return GetPedArmour(this.ped);
  }
  set armor(v: number) {
    this.lastServerHeal = Date.now();
    SetPedArmour(this.ped, Math.max(0, Math.min(100, Math.round(v))));
  }
  /** RAGE-Skala 0–100 (GTA-Ped-Gesundheit 100–200; ≤ 100 = tot). */
  get health(): number {
    return Math.max(0, Math.min(100, GetEntityHealth(this.ped) - 100));
  }
  /**
   * player.Health = v (RAGE-Skala 0–100, so stehen die Werte auch in der Datenbank).
   * Wird clientseitig gesetzt (kein Server-Setter in FiveM); der Client rechnet auf 100–200 um, 0 tötet.
   */
  setHealth(v: number): void {
    this.lastServerHeal = Date.now();
    this.triggerEvent('iv:core:setHealth', Math.max(0, Math.min(100, Math.round(v))));
  }

  distanceTo(p: Vec3): number {
    const a = this.position;
    return Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z);
  }

  triggerEvent(name: string, ...args: unknown[]): void {
    emitNet(name, this.id, ...args);
  }

  /** Vom Server gesetzte State-Bag-Werte – maßgeblich für den Schutz in core/statebag-guard.ts. */
  private readonly sharedValues = new Map<string, unknown>();

  /** Ersatz für SetSharedData: replizierter State-Bag-Wert. Nur der Server darf ihn ändern. */
  setShared(key: string, value: unknown): void {
    this.sharedValues.set(key, value);
    Player(this.src).state.set(key, value, true);
  }
  /** Zuletzt vom Server gesetzter Wert (undefined = nie gesetzt). */
  serverShared(key: string): unknown {
    return this.sharedValues.get(key);
  }
  ownsShared(key: string): boolean {
    return this.sharedValues.has(key);
  }
  getShared<T = unknown>(key: string): T | undefined {
    return Player(this.src).state[key] as T | undefined;
  }

  identifiers(): PlayerIdentifiers {
    return parseIdentifiers(getPlayerIdentifiers(this.src));
  }
  tokens(): string[] {
    return getPlayerTokens(this.src);
  }

  kick(reason = 'Du wurdest vom Server getrennt.'): void {
    DropPlayer(this.src, reason);
  }
}

/** Register aller verbundenen Spieler (Ersatz für NAPI.Pools.GetAllPlayers). */
class PlayerRegistry {
  private readonly byId = new Map<number, IvPlayer>();

  get(id: number | string): IvPlayer {
    const n = Number(id);
    let p = this.byId.get(n);
    if (!p) {
      p = new IvPlayer(n);
      this.byId.set(n, p);
    }
    return p;
  }
  find(id: number | string): IvPlayer | undefined {
    return this.byId.get(Number(id));
  }
  remove(id: number | string): IvPlayer | undefined {
    const p = this.byId.get(Number(id));
    this.byId.delete(Number(id));
    return p;
  }
  all(): IvPlayer[] {
    return [...this.byId.values()];
  }
  byAccount(accountId: number): IvPlayer | undefined {
    for (const p of this.byId.values()) if (p.accountId === accountId) return p;
    return undefined;
  }
  /** Spieler im Umkreis (Ersatz für TriggerClientEventInRange). */
  inRange(center: Vec3, range: number, dimension?: number): IvPlayer[] {
    return this.all().filter((p) => (dimension === undefined || p.dimension === dimension) && p.distanceTo(center) <= range);
  }
}

export const players = new PlayerRegistry();

/** Noch verbunden (gleiches Objekt im Register)? Nach jedem await prüfen, bevor Zustand angelegt wird. */
export function isConnected(p: IvPlayer): boolean {
  return players.find(p.id) === p;
}
