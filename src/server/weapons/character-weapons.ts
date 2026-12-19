import type { Character } from '../character/character';
import type { Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { ammoType, weaponHash } from './hashes';
import { attachmentKey, componentsOf, parseAttachments } from '../../shared/weapon-attachments';

const log = createLogger('weapons');

/** CharacterWeapon (Handler/Characters/CharacterWeapon.cs) */
export interface WeaponEntry {
  ammo: number;
  /** WAFFEN2 Etappe 4: angebrachte Aufsätze (Aufsatz-Item-IDs, shared/weapon-attachments.ts) */
  att?: number[];
}
export type WeaponSet = Map<string, WeaponEntry>;
export type WeaponSetKind = 'normal' | 'duty' | 'specialDuty';

type TxQueryable = Queryable & { transaction?<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> };

/** isDuty/isSpecialDuty je Satz */
const KIND_FLAGS: Record<WeaponSetKind, [number, number]> = { normal: [0, 0], duty: [1, 0], specialDuty: [1, 1] };

/** Abgegebene Schüsse seit dem letzten log_bullets (Var.bulletShoot) */
export const bulletCounter = { value: 0 };

/**
 * Waffen eines Charakters (CharacterHandler: weapons, normalWeapons, dutyWeapons, specialDutyWeapons, hasGun,
 * giveGun, giveAmmo, removeWeapon, removeWeapons, giveWeapons, loadWeapons, SaveWeaponsToDatabase).
 * `active` ist der Satz für den aktuellen Dienststatus; die drei Speicher-Sätze werden beim Speichern abgeglichen.
 * Munitionsstände kommen nur noch vom Server (Ausgabe, Item) oder sinken durch Client-Meldungen – nie steigen sie
 * durch Client-Daten (Bestand übernahm den Client-Wert bis +50 Toleranz).
 */
export class CharacterWeapons {
  active: WeaponSet = new Map();
  readonly sets: Record<WeaponSetKind, WeaponSet> = { normal: new Map(), duty: new Map(), specialDuty: new Map() };
  /** Speichern nur nach Änderungen (Bestand: alle 10 s DELETE + INSERT aller Waffen) */
  private dirty = false;
  /** Gesamtprüfung 13.12.2026 (Perf.): zuletzt in der DB stehender Stand je Satz und Waffe (rowKey → Munition|Aufsätze) */
  private persisted = new Map<string, string>();
  /** Gesamtprüfung 13.12.2026: DB enthält Zeilen, die der Abgleich nicht abbilden kann → einmal komplett neu schreiben */
  private fullRewrite = false;

  /**
   * WAFFEN2 19.12.2026: per /adminwaffe ausgegebene Waffen. Waffe → Satz und Stand VOR der Ausgabe (null = vorher nicht
   * vorhanden). Gespeichert wird immer dieser alte Stand – Admin-Waffen erreichen die Datenbank nie und sind beim
   * Verlassen (auch nach Absturz) weg; /adminwaffeweg stellt den alten Stand wieder her.
   */
  readonly admin = new Map<string, { kind: WeaponSetKind; prev: number | null }>();

  constructor(private readonly c: Character) {}

  isAdminWeapon(name: string): boolean {
    return this.admin.has(name);
  }

  /** Admin-Waffe ausgeben (Munition wird gesetzt, nicht addiert); alter Stand bleibt bei mehrfacher Ausgabe der erste */
  giveAdmin(name: string, ammo: number): void {
    if (!this.admin.has(name)) this.admin.set(name, { kind: this.currentKind(), prev: this.active.has(name) ? this.ammo(name) : null });
    this.giveGun(name, ammo, false);
  }

  /** Admin-Waffe abnehmen → alter Stand (Waffe weg, wenn sie vorher nicht da war). false = keine Admin-Waffe */
  takeAdmin(name: string): boolean {
    const o = this.admin.get(name);
    if (!o) return false;
    this.admin.delete(name);
    const live = o.kind === this.currentKind();
    const set = live ? this.active : this.sets[o.kind];
    if (o.prev === null) {
      set.delete(name);
      if (live) {
        this.sets[o.kind].delete(name);
        RemoveWeaponFromPed(this.ped, weaponHash(name));
        this.syncTypeAmmo(name);
      }
    } else {
      const w = set.get(name);
      if (w) w.ammo = o.prev;
      else set.set(name, { ammo: o.prev });
      if (live) {
        if (!w) GiveWeaponToPed(this.ped, weaponHash(name), o.prev, false, false);
        this.syncTypeAmmo(name);
      }
    }
    this.dirty = true;
    return true;
  }

  private get ped(): number {
    return this.c.player.ped;
  }

  /** Welcher Speicher-Satz zum aktuellen Dienststatus gehört */
  currentKind(): WeaponSetKind {
    return this.c.specialduty ? 'specialDuty' : this.c.duty ? 'duty' : 'normal';
  }

  async load(q: Queryable): Promise<void> {
    for (const s of Object.values(this.sets)) s.clear();
    const rows = await q.query('SELECT `weaponHash`, `amount`, `isDuty`, `isSpecialDuty`, `attachments` FROM `character_weapons` WHERE `character_id` = ?', [this.c.characterId]);
    this.persisted = new Map();
    this.fullRewrite = false;
    for (const r of rows) {
      const kind: WeaponSetKind = Number(r.isSpecialDuty) ? 'specialDuty' : Number(r.isDuty) ? 'duty' : 'normal';
      const name = String(r.weaponHash);
      const ammo = Number(r.amount) || 0;
      const att = parseAttachments(r.attachments);
      this.sets[kind].set(name, att.length > 0 ? { ammo, att } : { ammo });
      // Gesamtprüfung 13.12.2026: Abgleich nur für Zeilen mit den üblichen Flags; sonst (z. B. isDuty 0 + isSpecialDuty 1,
      // oder doppelte Zeile ohne V005) beim ersten Speichern wie bisher alles neu schreiben
      const key = rowKey(kind, name);
      const [d, sd] = KIND_FLAGS[kind];
      if (Number(r.isDuty) !== d || Number(r.isSpecialDuty) !== sd || this.persisted.has(key) || ammo !== Number(r.amount)) this.fullRewrite = true;
      this.persisted.set(key, signature(ammo, att));
    }
    this.active = cloneSet(this.sets[this.currentKind()]);
    this.dirty = false;
  }

  has(name: string): boolean {
    return this.active.has(name);
  }
  ammo(name: string): number {
    return this.active.get(name)?.ammo ?? 0;
  }

  /** Audit 12.12.2026: aktive Waffen desselben Munitionstyps (teilen in GTA einen Vorrat) */
  private sameType(name: string): [string, WeaponEntry][] {
    const t = ammoType(name);
    return [...this.active].filter(([n]) => ammoType(n) === t);
  }

  /** Audit 12.12.2026: Vorrat des Munitionstyps = Summe aller aktiven Waffen dieses Typs (so steht er auch am Ped) */
  typeAmmo(name: string): number {
    let sum = 0;
    for (const [, w] of this.sameType(name)) sum += Math.max(0, w.ammo);
    return sum;
  }

  /** Audit 12.12.2026: Typ-Vorrat am Ped auf den Serverstand setzen (über eine noch vorhandene Waffe des Typs) */
  syncTypeAmmo(name: string): void {
    const holder = this.active.has(name) ? name : this.sameType(name)[0]?.[0];
    if (holder) SetPedAmmo(this.ped, weaponHash(holder), this.typeAmmo(holder));
  }

  /**
   * giveWeapons: alle aktiven Waffen an den Ped, dann unbewaffnet in der Hand.
   * 13.12.2026: vorher alles entfernen – GiveWeaponToPed addiert Munition zum vorhandenen Typ-Vorrat; ein erneutes
   * Ausgeben (z. B. iv:weapon:resync) hätte den Ped-Vorrat sonst über den Serverstand hinaus erhöht.
   */
  giveAll(): void {
    RemoveAllPedWeapons(this.ped, true);
    for (const [name, w] of this.active) {
      GiveWeaponToPed(this.ped, weaponHash(name), w.ammo, false, false);
      this.applyComponents(name);
    }
    this.selectUnarmed();
  }

  /** WAFFEN2 Etappe 4: Aufsätze dieser Waffe (Aufsatz-Item-IDs) */
  attachments(name: string): number[] {
    return [...(this.active.get(name)?.att ?? [])];
  }

  /** Aufsätze setzen (Waffe aus einem Varianten-Item ausgerüstet) und am Ped anbringen */
  setAttachments(name: string, att: readonly number[]): void {
    const w = this.active.get(name);
    if (!w) return;
    if (att.length > 0) w.att = [...att];
    else delete w.att;
    this.applyComponents(name);
    this.dirty = true;
  }

  /** einen Aufsatz anbringen (Aufsatz-Item benutzt) */
  addAttachment(name: string, itemId: number): void {
    const w = this.active.get(name);
    if (!w) return;
    w.att = [...(w.att ?? []), itemId];
    this.applyComponents(name);
    this.dirty = true;
  }

  /** GTA-Komponenten der Aufsätze am Ped anbringen (nach jedem Ausgeben der Waffe – GTA vergisst sie mit der Waffe) */
  private applyComponents(name: string): void {
    const att = this.active.get(name)?.att;
    if (!att || att.length === 0) return;
    for (const comp of componentsOf(name, att)) GiveWeaponComponentToPed(this.ped, weaponHash(name), GetHashKey(comp));
  }

  selectUnarmed(): void {
    const unarmed = weaponHash('Unarmed');
    GiveWeaponToPed(this.ped, unarmed, 1, false, false);
    SetCurrentPedWeapon(this.ped, unarmed, true);
  }

  /** giveGun(weapon, ammo, add) */
  giveGun(name: string, ammo: number, add: boolean): void {
    const w = this.active.get(name);
    if (!w) {
      this.active.set(name, { ammo });
      GiveWeaponToPed(this.ped, weaponHash(name), ammo, false, false);
    } else {
      w.ammo = add ? w.ammo + ammo : ammo;
      this.syncTypeAmmo(name); // Audit 12.12.2026: Typ-Vorrat statt nur dieser Waffe
    }
    this.dirty = true;
  }

  /** giveAmmo + SetWeaponAmmo (ItemAmmunation) */
  giveAmmo(name: string, ammo: number): void {
    const w = this.active.get(name);
    if (!w) return;
    w.ammo += ammo;
    this.syncTypeAmmo(name); // Audit 12.12.2026: Typ-Vorrat statt nur dieser Waffe
    this.dirty = true;
  }

/**
   * removeWeapon. Der Bestand löschte sofort alle Zeilen dieses Namens; beim nächsten saveStats kamen die Einträge
   * der anderen Sätze (Dienst/Zivil) wieder dazu – wirksam entfernt wurde nur die aktive Waffe. Genau das hier, sofort.
   */
  async remove(q: Queryable, name: string, instantRemove = true): Promise<void> {
    if (this.admin.get(name)?.kind === this.currentKind()) this.admin.delete(name); // WAFFEN2: Waffe samt altem Stand weg
    this.active.delete(name);
    this.sets[this.currentKind()].delete(name);
    if (instantRemove) RemoveWeaponFromPed(this.ped, weaponHash(name));
    // Audit 12.12.2026: der Typ-Vorrat am Ped enthielte sonst noch die Munition der entfernten Waffe
    this.syncTypeAmmo(name);
    const kind = this.currentKind();
    const [d, sd] = KIND_FLAGS[kind];
    await q.execute('DELETE FROM `character_weapons` WHERE `character_id` = ? AND `weaponHash` = ? AND `isDuty` = ? AND `isSpecialDuty` = ?', [this.c.characterId, name, d, sd]);
    this.persisted.delete(rowKey(kind, name)); // Gesamtprüfung 13.12.2026: Abgleich kennt die Zeile nicht mehr
  }

  /** removeWeapons: aktiver Satz leer (wie remove: die anderen Sätze blieben im Bestand über saveStats erhalten) */
  async removeAll(q: Queryable): Promise<void> {
    for (const [n, a] of [...this.admin]) if (a.kind === this.currentKind()) this.admin.delete(n); // WAFFEN2
    this.active = new Map();
    this.sets[this.currentKind()] = new Map();
    RemoveAllPedWeapons(this.ped, true);
    this.selectUnarmed();
    const kind = this.currentKind();
    const [d, sd] = KIND_FLAGS[kind];
    await q.execute('DELETE FROM `character_weapons` WHERE `character_id` = ? AND `isDuty` = ? AND `isSpecialDuty` = ?', [this.c.characterId, d, sd]);
    // Gesamtprüfung 13.12.2026: Abgleich kennt die Zeilen dieses Satzes nicht mehr
    for (const key of [...this.persisted.keys()]) if (splitKey(key)[0] === kind) this.persisted.delete(key);
  }

  /**
   * Munitionsmeldung des Clients. Steigt der Wert über den Server-Stand + 50, ist das Manipulation (Bestand: Bann);
   * sonst gilt der kleinere Wert. Rückgabe: 'cheat' oder die Zahl verbrauchter Schüsse.
   * Audit 12.12.2026: Der Client meldet GetAmmoInPedWeapon = Vorrat des Munitionstyps. Verglichen wird mit der Summe
   * aller Waffen dieses Typs; der Abzug trifft zuerst die gemeldete Waffe, dann die übrigen des Typs (vorher: mit
   * Waffe A schießen, Waffe B behielt ihren Stand → doppelte Magazine beim Einpacken).
   */
  reportAmmo(name: string, clientAmmo: number): number | 'cheat' {
    const w = this.active.get(name);
    if (!w || this.c.fracFight || this.c.inPaintball) return 0;
    const typePool = this.typeAmmo(name);
    // Cheat-Grenze bewusst großzügig über alle Waffen (die statische Typ-Zuordnung ist nicht vollständig)
    let pool = 0;
    for (const x of this.active.values()) pool += Math.max(0, x.ammo);
    if (typePool > 0 && clientAmmo > pool + 50) return 'cheat';
    if (clientAmmo >= typePool) return 0;
    const shot = typePool - clientAmmo;
    let rest = shot;
    const order = [w, ...this.sameType(name).filter(([n]) => n !== name).map(([, x]) => x)];
    for (const x of order) {
      const take = Math.min(Math.max(0, x.ammo), rest);
      x.ammo -= take;
      rest -= take;
      if (rest <= 0) break;
    }
    bulletCounter.value += shot;
    this.dirty = true;
    return shot;
  }

  /** Dienstwechsel (NativeUIGeneralEvent): aktiven Satz sichern, Satz des neuen Status ausrüsten (giveAll leert den Ped) */
  switchSet(): void {
    this.active = cloneSet(this.sets[this.currentKind()]);
    this.giveAll();
  }

  /** saveStats Schritt 1: aktiven Satz in seinen Speicher-Satz übernehmen */
  commitActive(kind: WeaponSetKind = this.currentKind()): void {
    this.sets[kind] = cloneSet(this.active);
  }

  markDirty(): void {
    this.dirty = true;
  }

  /**
   * SaveWeaponsToDatabase – nur nach Änderungen.
   * Gesamtprüfung 13.12.2026 (Perf., Fund 2): vorher je Speichern DELETE aller Zeilen + ein einzeln abgewartetes INSERT
   * je Waffe und Satz (bis 30 Anweisungen nach jeder Munitionsmeldung, ständiges Löschen/Neuanlegen der Zeilen).
   * Jetzt Abgleich mit dem zuletzt geschriebenen Stand (`persisted`): geänderte/neue Einträge als EIN Mehrzeilen-
   * Upsert (UNIQUE (character_id, weaponHash, isDuty, isSpecialDuty) seit V005), weggefallene gezielt in EINEM DELETE.
   * Reine Munitionsänderung = 1 Anweisung. Ergebnis in der DB identisch zum bisherigen Vollabgleich.
   */
  async save(q: TxQueryable): Promise<void> {
    if (!this.dirty) return;
    this.dirty = false;
    const id = this.c.characterId;
    const current = new Map<string, string>();
    for (const kind of Object.keys(KIND_FLAGS) as WeaponSetKind[]) {
      for (const [name, w] of this.sets[kind]) {
        const a = this.admin.get(name);
        if (a && a.kind === kind) {
          if (a.prev !== null) current.set(rowKey(kind, name), signature(a.prev, w.att)); // WAFFEN2: Admin-Waffe nie speichern
        } else current.set(rowKey(kind, name), signature(w.ammo, w.att));
      }
    }
    const full = this.fullRewrite;
    const upserts: [WeaponSetKind, string, number, string][] = [];
    for (const [key, sig] of current) if (full || this.persisted.get(key) !== sig) upserts.push([...splitKey(key), ...splitSignature(sig)]);
    const removed = full ? [] : [...this.persisted.keys()].filter((key) => !current.has(key)).map(splitKey);
    if (!full && upserts.length === 0 && removed.length === 0) return;
    const write = async (tx: Queryable) => {
      // Altbestand mit unüblichen Flags (z. B. isDuty 0 + isSpecialDuty 1): einmal wie bisher vollständig neu schreiben
      if (full) await tx.execute('DELETE FROM `character_weapons` WHERE `character_id` = ?', [id]);
      if (removed.length > 0) {
        await tx.execute(
          `DELETE FROM \`character_weapons\` WHERE \`character_id\` = ? AND (${removed.map(() => '(`weaponHash` = ? AND `isDuty` = ? AND `isSpecialDuty` = ?)').join(' OR ')})`,
          [id, ...removed.flatMap(([kind, name]) => [name, ...KIND_FLAGS[kind]])],
        );
      }
      if (upserts.length > 0) {
        await tx.execute(
          `INSERT INTO \`character_weapons\` (\`character_id\`, \`weaponHash\`, \`amount\`, \`isDuty\`, \`isSpecialDuty\`, \`attachments\`) VALUES ${upserts.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')} ON DUPLICATE KEY UPDATE \`amount\` = VALUES(\`amount\`), \`attachments\` = VALUES(\`attachments\`)`,
          upserts.flatMap(([kind, name, ammo, att]) => [id, name, ammo, ...KIND_FLAGS[kind], att]),
        );
      }
    };
    try {
      if (q.transaction && (full || (removed.length > 0 && upserts.length > 0))) await q.transaction(write);
      else await write(q);
      this.persisted = current;
      this.fullRewrite = false;
    } catch (e) {
      this.dirty = true; // beim nächsten Speichern erneut versuchen (Abgleich gegen den unveränderten letzten Stand)
      log.error(`Waffen speichern fehlgeschlagen (charID=${id})`, e);
    }
  }
}

/** Gesamtprüfung 13.12.2026: Schlüssel einer DB-Zeile (Satz + Waffenname) für den Speicherabgleich */
const rowKey = (kind: WeaponSetKind, name: string): string => `${kind}:${name}`;
function splitKey(key: string): [WeaponSetKind, string] {
  const i = key.indexOf(':');
  return [key.slice(0, i) as WeaponSetKind, key.slice(i + 1)];
}

function cloneSet(s: WeaponSet): WeaponSet {
  return new Map([...s].map(([k, v]) => [k, v.att ? { ammo: v.ammo, att: [...v.att] } : { ammo: v.ammo }]));
}

/** WAFFEN2 Etappe 4: gespeicherter Stand einer Zeile = Munition + Aufsätze (Abgleich erkennt beide Änderungen) */
const signature = (ammo: number, att: readonly number[] | undefined): string => `${ammo}|${attachmentKey(att ?? [])}`;
function splitSignature(sig: string): [number, string] {
  const i = sig.indexOf('|');
  return [Number(sig.slice(0, i)), sig.slice(i + 1)];
}
