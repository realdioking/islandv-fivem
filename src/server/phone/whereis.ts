import { arg } from '../../shared/validation';
import { characterOf, characters, type Character } from '../character/character';
import { db } from '../core/db';
import { dbNum as n } from '../core/db-values';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { blockedByNumber, hasBlocked } from './blocks';
import { characterByNumber, contactName, reachable } from './data';

/**
 * PHONE2 16.12.2026 (Betreiberwunsch): Handy-App „Wo ist?“ – Personen, die ihren Standort mit mir teilen, auf einer
 * Karte; Reiter Karte / Personen / Teilen.
 *
 * Freigabe nur gegenseitig gewollt: A gibt seinen Standort an B frei (Kontakt → „Standort teilen“ oder Reiter
 * „Teilen“), B sieht ihn erst, nachdem B angenommen hat. A kann die Freigabe jederzeit entziehen, B kann sie ablehnen
 * bzw. später entfernen. Gespeichert in `character_location_shares` (V114).
 *
 * Sicherheit/Last: Positionen kommen ausschließlich vom Server und nur für angenommene Freigaben; Abfrage nur, solange
 * die App offen ist (Oberfläche fragt im Takt der Einstellung `phone.whereisInterval`, kein Dauer-Tick im Client),
 * serverseitig gedrosselt (schnellere Anfragen bekommen die zuletzt ermittelten Positionen). Sichtbar ist nur, wer
 * erreichbar ist (Handy dabei, kein Flugmodus) und sich in der normalen Welt (Dimension 0) befindet; sonst „Offline“
 * bzw. „Kein Signal“. Positionen werden auf ganze Meter gerundet.
 */
const log = createLogger('phone:whereis');

const S_INTERVAL = defineSetting({
  key: 'phone.whereisInterval',
  label: 'Wo ist?: Standorte aktualisieren alle … Sekunden',
  category: 'Handy',
  type: 'int',
  default: 5,
  min: 2,
  max: 60,
  hint: 'nur solange die App offen ist; schnellere Anfragen bekommen die letzten Positionen',
});
const S_MAX_SHARES = defineSetting({
  key: 'phone.whereisMaxShares',
  label: 'Wo ist?: höchstens Freigaben je Charakter (eigener Standort)',
  category: 'Handy',
  type: 'int',
  default: 20,
  min: 1,
  max: 100,
});

interface Share {
  ownerId: number;
  viewerId: number;
  ownerNumber: number;
  viewerNumber: number;
  accepted: boolean;
}
/** Freigaben, an denen ein online geladener Charakter beteiligt ist; Schlüssel `owner:viewer` */
const shares = new Map<string, Share>();
const keyOf = (ownerId: number, viewerId: number) => `${ownerId}:${viewerId}`;
const onlineById = (id: number): Character | undefined => {
  for (const c of characters.values()) if (c.characterId === id) return c;
  return undefined;
};
const outgoing = (c: Character) => [...shares.values()].filter((s) => s.ownerId === c.characterId);
const incoming = (c: Character) => [...shares.values()].filter((s) => s.viewerId === c.characterId);

/** Kann `viewer` den Standort von `owner` sehen (angenommene Freigabe)? */
export const canSee = (viewer: Character, owner: Character) => shares.get(keyOf(owner.characterId, viewer.characterId))?.accepted === true;

export async function loadShares(c: Character): Promise<void> {
  for (const [k, s] of shares) if (s.ownerId === c.characterId || s.viewerId === c.characterId) shares.delete(k);
  const rows = await db().query(
    'SELECT s.`owner_id`, s.`viewer_id`, s.`accepted`, o.`phoneNumber` AS `ownerNumber`, v.`phoneNumber` AS `viewerNumber` FROM `character_location_shares` s ' +
      'JOIN `characters` o ON o.`id` = s.`owner_id` JOIN `characters` v ON v.`id` = s.`viewer_id` WHERE s.`owner_id` = ? OR s.`viewer_id` = ?',
    [c.characterId, c.characterId],
  );
  for (const r of rows) {
    const s: Share = { ownerId: n(r.owner_id), viewerId: n(r.viewer_id), ownerNumber: n(r.ownerNumber), viewerNumber: n(r.viewerNumber), accepted: n(r.accepted) !== 0 };
    shares.set(keyOf(s.ownerId, s.viewerId), s);
  }
}

function forget(c: Character): void {
  for (const [k, s] of shares) {
    const other = s.ownerId === c.characterId ? s.viewerId : s.viewerId === c.characterId ? s.ownerId : -1;
    if (other !== -1 && !onlineById(other)) shares.delete(k);
  }
  lastPositions.delete(c.characterId);
}

/* ---------- Positionen ---------- */
interface Position {
  x: number;
  y: number;
}
/** letzte ermittelte Positionen je Betrachter (Drosselung) */
const lastPositions = new Map<number, { at: number; self: Position | null; people: Map<number, Position | null> }>();

/** Position eines Charakters für „Wo ist?“ – null, wenn kein Signal (kein Handy, Flugmodus, Gebäude/andere Dimension) */
export function signalPosition(c: Character): Position | null {
  if (!reachable(c) || c.player.dimension !== 0) return null;
  const { x, y } = c.player.position;
  return { x: Math.round(x), y: Math.round(y) };
}

function positionsFor(c: Character, now: number) {
  const last = lastPositions.get(c.characterId);
  if (last && now - last.at < S_INTERVAL.get() * 1000 - 250) return last;
  const people = new Map<number, Position | null>();
  for (const s of incoming(c)) {
    if (!s.accepted) continue;
    const o = onlineById(s.ownerId);
    if (o) people.set(s.ownerId, signalPosition(o));
  }
  const next = { at: now, self: signalPosition(c), people };
  lastPositions.set(c.characterId, next);
  return next;
}

export function whereisData(c: Character, now = Date.now()) {
  const pos = positionsFor(c, now);
  const people = incoming(c)
    .map((s) => {
      const online = onlineById(s.ownerId) !== undefined;
      const p = s.accepted ? pos.people.get(s.ownerId) ?? null : null;
      return { id: s.ownerId, number: s.ownerNumber, name: contactName(c, s.ownerNumber), accepted: s.accepted, online, signal: p !== null, x: p?.x ?? null, y: p?.y ?? null };
    })
    .sort((a, b) => Number(a.accepted) - Number(b.accepted) || a.name.localeCompare(b.name, 'de'));
  const sharing = outgoing(c)
    .map((s) => ({ id: s.viewerId, number: s.viewerNumber, name: contactName(c, s.viewerNumber), accepted: s.accepted }))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return { interval: S_INTERVAL.get(), maxShares: S_MAX_SHARES.get(), self: pos.self, people, sharing };
}

const send = (c: Character) => c.player.triggerEvent('whereis_setData', JSON.stringify(whereisData(c)));
/** Daten neu senden, ohne die Drosselung der Positionen zu umgehen */
const refresh = (id: number) => {
  const c = onlineById(id);
  if (c) send(c);
};

/* ---------- Freigaben ---------- */
/** Standort an die Nummer freigeben (wartet auf Annahme); liefert eine Fehlermeldung oder null */
export async function shareWith(c: Character, number: number): Promise<string | null> {
  if (c.phoneNumber <= 0) return 'Du hast keine Telefonnummer.';
  if (number <= 0 || number === c.phoneNumber) return 'Ungültige Nummer.';
  let targetId = characterByNumber(number)?.characterId ?? 0;
  if (!targetId) {
    const [r] = await db().query('SELECT `id` FROM `characters` WHERE `phoneNumber` = ? LIMIT 1', [number]);
    targetId = r ? n(r.id) : 0;
  }
  if (!targetId || targetId === c.characterId) return 'Kein Anschluss unter dieser Nummer.';
  if (shares.has(keyOf(c.characterId, targetId))) return 'Du teilst deinen Standort bereits mit dieser Person.';
  if (outgoing(c).length >= S_MAX_SHARES.get()) return `Du teilst deinen Standort schon mit ${S_MAX_SHARES.get()} Personen.`;
  // Wer mich blockiert hat, bekommt auch keine Freigabe-Anfrage (ohne den Grund zu nennen); selbst blockiert → erst entblocken
  if (hasBlocked(c, number)) return 'Du hast diese Nummer blockiert.';
  if (await blockedByNumber(number, c.phoneNumber)) return 'Die Freigabe ist nicht möglich.';
  await db().execute('INSERT IGNORE INTO `character_location_shares` (`owner_id`, `viewer_id`, `accepted`) VALUES (?, ?, 0)', [c.characterId, targetId]);
  shares.set(keyOf(c.characterId, targetId), { ownerId: c.characterId, viewerId: targetId, ownerNumber: c.phoneNumber, viewerNumber: number, accepted: false });
  const t = onlineById(targetId);
  if (t) {
    notify(t.player, 'yellow', 'Wo ist?', `${contactName(t, c.phoneNumber)} möchte den Standort mit dir teilen – Handy → „Wo ist?“ → Personen.`, 12);
    send(t);
  }
  return null;
}

/** Betrachter nimmt eine Freigabe an */
export async function acceptShare(c: Character, ownerId: number): Promise<boolean> {
  const s = shares.get(keyOf(ownerId, c.characterId));
  if (!s || s.accepted) return false;
  await db().execute('UPDATE `character_location_shares` SET `accepted` = 1 WHERE `owner_id` = ? AND `viewer_id` = ?', [ownerId, c.characterId]);
  s.accepted = true;
  lastPositions.delete(c.characterId);
  const o = onlineById(ownerId);
  if (o) {
    notify(o.player, 'green', 'Wo ist?', `${contactName(o, c.phoneNumber)} sieht jetzt deinen Standort.`);
    send(o);
  }
  return true;
}

/** Freigabe beenden – vom Betrachter (ablehnen/entfernen) oder vom Inhaber (entziehen) */
export async function removeShare(ownerId: number, viewerId: number): Promise<boolean> {
  const k = keyOf(ownerId, viewerId);
  if (!shares.has(k)) return false;
  await db().execute('DELETE FROM `character_location_shares` WHERE `owner_id` = ? AND `viewer_id` = ?', [ownerId, viewerId]);
  shares.delete(k);
  lastPositions.delete(viewerId);
  return true;
}

export function registerWhereis(): void {
  hooks.characterLoaded.add('phone-whereis', async (p: IvPlayer) => {
    const c = characterOf(p);
    if (c) await loadShares(c).catch((e) => log.error(`Standortfreigaben von Charakter ${c.characterId}`, e));
  });
  hooks.playerLeaving.add('phone-whereis', (p: IvPlayer) => {
    const c = characterOf(p);
    if (c) forget(c);
  });
  const id = arg.int(1, 2_147_483_647);
  onClient('whereis_request', [], (p) => {
    const c = characterOf(p);
    if (c) send(c);
  });
  onClient(
    'whereis_share',
    [id] as const,
    async (p, nr) => {
      const c = characterOf(p);
      if (!c) return;
      const err = await shareWith(c, nr);
      if (err) notify(p, 'red', 'Wo ist?', err);
      else notify(p, 'green', 'Wo ist?', `Freigabe an ${contactName(c, nr)} gesendet – sichtbar, sobald angenommen.`);
      send(c);
    },
    { cost: 3 },
  );
  onClient(
    'whereis_accept',
    [id] as const,
    async (p, ownerId) => {
      const c = characterOf(p);
      if (!c) return;
      await acceptShare(c, ownerId);
      send(c);
    },
    { cost: 2 },
  );
  // Betrachter lehnt ab / entfernt eine Person aus seiner Liste
  onClient(
    'whereis_decline',
    [id] as const,
    async (p, ownerId) => {
      const c = characterOf(p);
      if (!c) return;
      if (await removeShare(ownerId, c.characterId)) refresh(ownerId);
      send(c);
    },
    { cost: 2 },
  );
  // Inhaber entzieht die Freigabe
  onClient(
    'whereis_revoke',
    [id] as const,
    async (p, viewerId) => {
      const c = characterOf(p);
      if (!c) return;
      if (await removeShare(c.characterId, viewerId)) {
        notify(p, 'green', 'Wo ist?', 'Freigabe entzogen.');
        refresh(viewerId);
      }
      send(c);
    },
    { cost: 2 },
  );
}

/** Für Tests */
export const resetWhereis = () => {
  shares.clear();
  lastPositions.clear();
};
