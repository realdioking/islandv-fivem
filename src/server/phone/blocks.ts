import { arg } from '../../shared/validation';
import { characterOf, type Character } from '../character/character';
import { db } from '../core/db';
import { onClient } from '../core/events';
import { hooks } from '../core/hooks';
import { createLogger } from '../core/logger';
import { notify } from '../core/notify';
import type { IvPlayer } from '../core/player';
import { defineSetting } from '../core/server-settings';
import { dbNum as n } from '../core/db-values';
import { characterByNumber, contactName } from './data';

/**
 * PHONE2 16.12.2026 (Betreiberwunsch): Nummern blockieren. Anrufe und SMS einer blockierten Nummer lehnt der Server ab
 * (phone/calls.ts startCall/addToCall, phone/apps.ts deliver/sendNewSms) – auch wenn der Blockierende offline ist
 * (dann Abfrage in `character_phone_blocks`, V114). Verwaltung: Kontakt-Detailansicht (blockieren) und Handy →
 * Einstellungen → Blockierte Nummern (entblocken).
 *
 * Der Anrufer erfährt nicht, dass er blockiert ist: Anrufe enden wie bei „nicht erreichbar“, SMS mit „konnte nicht
 * zugestellt werden“.
 */
const log = createLogger('phone:blocks');

const S_MAX_BLOCKS = defineSetting({
  key: 'phone.maxBlockedNumbers',
  label: 'Handy: höchstens blockierte Nummern je Charakter',
  category: 'Handy',
  type: 'int',
  default: 50,
  min: 1,
  max: 500,
});

const blocks = new Map<number, Set<number>>();
const blocksOf = (c: Character) => blocks.get(c.characterId) ?? new Set<number>();

export const hasBlocked = (c: Character, number: number) => blocksOf(c).has(number);

/**
 * Hat der Inhaber der Nummer `target` die Nummer `sender` blockiert? Online aus dem Speicher, sonst aus der Datenbank
 * (die SMS wird auch für Offline-Empfänger gespeichert).
 */
export async function blockedByNumber(target: number, sender: number): Promise<boolean> {
  if (target <= 0 || sender <= 0) return false;
  const online = characterByNumber(target);
  if (online) return hasBlocked(online, sender);
  const rows = await db().query(
    'SELECT 1 AS `x` FROM `character_phone_blocks` b JOIN `characters` c ON c.`id` = b.`characterID` WHERE c.`phoneNumber` = ? AND b.`number` = ? LIMIT 1',
    [target, sender],
  );
  return rows.length > 0;
}

export async function loadBlocks(c: Character): Promise<void> {
  const set = new Set<number>();
  for (const r of await db().query('SELECT `number` FROM `character_phone_blocks` WHERE `characterID` = ?', [c.characterId])) set.add(n(r.number));
  blocks.set(c.characterId, set);
}

export function blockList(c: Character): { number: number; name: string }[] {
  return [...blocksOf(c)].sort((a, b) => a - b).map((number) => ({ number, name: contactName(c, number) }));
}

/** Liefert eine Fehlermeldung oder null */
export async function blockNumber(c: Character, number: number): Promise<string | null> {
  if (number <= 0) return 'Ungültige Nummer.';
  if (number === c.phoneNumber) return 'Die eigene Nummer kann nicht blockiert werden.';
  const set = blocksOf(c);
  if (set.has(number)) return null;
  if (set.size >= S_MAX_BLOCKS.get()) return `Höchstens ${S_MAX_BLOCKS.get()} blockierte Nummern.`;
  await db().execute('INSERT IGNORE INTO `character_phone_blocks` (`characterID`, `number`) VALUES (?, ?)', [c.characterId, number]);
  set.add(number);
  blocks.set(c.characterId, set);
  return null;
}

export async function unblockNumber(c: Character, number: number): Promise<void> {
  const set = blocksOf(c);
  if (!set.delete(number)) return;
  await db().execute('DELETE FROM `character_phone_blocks` WHERE `characterID` = ? AND `number` = ?', [c.characterId, number]);
}

const sendList = (c: Character) => c.player.triggerEvent('smartphone_setBlocked', JSON.stringify(blockList(c)));

export function registerPhoneBlocks(): void {
  hooks.characterLoaded.add('phone-blocks', async (p: IvPlayer) => {
    const c = characterOf(p);
    if (c) await loadBlocks(c).catch((e) => log.error(`Blockliste von Charakter ${c.characterId}`, e));
  });
  hooks.playerLeaving.add('phone-blocks', (p: IvPlayer) => {
    const c = characterOf(p);
    if (c) blocks.delete(c.characterId);
  });
  const number = arg.int(1, 2_147_483_647);
  onClient('smartphone_requestBlocked', [], (p) => {
    const c = characterOf(p);
    if (c) sendList(c);
  });
  onClient(
    'smartphone_blockNumber',
    [number] as const,
    async (p, nr) => {
      const c = characterOf(p);
      if (!c) return;
      const err = await blockNumber(c, nr);
      if (err) notify(p, 'red', 'Blockieren', err);
      else notify(p, 'green', 'Blockieren', `${contactName(c, nr)} ist blockiert. Anrufe und SMS werden abgelehnt.`);
      sendList(c);
    },
    { cost: 2 },
  );
  onClient(
    'smartphone_unblockNumber',
    [number] as const,
    async (p, nr) => {
      const c = characterOf(p);
      if (!c) return;
      await unblockNumber(c, nr);
      notify(p, 'green', 'Blockieren', `${contactName(c, nr)} ist nicht mehr blockiert.`);
      sendList(c);
    },
    { cost: 2 },
  );
}

/** Für Tests */
export const resetBlocks = () => blocks.clear();
