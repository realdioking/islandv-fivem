import type { Character } from '../character/character';
import type { Queryable } from '../core/db';
import { createLogger } from '../core/logger';
import { weaponHash } from './hashes';

const log = createLogger('weapons');

/** CharacterWeapon (Handler/Characters/CharacterWeapon.cs) */
export interface WeaponEntry {
  ammo: number;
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

  constructor(private readonly c: Character) {}

  private get ped(): number {
    return this.c.player.ped;
  }

  /** Welcher Speicher-Satz zum aktuellen Dienststatus gehört */
  currentKind(): WeaponSetKind {
    return this.c.specialduty ? 'specialDuty' : this.c.duty ? 'duty' : 'normal';
  }

  async load(q: Queryable): Promise<void> {
    for (const s of Object.values(this.sets)) s.clear();
    const rows = await q.query('SELECT `weaponHash`, `amount`, `isDuty`, `isSpecialDuty` FROM `character_weapons` WHERE `character_id` = ?', [this.c.characterId]);
    for (const r of rows) {
      const kind: WeaponSetKind = Number(r.isSpecialDuty) ? 'specialDuty' : Number(r.isDuty) ? 'duty' : 'normal';
      this.sets[kind].set(String(r.weaponHash), { ammo: Number(r.amount) || 0 });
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

  /** giveWeapons: alle aktiven Waffen an den Ped, dann unbewaffnet in der Hand */
  giveAll(): void {
    for (const [name, w] of this.active) GiveWeaponToPed(this.ped, weaponHash(name), w.ammo, false, false);
    this.selectUnarmed();
  }

  selectUnarmed(): void {
    const unarmed = weaponHash('Unarmed');
    GiveWeaponToPed(this.ped, unarmed, 1, false, false);
    SetCurrentPedWeapon(this.ped, unarmed, true);
  }

  /** giveGun(weapon, ammo, add) */
  giveGun(name: string, ammo: number, add: boolean): void {
    const w = this.active.get(name);
    const hash = weaponHash(name);
    if (!w) {
      this.active.set(name, { ammo });
      GiveWeaponToPed(this.ped, hash, ammo, false, false);
    } else {
      w.ammo = add ? w.ammo + ammo : ammo;
      SetPedAmmo(this.ped, hash, w.ammo);
    }
    this.dirty = true;
  }

  /** giveAmmo + SetWeaponAmmo (ItemAmmunation) */
  giveAmmo(name: string, ammo: number): void {
    const w = this.active.get(name);
    if (!w) return;
    w.ammo += ammo;
    SetPedAmmo(this.ped, weaponHash(name), w.ammo);
    this.dirty = true;
  }

/**
   * removeWeapon. Der Bestand löschte sofort alle Zeilen dieses Namens; beim nächsten saveStats kamen die Einträge
   * der anderen Sätze (Dienst/Zivil) wieder dazu – wirksam entfernt wurde nur die aktive Waffe. Genau das hier, sofort.
   */
  async remove(q: Queryable, name: string, instantRemove = true): Promise<void> {
    this.active.delete(name);
    this.sets[this.currentKind()].delete(name);
    if (instantRemove) RemoveWeaponFromPed(this.ped, weaponHash(name));
    const [d, sd] = KIND_FLAGS[this.currentKind()];
    await q.execute('DELETE FROM `character_weapons` WHERE `character_id` = ? AND `weaponHash` = ? AND `isDuty` = ? AND `isSpecialDuty` = ?', [this.c.characterId, name, d, sd]);
  }

  /** removeWeapons: aktiver Satz leer (wie remove: die anderen Sätze blieben im Bestand über saveStats erhalten) */
  async removeAll(q: Queryable): Promise<void> {
    this.active = new Map();
    this.sets[this.currentKind()] = new Map();
    RemoveAllPedWeapons(this.ped, true);
    this.selectUnarmed();
    const [d, sd] = KIND_FLAGS[this.currentKind()];
    await q.execute('DELETE FROM `character_weapons` WHERE `character_id` = ? AND `isDuty` = ? AND `isSpecialDuty` = ?', [this.c.characterId, d, sd]);
  }

  /**
   * Munitionsmeldung des Clients. Steigt der Wert über den Server-Stand + 50, ist das Manipulation (Bestand: Bann);
   * sonst gilt der kleinere Wert. Rückgabe: 'cheat' oder die Zahl verbrauchter Schüsse.
   */
  reportAmmo(name: string, clientAmmo: number): number | 'cheat' {
    const w = this.active.get(name);
    if (!w || this.c.fracFight || this.c.inPaintball) return 0;
    // Audit 12.12.2026: GTA führt Munition je Munitionstyp (alle Pistolen teilen einen Vorrat). Wechsel von einer
    // Waffe mit viel Munition auf eine mit wenig ist daher kein Cheat – Grenze ist der Gesamtvorrat aller Waffen.
    let pool = 0;
    for (const x of this.active.values()) pool += Math.max(0, x.ammo);
    if (w.ammo > 0 && clientAmmo > pool + 50) return 'cheat';
    if (clientAmmo >= w.ammo) return 0;
    const shot = w.ammo - clientAmmo;
    w.ammo = clientAmmo;
    bulletCounter.value += shot;
    this.dirty = true;
    return shot;
  }

  /** Dienstwechsel (NativeUIGeneralEvent): aktiven Satz sichern, Satz des neuen Status ausrüsten */
  switchSet(): void {
    RemoveAllPedWeapons(this.ped, true);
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

  /** SaveWeaponsToDatabase – in einer Transaktion; nur nach Änderungen */
  async save(q: TxQueryable): Promise<void> {
    if (!this.dirty) return;
    this.dirty = false;
    const id = this.c.characterId;
    const write = async (tx: Queryable) => {
      await tx.execute('DELETE FROM `character_weapons` WHERE `character_id` = ?', [id]);
      for (const kind of Object.keys(KIND_FLAGS) as WeaponSetKind[]) {
        for (const [name, w] of this.sets[kind]) {
          await tx.execute('INSERT INTO `character_weapons` (`character_id`, `weaponHash`, `amount`, `isDuty`, `isSpecialDuty`) VALUES (?, ?, ?, ?, ?)', [id, name, w.ammo, ...KIND_FLAGS[kind]]);
        }
      }
    };
    try {
      if (q.transaction) await q.transaction(write);
      else await write(q);
    } catch (e) {
      this.dirty = true; // beim nächsten Speichern erneut versuchen
      log.error(`Waffen speichern fehlgeschlagen (charID=${id})`, e);
    }
  }
}

function cloneSet(s: WeaponSet): WeaponSet {
  return new Map([...s].map(([k, v]) => [k, { ammo: v.ammo }]));
}
