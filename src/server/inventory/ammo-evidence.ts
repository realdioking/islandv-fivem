import { db } from '../core/db';
import { createLogger } from '../core/logger';

/**
 * Beweismittel Munition (Item 375) – Portierung aus InventoryEvent.cs (LoadAmmoEvidenceFromDb,
 * GetAmmoEvidenceTextForIndex, RemoveAmmoEvidence, TransferAmmoEvidence) und CharacterHandler.loadCharacterAmmoEvidence.
 * Ein Eintrag je Stück (nicht stapelbar); Reihenfolge = DB-id.
 */
export interface AmmoEvidence {
  id: number;
  dropTime: Date;
  weaponHash: number;
  killerCharacterId: number;
  fingerprint: string | null;
}

/** AmmunitionDropHandler.WeaponNames (72 Einträge, unsigned Hashes) */
const WEAPON_NAMES = new Map<number, string>([
  [0x1B06D571, "Pistole"],
  [0xBFE256D4, "Pistole Mk II"],
  [0x5EF9FEC4, "Combat Pistol"],
  [0x22D8FE39, "AP Pistol"],
  [0x99AEEB3B, "Pistol .50"],
  [0xBFD21232, "SNS Pistol"],
  [0x88374054, "SNS Pistol Mk II"],
  [0xD205520E, "Heavy Pistol"],
  [0x083839C4, "Vintage Pistol"],
  [0x47757124, "Flare Gun"],
  [0xDC4DB296, "Marksman Pistol"],
  [0xC1B3C3D1, "Heavy Revolver"],
  [0xCB96392F, "Heavy Revolver Mk II"],
  [0x97EA20B8, "Double Action Revolver"],
  [0xAF3696A1, "Ray Pistol"],
  [0x2B5EF5EC, "Ceramic Pistol"],
  [0x917F6C8C, "Navy Revolver"],
  [0x57A4368C, "Gadget Pistol"],
  [0x13532244, "Micro SMG"],
  [0x2BE6766B, "SMG"],
  [0x78A97CD0, "SMG Mk II"],
  [0xEFE7E2DF, "Assault SMG"],
  [0x0A3D4D34, "Combat PDW"],
  [0xDB1AA450, "Machine Pistol"],
  [0xBD248B55, "Mini SMG"],
  [0x476BF155, "Ray Carbine"],
  [0x1D073A89, "Pump Shotgun"],
  [0x555AF99A, "Pump Shotgun Mk II"],
  [0x7846A318, "Sawed-Off Shotgun"],
  [0xE284C527, "Assault Shotgun"],
  [0x9D61E50F, "Bullpup Shotgun"],
  [0xA89CB99E, "Musket"],
  [0x3AABBBDB, "Heavy Shotgun"],
  [0xEF951FBB, "Double Barrel Shotgun"],
  [0x12E82D3D, "Auto Shotgun"],
  [0x05A96BA4, "Combat Shotgun"],
  [0xBFEFFF6D, "Assault Rifle"],
  [0x394F415C, "Assault Rifle Mk II"],
  [0x83BF0278, "Carbine Rifle"],
  [0xFAD1F1C9, "Carbine Rifle Mk II"],
  [0xAF113F99, "Advanced Rifle"],
  [0xC0A3098D, "Special Carbine"],
  [0x969C3D67, "Special Carbine Mk II"],
  [0x7F229F94, "Bullpup Rifle"],
  [0x84D6FAFD, "Bullpup Rifle Mk II"],
  [0x624FE830, "Compact Rifle"],
  [0x9D1F17E6, "Military Rifle"],
  [0xC78D71B4, "Heavy Rifle"],
  [0xD1D5F52B, "Tactical Rifle"],
  [0x9D07F764, "MG"],
  [0x7FD62962, "Combat MG"],
  [0xDBBD7280, "Combat MG Mk II"],
  [0x61012683, "Gusenberg Sweeper"],
  [0x05FC3C11, "Sniper Rifle"],
  [0x0C472FE2, "Heavy Sniper"],
  [0x0A914799, "Heavy Sniper Mk II"],
  [0xC734385A, "Marksman Rifle"],
  [0x6A6C02E0, "Marksman Rifle Mk II"],
  [0x6E7DDDEC, "Precision Rifle"],
  [0x42BF8A85, "Minigun"],
  [0xB1CA77B1, "RPG"],
  [0xA284510B, "Grenade Launcher"],
  [0x4DD2DC56, "Smoke Grenade Launcher"],
  [0x7F7497E5, "Firework Launcher"],
  [0x6D544C99, "Railgun"],
  [0x63AB0442, "Homing Launcher"],
  [0x0781FE4A, "Compact Grenade Launcher"],
  [0xB62D1F67, "Ray Minigun"],
  [0x93E220BD, "Granate"],
  [0x24B17070, "Molotov"],
  [0xFDBADCED, "Sticky Bomb"],
  [0x2C3731D9, "Proximity Mine"],
]);
export function weaponName(hash: number): string {
  return WEAPON_NAMES.get(hash >>> 0) ?? 'Unbekannte Waffe';
}

const log = createLogger('evidence');
/** Var.characterAmmoEvidence */
const evidence = new Map<number, AmmoEvidence[]>();

const pad = (n: number) => String(n).padStart(2, '0');
/** dd.MM.yyyy HH:mm */
function formatTime(d: Date): string {
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function formatAmmoEvidence(ev: AmmoEvidence): string {
  let line = `Waffe: ${weaponName(ev.weaponHash)}, Zeit: ${formatTime(ev.dropTime)}`;
  if (ev.fingerprint) line += `, Fingerabdruck: ${ev.fingerprint}`;
  return line;
}

export function evidenceOf(characterId: number): readonly AmmoEvidence[] {
  return evidence.get(characterId) ?? [];
}
export function evidenceTextForIndex(characterId: number, index: number): string {
  const list = evidence.get(characterId);
  if (!list || index < 0 || index >= list.length) return 'Keine Beweisdaten.';
  return formatAmmoEvidence(list[index]!);
}

/** Lädt die Beweise eines Charakters (Charakterstart; Inventar-Fallback, wenn noch nichts geladen ist). */
export async function loadAmmoEvidence(characterId: number): Promise<number> {
  try {
    const rows = await db().query('SELECT id, drop_time, weapon_hash, killer_character_id, fingerprint FROM `character_ammo_evidence` WHERE character_id = ? ORDER BY id', [characterId]);
    const list: AmmoEvidence[] = rows.map((r) => ({
      id: Number(r.id),
      dropTime: r.drop_time ? new Date(String(r.drop_time).replace(' ', 'T')) : new Date(),
      weaponHash: r.weapon_hash != null ? Number(r.weapon_hash) >>> 0 : 0,
      killerCharacterId: r.killer_character_id != null ? Number(r.killer_character_id) : 0,
      fingerprint: r.fingerprint != null ? String(r.fingerprint) : null,
    }));
    if (list.length > 0) evidence.set(characterId, list);
    return list.length;
  } catch (e) {
    log.warn(`Beweise für Charakter ${characterId} nicht geladen: ${(e as Error).message}`);
    return 0;
  }
}

export function forgetAmmoEvidence(characterId: number): void {
  evidence.delete(characterId);
}

/** RemoveAmmoEvidence: die ersten count Beweise entfernen (Wegwerfen). */
export async function removeAmmoEvidence(characterId: number, count: number): Promise<void> {
  const list = evidence.get(characterId);
  if (!list || count <= 0) return;
  const removed = list.splice(0, count);
  if (list.length === 0) evidence.delete(characterId);
  for (const ev of removed) if (ev.id > 0) await db().execute('DELETE FROM `character_ammo_evidence` WHERE id = ?', [ev.id]);
}

const dbTime = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

/** TransferAmmoEvidence: count Beweise vom Geber zum Empfänger (Abgeben). */
export async function transferAmmoEvidence(giverId: number, receiverId: number, count: number): Promise<void> {
  const giver = evidence.get(giverId);
  if (!giver || count <= 0) return;
  const moved = giver.splice(0, count);
  if (giver.length === 0) evidence.delete(giverId);
  let receiver = evidence.get(receiverId);
  if (!receiver) evidence.set(receiverId, (receiver = []));
  for (const ev of moved) {
    const res = await db().execute(
      'INSERT INTO `character_ammo_evidence` (character_id, drop_time, weapon_hash, killer_character_id, fingerprint) VALUES (?, ?, ?, ?, ?)',
      [receiverId, dbTime(ev.dropTime), String(ev.weaponHash), ev.killerCharacterId, ev.fingerprint],
    );
    if (res.insertId > 0) receiver.push({ ...ev, id: res.insertId });
    await db().execute('DELETE FROM `character_ammo_evidence` WHERE id = ?', [ev.id]);
  }
}

/** Plastiktüte (374): Munition vom Boden als Beweis sichern. Rückgabe: Eintrag (id < 0, wenn das Speichern scheiterte). */
export async function addAmmoEvidence(characterId: number, drop: { dropTime: Date; weaponHash: number; killerCharacterId: number }): Promise<AmmoEvidence> {
  let id = -Math.abs(Date.now() % 2147483647);
  try {
    const res = await db().execute(
      'INSERT INTO `character_ammo_evidence` (character_id, drop_time, weapon_hash, killer_character_id, fingerprint) VALUES (?, ?, ?, ?, NULL)',
      [characterId, dbTime(drop.dropTime), String(drop.weaponHash >>> 0), drop.killerCharacterId],
    );
    if (res.insertId > 0) id = res.insertId;
  } catch (e) {
    log.warn(`Beweis für Charakter ${characterId} nicht gespeichert: ${(e as Error).message}`);
  }
  const ev: AmmoEvidence = { id, dropTime: drop.dropTime, weaponHash: drop.weaponHash >>> 0, killerCharacterId: drop.killerCharacterId, fingerprint: null };
  let list = evidence.get(characterId);
  if (!list) evidence.set(characterId, (list = []));
  list.push(ev);
  return ev;
}

/** ammo_minigame_result: Fingerabdruck des Täters am Beweis vermerken */
export async function setEvidenceFingerprint(ev: AmmoEvidence, fingerprint: string): Promise<void> {
  ev.fingerprint = fingerprint;
  if (ev.id > 0) await db().execute('UPDATE `character_ammo_evidence` SET fingerprint = ? WHERE id = ?', [fingerprint, ev.id]);
}
