import { CLOTH_SLOTS, FACE_FEATURE_COUNT, overlayColorType, PROP_SLOTS, type Appearance, type Decoration } from '../../shared/appearance';
import { hairOverlayFor } from '../../shared/hair-overlays';
import { callRemote, onEvent, reportClientError } from '../core/events';
import { loadModel } from '../core/util';

/**
 * AUTH-03 – Anwenden des Aussehens (Ersatz für NAPI SetPlayerSkin/SetClothes/SetCustomization/SetAccessories
 * aus Objects/Character.setSkin) und Gesichtszug-Sync (Port von module/player/sync.js: entityStreamIn + beautify_player).
 */

/** Modell wechseln, ohne Gesundheit/Rüstung zu verlieren (ein Modellwechsel erzeugt den Ped neu). */
async function ensureModel(model: number): Promise<number> {
  let ped = PlayerPedId();
  if (GetEntityModel(ped) === model) return ped;
  if (!(await loadModel(model))) return ped;
  const health = GetEntityHealth(ped);
  const armor = GetPedArmour(ped);
  SetPlayerModel(PlayerId(), model);
  SetModelAsNoLongerNeeded(model);
  ped = PlayerPedId();
  SetPedDefaultComponentVariation(ped);
  if (health > 0) SetEntityHealth(ped, health);
  SetPedArmour(ped, armor);
  // Neuer Ped hat keine Waffen mehr: Server gibt die eigenen erneut aus (WEAPON)
  callRemote('iv:weapon:resync');
  return ped;
}

function applyFaceFeatures(ped: number, features: readonly number[] | null | undefined): void {
  if (!Array.isArray(features)) return;
  for (let i = 0; i < FACE_FEATURE_COUNT; i++) {
    const v = Number(features[i]);
    if (Number.isFinite(v)) SetPedFaceFeature(ped, i, v);
  }
}

/** Freemode-Geschlecht des Peds (null = fester Ped ohne Haaransatz); Hashes erst bei Bedarf */
function freemodeMale(ped: number): boolean | null {
  const model = GetEntityModel(ped);
  if (model === GetHashKey('mp_m_freemode_01')) return true;
  if (model === GetHashKey('mp_f_freemode_01')) return false;
  return null;
}
/** zuletzt angewendete Tattoos des eigenen Peds – damit ein Frisurwechsel (Creator/Friseur) sie nicht löscht */
let ownDeco: readonly Decoration[] = [];

/** Tattoos + Phase 3 Haaransatz zur Frisur (ClearPedDecorations entfernt beides, daher immer zusammen) */
function applyDecorations(ped: number, deco: readonly Decoration[] | null | undefined, hairDrawable?: number): void {
  ClearPedDecorations(ped);
  if (Array.isArray(deco)) for (const d of deco) AddPedDecorationFromHashes(ped, d.collection, d.overlay);
  const male = freemodeMale(ped);
  if (male === null) return;
  const drawable = hairDrawable ?? GetPedDrawableVariation(ped, 2);
  const hair = hairOverlayFor(male, drawable);
  if (hair) AddPedDecorationFromHashes(ped, GetHashKey(hair[0]), GetHashKey(hair[1]));
}

/** Eigene Frisur geändert (Creator, Friseur, einzelne Komponente): Haaransatz neu, Tattoos bleiben */
export function refreshOwnHair(drawable?: number): void {
  applyDecorations(PlayerPedId(), ownDeco, drawable);
}

export function applyAppearance(ped: number, a: Appearance): void {
  // Kleidung ohne Slot 1 (Maske), wie im Bestand
  for (const slot of CLOTH_SLOTS) {
    if (slot === 1) continue;
    const c = a.cloth[slot];
    if (c) SetPedComponentVariation(ped, slot, c.drawable, c.texture, 2);
  }
  SetPedHeadBlendData(ped, a.mother, a.father, 0, a.mother, a.father, 0, a.shape, a.skin, 0, false);
  SetPedEyeColor(ped, a.eyeColor);
  SetPedHairColor(ped, a.hairPrimary, a.hairSecondary);
  applyFaceFeatures(ped, a.faceFeature);
  for (const [idText, o] of Object.entries(a.headOverlay)) {
    const id = Number(idText);
    SetPedHeadOverlay(ped, id, o.index, o.opacity);
    const type = overlayColorType(id);
    if (type !== 0) SetPedHeadOverlayColor(ped, id, type, o.color, o.secondaryColor);
  }
  if (ped === PlayerPedId()) ownDeco = Array.isArray(a.deco) ? a.deco : [];
  applyDecorations(ped, a.deco, a.cloth[2]?.drawable);
  for (const slot of PROP_SLOTS) {
    const p = a.prop[slot];
    if (!p || p.drawable < 0) ClearPedProp(ped, slot);
    else SetPedPropIndex(ped, slot, p.drawable, Math.max(0, p.texture), true);
  }
}

/**
 * Ped auf den Boden stellen (Charakterauswahl, 12.12.2026): Positionen aus dem Bestand sind Körpermitte; mit
 * eingefrorenem Ped (Login) fällt er nicht herunter und schwebte ~1 m. Wartet kurz auf die Kollision.
 */
async function snapToGround(ped: number, x: number, y: number, z: number, probe = 2): Promise<void> {
  RequestCollisionAtCoord(x, y, z);
  for (let i = 0; i < 20 && !HasCollisionLoadedAroundEntity(ped); i++) await new Promise<void>((r) => setTimeout(() => r(), 100));
  // probe: Suchhöhe über z – in Innenräumen niedrig halten, sonst trifft die Suche die Decke (Creator-Raum, 15.12.2026)
  const probeZ = Number.isFinite(probe) && probe > 0 && probe <= 5 ? probe : 2;
  const [found, gz] = GetGroundZFor_3dCoord(x, y, z + probeZ, false) as [boolean, number];
  SetEntityCoords(ped, x, y, found ? gz : z - 1, false, false, false, false);
}

/* ---------- Sync für andere Spieler ---------- */

/** Ped-Handle je Server-ID, auf das die Gesichtszüge zuletzt angewendet wurden (Ersatz für entityStreamIn). */
const appliedPed = new Map<number, number>();

function applyRemote(serverId: number): void {
  const player = GetPlayerFromServerId(serverId);
  if (player === -1 || player === PlayerId()) return;
  const ped = GetPlayerPed(player);
  if (!ped || !DoesEntityExist(ped)) return;
  const state = Player(serverId).state;
  applyFaceFeatures(ped, state.faceFeature as number[] | null);
  const hair = Number(state.hairStyle);
  if (state.decorations !== undefined || Number.isInteger(hair)) applyDecorations(ped, state.decorations as Decoration[] | null, Number.isInteger(hair) && hair >= 0 ? hair : undefined);
  appliedPed.set(serverId, ped);
}

/**
 * Skin-Events laufen nacheinander: ein Modellwechsel lädt asynchron, nachfolgende Kleidung/Props/Teleports
 * müssen auf den neuen Ped wirken (RAGE setzte synchron).
 */
let queue: Promise<void> = Promise.resolve();
const inOrder = <A extends unknown[]>(fn: (...a: A) => void | Promise<void>) => (...a: A) => {
  queue = queue
    .then(() => fn(...a))
    .catch((e) => {
      console.error('[skin]', e);
      reportClientError('skin', e);
    });
};

export function initSkin(): void {
  onEvent('iv:skin:apply', inOrder(async (payload: string) => {
    let data: { model?: number; appearance?: Appearance; at?: { x: number; y: number; z: number; heading?: number; ground?: boolean; probe?: number } };
    try {
      data = JSON.parse(String(payload));
    } catch {
      return;
    }
    if (typeof data.model !== 'number') return;
    // Bestand: 250 ms nach dem Modellwechsel wurde das Aussehen gesetzt.
    const ped = await ensureModel(data.model);
    if (data.appearance) applyAppearance(ped, data.appearance);
    // Teleport nach dem Modellwechsel: der neue Ped entsteht am Ort des alten.
    if (data.at) {
      SetEntityCoords(ped, data.at.x, data.at.y, data.at.z, false, false, false, false);
      if (typeof data.at.heading === 'number') SetEntityHeading(ped, data.at.heading);
      if (data.at.ground) await snapToGround(ped, data.at.x, data.at.y, data.at.z, data.at.probe);
    }
  }));

  onEvent('iv:skin:component', inOrder((component: number, drawable: number, texture: number) => {
    SetPedComponentVariation(PlayerPedId(), Number(component), Number(drawable), Number(texture), 2);
    if (Number(component) === 2) refreshOwnHair(Number(drawable));
  }));
  // player.SetAccessories(slot, drawable, texture) – drawable < 0 entfernt das Prop
  onEvent('iv:skin:prop', inOrder((slot: number, drawable: number, texture: number) => {
    if (Number(drawable) < 0) ClearPedProp(PlayerPedId(), Number(slot));
    else SetPedPropIndex(PlayerPedId(), Number(slot), Number(drawable), Math.max(0, Number(texture)), true);
  }));

  // beautify_player: State-Bag-Änderung → sofort anwenden
  const onBag = (bagName: string) => {
    const player = GetPlayerFromStateBagName(bagName);
    if (player === 0 || player === -1) return;
    const serverId = GetPlayerServerId(player);
    // Der State Bag ist beim Aufruf noch nicht aktualisiert – im nächsten Frame anwenden.
    setTimeout(() => applyRemote(serverId), 0);
  };
  AddStateBagChangeHandler('faceFeature', '', onBag);
  AddStateBagChangeHandler('decorations', '', onBag);
  AddStateBagChangeHandler('hairStyle', '', onBag);

  // entityStreamIn: neu gestreamte Peds einmal je Ped-Handle versorgen (1 s Intervall statt Tick)
  setInterval(() => {
    const seen = new Set<number>();
    for (const player of GetActivePlayers() as number[]) {
      if (player === PlayerId()) continue;
      const serverId = GetPlayerServerId(player);
      seen.add(serverId);
      if (appliedPed.get(serverId) !== GetPlayerPed(player)) applyRemote(serverId);
    }
    for (const id of appliedPed.keys()) if (!seen.has(id)) appliedPed.delete(id);
  }, 1000);
}
