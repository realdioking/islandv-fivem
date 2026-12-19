import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WEAPON_NAMES } from '../src/server/weapons/hashes';
import * as K from '../src/shared/weapon-catalog';

/** WAFFEN2 19.12.2026: Waffenkatalog vollständig, IDs eindeutig und stabil, Icons vorhanden */
describe('WAFFEN2 Waffenkatalog', () => {
  it('jede bekannte Waffe ist entweder im Katalog oder ausgeschlossen', () => {
    const inCat = new Set(K.WEAPON_CATALOG.map((w) => w.name));
    const missing = WEAPON_NAMES.filter((n) => n !== 'Unarmed' && !inCat.has(n) && !K.EXCLUDED_WEAPONS.has(n));
    expect(missing).toEqual([]);
    for (const w of K.WEAPON_CATALOG) expect(WEAPON_NAMES as readonly string[]).toContain(w.name);
    expect([...K.EXCLUDED_WEAPONS].filter((n) => inCat.has(n))).toEqual([]);
  });
  it('n eindeutig, alle Item-IDs eindeutig', () => {
    const ns = K.WEAPON_CATALOG.map((w) => w.n);
    expect(new Set(ns).size).toBe(ns.length);
    const ids: number[] = [];
    for (const w of K.WEAPON_CATALOG) {
      ids.push(K.civilItemId(w), K.officerItemId(w));
      const a = K.civilAmmoId(w);
      const b = K.officerAmmoId(w);
      if (a !== null) ids.push(a);
      if (b !== null) ids.push(b);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('Beamten-Items erkannt, zivile nicht', () => {
    const pistol = K.catalogWeapon('Pistol')!;
    expect(K.isOfficerWeaponItem(K.officerItemId(pistol))).toBe(true);
    expect(K.isOfficerWeaponItem(K.officerAmmoId(pistol)!)).toBe(true);
    expect(K.isOfficerWeaponItem(13)).toBe(false);
    expect(K.isOfficerWeaponItem(322)).toBe(true);
  });
  it('jedes Icon existiert als SVG', () => {
    const missing = K.WEAPON_CATALOG.map((w) => w.icon).filter((i) => !existsSync(`ui/public/icons/items/${i}`));
    expect(missing).toEqual([]);
  });
});

describe('WAFFEN2 Beamten-Items', () => {
  it('nur Staatsfraktionen kommen an Beamten-Items, benutzen nur im Dienst', async () => {
    const o = await import('../src/server/weapons/officer-items');
    const ch = (fractionId: number, duty: boolean) => ({ fractionId, duty, specialduty: false }) as never;
    const officerPistol = K.officerItemId(K.catalogWeapon('Pistol')!);
    expect(o.officerItemBlocked(ch(0, false), officerPistol)).toBe(true);
    expect(o.officerItemBlocked(ch(11, false), officerPistol)).toBe(true);
    expect(o.officerItemBlocked(ch(1, true), officerPistol)).toBe(true);
    expect(o.officerItemBlocked(ch(2, false), officerPistol)).toBe(false);
    expect(o.officerItemBlocked(ch(0, false), 13)).toBe(false);
    expect([2, 3, 6, 7].map((f) => o.canUseOfficerItems(ch(f, true)))).toEqual([true, true, true, true]);
    expect(o.canUseOfficerItems(ch(2, false))).toBe(false);
  });
  it('Migration V130 legt je Katalogwaffe Zivil + Beamte an, Beamten-Namen mit Präfix', async () => {
    const { weaponItemRows } = await import('../src/server/migrations/v130-weapon-items');
    const rows = weaponItemRows();
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.size).toBe(rows.length);
    expect(byId.get(1100 + K.catalogWeapon('Pistol_mk2')!.n)).toMatchObject({ name: 'Beamten Pistol MK2', type: 3, v1: 'Pistol_mk2' });
    expect(byId.get(1300 + K.catalogWeapon('Pistol_mk2')!.n)).toMatchObject({ type: 4, v2: '12' });
    expect(byId.get(1000 + K.catalogWeapon('Smokegrenade')!.n)).toMatchObject({ v2: '1', v3: '1' });
  });
});

describe('WAFFEN2 V131 Umstellung alter Schrank-Einträge', () => {
  it('Staat → Beamtenversion samt Munition, Gang → Zivil, ohne Item → null', async () => {
    const { legacyTarget, LEGACY_FUNCTIONS } = await import('../src/server/migrations/v131-fraction-locker');
    for (const [fn, t] of Object.entries(LEGACY_FUNCTIONS)) if ('weapon' in t) expect(K.catalogWeapon(t.weapon), fn).toBeDefined();
    const pistol = K.catalogWeapon('Pistol')!;
    expect(legacyTarget('nativeUI_gun_pistol', 2)).toEqual({ item: K.officerItemId(pistol), ammo: K.officerAmmoId(pistol), ammoName: 'Beamten Pistol Munition' });
    expect(legacyTarget('nativeUI_gun_combatPistol', 12)).toEqual({ item: 14, ammo: 18, ammoName: 'Combat Pistol Munition' });
    expect(legacyTarget('nativeUI_gun_cevlar', 3)!.item).toBe(201);
    expect(legacyTarget('nativeUI_gun_cevlar', 12)!.item).toBe(10);
    expect(legacyTarget('nativeUI_gun_flare', 1)).toMatchObject({ item: K.civilItemId(K.catalogWeapon('Flare')!), ammo: null });
    expect(legacyTarget('nativeUI_gun_knuckle', 11)!.ammo).toBeNull();
    expect(legacyTarget('nativeUI_gun_mobile_speedcam', 2)).toBeNull();
  });
});

describe('WAFFEN2 Aufsätze (shared/weapon-attachments.ts)', () => {
  it('Tabelle nennt nur Katalogwaffen, IDs eindeutig und außerhalb der Waffen-IDs', async () => {
    const A = await import('../src/shared/weapon-attachments');
    for (const name of Object.keys(A.WEAPON_COMPONENTS)) expect(K.catalogWeapon(name), name).toBeDefined();
    for (const comps of Object.values(A.WEAPON_COMPONENTS)) for (const c of Object.values(comps)) expect(c).toMatch(/^COMPONENT_[A-Z0-9_]+$/);
    const ids = A.ATTACHMENTS.flatMap((d) => [A.attachmentItemId(d, false), A.attachmentItemId(d, true)]);
    expect(new Set(ids).size).toBe(ids.length);
    const weaponIds = new Set(K.WEAPON_CATALOG.flatMap((w) => [K.civilItemId(w), K.officerItemId(w), K.civilAmmoId(w), K.officerAmmoId(w)]));
    for (const id of ids) expect(weaponIds.has(id), String(id)).toBe(false);
    expect(A.attachmentOfItem(1450)).toMatchObject({ officer: true, def: { kind: 'supp' } });
    expect(A.componentsOf('Carbinerifle', [1404, 1400, 1453])).toEqual(['COMPONENT_CARBINERIFLE_CLIP_02', 'COMPONENT_AT_AR_SUPP', 'COMPONENT_AT_AR_AFGRIP']);
    expect(A.parseAttachments('1400, 9,1401')).toEqual([1400, 1401]);
    expect(A.attachmentKey([1401, 1400])).toBe('1400,1401');
  });
  it('V132 legt je Art Zivil- und Beamten-Item an', async () => {
    const { attachmentItemRows } = await import('../src/server/migrations/v132-weapon-attachments');
    const rows = attachmentItemRows();
    expect(rows).toHaveLength(10);
    expect(rows.find((r) => r[0] === 1451)![1]).toBe('Beamten Waffen-Taschenlampe');
  });
});
