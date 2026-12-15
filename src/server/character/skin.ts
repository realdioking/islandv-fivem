import { defaultAppearance, type Appearance } from '../../shared/appearance';
import type { Queryable } from '../core/db';
import type { IvPlayer, Vec3 } from '../core/player';
import type { Character } from './character';

/**
 * AUTH-03 – Port von Handler/Characters/CharacterSkin.cs (load/save) und Objects/Character.setSkin.
 * Unterschiede zum Bestand:
 * - Laden wartet auf alle fünf Abfragen, bevor der Skin angewendet wird (Bestand: async void → Wettlauf, Skin oft unvollständig).
 * - Speichern läuft in einer Transaktion mit Parametern (Bestand: einzelne String-Abfragen ohne Fehlerbehandlung).
 * - Angewendet wird vom eigenen Client (Modellwechsel + Aussehen in einem Schritt); OneSync überträgt das Ergebnis an alle.
 */

export async function loadAppearance(q: Queryable, characterId: number, gender: boolean): Promise<Appearance> {
  const a = defaultAppearance(gender);
  const [cloth, face, overlays, props, deco, skin] = await Promise.all([
    q.query('SELECT `cloth_slot`, `cloth_drawable`, `cloth_texture` FROM `character_cloth` WHERE `character_id` = ?', [characterId]),
    q.query('SELECT `faceFeatureID`, `faceFeatureValue` FROM `character_facefeature` WHERE `character_id` = ?', [characterId]),
    q.query('SELECT `id`, `head_index`, `opacity`, `color`, `secondaryColor` FROM `character_headoverlay` WHERE `character_id` = ?', [characterId]),
    q.query('SELECT `prop_slot`, `prop_drawable`, `prop_texture` FROM `character_properties` WHERE `character_id` = ?', [characterId]),
    q.query('SELECT `tattooCollection`, `tattooOverlay` FROM `character_decorations` WHERE `character_id` = ?', [characterId]),
    q.query('SELECT `mother`, `father`, `shape`, `skin`, `hairPrimary`, `hairSecondary`, `eyeColor` FROM `character_skin` WHERE `character_id` = ?', [characterId]),
  ]);
  for (const r of cloth) a.cloth[Number(r.cloth_slot)] = { drawable: Number(r.cloth_drawable), texture: Number(r.cloth_texture) };
  for (const r of face) {
    const i = Number(r.faceFeatureID);
    if (i >= 0 && i < a.faceFeature.length) a.faceFeature[i] = Number(r.faceFeatureValue);
  }
  for (const r of overlays) {
    a.headOverlay[Number(r.id)] = { index: Number(r.head_index), opacity: Number(r.opacity), color: Number(r.color), secondaryColor: Number(r.secondaryColor) };
  }
  for (const r of props) a.prop[Number(r.prop_slot)] = { drawable: Number(r.prop_drawable), texture: Number(r.prop_texture) };
  // Sammlungs-/Overlay-Hashes sind im Bestand unsigned 32 Bit; GTA erwartet sie als (vorzeichenbehaftete) Hash-Werte.
  for (const r of deco) a.deco.push({ collection: Number(r.tattooCollection) | 0, overlay: Number(r.tattooOverlay) | 0 });
  const s = skin[0];
  if (s) {
    a.mother = Number(s.mother);
    a.father = Number(s.father);
    a.shape = Number(s.shape);
    a.skin = Number(s.skin);
    a.hairPrimary = Number(s.hairPrimary);
    a.hairSecondary = Number(s.hairSecondary);
    a.eyeColor = Number(s.eyeColor);
  }
  return a;
}

/** CharacterSkin.save: Kleidung, Gesichtszüge, Overlays, Skin, Props (Tattoos werden einzeln über addTattoo gespeichert). */
export async function saveAppearance(q: Queryable, characterId: number, a: Appearance): Promise<void> {
  for (const [slot, v] of Object.entries(a.cloth)) {
    await q.execute(
      'INSERT INTO `character_cloth` (`character_id`, `cloth_slot`, `cloth_drawable`, `cloth_texture`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `cloth_drawable` = VALUES(`cloth_drawable`), `cloth_texture` = VALUES(`cloth_texture`)',
      [characterId, Number(slot), v.drawable, v.texture],
    );
  }
  for (let i = 0; i < a.faceFeature.length; i++) {
    await q.execute(
      'INSERT INTO `character_facefeature` (`character_id`, `faceFeatureID`, `faceFeatureValue`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `faceFeatureValue` = VALUES(`faceFeatureValue`)',
      [characterId, i, a.faceFeature[i] ?? 0],
    );
  }
  for (const [id, o] of Object.entries(a.headOverlay)) {
    await q.execute(
      'INSERT INTO `character_headoverlay` (`character_id`, `id`, `head_index`, `opacity`, `color`, `secondaryColor`) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `head_index` = VALUES(`head_index`), `opacity` = VALUES(`opacity`), `color` = VALUES(`color`), `secondaryColor` = VALUES(`secondaryColor`)',
      [characterId, Number(id), o.index, o.opacity, o.color, o.secondaryColor],
    );
  }
  await q.execute(
    'INSERT INTO `character_skin` (`character_id`, `mother`, `father`, `shape`, `skin`, `hairPrimary`, `hairSecondary`, `eyeColor`) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE `mother` = VALUES(`mother`), `father` = VALUES(`father`), `shape` = VALUES(`shape`), `skin` = VALUES(`skin`), `hairPrimary` = VALUES(`hairPrimary`), `hairSecondary` = VALUES(`hairSecondary`), `eyeColor` = VALUES(`eyeColor`)',
    [characterId, a.mother, a.father, a.shape, a.skin, a.hairPrimary, a.hairSecondary, a.eyeColor],
  );
  for (const [slot, v] of Object.entries(a.prop)) {
    await q.execute(
      'INSERT INTO `character_properties` (`character_id`, `prop_slot`, `prop_drawable`, `prop_texture`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `prop_drawable` = VALUES(`prop_drawable`), `prop_texture` = VALUES(`prop_texture`)',
      [characterId, Number(slot), v.drawable, v.texture],
    );
  }
}

/** CharacterSkin.addTattoo – für das Tattoo-System (Welle 4). */
export async function addTattoo(q: Queryable, c: Character, collection: number, overlay: number): Promise<void> {
  await q.execute('INSERT IGNORE INTO `character_decorations` (`character_id`, `tattooCollection`, `tattooOverlay`) VALUES (?, ?, ?)', [
    c.characterId,
    collection >>> 0,
    overlay >>> 0,
  ]);
  c.skin.deco.push({ collection: collection | 0, overlay: overlay | 0 });
}

/** Ped-Modelle aus Character.setSkin. */
export const MODEL_MALE = 1885233650;
export const MODEL_FEMALE = -1667301416;

/**
 * Character.setSkin: Ped-Modell (fester Ped oder Freemode) + vollständiges Aussehen.
 * Der Bestand setzte zusätzlich die Shared-Data "faceFeature" und rief "beautify_player" bei allen auf,
 * weil RAGE Gesichtszüge nicht synchronisierte. Hier übernimmt ein State Bag diese Aufgabe (Client: modules/skin.ts).
 */
export function applySkin(p: IvPlayer, c: Character): void {
  if (c.pedId !== 0) {
    p.setShared('faceFeature', null);
    p.setShared('decorations', null);
    p.setShared('hairStyle', -1);
    p.triggerEvent('iv:skin:apply', JSON.stringify({ model: c.pedId }));
    return;
  }
  const model = c.skin.gender ? MODEL_MALE : MODEL_FEMALE;
  p.triggerEvent('iv:skin:apply', JSON.stringify({ model, appearance: c.skin }));
  setTimeout(() => {
    p.setShared('faceFeature', c.skin.faceFeature);
    p.setShared('decorations', c.skin.deco);
    // Phase 3 Haaransatz: andere Clients setzen ihn neu, wenn sich die Frisur ändert (modules/skin.ts)
    p.setShared('hairStyle', c.skin.cloth[2]?.drawable ?? -1);
  }, 350);
}

/** player.SetClothes(slot, drawable, texture) */
export function setClothes(p: IvPlayer, slot: number, drawable: number, texture: number): void {
  p.triggerEvent('iv:skin:component', slot, drawable, texture);
}
/** player.SetAccessories(slot, drawable, texture) – drawable -1 entfernt das Prop. */
export function setAccessory(p: IvPlayer, slot: number, drawable: number, texture: number): void {
  p.triggerEvent('iv:skin:prop', slot, drawable, texture);
}
/**
 * NAPI.Player.SetPlayerSkin(player, hash) – reines Modell ohne Freemode-Aussehen.
 * Immer clientseitig: der Server-Native SetPlayerModel erzeugt den Ped neu und macht laufende
 * Teleports/Gesundheit/Rüstung ungültig. `at` teleportiert nach dem Wechsel im Client.
 */
export function setPedModel(p: IvPlayer, model: number, at?: Vec3 & { heading?: number; ground?: boolean; probe?: number }): void {
  if (at) p.markServerMove();
  p.triggerEvent('iv:skin:apply', JSON.stringify(at ? { model, at } : { model }));
}
